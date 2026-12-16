/**
 * Rotas do acesso ao portal do cliente (M11-07, decisão 0110).
 *
 * A equipe:
 * - Atendimento > Configurações > Portal do cliente: ver (atendimento.ver) e mudar (atendimento.aprovar).
 * - Na ficha do contato: ver o acesso (contatos.ver) e convidar, mudar o "vê tudo da organização" e tirar o acesso
 *   (contatos.editar), sempre no alcance de quem pede. Cada mudança vira evento de auditoria (sem e-mail nem link).
 *
 * O cliente (sem login da equipe, página em /portal/<endereço> e API em /publico/portal/<endereço>): pedir o link por e-mail ou o código pelo WhatsApp (resposta
 * sempre igual), entrar, ver quem está, sair, sair de todos os aparelhos e trocar o e-mail com código. A sessão vive no
 * cookie mago_portal (HttpOnly, SameSite=Strict, só no caminho /api/publico/portal/<endereço>). Os POST só aceitam a origem do
 * próprio Mago OS. Limites por endereço de internet, além do limite por cliente do serviço.
 */
import {
  conferir,
  PedidoDeAjusteNaEntrega,
  PedidoDeAnexoDoChamado,
  PedidoDeAprovarEntrega,
  PedidoDeChamadoNoPortal,
  PedidoDeCodigoDoPortal,
  PedidoDeComentarioComOCliente,
  PedidoDeConfiguracaoDoPortal,
  PedidoDeConfirmarCodigoDoPortal,
  PedidoDeConviteAoPortal,
  PedidoDeEntrarNoPortal,
  PedidoDeEntregaParaAprovar,
  PedidoDeLinkDoPortal,
  PedidoDeMudarAcessoAoPortal,
  PedidoDeNota,
  PedidoDeRespostaNoPortal,
  PedidoDeTrocarEmailNoPortal,
  PedidoDeVisibilidadeNoPortal,
  type Problema,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { limitarPedidos } from "../acesso/limite-de-pedidos.ts";
import type { Carteiro } from "../acesso/login.ts";
import { origemDoPedido } from "../acesso/rotas.ts";
import type { ServicosDosAnexos } from "../anexos/servico.ts";
import { responderPesquisa } from "../atendimento/satisfacao.ts";
import { guardarAnexoDoChamado, RecusaDoAtendimento } from "../atendimento/servico.ts";
import { auditar } from "../auditoria/registrar.ts";
import { buscarContato, quemOlhaContatos } from "../contatos/servico.ts";
import { comEmpresa, comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import { alcanceDeProjetoDo } from "../projetos/rotas.ts";
import { buscarProjeto } from "../projetos/servico.ts";
import { quemDoPedido } from "../tarefas/rotas.ts";
import { buscarTarefa } from "../tarefas/servico.ts";
import {
  acessoDoContato,
  type ClienteDaSessao,
  clienteDaSessao,
  clienteNoPortal,
  configuracaoDoPortal,
  confirmarTrocaDeEmail,
  convidarAoPortal,
  type EmailDoPortal,
  entrarNoPortal,
  mudarAcessoAoPortal,
  type OrigemNoPortal,
  pedirCodigoDoPortal,
  pedirLinkDoPortal,
  pedirTrocaDeEmail,
  portalPublico,
  RecusaDoPortal,
  sairDoPortal,
  salvarConfiguracaoDoPortal,
  tirarAcessoAoPortal,
} from "./acesso.ts";
import {
  abrirChamadoNoPortal,
  anexarNoPortal,
  anexoNoPortal,
  apagarNoPortal,
  categoriasNoPortal,
  chamadoNoPortal,
  chamadosNoPortal,
  encerrarNoPortal,
  inicioDoPortal,
  podeAnexarNoPortal,
  responderNoPortal,
} from "./chamados.ts";
import {
  AbaDesligada,
  contratosNoPortal,
  faturasNoPortal,
  pedirSegundaVia,
  propostasNoPortal,
  reciboNoPortal,
} from "./financeiro.ts";
import {
  anexoDaEntregaNoPortal,
  aprovarEntrega,
  cancelarEntrega,
  comentarComOCliente,
  comentarNoPortal,
  marcarVisibilidade,
  pedirAjuste,
  pedirAprovacao,
  pedirCodigoDaEntrega,
  projetoNoPortal,
  projetosNoPortal,
  tarefaNoPortal,
  tarefaNoPortalParaAEquipe,
  visibilidadeNoPortal,
} from "./projetos.ts";

export const COOKIE_DO_PORTAL = "mago_portal";
const ENDERECO = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const SEGUNDOS_DO_COOKIE = 30 * 24 * 60 * 60;

export interface OpcoesDoPortal {
  verificador: Verificador;
  poolApp: pg.Pool;
  /** O banco do login (os limites por endereço de internet ficam em acesso.limites). */
  poolAcesso: pg.Pool;
  carteiro: Pick<Carteiro, "enviarAoContato">;
  urlPublica: string;
  ambiente: "local" | "teste" | "producao";
  /** Leva a mensagem do código pelo WhatsApp à fila de envio. */
  enviar: (empresaId: string, mensagemId: string) => Promise<void>;
  /** O depósito e o antivírus, para os anexos do cliente nos chamados (M11-08). */
  arquivos?: ServicosDosAnexos | null;
  /** A página pública de uma proposta (M9-08), para o portal levar o cliente ao aceite (M11-10). */
  linkDaProposta?: (propostaId: string) => string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

const naoEncontrado = (resposta: FastifyReply, o = "Portal") =>
  resposta.code(404).send({ code: "NAO_ENCONTRADO", message: `${o} não encontrado.` });

const recusado = (resposta: FastifyReply, mensagem: string) =>
  resposta.code(400).send({ code: "RECUSADO", message: mensagem });

/** O cookie do portal (o primeiro com o nome; o navegador manda primeiro o do caminho mais exato). */
function cookieDoPortal(pedido: FastifyRequest): string | null {
  const bruto = pedido.headers.cookie;
  if (!bruto) return null;
  for (const parte of bruto.split(";")) {
    const [nome, ...resto] = parte.trim().split("=");
    if (nome === COOKIE_DO_PORTAL) return resto.join("=") || null;
  }
  return null;
}

export function registrarRotasDoPortal(app: FastifyInstance, o: OpcoesDoPortal): void {
  const { verificador, poolApp } = o;
  const nossaOrigem = new URL(o.urlPublica).origin;

  // --- A equipe ---------------------------------------------------------------------------------------------------

  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  const pessoa = (pedido: FastifyRequest) => acessoDo(pedido).sessao.pessoa.id;
  const daOrigem = (pedido: FastifyRequest): OrigemNoPortal => ({
    ip: origemDoPedido(pedido).ip,
    aparelho: (pedido.headers["user-agent"] ?? "").slice(0, 500) || null,
  });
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
      if (erro instanceof RecusaDoPortal) return recusado(resposta, erro.message);
      throw erro;
    }
  };
  /** O contato que quem pede alcança (ver ou editar), ou nulo. */
  const contatoNoAlcance = async (
    pedido: FastifyRequest,
    c: pg.PoolClient,
    id: string,
    acao: "ver" | "editar",
  ) => {
    const { sessao, permissoes } = acessoDo(pedido);
    const k = await buscarContato(
      c,
      [quemOlhaContatos(permissoes, sessao.pessoa.id, acao)],
      id,
      acao === "editar",
    );
    return k && k.situacao !== "juntado" ? k : null;
  };
  const mandar = async (pedido: FastifyRequest, email: EmailDoPortal): Promise<boolean> => {
    if (!o.carteiro.enviarAoContato) {
      pedido.log.warn("Portal: sem o carteiro dos e-mails aos contatos, o e-mail não saiu");
      return false;
    }
    try {
      await o.carteiro.enviarAoContato(email);
      return true;
    } catch (erro) {
      pedido.log.error({ erro }, "Portal: o e-mail não saiu");
      return false;
    }
  };

  app.get("/atendimento/portal", { preHandler: verificador.exigir("atendimento", "ver") }, async (pedido) =>
    naEmpresa(pedido, async (c) => ({ portal: await configuracaoDoPortal(c) })),
  );

  app.post(
    "/atendimento/portal",
    { preHandler: verificador.exigir("atendimento", "aprovar") },
    async (pedido, resposta) => {
      const r = conferir(PedidoDeConfiguracaoDoPortal, pedido.body ?? {});
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const portal = await naEmpresa(pedido, (c) => salvarConfiguracaoDoPortal(c, pessoa(pedido), r.valor));
        await registrar(
          pedido,
          "portal.configurou",
          { tipo: "portal", id: acessoDo(pedido).sessao.empresaId },
          {
            campos: Object.keys(r.valor),
            ligado: portal.ligado,
          },
        );
        return { portal };
      });
    },
  );

  // --- Os projetos no portal, pela equipe (M11-09) -----------------------------------------------------------------

  /** O projeto que quem pede alcança (ver ou editar), ou nulo. */
  const projetoNoAlcance = (pedido: FastifyRequest, c: pg.PoolClient, id: string) =>
    UUID.test(id) ? buscarProjeto(c, pessoa(pedido), alcanceDeProjetoDo(pedido), id) : Promise.resolve(null);
  /** A tarefa que quem pede alcança (ver ou editar), ou nula. */
  const tarefaNoAlcance = (pedido: FastifyRequest, c: pg.PoolClient, id: string) =>
    UUID.test(id) ? buscarTarefa(c, quemDoPedido(pedido), id) : Promise.resolve(null);

  app.get(
    "/projetos/:id/portal",
    { preHandler: verificador.exigir("projetos", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const feito = await naEmpresa(pedido, async (c) =>
        (await projetoNoAlcance(pedido, c, id)) ? visibilidadeNoPortal(c, id) : null,
      );
      return feito ?? naoEncontrado(resposta, "Projeto");
    },
  );

  app.post(
    "/projetos/:id/portal",
    { preHandler: verificador.exigir("projetos", "editar"), bodyLimit: 128 * 1024 },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const r = conferir(PedidoDeVisibilidadeNoPortal, pedido.body ?? {});
      if (!r.ok) return invalido(resposta, r.problemas);
      const feito = await naEmpresa(pedido, async (c) => {
        if (!(await projetoNoAlcance(pedido, c, id))) return null;
        await marcarVisibilidade(c, id, r.valor);
        return visibilidadeNoPortal(c, id);
      });
      if (!feito) return naoEncontrado(resposta, "Projeto");
      await registrar(
        pedido,
        "projeto.mudou_visibilidade_no_portal",
        { tipo: "projeto", id },
        {
          projeto: r.valor.projeto ?? null,
          listas: r.valor.listas?.length ?? 0,
          tarefas: r.valor.tarefas?.length ?? 0,
        },
      );
      return feito;
    },
  );

  app.get(
    "/tarefas/:id/portal",
    { preHandler: verificador.exigir("tarefas", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const feito = await naEmpresa(pedido, async (c) =>
        (await tarefaNoAlcance(pedido, c, id)) ? tarefaNoPortalParaAEquipe(c, id) : null,
      );
      return feito ?? naoEncontrado(resposta, "Tarefa");
    },
  );

  app.post(
    "/tarefas/:id/entregas",
    { preHandler: verificador.exigir("tarefas", "editar"), bodyLimit: 64 * 1024 },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const r = conferir(PedidoDeEntregaParaAprovar, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const feito = await naEmpresa(pedido, async (c) =>
          (await tarefaNoAlcance(pedido, c, id))
            ? pedirAprovacao(c, pessoa(pedido), id, r.valor, o.urlPublica)
            : null,
        );
        if (!feito) return naoEncontrado(resposta, "Tarefa");
        let mandados = 0;
        for (const email of feito.emails) if (await mandar(pedido, email)) mandados += 1;
        await registrar(
          pedido,
          "tarefa.pediu_aprovacao_do_cliente",
          { tipo: "tarefa", id },
          { entregaId: feito.entrega.id, anexos: feito.entrega.anexos.length, emails: mandados },
        );
        return resposta.code(201).send({ entrega: feito.entrega, emails: mandados });
      });
    },
  );

  app.post(
    "/tarefas/:id/entregas/:entrega/cancelar",
    { preHandler: verificador.exigir("tarefas", "editar"), bodyLimit: 1024 },
    async (pedido, resposta) => {
      const { id, entrega } = pedido.params as { id: string; entrega: string };
      if (!UUID.test(entrega)) return naoEncontrado(resposta, "Entrega");
      const feito = await naEmpresa(pedido, async (c) => {
        if (!(await tarefaNoAlcance(pedido, c, id))) return null;
        if (!(await cancelarEntrega(c, pessoa(pedido), id, entrega))) return null;
        return tarefaNoPortalParaAEquipe(c, id);
      });
      if (!feito) return naoEncontrado(resposta, "Entrega");
      await registrar(pedido, "tarefa.cancelou_entrega", { tipo: "tarefa", id }, { entregaId: entrega });
      return feito;
    },
  );

  app.post(
    "/tarefas/:id/portal/comentarios",
    { preHandler: verificador.exigir("tarefas", "editar"), bodyLimit: 64 * 1024 },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const r = conferir(PedidoDeComentarioComOCliente, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const feito = await naEmpresa(pedido, async (c) => {
        if (!(await tarefaNoAlcance(pedido, c, id))) return null;
        await comentarComOCliente(c, { pessoaId: pessoa(pedido) }, id, r.valor.texto);
        return tarefaNoPortalParaAEquipe(c, id);
      });
      return feito ?? naoEncontrado(resposta, "Tarefa");
    },
  );

  app.get(
    "/contatos/:id/portal",
    { preHandler: verificador.exigir("contatos", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const feito = await naEmpresa(pedido, async (c) =>
        (await contatoNoAlcance(pedido, c, id, "ver")) ? acessoDoContato(c, id) : null,
      );
      return feito ?? naoEncontrado(resposta, "Contato");
    },
  );

  app.post(
    "/contatos/:id/portal/convidar",
    { preHandler: verificador.exigir("contatos", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const r = conferir(PedidoDeConviteAoPortal, pedido.body ?? {});
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const feito = await naEmpresa(pedido, async (c) => {
          if (!(await contatoNoAlcance(pedido, c, id, "editar"))) return null;
          const convite = await convidarAoPortal(c, {
            pessoaId: pessoa(pedido),
            contatoId: id,
            veTudoDaOrganizacao: r.valor.veTudoDaOrganizacao,
            urlPublica: o.urlPublica,
            origem: daOrigem(pedido),
          });
          return convite ? { convite, acesso: await acessoDoContato(c, id) } : null;
        });
        if (!feito) return naoEncontrado(resposta, "Contato");
        const enviado = await mandar(pedido, feito.convite.email);
        await registrar(
          pedido,
          "portal.convidou",
          { tipo: "contato", id },
          {
            novo: feito.convite.novo,
            reativado: feito.convite.reativado,
            enviado,
            ...(r.valor.veTudoDaOrganizacao !== undefined
              ? { veTudoDaOrganizacao: r.valor.veTudoDaOrganizacao }
              : {}),
          },
        );
        if (!enviado)
          return resposta.code(502).send({
            code: "EMAIL_NAO_SAIU",
            message:
              "O acesso foi dado, mas o e-mail do convite não saiu. Tente mandar de novo daqui a pouco.",
          });
        return feito.acesso;
      });
    },
  );

  app.post(
    "/contatos/:id/portal",
    { preHandler: verificador.exigir("contatos", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const r = conferir(PedidoDeMudarAcessoAoPortal, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const feito = await naEmpresa(pedido, async (c) => {
        if (!(await contatoNoAlcance(pedido, c, id, "editar"))) return null;
        return (await mudarAcessoAoPortal(c, id, r.valor.veTudoDaOrganizacao))
          ? acessoDoContato(c, id)
          : null;
      });
      if (!feito) return naoEncontrado(resposta, "Acesso ao portal");
      await registrar(
        pedido,
        "portal.mudou_acesso",
        { tipo: "contato", id },
        {
          veTudoDaOrganizacao: r.valor.veTudoDaOrganizacao,
        },
      );
      return feito;
    },
  );

  app.post(
    "/contatos/:id/portal/tirar",
    { preHandler: verificador.exigir("contatos", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const feito = await naEmpresa(pedido, async (c) => {
        if (!(await contatoNoAlcance(pedido, c, id, "editar"))) return null;
        return (await tirarAcessoAoPortal(c, pessoa(pedido), id)) ? acessoDoContato(c, id) : null;
      });
      if (!feito) return naoEncontrado(resposta, "Acesso ao portal");
      await registrar(pedido, "portal.tirou_acesso", { tipo: "contato", id });
      return feito;
    },
  );

  // --- O cliente --------------------------------------------------------------------------------------------------

  /** Os POST do portal só aceitam a origem do próprio Mago OS (o navegador manda a origem nos POST). */
  const deFora = (pedido: FastifyRequest) => {
    const origem = pedido.headers.origin;
    return typeof origem === "string" && origem !== nossaOrigem;
  };
  const empresaDoPortal = async (endereco: string): Promise<string | null> => {
    if (!ENDERECO.test(endereco)) return null;
    const r = await poolApp.query<{ id: string | null }>("select portal_do_endereco($1) as id", [endereco]);
    return r.rows[0]?.id ?? null;
  };
  const caminhoDoCookie = (endereco: string) => `/api/publico/portal/${endereco}`;
  const cookie = (endereco: string, valor: string, segundos: number) =>
    [
      `${COOKIE_DO_PORTAL}=${valor}`,
      `Path=${caminhoDoCookie(endereco)}`,
      `Max-Age=${segundos}`,
      "HttpOnly",
      "SameSite=Strict",
      ...(o.ambiente === "local" ? [] : ["Secure"]),
    ].join("; ");
  const registrarDoCliente = (
    empresaId: string,
    pedido: FastifyRequest,
    acao: string,
    contatoId: string,
    detalhes: Record<string, unknown> = {},
  ) =>
    auditar(
      poolApp,
      {
        empresaId,
        ator: { tipo: "sistema", servico: "portal" },
        acao,
        alvo: { tipo: "contato", id: contatoId },
        origem: {
          canal: "sistema",
          ip: origemDoPedido(pedido).ip,
          aparelho: origemDoPedido(pedido).aparelho,
        },
        rastreio: pedido.id,
        detalhes,
      },
      pedido.log,
    );

  /** O portal do endereço (no ar), ou 404; e, nos POST, só da nossa origem. */
  const noPortal = async (
    pedido: FastifyRequest,
    resposta: FastifyReply,
    trabalho: (empresaId: string, endereco: string) => Promise<unknown>,
  ) => {
    const { endereco } = pedido.params as { endereco: string };
    if (pedido.method !== "GET" && deFora(pedido)) return naoEncontrado(resposta);
    const empresaId = await empresaDoPortal(endereco);
    if (!empresaId) return naoEncontrado(resposta);
    try {
      return await trabalho(empresaId, endereco);
    } catch (erro) {
      if (erro instanceof RecusaDoPortal || erro instanceof RecusaDoAtendimento)
        return recusado(resposta, erro.message);
      throw erro;
    }
  };
  /** Como noPortal, e com o cliente da sessão (401 sem ela: a página volta para a entrada). */
  const comCliente = (
    pedido: FastifyRequest,
    resposta: FastifyReply,
    trabalho: (
      c: pg.PoolClient,
      cliente: ClienteDaSessao,
      empresaId: string,
      endereco: string,
    ) => Promise<unknown>,
  ) =>
    noPortal(pedido, resposta, async (empresaId, endereco) => {
      const token = cookieDoPortal(pedido);
      const semSessao = () =>
        resposta
          .code(401)
          .header("set-cookie", cookie(endereco, "", 0))
          .send({ code: "SEM_SESSAO", message: "Entre de novo no portal." });
      if (!token) return semSessao();
      const feito = await comEmpresa(poolApp, empresaId, async (c) => {
        const cliente = await clienteDaSessao(c, token);
        if (!cliente) return { semSessao: true as const };
        return { resultado: await trabalho(c, cliente, empresaId, endereco) };
      });
      return "semSessao" in feito ? semSessao() : feito.resultado;
    });

  const ACEITO = {
    ok: true,
    message: "Se este contato tiver acesso ao portal, a mensagem chega em instantes.",
  };
  const limiteDosPedidos = limitarPedidos(o.poolAcesso, {
    nome: "portal_pedir",
    janelaEmSegundos: 60 * 60,
    maximo: 20,
  });
  const limiteDaEntrada = limitarPedidos(o.poolAcesso, {
    nome: "portal_entrar",
    janelaEmSegundos: 15 * 60,
    maximo: 30,
  });

  app.get("/publico/portal/:endereco", async (pedido, resposta) =>
    noPortal(pedido, resposta, async (empresaId) => ({
      portal: await comEmpresa(poolApp, empresaId, (c) => portalPublico(c)),
    })),
  );

  app.get("/publico/portal/:endereco/logo", async (pedido, resposta) =>
    noPortal(pedido, resposta, async (empresaId) => {
      const l = await comEmpresa(poolApp, empresaId, async (c) => {
        const r = await c.query<{ imagem: Buffer; tipo: string }>(
          "select imagem, tipo from logos_de_empresa where empresa_id = empresa_ativa()",
        );
        return r.rows[0] ?? null;
      });
      return l
        ? resposta
            .header("content-type", l.tipo)
            .header("cache-control", "public, max-age=300")
            .send(l.imagem)
        : naoEncontrado(resposta, "Logo");
    }),
  );

  app.post(
    "/publico/portal/:endereco/link",
    { bodyLimit: 1024, preHandler: limiteDosPedidos },
    async (pedido, resposta) => {
      // O e-mail chega como a pessoa digitou: em minúsculas antes de conferir.
      const corpo = pedido.body as { email?: unknown } | null;
      if (corpo && typeof corpo.email === "string") corpo.email = corpo.email.trim().toLowerCase();
      const r = conferir(PedidoDeLinkDoPortal, corpo);
      if (!r.ok) return invalido(resposta, r.problemas);
      return noPortal(pedido, resposta, async (empresaId, endereco) => {
        const email = await comEmpresa(poolApp, empresaId, (c) =>
          pedirLinkDoPortal(c, {
            email: r.valor.email,
            endereco,
            urlPublica: o.urlPublica,
            origem: daOrigem(pedido),
          }),
        );
        // Sem esperar o e-mail: a resposta leva o mesmo tempo com acesso ou sem (ninguém descobre quem é cliente).
        if (email) void mandar(pedido, email);
        return ACEITO;
      });
    },
  );

  app.post(
    "/publico/portal/:endereco/codigo",
    { bodyLimit: 1024, preHandler: limiteDosPedidos },
    async (pedido, resposta) => {
      const r = conferir(PedidoDeCodigoDoPortal, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return noPortal(pedido, resposta, async (empresaId) => {
        const feito = await comEmpresa(poolApp, empresaId, async (c) => {
          const portal = await configuracaoDoPortal(c);
          if (!portal.entradaPorWhatsapp) return { desligado: true as const };
          return {
            mensagem: await pedirCodigoDoPortal(c, { telefone: r.valor.telefone, origem: daOrigem(pedido) }),
          };
        });
        if ("desligado" in feito)
          return recusado(resposta, "Este portal não aceita a entrada pelo WhatsApp. Use o seu e-mail.");
        if (feito.mensagem) await o.enviar(empresaId, feito.mensagem.mensagemId);
        return ACEITO;
      });
    },
  );

  app.post(
    "/publico/portal/:endereco/entrar",
    { bodyLimit: 1024, preHandler: limiteDaEntrada },
    async (pedido, resposta) => {
      const r = conferir(PedidoDeEntrarNoPortal, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return noPortal(pedido, resposta, async (empresaId, endereco) => {
        const feito = await comEmpresa(poolApp, empresaId, async (c) => {
          const e = await entrarNoPortal(c, r.valor, daOrigem(pedido));
          if ("erro" in e) return e;
          const cliente = await clienteDaSessao(c, e.token);
          return cliente
            ? { ...e, cliente: await clienteNoPortal(c, cliente) }
            : { erro: "Entre de novo no portal." };
        });
        if ("erro" in feito) return recusado(resposta, feito.erro);
        await registrarDoCliente(empresaId, pedido, "portal.entrou", feito.contatoId, {
          meio: "token" in r.valor ? "email" : "whatsapp",
        });
        return resposta
          .header("set-cookie", cookie(endereco, feito.token, SEGUNDOS_DO_COOKIE))
          .send({ cliente: feito.cliente });
      });
    },
  );

  app.get("/publico/portal/:endereco/eu", async (pedido, resposta) =>
    comCliente(pedido, resposta, async (c, cliente) => ({ cliente: await clienteNoPortal(c, cliente) })),
  );

  for (const [rota, todas] of [
    ["sair", false],
    ["sair-de-todos", true],
  ] as const)
    app.post(`/publico/portal/:endereco/${rota}`, { bodyLimit: 1024 }, async (pedido, resposta) =>
      comCliente(pedido, resposta, async (c, cliente, empresaId, endereco) => {
        const n = await sairDoPortal(c, cliente, todas);
        await registrarDoCliente(empresaId, pedido, "portal.saiu", cliente.contatoId, { todas, sessoes: n });
        // A resposta sai depois de a transação gravar (o valor devolvido; nunca send dentro dela).
        resposta.header("set-cookie", cookie(endereco, "", 0));
        return { ok: true };
      }),
    );

  app.post("/publico/portal/:endereco/email", { bodyLimit: 1024 }, async (pedido, resposta) => {
    const corpo = pedido.body as { email?: unknown } | null;
    if (corpo && typeof corpo.email === "string") corpo.email = corpo.email.trim().toLowerCase();
    const r = conferir(PedidoDeTrocarEmailNoPortal, corpo);
    if (!r.ok) return invalido(resposta, r.problemas);
    const saida: { email: EmailDoPortal | null } = { email: null };
    const feito = await comCliente(pedido, resposta, async (c, cliente) => {
      saida.email = await pedirTrocaDeEmail(c, cliente, r.valor.email, daOrigem(pedido));
      return { ok: true, message: "Mandamos um código para o e-mail novo. Ele vale por 10 minutos." };
    });
    if (saida.email && !(await mandar(pedido, saida.email)))
      return resposta.code(502).send({
        code: "EMAIL_NAO_SAIU",
        message: "O código não saiu agora. Tente de novo daqui a pouco.",
      });
    return feito;
  });

  app.post("/publico/portal/:endereco/email/confirmar", { bodyLimit: 1024 }, async (pedido, resposta) => {
    const r = conferir(PedidoDeConfirmarCodigoDoPortal, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comCliente(pedido, resposta, async (c, cliente, empresaId) => {
      const feito = await confirmarTrocaDeEmail(c, cliente, r.valor.codigo);
      if ("erro" in feito) return recusado(resposta, feito.erro);
      await registrarDoCliente(empresaId, pedido, "portal.trocou_email", cliente.contatoId);
      return { cliente: await clienteNoPortal(c, cliente) };
    });
  });

  // --- Os chamados do cliente (M11-08) ---------------------------------------------------------------------------

  const limiteDosAnexos = limitarPedidos(o.poolAcesso, {
    nome: "portal_anexo",
    janelaEmSegundos: 60 * 60,
    maximo: 40,
  });
  const chamadoDoPedido = (pedido: FastifyRequest) => (pedido.params as { id: string }).id;

  app.get("/publico/portal/:endereco/inicio", async (pedido, resposta) =>
    comCliente(pedido, resposta, async (c, cliente) => ({ inicio: await inicioDoPortal(c, cliente) })),
  );

  // A pesquisa de satisfação (M11-11): só as do próprio contato, uma vez só.
  app.post("/publico/portal/:endereco/pesquisas/:id", { bodyLimit: 4096 }, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta, "Pesquisa");
    const r = conferir(PedidoDeNota, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comCliente(pedido, resposta, async (c, cliente, empresaId) => {
      const feito = await responderPesquisa(
        c,
        id,
        r.valor.nota,
        r.valor.comentario,
        new Date(),
        cliente.contatoId,
      );
      if (feito === "nao") return naoEncontrado(resposta, "Pesquisa");
      if (feito === "respondida")
        return resposta
          .code(409)
          .send({ code: "JA_RESPONDIDA", message: "Esta pesquisa já foi respondida. Obrigado!" });
      if (feito === "vencida")
        return resposta.code(410).send({
          code: "VENCIDA",
          message: "O prazo para responder esta pesquisa terminou. Obrigado mesmo assim!",
        });
      await registrarDoCliente(empresaId, pedido, "portal.respondeu_pesquisa", cliente.contatoId, {
        pesquisaId: id,
        nota: r.valor.nota,
      });
      return { respondida: true };
    });
  });

  app.get("/publico/portal/:endereco/chamados", async (pedido, resposta) =>
    comCliente(pedido, resposta, async (c, cliente) => ({ chamados: await chamadosNoPortal(c, cliente) })),
  );

  app.get("/publico/portal/:endereco/categorias", async (pedido, resposta) =>
    comCliente(pedido, resposta, async (c) => ({ categorias: await categoriasNoPortal(c) })),
  );

  app.post("/publico/portal/:endereco/chamados", { bodyLimit: 64 * 1024 }, async (pedido, resposta) => {
    const r = conferir(PedidoDeChamadoNoPortal, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comCliente(pedido, resposta, async (c, cliente, empresaId) => {
      const id = await abrirChamadoNoPortal(c, cliente, r.valor);
      await registrarDoCliente(empresaId, pedido, "portal.abriu_chamado", cliente.contatoId, {
        chamadoId: id,
      });
      // A resposta sai depois de a transação gravar: o próximo pedido já vê este chamado (o limite por hora).
      resposta.code(201);
      return chamadoNoPortal(c, cliente, id);
    });
  });

  app.get("/publico/portal/:endereco/chamados/:id", async (pedido, resposta) => {
    const id = chamadoDoPedido(pedido);
    if (!UUID.test(id)) return naoEncontrado(resposta, "Chamado");
    return comCliente(pedido, resposta, async (c, cliente) => {
      const feito = await chamadoNoPortal(c, cliente, id);
      return feito ?? naoEncontrado(resposta, "Chamado");
    });
  });

  app.post(
    "/publico/portal/:endereco/chamados/:id/responder",
    { bodyLimit: 64 * 1024 },
    async (pedido, resposta) => {
      const id = chamadoDoPedido(pedido);
      if (!UUID.test(id)) return naoEncontrado(resposta, "Chamado");
      const r = conferir(PedidoDeRespostaNoPortal, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comCliente(pedido, resposta, async (c, cliente) => {
        const ficou = await responderNoPortal(c, cliente, id, r.valor.texto);
        if (!ficou) return naoEncontrado(resposta, "Chamado");
        // Respondido num chamado fechado, a mensagem abre outro (ligado ao anterior): a página vai para ele.
        return chamadoNoPortal(c, cliente, ficou);
      });
    },
  );

  app.post(
    "/publico/portal/:endereco/chamados/:id/encerrar",
    { bodyLimit: 1024 },
    async (pedido, resposta) => {
      const id = chamadoDoPedido(pedido);
      if (!UUID.test(id)) return naoEncontrado(resposta, "Chamado");
      return comCliente(pedido, resposta, async (c, cliente, empresaId) => {
        if (!(await encerrarNoPortal(c, cliente, id))) return naoEncontrado(resposta, "Chamado");
        await registrarDoCliente(empresaId, pedido, "portal.encerrou_chamado", cliente.contatoId, {
          chamadoId: id,
        });
        return chamadoNoPortal(c, cliente, id);
      });
    },
  );

  app.post(
    "/publico/portal/:endereco/chamados/:id/anexos",
    { bodyLimit: 36 * 1024 * 1024, preHandler: limiteDosAnexos },
    async (pedido, resposta) => {
      const id = chamadoDoPedido(pedido);
      if (!UUID.test(id)) return naoEncontrado(resposta, "Chamado");
      const r = conferir(PedidoDeAnexoDoChamado, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      // Primeiro o alcance e o limite; o arquivo vai ao antivírus e ao depósito fora da transação.
      const pode = await comCliente(pedido, resposta, async (c, cliente, empresaId) =>
        (await podeAnexarNoPortal(c, cliente, id)) ? { empresaId } : naoEncontrado(resposta, "Chamado"),
      );
      if (resposta.sent) return pode;
      const { empresaId } = pode as { empresaId: string };
      let guardado: { id: string; caminho: string; tamanho: number };
      try {
        guardado = await guardarAnexoDoChamado(o.arquivos ?? null, empresaId, r.valor.tipo, r.valor.arquivo);
      } catch (erro) {
        if (erro instanceof RecusaDoAtendimento) return recusado(resposta, erro.message);
        throw erro;
      }
      // O arquivo só fica no depósito se a transação gravou o anexo (senão, sai de novo).
      let gravou = false;
      try {
        const feito = await comCliente(pedido, resposta, async (c, cliente) => {
          await anexarNoPortal(c, cliente, id, { ...guardado, nome: r.valor.nome, tipo: r.valor.tipo });
          await registrarDoCliente(empresaId, pedido, "portal.anexou", cliente.contatoId, {
            chamadoId: id,
            anexoId: guardado.id,
          });
          resposta.code(201);
          return chamadoNoPortal(c, cliente, id);
        });
        gravou = resposta.statusCode === 201;
        return feito;
      } finally {
        if (!gravou) await o.arquivos?.deposito.apagar(guardado.caminho).catch(() => {});
      }
    },
  );

  // Apagar o anexo que o próprio cliente mandou (decisão 0119); o arquivo sai do depósito pela fila.
  app.delete("/publico/portal/:endereco/chamados/:id/anexos/:anexo", async (pedido, resposta) => {
    const { id, anexo } = pedido.params as { id: string; anexo: string };
    if (!UUID.test(id) || !UUID.test(anexo)) return naoEncontrado(resposta, "Anexo");
    return comCliente(pedido, resposta, async (c, cliente, empresaId) => {
      if (!(await apagarNoPortal(c, cliente, id, anexo))) return naoEncontrado(resposta, "Anexo");
      await registrarDoCliente(empresaId, pedido, "portal.apagou_anexo", cliente.contatoId, {
        chamadoId: id,
        anexoId: anexo,
      });
      return chamadoNoPortal(c, cliente, id);
    });
  });

  // O anexo: um link curto do depósito, só do chamado no alcance do cliente.
  app.get("/publico/portal/:endereco/chamados/:id/anexos/:anexo", async (pedido, resposta) => {
    const { id, anexo } = pedido.params as { id: string; anexo: string };
    if (!UUID.test(id) || !UUID.test(anexo)) return naoEncontrado(resposta, "Anexo");
    const arquivos = o.arquivos;
    if (!arquivos)
      return resposta.code(503).send({ code: "SEM_ARQUIVOS", message: "Os arquivos não estão ligados." });
    return comCliente(pedido, resposta, async (c, cliente) => {
      const a = await anexoNoPortal(c, cliente, id, anexo);
      if (!a) return naoEncontrado(resposta, "Anexo");
      return resposta.redirect(arquivos.deposito.linkDeDownload(a.caminho, a.nome, a.tipo, 300).url, 302);
    });
  });
  // --- Os projetos do cliente (M11-09) ---------------------------------------------------------------------------

  const limiteDoCodigoDaEntrega = limitarPedidos(o.poolAcesso, {
    nome: "portal_codigo_entrega",
    janelaEmSegundos: 15 * 60,
    maximo: 10,
  });
  const idDoPedido = (pedido: FastifyRequest) => (pedido.params as { id: string }).id;

  app.get("/publico/portal/:endereco/projetos", async (pedido, resposta) =>
    comCliente(pedido, resposta, async (c, cliente) => ({ projetos: await projetosNoPortal(c, cliente) })),
  );

  app.get("/publico/portal/:endereco/projetos/:id", async (pedido, resposta) => {
    const id = idDoPedido(pedido);
    if (!UUID.test(id)) return naoEncontrado(resposta, "Projeto");
    return comCliente(pedido, resposta, async (c, cliente) => {
      const feito = await projetoNoPortal(c, cliente, id);
      return feito ?? naoEncontrado(resposta, "Projeto");
    });
  });

  app.get("/publico/portal/:endereco/tarefas/:id", async (pedido, resposta) => {
    const id = idDoPedido(pedido);
    if (!UUID.test(id)) return naoEncontrado(resposta, "Tarefa");
    return comCliente(pedido, resposta, async (c, cliente) => {
      const feito = await tarefaNoPortal(c, cliente, id);
      return feito ?? naoEncontrado(resposta, "Tarefa");
    });
  });

  app.post(
    "/publico/portal/:endereco/tarefas/:id/comentarios",
    { bodyLimit: 64 * 1024 },
    async (pedido, resposta) => {
      const id = idDoPedido(pedido);
      if (!UUID.test(id)) return naoEncontrado(resposta, "Tarefa");
      const r = conferir(PedidoDeComentarioComOCliente, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comCliente(pedido, resposta, async (c, cliente) => {
        if (!(await comentarNoPortal(c, cliente, id, r.valor.texto)))
          return naoEncontrado(resposta, "Tarefa");
        return tarefaNoPortal(c, cliente, id);
      });
    },
  );

  app.post(
    "/publico/portal/:endereco/entregas/:id/codigo",
    { bodyLimit: 1024, preHandler: limiteDoCodigoDaEntrega },
    async (pedido, resposta) => {
      const id = idDoPedido(pedido);
      if (!UUID.test(id)) return naoEncontrado(resposta, "Entrega");
      const saida: { email: EmailDoPortal | null } = { email: null };
      const feito = await comCliente(pedido, resposta, async (c, cliente) => {
        saida.email = await pedirCodigoDaEntrega(c, cliente, id, daOrigem(pedido));
        if (!saida.email) return naoEncontrado(resposta, "Entrega");
        return { ok: true, message: "Mandamos um código para o seu e-mail. Ele vale por 10 minutos." };
      });
      if (saida.email && !(await mandar(pedido, saida.email)))
        return resposta.code(502).send({
          code: "EMAIL_NAO_SAIU",
          message: "O código não saiu agora. Tente de novo daqui a pouco.",
        });
      return feito;
    },
  );

  app.post(
    "/publico/portal/:endereco/entregas/:id/aprovar",
    { bodyLimit: 16 * 1024, preHandler: limiteDaEntrada },
    async (pedido, resposta) => {
      const id = idDoPedido(pedido);
      if (!UUID.test(id)) return naoEncontrado(resposta, "Entrega");
      const r = conferir(PedidoDeAprovarEntrega, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comCliente(pedido, resposta, async (c, cliente, empresaId) => {
        const feito = await aprovarEntrega(c, cliente, id, r.valor.codigo, r.valor.comentario);
        if (feito === "nao") return naoEncontrado(resposta, "Entrega");
        if (feito === "codigo")
          return recusado(resposta, "Código errado ou vencido. Peça outro e tente de novo.");
        await registrarDoCliente(empresaId, pedido, "portal.aprovou_entrega", cliente.contatoId, {
          entregaId: id,
        });
        return { ok: true };
      });
    },
  );

  app.post(
    "/publico/portal/:endereco/entregas/:id/ajuste",
    { bodyLimit: 16 * 1024 },
    async (pedido, resposta) => {
      const id = idDoPedido(pedido);
      if (!UUID.test(id)) return naoEncontrado(resposta, "Entrega");
      const r = conferir(PedidoDeAjusteNaEntrega, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comCliente(pedido, resposta, async (c, cliente, empresaId) => {
        if (!(await pedirAjuste(c, cliente, id, r.valor.comentario)))
          return naoEncontrado(resposta, "Entrega");
        await registrarDoCliente(empresaId, pedido, "portal.pediu_ajuste", cliente.contatoId, {
          entregaId: id,
        });
        return { ok: true };
      });
    },
  );

  // --- Faturas, propostas e contratos (M11-10) ---------------------------------------------------------------------

  /** A aba que a empresa não ligou responde como se a página não existisse. */
  const comAba = (
    pedido: FastifyRequest,
    resposta: FastifyReply,
    trabalho: (c: pg.PoolClient, cliente: ClienteDaSessao, empresaId: string) => Promise<unknown>,
  ) =>
    comCliente(pedido, resposta, async (c, cliente, empresaId) => {
      try {
        return await trabalho(c, cliente, empresaId);
      } catch (erro) {
        if (erro instanceof AbaDesligada) return naoEncontrado(resposta, "Item");
        throw erro;
      }
    });
  const linkDaProposta = o.linkDaProposta ?? ((id: string) => `${o.urlPublica}/p/${id}`);

  app.get("/publico/portal/:endereco/faturas", async (pedido, resposta) =>
    comAba(pedido, resposta, async (c, cliente) => ({ faturas: await faturasNoPortal(c, cliente) })),
  );

  app.get("/publico/portal/:endereco/faturas/:id/recibo", async (pedido, resposta) => {
    const id = idDoPedido(pedido);
    if (!UUID.test(id)) return naoEncontrado(resposta, "Recibo");
    return comAba(pedido, resposta, async (c, cliente) => {
      const recibo = await reciboNoPortal(c, cliente, id);
      return recibo ?? naoEncontrado(resposta, "Recibo");
    });
  });

  app.post(
    "/publico/portal/:endereco/faturas/:id/segunda-via",
    { bodyLimit: 1024 },
    async (pedido, resposta) => {
      const id = idDoPedido(pedido);
      if (!UUID.test(id)) return naoEncontrado(resposta, "Fatura");
      return comAba(pedido, resposta, async (c, cliente, empresaId) => {
        // A recusa (fatura paga, limite de chamados) sobe até noPortal, que desfaz a transação e responde 400.
        const { chamadoId, novo } = await pedirSegundaVia(c, cliente, id);
        if (novo)
          await registrarDoCliente(empresaId, pedido, "portal.pediu_segunda_via", cliente.contatoId, {
            lancamentoId: id,
            chamadoId,
          });
        // A resposta sai depois de a transação gravar (o valor devolvido; nunca send dentro dela).
        resposta.code(201);
        return { chamadoId };
      });
    },
  );

  app.get("/publico/portal/:endereco/propostas", async (pedido, resposta) =>
    comAba(pedido, resposta, async (c, cliente) => ({
      propostas: await propostasNoPortal(c, cliente, linkDaProposta),
    })),
  );

  app.get("/publico/portal/:endereco/contratos", async (pedido, resposta) =>
    comAba(pedido, resposta, async (c, cliente) => ({ contratos: await contratosNoPortal(c, cliente) })),
  );

  // O anexo da entrega: um link curto do depósito, só dos anexos que fazem parte de uma entrega da tarefa.
  app.get("/publico/portal/:endereco/tarefas/:id/anexos/:anexo", async (pedido, resposta) => {
    const { id, anexo } = pedido.params as { id: string; anexo: string };
    if (!UUID.test(id) || !UUID.test(anexo)) return naoEncontrado(resposta, "Anexo");
    const arquivos = o.arquivos;
    if (!arquivos)
      return resposta.code(503).send({ code: "SEM_ARQUIVOS", message: "Os arquivos não estão ligados." });
    return comCliente(pedido, resposta, async (c, cliente) => {
      const a = await anexoDaEntregaNoPortal(c, cliente, id, anexo);
      if (!a) return naoEncontrado(resposta, "Anexo");
      return resposta.redirect(arquivos.deposito.linkDeDownload(a.caminho, a.nome, a.tipo, 300).url, 302);
    });
  });
}
