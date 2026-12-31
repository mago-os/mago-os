/**
 * O e-mail ao contato de um evento (M13-04, decisão 0155): o convite, com o arquivo de agenda e os botões Confirmar,
 * Remarcar e Cancelar, e o lembrete antes da reunião. É montado na hora de sair, com o evento como está: se ele foi
 * cancelado ou o contato saiu, o convite vira o cancelamento (o arquivo com METHOD:CANCEL).
 */
import type pg from "pg";
import type { EmailDaEmpresaAoContato } from "../acesso/login.ts";
import { montarEmailDaEmpresa } from "../financeiro/emails.ts";
import { regraParaRrule } from "../integracoes/agenda/repeticao.ts";
import { linkDoConvite, type OpcoesDoLink } from "./contatos-do-evento.ts";
import { horariosDosContatos } from "./fuso-do-contato.ts";
import { arquivoDeAgenda } from "./icalendar.ts";
import { type BaseDoEvento, ocorrenciasEntre } from "./ocorrencias.ts";

const NOMES_DOS_FUSOS: Record<string, string> = {
  "America/Sao_Paulo": "Brasília",
  "Europe/Lisbon": "Lisboa",
};

/** "quinta-feira, 7 de janeiro, das 15:00 às 16:00 (horário de Brasília)", no fuso de quem lê. */
export function quandoParaOContato(
  e: { inicioEm: Date; fimEm: Date; diaInteiro: boolean; inicioDia: string; fimDia: string },
  fuso: string,
): string {
  if (e.diaInteiro) {
    const dia = (d: string) =>
      new Date(`${d}T12:00:00Z`).toLocaleDateString("pt-BR", {
        timeZone: "UTC",
        weekday: "long",
        day: "numeric",
        month: "long",
      });
    return e.inicioDia === e.fimDia
      ? `${dia(e.inicioDia)}, o dia todo`
      : `de ${dia(e.inicioDia)} a ${dia(e.fimDia)}`;
  }
  const dia = e.inicioEm.toLocaleDateString("pt-BR", {
    timeZone: fuso,
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const hora = (d: Date) =>
    d.toLocaleTimeString("pt-BR", { timeZone: fuso, hour: "2-digit", minute: "2-digit" });
  const cidade = NOMES_DOS_FUSOS[fuso] ?? fuso.split("/").at(-1)?.replace(/_/g, " ") ?? fuso;
  return `${dia}, das ${hora(e.inicioEm)} às ${hora(e.fimEm)} (horário de ${cidade})`;
}

/** A próxima vez do evento (a única, ou a próxima da série que não foi cancelada). Nula se já passou de todas. */
export async function proximaVez(
  c: pg.PoolClient,
  eventoId: string,
  base: BaseDoEvento & { inicioEm: Date; fimEm: Date },
  agora: Date,
): Promise<{ inicioEm: Date; fimEm: Date; inicioDia: string; fimDia: string } | null> {
  if (!base.regra)
    return { inicioEm: base.inicioEm, fimEm: base.fimEm, inicioDia: base.inicioDia, fimDia: base.fimDia };
  const desde = new Date(agora.getTime() - 24 * 3_600_000);
  const vezes = ocorrenciasEntre(base, desde, new Date(agora.getTime() + 400 * 86_400_000), 60);
  const canceladas = new Set(
    (
      await c.query<{ dia: string }>(
        `select ocorrencia_original::text as dia from eventos
          where empresa_id = empresa_ativa() and serie_id = $1 and situacao = 'cancelado'`,
        [eventoId],
      )
    ).rows.map((x) => x.dia),
  );
  const vez = vezes.find((v) => !canceladas.has(v.dia));
  if (!vez) return null;
  const duracao = Math.round((Date.parse(base.fimDia) - Date.parse(base.inicioDia)) / 86_400_000);
  const fimDia = new Date(Date.parse(vez.dia) + duracao * 86_400_000).toISOString().slice(0, 10);
  return { inicioEm: vez.inicioEm, fimEm: vez.fimEm, inicioDia: vez.dia, fimDia };
}

interface LinhaDoEvento {
  id: string;
  titulo: string;
  descricao: string | null;
  inicio_dia: string;
  inicio_hora: string | null;
  fim_dia: string;
  fim_hora: string | null;
  dia_inteiro: boolean;
  fuso: string;
  inicio_em: Date;
  fim_em: Date;
  local: string | null;
  link: string | null;
  regra: unknown;
  serie_id: string | null;
  ocorrencia_original: string | null;
  situacao: "marcado" | "cancelado";
  atualizado_em: Date;
  pular_feriados: boolean;
  hora_da_serie: string | null;
  email_de_quem_marcou: string | null;
}

/** O e-mail do convite ou do lembrete. Nulo se o evento não existe mais. */
export async function emailDoEvento(
  c: pg.PoolClient,
  d: {
    tipo: "convite_de_evento" | "lembrete_de_evento";
    eventoId: string;
    contatoId: string;
    para: string;
    empresa: string;
    emailDaEmpresa: string | null;
    anexosDoLogo: EmailDaEmpresaAoContato["anexos"];
    link: OpcoesDoLink | null;
    agora?: Date;
  },
): Promise<Omit<EmailDaEmpresaAoContato, "para"> | null> {
  const e = (
    await c.query<LinhaDoEvento>(
      `select e.id, e.titulo, e.descricao, e.inicio_dia::text, to_char(e.inicio_hora, 'HH24:MI') as inicio_hora,
              e.fim_dia::text, to_char(e.fim_hora, 'HH24:MI') as fim_hora, e.dia_inteiro, e.fuso, e.inicio_em, e.fim_em,
              e.local, e.link, e.regra, e.serie_id, e.ocorrencia_original::text, e.situacao, e.atualizado_em,
              e.pular_feriados,
              (select to_char(s.inicio_hora, 'HH24:MI') from eventos s
                where s.empresa_id = e.empresa_id and s.id = e.serie_id) as hora_da_serie,
              (select p.email from pessoas p where p.id = e.criado_por) as email_de_quem_marcou
         from eventos e where e.empresa_id = empresa_ativa() and e.id = $1`,
      [d.eventoId],
    )
  ).rows[0];
  if (!e) return null;
  const convite = (
    await c.query<{ chave: string; resposta: string }>(
      `select chave, resposta from contatos_de_evento
        where empresa_id = empresa_ativa() and evento_id = $1 and contato_id = $2`,
      [d.eventoId, d.contatoId],
    )
  ).rows[0];
  const cancelado = e.situacao === "cancelado" || !convite;
  // O lembrete de um evento cancelado (ou de quem saiu) não sai.
  if (d.tipo === "lembrete_de_evento" && cancelado) return null;
  const [contato] = await horariosDosContatos(c, [d.contatoId]);
  const nome = contato?.nome ?? "";
  const primeiroNome = nome.trim().split(/\s+/)[0] ?? "";
  // Numa série, a próxima vez (o lembrete é dela; o convite mostra quando é o próximo encontro).
  const vez =
    e.regra && !e.serie_id
      ? await proximaVez(
          c,
          e.id,
          {
            inicioDia: e.inicio_dia,
            inicioHora: e.inicio_hora,
            fimDia: e.fim_dia,
            fimHora: e.fim_hora,
            diaInteiro: e.dia_inteiro,
            fuso: e.fuso,
            regra: e.regra as BaseDoEvento["regra"],
            inicioEm: e.inicio_em,
            fimEm: e.fim_em,
          },
          d.agora ?? new Date(),
        )
      : null;
  const quando = quandoParaOContato(
    vez
      ? { ...vez, diaInteiro: e.dia_inteiro }
      : {
          inicioEm: e.inicio_em,
          fimEm: e.fim_em,
          diaInteiro: e.dia_inteiro,
          inicioDia: e.inicio_dia,
          fimDia: e.fim_dia,
        },
    contato?.fuso ?? e.fuso,
  );
  const responderPara = d.emailDaEmpresa ?? e.email_de_quem_marcou;
  const links =
    convite && !cancelado && d.link
      ? {
          vou: linkDoConvite(d.link, convite.chave, "vou"),
          remarcar: linkDoConvite(d.link, convite.chave, "remarcar"),
          naoVou: linkDoConvite(d.link, convite.chave, "nao_vou"),
          pagina: linkDoConvite(d.link, convite.chave),
        }
      : null;
  const repete = e.regra ? " Este encontro se repete; a resposta vale para a próxima vez." : "";
  const paragrafos = cancelado
    ? [
        `Olá, ${primeiroNome}! A reunião "${e.titulo}" de ${quando} foi cancelada.`,
        "Se ela estiver na sua agenda, o arquivo em anexo a tira de lá.",
      ]
    : d.tipo === "convite_de_evento"
      ? [
          `Olá, ${primeiroNome}! ${d.empresa} marcou uma reunião com você: ${e.titulo}.`,
          `Quando: ${quando}.`,
          ...(e.local ? [`Onde: ${e.local}.`] : []),
          ...(e.link ? [`Link da reunião: ${e.link}`] : []),
          ...(e.descricao?.trim() ? [e.descricao.trim()] : []),
          `Confirme a sua presença pelos botões abaixo. O arquivo em anexo põe a reunião na sua agenda.${repete}`,
        ]
      : [
          `Olá, ${primeiroNome}! Lembrete da reunião com ${d.empresa}: ${e.titulo}.`,
          `Quando: ${quando}.`,
          ...(e.local ? [`Onde: ${e.local}.`] : []),
          ...(e.link ? [`Link da reunião: ${e.link}`] : []),
          ...(convite?.resposta === "vou" ? [] : ["Confirme a sua presença pelos botões abaixo."]),
        ];
  const botoes = links
    ? convite?.resposta === "vou" && d.tipo === "lembrete_de_evento"
      ? [
          { texto: "Remarcar", link: links.remarcar },
          { texto: "Cancelar", link: links.naoVou },
        ]
      : [
          { texto: "Confirmar presença", link: links.vou, principal: true },
          { texto: "Remarcar", link: links.remarcar },
          { texto: "Cancelar", link: links.naoVou },
        ]
    : [];
  const titulo = cancelado
    ? `Reunião cancelada: ${e.titulo}`
    : d.tipo === "convite_de_evento"
      ? `Convite: ${e.titulo}`
      : `Lembrete: ${e.titulo}`;
  const anexos = [...d.anexosDoLogo];
  const { html, text } = montarEmailDaEmpresa({
    empresa: d.empresa,
    temLogo: anexos.length > 0,
    contato: nome,
    titulo,
    paragrafos,
    itens: [],
    totalCentavos: 0,
    moeda: "BRL",
    parcelas: [],
    linkDaProposta: null,
    botoes,
    rodape: `Este e-mail foi mandado pelo Mago OS em nome de ${d.empresa}.${
      responderPara ? " Para falar com a empresa, é só responder." : ""
    }`,
  });
  if (d.tipo === "convite_de_evento") {
    const organizador = d.emailDaEmpresa ?? e.email_de_quem_marcou ?? "agenda@osmago.com";
    const ics = arquivoDeAgenda({
      uid: `${e.serie_id ?? e.id}@osmago.com`,
      sequencia: Math.floor(e.atualizado_em.getTime() / 1000) - 1_700_000_000,
      metodo: cancelado ? "CANCEL" : "REQUEST",
      titulo: e.titulo,
      descricao: e.descricao,
      local: e.local,
      link: e.link,
      inicio: { dia: e.inicio_dia, hora: e.inicio_hora },
      fim: { dia: e.fim_dia, hora: e.fim_hora },
      diaInteiro: e.dia_inteiro,
      fuso: e.fuso,
      repeticao:
        e.regra && !e.serie_id
          ? regraParaRrule(e.regra as Parameters<typeof regraParaRrule>[0], {
              inicioDia: e.inicio_dia,
              diaInteiro: e.dia_inteiro,
              fuso: e.fuso,
            })
          : [],
      recorrenciaDe:
        e.serie_id && e.ocorrencia_original ? { dia: e.ocorrencia_original, hora: e.hora_da_serie } : null,
      organizador: { nome: d.empresa, email: organizador },
      convidado: { nome: nome || d.para, email: d.para },
      agora: d.agora ?? new Date(),
    });
    anexos.push({
      nome: cancelado ? "cancelamento.ics" : "convite.ics",
      conteudo: Buffer.from(ics, "utf8"),
      tipoDoConteudo: `text/calendar; charset=utf-8; method=${cancelado ? "CANCEL" : "REQUEST"}`,
    });
  }
  return { empresa: d.empresa, responderPara, assunto: `${d.empresa}: ${titulo}`, html, text, anexos };
}
