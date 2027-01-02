/**
 * A visão "E-mails" em Conversas (M13-06, segunda parte, decisão 0157 item 10): as caixas da equipe com o que espera
 * resposta, escrever um e-mail novo, encaminhar, os rascunhos e o e-mail formatado (HTML) mostrado com segurança.
 *
 * Escrever um e-mail novo e encaminhar abrem uma troca nova (uma conversa), com quem escreveu como dona. O destinatário
 * vira contato, como o remetente de um e-mail que chega (sem duplicar, procurando pelo e-mail).
 */
import type {
  CabecalhoDoEmail,
  CaixaNaVisaoDeEmails,
  EnderecoDeEmail,
  RascunhoDeEmail,
} from "@mago-os/contratos";
import type pg from "pg";
import type { ServicosDosAnexos } from "../anexos/servico.ts";
import { vePeloCanal } from "../conversas/acoes.ts";
import { criarMensagemQueSai } from "../conversas/envio.ts";
import {
  buscarConversa,
  condicaoDasConversas,
  type QuemOlhaConversas,
  RecusaDasConversas,
} from "../conversas/servico.ts";
import { acharContatoPeloEmail, criarContatoDoEmail, enderecosDaEmpresa } from "./receber.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** As caixas (canais de e-mail) que a pessoa vê, com quantas trocas esperam a equipe e quantos filtrados há. */
export async function caixasDaVisao(
  c: pg.PoolClient,
  ver: QuemOlhaConversas,
  escrever: QuemOlhaConversas,
  podeEditarCanais: boolean,
): Promise<CaixaNaVisaoDeEmails[]> {
  const canais = await c.query<{
    id: string;
    nome: string;
    identificador: string;
    situacao: string;
    assinatura_do_email: string | null;
  }>(
    `select id, nome, identificador, situacao, assinatura_do_email from canais_de_contato
      where empresa_id = empresa_ativa() and provedor = 'email' order by nome, id`,
  );
  const valores: unknown[] = [];
  const alcance = condicaoDasConversas([ver], valores);
  const contas = await c.query<{ canal_id: string; esperando: number; abertas: number }>(
    `select cv.canal_id,
            count(*) filter (where cv.situacao = 'esperando_equipe')::int as esperando,
            count(*) filter (where cv.situacao <> 'resolvida')::int as abertas
       from conversas_com_contatos cv
       join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
      where cv.empresa_id = empresa_ativa() and cv.por_email and ${alcance}
      group by cv.canal_id`,
    valores,
  );
  const filtrados = await c.query<{ canal_id: string; n: number }>(
    `select canal_id, count(*)::int as n from emails_filtrados
      where empresa_id = empresa_ativa() and liberado_em is null group by canal_id`,
  );
  const porCanal = new Map(contas.rows.map((l) => [l.canal_id, l]));
  const filtradosPorCanal = new Map(filtrados.rows.map((l) => [l.canal_id, l.n]));
  const caixas: CaixaNaVisaoDeEmails[] = [];
  for (const k of canais.rows) {
    const veOCanal = await vePeloCanal(c, ver, k.id);
    const conta = porCanal.get(k.id);
    // Quem só vê as próprias ("meus") enxerga a caixa só quando tem troca nela.
    if (!veOCanal && !conta) continue;
    caixas.push({
      canalId: k.id,
      nome: k.nome,
      endereco: k.identificador,
      situacao: k.situacao,
      esperando: conta?.esperando ?? 0,
      abertas: conta?.abertas ?? 0,
      filtrados: veOCanal ? (filtradosPorCanal.get(k.id) ?? 0) : 0,
      assinatura: k.assinatura_do_email,
      podeEditar: podeEditarCanais && veOCanal,
      podeEscrever: await vePeloCanal(c, escrever, k.id),
    });
  }
  return caixas;
}

/** O texto do e-mail encaminhado: o que a pessoa escreveu e, embaixo, o original citado. */
export function textoEncaminhado(
  escrito: string,
  original: { cabecalho: CabecalhoDoEmail | null; texto: string | null; enviadaEm: Date },
): string {
  const quem = (p: EnderecoDeEmail) => (p.nome ? `${p.nome} <${p.endereco}>` : p.endereco);
  const h = original.cabecalho;
  const data = original.enviadaEm.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const linhas = [
    "---------- Mensagem encaminhada ----------",
    ...(h ? [`De: ${quem(h.de)}`] : []),
    `Data: ${data}`,
    ...(h?.assunto ? [`Assunto: ${h.assunto}`] : []),
    ...(h && h.para.length > 0 ? [`Para: ${h.para.map(quem).join(", ")}`] : []),
    ...(h && h.cc.length > 0 ? [`Cópia: ${h.cc.map(quem).join(", ")}`] : []),
    "",
    original.texto ?? "",
  ];
  return `${escrito.trim()}\n\n${linhas.join("\n")}`.slice(0, 20000);
}

export interface PedidoDoEmailNovo {
  canalId: string;
  para: EnderecoDeEmail[];
  cc: EnderecoDeEmail[];
  assunto: string;
  texto: string;
  arquivo?: { nome: string; tipo: string; base64: string };
  encaminharMensagemId?: string;
}

/**
 * Escreve um e-mail novo (ou encaminha um e-mail de uma troca que quem escreve vê): abre a troca, com a dona, e deixa a
 * mensagem pendente para a fila enviar. Roda na transação da empresa; devolve a troca e a mensagem.
 */
export async function escreverEmailNovo(
  o: { poolApp: pg.Pool; arquivos: ServicosDosAnexos | null },
  c: pg.PoolClient,
  empresaId: string,
  autor: { pessoaId: string } | { agenteId: string; responsavelId: string },
  olham: { ver: QuemOlhaConversas[]; criar: QuemOlhaConversas[] },
  p: PedidoDoEmailNovo,
): Promise<{ conversaId: string; mensagemId: string }> {
  const canal = await c.query<{ id: string; situacao: string; criado_por: string; provedor: string }>(
    `select id, situacao, criado_por, provedor from canais_de_contato
      where id = $1 and empresa_id = empresa_ativa()`,
    [UUID.test(p.canalId) ? p.canalId : null],
  );
  const k = canal.rows[0];
  if (!k || k.provedor !== "email") throw new RecusaDasConversas("Escolha uma caixa de e-mail da empresa.");
  for (const q of olham.criar)
    if (!(await vePeloCanal(c, q, k.id)))
      throw new RecusaDasConversas("Você não pode escrever por esta caixa de e-mail.");
  if (k.situacao === "pausado") throw new RecusaDasConversas("Esta caixa está pausada.");

  const limpar = (l: EnderecoDeEmail[]) => {
    const visto = new Set<string>();
    return l
      .map((x) => ({ endereco: x.endereco.trim().toLowerCase(), nome: x.nome?.trim() || null }))
      .filter((x) => {
        if (visto.has(x.endereco)) return false;
        visto.add(x.endereco);
        return true;
      });
  };
  const para = limpar(p.para);
  const paraSet = new Set(para.map((x) => x.endereco));
  const cc = limpar(p.cc).filter((x) => !paraSet.has(x.endereco));
  const daEmpresa = await enderecosDaEmpresa(c);
  const principal = para.find((x) => !daEmpresa.has(x.endereco)) ?? para[0];
  if (!principal) throw new RecusaDasConversas("Escreva para quem vai o e-mail.");

  // Encaminhar: a mensagem de origem precisa estar numa troca que quem escreve vê.
  let texto = p.texto;
  let anexos: string[] = [];
  if (p.encaminharMensagemId) {
    const m = await c.query<{
      conversa_id: string;
      texto: string | null;
      email: CabecalhoDoEmail | null;
      enviada_em: Date;
      id_no_provedor: string | null;
    }>(
      `select conversa_id, texto, email, enviada_em, id_no_provedor from mensagens_com_contatos
        where id = $1 and empresa_id = empresa_ativa() and direcao <> 'interna'`,
      [UUID.test(p.encaminharMensagemId) ? p.encaminharMensagemId : null],
    );
    const origem = m.rows[0];
    if (!origem || !(await buscarConversa(c, olham.ver, origem.conversa_id)))
      throw new RecusaDasConversas("O e-mail a encaminhar não foi encontrado.");
    texto = textoEncaminhado(p.texto, {
      cabecalho: origem.email,
      texto: origem.texto,
      enviadaEm: origem.enviada_em,
    });
    // Os anexos do e-mail original: o da própria mensagem e os das mensagens de anexo dele (o mesmo Message-ID).
    const a = await c.query<{ id: string }>(
      `select a.id from arquivos_de_conversa a
         join mensagens_com_contatos m on m.id = a.mensagem_id and m.empresa_id = a.empresa_id
        where a.empresa_id = empresa_ativa() and a.situacao = 'disponivel' and m.conversa_id = $1
          and (m.id = $2 or ($3::text is not null and m.id_no_provedor like $3 || '#anexo-%'))
        order by m.enviada_em, m.id limit 20`,
      [origem.conversa_id, p.encaminharMensagemId, origem.id_no_provedor],
    );
    anexos = a.rows.map((x) => x.id);
  }

  // O destinatário vira contato (sem duplicar); quem escreve (ou o responsável do agente) fica com a troca.
  const donoId = "pessoaId" in autor ? autor.pessoaId : autor.responsavelId;
  let contatoId = await acharContatoPeloEmail(c, principal.endereco);
  if (!contatoId)
    contatoId = await criarContatoDoEmail(
      c,
      { id: k.id, identificador: "", principal: false, criadoPor: donoId },
      principal,
      false,
    );
  const nova = await c.query<{ id: string }>(
    `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador, com_agente, por_email, assunto,
                                         dono_id)
     values (empresa_ativa(), $1, $2, $3, false, true, $4, $5) returning id`,
    [
      k.id,
      contatoId,
      principal.endereco.slice(0, 320),
      p.assunto.replace(/\s+/g, " ").trim().slice(0, 300),
      donoId,
    ],
  );
  const conversaId = nova.rows[0]?.id as string;
  // Trabalho do sistema: a troca acabou de nascer, com a dona (sem filtro de quem olha).
  const conversa = await buscarConversa(c, [{ pessoaId: donoId, alcance: "tudo", areas: [] }], conversaId);
  if (!conversa) throw new RecusaDasConversas("A troca não foi criada.");
  const mensagemId = await criarMensagemQueSai(
    o,
    c,
    empresaId,
    conversa,
    "pessoaId" in autor ? { pessoaId: autor.pessoaId } : { agenteId: autor.agenteId },
    {
      texto,
      ...(p.arquivo ? { arquivo: p.arquivo } : {}),
      destinatarios: { para, cc },
      ...(anexos.length > 0 ? { anexosEncaminhados: anexos } : {}),
    },
  );
  // Quem está em cópia também vira contato (como no e-mail que chega).
  for (const x of [...para, ...cc].filter(
    (x) => x.endereco !== principal.endereco && !daEmpresa.has(x.endereco),
  ))
    if (!(await acharContatoPeloEmail(c, x.endereco)))
      await criarContatoDoEmail(
        c,
        { id: k.id, identificador: "", principal: false, criadoPor: donoId },
        x,
        false,
      );
  return { conversaId, mensagemId };
}

/** O HTML de um e-mail, limpo para a tela: sem scripts, formulários, quadros nem eventos. */
export function htmlLimpo(html: string): string {
  let s = html;
  // Blocos que nunca entram (com o conteúdo).
  s = s.replace(
    /<(script|noscript|iframe|frame|frameset|object|embed|applet|template|svg|math)\b[\s\S]*?<\/\1\s*>/gi,
    "",
  );
  // Marcas soltas que nunca entram.
  s = s.replace(
    /<\/?(script|iframe|frame|frameset|object|embed|applet|base|link|meta|form|input|button|textarea|select|option|svg|math)\b[^>]*>/gi,
    "",
  );
  // Eventos (onclick e parecidos) e estilos que executam.
  s = s.replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  s = s.replace(/\s+(srcdoc|formaction|xlink:href)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  // Endereços que executam (javascript:, vbscript:, data: fora das imagens).
  s = s.replace(
    /\s(href|src|action|background|poster)\s*=\s*("\s*(javascript|vbscript|data(?!:image\/))[^"]*"|'\s*(javascript|vbscript|data(?!:image\/))[^']*'|(javascript|vbscript|data(?!:image\/))[^\s>]*)/gi,
    "",
  );
  s = s.replace(/expression\s*\(/gi, "(");
  return s;
}

/**
 * O documento que a tela põe no quadro isolado (sandbox, sem scripts): o HTML limpo, com a política que só deixa as
 * imagens de fora quando a pessoa pede (elas avisam o remetente de que o e-mail foi aberto).
 */
export function documentoDoEmail(html: string, imagens: boolean): string {
  const politica = [
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    `img-src data: cid:${imagens ? " https: http:" : ""}`,
    "font-src data:",
    "form-action 'none'",
    "base-uri 'none'",
  ].join("; ");
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${politica}"><base target="_blank"><style>body{font-family:system-ui,sans-serif;font-size:14px;line-height:1.5;color:#1f2937;margin:0;padding:8px;word-wrap:break-word}img{max-width:100%;height:auto}blockquote{margin:0 0 0 8px;padding-left:8px;border-left:2px solid #d1d5db;color:#6b7280}</style></head><body>${htmlLimpo(html)}</body></html>`;
}

/** Tem imagem de fora no HTML (a tela mostra o botão "Mostrar imagens" só quando tem). */
export function temImagemDeFora(html: string): boolean {
  return /<img\b[^>]*\ssrc\s*=\s*["']?\s*https?:/i.test(html) || /url\(\s*["']?\s*https?:/i.test(html);
}

interface LinhaDoRascunho {
  id: string;
  canal_id: string;
  conversa_id: string | null;
  modo: RascunhoDeEmail["modo"];
  mensagem_id: string | null;
  para: EnderecoDeEmail[];
  cc: EnderecoDeEmail[];
  assunto: string | null;
  texto: string | null;
  atualizado_em: Date;
}

export const paraRascunho = (l: LinhaDoRascunho): RascunhoDeEmail => ({
  id: l.id,
  canalId: l.canal_id,
  conversaId: l.conversa_id,
  modo: l.modo,
  mensagemId: l.mensagem_id,
  para: l.para,
  cc: l.cc,
  assunto: l.assunto,
  texto: l.texto,
  atualizadoEm: l.atualizado_em.toISOString(),
});

export const COLUNAS_DO_RASCUNHO =
  "id, canal_id, conversa_id, modo, mensagem_id, para, cc, assunto, texto, atualizado_em";

/** Os rascunhos da pessoa (os mais novos primeiro). */
export async function rascunhosDaPessoa(c: pg.PoolClient, pessoaId: string): Promise<RascunhoDeEmail[]> {
  const r = await c.query<LinhaDoRascunho>(
    `select ${COLUNAS_DO_RASCUNHO} from rascunhos_de_email
      where empresa_id = empresa_ativa() and pessoa_id = $1 order by atualizado_em desc limit 100`,
    [pessoaId],
  );
  return r.rows.map(paraRascunho);
}
