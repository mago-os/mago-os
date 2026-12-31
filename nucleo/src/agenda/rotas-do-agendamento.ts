/**
 * Rotas do link de agendamento (M13-05, decisão 0156).
 *
 * Com login: o próprio link (Perfil › Agendamento) e os links de uma reunião (no evento, no negócio, no chamado).
 * Sem login: a página do link (/publico/agendamentos/*), com os horários livres, o desafio contra robôs e a marcação; e
 * o "Remarcar" da página do convite da M13-04 (/publico/convites/:codigo/horarios e /remarcar), com os horários livres.
 */
import { createHash } from "node:crypto";
import {
  type AcaoDoAgendamento,
  conferir,
  conferirPedidoDeLinkDeReuniao,
  conferirPedidoDeMarcacao,
  conferirPedidoDoMeuLink,
  DIFICULDADE_DO_AGENDAMENTO,
  PedidoDeRemarcarPeloLink,
  type Problema,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { limitarPedidos } from "../acesso/limite-de-pedidos.ts";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { criarDesafio, desafioValido, provaValida } from "../conversas/balao.ts";
import { comEmpresa, comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import {
  contarTentativa,
  criarLinkDeReuniao,
  HorarioPego,
  horariosDoLinkPublico,
  horariosParaRemarcar,
  LimiteDoAgendamento,
  linkDoCodigo,
  linkDoEndereco,
  linksDeReuniaoDe,
  marcarPeloLink,
  meuLink,
  mudarMeuLink,
  type OpcoesDoAgendamento,
  paginaDoLink,
  pessoasDoEvento,
  pessoasDoLinkParaConferir,
  remarcarPeloLink,
} from "./agendamento.ts";
import { codigoDoConvite, conviteDoCodigo } from "./contatos-do-evento.ts";
import { RecusaDaAgenda } from "./servico.ts";

const ID = /^[0-9a-f-]{36}$/i;
const DIA = /^\d{4}-\d{2}-\d{2}$/;

export interface OpcoesDoLinkDeAgendamento extends OpcoesDoAgendamento {
  poolApp: pg.Pool;
  poolAcesso: pg.Pool;
  verificador: Verificador;
  /** Lê na hora as agendas do Google das pessoas, antes de confirmar (sem o Google ligado, não faz nada). */
  lerGoogle?: (empresaId: string, pessoas: string[]) => Promise<void>;
}

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

function fusoValido(fuso: unknown): fuso is string {
  if (typeof fuso !== "string" || fuso.length < 1 || fuso.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: fuso });
    return true;
  } catch {
    return false;
  }
}

/** O período pedido (?de=AAAA-MM-DD&fuso=...). */
function periodo(pedido: FastifyRequest): { de?: string; fuso: string } | null {
  const q = pedido.query as { de?: string; fuso?: string };
  if (!fusoValido(q.fuso)) return null;
  if (q.de !== undefined && !DIA.test(q.de)) return null;
  return q.de ? { de: q.de, fuso: q.fuso } : { fuso: q.fuso };
}

export function registrarRotasDoAgendamento(app: FastifyInstance, o: OpcoesDoLinkDeAgendamento): void {
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(o.poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  const registrar = (
    pedido: FastifyRequest,
    acao: AcaoDoAgendamento,
    alvo: { tipo: string; id: string },
    detalhes = {},
  ) => {
    const { sessao } = acessoDo(pedido);
    return auditar(
      o.poolApp,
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
  const tratar = async <T>(resposta: FastifyReply, trabalho: () => Promise<T>) => {
    try {
      return await trabalho();
    } catch (erro) {
      if (erro instanceof RecusaDaAgenda)
        return resposta.code(400).send({ code: "PEDIDO_RECUSADO", message: erro.message });
      throw erro;
    }
  };

  // ------------------------------------------------------------------------------------------------ com login

  app.get("/agenda/meu-link", { preHandler: o.verificador.exigir("agenda", "criar") }, async (pedido) =>
    naEmpresa(pedido, (c) => meuLink(c, o, acessoDo(pedido).sessao.pessoa.id)),
  );

  app.patch(
    "/agenda/meu-link",
    { preHandler: o.verificador.exigir("agenda", "criar") },
    async (pedido, resposta) => {
      const r = conferirPedidoDoMeuLink(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const feito = await tratar(resposta, () =>
        naEmpresa(pedido, (c) => mudarMeuLink(c, o, acessoDo(pedido).sessao.pessoa.id, r.valor)),
      );
      if (feito && "id" in feito)
        await registrar(
          pedido,
          "link_de_agendamento.mudou",
          { tipo: "link_de_agendamento", id: feito.id },
          {
            campos: Object.keys(r.valor),
          },
        );
      return feito;
    },
  );

  app.post(
    "/agenda/links-de-reuniao",
    { preHandler: o.verificador.exigir("agenda", "criar") },
    async (pedido, resposta) => {
      const r = conferirPedidoDeLinkDeReuniao(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const feito = await tratar(resposta, () =>
        naEmpresa(pedido, (c) =>
          criarLinkDeReuniao(c, o, { pessoaId: acessoDo(pedido).sessao.pessoa.id }, r.valor),
        ),
      );
      if (feito && "id" in feito) {
        await registrar(pedido, "link_de_agendamento.criou_de_reuniao", {
          tipo: "link_de_agendamento",
          id: feito.id,
        });
        return resposta.code(201).send(feito);
      }
      return feito;
    },
  );

  app.get(
    "/agenda/links-de-reuniao",
    { preHandler: o.verificador.exigir("agenda", "ver") },
    async (pedido, resposta) => {
      const q = pedido.query as { negocioId?: string; chamadoId?: string };
      const negocioId = q.negocioId && ID.test(q.negocioId) ? q.negocioId : undefined;
      const chamadoId = q.chamadoId && ID.test(q.chamadoId) ? q.chamadoId : undefined;
      if (!negocioId && !chamadoId)
        return resposta
          .code(400)
          .send({ code: "PEDIDO_INVALIDO", message: "Informe o negócio ou o chamado." });
      return {
        links: await naEmpresa(pedido, (c) =>
          linksDeReuniaoDe(c, o, {
            ...(negocioId ? { negocioId } : {}),
            ...(chamadoId ? { chamadoId } : {}),
          }),
        ),
      };
    },
  );

  // ------------------------------------------------------------------------------------------------ sem login

  const limite = limitarPedidos(o.poolAcesso, {
    nome: "link-de-agendamento",
    janelaEmSegundos: 600,
    maximo: 120,
  });
  const naoEncontrado = (resposta: FastifyReply) =>
    resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Este link de agendamento não existe." });
  const alvoDo = (pedido: FastifyRequest) =>
    linkDoCodigo(o.poolApp, o.segredo, (pedido.params as { codigo: string }).codigo);
  const ipHash = (pedido: FastifyRequest) =>
    createHash("sha256")
      .update(`${o.segredo}:agendamento:${origemDoPedido(pedido).ip ?? "?"}`)
      .digest("hex");

  const pagina = async (alvo: { empresaId: string; linkId: string } | null, resposta: FastifyReply) => {
    if (!alvo) return naoEncontrado(resposta);
    const p = await comEmpresa(o.poolApp, alvo.empresaId, (c) => paginaDoLink(c, o, alvo.linkId));
    if (!p) return naoEncontrado(resposta);
    resposta.header("cache-control", "no-store");
    return { pagina: p };
  };

  app.get(
    "/publico/agendamentos/pessoa/:endereco/:apelido",
    { preHandler: limite },
    async (pedido, resposta) => {
      const { endereco, apelido } = pedido.params as { endereco: string; apelido: string };
      if (!/^[a-z0-9-]{1,40}$/.test(endereco) || !/^[a-z0-9-]{1,40}$/.test(apelido))
        return naoEncontrado(resposta);
      return pagina(await linkDoEndereco(o.poolApp, endereco, apelido), resposta);
    },
  );

  app.get("/publico/agendamentos/:codigo", { preHandler: limite }, async (pedido, resposta) =>
    pagina(await alvoDo(pedido), resposta),
  );

  app.get("/publico/agendamentos/:codigo/logo", { preHandler: limite }, async (pedido, resposta) => {
    const alvo = await alvoDo(pedido);
    if (!alvo) return naoEncontrado(resposta);
    const l = await comEmpresa(o.poolApp, alvo.empresaId, async (c) => {
      const r = await c.query<{ imagem: Buffer; tipo: string }>(
        "select imagem, tipo from logos_de_empresa where empresa_id = empresa_ativa()",
      );
      return r.rows[0] ?? null;
    });
    return l
      ? resposta.header("content-type", l.tipo).header("cache-control", "private, max-age=300").send(l.imagem)
      : naoEncontrado(resposta);
  });

  app.get("/publico/agendamentos/:codigo/horarios", { preHandler: limite }, async (pedido, resposta) => {
    const p = periodo(pedido);
    if (!p) return resposta.code(400).send({ code: "PEDIDO_INVALIDO", message: "Informe o fuso e o dia." });
    const alvo = await alvoDo(pedido);
    if (!alvo) return naoEncontrado(resposta);
    const h = await comEmpresa(o.poolApp, alvo.empresaId, (c) => horariosDoLinkPublico(c, alvo.linkId, p));
    if (!h) return naoEncontrado(resposta);
    resposta.header("cache-control", "no-store");
    return h;
  });

  app.get("/publico/agendamentos/:codigo/desafio", { preHandler: limite }, async (pedido, resposta) => {
    const alvo = await alvoDo(pedido);
    if (!alvo) return naoEncontrado(resposta);
    resposta.header("cache-control", "no-store");
    return { desafio: criarDesafio(o.segredo, alvo.linkId), dificuldade: DIFICULDADE_DO_AGENDAMENTO };
  });

  app.post(
    "/publico/agendamentos/:codigo/marcar",
    { preHandler: limite, bodyLimit: 8192 },
    async (pedido, resposta) => {
      const r = conferirPedidoDeMarcacao(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const alvo = await alvoDo(pedido);
      if (!alvo) return naoEncontrado(resposta);
      if (
        !desafioValido(o.segredo, alvo.linkId, r.valor.desafio) ||
        !provaValida(r.valor.desafio, r.valor.resposta, DIFICULDADE_DO_AGENDAMENTO)
      )
        return resposta.code(400).send({
          code: "PROVA_INVALIDA",
          message: "Não deu para confirmar. Recarregue a página e tente de novo.",
        });
      // A tentativa conta mesmo se não der certo (numa transação própria).
      try {
        await comEmpresa(o.poolApp, alvo.empresaId, (c) => contarTentativa(c, alvo.linkId, ipHash(pedido)));
      } catch (erro) {
        if (erro instanceof LimiteDoAgendamento)
          return resposta.code(429).send({ code: "MUITOS_PEDIDOS", message: erro.message });
        throw erro;
      }
      // O Google das pessoas, lido na hora (item 7), antes de travar.
      if (o.lerGoogle) {
        const pessoas = await comEmpresa(o.poolApp, alvo.empresaId, (c) =>
          pessoasDoLinkParaConferir(c, alvo.linkId),
        );
        await o.lerGoogle(alvo.empresaId, pessoas).catch(() => undefined);
      }
      try {
        const feito = await comEmpresa(o.poolApp, alvo.empresaId, (c) =>
          marcarPeloLink(c, alvo.linkId, r.valor),
        );
        await auditar(
          o.poolApp,
          {
            empresaId: alvo.empresaId,
            ator: { tipo: "sistema", servico: "link-de-agendamento" },
            acao: "evento.cliente_marcou",
            alvo: { tipo: "evento", id: feito.eventoId },
            origem: { canal: "sistema", ip: origemDoPedido(pedido).ip, aparelho: null },
            rastreio: pedido.id,
            detalhes: { linkId: alvo.linkId, contatoId: feito.contatoId, contatoNovo: feito.novo },
          },
          pedido.log,
        );
        return resposta
          .code(201)
          .send({ convite: codigoDoConvite(o.segredo, feito.chave), quando: feito.quando });
      } catch (erro) {
        if (erro instanceof HorarioPego)
          return resposta.code(409).send({ code: "HORARIO_PEGO", message: erro.message });
        if (erro instanceof LimiteDoAgendamento)
          return resposta.code(429).send({ code: "LIMITE_DO_LINK", message: erro.message });
        if (erro instanceof RecusaDaAgenda)
          return resposta.code(409).send({ code: "FECHADO", message: erro.message });
        throw erro;
      }
    },
  );

  // ------------------------------------------------------------------------------------------------ remarcar pelo convite

  const limiteDoConvite = limitarPedidos(o.poolAcesso, {
    nome: "convite-ao-contato",
    janelaEmSegundos: 600,
    maximo: 60,
  });
  const conviteDo = (pedido: FastifyRequest) =>
    conviteDoCodigo(o.poolApp, o.segredo, (pedido.params as { codigo: string }).codigo);
  const semConvite = (resposta: FastifyReply) =>
    resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Este convite não existe ou já venceu." });

  app.get("/publico/convites/:codigo/horarios", { preHandler: limiteDoConvite }, async (pedido, resposta) => {
    const p = periodo(pedido);
    if (!p) return resposta.code(400).send({ code: "PEDIDO_INVALIDO", message: "Informe o fuso e o dia." });
    const alvo = await conviteDo(pedido);
    if (!alvo) return semConvite(resposta);
    const h = await comEmpresa(o.poolApp, alvo.empresaId, (c) => horariosParaRemarcar(c, alvo.eventoId, p));
    resposta.header("cache-control", "no-store");
    // Nulo: este evento não remarca por aqui (série, dia inteiro, cancelado); a página mostra o pedido com recado.
    return { horarios: h };
  });

  app.post(
    "/publico/convites/:codigo/remarcar",
    { preHandler: limiteDoConvite, bodyLimit: 1024 },
    async (pedido, resposta) => {
      const r = conferir(PedidoDeRemarcarPeloLink, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const alvo = await conviteDo(pedido);
      if (!alvo) return semConvite(resposta);
      if (o.lerGoogle) {
        const pessoas = await comEmpresa(o.poolApp, alvo.empresaId, (c) => pessoasDoEvento(c, alvo.eventoId));
        await o.lerGoogle(alvo.empresaId, pessoas).catch(() => undefined);
      }
      try {
        const feito = await comEmpresa(o.poolApp, alvo.empresaId, (c) => remarcarPeloLink(c, alvo, r.valor));
        await auditar(
          o.poolApp,
          {
            empresaId: alvo.empresaId,
            ator: { tipo: "sistema", servico: "convite-publico" },
            acao: "evento.cliente_remarcou",
            alvo: { tipo: "evento", id: alvo.eventoId },
            origem: { canal: "sistema", ip: origemDoPedido(pedido).ip, aparelho: null },
            rastreio: pedido.id,
            detalhes: { contatoId: alvo.contatoId },
          },
          pedido.log,
        );
        return feito;
      } catch (erro) {
        if (erro instanceof HorarioPego)
          return resposta.code(409).send({ code: "HORARIO_PEGO", message: erro.message });
        if (erro instanceof RecusaDaAgenda)
          return resposta.code(409).send({ code: "FECHADO", message: erro.message });
        throw erro;
      }
    },
  );
}
