/**
 * Rotas das ações da ficha do chamado (M11-03, decisão 0104): juntar e dividir (editar), a tarefa do chamado (criar no
 * atendimento e nas tarefas) e as respostas prontas (ver; cuidar delas é "aprovar", do administrador e do gestor da
 * área). Cada ação vira evento de auditoria, sem texto.
 */
import {
  conferir,
  PedidoDeDividirChamado,
  PedidoDeJuntarChamados,
  PedidoDeRespostaProntaDoChamado,
  PedidoDeTarefaDoChamado,
  type Problema,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, filtroDaAcao, type Verificador } from "../permissoes/verificar.ts";
import {
  dividirChamado,
  juntarChamados,
  listarRespostasProntas,
  respostasProntasDoChamado,
  tarefaDoChamado,
} from "./acoes.ts";
import { type AcaoNoAtendimento, buscarChamado, quemOlhaChamados, RecusaDoAtendimento } from "./servico.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

const naoEncontrado = (resposta: FastifyReply, o = "Chamado") =>
  resposta.code(404).send({ code: "NAO_ENCONTRADO", message: `${o} não encontrado.` });

interface LinhaDaResposta {
  id: string;
  nome: string;
  texto: string;
  categoria_id: string | null;
}

export function registrarRotasDasAcoes(
  app: FastifyInstance,
  verificador: Verificador,
  poolApp: pg.Pool,
): void {
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  const olha = (pedido: FastifyRequest, acao: AcaoNoAtendimento) => {
    const { sessao, permissoes } = acessoDo(pedido);
    return quemOlhaChamados(permissoes, sessao.pessoa.id, acao);
  };
  const autor = (pedido: FastifyRequest) => ({ pessoaId: acessoDo(pedido).sessao.pessoa.id, agenteId: null });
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
  const comRecusa = async (resposta: FastifyReply, trabalho: () => Promise<unknown>) => {
    try {
      return await trabalho();
    } catch (erro) {
      if (erro instanceof RecusaDoAtendimento)
        return resposta.code(400).send({ code: "RECUSADO", message: erro.message });
      const restricao = (erro as { constraint?: string }).constraint;
      if (restricao === "respostas_prontas_nome_unico")
        return resposta
          .code(400)
          .send({ code: "REPETIDA", message: "Já existe uma resposta com esse atalho." });
      if (restricao === "respostas_prontas_categoria")
        return resposta
          .code(400)
          .send({ code: "RECUSADO", message: "Essa categoria não existe nesta empresa." });
      throw erro;
    }
  };
  const idDe = (pedido: FastifyRequest) => (pedido.params as { id: string }).id;

  app.post(
    "/atendimento/chamados/:id/juntar",
    { preHandler: verificador.exigir("atendimento", "editar") },
    async (pedido, resposta) => {
      const id = idDe(pedido);
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const r = conferir(PedidoDeJuntarChamados, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const chamado = await naEmpresa(pedido, (c) =>
          juntarChamados(
            c,
            [olha(pedido, "editar"), olha(pedido, "ver")],
            autor(pedido),
            id,
            r.valor.chamadoIds,
          ),
        );
        if (!chamado) return naoEncontrado(resposta);
        await registrar(
          pedido,
          "chamado.juntou",
          { tipo: "chamado", id },
          { chamadoIds: r.valor.chamadoIds },
        );
        return { chamado };
      });
    },
  );

  app.post(
    "/atendimento/chamados/:id/dividir",
    { preHandler: verificador.exigir("atendimento", "editar") },
    async (pedido, resposta) => {
      const id = idDe(pedido);
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const r = conferir(PedidoDeDividirChamado, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const eu = acessoDo(pedido).sessao.pessoa.id;
      // Quem só alcança "os meus" não passa o chamado novo para outra pessoa (deixaria de vê-lo).
      if (olha(pedido, "criar").alcance === "meus" && r.valor.responsavelPessoaId !== eu)
        return resposta
          .code(400)
          .send({ code: "RECUSADO", message: "Você só pode dividir em chamados que fiquem com você." });
      return comRecusa(resposta, async () => {
        const feito = await naEmpresa(pedido, (c) =>
          dividirChamado(c, [olha(pedido, "editar"), olha(pedido, "ver")], autor(pedido), id, r.valor),
        );
        if (!feito) return naoEncontrado(resposta);
        await registrar(pedido, "chamado.dividiu", { tipo: "chamado", id }, { chamadoId: feito.novo.id });
        await registrar(
          pedido,
          "chamado.criou",
          { tipo: "chamado", id: feito.novo.id },
          { origem: "equipe" },
        );
        return resposta.code(201).send({ chamado: feito.origem, novo: feito.novo });
      });
    },
  );

  // A tarefa do chamado pede "criar" no atendimento e nas tarefas.
  app.post(
    "/atendimento/chamados/:id/tarefas",
    { preHandler: verificador.exigir("atendimento", "criar") },
    async (pedido, resposta) => {
      const id = idDe(pedido);
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const r = conferir(PedidoDeTarefaDoChamado, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao, permissoes } = acessoDo(pedido);
      const filtro = filtroDaAcao(permissoes, sessao.pessoa.id, "tarefas", "criar");
      if (!filtro)
        return resposta
          .code(403)
          .send({ code: "SEM_PERMISSAO", message: "Você não tem permissão para criar tarefas." });
      return comRecusa(resposta, async () => {
        const feito = await naEmpresa(pedido, (c) =>
          tarefaDoChamado(
            c,
            [olha(pedido, "criar"), olha(pedido, "ver")],
            { tipo: "pessoa", pessoaId: sessao.pessoa.id, filtro, projetos: "nenhum" },
            autor(pedido),
            id,
            r.valor,
          ),
        );
        if (!feito) return naoEncontrado(resposta);
        await registrar(pedido, "tarefa.criou", { tipo: "tarefa", id: feito.tarefaId }, { chamadoId: id });
        await registrar(
          pedido,
          "chamado.criou_tarefa",
          { tipo: "chamado", id },
          { tarefaId: feito.tarefaId },
        );
        return resposta.code(201).send({ chamado: feito.chamado, tarefaId: feito.tarefaId });
      });
    },
  );

  // As respostas prontas deste chamado, já preenchidas (as da categoria dele primeiro).
  app.get(
    "/atendimento/chamados/:id/respostas-prontas",
    { preHandler: verificador.exigir("atendimento", "ver") },
    async (pedido, resposta) => {
      const id = idDe(pedido);
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const respostas = await naEmpresa(pedido, async (c) => {
        const chamado = await buscarChamado(c, [olha(pedido, "ver")], id);
        return chamado ? respostasProntasDoChamado(c, chamado, acessoDo(pedido).sessao.pessoa.id) : null;
      });
      return respostas ? { respostas } : naoEncontrado(resposta);
    },
  );

  // A lista da empresa é a mesma da caixa (M8-04): aqui, com a categoria do chamado.
  app.get(
    "/atendimento/respostas-prontas",
    { preHandler: verificador.exigir("atendimento", "ver") },
    async (pedido) => ({
      respostas: await naEmpresa(pedido, (c) => listarRespostasProntas(c)),
      podeCuidar: olha(pedido, "aprovar").alcance !== "nada",
    }),
  );

  const gravarResposta = async (pedido: FastifyRequest, resposta: FastifyReply, id: string | null) => {
    const r = conferir(PedidoDeRespostaProntaDoChamado, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const feita = await naEmpresa(pedido, async (c) => {
        const valores = [r.valor.nome, r.valor.texto.trim(), r.valor.categoriaId ?? null];
        const l = id
          ? await c.query<LinhaDaResposta>(
              `update respostas_prontas set nome = $2, texto = $3, categoria_id = $4, atualizada_em = now()
                where id = $1 and empresa_id = empresa_ativa() returning id, nome, texto, categoria_id`,
              [id, ...valores],
            )
          : await c.query<LinhaDaResposta>(
              `insert into respostas_prontas (empresa_id, nome, texto, categoria_id, criada_por)
               values (empresa_ativa(), $1, $2, $3, $4) returning id, nome, texto, categoria_id`,
              [...valores, acessoDo(pedido).sessao.pessoa.id],
            );
        const linha = l.rows[0];
        if (!linha) return null;
        return (await listarRespostasProntas(c)).find((x) => x.id === linha.id) ?? null;
      });
      if (!feita) return naoEncontrado(resposta, "Resposta");
      await registrar(pedido, id ? "resposta_pronta.editou" : "resposta_pronta.criou", {
        tipo: "resposta_pronta",
        id: feita.id,
      });
      return resposta.code(id ? 200 : 201).send({ resposta: feita });
    });
  };

  app.post(
    "/atendimento/respostas-prontas",
    { preHandler: verificador.exigir("atendimento", "aprovar") },
    (pedido, resposta) => gravarResposta(pedido, resposta, null),
  );

  app.post(
    "/atendimento/respostas-prontas/:id",
    { preHandler: verificador.exigir("atendimento", "aprovar") },
    async (pedido, resposta) => {
      const id = idDe(pedido);
      if (!UUID.test(id)) return naoEncontrado(resposta, "Resposta");
      return gravarResposta(pedido, resposta, id);
    },
  );

  app.delete(
    "/atendimento/respostas-prontas/:id",
    { preHandler: verificador.exigir("atendimento", "aprovar") },
    async (pedido, resposta) => {
      const id = idDe(pedido);
      if (!UUID.test(id)) return naoEncontrado(resposta, "Resposta");
      const ok = await naEmpresa(pedido, async (c) => {
        const r = await c.query(
          "delete from respostas_prontas where id = $1 and empresa_id = empresa_ativa()",
          [id],
        );
        return (r.rowCount ?? 0) > 0;
      });
      if (!ok) return naoEncontrado(resposta, "Resposta");
      await registrar(pedido, "resposta_pronta.apagou", { tipo: "resposta_pronta", id });
      return { ok: true };
    },
  );
}
