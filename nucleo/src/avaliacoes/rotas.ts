/**
 * Rotas do 👍 e 👎 (M12-07, decisão 0125). Avaliar: quem vê a resposta (a conferência é por tipo, no serviço). Os
 * exemplos e as correções de um agente: o responsável por ele e o administrador (os agentes não têm área, então o
 * gestor entra pelo alcance "tudo" da memória). Aprovar um exemplo que espera: um administrador.
 */
import {
  conferir,
  PedidoDeAvaliacao,
  PedidoDeExemplo,
  type Problema,
  TIPOS_DE_RESPOSTA,
  type TipoDeResposta,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comPessoa } from "../empresa.ts";
import { eAdministradorOuGestor, RecusaDaMemoria } from "../memorias/servico.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import { quemDoPedido } from "../tarefas/rotas.ts";
import {
  apagarExemplo,
  aprovarExemplo,
  avaliar,
  buscarExemplo,
  correcoesDoAgente,
  criarExemplo,
  exemplosDaExecucao,
  listarExemplos,
  minhaAvaliacao,
  mudarExemplo,
  numerosDoAgente,
  RecusaDaAvaliacao,
} from "./servico.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

export function registrarRotasDasAvaliacoes(
  app: FastifyInstance,
  verificador: Verificador,
  poolApp: pg.Pool,
): void {
  const logado = { preHandler: verificador.exigir("tarefas", "ver") };
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  const quem = (pedido: FastifyRequest) => {
    const a = acessoDo(pedido);
    return { pessoaId: a.sessao.pessoa.id, permissoes: a.permissoes, nasTarefas: quemDoPedido(pedido) };
  };
  const registrar = (
    pedido: FastifyRequest,
    acao: string,
    alvo: { tipo: string; id: string },
    detalhes: Record<string, unknown> = {},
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
  const comRecusa = async (resposta: FastifyReply, trabalho: () => Promise<unknown>) => {
    try {
      return await trabalho();
    } catch (erro) {
      if (erro instanceof RecusaDaAvaliacao || erro instanceof RecusaDaMemoria)
        return resposta.code(400).send({ code: "RECUSADO", message: erro.message });
      throw erro;
    }
  };
  const naoEncontrado = (resposta: FastifyReply, o = "Resposta") =>
    resposta.code(404).send({ code: "NAO_ENCONTRADO", message: `${o} não encontrada.` });
  /** Quem cuida dos exemplos do agente: o responsável por ele ou quem tem a memória toda (o administrador). */
  const cuidaDoAgente = async (c: pg.PoolClient, pedido: FastifyRequest, agenteId: string) => {
    if (!UUID.test(agenteId)) return false;
    const a = acessoDo(pedido);
    if (a.permissoes.modulos.get("memoria")?.acoes.editar === "tudo") {
      const existe = await c.query("select 1 from agentes where id = $1 and empresa_id = empresa_ativa()", [
        agenteId,
      ]);
      return existe.rows.length > 0;
    }
    const r = await c.query(
      "select 1 from agentes where id = $1 and empresa_id = empresa_ativa() and responsavel_id = $2",
      [agenteId, a.sessao.pessoa.id],
    );
    return r.rows.length > 0;
  };

  app.get("/avaliacoes/:tipo/:id", logado, async (pedido, resposta) => {
    const { tipo, id } = pedido.params as { tipo: string; id: string };
    if (!(TIPOS_DE_RESPOSTA as readonly string[]).includes(tipo) || !UUID.test(id))
      return naoEncontrado(resposta);
    const avaliacao = await naEmpresa(pedido, (c) =>
      minhaAvaliacao(c, quem(pedido).pessoaId, tipo as TipoDeResposta, id),
    );
    return { avaliacao };
  });

  app.post("/avaliacoes", logado, async (pedido, resposta) => {
    const r = conferir(PedidoDeAvaliacao, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const avaliacao = await naEmpresa(pedido, (c) => avaliar(c, quem(pedido), r.valor));
      if (!avaliacao) return naoEncontrado(resposta);
      // Só os ids e a nota na auditoria (a correção pode ter dado do cliente).
      await registrar(
        pedido,
        "resposta.avaliou",
        { tipo: "agente", id: avaliacao.agenteId },
        {
          avaliacaoId: avaliacao.id,
          tipo: avaliacao.tipo,
          nota: avaliacao.nota,
          virou: avaliacao.virou,
        },
      );
      return { avaliacao };
    });
  });

  app.get("/agentes/:id/exemplos", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const dados = await naEmpresa(pedido, async (c) => {
      if (!(await cuidaDoAgente(c, pedido, id))) return null;
      return {
        exemplos: await listarExemplos(c, id),
        correcoes: await correcoesDoAgente(c, id),
        numeros: await numerosDoAgente(c, id),
        podeAprovar: await eAdministradorOuGestor(c, quem(pedido).pessoaId, null),
      };
    });
    return dados ?? naoEncontrado(resposta, "Agente");
  });

  app.get("/agentes/:id/avaliacoes", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta, "Agente");
    // Os números do mês: quem vê o agente (a página dele).
    const numeros = await naEmpresa(pedido, async (c) => {
      const existe = await c.query("select 1 from agentes where id = $1 and empresa_id = empresa_ativa()", [
        id,
      ]);
      return existe.rows.length > 0 ? numerosDoAgente(c, id) : null;
    });
    return numeros ? { numeros } : naoEncontrado(resposta, "Agente");
  });

  app.post("/agentes/:id/exemplos", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const r = conferir(PedidoDeExemplo, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const exemplo = await naEmpresa(pedido, async (c) => {
        if (!(await cuidaDoAgente(c, pedido, id))) return null;
        return criarExemplo(c, quem(pedido).pessoaId, { agenteId: id, ...r.valor, origem: "tela" });
      });
      if (!exemplo) return naoEncontrado(resposta, "Agente");
      await registrar(pedido, "exemplo.criou", { tipo: "agente", id }, { exemploId: exemplo.id });
      return { exemplo };
    });
  });

  /** O exemplo do agente que a pessoa cuida (nulo se não). */
  const doAgenteDela = async (c: pg.PoolClient, pedido: FastifyRequest, exemploId: string) => {
    if (!UUID.test(exemploId)) return null;
    const x = await buscarExemplo(c, exemploId);
    return x && x.situacao !== "apagado" && (await cuidaDoAgente(c, pedido, x.agenteId)) ? x : null;
  };

  app.post("/exemplos/:id", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const r = conferir(PedidoDeExemplo, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const exemplo = await naEmpresa(pedido, async (c) =>
        (await doAgenteDela(c, pedido, id)) ? mudarExemplo(c, quem(pedido).pessoaId, id, r.valor) : null,
      );
      if (!exemplo) return naoEncontrado(resposta, "Exemplo");
      await registrar(pedido, "exemplo.mudou", { tipo: "agente", id: exemplo.agenteId }, { exemploId: id });
      return { exemplo };
    });
  });

  app.delete("/exemplos/:id", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const exemplo = await naEmpresa(pedido, async (c) => {
      const x = await doAgenteDela(c, pedido, id);
      return x && (await apagarExemplo(c, id)) ? x : null;
    });
    if (!exemplo) return naoEncontrado(resposta, "Exemplo");
    await registrar(pedido, "exemplo.apagou", { tipo: "agente", id: exemplo.agenteId }, { exemploId: id });
    return { ok: true };
  });

  app.post("/exemplos/:id/aprovar", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const feito = await naEmpresa(pedido, async (c) => {
      const x = await doAgenteDela(c, pedido, id);
      if (!x || !(await eAdministradorOuGestor(c, quem(pedido).pessoaId, null))) return null;
      return (await aprovarExemplo(c, quem(pedido).pessoaId, id)) ? x : null;
    });
    if (!feito) return naoEncontrado(resposta, "Exemplo");
    await registrar(pedido, "exemplo.aprovou", { tipo: "agente", id: feito.agenteId }, { exemploId: id });
    return { ok: true };
  });

  // O recibo dos exemplos de uma execução, para os passos (quem vê os agentes).
  app.get(
    "/execucoes/:id/exemplos",
    { preHandler: verificador.exigir("agentes", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id))
        return resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Execução não encontrada." });
      const exemplos = await naEmpresa(pedido, (c) => exemplosDaExecucao(c, id));
      return { exemplos: exemplos.map((x) => ({ id: x.id, pedido: x.pedido, resposta: x.resposta })) };
    },
  );
}
