/**
 * Rotas da memória dos agentes (M12-01, decisão 0120, item 6). Todas pedem a pessoa logada na empresa ("ver" de
 * tarefas, como os avisos) e o alcance vem do módulo "memoria":
 * - o administrador vê e muda todas; o gestor, as das áreas dele (com "ver" e "editar" em "equipe");
 * - cada pessoa sempre vê, corrige e apaga as do escopo pessoa sobre ela, e quem é responsável por um agente, as dele;
 * - as de contato: com a memória liberada e os contatos que a pessoa alcança;
 * - aprovar e recusar: o gestor da área da memória ou um administrador.
 */
import {
  conferir,
  conferirDecisaoDaMemoria,
  conferirPedidoDeMemoria,
  conferirPedidoDeMudarMemoria,
  FiltroDeMemorias,
  type Memoria,
  PedidoDoResponsavelPelaMemoria,
  type Problema,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { condicaoDosContatos, quemOlhaContatos } from "../contatos/servico.ts";
import { comPessoa } from "../empresa.ts";
import { type AcessoDoPedido, acessoDo, areasDaAcao, type Verificador } from "../permissoes/verificar.ts";
import { achadosDaMemoria } from "../relacionamento/manutencao.ts";
import { reciboDaExecucao } from "./contexto.ts";
import {
  type AlcanceDasMemorias,
  apagarMemoria,
  buscarMemoria,
  decidirMemoria,
  desfazerMemoria,
  eAdministradorOuGestor,
  gravarMemoria,
  listarMemorias,
  mudarMemoria,
  RecusaDaMemoria,
} from "./servico.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

/** O alcance da pessoa para ver ou editar (a própria e os agentes dela sempre entram). */
export async function alcanceDaPessoa(
  c: pg.PoolClient,
  acesso: Pick<AcessoDoPedido, "permissoes"> & { pessoaId: string },
  acao: "ver" | "editar",
): Promise<AlcanceDasMemorias> {
  const p = acesso.permissoes;
  const alcance = p.modulos.get("memoria")?.acoes[acao] ?? "nada";
  const agentes = await c.query<{ id: string }>(
    "select id from agentes where empresa_id = empresa_ativa() and responsavel_id = $1",
    [acesso.pessoaId],
  );
  const liberada = alcance !== "nada";
  return {
    tudo: alcance === "tudo",
    empresa: liberada,
    areas: alcance === "equipe" ? areasDaAcao(p, "memoria", acao) : [],
    agentes: agentes.rows.map((a) => a.id),
    pessoaId: acesso.pessoaId,
    contatos: liberada ? [quemOlhaContatos(p, acesso.pessoaId, acao === "ver" ? "ver" : "editar")] : null,
  };
}

async function contatoAlcancado(
  c: pg.PoolClient,
  alcance: AlcanceDasMemorias,
  contatoId: string | undefined,
): Promise<boolean> {
  if (!contatoId || !alcance.contatos) return false;
  const valores: unknown[] = [contatoId];
  const r = await c.query(
    `select 1 from contatos k where k.id = $1 and k.empresa_id = empresa_ativa()
        and ${condicaoDosContatos(alcance.contatos, valores)}`,
    valores,
  );
  return r.rows.length > 0;
}

export function registrarRotasDaMemoria(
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
    return { permissoes: a.permissoes, pessoaId: a.sessao.pessoa.id };
  };
  const registrar = (
    pedido: FastifyRequest,
    acao: string,
    id: string,
    detalhes: Record<string, unknown> = {},
  ) => {
    const { sessao } = acessoDo(pedido);
    return auditar(
      poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao,
        alvo: { tipo: "memoria", id },
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        detalhes,
      },
      pedido.log,
    );
  };
  const naoEncontrada = (resposta: FastifyReply) =>
    resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Memória não encontrada." });
  const comRecusa = async (resposta: FastifyReply, trabalho: () => Promise<unknown>) => {
    try {
      return await trabalho();
    } catch (erro) {
      if (erro instanceof RecusaDaMemoria)
        return resposta.code(400).send({ code: "RECUSADO", message: erro.message });
      throw erro;
    }
  };
  /** A memória dentro do alcance da ação (as apagadas e recusadas também, para desfazer). */
  const noAlcance = async (c: pg.PoolClient, pedido: FastifyRequest, id: string, acao: "ver" | "editar") => {
    const alcance = await alcanceDaPessoa(c, quem(pedido), acao);
    for (const situacao of [undefined, "apagada", "recusada"] as const) {
      const m = (await listarMemorias(c, alcance, { id, ...(situacao ? { situacao } : {}) }, 1))[0];
      if (m) return m;
    }
    return null;
  };

  app.get("/memorias", logado, async (pedido, resposta) => {
    const q = { ...(pedido.query as Record<string, string>) } as Record<string, unknown>;
    for (const k of Object.keys(q)) if (q[k] === "") delete q[k];
    for (const k of ["naoVerificadas", "vencidas", "revisar"])
      if (q[k] !== undefined) q[k] = q[k] === "1" || q[k] === "true";
    const r = conferir(FiltroDeMemorias, q);
    if (!r.ok) return invalido(resposta, r.problemas);
    const f = r.valor;
    const memorias = await naEmpresa(pedido, async (c) =>
      listarMemorias(c, await alcanceDaPessoa(c, quem(pedido), "ver"), {
        ...(f.texto ? { texto: f.texto } : {}),
        ...(f.escopo ? { escopo: f.escopo } : {}),
        ...(f.situacao ? { situacao: f.situacao } : {}),
        ...(f.contatoId ? { contatoId: f.contatoId } : {}),
        ...(f.agenteId ? { agenteId: f.agenteId } : {}),
        ...(f.pessoaId ? { pessoaId: f.pessoaId } : {}),
        ...(f.area ? { area: f.area } : {}),
        ...(f.naoVerificadas ? { naoVerificadas: true } : {}),
        ...(f.vencidas ? { vencidas: true } : {}),
        ...(f.revisar ? { revisar: true } : {}),
      }),
    );
    return { memorias };
  });

  app.get("/memorias/:id", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrada(resposta);
    const achada = await naEmpresa(pedido, async (c) => {
      const memoria = await noAlcance(c, pedido, id, "ver");
      if (!memoria) return null;
      const v = await c.query<{ texto: string; valida_ate: string | null; criada_em: Date }>(
        `select texto, valida_ate::text, criada_em from versoes_da_memoria
          where memoria_id = $1 and empresa_id = empresa_ativa() order by criada_em desc`,
        [id],
      );
      return {
        memoria,
        versoes: v.rows.map((x) => ({
          texto: x.texto,
          validaAte: x.valida_ate,
          mudadaEm: x.criada_em.toISOString(),
        })),
      };
    });
    return achada ?? naoEncontrada(resposta);
  });

  app.post("/memorias", logado, async (pedido, resposta) => {
    const r = conferirPedidoDeMemoria(pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const e = r.valor;
    const eu = quem(pedido);
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, async (c) => {
        // Só grava onde a pessoa pode editar (a própria pessoa e os agentes dela sempre).
        const alcance = await alcanceDaPessoa(c, eu, "editar");
        const pode =
          alcance.tudo ||
          (e.escopo === "empresa" && (await eAdministradorOuGestor(c, eu.pessoaId, null))) ||
          (e.escopo === "area" && alcance.areas.includes(e.area as string)) ||
          (e.escopo === "pessoa" && e.pessoaId === eu.pessoaId) ||
          (e.escopo === "agente" && alcance.agentes.includes(e.agenteId as string)) ||
          (e.escopo === "contato" &&
            alcance.contatos !== null &&
            (await contatoAlcancado(c, alcance, e.contatoId)));
        if (!pode) throw new RecusaDaMemoria("Você não pode gravar memórias neste escopo.");
        return gravarMemoria(
          c,
          { pessoaId: eu.pessoaId, agenteId: null, pedidaPor: eu.pessoaId },
          {
            texto: e.texto,
            escopo: e.escopo,
            ...(e.area ? { area: e.area } : {}),
            ...(e.pessoaId ? { pessoaId: e.pessoaId } : {}),
            ...(e.agenteId ? { agenteId: e.agenteId } : {}),
            ...(e.contatoId ? { contatoId: e.contatoId } : {}),
            validaAte: e.validaAte ?? null,
            origem: "tela",
            naoVerificada: false,
          },
        );
      });
      if (feito.parecida)
        return resposta.code(409).send({
          code: "PARECIDA",
          message: "Já existe uma memória muito parecida. Mude aquela, se precisar.",
          memoria: feito.parecida,
        });
      await registrar(pedido, "memoria.gravou", feito.memoria.id, {
        escopo: feito.memoria.escopo,
        ...(feito.removidos.length > 0 ? { removidos: feito.removidos } : {}),
      });
      return resposta.code(201).send({ memoria: feito.memoria, removidos: feito.removidos });
    });
  });

  app.post("/memorias/:id", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrada(resposta);
    const r = conferirPedidoDeMudarMemoria(pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const eu = quem(pedido);
    const feito = await naEmpresa(pedido, async (c) => {
      if (!(await noAlcance(c, pedido, id, "editar"))) return null;
      return mudarMemoria(c, { pessoaId: eu.pessoaId, agenteId: null, pedidaPor: eu.pessoaId }, id, {
        ...(r.valor.texto !== undefined ? { texto: r.valor.texto } : {}),
        ...(r.valor.validaAte !== undefined ? { validaAte: r.valor.validaAte } : {}),
      });
    });
    if (!feito) return naoEncontrada(resposta);
    if (feito.parecida)
      return resposta.code(409).send({
        code: "PARECIDA",
        message: "Já existe uma memória muito parecida com esse texto.",
        memoria: feito.parecida,
      });
    await registrar(pedido, "memoria.mudou", id, {
      campos: Object.keys(r.valor),
      ...(feito.removidos.length > 0 ? { removidos: feito.removidos } : {}),
    });
    return { memoria: feito.memoria };
  });

  app.delete("/memorias/:id", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrada(resposta);
    const eu = quem(pedido);
    const feito = await naEmpresa(pedido, async (c) => {
      const m = await noAlcance(c, pedido, id, "editar");
      if (!m || m.situacao === "apagada") return null;
      await apagarMemoria(c, { pessoaId: eu.pessoaId, agenteId: null, pedidaPor: eu.pessoaId }, id);
      return m;
    });
    if (!feito) return naoEncontrada(resposta);
    await registrar(pedido, "memoria.apagou", id, { escopo: feito.escopo });
    return resposta.code(204).send();
  });

  app.post("/memorias/:id/desfazer", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrada(resposta);
    const memoria = await naEmpresa(pedido, async (c) =>
      (await noAlcance(c, pedido, id, "editar")) ? desfazerMemoria(c, id) : null,
    );
    if (!memoria)
      return resposta
        .code(409)
        .send({ code: "NADA_A_DESFAZER", message: "Não há o que desfazer nesta memória." });
    await registrar(pedido, "memoria.desfez", id);
    return { memoria };
  });

  app.post("/memorias/:id/decisao", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrada(resposta);
    const r = conferirDecisaoDaMemoria(pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const eu = quem(pedido);
    const feito = await naEmpresa(pedido, async (c): Promise<Memoria | "sem_permissao" | null> => {
      const m = await buscarMemoria(c, id);
      if (m?.situacao !== "aguardando_aprovacao") return null;
      const area = (
        await c.query<{ aprovador_area: string | null }>(
          "select aprovador_area from memorias where id = $1 and empresa_id = empresa_ativa()",
          [id],
        )
      ).rows[0]?.aprovador_area;
      if (!(await eAdministradorOuGestor(c, eu.pessoaId, area ?? null))) return "sem_permissao";
      return decidirMemoria(c, eu.pessoaId, id, r.valor.decisao, r.valor.texto);
    });
    if (feito === "sem_permissao")
      return resposta.code(403).send({
        code: "SEM_PERMISSAO",
        message: "Só o gestor da área ou um administrador decide esta memória.",
      });
    if (!feito) return naoEncontrada(resposta);
    await registrar(pedido, r.valor.decisao === "aprovar" ? "memoria.aprovou" : "memoria.recusou", id, {
      ...(r.valor.texto !== undefined ? { corrigiu: true } : {}),
    });
    return { memoria: feito };
  });

  // O recibo de uma execução (quais memórias foram para o contexto), para os passos do agente.
  // M12-05 (decisão 0124): os achados da manutenção de madrugada. Ver: quem edita a memória da empresa toda (o
  // administrador e quem ele deu "tudo"); decidir o responsável: só o administrador.
  const daEmpresaToda = (pedido: FastifyRequest) => {
    const a = acessoDo(pedido);
    return (
      a.permissoes.perfil === "administrador" || a.permissoes.modulos.get("memoria")?.acoes.editar === "tudo"
    );
  };
  app.get("/memorias/achados", logado, async (pedido, resposta) => {
    if (!daEmpresaToda(pedido))
      return resposta
        .code(403)
        .send({ code: "SEM_PERMISSAO", message: "Só quem cuida da memória da empresa." });
    return naEmpresa(pedido, (c) => achadosDaMemoria(c));
  });
  app.post("/memorias/achados/repetidos/:id/descartar", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!daEmpresaToda(pedido))
      return resposta
        .code(403)
        .send({ code: "SEM_PERMISSAO", message: "Só quem cuida da memória da empresa." });
    if (!UUID.test(id))
      return resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Sugestão não encontrada." });
    const feita = await naEmpresa(pedido, async (c) => {
      const r = await c.query(
        `update sugestoes_de_juntar set situacao = 'descartada', decidida_por = $2, decidida_em = now()
          where empresa_id = empresa_ativa() and id = $1 and situacao = 'pendente'`,
        [id, acessoDo(pedido).sessao.pessoa.id],
      );
      return (r.rowCount ?? 0) > 0;
    });
    if (!feita)
      return resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Sugestão não encontrada." });
    const { sessao } = acessoDo(pedido);
    await auditar(
      poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao: "contato.descartou_repetido",
        alvo: { tipo: "contato", id },
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        detalhes: {},
      },
      pedido.log,
    );
    return { ok: true };
  });
  app.post("/memorias/responsavel", logado, async (pedido, resposta) => {
    const a = acessoDo(pedido);
    if (a.permissoes.perfil !== "administrador")
      return resposta.code(403).send({ code: "SEM_PERMISSAO", message: "Só o administrador escolhe." });
    const r = conferir(PedidoDoResponsavelPelaMemoria, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const pessoaId = r.valor.pessoaId;
    const ok = await naEmpresa(pedido, async (c) => {
      if (pessoaId) {
        const v = await c.query(
          "select 1 from vinculos where empresa_id = empresa_ativa() and pessoa_id = $1 and situacao = 'ativo'",
          [pessoaId],
        );
        if (v.rows.length === 0) return false;
      }
      await c.query("update empresas set responsavel_pela_memoria = $1 where id = empresa_ativa()", [
        pessoaId,
      ]);
      return true;
    });
    if (!ok)
      return resposta.code(400).send({ code: "RECUSADO", message: "Escolha uma pessoa ativa da empresa." });
    await registrar(pedido, "memoria.escolheu_responsavel", a.sessao.empresaId, { pessoaId });
    return { responsavelId: pessoaId };
  });

  app.get(
    "/execucoes/:id/memorias",
    { preHandler: verificador.exigir("agentes", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id))
        return resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Execução não encontrada." });
      return {
        memorias: await naEmpresa(pedido, async (c) =>
          reciboDaExecucao(c, id, await alcanceDaPessoa(c, quem(pedido), "ver")),
        ),
      };
    },
  );
}
