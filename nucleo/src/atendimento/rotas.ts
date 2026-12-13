/**
 * Rotas do atendimento (M11-01, decisão 0102). Módulo de permissão "atendimento": ver, criar (abrir chamado, responder
 * e escrever nota), editar (mudar situação, prioridade, responsável e itens ligados) e aprovar (configurar). O alcance
 * vira o filtro. Cada mudança vira evento de auditoria, sem o texto do chamado.
 */
import {
  ConfiguracaoDoAtendimento,
  conferir,
  conferirPedidoDeChamado,
  conferirPedidoDeMudarChamado,
  FiltroDeChamados,
  PedidoDeConversaNoChamado,
  PedidoDeEscreverNoChamado,
  type Problema,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { quemOlhaContatos } from "../contatos/servico.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import {
  type AcaoNoAtendimento,
  acontecimentosDoChamado,
  buscarChamado,
  configuracaoDoAtendimento,
  conversaNoChamado,
  criarChamado,
  escreverNoChamado,
  listarChamados,
  mudarChamado,
  quemOlhaChamados,
  RecusaDoAtendimento,
  salvarConfiguracaoDoAtendimento,
} from "./servico.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

const naoEncontrado = (resposta: FastifyReply) =>
  resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Chamado não encontrado." });

export function registrarRotasDoAtendimento(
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
  const registrar = (pedido: FastifyRequest, acao: string, id: string, detalhes = {}) => {
    const { sessao } = acessoDo(pedido);
    return auditar(
      poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao,
        alvo: { tipo: "chamado", id },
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
      throw erro;
    }
  };

  app.get(
    "/atendimento/chamados",
    { preHandler: verificador.exigir("atendimento", "ver") },
    async (pedido, resposta) => {
      const q = { ...(pedido.query as Record<string, string>) };
      for (const k of Object.keys(q)) if (q[k] === "") delete q[k];
      const r = conferir(FiltroDeChamados, q);
      if (!r.ok) return invalido(resposta, r.problemas);
      return { chamados: await naEmpresa(pedido, (c) => listarChamados(c, [olha(pedido, "ver")], r.valor)) };
    },
  );

  app.post(
    "/atendimento/chamados",
    { preHandler: verificador.exigir("atendimento", "criar") },
    async (pedido, resposta) => {
      const r = conferirPedidoDeChamado(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao, permissoes } = acessoDo(pedido);
      // Quem só alcança "os meus" não passa o chamado que abre para outra pessoa (deixaria de vê-lo).
      if (
        olha(pedido, "criar").alcance === "meus" &&
        r.valor.responsavelPessoaId &&
        r.valor.responsavelPessoaId !== sessao.pessoa.id
      )
        return resposta
          .code(400)
          .send({ code: "RECUSADO", message: "Você só pode abrir chamados que fiquem com você." });
      return comRecusa(resposta, async () => {
        const chamado = await naEmpresa(pedido, (c) =>
          criarChamado(c, autor(pedido), r.valor, "equipe", {
            olhamContatos: [quemOlhaContatos(permissoes, sessao.pessoa.id, "ver")],
          }),
        );
        await registrar(pedido, "chamado.criou", chamado.id, { origem: "equipe" });
        return resposta.code(201).send({ chamado });
      });
    },
  );

  app.get(
    "/atendimento/chamados/:id",
    { preHandler: verificador.exigir("atendimento", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const feito = await naEmpresa(pedido, async (c) => {
        const chamado = await buscarChamado(c, [olha(pedido, "ver")], id);
        return chamado ? { chamado, acontecimentos: await acontecimentosDoChamado(c, id) } : null;
      });
      return feito ?? naoEncontrado(resposta);
    },
  );

  app.post(
    "/atendimento/chamados/:id",
    { preHandler: verificador.exigir("atendimento", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const r = conferirPedidoDeMudarChamado(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const feito = await naEmpresa(pedido, (c) =>
          mudarChamado(c, [olha(pedido, "editar"), olha(pedido, "ver")], autor(pedido), id, r.valor),
        );
        if (!feito) return naoEncontrado(resposta);
        if (feito.campos.length > 0)
          await registrar(pedido, "chamado.mudou", id, {
            campos: feito.campos,
            ...(feito.chamado.situacao !== feito.situacaoAntes
              ? { de: feito.situacaoAntes, para: feito.chamado.situacao }
              : {}),
          });
        return { chamado: feito.chamado };
      });
    },
  );

  app.post(
    "/atendimento/chamados/:id/escrever",
    { preHandler: verificador.exigir("atendimento", "criar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const r = conferir(PedidoDeEscreverNoChamado, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      if (!r.valor.texto.trim())
        return invalido(resposta, [{ caminho: "/texto", mensagem: "escreva o texto" }]);
      return comRecusa(resposta, async () => {
        const chamado = await naEmpresa(pedido, (c) =>
          escreverNoChamado(c, [olha(pedido, "criar"), olha(pedido, "ver")], autor(pedido), id, r.valor),
        );
        if (!chamado) return naoEncontrado(resposta);
        await registrar(pedido, r.valor.tipo === "resposta" ? "chamado.respondeu" : "chamado.anotou", id);
        return { chamado };
      });
    },
  );

  app.post(
    "/atendimento/chamados/:id/conversas",
    { preHandler: verificador.exigir("atendimento", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const r = conferir(PedidoDeConversaNoChamado, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const feito = await naEmpresa(pedido, (c) =>
          conversaNoChamado(c, [olha(pedido, "editar"), olha(pedido, "ver")], autor(pedido), id, r.valor),
        );
        if (!feito) return naoEncontrado(resposta);
        if (feito.mudou)
          await registrar(pedido, r.valor.ligar ? "chamado.ligou" : "chamado.desligou", id, {
            conversaId: r.valor.conversaId,
          });
        return { chamado: feito.chamado };
      });
    },
  );

  app.get(
    "/atendimento/configuracao",
    { preHandler: verificador.exigir("atendimento", "ver") },
    async (pedido) => ({ configuracao: await naEmpresa(pedido, configuracaoDoAtendimento) }),
  );

  app.post(
    "/atendimento/configuracao",
    { preHandler: verificador.exigir("atendimento", "aprovar") },
    async (pedido, resposta) => {
      // "aprovar" é do administrador e do gestor da área atendimento (o membro não configura).
      const r = conferir(ConfiguracaoDoAtendimento, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const configuracao = await naEmpresa(pedido, (c) => salvarConfiguracaoDoAtendimento(c, r.valor));
      const { sessao } = acessoDo(pedido);
      await auditar(
        poolApp,
        {
          empresaId: sessao.empresaId,
          ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
          acao: "atendimento.configurou",
          alvo: { tipo: "empresa", id: sessao.empresaId },
          origem: origemDoPedido(pedido),
          rastreio: pedido.id,
          detalhes: { diasParaFechar: configuracao.diasParaFechar },
        },
        pedido.log,
      );
      return { configuracao };
    },
  );
}
