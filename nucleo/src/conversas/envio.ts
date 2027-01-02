/**
 * Mensagens pela Evolution (M8-03, decisão 0053): a mensagem nova que chega (com o arquivo passado pelo antivírus), a
 * entrega das que saem, mandar texto, foto e documento pela fila com o ritmo do número, "tentar de novo", o link do
 * arquivo e o prazo de 180 dias dos arquivos.
 */
import {
  type AssinaturaNoWhatsapp,
  type ConversaComContato,
  conferir,
  type DestinatariosDoEmail,
  LIMITES_DA_API,
  type MensagemQueChegou,
  PedidoDeEnviarSugestao,
  PedidoDeMensagemNaConversa,
  type Problema,
  problemasDosDestinatarios,
  SEGUNDOS_ENTRE_MENSAGENS_AO_CONTATO,
  type SituacaoDeEntrega,
  TAMANHO_MAXIMO_DO_ARQUIVO_DA_CONVERSA,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import type { ServicosDosAnexos } from "../anexos/servico.ts";
import { identidadeDaPonte } from "../api-publica/ponte.ts";
import { respostaNaConversa } from "../atendimento/conversas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { criarAviso } from "../avisos/index.ts";
import { comEmpresa, comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import { arquivoDaMidia, RecusaDasMidias } from "../vendas/midias.ts";
import { contarSugestaoSemEdicao, type OpcoesDoAtendimento, pedirAoAtendente } from "./atendimento.ts";
import { usarCodigoDoSite } from "./balao.ts";
import {
  type ClienteDaEvolution,
  ErroDaEvolution,
  type MensagemComArquivo,
  nomeDaInstancia,
} from "./evolution.ts";
import {
  destinoDoIdentificador,
  lerEntregaDaEvolution,
  lerMensagemDaEvolution,
  lerReacaoDaEvolution,
  nomeLimpo,
} from "./leitura.ts";
import { tratarReacao } from "./reacoes.ts";
import { falarAntesDeEnviar, type OpcoesDaFala, textoDepoisDoAudio } from "./resposta-em-audio.ts";
import { buscarConversa, quemOlhaConversas, RecusaDasConversas, receberMensagem } from "./servico.ts";

type Log = {
  info(o: unknown, m?: string): void;
  warn(o: unknown, m?: string): void;
  error(o: unknown, m?: string): void;
};

export interface OpcoesDasMensagens {
  poolApp: pg.Pool;
  evolution: ClienteDaEvolution;
  /** O depósito e o antivírus dos anexos; nulo: os arquivos não são baixados (ficam "não baixados"). */
  arquivos: ServicosDosAnexos | null;
  log: Log;
  /** O agente do canal (M8-05): a mensagem do cliente pode virar trabalho para ele. */
  atendimento?: OpcoesDoAtendimento;
  /** A resposta do agente em áudio (M12-14): a voz da conta da empresa que fala. Sem ela, a resposta sai por escrito. */
  fala?: OpcoesDaFala;
  /** M13-06: envia a mensagem de uma troca de e-mail pela caixa do canal. Devolve os segundos para tentar de novo. */
  email?: (empresaId: string, mensagemId: string) => Promise<number | null>;
  /** Leva uma mensagem nova à fila de envio (o texto que sai depois do áudio, M12-14). */
  enfileirar?: (empresaId: string, mensagemId: string) => Promise<void>;
  /** O áudio que chega vai para a fila de transcrição (M8-08); o agente atende depois dela. */
  transcrever?: (empresaId: string, mensagemId: string) => Promise<void>;
  /**
   * O número de equipe (M8-13): antes da caixa, a mensagem de uma pessoa vinculada da equipe (ou um código de vínculo)
   * é tratada por lá. Verdadeiro: não vai para a caixa de clientes.
   */
  equipe?: (
    quem: { empresaId: string; canalId: string },
    instancia: string,
    data: unknown,
    mensagem: Omit<MensagemQueChegou, "canalId">,
    /** A foto ou o documento da mensagem (M10-10), para baixar da Evolution. */
    arquivo: { nome: string; mime: string | null } | null,
  ) => Promise<boolean>;
}

/** Até quantas vezes a fila tenta mandar uma mensagem antes de marcar "falhou". */
export const TENTATIVAS_DE_ENVIO = 3;

const caminhoDoArquivo = (empresaId: string, arquivoId: string) => `conversas/${empresaId}/${arquivoId}`;

// Chegou -----------------------------------------------------------------------------------------------------------

/**
 * Grava o arquivo de uma mensagem: passa pelo antivírus e, limpo, vai para o depósito. Bloqueado, grande demais ou
 * sem o depósito fica só o registro (a mensagem mostra o porquê).
 */
export async function gravarArquivo(
  o: Pick<OpcoesDasMensagens, "poolApp" | "arquivos">,
  empresaId: string,
  mensagemId: string,
  a: { nome: string; mime: string | null; dados: Buffer | null; segundos?: number | null },
) {
  // O id é sorteado antes, para o caminho no depósito ser o do registro.
  const idDoArquivo = crypto.randomUUID();
  const mime =
    a.mime && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(a.mime.split(";")[0] ?? "")
      ? (a.mime.split(";")[0] as string)
      : "application/octet-stream";
  const nome = nomeLimpo(a.nome, "arquivo");
  const registrar = (situacao: string, extra: { tamanho?: number; caminho?: string; achado?: string } = {}) =>
    comEmpresa(o.poolApp, empresaId, (c) =>
      c.query<{ id: string }>(
        `insert into arquivos_de_conversa (id, empresa_id, mensagem_id, nome, tipo, tamanho, situacao, caminho,
                                           achado_do_antivirus, segundos)
         values (coalesce($7::uuid, uuidv7()), empresa_ativa(), $1, $2, $3, $4, $5, $6, $8, $9)
         on conflict (mensagem_id) do nothing returning id`,
        [
          mensagemId,
          nome,
          mime,
          extra.tamanho ?? null,
          situacao,
          extra.caminho ?? null,
          idDoArquivo,
          extra.achado ?? null,
          a.segundos ?? null,
        ],
      ),
    );
  if (!a.dados || !o.arquivos) return registrar("nao_baixado");
  if (a.dados.length > TAMANHO_MAXIMO_DO_ARQUIVO_DA_CONVERSA)
    return registrar("grande_demais", { tamanho: a.dados.length });
  const resultado = await o.arquivos.antivirus.conferir(a.dados);
  if (!resultado.limpo)
    return registrar("bloqueado", { tamanho: a.dados.length, achado: resultado.achado.slice(0, 200) });
  const caminho = caminhoDoArquivo(empresaId, idDoArquivo);
  await o.arquivos.deposito.gravar(caminho, a.dados, mime);
  try {
    return await registrar("disponivel", { tamanho: a.dados.length, caminho });
  } catch (erro) {
    await o.arquivos.deposito.apagar(caminho).catch(() => {});
    throw erro;
  }
}

/**
 * A assinatura em negrito de uma mensagem que sai pelo WhatsApp (decisão 0065), ou nula. Agente: o nome (o do canal ou
 * o dele) com a marca de IA opcional, se o canal assina o agente. Pessoa: conforme a escolha da equipe. Sistema
 * (fora do horário, passagem): o nome das automáticas, se houver. O padrão não assina nada.
 */
export function assinaturaDaMensagem(l: {
  autor: string;
  agente: string | null;
  pessoa: string | null;
  empresa: string;
  assinatura: AssinaturaNoWhatsapp;
}): string | null {
  const a = l.assinatura;
  // O emoji (opcional, decisão 0065) vem antes do nome em negrito, só quando há assinatura.
  const negrito = (nome: string | null, emoji?: string | null) =>
    nome?.trim() ? `${emoji?.trim() ? `${emoji.trim()} ` : ""}*${nome.trim()}:*` : null;
  if (l.autor === "agente") {
    if (!a.assinarAgente) return null;
    const nome = a.nomeDoAgente ?? l.agente;
    if (!nome) return null;
    return negrito(a.marcaDeIa ? `${nome} (${a.textoDaMarca})` : nome, a.emojiDoAgente);
  }
  if (l.autor === "pessoa") {
    if (a.equipe === "fixo") return negrito(a.equipeFixo, a.emojiDaEquipe);
    if (a.equipe === "primeiro_nome_e_empresa")
      return negrito(l.pessoa ? `${l.pessoa}, da ${l.empresa}` : l.empresa, a.emojiDaEquipe);
    if (a.equipe === "primeiro_nome") return negrito(l.pessoa, a.emojiDaEquipe);
    return null;
  }
  if (l.autor === "sistema") return negrito(a.automaticas, a.emojiDasAutomaticas);
  return null;
}

/**
 * A chave e o conteúdo da mensagem como chegaram no aviso, só para pedir o arquivo à Evolution (que não guarda as
 * mensagens no banco dela). Não vão para o banco do Mago OS, para o registro nem para a auditoria.
 */
export function mensagemComArquivo(data: unknown): MensagemComArquivo | null {
  if (!data || typeof data !== "object") return null;
  const { key, message } = data as { key?: unknown; message?: unknown };
  if (!key || typeof key !== "object" || !message || typeof message !== "object") return null;
  const id = (key as { id?: unknown }).id;
  if (typeof id !== "string" || id.length === 0) return null;
  return { key: key as MensagemComArquivo["key"], message: message as Record<string, unknown> };
}

/** Mensagem nova da Evolution (do contato ou do próprio número). Grupos, status e controle são ignorados. */
export async function tratarMensagemNova(
  o: OpcoesDasMensagens,
  quem: { empresaId: string; canalId: string },
  instancia: string,
  data: unknown,
): Promise<void> {
  // A reação com emoji (decisão 0149) muda uma mensagem que já existe; não é mensagem nova.
  const reacao = lerReacaoDaEvolution(data);
  if (reacao) return tratarReacao(o, quem, reacao);
  const lida = lerMensagemDaEvolution(data);
  if (lida.ignorar) return;
  if (
    o.equipe &&
    !lida.mensagem.doCelular &&
    (await o.equipe(quem, instancia, data, lida.mensagem, lida.arquivo))
  )
    return;
  const r = await comEmpresa(o.poolApp, quem.empresaId, async (c) => {
    const canal = await c.query(
      "select 1 from canais_de_contato where id = $1 and empresa_id = empresa_ativa() and provedor = 'evolution'",
      [quem.canalId],
    );
    if ((canal.rowCount ?? 0) === 0) return null;
    const recebida = await receberMensagem(c, { ...lida.mensagem, canalId: quem.canalId });
    // "Continuar no WhatsApp" (M8-07): o código do balão liga o visitante do site a este contato.
    if (recebida.mensagemId && !lida.mensagem.doCelular)
      await usarCodigoDoSite(c, quem.canalId, recebida.contatoId, lida.mensagem.texto);
    return recebida;
  });
  if (!r?.mensagemId) return;
  // O agente do canal atende (M8-05). O arquivo, se houver, é gravado antes, para ele ver a mensagem inteira.
  const atender = async () => {
    if (o.atendimento && !lida.mensagem.doCelular)
      await pedirAoAtendente(o.atendimento, quem.empresaId, r.conversaId).catch((erro: unknown) =>
        o.log.error({ erro: (erro as Error).message }, "Atendimento: não pediu ao agente"),
      );
  };
  if (!lida.arquivo) return atender();
  let dados: Buffer | null = null;
  const original = mensagemComArquivo(data);
  if (o.arquivos && original) {
    const baixado = await o.evolution.baixarArquivo(instancia, original).catch((erro: unknown) => {
      o.log.warn({ erro: (erro as Error).message }, "Arquivo da mensagem não baixou da Evolution");
      return null;
    });
    if (baixado) {
      dados = Buffer.from(baixado.base64, "base64");
      lida.arquivo.mime = lida.arquivo.mime ?? baixado.mime;
    }
  }
  await gravarArquivo(o, quem.empresaId, r.mensagemId, { ...lida.arquivo, dados });
  // O áudio do cliente (M8-08): primeiro a transcrição; o agente atende quando ela chegar.
  if (lida.mensagem.tipo === "audio" && !lida.mensagem.doCelular && o.transcrever) {
    const mensagemId = r.mensagemId;
    await comEmpresa(o.poolApp, quem.empresaId, (c) =>
      c.query(
        "update mensagens_com_contatos set transcricao_situacao = 'transcrevendo' where id = $1 and empresa_id = empresa_ativa()",
        [mensagemId],
      ),
    );
    return o.transcrever(quem.empresaId, mensagemId);
  }
  await atender();
}

const ORDEM_DA_ENTREGA: Record<SituacaoDeEntrega, number> = {
  pendente: 0,
  enviada: 1,
  entregue: 2,
  lida: 3,
  falhou: 4,
};

/** Aviso de entrega: a situação só avança (lida não volta a entregue); falhou vale a qualquer momento. */
export async function tratarEntrega(
  o: OpcoesDasMensagens,
  quem: { empresaId: string; canalId: string },
  data: unknown,
) {
  const e = lerEntregaDaEvolution(data);
  if (!e) return;
  await comEmpresa(o.poolApp, quem.empresaId, async (c) => {
    const m = await c.query<{ id: string; entrega: SituacaoDeEntrega | null }>(
      `select id, entrega from mensagens_com_contatos where empresa_id = empresa_ativa() and canal_id = $1
          and id_no_provedor = $2 and direcao = 'saiu' for update`,
      [quem.canalId, e.id],
    );
    const atual = m.rows[0];
    if (!atual?.entrega) return;
    const avanca =
      e.entrega === "falhou"
        ? atual.entrega !== "lida"
        : ORDEM_DA_ENTREGA[e.entrega] > ORDEM_DA_ENTREGA[atual.entrega];
    if (!avanca || atual.entrega === "falhou") return;
    await c.query(
      `update mensagens_com_contatos set entrega = $2,
              motivo_da_falha = case when $2 = 'falhou' then 'O WhatsApp não entregou a mensagem.' else null end
        where id = $1 and empresa_id = empresa_ativa()`,
      [atual.id, e.entrega],
    );
  });
}

// Sai --------------------------------------------------------------------------------------------------------------

/** O tipo de arquivo que vai como foto (o resto vai como documento). */
const ehFoto = (tipo: string) => /^image\/(png|jpeg|webp)$/.test(tipo);
/** A voz gravada na caixa (M8-08): até 5 MB, cerca de 5 minutos no formato do navegador. */
const BYTES_MAXIMOS_DA_VOZ = 5 * 1024 * 1024;

/**
 * Cria a mensagem que sai ("pendente"), com o arquivo já passado pelo antivírus. Quem manda pela fila é
 * enviarPendente. A conversa precisa estar aberta e o canal ser de WhatsApp.
 */
export async function criarMensagemQueSai(
  o: Pick<OpcoesDasMensagens, "poolApp" | "arquivos">,
  c: pg.PoolClient,
  empresaId: string,
  conversa: ConversaComContato,
  autor: { pessoaId: string } | { agenteId: string },
  pedido: {
    texto?: string;
    arquivo?: { nome: string; tipo: string; base64: string };
    voz?: boolean;
    /** M13-06, no e-mail: para quem vai (sem isto, a todos da troca). */
    destinatarios?: DestinatariosDoEmail;
    /** M13-06, no e-mail encaminhado: os arquivos do e-mail original que vão junto. */
    anexosEncaminhados?: string[];
  },
  /** A chave de API que mandou pela API pública (M8-11): fica marcada na mensagem. */
  chaveDeApiId: string | null = null,
  /** A resposta que sai pelo próprio chamado (M11-03) já fica na linha do tempo dele: não entra de novo (M11-04). */
  opcoes: { semChamado?: boolean } = {},
): Promise<string> {
  // O balão do site (M8-07) recebe só texto: o visitante busca a mensagem pelo próprio balão.
  if (conversa.canal.provedor === "site" && pedido.arquivo)
    throw new RecusaDasConversas("Pelo balão do site, por enquanto, só texto.");
  if (conversa.situacao === "resolvida") throw new RecusaDasConversas("Reabra a conversa para responder.");
  // M13-06: só o e-mail aceita texto longo (até 20 mil letras); o WhatsApp e o balão, até 4.096.
  const porEmail = conversa.canal.provedor === "email";
  if (!porEmail && (pedido.texto?.length ?? 0) > 4096)
    throw new RecusaDasConversas("A mensagem pode ter até 4.096 letras.");
  if (!porEmail && (pedido.destinatarios || pedido.anexosEncaminhados))
    throw new RecusaDasConversas("Escolher os destinatários só vale no e-mail.");
  // A voz gravada na caixa (M8-08): só no WhatsApp, só áudio, até 5 MB (cerca de 5 minutos).
  const voz = !!pedido.voz;
  if (voz) {
    if (conversa.canal.provedor !== "evolution")
      throw new RecusaDasConversas("A mensagem de voz sai só pelo WhatsApp.");
    if (
      !pedido.arquivo ||
      !/^audio\/(webm|ogg|mp4|mpeg|aac|x-m4a)$/.test(pedido.arquivo.tipo.split(";")[0] ?? "")
    )
      throw new RecusaDasConversas("A mensagem de voz precisa ser um áudio.");
    if (Buffer.byteLength(pedido.arquivo.base64, "base64") > BYTES_MAXIMOS_DA_VOZ)
      throw new RecusaDasConversas("A mensagem de voz pode ter até 5 minutos.");
  }
  let dados: Buffer | null = null;
  if (pedido.arquivo) {
    if (!o.arquivos) throw new RecusaDasConversas("Os arquivos ainda não estão ligados neste ambiente.");
    dados = Buffer.from(pedido.arquivo.base64, "base64");
    if (dados.length === 0 || dados.length > TAMANHO_MAXIMO_DO_ARQUIVO_DA_CONVERSA)
      throw new RecusaDasConversas("O arquivo precisa ter até 25 MB.");
    const r = await o.arquivos.antivirus.conferir(dados).catch(() => {
      throw new RecusaDasConversas("O antivírus está fora do ar. Tente de novo em alguns minutos.");
    });
    if (!r.limpo) throw new RecusaDasConversas("O antivírus bloqueou o arquivo e ele não foi enviado.");
  }
  const tipo = voz
    ? "audio"
    : pedido.arquivo
      ? ehFoto(pedido.arquivo.tipo)
        ? "foto"
        : "documento"
      : "texto";
  const m = await c.query<{ id: string }>(
    `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, autor_pessoa_id,
                                         autor_agente_id, tipo, texto, entrega, chave_de_api_id)
     values (empresa_ativa(), $1, $2, 'saiu', $3, $4, $5, $6, $7, 'pendente', $8) returning id`,
    [
      conversa.id,
      conversa.canal.id,
      "pessoaId" in autor ? "pessoa" : "agente",
      "pessoaId" in autor ? autor.pessoaId : null,
      "agenteId" in autor ? autor.agenteId : null,
      tipo,
      pedido.texto?.trim() || null,
      chaveDeApiId,
    ],
  );
  const mensagemId = m.rows[0]?.id as string;
  if (porEmail && (pedido.destinatarios || pedido.anexosEncaminhados?.length)) {
    // Os destinatários escolhidos (o envio completa o remetente e o assunto) e os anexos do e-mail encaminhado.
    const caixa = await c.query<{ identificador: string; nome: string }>(
      "select identificador, nome from canais_de_contato where id = $1 and empresa_id = empresa_ativa()",
      [conversa.canal.id],
    );
    const cabecalho = pedido.destinatarios
      ? {
          de: { endereco: caixa.rows[0]?.identificador ?? "", nome: caixa.rows[0]?.nome ?? null },
          para: pedido.destinatarios.para.map((p) => ({
            endereco: p.endereco.trim().toLowerCase(),
            nome: p.nome,
          })),
          cc: pedido.destinatarios.cc.map((p) => ({
            endereco: p.endereco.trim().toLowerCase(),
            nome: p.nome,
          })),
          assunto: null,
        }
      : null;
    await c.query(
      `update mensagens_com_contatos set email = coalesce($2::jsonb, email), anexos_encaminhados = $3
        where id = $1 and empresa_id = empresa_ativa()`,
      [
        mensagemId,
        cabecalho ? JSON.stringify(cabecalho) : null,
        pedido.anexosEncaminhados?.length ? pedido.anexosEncaminhados.slice(0, 20) : null,
      ],
    );
  }
  if (pedido.arquivo && dados && o.arquivos) {
    const arquivoId = crypto.randomUUID();
    const caminho = caminhoDoArquivo(empresaId, arquivoId);
    await o.arquivos.deposito.gravar(caminho, dados, pedido.arquivo.tipo);
    await c.query(
      `insert into arquivos_de_conversa (id, empresa_id, mensagem_id, nome, tipo, tamanho, situacao, caminho)
       values ($1, empresa_ativa(), $2, $3, $4, $5, 'disponivel', $6)`,
      [
        arquivoId,
        mensagemId,
        nomeLimpo(pedido.arquivo.nome, "arquivo"),
        pedido.arquivo.tipo,
        dados.length,
        caminho,
      ],
    );
  }
  await c.query(
    `update conversas_com_contatos set ultimo_a_responder = $2, ultima_mensagem_em = now(),
            situacao = 'esperando_cliente'
      where id = $1 and empresa_id = empresa_ativa()`,
    [conversa.id, "pessoaId" in autor ? "pessoa" : "agente"],
  );
  // A resposta da equipe ou do agente pela conversa entra no chamado em andamento dela (M11-04).
  if (!opcoes.semChamado)
    await respostaNaConversa(c, conversa.id, autor, { mensagemId, tipo, texto: pedido.texto ?? null });
  return mensagemId;
}

/** Avisa os administradores de que o ritmo segurou mensagens do canal (no máximo uma vez por hora). */
async function avisarQueSegurou(c: pg.PoolClient, canalId: string, nome: string) {
  const r = await c.query(
    `update canais_de_contato set segurando_avisado_em = now()
      where id = $1 and empresa_id = empresa_ativa()
        and (segurando_avisado_em is null or segurando_avisado_em < now() - interval '1 hour') returning id`,
    [canalId],
  );
  if ((r.rowCount ?? 0) === 0) return;
  const admins = await c.query<{ pessoa_id: string }>(
    "select pessoa_id from vinculos where empresa_id = empresa_ativa() and perfil = 'administrador' and situacao = 'ativo'",
  );
  for (const a of admins.rows)
    await criarAviso(c, {
      pessoaId: a.pessoa_id,
      tipo: "canal_segurando_mensagens",
      texto: `O canal "${nome}" chegou ao limite de mensagens por minuto ou por hora. As próximas saem sozinhas, um pouco depois, para diminuir o risco de bloqueio do número.`,
      link: "/canais",
    });
}

/**
 * Manda uma mensagem pendente (trabalho da fila). Devolve em quantos segundos tentar de novo (ritmo do número ou
 * falha da Evolution), ou nulo quando terminou (enviada ou falhou de vez).
 */
export async function enviarPendente(
  o: OpcoesDasMensagens,
  empresaId: string,
  mensagemId: string,
): Promise<number | null> {
  type Linha = {
    canal_id: string;
    canal_nome: string;
    canal_situacao: string;
    provedor: string;
    limite_por_minuto: number;
    limite_por_hora: number;
    identificador: string;
    tipo: string;
    texto: string | null;
    tentativas: number;
    arquivo_nome: string | null;
    arquivo_tipo: string | null;
    arquivo_caminho: string | null;
    no_minuto: number;
    na_hora: number;
    mais_antiga_do_minuto: Date | null;
    mais_antiga_da_hora: Date | null;
    ultima_ao_contato: Date | null;
    autor: string;
    agente: string | null;
    pessoa: string | null;
    empresa: string;
    assinatura: AssinaturaNoWhatsapp;
  };
  // M12-14: a resposta marcada "falar" vira áudio antes de tudo (sem voz, continua texto).
  if (o.fala) await falarAntesDeEnviar(o.fala, o.arquivos, o.poolApp, empresaId, mensagemId);
  const falhar = (motivo: string) =>
    comEmpresa(o.poolApp, empresaId, (c) =>
      c.query(
        `update mensagens_com_contatos set entrega = 'falhou', motivo_da_falha = $2
          where id = $1 and empresa_id = empresa_ativa() and entrega = 'pendente'`,
        [mensagemId, motivo],
      ),
    );
  const preparado = await comEmpresa(o.poolApp, empresaId, async (c) => {
    const r = await c.query<Linha>(
      `select m.canal_id, cn.nome as canal_nome, cn.situacao as canal_situacao, cn.limite_por_minuto, cn.limite_por_hora,
              cn.provedor, cn.assinatura_no_whatsapp as assinatura, m.autor, ag.nome as agente,
              split_part(p.nome, ' ', 1) as pessoa, e.nome as empresa,
              cv.identificador, m.tipo, coalesce(m.texto_para_o_contato, m.texto) as texto, m.tentativas,
              a.nome as arquivo_nome, a.tipo as arquivo_tipo, a.caminho as arquivo_caminho,
              (select count(*)::int from mensagens_com_contatos x where x.canal_id = m.canal_id and x.empresa_id = m.empresa_id
                  and x.enviada_ao_provedor_em > now() - interval '1 minute') as no_minuto,
              (select count(*)::int from mensagens_com_contatos x where x.canal_id = m.canal_id and x.empresa_id = m.empresa_id
                  and x.enviada_ao_provedor_em > now() - interval '1 hour') as na_hora,
              (select min(x.enviada_ao_provedor_em) from mensagens_com_contatos x where x.canal_id = m.canal_id
                  and x.empresa_id = m.empresa_id and x.enviada_ao_provedor_em > now() - interval '1 minute') as mais_antiga_do_minuto,
              (select min(x.enviada_ao_provedor_em) from mensagens_com_contatos x where x.canal_id = m.canal_id
                  and x.empresa_id = m.empresa_id and x.enviada_ao_provedor_em > now() - interval '1 hour') as mais_antiga_da_hora,
              (select max(x.enviada_ao_provedor_em) from mensagens_com_contatos x where x.conversa_id = m.conversa_id
                  and x.empresa_id = m.empresa_id and x.id <> m.id) as ultima_ao_contato
         from mensagens_com_contatos m
         join canais_de_contato cn on cn.id = m.canal_id and cn.empresa_id = m.empresa_id
         join conversas_com_contatos cv on cv.id = m.conversa_id and cv.empresa_id = m.empresa_id
         left join arquivos_de_conversa a on a.mensagem_id = m.id and a.empresa_id = m.empresa_id
         left join agentes ag on ag.id = m.autor_agente_id and ag.empresa_id = m.empresa_id
         left join pessoas p on p.id = m.autor_pessoa_id
         join empresas e on e.id = m.empresa_id
        where m.id = $1 and m.empresa_id = empresa_ativa() and m.entrega = 'pendente' and m.direcao = 'saiu'
        for update of m`,
      [mensagemId],
    );
    const l = r.rows[0];
    if (!l) return { fim: true as const };
    // O balão do site (M8-07) busca as mensagens sozinho: fica "pendente" até o balão receber.
    if (l.provedor === "site") return { fim: true as const };
    // M13-06: o e-mail sai pela caixa do canal (nucleo/src/email/enviar.ts), fora desta transação.
    if (l.provedor === "email") return { email: true as const };
    if (l.canal_situacao !== "conectado") return { falha: "O número do canal não está conectado." };
    const destino = destinoDoIdentificador(l.identificador);
    if (!destino) return { falha: "Este contato não tem um número de WhatsApp para responder." };
    const agora = Date.now();
    let esperar = 0;
    if (l.no_minuto >= l.limite_por_minuto && l.mais_antiga_do_minuto)
      esperar = Math.max(esperar, Math.ceil((l.mais_antiga_do_minuto.getTime() + 60_000 - agora) / 1000));
    if (l.na_hora >= l.limite_por_hora && l.mais_antiga_da_hora)
      esperar = Math.max(esperar, Math.ceil((l.mais_antiga_da_hora.getTime() + 3_600_000 - agora) / 1000));
    if (esperar > 0) {
      await avisarQueSegurou(c, l.canal_id, l.canal_nome);
      return { esperar };
    }
    if (l.ultima_ao_contato) {
      const falta = l.ultima_ao_contato.getTime() + SEGUNDOS_ENTRE_MENSAGENS_AO_CONTATO * 1000 - agora;
      if (falta > 0) return { esperar: Math.ceil(falta / 1000) };
    }
    // Reserva a vez no ritmo antes de mandar (duas filas ao mesmo tempo não passam do limite).
    await c.query(
      `update mensagens_com_contatos set enviada_ao_provedor_em = now(), tentativas = tentativas + 1
        where id = $1 and empresa_id = empresa_ativa()`,
      [mensagemId],
    );
    return { linha: l, destino };
  });
  if ("fim" in preparado) return null;
  if ("email" in preparado) {
    if (o.email) return o.email(empresaId, mensagemId);
    await falhar("O envio de e-mail não está ligado neste servidor.");
    return null;
  }
  if ("falha" in preparado) {
    await falhar(preparado.falha as string);
    return null;
  }
  if ("esperar" in preparado) return preparado.esperar as number;
  const { linha: l, destino } = preparado;
  const instancia = nomeDaInstancia(empresaId, l.canal_id);
  // A assinatura (decisão 0065) entra só aqui, no envio: o texto guardado na caixa fica como foi escrito.
  const assinatura = assinaturaDaMensagem(l);
  const assinado = (texto: string | null) => (texto && assinatura ? `${assinatura} ${texto}` : texto);
  try {
    let id: string;
    if (l.tipo === "audio" && l.arquivo_caminho && o.arquivos) {
      // A voz gravada na caixa (M8-08): a Evolution converte para a mensagem de voz do WhatsApp.
      const dados = await o.arquivos.deposito.ler(l.arquivo_caminho);
      id = (await o.evolution.enviarVoz(instancia, destino, dados.toString("base64"))).id;
    } else if (l.arquivo_caminho && l.arquivo_tipo && o.arquivos) {
      const dados = await o.arquivos.deposito.ler(l.arquivo_caminho);
      id = (
        await o.evolution.enviarArquivo(instancia, destino, {
          tipo: ehFoto(l.arquivo_tipo) ? "image" : "document",
          mime: l.arquivo_tipo,
          nomeDoArquivo: l.arquivo_nome ?? "arquivo",
          base64: dados.toString("base64"),
          ...(l.texto ? { legenda: assinado(l.texto) as string } : {}),
        })
      ).id;
    } else if (l.texto) {
      id = (await o.evolution.enviarTexto(instancia, destino, assinado(l.texto) as string)).id;
    } else {
      await falhar("A mensagem não tem texto nem arquivo.");
      return null;
    }
    await comEmpresa(o.poolApp, empresaId, (c) =>
      c.query(
        `update mensagens_com_contatos set id_no_provedor = coalesce(id_no_provedor, $2),
                entrega = case when entrega = 'pendente' then 'enviada' else entrega end, motivo_da_falha = null
          where id = $1 and empresa_id = empresa_ativa()`,
        [mensagemId, id],
      ),
    );
    // M12-14: depois do áudio, os detalhes (links, valores, listas e códigos) por escrito.
    if (l.tipo === "audio" && o.enfileirar) {
      const depois = await comEmpresa(o.poolApp, empresaId, (c) => textoDepoisDoAudio(c, mensagemId));
      if (depois) await o.enfileirar(empresaId, depois);
    }
    return null;
  } catch (erro) {
    if (!(erro instanceof ErroDaEvolution)) throw erro;
    o.log.warn({ erro: erro.message, mensagemId }, "Mensagem não saiu pela Evolution");
    if (l.tentativas + 1 >= TENTATIVAS_DE_ENVIO) {
      await falhar("O WhatsApp não aceitou a mensagem agora. Tente de novo.");
      return null;
    }
    // Volta para a fila, sem contar no ritmo (não saiu).
    await comEmpresa(o.poolApp, empresaId, (c) =>
      c.query(
        "update mensagens_com_contatos set enviada_ao_provedor_em = null where id = $1 and empresa_id = empresa_ativa()",
        [mensagemId],
      ),
    );
    return 30 * (l.tentativas + 1);
  }
}

// Prazo dos arquivos ---------------------------------------------------------------------------------------------------

/** Verificação diária: apaga do depósito os arquivos das conversas que passaram do prazo (o texto fica). */
export async function cuidarDoPrazoDosArquivos(
  poolApp: pg.Pool,
  arquivos: ServicosDosAnexos,
  log: Log,
): Promise<number> {
  let apagados = 0;
  const empresas = await poolApp.query<{ empresa_id: string }>(
    "select empresa_id from empresas_com_arquivos_de_conversa_vencidos()",
  );
  for (const { empresa_id } of empresas.rows) {
    const vencidos = await comEmpresa(poolApp, empresa_id, (c) =>
      c.query<{ id: string; caminho: string }>(
        `select id, caminho from arquivos_de_conversa where empresa_id = empresa_ativa() and situacao = 'disponivel'
            and apagar_em < now() order by apagar_em limit 500`,
      ),
    );
    for (const a of vencidos.rows) {
      try {
        await arquivos.deposito.apagar(a.caminho);
        await comEmpresa(poolApp, empresa_id, (c) =>
          c.query(
            "update arquivos_de_conversa set situacao = 'apagado', caminho = null, descricao_da_ia = null, descrita_em = null, texto_do_pdf = null, texto_tirado_em = null where id = $1 and empresa_id = empresa_ativa()",
            [a.id],
          ),
        );
        apagados += 1;
      } catch (erro) {
        log.warn(
          { erro: (erro as Error).message, empresaId: empresa_id },
          "Arquivo de conversa vencido não apagou",
        );
      }
    }
  }
  return apagados;
}

// Rotas ------------------------------------------------------------------------------------------------------------

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

export interface OpcoesDasRotasDoEnvio {
  verificador: Verificador;
  poolApp: pg.Pool;
  arquivos: ServicosDosAnexos | null;
  /** Leva a mensagem à fila de envio (na API) ou manda na hora (nos testes). */
  enfileirar: (empresaId: string, mensagemId: string) => Promise<void>;
  /** "Transcrever de novo" (M8-08): leva o áudio à fila de transcrição; sem ela, a rota não existe. */
  transcreverDeNovo?: (empresaId: string, mensagemId: string) => Promise<void>;
}

/** Os minutos do link de baixar o arquivo de uma conversa. */
const MINUTOS_DO_LINK = 5;

export function registrarRotasDoEnvio(app: FastifyInstance, o: OpcoesDasRotasDoEnvio): void {
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(o.poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  const olha = (pedido: FastifyRequest, acao: "ver" | "criar") => {
    const { sessao, permissoes } = acessoDo(pedido);
    return quemOlhaConversas(permissoes, sessao.pessoa.id, acao);
  };
  const registrar = (
    pedido: FastifyRequest,
    acao: string,
    conversaId: string,
    detalhes: Record<string, unknown>,
  ) => {
    const { sessao } = acessoDo(pedido);
    return auditar(
      o.poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao,
        alvo: { tipo: "conversa", id: conversaId },
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        detalhes,
      },
      pedido.log,
    );
  };
  const naoEncontrada = (resposta: FastifyReply) =>
    resposta.code(404).send({ code: "NAO_ENCONTRADA", message: "Conversa não encontrada." });
  const recusa = (resposta: FastifyReply, erro: unknown) => {
    if (erro instanceof RecusaDasConversas)
      return resposta.code(400).send({ code: "MENSAGEM_RECUSADA", message: erro.message });
    throw erro;
  };

  // "Transcrever de novo" (M8-08): o áudio que chegou e não foi transcrito (ou a transcrição falhou).
  const transcreverDeNovo = o.transcreverDeNovo;
  if (transcreverDeNovo)
    app.post(
      "/conversas-com-contatos/:id/mensagens/:mensagemId/transcrever",
      { preHandler: o.verificador.exigir("conversas", "criar") },
      async (pedido, resposta) => {
        const { id, mensagemId } = pedido.params as { id: string; mensagemId: string };
        const { sessao } = acessoDo(pedido);
        const feito = await naEmpresa(pedido, async (c) => {
          if (!(await buscarConversa(c, [olha(pedido, "criar")], id))) return null;
          const m = await c.query(
            `update mensagens_com_contatos set transcricao_situacao = 'transcrevendo'
              where id = $1 and conversa_id = $2 and empresa_id = empresa_ativa() and tipo = 'audio'
                and direcao = 'chegou' and coalesce(transcricao_situacao, '') <> 'transcrevendo' returning id`,
            [/^[0-9a-f-]{36}$/i.test(mensagemId) ? mensagemId : null, id],
          );
          return (m.rowCount ?? 0) > 0;
        });
        if (feito === null) return naoEncontrada(resposta);
        if (!feito)
          return resposta.code(400).send({
            code: "MENSAGEM_RECUSADA",
            message: "Esse áudio já está sendo transcrito, ou não é um áudio.",
          });
        await transcreverDeNovo(sessao.empresaId, mensagemId);
        await registrar(pedido, "conversa.transcreveu", id, { mensagemId });
        return resposta.code(202).send({ situacao: "transcrevendo" });
      },
    );

  app.post(
    "/conversas-com-contatos/:id/mensagens",
    { preHandler: o.verificador.exigir("conversas", "criar"), bodyLimit: 36 * 1024 * 1024 },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const r = conferir(PedidoDeMensagemNaConversa, pedido.body, [
        (p) => (p.destinatarios ? problemasDosDestinatarios(p.destinatarios, "/destinatarios") : []),
      ]);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao } = acessoDo(pedido);
      // Pela API pública (M8-11, decisão 0060): só texto, só em conversa aberta, até 60 por hora por chave.
      const chaveDeApiId = identidadeDaPonte(pedido)?.chaveId || null;
      try {
        if (chaveDeApiId && (r.valor.arquivo || r.valor.voz || !r.valor.texto || r.valor.destinatarios))
          throw new RecusaDasConversas("Pela API, por enquanto, só texto.");
        const feito = await naEmpresa(pedido, async (c) => {
          const conversa = await buscarConversa(c, [olha(pedido, "criar")], id, true);
          if (!conversa) return null;
          if (chaveDeApiId) {
            const n = await c.query<{ n: number }>(
              `select count(*)::int as n from mensagens_com_contatos
                where empresa_id = empresa_ativa() and chave_de_api_id = $1 and recebida_em > now() - interval '1 hour'`,
              [chaveDeApiId],
            );
            if ((n.rows[0]?.n ?? 0) >= LIMITES_DA_API.mensagensPorHoraPorChave)
              throw new RecusaDasConversas(
                `Esta chave já mandou ${LIMITES_DA_API.mensagensPorHoraPorChave} mensagens na última hora. Espere um pouco.`,
              );
          }
          const mensagemId = await criarMensagemQueSai(
            o,
            c,
            sessao.empresaId,
            conversa,
            { pessoaId: sessao.pessoa.id },
            r.valor,
            chaveDeApiId,
          );
          // M13-06: a resposta escrita num rascunho tira o rascunho (só o da própria pessoa).
          if (r.valor.rascunhoId)
            await c.query(
              "delete from rascunhos_de_email where id = $1 and empresa_id = empresa_ativa() and pessoa_id = $2",
              [r.valor.rascunhoId, sessao.pessoa.id],
            );
          return mensagemId;
        });
        if (!feito) return naoEncontrada(resposta);
        await o.enfileirar(sessao.empresaId, feito);
        await registrar(pedido, "conversa.enviou", id, {
          mensagemId: feito,
          comArquivo: !!r.valor.arquivo,
          ...(chaveDeApiId ? { chaveDeApiId } : {}),
        });
        return resposta.code(201).send({ mensagemId: feito });
      } catch (erro) {
        return recusa(resposta, erro);
      }
    },
  );

  app.post(
    "/conversas-com-contatos/:id/mensagens/:mensagemId/tentar",
    { preHandler: o.verificador.exigir("conversas", "criar") },
    async (pedido, resposta) => {
      const { id, mensagemId } = pedido.params as { id: string; mensagemId: string };
      const { sessao } = acessoDo(pedido);
      const feito = await naEmpresa(pedido, async (c) => {
        const conversa = await buscarConversa(c, [olha(pedido, "criar")], id);
        if (!conversa) return null;
        const m = await c.query(
          `update mensagens_com_contatos set entrega = 'pendente', motivo_da_falha = null, tentativas = 0,
                  enviada_ao_provedor_em = null
            where id = $1 and conversa_id = $2 and empresa_id = empresa_ativa() and entrega = 'falhou'
              and direcao = 'saiu' and not pelo_celular returning id`,
          [/^[0-9a-f-]{36}$/i.test(mensagemId) ? mensagemId : null, id],
        );
        return (m.rowCount ?? 0) > 0;
      });
      if (feito === null) return naoEncontrada(resposta);
      if (!feito)
        return resposta
          .code(400)
          .send({ code: "NAO_FALHOU", message: "Só dá para mandar de novo a mensagem que falhou." });
      await o.enfileirar(sessao.empresaId, mensagemId);
      await registrar(pedido, "conversa.reenviou", id, { mensagemId });
      return { ok: true };
    },
  );

  // As sugestões do agente (M8-05): enviar como está (conta para a autonomia), enviar editada, ou descartar.
  app.post(
    "/conversas-com-contatos/:id/sugestoes/:sugestaoId/enviar",
    { preHandler: o.verificador.exigir("conversas", "criar") },
    async (pedido, resposta) => {
      const { id, sugestaoId } = pedido.params as { id: string; sugestaoId: string };
      const r = conferir(PedidoDeEnviarSugestao, pedido.body ?? {});
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao } = acessoDo(pedido);
      try {
        const feito = await naEmpresa(pedido, async (c) => {
          const conversa = await buscarConversa(c, [olha(pedido, "criar")], id, true);
          if (!conversa) return null;
          const s = await c.query<{
            texto: string;
            agente_id: string | null;
            com_pessoa: boolean;
            midia_id: string | null;
          }>(
            `select texto, agente_id, com_pessoa, midia_id from sugestoes_de_resposta
              where id = $1 and conversa_id = $2 and empresa_id = empresa_ativa() and situacao = 'pendente' for update`,
            [/^[0-9a-f-]{36}$/i.test(sugestaoId) ? sugestaoId : null, id],
          );
          const sugestao = s.rows[0];
          if (!sugestao) throw new RecusaDasConversas("Essa sugestão já foi usada ou descartada.");
          // Com mídia, a pessoa pode tirar a legenda (texto vazio); sem mídia, vazio é "como o agente escreveu".
          const texto =
            r.valor.texto !== undefined && (r.valor.texto.trim() || sugestao.midia_id)
              ? r.valor.texto.trim()
              : sugestao.texto;
          const editada = texto !== sugestao.texto;
          // A sugestão com mídia comercial (M9-05): o arquivo vai junto, e o texto é a legenda.
          const arquivo = sugestao.midia_id
            ? await arquivoDaMidia(c, o.arquivos, sugestao.midia_id).catch((erro) => {
                if (erro instanceof RecusaDasMidias) throw new RecusaDasConversas(erro.message);
                throw erro;
              })
            : null;
          // Sem edição, vai como o agente escreveu (autor: o agente); editada, a pessoa é a autora. Com uma pessoa
          // na conversa (M8-06), a pessoa é sempre a autora e a sugestão não conta para a autonomia.
          const mensagemId = await criarMensagemQueSai(
            o,
            c,
            sessao.empresaId,
            conversa,
            !editada && sugestao.agente_id && !sugestao.com_pessoa
              ? { agenteId: sugestao.agente_id }
              : { pessoaId: sessao.pessoa.id },
            { ...(texto.trim() ? { texto } : {}), ...(arquivo ? { arquivo } : {}) },
          );
          await c.query(
            `update sugestoes_de_resposta set situacao = $2, decidida_por = $3, decidida_em = now(), mensagem_id = $4
              where id = $1 and empresa_id = empresa_ativa()`,
            [sugestaoId, editada ? "editada" : "enviada", sessao.pessoa.id, mensagemId],
          );
          if (!editada && !sugestao.com_pessoa) await contarSugestaoSemEdicao(c, conversa.canal.id);
          return { mensagemId, editada };
        });
        if (!feito) return naoEncontrada(resposta);
        await o.enfileirar(sessao.empresaId, feito.mensagemId);
        await registrar(pedido, "sugestao.enviou", id, {
          sugestaoId,
          mensagemId: feito.mensagemId,
          editada: feito.editada,
        });
        return resposta.code(201).send(feito);
      } catch (erro) {
        return recusa(resposta, erro);
      }
    },
  );

  app.post(
    "/conversas-com-contatos/:id/sugestoes/:sugestaoId/descartar",
    { preHandler: o.verificador.exigir("conversas", "criar") },
    async (pedido, resposta) => {
      const { id, sugestaoId } = pedido.params as { id: string; sugestaoId: string };
      const { sessao } = acessoDo(pedido);
      const feito = await naEmpresa(pedido, async (c) => {
        if (!(await buscarConversa(c, [olha(pedido, "criar")], id))) return null;
        const s = await c.query(
          `update sugestoes_de_resposta set situacao = 'descartada', decidida_por = $3, decidida_em = now()
            where id = $1 and conversa_id = $2 and empresa_id = empresa_ativa() and situacao = 'pendente' returning id`,
          [/^[0-9a-f-]{36}$/i.test(sugestaoId) ? sugestaoId : null, id, sessao.pessoa.id],
        );
        return (s.rowCount ?? 0) > 0;
      });
      if (feito === null) return naoEncontrada(resposta);
      if (!feito)
        return resposta
          .code(400)
          .send({ code: "SUGESTAO_USADA", message: "Essa sugestão já foi usada ou descartada." });
      await registrar(pedido, "sugestao.descartou", id, { sugestaoId });
      return { ok: true };
    },
  );

  // O link (5 minutos) para ver ou baixar o arquivo de uma mensagem, para quem vê a conversa.
  app.get(
    "/conversas-com-contatos/:id/arquivos/:arquivoId",
    { preHandler: o.verificador.exigir("conversas", "ver") },
    async (pedido, resposta) => {
      const { id, arquivoId } = pedido.params as { id: string; arquivoId: string };
      const arquivos = o.arquivos;
      const achado = await naEmpresa(pedido, async (c) => {
        if (!(await buscarConversa(c, [olha(pedido, "ver")], id))) return null;
        const a = await c.query<{ nome: string; tipo: string; caminho: string | null; situacao: string }>(
          `select a.nome, a.tipo, a.caminho, a.situacao from arquivos_de_conversa a
             join mensagens_com_contatos m on m.id = a.mensagem_id and m.empresa_id = a.empresa_id
            where a.id = $1 and m.conversa_id = $2 and a.empresa_id = empresa_ativa()`,
          [/^[0-9a-f-]{36}$/i.test(arquivoId) ? arquivoId : null, id],
        );
        return a.rows[0] ?? null;
      });
      if (!achado)
        return resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Arquivo não encontrado." });
      if (!achado.caminho || !arquivos)
        return resposta
          .code(410)
          .send({ code: "ARQUIVO_INDISPONIVEL", message: "Este arquivo não está disponível." });
      const link = arquivos.deposito.linkDeDownload(
        achado.caminho,
        achado.nome,
        achado.tipo,
        MINUTOS_DO_LINK * 60,
      );
      return { url: link.url, expiraEm: link.expiraEm.toISOString() };
    },
  );
}
