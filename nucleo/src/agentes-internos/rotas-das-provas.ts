/**
 * Rotas da prova dos agentes (M12-09, decisão 0127). Vê e pede a prova quem pode testar o agente (quem pode editá-lo
 * e o responsável por ele). Ligar a prova semanal e publicar uma mudança barrada mesmo assim: só o administrador.
 * Comparar modelos: quem pode editar o agente.
 */
import { conferir, PedidoDeComparacao, PedidoDeProvaSemanal, type Problema } from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { FORMATO_UUID } from "../comum.ts";
import { modeloIndisponivel } from "../contas-de-ia/servico.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import {
  buscarMudanca,
  buscarProva,
  criarComparacao,
  criarProva,
  depoisDeCriar,
  descartarMudanca,
  detalheDaComparacao,
  detalheDaProva,
  listarProvas,
  mudancasDoAgente,
  publicarMesmoAssim,
  RecusaDaProva,
  semProvaDesdeAMudanca,
} from "./provas.ts";

export interface OpcoesDasProvas {
  verificador: Verificador;
  poolApp: pg.Pool;
  acordar(empresaId: string, execucaoId: string): void;
}

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

export function registrarRotasDasProvas(app: FastifyInstance, o: OpcoesDasProvas): void {
  const { verificador, poolApp } = o;
  const logado = { preHandler: verificador.exigir("agentes", "ver") };
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  const pode = (pedido: FastifyRequest, modulo: string, acao: "ver" | "editar") =>
    (acessoDo(pedido).permissoes.modulos.get(modulo)?.acoes[acao] ?? "nada") !== "nada";
  const eAdministrador = (pedido: FastifyRequest) => acessoDo(pedido).permissoes.perfil === "administrador";
  const eu = (pedido: FastifyRequest) => acessoDo(pedido).sessao.pessoa.id;
  const empresa = (pedido: FastifyRequest) => acessoDo(pedido).sessao.empresaId;
  const registrar = (
    pedido: FastifyRequest,
    acao: string,
    alvo: { tipo: string; id: string },
    detalhes = {},
  ) => {
    const { sessao } = acessoDo(pedido);
    return auditar(
      poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao,
        alvo,
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        detalhes,
      },
      pedido.log,
    );
  };
  const naoEncontrado = (resposta: FastifyReply, o = "Agente") =>
    resposta.code(404).send({ code: "NAO_ENCONTRADO", message: `${o} não encontrado.` });
  const comRecusa = async (resposta: FastifyReply, trabalho: () => Promise<unknown>) => {
    try {
      return await trabalho();
    } catch (erro) {
      if (erro instanceof RecusaDaProva)
        return resposta.code(400).send({ code: "RECUSADO", message: erro.message });
      throw erro;
    }
  };
  /** Prova o agente quem pode editá-lo e o responsável por ele (só agentes internos). */
  const podeProvar = async (c: pg.PoolClient, pedido: FastifyRequest, agenteId: string) => {
    if (!FORMATO_UUID.test(agenteId)) return false;
    const r = await c.query<{ responsavel_id: string }>(
      "select responsavel_id from agentes where id = $1 and empresa_id = empresa_ativa() and tipo = 'interno'",
      [agenteId],
    );
    const a = r.rows[0];
    if (!a) return false;
    return pode(pedido, "agentes", "editar") || a.responsavel_id === eu(pedido);
  };

  app.get("/agentes/:id/prova", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const feito = await naEmpresa(pedido, async (c) => {
      if (!(await podeProvar(c, pedido, id))) return null;
      const a = await c.query<{ prova_semanal: boolean }>(
        "select prova_semanal from agentes where id = $1 and empresa_id = empresa_ativa()",
        [id],
      );
      const casos = await c.query<{ n: string }>(
        "select count(*)::text as n from casos_de_prova where agente_id = $1 and empresa_id = empresa_ativa()",
        [id],
      );
      return {
        provas: await listarProvas(c, id),
        mudancas: await mudancasDoAgente(c, id),
        casos: Number(casos.rows[0]?.n ?? 0),
        provaSemanal: a.rows[0]?.prova_semanal ?? false,
        eAdministrador: eAdministrador(pedido),
        podeComparar: pode(pedido, "agentes", "editar"),
        semProvaDesdeAMudanca: await semProvaDesdeAMudanca(c, id),
      };
    });
    return feito ?? naoEncontrado(resposta);
  });

  app.post("/agentes/:id/provas", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, async (c) => {
        if (!(await podeProvar(c, pedido, id))) return null;
        const rodando = await c.query(
          `select 1 from provas where agente_id = $1 and empresa_id = empresa_ativa() and situacao = 'rodando'
              and motivo in ('manual', 'semanal') limit 1`,
          [id],
        );
        if (rodando.rows.length > 0)
          throw new RecusaDaProva("Já há uma prova deste agente rodando. Espere ela terminar.");
        const p = await criarProva(c, { agenteId: id, motivo: "manual", pedidaPor: eu(pedido) });
        await depoisDeCriar(c, p);
        return p;
      });
      if (!feito) return naoEncontrado(resposta);
      for (const e of feito.execucoes) o.acordar(empresa(pedido), e);
      await registrar(pedido, "prova.pediu", { tipo: "agente", id }, { provaId: feito.provaId });
      return resposta.code(202).send({ provaId: feito.provaId, semRodar: feito.semRodar });
    });
  });

  app.get("/provas/:id", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const feito = await naEmpresa(pedido, async (c) => {
      const prova = await buscarProva(c, id);
      if (!prova || !(await podeProvar(c, pedido, prova.agenteId))) return null;
      return detalheDaProva(c, id);
    });
    return feito ?? naoEncontrado(resposta, "Prova");
  });

  app.post("/agentes/:id/prova-semanal", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const r = conferir(PedidoDeProvaSemanal, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    if (!eAdministrador(pedido))
      return resposta
        .code(403)
        .send({ code: "SEM_PERMISSAO", message: "Só o administrador liga ou desliga a prova semanal." });
    const feito = await naEmpresa(pedido, async (c) => {
      if (!(await podeProvar(c, pedido, id))) return null;
      await c.query(
        "update agentes set prova_semanal = $2, atualizado_em = atualizado_em where id = $1 and empresa_id = empresa_ativa()",
        [id, r.valor.ligada],
      );
      return { provaSemanal: r.valor.ligada };
    });
    if (!feito) return naoEncontrado(resposta);
    await registrar(pedido, "prova.semanal", { tipo: "agente", id }, { ligada: r.valor.ligada });
    return feito;
  });

  app.post("/agentes/:id/comparacoes", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const r = conferir(PedidoDeComparacao, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    if (!pode(pedido, "agentes", "editar"))
      return resposta
        .code(403)
        .send({ code: "SEM_PERMISSAO", message: "Para comparar modelos, é preciso poder editar o agente." });
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, async (c) => {
        if (!(await podeProvar(c, pedido, id))) return null;
        for (const m of r.valor.modelos) {
          const motivo = await modeloIndisponivel(c, m, true);
          if (motivo) throw new RecusaDaProva(`O modelo ${m.modelo} não pode ser usado: ${motivo}.`);
        }
        return criarComparacao(c, id, r.valor.modelos, eu(pedido));
      });
      if (!feito) return naoEncontrado(resposta);
      for (const e of feito.execucoes) o.acordar(empresa(pedido), e);
      await registrar(
        pedido,
        "prova.comparou",
        { tipo: "agente", id },
        {
          comparacaoId: feito.comparacaoId,
          modelos: r.valor.modelos.map((m) => m.modelo),
        },
      );
      return resposta.code(202).send({ comparacaoId: feito.comparacaoId });
    });
  });

  app.get("/comparacoes/:id", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const feito = await naEmpresa(pedido, async (c) => {
      const d = await detalheDaComparacao(c, id);
      if (!d || !(await podeProvar(c, pedido, d.agenteId))) return null;
      return { id, agenteId: d.agenteId, provas: d.provas };
    });
    return feito ?? naoEncontrado(resposta, "Comparação");
  });

  /** Quem pode mexer na mudança: a do agente, quem prova o agente; a da skill, quem edita as instruções. */
  const podeMexer = async (c: pg.PoolClient, pedido: FastifyRequest, mudancaId: string) => {
    const m = await buscarMudanca(c, mudancaId);
    if (!m) return null;
    if (m.agenteId) return (await podeProvar(c, pedido, m.agenteId)) ? m : null;
    return pode(pedido, "instrucoes", "editar") ? m : null;
  };

  app.post("/mudancas-em-prova/:id/publicar", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!eAdministrador(pedido))
      return resposta.code(403).send({
        code: "SEM_PERMISSAO",
        message: "Só o administrador publica uma mudança barrada mesmo assim.",
      });
    const feito = await naEmpresa(pedido, async (c) => {
      if (!(await podeMexer(c, pedido, id))) return null;
      return publicarMesmoAssim(c, id);
    });
    if (!feito) return naoEncontrado(resposta, "Mudança em prova");
    await registrar(
      pedido,
      "prova.publicou_mesmo_assim",
      { tipo: "mudanca_em_prova", id },
      { tipo: feito.tipo },
    );
    return feito;
  });

  app.post("/mudancas-em-prova/:id/descartar", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const feito = await naEmpresa(pedido, async (c) => {
      if (!(await podeMexer(c, pedido, id))) return null;
      return descartarMudanca(c, id);
    });
    if (!feito) return naoEncontrado(resposta, "Mudança em prova");
    await registrar(pedido, "prova.descartou", { tipo: "mudanca_em_prova", id }, { tipo: feito.tipo });
    return feito;
  });
}
