/**
 * Rotas das cobranças (M10-05, decisão 0088):
 * - ver: as cobranças de um lançamento que a pessoa vê;
 * - editar: gerar, segunda via e cancelar, no alcance de "editar" e com o segundo fator ligado (como dar baixa);
 * - editar: marcar a cobrança como mandada ao contato (a mensagem sai pela rota das conversas, com as regras delas);
 * - editar: mandar a cobrança ao contato por e-mail (ajuste de 12/12/2026), pela fila dos e-mails ao cliente;
 * - links de pagamento avulsos: ver com "ver"; criar e desativar com "editar" e o segundo fator.
 */
import {
  conferir,
  PedidoDeCobranca,
  PedidoDeCobrancaEnviada,
  PedidoDeCobrancaPorEmail,
  PedidoDeLinkDePagamento,
  PedidoDeSegundaVia,
  type Problema,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { temSegundoFator } from "../acesso/dois-fatores.ts";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import type { Cofre } from "../contas-de-ia/cofre.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import {
  buscarCobranca,
  cancelarCobranca,
  criarLinkDePagamento,
  desativarLinkDePagamento,
  enviarCobrancaPorEmail,
  gerarCobranca,
  listarCobrancas,
  listarLinksDePagamento,
  registrarEnvio,
} from "./cobrancas.ts";
import { emailDoContato, listarEmailsDoLancamento } from "./emails.ts";
import { buscarLancamento, hojeNaEmpresa } from "./lancamentos.ts";
import { conectoresDeVerdade, type FabricaDeConectores } from "./pagamentos.ts";
import { canaisDaConta } from "./regras-da-cobranca.ts";
import { RecusaDoFinanceiro } from "./servico.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface OpcoesDasCobrancas {
  verificador: Verificador;
  poolApp: pg.Pool;
  /** Sem o cofre, não há chave do gateway: gerar e cancelar recusam. */
  cofre: Cofre | null;
  conectores?: FabricaDeConectores;
}

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

const naoEncontrado = (resposta: FastifyReply, o = "Lançamento") =>
  resposta.code(404).send({ code: "NAO_ENCONTRADO", message: `${o} não encontrado.` });

export function registrarRotasDasCobrancas(app: FastifyInstance, o: OpcoesDasCobrancas): void {
  const { verificador, poolApp, cofre } = o;
  const conectores = o.conectores ?? conectoresDeVerdade;
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  const registrar = (
    pedido: FastifyRequest,
    acao: string,
    id: string,
    detalhes: Record<string, unknown>,
    tipo = "lancamento_financeiro",
  ) => {
    const { sessao } = acessoDo(pedido);
    return auditar(
      poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao,
        alvo: { tipo, id },
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        detalhes,
      },
      pedido.log,
    );
  };
  const exigir = (acao: "ver" | "editar") => ({ preHandler: verificador.exigir("financeiro", acao) });
  /** Gerar, segunda via e cancelar: com o cofre e o segundo fator. */
  const podeMexer = (pedido: FastifyRequest, resposta: FastifyReply) => {
    if (!temSegundoFator(acessoDo(pedido).sessao.estado.dois)) {
      resposta.code(403).send({
        code: "SEGUNDO_FATOR_NECESSARIO",
        message: "Para gerar e cancelar cobranças e links, ligue a verificação em duas etapas na sua conta.",
      });
      return false;
    }
    if (!cofre) {
      resposta
        .code(503)
        .send({ code: "PAGAMENTOS_DESLIGADOS", message: "As cobranças estão desligadas neste ambiente." });
      return false;
    }
    return true;
  };
  const comRecusa = async (resposta: FastifyReply, trabalho: () => Promise<unknown>) => {
    try {
      return await trabalho();
    } catch (erro) {
      if (erro instanceof RecusaDoFinanceiro)
        return resposta.code(400).send({ code: "RECUSADO", message: erro.message });
      throw erro;
    }
  };

  app.get("/financeiro/lancamentos/:id/cobrancas", exigir("ver"), async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    const { filtro } = acessoDo(pedido);
    // Com os canais da cobrança da conta e se o contato tem e-mail: o "Enviar ao contato" já vem com eles marcados.
    const feito = await naEmpresa(pedido, async (c) => {
      const l = await buscarLancamento(c, id, filtro, await hojeNaEmpresa(c));
      if (!l) return null;
      return {
        cobrancas: await listarCobrancas(c, id),
        canais: await canaisDaConta(c, id),
        contatoTemEmail: l.contatoId ? (await emailDoContato(c, l.contatoId)) !== null : false,
      };
    });
    return feito ?? naoEncontrado(resposta);
  });

  // Os e-mails ao cliente da conta (M10-13): venda fechada e fatura do período, com a situação de cada um.
  app.get("/financeiro/lancamentos/:id/emails", exigir("ver"), async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    const { filtro } = acessoDo(pedido);
    const emails = await naEmpresa(pedido, async (c) =>
      (await buscarLancamento(c, id, filtro, await hojeNaEmpresa(c)))
        ? listarEmailsDoLancamento(c, id)
        : null,
    );
    return emails ? { emails } : naoEncontrado(resposta);
  });

  app.post("/financeiro/lancamentos/:id/cobrancas", exigir("editar"), async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    const r = conferir(PedidoDeCobranca, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    if (!podeMexer(pedido, resposta)) return resposta;
    const { filtro, sessao } = acessoDo(pedido);
    return comRecusa(resposta, async () => {
      const cobranca = await naEmpresa(pedido, async (c) => {
        const hoje = await hojeNaEmpresa(c);
        const l = await buscarLancamento(c, id, filtro, hoje);
        if (!l) return null;
        return gerarCobranca(
          c,
          { cofre: cofre as Cofre, conectores },
          sessao.empresaId,
          { pessoaId: sessao.pessoa.id, agenteId: null },
          l,
          r.valor,
          hoje,
        );
      });
      if (!cobranca) return naoEncontrado(resposta);
      await registrar(pedido, "financeiro.gerou_cobranca", id, {
        cobrancaId: cobranca.id,
        forma: cobranca.forma,
      });
      return resposta.code(201).send({ cobranca });
    });
  });

  /** A cobrança e o lançamento dela, se a pessoa alcança o lançamento com "editar". */
  const daPessoa = async (c: pg.PoolClient, pedido: FastifyRequest, id: string) => {
    const cb = await buscarCobranca(c, id);
    if (!cb) return null;
    const hoje = await hojeNaEmpresa(c);
    const l = await buscarLancamento(c, cb.lancamentoId, acessoDo(pedido).filtro, hoje);
    return l ? { cb, l, hoje } : null;
  };

  app.post("/financeiro/cobrancas/:id/segunda-via", exigir("editar"), async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta, "Cobrança");
    const r = conferir(PedidoDeSegundaVia, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    if (!podeMexer(pedido, resposta)) return resposta;
    const { sessao } = acessoDo(pedido);
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, async (c) => {
        const achada = await daPessoa(c, pedido, id);
        if (!achada) return null;
        const s = { cofre: cofre as Cofre, conectores };
        await cancelarCobranca(c, s, sessao.empresaId, id);
        const cobranca = await gerarCobranca(
          c,
          s,
          sessao.empresaId,
          { pessoaId: sessao.pessoa.id, agenteId: null },
          achada.l,
          { forma: r.valor.forma ?? achada.cb.forma, vencimento: r.valor.vencimento },
          achada.hoje,
          id,
        );
        return { cobranca, lancamentoId: achada.l.id };
      });
      if (!feito) return naoEncontrado(resposta, "Cobrança");
      await registrar(pedido, "financeiro.gerou_segunda_via", feito.lancamentoId, {
        cobrancaId: feito.cobranca.id,
        substituiu: id,
      });
      return resposta.code(201).send({ cobranca: feito.cobranca });
    });
  });

  app.post("/financeiro/cobrancas/:id/cancelar", exigir("editar"), async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta, "Cobrança");
    if (!podeMexer(pedido, resposta)) return resposta;
    const { sessao } = acessoDo(pedido);
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, async (c) => {
        const achada = await daPessoa(c, pedido, id);
        if (!achada) return null;
        await cancelarCobranca(c, { cofre: cofre as Cofre, conectores }, sessao.empresaId, id);
        return { cobranca: await buscarCobranca(c, id), lancamentoId: achada.l.id };
      });
      if (!feito) return naoEncontrado(resposta, "Cobrança");
      await registrar(pedido, "financeiro.cancelou_cobranca", feito.lancamentoId, { cobrancaId: id });
      return { cobranca: feito.cobranca };
    });
  });

  app.post("/financeiro/cobrancas/:id/enviada", exigir("editar"), async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta, "Cobrança");
    const r = conferir(PedidoDeCobrancaEnviada, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const { sessao } = acessoDo(pedido);
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, async (c) => {
        const achada = await daPessoa(c, pedido, id);
        if (!achada) return null;
        const cobranca = await registrarEnvio(
          c,
          sessao.pessoa.id,
          id,
          r.valor.conversaId,
          r.valor.mensagemId,
        );
        return { cobranca, lancamentoId: achada.l.id };
      });
      if (!feito) return naoEncontrado(resposta, "Cobrança");
      await registrar(pedido, "financeiro.enviou_cobranca", feito.lancamentoId, {
        cobrancaId: id,
        conversaId: r.valor.conversaId,
      });
      return { cobranca: feito.cobranca };
    });
  });

  // Mandar a cobrança por e-mail (ajuste de 12/12/2026): o e-mail sai pela fila dos e-mails ao cliente.
  app.post("/financeiro/cobrancas/:id/email", exigir("editar"), async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta, "Cobrança");
    const r = conferir(PedidoDeCobrancaPorEmail, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const { sessao } = acessoDo(pedido);
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, async (c) => {
        const achada = await daPessoa(c, pedido, id);
        if (!achada) return null;
        const { cobranca, emailId } = await enviarCobrancaPorEmail(c, sessao.pessoa.id, id, r.valor.texto);
        return { cobranca, emailId, lancamentoId: achada.l.id };
      });
      if (!feito) return naoEncontrado(resposta, "Cobrança");
      await registrar(pedido, "financeiro.enviou_cobranca", feito.lancamentoId, {
        cobrancaId: id,
        meio: "email",
        emailId: feito.emailId,
      });
      return { cobranca: feito.cobranca };
    });
  });

  app.get("/financeiro/links-de-pagamento", exigir("ver"), async (pedido) => {
    const links = await naEmpresa(pedido, (c) => listarLinksDePagamento(c));
    return { links };
  });

  app.post("/financeiro/links-de-pagamento", exigir("editar"), async (pedido, resposta) => {
    const r = conferir(PedidoDeLinkDePagamento, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    if (!podeMexer(pedido, resposta)) return resposta;
    const { sessao } = acessoDo(pedido);
    return comRecusa(resposta, async () => {
      const link = await naEmpresa(pedido, (c) =>
        criarLinkDePagamento(
          c,
          { cofre: cofre as Cofre, conectores },
          sessao.empresaId,
          sessao.pessoa.id,
          r.valor,
        ),
      );
      await registrar(
        pedido,
        "financeiro.criou_link_de_pagamento",
        link.id,
        { forma: link.forma, doCatalogo: !!link.itemDoCatalogoId },
        "link_de_pagamento",
      );
      return resposta.code(201).send({ link });
    });
  });

  app.post("/financeiro/links-de-pagamento/:id/desativar", exigir("editar"), async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta, "Link");
    if (!podeMexer(pedido, resposta)) return resposta;
    const { sessao } = acessoDo(pedido);
    return comRecusa(resposta, async () => {
      const link = await naEmpresa(pedido, (c) =>
        desativarLinkDePagamento(c, { cofre: cofre as Cofre, conectores }, sessao.empresaId, id),
      );
      if (!link) return naoEncontrado(resposta, "Link");
      await registrar(pedido, "financeiro.desativou_link_de_pagamento", id, {}, "link_de_pagamento");
      return { link };
    });
  });
}
