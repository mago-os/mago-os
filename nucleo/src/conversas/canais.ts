/**
 * Canais de WhatsApp pela Evolution API (M8-02, decisão 0052): conectar um número pelo QR code, ver a situação,
 * mudar o nome e a equipe, desconectar e apagar (módulo de permissão "canais", padrão só o administrador), e os
 * avisos que a Evolution manda ao núcleo pela rede interna (número conectou ou caiu).
 *
 * Cada canal é uma instância da Evolution com o nome "<empresa>_<canal>": o aviso diz de que empresa é, e o banco
 * (RLS) só deixa mexer num canal daquela empresa. Os avisos passam pela fila para nunca se perderem.
 */

import { timingSafeEqual } from "node:crypto";
import {
  type AssinaturaNoWhatsapp,
  AvisoDaEvolution,
  type Canal,
  conferir,
  conferirPedidoDeEspecialistas,
  conferirPedidoDeNovoEspecialista,
  type NomesNoBalao,
  PedidoDeCanalDeWhatsapp,
  PedidoDeCanalDoSite,
  PedidoDeEditarCanal,
  type Problema,
  type QrDoCanal,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import type { ServicosDosAnexos } from "../anexos/servico.ts";
import { auditar } from "../auditoria/registrar.ts";
import { criarAviso } from "../avisos/index.ts";
import { comEmpresa, comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import type { OpcoesDoAtendimento } from "./atendimento.ts";
import type { OpcoesDasMensagens } from "./envio.ts";
import { tratarEntrega, tratarMensagemNova } from "./envio.ts";
import {
  listarEspecialistas,
  novoEspecialista,
  salvarEspecialistas,
  tirarDosEspecialistas,
} from "./especialistas.ts";
import {
  CABECALHO_DO_SEGREDO,
  type ClienteDaEvolution,
  daInstancia,
  ErroDaEvolution,
  nomeDaInstancia,
  numeroDoJid,
} from "./evolution.ts";
import { criarCanal, listarCanais, novaChaveDoBalao, RecusaDasConversas } from "./servico.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function buscarCanal(c: pg.PoolClient, id: string, paraMudar = false): Promise<Canal | null> {
  if (!UUID.test(id)) return null;
  return (await listarCanais(c, paraMudar ? { id, paraMudar } : { id }))[0] ?? null;
}

/**
 * Marca a situação do canal (e o número, ao conectar). Devolve a situação de antes, ou nulo se o canal não existe.
 * O número que já está noutro canal (de qualquer empresa) é recusado pelo banco: o canal fica desconectado.
 */
export async function marcarSituacao(
  c: pg.PoolClient,
  canalId: string,
  situacao: Canal["situacao"],
  numero?: string | null,
): Promise<{ antes: Canal["situacao"]; numeroEmUso: boolean } | null> {
  const antes = await c.query<{ situacao: Canal["situacao"] }>(
    "select situacao from canais_de_contato where id = $1 and empresa_id = empresa_ativa() for update",
    [canalId],
  );
  const a = antes.rows[0]?.situacao;
  if (!a) return null;
  try {
    await c.query("savepoint marcar_situacao");
    await c.query(
      `update canais_de_contato set situacao = $2, identificador = coalesce($3, identificador), atualizado_em = now()
        where id = $1 and empresa_id = empresa_ativa()`,
      [canalId, situacao, numero ?? null],
    );
    await c.query("release savepoint marcar_situacao");
    return { antes: a, numeroEmUso: false };
  } catch (erro) {
    await c.query("rollback to savepoint marcar_situacao");
    if ((erro as { constraint?: string }).constraint !== "canais_de_contato_numero_unico") throw erro;
    await c.query(
      "update canais_de_contato set situacao = 'desconectado', atualizado_em = now() where id = $1 and empresa_id = empresa_ativa()",
      [canalId],
    );
    return { antes: a, numeroEmUso: true };
  }
}

/** Avisa os administradores e a equipe do canal (tela, push e Telegram) de que o número caiu. */
async function avisarQueCaiu(c: pg.PoolClient, canal: Canal, texto: string) {
  const r = await c.query<{ pessoa_id: string }>(
    `select pessoa_id from vinculos where empresa_id = empresa_ativa() and situacao = 'ativo'
        and (perfil = 'administrador' or ($1::text is not null and area = $1))`,
    [canal.area],
  );
  for (const v of r.rows)
    await criarAviso(c, { pessoaId: v.pessoa_id, tipo: "canal_desconectado", texto, link: "/canais" });
}

export interface OpcoesDosAvisosDaEvolution {
  poolApp: pg.Pool;
  evolution: ClienteDaEvolution;
  /** O depósito e o antivírus, para os arquivos das mensagens (M8-03); sem eles, os arquivos não são baixados. */
  arquivos?: ServicosDosAnexos | null;
  /** O agente do canal (M8-05): sem ele, as mensagens só chegam (nos testes de canais, por exemplo). */
  atendimento?: OpcoesDoAtendimento;
  /** O áudio que chega vai para a fila de transcrição (M8-08). */
  transcrever?: (empresaId: string, mensagemId: string) => Promise<void>;
  /** O número de equipe (M8-13): a mensagem de uma pessoa da equipe não vai para a caixa de clientes. */
  equipe?: OpcoesDasMensagens["equipe"];
  log: {
    info(o: unknown, m?: string): void;
    warn(o: unknown, m?: string): void;
    error(o: unknown, m?: string): void;
  };
}

const SISTEMA = { tipo: "sistema" as const, servico: "evolution" };
const ORIGEM_DO_SISTEMA = { canal: "sistema" as const, ip: null, aparelho: null };

/**
 * Trata um aviso da Evolution (trabalho da fila). Conectou: o canal fica conectado, com o número. Caiu depois de
 * conectado: fica desconectado, e os administradores e a equipe do canal são avisados. O QR code que expira antes de
 * alguém ler não avisa ninguém. Os avisos de mensagem são da M8-03.
 */
export async function tratarAvisoDaEvolution(
  o: OpcoesDosAvisosDaEvolution,
  aviso: AvisoDaEvolution,
): Promise<void> {
  const quem = daInstancia(aviso.instance);
  if (!quem)
    return o.log.warn({ evento: "evolution.instancia_desconhecida" }, "Aviso de instância que não é nossa");
  const evento = aviso.event.toLowerCase().replace(/_/g, ".");
  // Mensagens (M8-03): a nova e a entrega das que saíram.
  const mensagens = {
    poolApp: o.poolApp,
    evolution: o.evolution,
    arquivos: o.arquivos ?? null,
    log: o.log,
    ...(o.atendimento ? { atendimento: o.atendimento } : {}),
    ...(o.transcrever ? { transcrever: o.transcrever } : {}),
    ...(o.equipe ? { equipe: o.equipe } : {}),
  };
  if (evento === "messages.upsert") return tratarMensagemNova(mensagens, quem, aviso.instance, aviso.data);
  if (evento === "messages.update") return tratarEntrega(mensagens, quem, aviso.data);
  if (evento !== "connection.update") return;
  const data = (aviso.data ?? {}) as { state?: unknown; wuid?: unknown };
  const estado = data.state;
  if (estado !== "open" && estado !== "close") return;
  const nome = aviso.instance;
  // Ao conectar, o número vem no aviso; se não vier, a Evolution informa.
  const numero =
    estado === "open"
      ? (numeroDoJid(data.wuid) ?? (await o.evolution.situacao(nome).catch(() => null))?.numero ?? null)
      : null;
  const feito = await comEmpresa(o.poolApp, quem.empresaId, async (c) => {
    const canal = await buscarCanal(c, quem.canalId);
    if (!canal || canal.provedor !== "evolution") return null;
    if (estado === "open") {
      const m = await marcarSituacao(c, canal.id, "conectado", numero);
      if (m?.numeroEmUso) {
        await avisarQueCaiu(
          c,
          canal,
          `O número lido no canal "${canal.nome}" já está conectado em outro canal. Use outro número.`,
        );
        return { acao: "canal.desconectou" as const, canal, numeroEmUso: true };
      }
      return m && m.antes !== "conectado"
        ? { acao: "canal.conectou" as const, canal, numeroEmUso: false }
        : null;
    }
    if (canal.situacao !== "conectado") return null;
    await marcarSituacao(c, canal.id, "desconectado");
    await avisarQueCaiu(
      c,
      canal,
      `O número de WhatsApp do canal "${canal.nome}" foi desconectado e as mensagens dos clientes não estão chegando. Leia o QR code de novo em Canais.`,
    );
    return { acao: "canal.desconectou" as const, canal, numeroEmUso: false };
  });
  if (!feito) return;
  if (feito.numeroEmUso) await o.evolution.desconectar(nome).catch(() => {});
  await auditar(
    o.poolApp,
    {
      empresaId: quem.empresaId,
      ator: SISTEMA,
      acao: feito.acao,
      alvo: { tipo: "canal", id: feito.canal.id },
      origem: ORIGEM_DO_SISTEMA,
      rastreio: null,
      detalhes: feito.numeroEmUso ? { motivo: "numero_em_uso" } : {},
    },
    o.log,
  );
}

function mesmoSegredo(recebido: unknown, esperado: string): boolean {
  if (typeof recebido !== "string") return false;
  const a = Buffer.from(recebido);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

const naoEncontrado = (resposta: FastifyReply) =>
  resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Canal não encontrado." });

const semWhatsapp = (resposta: FastifyReply) =>
  resposta.code(503).send({
    code: "WHATSAPP_DESLIGADO",
    message: "A conexão de WhatsApp ainda não está ligada neste ambiente.",
  });

export interface OpcoesDasRotasDosCanais {
  verificador: Verificador;
  poolApp: pg.Pool;
  /** Nulo: a Evolution não está configurada neste ambiente (a tela avisa). */
  evolution: { cliente: ClienteDaEvolution; segredo: string } | null;
  /** Leva o aviso da Evolution à fila (na API) ou trata na hora (nos testes). */
  receber: (aviso: AvisoDaEvolution) => Promise<void>;
}

/** A assinatura do WhatsApp sem espaços sobrando; o nome fixo só fica guardado quando a equipe usa nome fixo. */
function assinaturaLimpa(a: AssinaturaNoWhatsapp): AssinaturaNoWhatsapp {
  const limpo = (t: string | null) => t?.trim() || null;
  return {
    nomeDoAgente: limpo(a.nomeDoAgente),
    assinarAgente: a.assinarAgente,
    marcaDeIa: a.marcaDeIa,
    textoDaMarca: a.textoDaMarca.trim(),
    equipe: a.equipe,
    equipeFixo: a.equipe === "fixo" ? limpo(a.equipeFixo) : null,
    automaticas: limpo(a.automaticas),
    emojiDoAgente: limpo(a.emojiDoAgente ?? null),
    emojiDaEquipe: limpo(a.emojiDaEquipe ?? null),
    emojiDasAutomaticas: limpo(a.emojiDasAutomaticas ?? null),
  };
}

/** Os nomes do balão sem espaços sobrando; o nome fixo só fica guardado quando a equipe usa nome fixo. */
function nomesLimpos(n: NomesNoBalao): NomesNoBalao {
  const limpo = (t: string | null) => t?.trim() || null;
  return {
    agente: limpo(n.agente),
    equipe: n.equipe,
    equipeFixo: n.equipe === "fixo" ? limpo(n.equipeFixo) : null,
    automaticas: limpo(n.automaticas),
    marcaDeIa: n.marcaDeIa,
    textoDaMarca: n.textoDaMarca.trim(),
    titulo: limpo(n.titulo ?? null),
  };
}

export function registrarRotasDosCanais(app: FastifyInstance, o: OpcoesDasRotasDosCanais): void {
  const { verificador, poolApp } = o;
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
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
        alvo: { tipo: "canal", id },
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
      if (erro instanceof RecusaDasConversas)
        return resposta.code(400).send({ code: "CANAL_RECUSADO", message: erro.message });
      if (erro instanceof ErroDaEvolution) {
        resposta.log.warn({ erro: erro.message }, "Evolution");
        return resposta.code(502).send({
          code: "EVOLUTION_FORA",
          message: "A conexão de WhatsApp não respondeu agora. Tente de novo em alguns minutos.",
        });
      }
      throw erro;
    }
  };

  // Os avisos da Evolution: só pela rede interna do servidor (o Caddy não deixa /api/interno passar) e com o segredo.
  if (o.evolution) {
    const segredo = o.evolution.segredo;
    app.post("/interno/evolution/avisos", { bodyLimit: 1024 * 1024 }, async (pedido, resposta) => {
      if (!mesmoSegredo(pedido.headers[CABECALHO_DO_SEGREDO], segredo))
        return resposta.code(401).send({ code: "SEM_SEGREDO" });
      const r = conferir(AvisoDaEvolution, pedido.body);
      // Formato desconhecido: 200 mesmo assim, senão a Evolution manda de novo sem parar.
      if (!r.ok) return { ok: true };
      await o.receber(r.valor);
      return { ok: true };
    });
  }

  app.get("/canais", { preHandler: verificador.exigir("canais", "ver") }, async (pedido) =>
    naEmpresa(pedido, async (c) => ({ canais: await listarCanais(c), whatsappLigado: o.evolution !== null })),
  );

  app.post("/canais", { preHandler: verificador.exigir("canais", "criar") }, async (pedido, resposta) => {
    const r = conferir(PedidoDeCanalDeWhatsapp, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const evolution = o.evolution;
    if (!evolution) return semWhatsapp(resposta);
    const { sessao } = acessoDo(pedido);
    return tratar(resposta, async () => {
      // A instância é criada dentro da transação: se a Evolution recusar, o canal não fica pela metade.
      const canal = await naEmpresa(pedido, async (c) => {
        const novo = await criarCanal(c, sessao.pessoa.id, {
          nome: r.valor.nome,
          provedor: "evolution",
          area: r.valor.area ?? null,
        });
        await evolution.cliente.criarInstancia(nomeDaInstancia(sessao.empresaId, novo.id));
        return novo;
      });
      await registrar(pedido, "canal.criou", canal.id, { provedor: "evolution" });
      return resposta.code(201).send({ canal });
    });
  });

  // O balão do site (M8-07, decisão 0057): os domínios e a política de privacidade já na criação.
  app.post(
    "/canais/site",
    { preHandler: verificador.exigir("canais", "criar") },
    async (pedido, resposta) => {
      const r = conferir(PedidoDeCanalDoSite, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao } = acessoDo(pedido);
      return tratar(resposta, async () => {
        const canal = await naEmpresa(pedido, (c) =>
          criarCanal(c, sessao.pessoa.id, {
            nome: r.valor.nome,
            provedor: "site",
            area: r.valor.area ?? null,
            dominios: [...new Set(r.valor.dominios)],
            politicaUrl: r.valor.politicaUrl,
          }),
        );
        await registrar(pedido, "canal.criou", canal.id, { provedor: "site" });
        return resposta.code(201).send({ canal });
      });
    },
  );

  // Trocar a chave do balão: a linha de código antiga para de funcionar.
  app.post(
    "/canais/:id/chave",
    { preHandler: verificador.exigir("canais", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const canal = await naEmpresa(pedido, async (c) => {
        const antes = await buscarCanal(c, id, true);
        if (!antes || antes.provedor !== "site") return null;
        await c.query(
          "update canais_de_contato set chave_publica = $2, atualizado_em = now() where id = $1 and empresa_id = empresa_ativa()",
          [id, novaChaveDoBalao()],
        );
        return buscarCanal(c, id);
      });
      if (!canal) return naoEncontrado(resposta);
      await registrar(pedido, "canal.trocou_a_chave", id);
      return { canal };
    },
  );

  app.post(
    "/canais/:id",
    { preHandler: verificador.exigir("canais", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const r = conferir(PedidoDeEditarCanal, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return tratar(resposta, async () => {
        const feito = await naEmpresa(pedido, async (c) => {
          const antes = await buscarCanal(c, id, true);
          if (!antes) return null;
          const v = r.valor;
          // O agente do canal (M8-05) só pode ser um agente de atendimento desta empresa.
          if (v.agenteId) {
            const a = await c.query(
              "select 1 from agentes where id = $1 and empresa_id = empresa_ativa() and papel = 'atendimento' and situacao <> 'desligado'",
              [v.agenteId],
            );
            if ((a.rowCount ?? 0) === 0)
              throw new RecusaDasConversas("Escolha um agente de atendimento desta empresa.");
            // M9-07: o agente geral do canal não fica também na lista de especialistas dele.
            await tirarDosEspecialistas(c, id, v.agenteId);
          }
          // O balão do site (M8-07): os campos dele só valem nele, e o WhatsApp para continuar é um número da empresa.
          const doSite = [
            v.dominios,
            v.cor,
            v.posicao,
            v.boasVindas,
            v.politicaUrl,
            v.whatsappCanalId,
            v.nomesNoBalao,
            v.mostrarCentral,
          ].some((x) => x !== undefined);
          if (doSite && antes.provedor !== "site")
            throw new RecusaDasConversas("Esses campos são só do balão do site.");
          if (v.whatsappCanalId) {
            const w = await c.query(
              "select 1 from canais_de_contato where id = $1 and empresa_id = empresa_ativa() and provedor = 'evolution'",
              [v.whatsappCanalId],
            );
            if ((w.rowCount ?? 0) === 0)
              throw new RecusaDasConversas("Escolha um número de WhatsApp desta empresa.");
          }
          if (v.assinaturaNoWhatsapp !== undefined && antes.provedor !== "evolution")
            throw new RecusaDasConversas("A assinatura é só dos números de WhatsApp.");
          // M12-14: a resposta em áudio sai só pelo WhatsApp.
          if (v.respostasDoAgente !== undefined && antes.provedor !== "evolution")
            throw new RecusaDasConversas("A resposta em áudio é só dos números de WhatsApp.");
          if (v.assinaturaNoWhatsapp?.equipe === "fixo" && !v.assinaturaNoWhatsapp.equipeFixo?.trim())
            throw new RecusaDasConversas("Escreva o nome fixo da assinatura da equipe.");
          if (v.nomesNoBalao?.equipe === "fixo" && !v.nomesNoBalao.equipeFixo?.trim())
            throw new RecusaDasConversas("Escreva o nome fixo das mensagens da equipe.");
          if (v.dominios && v.dominios.length === 0)
            throw new RecusaDasConversas("O balão precisa de pelo menos um domínio.");
          if (v.politicaUrl === null)
            throw new RecusaDasConversas("O balão precisa do link da política de privacidade.");
          if (v.horario && v.horario.inicio >= v.horario.fim)
            throw new RecusaDasConversas("O horário de atendimento precisa começar antes de terminar.");
          // Para que serve o número (M8-13): só o WhatsApp pela Evolution atende a equipe por enquanto, e só um por
          // empresa. Deixar de ser da equipe desfaz os vínculos dele (as pessoas são avisadas para vincular de novo).
          if (v.finalidade !== undefined && v.finalidade !== antes.finalidade) {
            if (v.finalidade !== "clientes" && antes.provedor !== "evolution")
              throw new RecusaDasConversas("Só um número de WhatsApp pode ser usado pela equipe.");
            if (v.finalidade !== "clientes") {
              const outro = await c.query(
                "select 1 from canais_de_contato where empresa_id = empresa_ativa() and finalidade <> 'clientes' and id <> $1",
                [id],
              );
              if ((outro.rowCount ?? 0) > 0)
                throw new RecusaDasConversas(
                  "A empresa já tem um número para a equipe. Mude aquele para Clientes antes de escolher este.",
                );
            }
            if (v.finalidade === "clientes") {
              const saem = await c.query<{ pessoa_id: string }>(
                "delete from vinculos_do_whatsapp where empresa_id = empresa_ativa() and canal_id = $1 returning pessoa_id",
                [id],
              );
              for (const s of saem.rows)
                await criarAviso(c, {
                  pessoaId: s.pessoa_id,
                  tipo: "whatsapp_desvinculado",
                  texto:
                    "O número de WhatsApp da equipe mudou. Vincule de novo em Meu perfil quando houver um número para a equipe.",
                  link: "/perfil",
                });
            }
            await c.query(
              "update canais_de_contato set finalidade = $2, atualizado_em = now() where id = $1 and empresa_id = empresa_ativa()",
              [id, v.finalidade],
            );
          }
          // Venda sem humano (M9-11, decisão 0083): só com o agente geral respondendo sozinho; quem recebe o resumo são
          // pessoas ativas da empresa (ao ligar sem ninguém, o responsável pelo agente geral).
          if (v.vendaSemHumano !== undefined) {
            const { sessao } = acessoDo(pedido);
            const adm = await c.query(
              "select 1 from vinculos where empresa_id = empresa_ativa() and pessoa_id = $1 and situacao = 'ativo' and perfil = 'administrador'",
              [sessao.pessoa.id],
            );
            if ((adm.rowCount ?? 0) === 0)
              throw new RecusaDasConversas("Só o administrador liga, muda ou desliga a venda sem humano.");
          }
          if (v.vendaSemHumano) {
            if ((v.finalidade ?? antes.finalidade) === "equipe")
              throw new RecusaDasConversas(
                "O número da equipe não vende: a venda sem humano é para canais de clientes.",
              );
            const agenteGeral = v.agenteId !== undefined ? v.agenteId : antes.agenteId;
            const modo = v.modo ?? antes.modo;
            if (!agenteGeral || modo !== "sozinho")
              throw new RecusaDasConversas(
                "Para a venda sem humano, o canal precisa do agente geral respondendo sozinho.",
              );
            let para = v.vendaSemHumano.quemRecebeOResumo;
            if (para.length > 0) {
              const ativos = await c.query(
                "select 1 from vinculos where empresa_id = empresa_ativa() and situacao = 'ativo' and pessoa_id = any($1::uuid[])",
                [para],
              );
              if ((ativos.rowCount ?? 0) !== para.length)
                throw new RecusaDasConversas("Escolha pessoas ativas da empresa para receber o resumo.");
            } else {
              const resp = await c.query<{ responsavel_id: string }>(
                `select a.responsavel_id from agentes a join vinculos v on v.pessoa_id = a.responsavel_id
                     and v.empresa_id = a.empresa_id and v.situacao = 'ativo'
                  where a.id = $1 and a.empresa_id = empresa_ativa()`,
                [agenteGeral],
              );
              para = resp.rows.map((l) => l.responsavel_id);
            }
            await c.query(
              `update canais_de_contato set venda_sem_humano = true, valor_maximo_sem_humano_centavos = $2,
                      condicoes_sem_humano = $3, resumo_sem_humano_para = $4::uuid[], atualizado_em = now()
                where id = $1 and empresa_id = empresa_ativa()`,
              [id, v.vendaSemHumano.valorMaximoCentavos, v.vendaSemHumano.condicoes.trim(), para],
            );
          } else if (v.vendaSemHumano === null) {
            await c.query(
              "update canais_de_contato set venda_sem_humano = false, atualizado_em = now() where id = $1 and empresa_id = empresa_ativa()",
              [id],
            );
          }
          // O canal de suporte (M11-04): só para clientes, com a categoria e a fila da empresa.
          const chamados = v.chamados !== undefined ? v.chamados : (antes.chamados ?? null);
          if (chamados && (v.finalidade ?? antes.finalidade) === "equipe")
            throw new RecusaDasConversas("O número da equipe não abre chamados. Use um canal de clientes.");
          if (v.chamados) {
            if (v.chamados.categoriaId) {
              const cat = await c.query(
                "select 1 from categorias_de_chamado where id = $1 and empresa_id = empresa_ativa() and ativa",
                [v.chamados.categoriaId],
              );
              if ((cat.rowCount ?? 0) === 0)
                throw new RecusaDasConversas("Escolha uma categoria ativa do atendimento.");
            }
            if (v.chamados.filaId) {
              const fila = await c.query(
                "select 1 from filas_de_atendimento where id = $1 and empresa_id = empresa_ativa()",
                [v.chamados.filaId],
              );
              if ((fila.rowCount ?? 0) === 0)
                throw new RecusaDasConversas("Escolha uma fila do atendimento.");
            }
          }
          if (v.chamados !== undefined)
            await c.query(
              `update canais_de_contato set abre_chamado = $2, categoria_do_chamado_id = $3, fila_do_chamado_id = $4,
                      atualizado_em = now()
                where id = $1 and empresa_id = empresa_ativa()`,
              [id, v.chamados !== null, v.chamados?.categoriaId ?? null, v.chamados?.filaId ?? null],
            );
          await c.query(
            `update canais_de_contato set nome = coalesce($2, nome),
                area = case when $3::boolean then $4 else area end,
                agente_id = case when $5::boolean then $6 else agente_id end,
                modo = coalesce($7, modo),
                instrucoes = case when $8::boolean then $9 else instrucoes end,
                horario = coalesce($10::jsonb, horario),
                mensagem_fora_do_horario = coalesce($11, mensagem_fora_do_horario),
                limite_de_autonomia = coalesce($12, limite_de_autonomia),
                assuntos_para_pessoas = coalesce($13::text[], assuntos_para_pessoas),
                prazo_para_assumir = coalesce($14, prazo_para_assumir),
                mensagem_de_passagem = coalesce($15, mensagem_de_passagem),
                sugerir_com_pessoa = coalesce($16, sugerir_com_pessoa),
                dominios = coalesce($17::text[], dominios),
                cor = coalesce($18, cor),
                posicao = coalesce($19, posicao),
                boas_vindas = coalesce($20, boas_vindas),
                politica_url = coalesce($21, politica_url),
                whatsapp_canal_id = case when $22::boolean then $23 else whatsapp_canal_id end,
                nomes_no_balao = coalesce($24::jsonb, nomes_no_balao),
                assinatura_no_whatsapp = coalesce($25::jsonb, assinatura_no_whatsapp),
                mostrar_central = coalesce($26, mostrar_central),
                respostas_do_agente = coalesce($27, respostas_do_agente),
                idioma_padrao = coalesce($28, idioma_padrao),
                responder_no_idioma_do_cliente = coalesce($29, responder_no_idioma_do_cliente),
                -- Mudar o modo recomeça a contagem da autonomia.
                sugestoes_sem_edicao = case when $7 is not null and $7 <> modo then 0 else sugestoes_sem_edicao end,
                autonomia_avisada_em = case when $7 is not null and $7 <> modo then null else autonomia_avisada_em end,
                atualizado_em = now()
          where id = $1 and empresa_id = empresa_ativa()`,
            [
              id,
              v.nome?.trim() ?? null,
              v.area !== undefined,
              v.area ?? null,
              v.agenteId !== undefined,
              v.agenteId ?? null,
              v.modo ?? null,
              v.instrucoes !== undefined,
              v.instrucoes?.trim() || null,
              v.horario ? JSON.stringify(v.horario) : null,
              v.mensagemForaDoHorario?.trim() ?? null,
              v.limiteDeAutonomia ?? null,
              v.assuntosParaPessoas
                ? [...new Set(v.assuntosParaPessoas.map((a) => a.trim()).filter((a) => a.length > 0))]
                : null,
              v.prazoParaAssumir ?? null,
              v.mensagemDePassagem?.trim() ?? null,
              v.sugerirComPessoa ?? null,
              v.dominios ? [...new Set(v.dominios)] : null,
              v.cor ?? null,
              v.posicao ?? null,
              v.boasVindas?.trim() || null,
              v.politicaUrl ?? null,
              v.whatsappCanalId !== undefined,
              v.whatsappCanalId ?? null,
              v.nomesNoBalao ? JSON.stringify(nomesLimpos(v.nomesNoBalao)) : null,
              v.assinaturaNoWhatsapp ? JSON.stringify(assinaturaLimpa(v.assinaturaNoWhatsapp)) : null,
              v.mostrarCentral ?? null,
              v.respostasDoAgente ?? null,
              v.idiomaPadrao ?? null,
              v.responderNoIdiomaDoCliente ?? null,
            ],
          );
          return { antes, depois: (await buscarCanal(c, id)) as Canal };
        });
        if (!feito) return naoEncontrado(resposta);
        const campos = (
          [
            "nome",
            "area",
            "agenteId",
            "modo",
            "instrucoes",
            "horario",
            "mensagemForaDoHorario",
            "limiteDeAutonomia",
            "assuntosParaPessoas",
            "prazoParaAssumir",
            "mensagemDePassagem",
            "sugerirComPessoa",
            "finalidade",
            "dominios",
            "cor",
            "posicao",
            "boasVindas",
            "politicaUrl",
            "whatsappCanalId",
            "nomesNoBalao",
            "mostrarCentral",
            "assinaturaNoWhatsapp",
            "respostasDoAgente",
            "responderNoIdiomaDoCliente",
            "idiomaPadrao",
            "vendaSemHumano",
            "chamados",
          ] as const
        ).filter((k) => JSON.stringify(feito.antes[k]) !== JSON.stringify(feito.depois[k]));
        if (campos.length > 0) await registrar(pedido, "canal.editou", id, { campos });
        // M9-11: ligar, desligar e mudar o valor máximo da venda sem humano ficam marcados à parte.
        const vsh = {
          antes: feito.antes.vendaSemHumano ?? null,
          depois: feito.depois.vendaSemHumano ?? null,
        };
        if (!vsh.antes && vsh.depois)
          await registrar(pedido, "canal.ligou_venda_sem_humano", id, {
            valorMaximoCentavos: vsh.depois.valorMaximoCentavos,
          });
        else if (vsh.antes && !vsh.depois) await registrar(pedido, "canal.desligou_venda_sem_humano", id);
        else if (vsh.antes && vsh.depois && vsh.antes.valorMaximoCentavos !== vsh.depois.valorMaximoCentavos)
          await registrar(pedido, "canal.mudou_venda_sem_humano", id, {
            valorMaximoCentavos: vsh.depois.valorMaximoCentavos,
          });
        if (JSON.stringify(feito.antes.chamados ?? null) !== JSON.stringify(feito.depois.chamados ?? null))
          await registrar(pedido, "canal.mudou_chamados", id, {
            ligado: !!feito.depois.chamados,
            categoriaId: feito.depois.chamados?.categoriaId ?? null,
            filaId: feito.depois.chamados?.filaId ?? null,
          });
        return { canal: feito.depois };
      });
    },
  );

  // O agente "Atendimento" do canal (M8-05): reaproveita o da empresa ou cria um, pausado (o administrador escolhe o
  // modelo de IA e liga em Agentes, como os outros agentes internos). O SDR (M9-06) não conta: ele tem rota própria.
  app.post(
    "/canais/:id/atendente",
    { preHandler: verificador.exigir("canais", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const { sessao } = acessoDo(pedido);
      const feito = await naEmpresa(pedido, async (c) => {
        const canal = await buscarCanal(c, id, true);
        if (!canal) return null;
        const existente = await c.query<{ id: string }>(
          `select id from agentes where empresa_id = empresa_ativa() and papel = 'atendimento' and situacao <> 'desligado'
              and modelo_pronto is null and copia_do_modelo is null
            order by criado_em limit 1`,
        );
        let agenteId = existente.rows[0]?.id ?? null;
        let criou = false;
        if (!agenteId) {
          const novo = await c.query<{ id: string }>(
            `insert into agentes (empresa_id, nome, descricao, tipo, responsavel_id, situacao, papel)
             values (empresa_ativa(), 'Atendimento', 'Atende os clientes nos canais de WhatsApp e no chat do site.', 'interno',
                     $1, 'pausado', 'atendimento')
             returning id`,
            [sessao.pessoa.id],
          );
          agenteId = novo.rows[0]?.id as string;
          criou = true;
        }
        await c.query(
          "update canais_de_contato set agente_id = $2, atualizado_em = now() where id = $1 and empresa_id = empresa_ativa()",
          [id, agenteId],
        );
        await tirarDosEspecialistas(c, id, agenteId);
        return { agenteId, criou, canal: (await buscarCanal(c, id)) as Canal };
      });
      if (!feito) return naoEncontrado(resposta);
      await registrar(pedido, "canal.criou_atendente", id, { agenteId: feito.agenteId, criou: feito.criou });
      return resposta.code(feito.criou ? 201 : 200).send(feito);
    },
  );

  // Os agentes especialistas do canal (M9-07, decisão 0075): ver, quem vê canais; mudar e criar, quem configura.
  app.get(
    "/canais/:id/especialistas",
    { preHandler: verificador.exigir("canais", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const feito = await naEmpresa(pedido, async (c) =>
        (await buscarCanal(c, id)) ? listarEspecialistas(c, id) : null,
      );
      return feito ? { especialistas: feito } : naoEncontrado(resposta);
    },
  );
  app.post(
    "/canais/:id/especialistas",
    { preHandler: verificador.exigir("canais", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const r = conferirPedidoDeEspecialistas(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return tratar(resposta, async () => {
        const feito = await naEmpresa(pedido, (c) => salvarEspecialistas(c, id, r.valor.especialistas));
        if (!feito) return naoEncontrado(resposta);
        await registrar(pedido, "canal.mudou_especialistas", id, {
          agentes: feito.map((e) => e.agenteId),
        });
        return { especialistas: feito };
      });
    },
  );
  app.post(
    "/canais/:id/especialistas/novo",
    { preHandler: verificador.exigir("canais", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const r = conferirPedidoDeNovoEspecialista(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao } = acessoDo(pedido);
      return tratar(resposta, async () => {
        const feito = await naEmpresa(pedido, (c) => novoEspecialista(c, sessao.pessoa.id, id, r.valor));
        if (!feito) return naoEncontrado(resposta);
        await registrar(pedido, "canal.criou_especialista", id, {
          agenteId: feito.agenteId,
          criou: feito.criou,
          modelo: r.valor.modelo,
        });
        return resposta.code(feito.criou ? 201 : 200).send(feito);
      });
    },
  );

  // O QR code para ler no celular. A situação é conferida na Evolution também (um aviso pode ter se perdido).
  app.get(
    "/canais/:id/qr",
    { preHandler: verificador.exigir("canais", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const evolution = o.evolution;
      if (!evolution) return semWhatsapp(resposta);
      const { sessao } = acessoDo(pedido);
      return tratar(resposta, async (): Promise<QrDoCanal | FastifyReply> => {
        const canal = await naEmpresa(pedido, (c) => buscarCanal(c, id));
        if (!canal || canal.provedor !== "evolution") return naoEncontrado(resposta);
        const nome = nomeDaInstancia(sessao.empresaId, id);
        const agora = await evolution.cliente.situacao(nome);
        if (agora.estado === "open") {
          if (canal.situacao !== "conectado")
            await tratarAvisoDaEvolution(
              { poolApp, evolution: evolution.cliente, log: pedido.log },
              { event: "connection.update", instance: nome, data: { state: "open" } },
            );
          const depois = await naEmpresa(pedido, (c) => buscarCanal(c, id));
          return {
            situacao: depois?.situacao ?? "conectado",
            qr: null,
            identificador: depois?.identificador ?? null,
          };
        }
        if (canal.situacao === "pausado")
          return { situacao: "pausado", qr: null, identificador: canal.identificador };
        const qr = await evolution.cliente.pedirQr(nome);
        if (canal.situacao === "desconectado")
          await naEmpresa(pedido, (c) => marcarSituacao(c, id, "esperando_conexao"));
        return { situacao: "esperando_conexao", qr, identificador: canal.identificador };
      });
    },
  );

  app.post(
    "/canais/:id/desconectar",
    { preHandler: verificador.exigir("canais", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const evolution = o.evolution;
      if (!evolution) return semWhatsapp(resposta);
      const { sessao } = acessoDo(pedido);
      return tratar(resposta, async () => {
        const canal = await naEmpresa(pedido, (c) => buscarCanal(c, id));
        if (!canal || canal.provedor !== "evolution") return naoEncontrado(resposta);
        await evolution.cliente.desconectar(nomeDaInstancia(sessao.empresaId, id));
        await naEmpresa(pedido, (c) => marcarSituacao(c, id, "desconectado"));
        await registrar(pedido, "canal.desconectou", id);
        return { canal: await naEmpresa(pedido, (c) => buscarCanal(c, id)) };
      });
    },
  );

  // Apagar só o canal sem conversas (o banco recusa o resto): para os outros, desconectar.
  app.delete(
    "/canais/:id",
    { preHandler: verificador.exigir("canais", "excluir") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const { sessao } = acessoDo(pedido);
      return tratar(resposta, async () => {
        const apagado = await naEmpresa(pedido, async (c) => {
          const canal = await buscarCanal(c, id, true);
          if (!canal) return null;
          const conversas = await c.query(
            "select 1 from conversas_com_contatos where canal_id = $1 and empresa_id = empresa_ativa() limit 1",
            [id],
          );
          if ((conversas.rowCount ?? 0) > 0)
            throw new RecusaDasConversas(
              "Esse canal já tem conversas e não pode ser apagado. Desconecte o número em vez disso.",
            );
          await c.query("delete from canais_de_contato where id = $1 and empresa_id = empresa_ativa()", [id]);
          if (canal.provedor === "evolution" && o.evolution)
            await o.evolution.cliente.apagarInstancia(nomeDaInstancia(sessao.empresaId, id));
          return canal;
        });
        if (!apagado) return naoEncontrado(resposta);
        await registrar(pedido, "canal.apagou", id);
        return { ok: true };
      });
    },
  );
}
