/**
 * E-mails ao cliente (M10-13, decisão 0096): a venda fechada e a fatura de cada período do contrato.
 *
 * 1. O aceite (aceite.ts) e o período do contrato (contratos.ts) põem o e-mail na fila, na mesma transação: com o
 *    e-mail principal do contato, "pendente"; sem e-mail, "sem_email" (fica registrado na ficha da conta).
 * 2. A rotina, a cada minuto, monta e manda os pendentes de todas as empresas. Cada um é reservado numa transação
 *    curta (a tentativa conta e a próxima fica 10 minutos à frente), mandado fora dela e marcado depois. Depois de 3
 *    tentativas, "falhou" e o aviso vai ao responsável pela conta (sem ele ativo, a quem cuida do financeiro).
 * 3. O e-mail sai como "<empresa> via Mago OS", com o logo da empresa no corpo (cid) e a resposta para o e-mail da
 *    empresa (Dados da empresa) ou, sem ele, para o da pessoa responsável pela conta. A venda fechada leva os itens, o total, as condições, o link da proposta, o PDF
 *    anexado e o link de pagamento de cada parcela; a fatura leva o período, os itens, o valor e o link.
 * Os textos não usam o travessão.
 */
import {
  type CondicoesDePagamento,
  dinheiroParaMostrar,
  type EmailAoContato,
  type Moeda,
  textoDoPagamento,
} from "@mago-os/contratos";
import type pg from "pg";
import { escapar } from "../acesso/carteiro.ts";
import type { Carteiro, EmailDaEmpresaAoContato } from "../acesso/login.ts";
import { avisarResponsavel, type OpcoesDoLink } from "../agenda/contatos-do-evento.ts";
import { emailDoEvento } from "../agenda/email-do-evento.ts";
import type { Deposito } from "../anexos/deposito.ts";
import { criarAviso } from "../avisos/index.ts";
import { comEmpresa } from "../empresa.ts";
import { quemCuidaDoFinanceiro } from "./reembolsos.ts";

/** Quantas vezes a rotina tenta mandar antes de desistir e avisar. */
export const TENTATIVAS_DO_EMAIL = 3;
const MINUTOS_ENTRE_TENTATIVAS = 10;
const ID_DO_LOGO = "logo-da-empresa";

const diaBr = (d: string) => d.split("-").reverse().join("/");

// --- Pôr na fila ---------------------------------------------------------------------------------------------

/** O e-mail principal do contato (nulo: não tem). */
export async function emailDoContato(c: pg.PoolClient, contatoId: string): Promise<string | null> {
  const r = await c.query<{ valor: string }>(
    `select lower(trim(i.valor)) as valor from identificadores_de_contato i
      where i.empresa_id = empresa_ativa() and i.contato_id = $1 and i.tipo = 'email'
      order by i.principal desc, i.ordem limit 1`,
    [contatoId],
  );
  const v = r.rows[0]?.valor;
  return v && v.length >= 3 && v.length <= 254 ? v : null;
}

async function porNaFila(
  c: pg.PoolClient,
  d: {
    tipo: EmailAoContato["tipo"];
    contatoId: string;
    lancamentoIds: string[];
    propostaId?: string | null;
    contratoId?: string | null;
  },
): Promise<void> {
  const para = await emailDoContato(c, d.contatoId);
  await c.query(
    `insert into emails_aos_contatos (empresa_id, tipo, contato_id, para, lancamento_ids, proposta_id, contrato_id,
                                      situacao, motivo)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      d.tipo,
      d.contatoId,
      para,
      d.lancamentoIds.slice(0, 60),
      d.propostaId ?? null,
      d.contratoId ?? null,
      para ? "pendente" : "sem_email",
      para ? null : "O contato não tem e-mail cadastrado.",
    ],
  );
}

/** O e-mail da venda fechada (no aceite): as contas a receber da proposta, uma por parcela. */
export function agendarEmailDaVenda(
  c: pg.PoolClient,
  d: { propostaId: string; contatoId: string; lancamentoIds: string[] },
): Promise<void> {
  return porNaFila(c, { tipo: "venda_fechada", ...d });
}

/** O e-mail da fatura do período (no lançamento do período do contrato, com a cobrança). */
export function agendarEmailDaFatura(
  c: pg.PoolClient,
  d: { contratoId: string; contatoId: string; lancamentoId: string },
): Promise<void> {
  return porNaFila(c, {
    tipo: "fatura_do_periodo",
    contatoId: d.contatoId,
    contratoId: d.contratoId,
    lancamentoIds: [d.lancamentoId],
  });
}

/**
 * O lembrete da régua por e-mail (M10-14): o assunto fixo e o texto do passo, para o e-mail principal do contato. Nulo
 * se o contato não tem e-mail (o lembrete sai pelos outros canais).
 */
export function agendarLembreteDaRegua(
  c: pg.PoolClient,
  d: { contatoId: string; lancamentoId: string; assunto: string; texto: string },
): Promise<string | null> {
  return agendarComTexto(c, "lembrete_da_regua", d);
}

/**
 * O envio da cobrança por e-mail (M10-05, ajuste de 12/12/2026): uma pessoa manda o link pela ficha da conta, com o
 * texto dela e o assunto fixo. Nulo se o contato não tem e-mail.
 */
export function agendarEnvioDaCobranca(
  c: pg.PoolClient,
  d: { contatoId: string; lancamentoId: string; assunto: string; texto: string },
): Promise<string | null> {
  return agendarComTexto(c, "envio_da_cobranca", d);
}

/**
 * A resposta de um chamado por e-mail (M11-03): o texto de quem respondeu, com o número do chamado no assunto. Nulo: o
 * contato não tem e-mail (quem responde escolhe outro canal).
 */
export async function agendarRespostaDoChamado(
  c: pg.PoolClient,
  d: { contatoId: string; chamadoId: string; numero: number; titulo: string; texto: string },
): Promise<string | null> {
  const para = await emailDoContato(c, d.contatoId);
  if (!para) return null;
  const r = await c.query<{ id: string }>(
    `insert into emails_aos_contatos (empresa_id, tipo, contato_id, para, lancamento_ids, chamado_id, assunto, texto)
     values (empresa_ativa(), 'resposta_do_chamado', $1, $2, '{}', $3, $4, $5) returning id`,
    [
      d.contatoId,
      para,
      d.chamadoId,
      `Chamado Nº ${d.numero}: ${d.titulo}`.slice(0, 200),
      d.texto.slice(0, 10_000),
    ],
  );
  return r.rows[0]?.id ?? null;
}

/**
 * A confirmação do pedido feito pelo "não achei" da central de ajuda (decisão 0118): texto fixo, com o número do
 * chamado e, se o contato tiver acesso ao portal, o link dele. Nada do que o visitante escreveu vai no e-mail, para a
 * central não servir de envio de texto a terceiros. Nulo: o contato não tem e-mail.
 */
export async function agendarConfirmacaoDoChamado(
  c: pg.PoolClient,
  d: { contatoId: string; chamadoId: string; numero: number; linkDoPortal: string | null },
): Promise<string | null> {
  const para = await emailDoContato(c, d.contatoId);
  if (!para) return null;
  const texto = [
    `Recebemos seu pedido pela central de ajuda. O número dele é ${d.numero}.`,
    "Nossa equipe vai responder por este e-mail.",
    d.linkDoPortal ? `Você também pode acompanhar o pedido no portal: ${d.linkDoPortal}` : null,
    "Se não foi você que fez este pedido, é só ignorar esta mensagem.",
  ]
    .filter(Boolean)
    .join("\n");
  const r = await c.query<{ id: string }>(
    `insert into emails_aos_contatos (empresa_id, tipo, contato_id, para, lancamento_ids, chamado_id, assunto, texto)
     values (empresa_ativa(), 'confirmacao_do_chamado', $1, $2, '{}', $3, $4, $5) returning id`,
    [d.contatoId, para, d.chamadoId, `Recebemos seu pedido (número ${d.numero})`, texto],
  );
  return r.rows[0]?.id ?? null;
}

/** Os e-mails com o assunto e o texto prontos, para o e-mail principal do contato. */
async function agendarComTexto(
  c: pg.PoolClient,
  tipo: "lembrete_da_regua" | "envio_da_cobranca",
  d: { contatoId: string; lancamentoId: string; assunto: string; texto: string },
): Promise<string | null> {
  const para = await emailDoContato(c, d.contatoId);
  if (!para) return null;
  const r = await c.query<{ id: string }>(
    `insert into emails_aos_contatos (empresa_id, tipo, contato_id, para, lancamento_ids, assunto, texto)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6) returning id`,
    [tipo, d.contatoId, para, [d.lancamentoId], d.assunto.slice(0, 200), d.texto.slice(0, 4000)],
  );
  return r.rows[0]?.id ?? null;
}

/** Os e-mails ao contato de uma conta a receber, do mais novo ao mais antigo. */
export async function listarEmailsDoLancamento(
  c: pg.PoolClient,
  lancamentoId: string,
): Promise<EmailAoContato[]> {
  const r = await c.query<{
    id: string;
    tipo: EmailAoContato["tipo"];
    para: string | null;
    situacao: EmailAoContato["situacao"];
    motivo: string | null;
    criado_em: Date;
    enviado_em: Date | null;
  }>(
    `select id, tipo, para, situacao, motivo, criado_em, enviado_em from emails_aos_contatos
      where empresa_id = empresa_ativa() and lancamento_ids @> array[$1::uuid]
      order by criado_em desc, id desc limit 20`,
    [lancamentoId],
  );
  return r.rows.map((l) => ({
    id: l.id,
    tipo: l.tipo,
    para: l.para,
    situacao: l.situacao,
    motivo: l.motivo,
    criadoEm: l.criado_em.toISOString(),
    enviadoEm: l.enviado_em?.toISOString() ?? null,
  }));
}

// --- Montar ----------------------------------------------------------------------------------------------------

export interface ParcelaDoEmail {
  descricao: string;
  vencimento: string;
  valorCentavos: number;
  link: string | null;
}

export interface ConteudoDoEmail {
  empresa: string;
  temLogo: boolean;
  contato: string;
  titulo: string;
  paragrafos: string[];
  itens: { nome: string; quantidade: number; valorCentavos: number }[];
  totalCentavos: number;
  moeda: Moeda;
  parcelas: ParcelaDoEmail[];
  /** O link da página da proposta (venda fechada). */
  linkDaProposta: string | null;
  /** Um botão depois dos parágrafos (o portal do cliente, M11-07), com o endereço escrito embaixo. */
  botao?: { texto: string; link: string } | null;
  /** M13-04: botões lado a lado (Confirmar, Remarcar, Cancelar), sem o endereço escrito. */
  botoes?: { texto: string; link: string; principal?: boolean }[];
  rodape: string;
}

const celula = "padding:8px 0;border-bottom:1px solid #e6e6e9;font-size:14px";

/** O e-mail da empresa: logo e nome no alto, os itens, as parcelas com o botão de pagar e o link escrito. */
export function montarEmailDaEmpresa(e: ConteudoDoEmail): { html: string; text: string } {
  const dinheiro = (v: number) => dinheiroParaMostrar(v, e.moeda);
  const cabecalho = e.temLogo
    ? `<img src="cid:${ID_DO_LOGO}" alt="${escapar(e.empresa)}" width="56" height="56" style="display:block;border-radius:8px;margin:0 0 12px">`
    : "";
  const itens = e.itens.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 16px">
${e.itens
  .map(
    (i) =>
      `<tr><td style="${celula}">${escapar(i.nome)}${i.quantidade !== 1 ? ` (${String(i.quantidade).replace(".", ",")})` : ""}</td><td align="right" style="${celula}">${escapar(dinheiro(i.valorCentavos))}</td></tr>`,
  )
  .join("\n")}
<tr><td style="padding:10px 0;font-size:15px;font-weight:600">Total</td><td align="right" style="padding:10px 0;font-size:15px;font-weight:600">${escapar(dinheiro(e.totalCentavos))}</td></tr>
</table>`
    : "";
  const parcelas = e.parcelas
    .map(
      (
        p,
      ) => `<tr><td style="${celula}"><strong>${escapar(p.descricao)}</strong><br><span style="color:#6b6b74">Vence em ${escapar(diaBr(p.vencimento))} · ${escapar(dinheiro(p.valorCentavos))}</span></td>
<td align="right" style="${celula}">${
        p.link
          ? `<a href="${escapar(p.link)}" style="display:inline-block;background:#0a0a0b;color:#fff;text-decoration:none;padding:9px 14px;border-radius:8px;font-weight:600;font-size:14px">Pagar</a>`
          : `<span style="color:#6b6b74;font-size:13px">Link a seguir</span>`
      }</td></tr>`,
    )
    .join("\n");
  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#fafafa;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#0a0a0b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:560px;background:#fff;border:1px solid #e6e6e9;border-radius:12px" cellpadding="0" cellspacing="0"><tr><td style="padding:28px">
${cabecalho}<p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#6b6b74">${escapar(e.empresa)}</p>
<h1 style="margin:0 0 16px;font-size:20px">${escapar(e.titulo)}</h1>
${e.paragrafos.map((p) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.5">${escapar(p)}</p>`).join("\n")}
${
  e.botao
    ? `<p style="margin:8px 0 16px"><a href="${escapar(e.botao.link)}" style="display:inline-block;background:#0a0a0b;color:#fff;text-decoration:none;padding:11px 18px;border-radius:8px;font-weight:600;font-size:15px">${escapar(e.botao.texto)}</a></p>
<p style="margin:0 0 12px;font-size:13px;color:#6b6b74;line-height:1.5">Se o botão não funcionar, copie o endereço no navegador:<br>${escapar(e.botao.link)}</p>`
    : ""
}
${
  e.botoes?.length
    ? `<p style="margin:8px 0 16px">${e.botoes
        .map(
          (b) =>
            `<a href="${escapar(b.link)}" style="display:inline-block;margin:0 8px 8px 0;${b.principal ? "background:#0a0a0b;color:#fff" : "background:#fff;color:#0a0a0b;border:1px solid #d4d4d8"};text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:600;font-size:14px">${escapar(b.texto)}</a>`,
        )
        .join("")}</p>`
    : ""
}
${itens}
${parcelas ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 16px">${parcelas}</table>` : ""}
${e.linkDaProposta ? `<p style="margin:0 0 12px;font-size:14px"><a href="${escapar(e.linkDaProposta)}" style="color:#0a0a0b">Ver a proposta aceita</a></p>` : ""}
${
  e.parcelas.some((p) => p.link)
    ? `<p style="margin:12px 0 0;font-size:13px;color:#6b6b74;line-height:1.5">Se o botão não funcionar, copie o endereço de pagamento no navegador:<br>${e.parcelas
        .filter((p) => p.link)
        .map((p) => `${escapar(p.descricao)}: ${escapar(p.link as string)}`)
        .join("<br>")}</p>`
    : ""
}
<p style="margin:20px 0 0;font-size:12px;color:#6b6b74;line-height:1.5">${escapar(e.rodape)}</p>
</td></tr></table></td></tr></table></body></html>`;
  const text = [
    e.empresa,
    "",
    e.titulo,
    "",
    ...e.paragrafos.flatMap((p) => [p, ""]),
    ...(e.botao ? [`${e.botao.texto}: ${e.botao.link}`, ""] : []),
    ...(e.botoes ?? []).flatMap((b) => [`${b.texto}: ${b.link}`]),
    ...(e.botoes?.length ? [""] : []),
    ...(e.itens.length
      ? [
          ...e.itens.map(
            (i) => `${i.nome}${i.quantidade !== 1 ? ` (${i.quantidade})` : ""}: ${dinheiro(i.valorCentavos)}`,
          ),
          `Total: ${dinheiro(e.totalCentavos)}`,
          "",
        ]
      : []),
    ...e.parcelas.flatMap((p) => [
      `${p.descricao}: vence em ${diaBr(p.vencimento)}, ${dinheiro(p.valorCentavos)}`,
      p.link ? `Pagar: ${p.link}` : "O link de pagamento vem a seguir.",
      "",
    ]),
    ...(e.linkDaProposta ? [`Ver a proposta aceita: ${e.linkDaProposta}`, ""] : []),
    e.rodape,
    "",
  ].join("\n");
  return { html, text };
}

/** O logo da empresa como anexo do corpo (cid), quando é PNG, JPG ou WebP; sem logo, nenhum anexo. */
export async function anexosDoLogoDaEmpresa(c: pg.PoolClient): Promise<EmailDaEmpresaAoContato["anexos"]> {
  const logo = (
    await c.query<{ imagem: Buffer; tipo: string }>(
      "select imagem, tipo from logos_de_empresa where empresa_id = empresa_ativa()",
    )
  ).rows[0];
  if (!logo || !(logo.tipo === "image/png" || logo.tipo === "image/jpeg" || logo.tipo === "image/webp"))
    return [];
  return [
    {
      nome: `logo.${logo.tipo === "image/png" ? "png" : logo.tipo === "image/webp" ? "webp" : "jpg"}`,
      conteudo: logo.imagem,
      idDoConteudo: ID_DO_LOGO,
    },
  ];
}

// --- Mandar ----------------------------------------------------------------------------------------------------

export interface OpcoesDosEmailsAosContatos {
  poolApp: pg.Pool;
  carteiro: Pick<Carteiro, "enviarAoContato">;
  /** O depósito dos arquivos (o PDF da proposta); sem ele, o e-mail sai sem o anexo. */
  deposito: Deposito | null;
  /** O link da página pública da proposta (vendas monta com o segredo do servidor). */
  linkDaProposta: (propostaId: string) => string;
  /** M13-04: o endereço público e o segredo, para os links do convite. Sem eles, o convite sai sem os botões. */
  linkDoConvite?: OpcoesDoLink;
  log?: { warn(obj: unknown, msg?: string): void };
}

interface LinhaDoEmail {
  tipo: EmailAoContato["tipo"];
  para: string;
  contato_id: string;
  lancamento_ids: string[];
  proposta_id: string | null;
  contrato_id: string | null;
  chamado_id: string | null;
  evento_id: string | null;
  assunto: string | null;
  texto: string | null;
  tentativas: number;
}

/** Reserva o e-mail (a tentativa conta e a próxima fica à frente): nulo se outro já pegou ou não está pendente. */
async function reservar(c: pg.PoolClient, id: string, agora: Date): Promise<LinhaDoEmail | null> {
  const r = await c.query<LinhaDoEmail>(
    `update emails_aos_contatos set tentativas = tentativas + 1,
            proxima_tentativa_em = $2::timestamptz + make_interval(mins => $3)
      where empresa_id = empresa_ativa() and id = $1 and situacao = 'pendente' and proxima_tentativa_em <= $2
      returning tipo, para, contato_id, lancamento_ids, proposta_id, contrato_id, chamado_id, evento_id, assunto, texto,
                tentativas`,
    [id, agora, MINUTOS_ENTRE_TENTATIVAS],
  );
  return r.rows[0] ?? null;
}

async function parcelasDo(c: pg.PoolClient, ids: string[]) {
  const r = await c.query<{
    id: string;
    descricao: string;
    vencimento: string;
    valor: string;
    moeda: Moeda;
    responsavel_id: string | null;
    link: string | null;
  }>(
    `select l.id, l.descricao, to_char(coalesce(cb.vencimento, l.vencimento), 'YYYY-MM-DD') as vencimento,
            l.valor_centavos as valor, l.moeda, l.responsavel_id, cb.link
       from lancamentos_financeiros l
       -- A cobrança em andamento: o link e o vencimento dela (a segunda via muda o vencimento só na cobrança).
       left join lateral (
         select x.link, x.vencimento from cobrancas x
          where x.empresa_id = l.empresa_id and x.lancamento_id = l.id
            and x.situacao not in ('cancelada', 'estornada') and x.link is not null
          order by x.id desc limit 1
       ) cb on true
      where l.empresa_id = empresa_ativa() and l.id = any($1::uuid[])
      order by l.vencimento, l.parcela nulls first, l.id`,
    [ids],
  );
  return r.rows;
}

/** O e-mail de quem cuida da conta (a resposta do cliente vai para ele), se a pessoa está ativa na empresa. */
async function emailDoResponsavel(c: pg.PoolClient, pessoaId: string | null): Promise<string | null> {
  if (!pessoaId) return null;
  const r = await c.query<{ email: string }>(
    `select p.email from pessoas p join vinculos v on v.pessoa_id = p.id
      where p.id = $1 and v.empresa_id = empresa_ativa() and v.situacao = 'ativo'`,
    [pessoaId],
  );
  return r.rows[0]?.email ?? null;
}

/** Monta o e-mail reservado. Nulo se o que ele aponta não existe mais (proposta ou contrato apagados). */
async function montar(
  c: pg.PoolClient,
  o: OpcoesDosEmailsAosContatos,
  m: LinhaDoEmail,
): Promise<Omit<EmailDaEmpresaAoContato, "para"> | null> {
  const daEmpresa = (
    await c.query<{ nome: string; email: string | null }>(
      "select nome, email from empresas where id = empresa_ativa()",
    )
  ).rows[0];
  const empresa = daEmpresa?.nome ?? "Empresa";
  const logo = (
    await c.query<{ imagem: Buffer; tipo: string }>(
      "select imagem, tipo from logos_de_empresa where empresa_id = empresa_ativa()",
    )
  ).rows[0];
  const contato =
    (
      await c.query<{ nome: string }>(
        "select nome from contatos where empresa_id = empresa_ativa() and id = $1",
        [m.contato_id],
      )
    ).rows[0]?.nome ?? "";
  const primeiroNome = contato.trim().split(/\s+/)[0] ?? "";
  const anexosDoLogo = (): EmailDaEmpresaAoContato["anexos"] =>
    logo && (logo.tipo === "image/png" || logo.tipo === "image/jpeg" || logo.tipo === "image/webp")
      ? [
          {
            nome: `logo.${logo.tipo === "image/png" ? "png" : logo.tipo === "image/webp" ? "webp" : "jpg"}`,
            conteudo: logo.imagem,
            idDoConteudo: ID_DO_LOGO,
          },
        ]
      : [];

  // M13-04: o convite (com o arquivo de agenda) e o lembrete de uma reunião.
  if (m.tipo === "convite_de_evento" || m.tipo === "lembrete_de_evento") {
    if (!m.evento_id) return null;
    return emailDoEvento(c, {
      tipo: m.tipo,
      eventoId: m.evento_id,
      contatoId: m.contato_id,
      para: m.para,
      empresa,
      emailDaEmpresa: daEmpresa?.email ?? null,
      anexosDoLogo: anexosDoLogo(),
      link: o.linkDoConvite ?? null,
    });
  }

  // A resposta do chamado (M11-03) e a confirmação do "não achei" (decisão 0118): sem contas; a resposta do cliente vai
  // para o e-mail da empresa ou de quem cuida do chamado.
  if (m.tipo === "resposta_do_chamado" || m.tipo === "confirmacao_do_chamado") {
    if (!m.chamado_id || !m.assunto || !m.texto) return null;
    const ch = (
      await c.query<{ responsavel: string }>(
        "select responsavel_pessoa_id as responsavel from chamados where empresa_id = empresa_ativa() and id = $1",
        [m.chamado_id],
      )
    ).rows[0];
    if (!ch) return null;
    const responderPara = daEmpresa?.email ?? (await emailDoResponsavel(c, ch.responsavel));
    const anexos = anexosDoLogo();
    const { html, text } = montarEmailDaEmpresa({
      empresa,
      temLogo: anexos.length > 0,
      contato,
      titulo: m.assunto,
      paragrafos: m.texto.split(/\n+/).filter((p) => p.trim()),
      itens: [],
      totalCentavos: 0,
      moeda: "BRL",
      parcelas: [],
      linkDaProposta: null,
      rodape: `Este e-mail foi mandado pelo Mago OS em nome de ${empresa}.${
        responderPara ? " Para responder, é só responder este e-mail." : ""
      }`,
    });
    return { empresa, responderPara, assunto: `${empresa}: ${m.assunto}`, html, text, anexos };
  }

  // A pesquisa de satisfação (M11-11): o texto pronto, com o link; a resposta do cliente vai ao e-mail da empresa.
  if (m.tipo === "pesquisa_de_satisfacao") {
    if (!m.assunto || !m.texto) return null;
    const anexos = anexosDoLogo();
    const { html, text } = montarEmailDaEmpresa({
      empresa,
      temLogo: anexos.length > 0,
      contato,
      titulo: m.assunto,
      paragrafos: m.texto.split(/\n+/).filter((p) => p.trim()),
      itens: [],
      totalCentavos: 0,
      moeda: "BRL",
      parcelas: [],
      linkDaProposta: null,
      rodape: `Este e-mail foi mandado pelo Mago OS em nome de ${empresa}.`,
    });
    return {
      empresa,
      responderPara: daEmpresa?.email ?? null,
      assunto: `${empresa}: ${m.assunto}`,
      html,
      text,
      anexos,
    };
  }

  const linhas = await parcelasDo(c, m.lancamento_ids);
  if (!linhas.length) return null;
  const moeda = (linhas[0]?.moeda ?? "BRL") as Moeda;
  const parcelas: ParcelaDoEmail[] = linhas.map((l) => ({
    descricao: l.descricao,
    vencimento: l.vencimento,
    valorCentavos: Number(l.valor),
    link: l.link,
  }));
  // A resposta do cliente: o e-mail da empresa (Dados da empresa); sem ele, o de quem cuida da conta.
  const responderPara = daEmpresa?.email ?? (await emailDoResponsavel(c, linhas[0]?.responsavel_id ?? null));
  const rodape = `Este e-mail foi mandado pelo Mago OS em nome de ${empresa}.${
    responderPara ? " Para falar com a empresa, é só responder." : ""
  }`;
  const anexos: EmailDaEmpresaAoContato["anexos"] = [];
  if (logo && (logo.tipo === "image/png" || logo.tipo === "image/jpeg" || logo.tipo === "image/webp"))
    anexos.push({
      nome: `logo.${logo.tipo === "image/png" ? "png" : logo.tipo === "image/webp" ? "webp" : "jpg"}`,
      conteudo: logo.imagem,
      idDoConteudo: ID_DO_LOGO,
    });

  if (m.tipo === "lembrete_da_regua" || m.tipo === "envio_da_cobranca") {
    if (!m.assunto || !m.texto) return null;
    const { html, text } = montarEmailDaEmpresa({
      empresa,
      temLogo: anexos.some((a) => a.idDoConteudo),
      contato,
      titulo: m.assunto,
      paragrafos: m.texto.split(/\n+/).filter((p) => p.trim()),
      itens: [],
      totalCentavos: parcelas[0]?.valorCentavos ?? 0,
      moeda,
      parcelas,
      linkDaProposta: null,
      rodape,
    });
    return { empresa, responderPara, assunto: `${empresa}: ${m.assunto}`, html, text, anexos };
  }

  if (m.tipo === "venda_fechada") {
    if (!m.proposta_id) return null;
    const p = (
      await c.query<{
        numero: number;
        versao: number;
        titulo: string;
        valor: string;
        moeda: Moeda;
        condicoes: string;
        parcelas: number;
        forma: CondicoesDePagamento["forma"];
        dias: number;
        pdf: string | null;
      }>(
        `select numero, versao, titulo, valor_centavos as valor, moeda, condicoes, parcelas,
                forma_de_pagamento as forma, dias_para_pagar as dias, pdf_caminho as pdf
           from propostas where empresa_id = empresa_ativa() and id = $1`,
        [m.proposta_id],
      )
    ).rows[0];
    if (!p) return null;
    const itens = await c.query<{ nome: string; quantidade: string; preco: string; desconto: string }>(
      `select nome, quantidade, preco_centavos as preco, desconto_porcento as desconto from itens_da_proposta
        where empresa_id = empresa_ativa() and proposta_id = $1 order by ordem`,
      [m.proposta_id],
    );
    if (p.pdf && o.deposito) {
      try {
        anexos.push({ nome: `proposta-${p.numero}.pdf`, conteudo: await o.deposito.ler(p.pdf) });
      } catch (erro) {
        o.log?.warn({ erro, propostaId: m.proposta_id }, "E-mail da venda: o PDF da proposta não foi lido");
      }
    }
    const pagamento = textoDoPagamento(
      { parcelas: p.parcelas, forma: p.forma, diasParaPagar: p.dias },
      Number(p.valor),
      p.moeda,
    );
    const semLink = parcelas.every((x) => !x.link);
    const { html, text } = montarEmailDaEmpresa({
      empresa,
      temLogo: anexos.some((a) => a.idDoConteudo),
      contato,
      titulo: `Venda confirmada: proposta Nº ${p.numero}`,
      paragrafos: [
        `Olá, ${primeiroNome}! Obrigado por aceitar a proposta Nº ${p.numero} (${p.titulo}). Este e-mail confirma a venda.`,
        `Pagamento: ${pagamento}`,
        ...(p.condicoes.trim() ? [`Condições: ${p.condicoes.trim()}`] : []),
        semLink
          ? "O link de pagamento vem a seguir, num e-mail ou mensagem da empresa."
          : parcelas.length > 1
            ? "Abaixo estão as parcelas, cada uma com o link para pagar."
            : "Abaixo está o link para pagar.",
        ...(anexos.some((a) => a.nome.endsWith(".pdf")) ? ["A proposta aceita vai em PDF, anexada."] : []),
      ],
      itens: itens.rows.map((i) => {
        const q = Number(i.quantidade);
        return {
          nome: i.nome,
          quantidade: q,
          valorCentavos: Math.round(q * Number(i.preco) * (1 - Number(i.desconto) / 100)),
        };
      }),
      totalCentavos: Number(p.valor),
      moeda: p.moeda,
      parcelas,
      linkDaProposta: o.linkDaProposta(m.proposta_id),
      rodape,
    });
    return {
      empresa,
      responderPara,
      assunto: `${empresa}: venda confirmada (proposta Nº ${p.numero})`,
      html,
      text,
      anexos,
    };
  }

  if (!m.contrato_id) return null;
  const k = (
    await c.query<{ titulo: string }>(
      "select titulo from contratos_financeiros where empresa_id = empresa_ativa() and id = $1",
      [m.contrato_id],
    )
  ).rows[0];
  if (!k) return null;
  const itens = await c.query<{ nome: string; quantidade: string; preco: string }>(
    `select nome, quantidade, preco_centavos as preco from itens_dos_contratos_financeiros
      where empresa_id = empresa_ativa() and contrato_id = $1 order by posicao`,
    [m.contrato_id],
  );
  const periodo = parcelas[0] as ParcelaDoEmail;
  const somaDosItens = itens.rows.reduce((t, i) => t + Math.round(Number(i.quantidade) * Number(i.preco)), 0);
  const { html, text } = montarEmailDaEmpresa({
    empresa,
    temLogo: anexos.some((a) => a.idDoConteudo),
    contato,
    titulo: `Fatura: ${periodo.descricao}`,
    paragrafos: [
      `Olá, ${primeiroNome}! Segue a fatura do contrato "${k.titulo}", com vencimento em ${diaBr(periodo.vencimento)}.`,
      periodo.link ? "O link para pagar está abaixo." : "O link de pagamento vem a seguir.",
    ],
    // Os itens só quando somam o valor do período (sem reajuste ou mudança no meio).
    itens:
      somaDosItens === periodo.valorCentavos
        ? itens.rows.map((i) => ({
            nome: i.nome,
            quantidade: Number(i.quantidade),
            valorCentavos: Math.round(Number(i.quantidade) * Number(i.preco)),
          }))
        : [],
    totalCentavos: periodo.valorCentavos,
    moeda,
    parcelas,
    linkDaProposta: null,
    rodape,
  });
  return {
    empresa,
    responderPara,
    assunto: `${empresa}: fatura de ${periodo.descricao}`,
    html,
    text,
    anexos,
  };
}

async function avisarFalha(c: pg.PoolClient, ids: string[], texto: string): Promise<void> {
  const r = await c.query<{ responsavel_id: string | null; tipo: string }>(
    `select l.responsavel_id, l.tipo from lancamentos_financeiros l
      where l.empresa_id = empresa_ativa() and l.id = any($1::uuid[]) order by l.vencimento limit 1`,
    [ids],
  );
  const responsavel = r.rows[0]?.responsavel_id ?? null;
  const ativo = responsavel
    ? await c.query(
        "select 1 from vinculos where empresa_id = empresa_ativa() and pessoa_id = $1 and situacao = 'ativo'",
        [responsavel],
      )
    : null;
  const quem = ativo?.rowCount ? [responsavel as string] : await quemCuidaDoFinanceiro(c);
  for (const pessoaId of quem)
    await criarAviso(c, { pessoaId, tipo: "email_ao_cliente_falhou", texto, link: "/financeiro/a-receber" });
}

/**
 * A resposta do chamado que não saiu: o aviso vai ao responsável pelo chamado; sem ele ativo, aos administradores
 * (regra 13).
 */
async function avisarFalhaDoChamado(c: pg.PoolClient, chamadoId: string, texto: string): Promise<void> {
  const r = await c.query<{ pessoa_id: string }>(
    `select v.pessoa_id from chamados ch join vinculos v on v.empresa_id = ch.empresa_id
        and v.pessoa_id = ch.responsavel_pessoa_id and v.situacao = 'ativo'
      where ch.empresa_id = empresa_ativa() and ch.id = $1`,
    [chamadoId],
  );
  const quem = r.rows.length
    ? r.rows.map((x) => x.pessoa_id)
    : (
        await c.query<{ pessoa_id: string }>(
          "select pessoa_id from vinculos where empresa_id = empresa_ativa() and perfil = 'administrador' and situacao = 'ativo'",
        )
      ).rows.map((x) => x.pessoa_id);
  for (const pessoaId of quem)
    await criarAviso(c, {
      pessoaId,
      tipo: "email_ao_cliente_falhou",
      texto,
      link: `/atendimento/chamados/${chamadoId}`,
    });
}

/** Manda os e-mails pendentes de todas as empresas. Devolve quantos saíram e quantos falharam de vez. */
export async function enviarEmailsAosContatos(
  o: OpcoesDosEmailsAosContatos,
  agora = new Date(),
): Promise<{ enviados: number; falharam: number }> {
  const feito = { enviados: 0, falharam: 0 };
  if (!o.carteiro.enviarAoContato) return feito;
  const r = await o.poolApp.query<{ empresa_id: string; email_id: string }>(
    "select * from emails_para_enviar($1)",
    [agora],
  );
  for (const { empresa_id: empresaId, email_id: id } of r.rows) {
    let erro: string | null = null;
    let linha: LinhaDoEmail | null = null;
    let email: Omit<EmailDaEmpresaAoContato, "para"> | null = null;
    try {
      await comEmpresa(o.poolApp, empresaId, async (c) => {
        linha = await reservar(c, id, agora);
        if (linha) email = await montar(c, o, linha);
      });
    } catch (e) {
      o.log?.warn({ erro: e, emailId: id }, "E-mail ao contato: não deu para montar");
      erro = "Não deu para montar o e-mail.";
    }
    const reservado = linha as LinhaDoEmail | null;
    if (!reservado) continue;
    const montado = email as Omit<EmailDaEmpresaAoContato, "para"> | null;
    if (!erro && !montado) {
      // O que o e-mail apontava sumiu (proposta, contrato ou contas apagados): não há o que mandar.
      await comEmpresa(o.poolApp, empresaId, (c) =>
        c.query(
          `update emails_aos_contatos set situacao = 'falhou', motivo = $2
            where empresa_id = empresa_ativa() and id = $1`,
          [
            id,
            reservado.tipo === "resposta_do_chamado" || reservado.tipo === "confirmacao_do_chamado"
              ? "O chamado não existe mais."
              : reservado.tipo === "convite_de_evento" || reservado.tipo === "lembrete_de_evento"
                ? "O evento não existe mais."
                : "A venda ou o contrato não existe mais.",
          ],
        ),
      );
      continue;
    }
    if (!erro && montado) {
      try {
        await o.carteiro.enviarAoContato({ ...montado, para: reservado.para });
      } catch (e) {
        o.log?.warn({ erro: e, emailId: id }, "E-mail ao contato: o provedor não aceitou");
        erro = "O provedor de e-mail não aceitou o envio.";
      }
    }
    await comEmpresa(o.poolApp, empresaId, async (c) => {
      if (!erro) {
        await c.query(
          `update emails_aos_contatos set situacao = 'enviado', enviado_em = now(), motivo = null
            where empresa_id = empresa_ativa() and id = $1`,
          [id],
        );
        feito.enviados++;
        return;
      }
      if (reservado.tentativas < TENTATIVAS_DO_EMAIL) {
        await c.query(
          "update emails_aos_contatos set motivo = $2 where empresa_id = empresa_ativa() and id = $1",
          [id, erro],
        );
        return;
      }
      await c.query(
        `update emails_aos_contatos set situacao = 'falhou', motivo = $2
          where empresa_id = empresa_ativa() and id = $1`,
        [id, erro],
      );
      feito.falharam++;
      if (reservado.tipo === "resposta_do_chamado" && reservado.chamado_id) {
        await avisarFalhaDoChamado(
          c,
          reservado.chamado_id,
          `A resposta por e-mail para ${reservado.para} não saiu depois de ${TENTATIVAS_DO_EMAIL} tentativas. Confira o e-mail do contato e responda por outro canal.`,
        );
        return;
      }
      // A confirmação que não saiu: quem cuida do chamado fica sabendo, porque a resposta por e-mail também não sairia.
      if (reservado.tipo === "confirmacao_do_chamado" && reservado.chamado_id) {
        await avisarFalhaDoChamado(
          c,
          reservado.chamado_id,
          `A confirmação do pedido por e-mail para ${reservado.para} não saiu depois de ${TENTATIVAS_DO_EMAIL} tentativas. Confira o e-mail do contato antes de responder.`,
        );
        return;
      }
      // M13-04: o convite ou o lembrete que não saiu vai ao responsável pelo evento.
      if (
        (reservado.tipo === "convite_de_evento" || reservado.tipo === "lembrete_de_evento") &&
        reservado.evento_id
      ) {
        await avisarResponsavel(c, {
          eventoId: reservado.evento_id,
          contatoId: reservado.contato_id,
          tipo: "lembrete_ao_cliente_falhou",
          texto: `O ${reservado.tipo === "convite_de_evento" ? "convite" : "lembrete"} por e-mail para ${reservado.para} não saiu depois de ${TENTATIVAS_DO_EMAIL} tentativas. Confira o e-mail do contato e avise por outro canal.`,
        });
        return;
      }
      // A pesquisa de satisfação que não saiu não pede ação de ninguém: fica só o registro do e-mail.
      if (reservado.tipo === "pesquisa_de_satisfacao") return;
      const qual =
        reservado.tipo === "venda_fechada"
          ? "da venda fechada"
          : reservado.tipo === "fatura_do_periodo"
            ? "da fatura do contrato"
            : "do lembrete da régua";
      await avisarFalha(
        c,
        reservado.lancamento_ids,
        `O e-mail ${qual} para ${reservado.para} não saiu depois de ${TENTATIVAS_DO_EMAIL} tentativas. Confira o e-mail do contato e mande a cobrança por outro meio.`,
      );
    });
  }
  return feito;
}
