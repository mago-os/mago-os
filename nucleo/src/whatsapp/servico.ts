/**
 * O WhatsApp da equipe (M8-09, decisão 0059; M8-13, decisão 0062): o que o Mago OS faz com cada mensagem de uma pessoa
 * da equipe, venha ela do número do Mago OS (a Meta, só para a empresa da Nolask) ou do número da própria empresa (a
 * Evolution, no número com a finalidade de equipe). É o mesmo que o bot do Telegram faz (M5): vincular pelo código,
 * reconhecer a pessoa, as palavras nova, tarefas, sair e ajuda, a conversa com o coordenador (o mesmo motor e a mesma
 * conversa do app) e as aprovações (botões pela Meta, "1" ou "2" pela Evolution) com o código do autenticador.
 *
 * Toda mensagem passa primeiro pelas travas (mensagens por minuto, códigos errados). No número do Mago OS, quem não tem
 * vínculo recebe sempre a mesma resposta fixa; no número da empresa, a mensagem de quem não é da equipe volta para a
 * caixa de clientes (ou recebe "só para a equipe"). Chegam texto, foto e documento (M10-10, decisão 0093): o arquivo
 * é baixado na hora e espera o uso na caixa única de arquivos recebidos, como os do Telegram.
 */
import {
  type Aprovacao,
  type AvisoDaMeta,
  CODIGOS_ERRADOS_DO_TELEGRAM,
  COMANDOS_DO_WHATSAPP,
  type DeclaracaoDeModulo,
  ERROS_DE_CODIGO_NA_APROVACAO,
  HORAS_DA_JANELA_DO_WHATSAPP,
  HORAS_PARA_CONVERSA_NOVA_NO_TELEGRAM,
  MENSAGENS_POR_MINUTO_DO_TELEGRAM,
  type MensagemDaMeta,
  MINUTOS_DA_TRAVA_DAS_APROVACOES,
  MINUTOS_DA_TRAVA_DO_TELEGRAM,
  MINUTOS_PARA_MANDAR_O_CODIGO,
  mencaoNoComeco,
  RESPOSTAS_DO_TELEGRAM,
  RESPOSTAS_DO_WHATSAPP,
  respostaDeAgentePausado,
  respostaDeAgentesParados,
  respostaDeArquivoEsperando,
  respostaDeCodigoErrado,
  respostaDePedidoJaDecidido,
  respostaPedindoCodigoNoWhatsapp,
  TAMANHO_MAXIMO_DO_ARQUIVO_RECEBIDO,
  textoDoArquivoParaOAgente,
} from "@mago-os/contratos";
import type { FastifyBaseLogger } from "fastify";
import type pg from "pg";
import { buscarAprovacao, podeDecidir } from "../agentes/regras.ts";
import { decidirAprovacao, type OpcoesDeDecidir } from "../agentes-internos/aprovacoes.ts";
import { quemPediu } from "../agentes-internos/ferramentas.ts";
import { podeFalarComEspecialista, receberMensagemDaPessoa } from "../agentes-internos/mensagem-da-pessoa.ts";
import {
  arquivoQueRodaPrograma,
  guardarArquivoRecebido,
  RECUSAS_DA_CAIXA,
  RecusaDaCaixa,
} from "../anexos/caixa.ts";
import type { Deposito } from "../anexos/deposito.ts";
import { auditar, type DadosDoEvento } from "../auditoria/registrar.ts";
import { criarAviso } from "../avisos/index.ts";
import { paraBusca } from "../busca/index.ts";
import { nomeLimpo } from "../conversas/leitura.ts";
import { comEmpresa, comPessoa } from "../empresa.ts";
import { permissoesNaEmpresa } from "../permissoes/verificar.ts";
import { listarPrioridades } from "../tarefas/prioridades.ts";
import type { Autenticador } from "../telegram/autenticador.ts";
import { partesDoTexto, textoDasPrioridades } from "../telegram/conversa.ts";
import { codigoDaMensagem, resumoDoCodigo } from "../telegram/servico.ts";
import type { CarteiroDaEquipe, CarteiroDaMeta, MidiaBaixada } from "./carteiro.ts";

export interface Registro {
  info(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

export interface OpcoesDoWhatsapp {
  poolApp: pg.Pool;
  /** O número do Mago OS pela Meta; nulo: desligado neste ambiente. */
  carteiro: CarteiroDaMeta | null;
  /** O id do número da plataforma na Meta: o aviso de outro número (o de uma empresa, M8-10) não é daqui. */
  numeroId: string;
  /** A única empresa que fala pelo número do Mago OS (M8-13): a da Nolask. Nula: ninguém. */
  empresaDoMagoOs: string | null;
  /** O carteiro do número de equipe de uma empresa (M8-13, pela Evolution); nulo: sem número ou desconectado. */
  carteiroDoCanal?: (empresaId: string, canalId: string) => Promise<CarteiroDaEquipe | null>;
  /** Onde a foto e o documento que chegam esperam o uso (M10-10); nulo: arquivos desligados neste ambiente. */
  deposito?: Deposito | null;
  log: Registro;
  /** A conversa com o coordenador e as aprovações. */
  conversa?: {
    catalogo: Map<string, DeclaracaoDeModulo>;
    acordar(empresaId: string, execucaoId: string): void;
    urlPublica: string;
    aprovacoes?: { decidir: OpcoesDeDecidir; autenticador: Autenticador };
  };
}

export const ORIGEM_WHATSAPP: DadosDoEvento["origem"] = { canal: "whatsapp", ip: null, aparelho: "WhatsApp" };

/** As opções num número só: o carteiro dele e de qual número é (nulo: o do Mago OS). */
type NoNumero = Omit<OpcoesDoWhatsapp, "carteiro"> & { carteiro: CarteiroDaEquipe; canalId: string | null };

/** Uma mensagem de alguém no número, já lida do provedor (a Meta ou a Evolution). */
export interface MensagemDaEquipe {
  id: string;
  /** O WhatsApp de quem mandou: dígitos (ou lid:... pela Evolution). */
  numero: string;
  nome: string;
  texto: string;
  /** O id do botão tocado (Meta). */
  botao: string | null;
  soTexto: boolean;
  /** A foto ou o documento (M10-10); o texto, então, é a legenda. */
  arquivo?: ArquivoDoWhatsapp | null;
}

/** Foto ou documento que chegou (M10-10): o que o provedor disse dele e como baixar. */
export interface ArquivoDoWhatsapp {
  tipoDaMensagem: "foto" | "documento";
  /** O nome que veio (só no documento). */
  nome: string | null;
  /** O tipo (MIME) que veio na mensagem. */
  tipo: string | null;
  /** Baixa do provedor até o limite; nulo: o provedor não tem o arquivo. */
  baixar(limite: number): Promise<MidiaBaixada | null>;
}

const FORMATO_DO_TIPO = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/;
const EXTENSAO_DA_FOTO: Record<string, string> = {
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

/** O tipo (MIME) sem os parâmetros, em minúsculas, ou nulo se não tem o formato. */
function tipoLimpo(tipo: string | null | undefined): string | null {
  const t = (tipo ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  return FORMATO_DO_TIPO.test(t) && t.length <= 120 ? t : null;
}

/**
 * O nome e o tipo com que o arquivo entra na caixa: o tipo da mensagem (ou, sem ele, o do provedor); a foto ganha o
 * nome com a data e a hora, como no Telegram; o documento fica com o nome que veio, sem caminho.
 */
export function nomeETipoDoArquivo(
  a: Pick<ArquivoDoWhatsapp, "tipoDaMensagem" | "nome" | "tipo">,
  tipoDoProvedor: string | null,
  agora = new Date(),
): { nome: string; tipo: string } {
  const quando = agora.toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
  const foto = a.tipoDaMensagem === "foto";
  const tipo =
    tipoLimpo(a.tipo) ?? tipoLimpo(tipoDoProvedor) ?? (foto ? "image/jpeg" : "application/octet-stream");
  if (foto) return { nome: `foto-${quando}.${EXTENSAO_DA_FOTO[tipo] ?? "jpg"}`, tipo };
  return { nome: nomeLimpo(a.nome, `documento-${quando}`), tipo };
}

export interface PessoaDoWhatsapp {
  pessoaId: string;
  empresaId: string;
  numero: string;
  pessoaNome: string;
  empresaNome: string;
}

/** Quem é o WhatsApp no número (o da empresa ou, nulo, o do Mago OS), só vínculos ativos; ou nulo. */
export async function reconhecerWhatsapp(
  pool: pg.Pool,
  numero: string,
  canalId: string | null,
): Promise<PessoaDoWhatsapp | null> {
  const r = await pool.query<{
    pessoa_id: string;
    empresa_id: string;
    pessoa_nome: string;
    empresa_nome: string;
  }>("select * from reconhecer_whatsapp($1, $2)", [numero, canalId]);
  const l = r.rows[0];
  return l
    ? {
        pessoaId: l.pessoa_id,
        empresaId: l.empresa_id,
        numero,
        pessoaNome: l.pessoa_nome,
        empresaNome: l.empresa_nome,
      }
    : null;
}

const primeiroNome = (nome: string) => nome.trim().split(/\s+/)[0] ?? nome;

export function textoDaAjudaNoWhatsapp(p: Pick<PessoaDoWhatsapp, "pessoaNome" | "empresaNome">): string {
  return [
    `Oi, ${primeiroNome(p.pessoaNome)}. Você está na ${p.empresaNome}.`,
    "",
    "Escreva o pedido para o coordenador, ou uma destas palavras:",
    ...COMANDOS_DO_WHATSAPP.map((c) => `${c.comando}: ${c.descricao}`),
    "",
    "O Mago OS nunca pede senha nem código por aqui fora de uma aprovação que você mesmo abriu.",
  ].join("\n");
}

/** A palavra de comando no começo da mensagem (nova, tarefas, sair, ajuda), e o resto. */
export function comandoDoWhatsapp(texto: string): { comando: string; resto: string } | null {
  const m = /^\/?([a-zà-ú]+)(?:\s+([\s\S]*))?$/i.exec(texto.trim());
  const palavra = m?.[1]?.toLowerCase();
  if (!palavra || !COMANDOS_DO_WHATSAPP.some((c) => c.comando === palavra)) return null;
  const resto = (m?.[2] ?? "").trim();
  // "sair", "ajuda" e "tarefas" só valem sozinhos (uma frase que começa com "ajuda" é pedido ao coordenador).
  if (resto && palavra !== "nova") return null;
  return { comando: palavra, resto };
}

/** A mensagem de botão, de texto, de resposta rápida de modelo, foto ou documento (da Meta): o que interessa dela. */
function lerMensagem(
  m: MensagemDaMeta,
  carteiro: CarteiroDaMeta,
): Pick<MensagemDaEquipe, "texto" | "botao" | "soTexto" | "arquivo"> {
  if (m.type === "interactive" && m.interactive?.button_reply)
    return { texto: m.interactive.button_reply.title, botao: m.interactive.button_reply.id, soTexto: true };
  if (m.type === "button" && m.button)
    return { texto: m.button.text, botao: m.button.payload ?? null, soTexto: true };
  if (m.type === "text") return { texto: m.text?.body ?? "", botao: null, soTexto: true };
  // M10-10: a foto e o documento; a mídia é baixada da Meta pelo id, na hora.
  const midia = m.type === "image" ? m.image : m.type === "document" ? m.document : undefined;
  if (midia)
    return {
      texto: midia.caption ?? "",
      botao: null,
      soTexto: false,
      arquivo: {
        tipoDaMensagem: m.type === "image" ? "foto" : "documento",
        nome: m.type === "document" ? (midia.filename ?? null) : null,
        tipo: midia.mime_type ?? null,
        baixar: (limite) => carteiro.baixarMidia(midia.id, limite),
      },
    };
  return { texto: "", botao: null, soTexto: false };
}

/**
 * Trata um aviso da Meta (trabalho da fila). Só os avisos do número da plataforma; cada mensagem uma vez só. Nunca
 * lança por causa do conteúdo nem do envio: o pior caso é a resposta não chegar.
 */
export async function tratarAvisoDaMeta(opcoes: OpcoesDoWhatsapp, aviso: AvisoDaMeta): Promise<void> {
  const carteiro = opcoes.carteiro;
  if (!carteiro) return;
  const o: NoNumero = { ...opcoes, carteiro: engolirErros(carteiro, opcoes.log), canalId: null };
  for (const entrada of aviso.entry)
    for (const mudanca of entrada.changes) {
      if (mudanca.field !== "messages" || mudanca.value.metadata?.phone_number_id !== o.numeroId) continue;
      const nomes = new Map(
        (mudanca.value.contacts ?? []).map((k) => [k.wa_id ?? "", k.profile?.name ?? ""]),
      );
      for (const m of mudanca.value.messages ?? []) {
        const nova = await o.poolApp.query<{ nova: boolean }>(
          "select mensagem_nova_do_whatsapp($1) as nova",
          [m.id],
        );
        if (!nova.rows[0]?.nova) continue;
        const lida = lerMensagem(m, carteiro);
        await tratarMensagem(
          o,
          { id: m.id, numero: m.from, nome: nomes.get(m.from) || "Sem nome", ...lida },
          "responder",
        ).catch((erro) =>
          o.log.error({ erro: (erro as Error).message }, "WhatsApp: a mensagem não foi tratada"),
        );
      }
    }
}

/** O carteiro que nunca lança: o pior caso é a resposta não chegar (fica no registro). */
function engolirErros(carteiro: CarteiroDaEquipe, log: Registro): CarteiroDaEquipe {
  const engolir =
    (f: (...a: never[]) => Promise<string>) =>
    (...a: never[]) =>
      f(...a).catch((erro) => {
        log.warn({ erro: (erro as Error).message }, "WhatsApp: a resposta não foi enviada");
        return "";
      });
  return {
    oficial: carteiro.oficial,
    enviarTexto: engolir(carteiro.enviarTexto.bind(carteiro) as never),
    enviarBotoes: engolir(carteiro.enviarBotoes.bind(carteiro) as never),
    enviarModelo: engolir(carteiro.enviarModelo.bind(carteiro) as never),
  };
}

/**
 * Uma mensagem que chegou no número de equipe de uma empresa (M8-13, pela Evolution). Devolve verdadeiro quando ela é
 * da equipe (um código de vínculo, ou de alguém vinculado nesse número) e já foi tratada; falso quando é de outra
 * pessoa, e então quem chamou decide (a caixa de clientes, ou "só para a equipe"). Cada mensagem é tratada uma vez.
 */
export async function tratarMensagemDaEquipe(
  opcoes: OpcoesDoWhatsapp,
  canal: { empresaId: string; canalId: string },
  carteiro: CarteiroDaEquipe,
  m: MensagemDaEquipe,
): Promise<boolean> {
  const daEquipe =
    (m.soTexto && !m.botao && codigoDaMensagem(m.texto) !== null) ||
    (await reconhecerWhatsapp(opcoes.poolApp, m.numero, canal.canalId)) !== null;
  if (!daEquipe) return false;
  const nova = await opcoes.poolApp.query<{ nova: boolean }>("select mensagem_nova_do_whatsapp($1) as nova", [
    `evo:${canal.canalId}:${m.id}`.slice(0, 200),
  ]);
  if (!nova.rows[0]?.nova) return true;
  const o: NoNumero = { ...opcoes, carteiro: engolirErros(carteiro, opcoes.log), canalId: canal.canalId };
  await tratarMensagem(o, m, "devolver").catch((erro) =>
    o.log.error({ erro: (erro as Error).message }, "WhatsApp: a mensagem da equipe não foi tratada"),
  );
  return true;
}

async function tratarMensagem(
  o: NoNumero,
  m: MensagemDaEquipe,
  semVinculo: "responder" | "devolver",
): Promise<void> {
  const numero = m.numero;
  const n = await o.poolApp.query<{ n: number }>("select contar_mensagem_do_whatsapp($1) as n", [
    o.canalId ? `${o.canalId}:${numero}` : numero,
  ]);
  if ((n.rows[0]?.n ?? 0) > MENSAGENS_POR_MINUTO_DO_TELEGRAM) return;
  const codigo = m.soTexto && !m.botao ? codigoDaMensagem(m.texto) : null;
  if (codigo) return vincular(o, numero, m.nome, codigo.codigo);
  const pessoa = await reconhecerWhatsapp(o.poolApp, numero, o.canalId);
  if (!pessoa) {
    if (semVinculo === "responder") await o.carteiro.enviarTexto(numero, RESPOSTAS_DO_WHATSAPP.semVinculo);
    return;
  }
  // A mensagem da pessoa abre (ou renova) a janela de 24 horas da Meta.
  await comPessoa(o.poolApp, pessoa.pessoaId, pessoa.empresaId, (c) =>
    c.query(
      "update vinculos_do_whatsapp set ultima_mensagem_em = now() where pessoa_id = pessoa_ativa() and empresa_id = empresa_ativa()",
    ),
  );
  const botao = m.botao ?? (await botaoDaRespostaNumerada(o, pessoa, m));
  if (botao && (await tocarBotaoDeAprovacao(o, pessoa, botao))) return;
  if (!m.soTexto) {
    if (m.arquivo) return receberArquivo(o, pessoa, m.arquivo, m.texto);
    await o.carteiro.enviarTexto(numero, RESPOSTAS_DO_WHATSAPP.soTexto);
    return;
  }
  if (await receberCodigoOuMotivo(o, pessoa, m.texto)) return;
  if (!m.texto.trim()) return;
  const cmd = comandoDoWhatsapp(m.texto);
  if (cmd?.comando === "sair") return sair(o, pessoa);
  if (cmd?.comando === "ajuda") {
    await o.carteiro.enviarTexto(numero, textoDaAjudaNoWhatsapp(pessoa));
    return;
  }
  return conversar(o, pessoa, m.texto, cmd);
}

/**
 * Pela Evolution (M8-13): a resposta numerada ("1" aprova, "2" recusa o pedido mais recente ainda aberto) vira o toque
 * no botão. Nulo: não é isso, ou um toque já espera o código ou o motivo (aí "1" e "2" são a resposta dele).
 */
async function botaoDaRespostaNumerada(
  o: NoNumero,
  p: PessoaDoWhatsapp,
  m: MensagemDaEquipe,
): Promise<string | null> {
  if (o.carteiro.oficial || !m.soTexto) return null;
  const numerada = /^\s*([12])\s*$/.exec(m.texto)?.[1];
  if (!numerada) return null;
  return comPessoa(o.poolApp, p.pessoaId, p.empresaId, async (c) => {
    const aberto = await c.query(
      "select 1 from pedidos_de_codigo_no_whatsapp where pessoa_id = pessoa_ativa()",
    );
    if ((aberto.rowCount ?? 0) > 0) return null;
    const r = await c.query<{ aprovacao_id: string }>(
      `select aprovacao_id from aprovacoes_no_whatsapp
        where empresa_id = empresa_ativa() and pessoa_id = pessoa_ativa() and atualizada_em is null
          and mensagem_id is not null and mensagem_id <> 'sem-envio'
        order by enviada_em desc limit 1`,
    );
    const id = r.rows[0]?.aprovacao_id;
    if (!id) return null;
    return numerada === "1" ? `ap:a:${id}` : `ap:r:${id}`;
  });
}

async function vincular(o: NoNumero, numero: string, nome: string, codigo: string): Promise<void> {
  const errados = async (errou: boolean) =>
    (
      await o.poolApp.query<{ n: number }>("select codigos_errados_do_whatsapp($1, $2, $3) as n", [
        o.canalId ? `${o.canalId}:${numero}` : numero,
        errou,
        MINUTOS_DA_TRAVA_DO_TELEGRAM,
      ])
    ).rows[0]?.n ?? 0;
  if ((await errados(false)) >= CODIGOS_ERRADOS_DO_TELEGRAM) {
    await o.carteiro.enviarTexto(numero, RESPOSTAS_DO_WHATSAPP.travado);
    return;
  }
  const r = await o.poolApp.query<{
    pessoa_id: string;
    empresa_id: string;
    pessoa_nome: string;
    empresa_nome: string;
    tirada_de: string | null;
    tirada_de_empresa: string | null;
    trocou_numero: boolean;
  }>("select * from vincular_whatsapp($1, $2, $3, $4)", [
    resumoDoCodigo(codigo),
    numero,
    nome.slice(0, 200),
    o.canalId,
  ]);
  const v = r.rows[0];
  if (!v) {
    if ((await errados(true)) >= CODIGOS_ERRADOS_DO_TELEGRAM) {
      await auditar(
        o.poolApp,
        {
          empresaId: null,
          ator: { tipo: "sistema", servico: "whatsapp" },
          acao: "whatsapp.codigo_errado",
          origem: ORIGEM_WHATSAPP,
          detalhes: { travouPorMinutos: MINUTOS_DA_TRAVA_DO_TELEGRAM },
        },
        o.log,
      );
      await o.carteiro.enviarTexto(numero, RESPOSTAS_DO_WHATSAPP.travado);
    } else await o.carteiro.enviarTexto(numero, RESPOSTAS_DO_WHATSAPP.codigoInvalido);
    return;
  }
  await auditar(
    o.poolApp,
    {
      empresaId: v.empresa_id,
      ator: { tipo: "pessoa", pessoaId: v.pessoa_id },
      acao: "whatsapp.vinculou",
      alvo: { tipo: "pessoa", id: v.pessoa_id },
      origem: ORIGEM_WHATSAPP,
      detalhes: { trocouNumero: v.trocou_numero },
    },
    o.log,
  );
  if (v.tirada_de && v.tirada_de_empresa) {
    const tirada = v.tirada_de;
    const empresa = v.tirada_de_empresa;
    await comEmpresa(o.poolApp, empresa, (c) =>
      criarAviso(c, {
        pessoaId: tirada,
        tipo: "whatsapp_desvinculado",
        texto:
          "O WhatsApp ligado a você foi vinculado a outra pessoa. Vincule de novo em Meu perfil se o número for seu.",
        link: "/perfil",
      }),
    ).catch((erro) => o.log.warn({ erro }, "Aviso de WhatsApp desvinculado não foi criado"));
    await auditar(
      o.poolApp,
      {
        empresaId: empresa,
        ator: { tipo: "sistema", servico: "whatsapp" },
        acao: "whatsapp.desvinculou",
        alvo: { tipo: "pessoa", id: tirada },
        origem: ORIGEM_WHATSAPP,
        detalhes: { motivo: "outra_pessoa" },
      },
      o.log,
    );
  }
  await o.carteiro.enviarTexto(
    numero,
    `Pronto, ${primeiroNome(v.pessoa_nome)}. Você está na ${v.empresa_nome}.\n\nMande "ajuda" para ver o que dá para fazer por aqui.`,
  );
}

async function sair(o: NoNumero, p: PessoaDoWhatsapp): Promise<void> {
  await comPessoa(o.poolApp, p.pessoaId, p.empresaId, (c) =>
    c.query(
      "delete from vinculos_do_whatsapp where pessoa_id = pessoa_ativa() and empresa_id = empresa_ativa()",
    ),
  );
  await auditar(
    o.poolApp,
    {
      empresaId: p.empresaId,
      ator: { tipo: "pessoa", pessoaId: p.pessoaId },
      acao: "whatsapp.desvinculou",
      alvo: { tipo: "pessoa", id: p.pessoaId },
      origem: ORIGEM_WHATSAPP,
      detalhes: { motivo: "sair" },
    },
    o.log,
  );
  await o.carteiro.enviarTexto(p.numero, RESPOSTAS_DO_WHATSAPP.desvinculado);
}

/**
 * A foto ou o documento (M10-10): baixa na hora (o endereço da Meta vence em minutos), guarda na caixa única por 24
 * horas e passa ao coordenador a legenda com os dados do arquivo, como no Telegram. O tipo que roda programa e o
 * arquivo acima de 25 MB são recusados antes de baixar, quando dá para saber.
 */
async function receberArquivo(
  o: NoNumero,
  p: PessoaDoWhatsapp,
  a: ArquivoDoWhatsapp,
  legenda: string,
): Promise<void> {
  const conv = o.conversa;
  if (!conv) {
    await o.carteiro.enviarTexto(p.numero, "A conversa pelo WhatsApp ainda não está ligada neste ambiente.");
    return;
  }
  if (!o.deposito) {
    await o.carteiro.enviarTexto(p.numero, RESPOSTAS_DO_WHATSAPP.arquivosDesligados);
    return;
  }
  // O arquivo só fica guardado para quem conversa com os agentes (senão, a conversa recusaria logo depois).
  const permissoes = await permissoesNaEmpresa(o.poolApp, p.pessoaId, p.empresaId, conv.catalogo);
  if (!permissoes) {
    await o.carteiro.enviarTexto(p.numero, RESPOSTAS_DO_WHATSAPP.semVinculo);
    return;
  }
  if ((permissoes.modulos.get("agentes")?.acoes.ver ?? "nada") === "nada") {
    await o.carteiro.enviarTexto(p.numero, RESPOSTAS_DO_TELEGRAM.semAcessoAosAgentes);
    return;
  }
  const agora = new Date();
  if (arquivoQueRodaPrograma(nomeETipoDoArquivo(a, null, agora))) {
    await o.carteiro.enviarTexto(p.numero, RECUSAS_DA_CAIXA.programa);
    return;
  }
  const baixada = await a.baixar(TAMANHO_MAXIMO_DO_ARQUIVO_RECEBIDO).catch((erro: unknown) => {
    o.log.warn({ erro: (erro as Error).message }, "WhatsApp: o arquivo não foi baixado");
    return null;
  });
  if (baixada === "grande") {
    await o.carteiro.enviarTexto(p.numero, RECUSAS_DA_CAIXA.grande);
    return;
  }
  if (!baixada) {
    await o.carteiro.enviarTexto(p.numero, RESPOSTAS_DO_WHATSAPP.arquivoNaoChegou);
    return;
  }
  const { nome, tipo } = nomeETipoDoArquivo(a, baixada.tipo, agora);
  let id: string;
  try {
    id = await guardarArquivoRecebido(o.poolApp, o.deposito, p.empresaId, {
      pessoaId: p.pessoaId,
      canal: "whatsapp",
      nome,
      tipo,
      dados: baixada.dados,
    });
  } catch (erro) {
    if (!(erro instanceof RecusaDaCaixa)) throw erro;
    await o.carteiro.enviarTexto(p.numero, erro.message);
    return;
  }
  const dados = textoDoArquivoParaOAgente({ id, nome, tipo, tamanho: baixada.dados.length }, "whatsapp");
  const texto = legenda.trim() ? `${legenda.trim()}\n\n${dados}` : dados;
  return conversar(o, p, texto, null, { nome, id });
}

/** Texto, "nova", "tarefas" e a menção a um especialista: o mesmo caminho da conversa no app e no Telegram. */
async function conversar(
  o: NoNumero,
  p: PessoaDoWhatsapp,
  texto: string,
  comando: { comando: string; resto: string } | null,
  /** A mensagem trouxe um arquivo (M10-10): com o agente ocupado, ele espera em vez de recusar. */
  arquivo: { nome: string; id?: string } | null = null,
): Promise<void> {
  const conv = o.conversa;
  if (!conv) {
    await o.carteiro.enviarTexto(p.numero, "A conversa pelo WhatsApp ainda não está ligada neste ambiente.");
    return;
  }
  const permissoes = await permissoesNaEmpresa(o.poolApp, p.pessoaId, p.empresaId, conv.catalogo);
  if (!permissoes) {
    await o.carteiro.enviarTexto(p.numero, RESPOSTAS_DO_WHATSAPP.semVinculo);
    return;
  }
  if (comando?.comando === "tarefas") {
    const quem = quemPediu(permissoes, p.pessoaId, "ver");
    const itens =
      quem?.tipo === "pessoa"
        ? await comPessoa(o.poolApp, p.pessoaId, p.empresaId, (c) => listarPrioridades(c, quem))
        : [];
    if (itens.length === 0) {
      await o.carteiro.enviarTexto(p.numero, RESPOSTAS_DO_TELEGRAM.semPrioridades);
      return;
    }
    for (const parte of partesDoTexto(
      `Prioridades de hoje:\n\n${textoDasPrioridades(itens, conv.urlPublica)}`,
    ))
      await o.carteiro.enviarTexto(p.numero, parte);
    return;
  }
  if ((permissoes.modulos.get("agentes")?.acoes.ver ?? "nada") === "nada") {
    await o.carteiro.enviarTexto(p.numero, RESPOSTAS_DO_TELEGRAM.semAcessoAosAgentes);
    return;
  }
  if (comando?.comando === "nova") {
    await comPessoa(o.poolApp, p.pessoaId, p.empresaId, (c) =>
      c.query(
        "update vinculos_do_whatsapp set conversa_id = null where pessoa_id = pessoa_ativa() and empresa_id = empresa_ativa()",
      ),
    );
    await o.carteiro.enviarTexto(p.numero, RESPOSTAS_DO_TELEGRAM.conversaNova);
    if (!comando.resto) return;
    texto = comando.resto;
  }
  const mencao = mencaoNoComeco(texto);
  let agenteId: string | undefined;
  if (mencao) {
    const agentes = await comPessoa(o.poolApp, p.pessoaId, p.empresaId, async (c) => {
      const r = await c.query<{ id: string; nome: string; papel: string }>(
        `select id, nome, papel from agentes where empresa_id = empresa_ativa() and tipo = 'interno'
            and situacao <> 'desligado' order by papel, lower(nome)`,
      );
      return r.rows;
    });
    const procurado = paraBusca(mencao.mencao);
    const achado = agentes.find((a) =>
      paraBusca(a.nome)
        .split(/[\s_-]+/)
        .some((w) => w.startsWith(procurado)),
    );
    if (achado?.papel === "coordenador") texto = mencao.resto;
    else if (achado && achado.papel !== "atendimento") {
      if (!podeFalarComEspecialista(permissoes.perfil)) {
        await o.carteiro.enviarTexto(p.numero, RESPOSTAS_DO_TELEGRAM.semPermissaoDeEspecialista);
        return;
      }
      agenteId = achado.id;
      texto = mencao.resto;
    }
  }
  const feito = await comPessoa(o.poolApp, p.pessoaId, p.empresaId, async (c) => {
    const v = await c.query<{ conversa_id: string | null; recente: boolean | null }>(
      `select w.conversa_id, v.atualizada_em > now() - make_interval(hours => $1) as recente
         from vinculos_do_whatsapp w
         left join conversas v on v.id = w.conversa_id and v.empresa_id = w.empresa_id
        where w.pessoa_id = pessoa_ativa() and w.empresa_id = empresa_ativa()
          for update of w`,
      [HORAS_PARA_CONVERSA_NOVA_NO_TELEGRAM],
    );
    const atual = !agenteId && v.rows[0]?.recente ? v.rows[0].conversa_id : null;
    const pedido = {
      pessoaId: p.pessoaId,
      perfil: permissoes.perfil,
      texto: texto.slice(0, 4000),
      agenteId,
      canal: "whatsapp" as const,
      // M12-10: a imagem que veio com a mensagem vai ao modelo na resposta a ela.
      arquivoRecebidoId: arquivo?.id,
    };
    let r = await receberMensagemDaPessoa(c, { ...pedido, conversaId: atual ?? undefined });
    if (atual && "erro" in r && (r.erro === "nao_encontrada" || r.erro === "sem_coordenador"))
      r = await receberMensagemDaPessoa(c, pedido);
    if ("conversa" in r && r.conversa.id !== atual)
      await c.query(
        "update vinculos_do_whatsapp set conversa_id = $1 where pessoa_id = pessoa_ativa() and empresa_id = empresa_ativa()",
        [r.conversa.id],
      );
    return r;
  });
  if ("erro" in feito) {
    const resposta =
      feito.erro === "ocupado"
        ? arquivo
          ? respostaDeArquivoEsperando(arquivo.nome)
          : RESPOSTAS_DO_TELEGRAM.ocupado
        : feito.erro === "parados"
          ? respostaDeAgentesParados(feito.motivo)
          : feito.erro === "pausado"
            ? respostaDeAgentePausado(feito.nome)
            : feito.erro === "sem_permissao"
              ? RESPOSTAS_DO_TELEGRAM.semPermissaoDeEspecialista
              : feito.erro === "nao_encontrada"
                ? RESPOSTAS_DO_TELEGRAM.especialistaNaoEncontrado
                : "Esta empresa ainda não tem coordenador.";
    await o.carteiro.enviarTexto(p.numero, resposta);
    return;
  }
  conv.acordar(p.empresaId, feito.execucaoId);
}

// Aprovações (como no Telegram, M5-04) -----------------------------------------------------------------------------

const SITUACAO_EM_TEXTO: Record<string, string> = {
  aprovada: "aprovado",
  recusada: "recusado",
  vencida: "vencida",
  falhou: "aprovado, mas a ação não deu certo",
  pendente: "pendente",
};

/**
 * A janela de 24 horas da Meta está aberta para o vínculo (a última mensagem da pessoa foi há menos de 24 horas). Pelo
 * número da empresa (Evolution, M8-13) não há janela: sempre aberta. "w" é o apelido do vínculo na consulta.
 */
export const dentroDaJanela = (w: string) =>
  `(${w}.canal_id is not null or ${w}.ultima_mensagem_em > now() - make_interval(hours => ${HORAS_DA_JANELA_DO_WHATSAPP}))`;

/** Travado: 3 códigos errados (no WhatsApp ou no Telegram), ou o 2FA do login travado. */
async function travado(poolApp: pg.Pool, pessoaId: string): Promise<boolean> {
  const r = await poolApp.query<{ t: boolean }>("select aprovacoes_travadas_no_telegram($1) as t", [
    pessoaId,
  ]);
  return r.rows[0]?.t === true;
}

async function administra(c: pg.PoolClient): Promise<boolean> {
  const v = await c.query<{ perfil: string }>(
    "select perfil from vinculos where empresa_id = empresa_ativa() and pessoa_id = pessoa_ativa() and situacao = 'ativo'",
  );
  return v.rows[0]?.perfil === "administrador";
}

/** O toque em Aprovar ou Recusar (o id do botão é ap:a:<pedido> ou ap:r:<pedido>). */
export async function tocarBotaoDeAprovacao(
  o: NoNumero,
  p: PessoaDoWhatsapp,
  botao: string,
): Promise<boolean> {
  const m = /^ap:(a|r):([0-9a-f-]{36})$/.exec(botao);
  if (!m) return false;
  const aprovar = m[1] === "a";
  const aprovacaoId = m[2] as string;
  const ap = o.conversa?.aprovacoes;
  if (!ap) {
    await o.carteiro.enviarTexto(
      p.numero,
      "As aprovações pelo WhatsApp ainda não estão ligadas neste ambiente.",
    );
    return true;
  }
  const empresaId =
    (
      await comPessoa(o.poolApp, p.pessoaId, null, (c) =>
        c.query<{ empresa_id: string }>(
          "select empresa_id from aprovacoes_no_whatsapp where aprovacao_id = $1 and pessoa_id = pessoa_ativa()",
          [aprovacaoId],
        ),
      )
    ).rows[0]?.empresa_id ?? p.empresaId;
  const visto = await comPessoa(o.poolApp, p.pessoaId, empresaId, async (c) => {
    const a = await buscarAprovacao(c, aprovacaoId);
    if (!a || !(await podeDecidir(c, a, p.pessoaId, await administra(c)))) return null;
    const enviado = await c.query<{ conferencia: string }>(
      "select conferencia from aprovacoes_no_whatsapp where empresa_id = empresa_ativa() and aprovacao_id = $1 and pessoa_id = pessoa_ativa()",
      [aprovacaoId],
    );
    return { aprovacao: a, conferencia: enviado.rows[0]?.conferencia ?? a.conferencia };
  });
  if (!visto) {
    await o.carteiro.enviarTexto(p.numero, RESPOSTAS_DO_TELEGRAM.pedidoNaoEncontrado);
    return true;
  }
  const a: Aprovacao = visto.aprovacao;
  if (a.situacao !== "pendente" || Date.parse(a.venceEm) <= Date.now()) {
    await o.carteiro.enviarTexto(
      p.numero,
      respostaDePedidoJaDecidido(
        a.situacao === "pendente" ? "vencida" : (SITUACAO_EM_TEXTO[a.situacao] ?? a.situacao),
      ),
    );
    return true;
  }
  if (aprovar) {
    if (await travado(o.poolApp, p.pessoaId)) {
      await o.carteiro.enviarTexto(p.numero, RESPOSTAS_DO_WHATSAPP.aprovacoesTravadas);
      return true;
    }
    if (!(await ap.autenticador.tem(p.pessoaId))) {
      await o.carteiro.enviarTexto(p.numero, RESPOSTAS_DO_WHATSAPP.semAutenticador);
      return true;
    }
  }
  await comPessoa(o.poolApp, p.pessoaId, null, (c) =>
    c.query("delete from pedidos_de_codigo_no_whatsapp where pessoa_id = pessoa_ativa()"),
  );
  await comPessoa(o.poolApp, p.pessoaId, empresaId, (c) =>
    c.query(
      `insert into pedidos_de_codigo_no_whatsapp (empresa_id, pessoa_id, aprovacao_id, acao, conferencia, vale_ate)
       values (empresa_ativa(), pessoa_ativa(), $1, $2, $3, now() + make_interval(mins => $4))`,
      [aprovacaoId, aprovar ? "aprovar" : "recusar", visto.conferencia, MINUTOS_PARA_MANDAR_O_CODIGO],
    ),
  );
  await o.carteiro.enviarTexto(
    p.numero,
    aprovar ? respostaPedindoCodigoNoWhatsapp(a.resumo) : RESPOSTAS_DO_TELEGRAM.pecaOMotivo,
  );
  return true;
}

/** A mensagem que chega com um toque em Aprovar ou Recusar aberto: o código ou o motivo. */
async function receberCodigoOuMotivo(o: NoNumero, p: PessoaDoWhatsapp, bruto: string): Promise<boolean> {
  const ap = o.conversa?.aprovacoes;
  if (!ap) return false;
  const pedido = await comPessoa(o.poolApp, p.pessoaId, null, async (c) => {
    const r = await c.query<{
      empresa_id: string;
      aprovacao_id: string;
      acao: "aprovar" | "recusar";
      conferencia: string;
      vale: boolean;
    }>(
      `select empresa_id, aprovacao_id, acao, conferencia, vale_ate > now() as vale from pedidos_de_codigo_no_whatsapp
        where pessoa_id = pessoa_ativa()`,
    );
    return r.rows[0] ?? null;
  });
  if (!pedido) return false;
  const texto = bruto.trim();
  const fechar = () =>
    comPessoa(o.poolApp, p.pessoaId, null, (c) =>
      c.query("delete from pedidos_de_codigo_no_whatsapp where pessoa_id = pessoa_ativa()"),
    );
  const pareceCodigo = /^\d{6}$/.test(texto.replace(/\s/g, ""));
  if (!pedido.vale) {
    await fechar();
    if (pedido.acao === "aprovar" && pareceCodigo) {
      await o.carteiro.enviarTexto(p.numero, RESPOSTAS_DO_WHATSAPP.foraDoTempo);
      return true;
    }
    return false;
  }
  const log = o.log as unknown as FastifyBaseLogger;
  const decidir = (decisao: "aprovar" | "recusar", motivo?: string) =>
    comPessoa(o.poolApp, p.pessoaId, pedido.empresa_id, administra).then((administrador) =>
      decidirAprovacao(ap.decidir, {
        empresaId: pedido.empresa_id,
        pessoaId: p.pessoaId,
        administrador,
        aprovacaoId: pedido.aprovacao_id,
        conferencia: pedido.conferencia,
        decisao,
        motivo,
        origem: ORIGEM_WHATSAPP,
        rastreio: null,
        log,
      }),
    );
  const contar = async (r: Awaited<ReturnType<typeof decidir>>, feito: string) => {
    if ("erro" in r) {
      await o.carteiro.enviarTexto(
        p.numero,
        r.erro === "mudou"
          ? (r.message ?? "Esse pedido já foi decidido ou venceu.")
          : r.erro === "nao_encontrado"
            ? RESPOSTAS_DO_TELEGRAM.pedidoNaoEncontrado
            : r.message,
      );
      return;
    }
    // A decisão já foi avisada aqui: a verificação não repete.
    await comEmpresa(o.poolApp, pedido.empresa_id, (c) =>
      c.query(
        "update aprovacoes_no_whatsapp set atualizada_em = now() where empresa_id = empresa_ativa() and aprovacao_id = $1 and pessoa_id = $2",
        [pedido.aprovacao_id, p.pessoaId],
      ),
    );
    await o.carteiro.enviarTexto(
      p.numero,
      r.aprovacao.situacao === "falhou"
        ? `Aprovado, mas não deu certo: ${r.aprovacao.resumo}. ${r.aprovacao.observacao ?? ""}`.trim()
        : `${feito}: ${r.aprovacao.resumo}`,
    );
  };
  if (pedido.acao === "recusar") {
    await fechar();
    if (!texto || comandoDoWhatsapp(texto)) return false;
    const motivo = /^sem motivo\.?$/i.test(texto) ? "Sem motivo." : texto.slice(0, 1000);
    await contar(await decidir("recusar", motivo), "Recusado");
    return true;
  }
  if (!pareceCodigo) {
    await fechar();
    return false;
  }
  if (await travado(o.poolApp, p.pessoaId)) {
    await fechar();
    await o.carteiro.enviarTexto(p.numero, RESPOSTAS_DO_WHATSAPP.aprovacoesTravadas);
    return true;
  }
  const conferido = await ap.autenticador.conferir(p.pessoaId, texto.replace(/\s/g, ""));
  if (conferido === "sem_autenticador") {
    await fechar();
    await o.carteiro.enviarTexto(p.numero, RESPOSTAS_DO_WHATSAPP.semAutenticador);
    return true;
  }
  if (conferido !== "certo") {
    // As mesmas travas do Telegram (por pessoa): errar por aqui conta lá também.
    const r = await o.poolApp.query<{ n: number }>(
      "select erros_de_codigo_no_telegram($1, true, $2, $3) as n",
      [p.pessoaId, MINUTOS_DA_TRAVA_DAS_APROVACOES, ERROS_DE_CODIGO_NA_APROVACAO],
    );
    const erros = r.rows[0]?.n ?? 0;
    if (erros >= ERROS_DE_CODIGO_NA_APROVACAO) {
      await fechar();
      await comEmpresa(o.poolApp, pedido.empresa_id, (c) =>
        criarAviso(c, {
          pessoaId: p.pessoaId,
          tipo: "telegram_aprovacoes_travadas",
          texto:
            "Três códigos errados ao aprovar pelo WhatsApp: as aprovações pelo WhatsApp e pelo Telegram ficam travadas por 15 minutos. Se não foi você, troque a senha e confira os aparelhos.",
          link: "/aprovacoes",
        }),
      ).catch(() => {});
      await o.carteiro.enviarTexto(p.numero, RESPOSTAS_DO_WHATSAPP.aprovacoesTravadas);
    } else
      await o.carteiro.enviarTexto(p.numero, respostaDeCodigoErrado(ERROS_DE_CODIGO_NA_APROVACAO - erros));
    return true;
  }
  await fechar();
  await contar(await decidir("aprovar"), "Aprovado");
  return true;
}
