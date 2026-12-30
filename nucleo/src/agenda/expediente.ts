/**
 * Expediente, ausências, feriados e sugestão de horários (M13-03, decisão 0154).
 *
 * O expediente de cada pessoa vale no fuso dela; quem não preencheu segue o padrão da empresa, que nasce igual ao
 * horário do atendimento. Os feriados são a lista da empresa (a mesma do atendimento), e os nacionais do Brasil entram
 * sozinhos uma vez por ano (tirar um fica valendo). Fora do expediente, num feriado que a pessoa segue ou numa ausência,
 * a agenda só avisa (pergunta D). A sugestão cruza tudo isso com os compromissos de todos, sem dizer o que cada um tem.
 */
import {
  type AgendaDaEmpresa,
  ANTECEDENCIA_DA_SUGESTAO_EM_MINUTOS,
  type Ausencia,
  DIAS_PADRAO_DA_SUGESTAO,
  type Expediente,
  type ExpedienteDaPessoa,
  type Feriado,
  feriadosNacionais,
  type HorarioConferido,
  type HorarioDoContato,
  type HorarioDoParticipante,
  LEMBRETES_PADRAO_AO_CONTATO,
  type LembretesAoContato,
  MAXIMO_DE_SUGESTOES,
  type MotivoDoAvisoDeHorario,
  PASSO_DA_SUGESTAO_EM_MINUTOS,
  type PedidoDeAusencia,
  type PedidoDeConferirHorario,
  type PedidoDeExpediente,
  type PedidoDeSugestao,
  SUGESTOES_POR_DIA,
  type Sugestoes,
} from "@mago-os/contratos";
import type pg from "pg";
import { horarioDoAtendimento } from "../atendimento/filas.ts";
import { areasDaAcao, type PermissoesNaEmpresa } from "../permissoes/verificar.ts";
import { diaNoFuso, momentoNoFuso } from "../rotinas/horarios.ts";
import { horariosDosContatos } from "./fuso-do-contato.ts";
import { somarDias } from "./ocorrencias.ts";
import { areasDePessoas, listarAgenda, RecusaDaAgenda } from "./servico.ts";

// ------------------------------------------------------------------------------------------------ funções puras

const formatos = new Map<string, Intl.DateTimeFormat>();
function formatoDaHora(fuso: string): Intl.DateTimeFormat {
  let f = formatos.get(fuso);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", {
      timeZone: fuso,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    formatos.set(fuso, f);
  }
  return f;
}

/** A hora (HH:MM) que o relógio do fuso marca no momento. */
export function horaNoFuso(momento: Date, fuso: string): string {
  const p = Object.fromEntries(
    formatoDaHora(fuso)
      .formatToParts(momento)
      .map((x) => [x.type, x.value]),
  );
  return `${p.hour}:${p.minute}`;
}

/** O dia da semana ("0" domingo a "6" sábado) de um dia AAAA-MM-DD. */
export function diaDaSemana(dia: string): string {
  const [a, m, d] = dia.split("-").map(Number) as [number, number, number];
  return String(new Date(Date.UTC(a, m - 1, d)).getUTCDay());
}

/** Os dias (no fuso) que o intervalo [inicio, fim) encosta. */
export function diasDoIntervalo(inicio: Date, fim: Date, fuso: string): string[] {
  const primeiro = diaNoFuso(inicio, fuso);
  const ultimo = diaNoFuso(new Date(Math.max(inicio.getTime(), fim.getTime() - 1)), fuso);
  const dias: string[] = [];
  for (let d = primeiro; d <= ultimo && dias.length < 400; d = somarDias(d, 1)) dias.push(d);
  return dias;
}

/** O intervalo [inicio, fim) cabe inteiro num dos intervalos do expediente do dia, no fuso da pessoa. */
export function dentroDoExpediente(expediente: Expediente, fuso: string, inicio: Date, fim: Date): boolean {
  const dia = diaNoFuso(inicio, fuso);
  const de = horaNoFuso(inicio, fuso);
  const diaDoFim = diaNoFuso(fim, fuso);
  let ate = horaNoFuso(fim, fuso);
  if (diaDoFim !== dia) {
    // Só cabe se acabar à meia-noite do dia seguinte (num intervalo até 24:00).
    if (diaDoFim !== somarDias(dia, 1) || ate !== "00:00") return false;
    ate = "24:00";
  }
  return (expediente[diaDaSemana(dia)] ?? []).some(([a, b]) => a <= de && ate <= b);
}

const horaCurta = (h: string) => (h.endsWith(":00") ? `${Number(h.slice(0, 2))}h` : h.replace(":", "h"));

/** O expediente de um dia em texto: "9h às 12h e 13h às 18h" (ou "não trabalha"). */
export function expedienteEmTexto(expediente: Expediente, dia: string): string {
  const intervalos = expediente[diaDaSemana(dia)] ?? [];
  if (intervalos.length === 0) return "não trabalha nesse dia";
  return intervalos
    .map(([a, b]) => `${horaCurta(a)} às ${horaCurta(b === "24:00" ? "00:00" : b)}`)
    .join(" e ");
}

/** O que a agenda sabe de cada pessoa para conferir um horário. */
export interface Disponibilidade {
  pessoaId: string;
  nome: string;
  fuso: string;
  expediente: Expediente;
  segueFeriados: boolean;
  /** Os dias de ausência (AAAA-MM-DD). */
  ausente: Set<string>;
}

/** O aviso (se houver) de marcar algo de inicio a fim para a pessoa. Ausência, feriado e expediente, nessa ordem. */
export function avisoDoHorario(
  p: Disponibilidade,
  feriados: Map<string, string>,
  inicio: Date,
  fim: Date,
  diaInteiro = false,
): { motivo: MotivoDoAvisoDeHorario; texto: string } | null {
  const dias = diasDoIntervalo(inicio, fim, p.fuso);
  const ausente = dias.find((d) => p.ausente.has(d));
  if (ausente) return { motivo: "ausente", texto: "ausente nesse dia" };
  if (p.segueFeriados) {
    const feriado = dias.find((d) => feriados.has(d));
    if (feriado) return { motivo: "feriado", texto: `feriado: ${feriados.get(feriado)}` };
  }
  if (diaInteiro) return null;
  if (!dentroDoExpediente(p.expediente, p.fuso, inicio, fim))
    return {
      motivo: "fora_do_expediente",
      texto: `fora do expediente (${expedienteEmTexto(p.expediente, diaNoFuso(inicio, p.fuso))})`,
    };
  return null;
}

export interface Ocupado {
  pessoaId: string;
  de: number;
  ate: number;
}

/**
 * Os horários em que todos podem: passos de 30 minutos no fuso de quem pede, a partir de 1 hora depois de agora,
 * sem aviso para ninguém e sem compromisso de ninguém. Até 5, no máximo 2 por dia, os mais cedo primeiro.
 */
export function horariosEmQueTodosPodem(d: {
  pessoas: Disponibilidade[];
  feriados: Map<string, string>;
  ocupados: Ocupado[];
  fuso: string;
  de: string;
  ate: string;
  duracaoEmMinutos: number;
  agora: Date;
}): { inicio: Date; fim: Date; dia: string; hora: string }[] {
  const saida: { inicio: Date; fim: Date; dia: string; hora: string }[] = [];
  const cedo = d.agora.getTime() + ANTECEDENCIA_DA_SUGESTAO_EM_MINUTOS * 60_000;
  for (let dia = d.de; dia <= d.ate && saida.length < MAXIMO_DE_SUGESTOES; dia = somarDias(dia, 1)) {
    let noDia = 0;
    for (let m = 0; m + d.duracaoEmMinutos <= 24 * 60; m += PASSO_DA_SUGESTAO_EM_MINUTOS) {
      const hora = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
      const inicio = momentoNoFuso(dia, hora, d.fuso);
      if (diaNoFuso(inicio, d.fuso) !== dia || horaNoFuso(inicio, d.fuso) !== hora) continue;
      if (inicio.getTime() < cedo) continue;
      const fim = new Date(inicio.getTime() + d.duracaoEmMinutos * 60_000);
      const todos = d.pessoas.every(
        (p) =>
          avisoDoHorario(p, d.feriados, inicio, fim) === null &&
          !d.ocupados.some(
            (o) => o.pessoaId === p.pessoaId && o.de < fim.getTime() && o.ate > inicio.getTime(),
          ),
      );
      if (!todos) continue;
      saida.push({ inicio, fim, dia, hora });
      noDia++;
      if (noDia >= SUGESTOES_POR_DIA || saida.length >= MAXIMO_DE_SUGESTOES) break;
      // A segunda do dia vem depois do fim da primeira, para dar opções diferentes.
      m += d.duracaoEmMinutos - PASSO_DA_SUGESTAO_EM_MINUTOS;
    }
  }
  return saida;
}

// ------------------------------------------------------------------------------------------------ banco

/** O expediente padrão da empresa: o escolhido, ou o horário do atendimento (pergunta A). */
export async function expedientePadrao(
  c: pg.PoolClient,
): Promise<{ expediente: Expediente; doAtendimento: boolean }> {
  const r = await c.query<{ expediente_padrao: Expediente | null }>(
    "select expediente_padrao from agenda_da_empresa where empresa_id = empresa_ativa()",
  );
  const escolhido = r.rows[0]?.expediente_padrao ?? null;
  if (escolhido) return { expediente: escolhido, doAtendimento: false };
  return { expediente: (await horarioDoAtendimento(c)).horario, doAtendimento: true };
}

export async function salvarExpedientePadrao(c: pg.PoolClient, e: Expediente | null): Promise<void> {
  await c.query(
    `insert into agenda_da_empresa (empresa_id, expediente_padrao) values (empresa_ativa(), $1)
     on conflict (empresa_id) do update set expediente_padrao = excluded.expediente_padrao, atualizada_em = now()`,
    [e ? JSON.stringify(e) : null],
  );
}

/**
 * Os feriados nacionais dos anos entram sozinhos, uma vez por ano: o ano já trazido não volta (assim, tirar um
 * nacional da lista fica valendo).
 */
export async function garantirNacionais(c: pg.PoolClient, anos: number[]): Promise<void> {
  const r = await c.query<{ nacionais_ate: number | null }>(
    "select nacionais_ate from agenda_da_empresa where empresa_id = empresa_ativa()",
  );
  const ate = r.rows[0]?.nacionais_ate ?? null;
  const faltam = [...new Set(anos)].filter((a) => a >= 2000 && a <= 2200 && (ate === null || a > ate)).sort();
  if (faltam.length === 0) return;
  for (const ano of faltam)
    for (const f of feriadosNacionais(ano))
      await c.query(
        `insert into feriados_do_atendimento (empresa_id, dia, nome) values (empresa_ativa(), $1, $2)
         on conflict (empresa_id, dia) do nothing`,
        [f.dia, f.nome],
      );
  await c.query(
    `insert into agenda_da_empresa (empresa_id, nacionais_ate) values (empresa_ativa(), $1)
     on conflict (empresa_id) do update set nacionais_ate = greatest(coalesce(agenda_da_empresa.nacionais_ate, 0), $1)`,
    [Math.max(...faltam)],
  );
}

/** Os feriados da empresa entre dois dias (dia → nome), já com os nacionais desses anos. */
export async function feriadosEntre(c: pg.PoolClient, de: string, ate: string): Promise<Map<string, string>> {
  const anos: number[] = [];
  for (let a = Number(de.slice(0, 4)); a <= Number(ate.slice(0, 4)); a++) anos.push(a);
  await garantirNacionais(c, anos);
  const r = await c.query<{ dia: string; nome: string }>(
    `select to_char(dia, 'YYYY-MM-DD') as dia, nome from feriados_do_atendimento
      where empresa_id = empresa_ativa() and dia between $1 and $2`,
    [de, ate],
  );
  return new Map(r.rows.map((x) => [x.dia, x.nome]));
}

/** Os feriados do ano (para a tela), já com os nacionais. */
export async function feriadosDoAno(c: pg.PoolClient, ano: number): Promise<Feriado[]> {
  await garantirNacionais(c, [ano]);
  const r = await c.query<Feriado>(
    `select id, to_char(dia, 'YYYY-MM-DD') as dia, nome from feriados_do_atendimento
      where empresa_id = empresa_ativa() and extract(year from dia) = $1 order by dia`,
    [ano],
  );
  return r.rows;
}

export async function agendaDaEmpresa(c: pg.PoolClient, ano: number): Promise<AgendaDaEmpresa> {
  const padrao = await expedientePadrao(c);
  const lembretes = (
    await c.query<{ l: LembretesAoContato | null }>(
      "select lembretes_ao_contato as l from agenda_da_empresa where empresa_id = empresa_ativa()",
    )
  ).rows[0]?.l;
  return {
    expedientePadrao: padrao.expediente,
    padraoDoAtendimento: padrao.doAtendimento,
    feriados: await feriadosDoAno(c, ano),
    lembretesAoContato: lembretes ?? LEMBRETES_PADRAO_AO_CONTATO,
    lembretesDoPadrao: !lembretes,
  };
}

/** M13-04: o padrão dos lembretes aos contatos dos eventos (nulo volta para 1 dia e 1 hora antes, pelos dois). */
export async function salvarLembretesPadrao(c: pg.PoolClient, l: LembretesAoContato | null): Promise<void> {
  await c.query(
    `insert into agenda_da_empresa (empresa_id, lembretes_ao_contato) values (empresa_ativa(), $1)
     on conflict (empresa_id) do update set lembretes_ao_contato = excluded.lembretes_ao_contato, atualizada_em = now()`,
    [l ? JSON.stringify(l) : null],
  );
}

/**
 * Quem pode mudar o expediente e as ausências de alguém: a própria pessoa, o administrador ("agenda.ver" em tudo) e o
 * gestor da área dela ("agenda.ver" em equipe), os mesmos que veem o motivo da ausência (pergunta B).
 */
export async function podeCuidarDe(
  c: pg.PoolClient,
  p: PermissoesNaEmpresa,
  quem: string,
  alvo: string,
): Promise<boolean> {
  return veMotivoDe(c, p, quem, alvo);
}

/** Quem vê o motivo de uma ausência: a própria pessoa, o administrador e o gestor da área (pergunta B). */
export async function veMotivoDe(
  c: pg.PoolClient,
  p: PermissoesNaEmpresa,
  quem: string,
  alvo: string,
): Promise<boolean> {
  if (quem === alvo) return true;
  const alcance = p.modulos.get("agenda")?.acoes.ver ?? "nada";
  if (alcance === "tudo") return true;
  if (alcance !== "equipe") return false;
  const minhas = areasDaAcao(p, "agenda", "ver");
  return (await areasDaPessoa(c, alvo)).some((a) => minhas.includes(a));
}

async function areasDaPessoa(c: pg.PoolClient, pessoaId: string): Promise<string[]> {
  return (await areasDePessoas(c, [pessoaId])).get(pessoaId) ?? [];
}

/** O expediente, o fuso e o nome das pessoas ativas da empresa (as que não são, ficam de fora). */
export async function disponibilidades(
  c: pg.PoolClient,
  pessoas: string[],
  de: string,
  ate: string,
): Promise<Map<string, Disponibilidade>> {
  if (pessoas.length === 0) return new Map();
  const padrao = (await expedientePadrao(c)).expediente;
  const r = await c.query<{
    pessoa_id: string;
    nome: string;
    fuso: string;
    expediente: Expediente | null;
    segue_feriados: boolean | null;
  }>(
    `select p.id as pessoa_id, p.nome, p.fuso_horario as fuso, x.expediente, x.segue_feriados
       from vinculos v join pessoas p on p.id = v.pessoa_id
       left join expedientes x on x.empresa_id = v.empresa_id and x.pessoa_id = v.pessoa_id
      where v.empresa_id = empresa_ativa() and v.situacao = 'ativo' and v.pessoa_id = any($1::uuid[])`,
    [pessoas],
  );
  const ausencias = await c.query<{ pessoa_id: string; de: string; ate: string }>(
    `select pessoa_id, to_char(de, 'YYYY-MM-DD') as de, to_char(ate, 'YYYY-MM-DD') as ate from ausencias
      where empresa_id = empresa_ativa() and pessoa_id = any($1::uuid[]) and de <= $3 and ate >= $2`,
    [pessoas, somarDias(de, -1), somarDias(ate, 1)],
  );
  const saida = new Map<string, Disponibilidade>();
  for (const l of r.rows)
    saida.set(l.pessoa_id, {
      pessoaId: l.pessoa_id,
      nome: l.nome,
      fuso: l.fuso,
      expediente: l.expediente ?? padrao,
      segueFeriados: l.segue_feriados ?? true,
      ausente: new Set(),
    });
  for (const a of ausencias.rows) {
    const p = saida.get(a.pessoa_id);
    if (!p) continue;
    for (let d = a.de; d <= a.ate && p.ausente.size < 800; d = somarDias(d, 1)) p.ausente.add(d);
  }
  return saida;
}

export async function expedienteDaPessoa(
  c: pg.PoolClient,
  p: PermissoesNaEmpresa,
  quem: string,
  alvo: string,
): Promise<ExpedienteDaPessoa | null> {
  const r = await c.query<{ fuso: string; expediente: Expediente | null; segue_feriados: boolean | null }>(
    `select p.fuso_horario as fuso, x.expediente, x.segue_feriados
       from vinculos v join pessoas p on p.id = v.pessoa_id
       left join expedientes x on x.empresa_id = v.empresa_id and x.pessoa_id = v.pessoa_id
      where v.empresa_id = empresa_ativa() and v.pessoa_id = $1`,
    [alvo],
  );
  const l = r.rows[0];
  if (!l) return null;
  return {
    pessoaId: alvo,
    fuso: l.fuso,
    expediente: l.expediente ?? (await expedientePadrao(c)).expediente,
    usaOPadrao: l.expediente === null,
    segueFeriados: l.segue_feriados ?? true,
    podeMudar: await podeCuidarDe(c, p, quem, alvo),
  };
}

export async function mudarExpediente(
  c: pg.PoolClient,
  quem: string,
  alvo: string,
  m: PedidoDeExpediente,
): Promise<void> {
  await c.query(
    `insert into expedientes (empresa_id, pessoa_id, expediente, segue_feriados, atualizado_por)
     values (empresa_ativa(), $1, $2, coalesce($3, true), $4)
     on conflict (empresa_id, pessoa_id) do update set
       expediente = case when $5 then excluded.expediente else expedientes.expediente end,
       segue_feriados = coalesce($3, expedientes.segue_feriados),
       atualizado_por = $4, atualizado_em = now()`,
    [
      alvo,
      m.expediente ? JSON.stringify(m.expediente) : null,
      m.segueFeriados ?? null,
      quem,
      m.expediente !== undefined,
    ],
  );
}

export async function listarAusencias(
  c: pg.PoolClient,
  p: PermissoesNaEmpresa,
  quem: string,
  alvo: string,
  desde: string,
): Promise<Ausencia[]> {
  const veMotivo = await veMotivoDe(c, p, quem, alvo);
  const r = await c.query<{ id: string; de: string; ate: string; motivo: string | null; criada_em: Date }>(
    `select id, to_char(de, 'YYYY-MM-DD') as de, to_char(ate, 'YYYY-MM-DD') as ate, motivo, criada_em
       from ausencias where empresa_id = empresa_ativa() and pessoa_id = $1 and ate >= $2
      order by de limit 200`,
    [alvo, desde],
  );
  return r.rows.map((x) => ({
    id: x.id,
    pessoaId: alvo,
    de: x.de,
    ate: x.ate,
    motivo: veMotivo ? x.motivo : null,
    criadaEm: x.criada_em.toISOString(),
  }));
}

export async function marcarAusencia(
  c: pg.PoolClient,
  quem: string,
  alvo: string,
  a: PedidoDeAusencia,
): Promise<string> {
  const ativo = await c.query(
    "select 1 from vinculos where empresa_id = empresa_ativa() and pessoa_id = $1 and situacao = 'ativo'",
    [alvo],
  );
  if (!ativo.rowCount) throw new RecusaDaAgenda("Essa pessoa não está ativa na empresa.");
  const r = await c.query<{ id: string }>(
    `insert into ausencias (empresa_id, pessoa_id, de, ate, motivo, criada_por)
     values (empresa_ativa(), $1, $2, $3, $4, $5) returning id`,
    [alvo, a.de, a.ate, a.motivo?.trim() || null, quem],
  );
  return (r.rows[0] as { id: string }).id;
}

/** A ausência (de quem é), para conferir quem pode tirá-la. */
export async function donaDaAusencia(c: pg.PoolClient, id: string): Promise<string | null> {
  const r = await c.query<{ pessoa_id: string }>(
    "select pessoa_id from ausencias where id = $1 and empresa_id = empresa_ativa()",
    [id],
  );
  return r.rows[0]?.pessoa_id ?? null;
}

export async function tirarAusencia(c: pg.PoolClient, id: string): Promise<void> {
  await c.query("delete from ausencias where id = $1 and empresa_id = empresa_ativa()", [id]);
}

/** O horário do evento para cada participante (e quem marca), no fuso dele, com o aviso. */
export async function conferirHorario(
  c: pg.PoolClient,
  quem: string,
  fusoDeQuem: string,
  p: PedidoDeConferirHorario,
): Promise<HorarioConferido> {
  const fuso = p.fuso ?? fusoDeQuem;
  const diaInteiro = p.diaInteiro ?? false;
  const inicio = momentoNoFuso(p.inicio.dia, diaInteiro ? "00:00" : (p.inicio.hora ?? "00:00"), fuso);
  const fim = diaInteiro
    ? momentoNoFuso(somarDias(p.fim.dia, 1), "00:00", fuso)
    : momentoNoFuso(p.fim.dia, p.fim.hora ?? "00:00", fuso);
  const ids = [quem, ...p.participantes.filter((x) => x !== quem)];
  const de = somarDias(p.inicio.dia, -1);
  const ate = somarDias(p.fim.dia, 1);
  const pessoas = await disponibilidades(c, ids, de, ate);
  const feriados = await feriadosEntre(c, de, ate);
  const participantes: HorarioDoParticipante[] = [];
  for (const id of ids) {
    const x = pessoas.get(id);
    if (!x) continue;
    const aviso =
      fim.getTime() > inicio.getTime() ? avisoDoHorario(x, feriados, inicio, fim, diaInteiro) : null;
    participantes.push({
      pessoaId: id,
      nome: x.nome,
      fuso: x.fuso,
      inicio: diaInteiro
        ? { dia: p.inicio.dia, hora: null }
        : { dia: diaNoFuso(inicio, x.fuso), hora: horaNoFuso(inicio, x.fuso) },
      aviso: aviso?.motivo ?? null,
      textoDoAviso: aviso?.texto ?? null,
    });
  }
  // M13-04: os contatos, no fuso e no horário comercial deles (estimados quando ninguém ajustou na ficha).
  const contatos: HorarioDoContato[] = [];
  for (const h of await horariosDosContatos(c, p.contatos ?? [])) {
    const fora =
      !diaInteiro && fim.getTime() > inicio.getTime() && !dentroDoExpediente(h.horario, h.fuso, inicio, fim);
    contatos.push({
      contatoId: h.contatoId,
      nome: h.nome,
      fuso: h.fuso,
      estimado: h.estimado,
      inicio: diaInteiro
        ? { dia: p.inicio.dia, hora: null }
        : { dia: diaNoFuso(inicio, h.fuso), hora: horaNoFuso(inicio, h.fuso) },
      foraDoHorario: fora,
      textoDoAviso: fora
        ? `fora do horário comercial${h.estimado ? " (estimado)" : ""}: ${horaNoFuso(inicio, h.fuso)} no fuso dele`
        : null,
    });
  }
  return {
    participantes,
    ...(p.contatos ? { contatos } : {}),
    temAviso: participantes.some((x) => x.aviso !== null) || contatos.some((x) => x.foraDoHorario),
  };
}

/** Os horários em que todos podem (quem pede entra sozinho). */
export async function sugerirHorarios(
  c: pg.PoolClient,
  quem: string,
  fusoDeQuem: string,
  p: PedidoDeSugestao,
  agora = new Date(),
): Promise<Sugestoes> {
  const fuso = p.fuso ?? fusoDeQuem;
  const hoje = diaNoFuso(agora, fuso);
  const de = p.de && p.de > hoje ? p.de : hoje;
  const ate = p.ate ?? somarDias(de, DIAS_PADRAO_DA_SUGESTAO - 1);
  if (ate < de) return { fuso, sugestoes: [], mensagem: "Esse período já passou." };
  const ids = [quem, ...p.participantes.filter((x) => x !== quem)];
  const pessoas = await disponibilidades(c, ids, somarDias(de, -1), somarDias(ate, 1));
  const faltam = ids.filter((x) => !pessoas.has(x));
  if (faltam.length > 0) throw new RecusaDaAgenda("Os participantes são pessoas ativas da empresa.");
  const feriados = await feriadosEntre(c, somarDias(de, -1), somarDias(ate, 1));
  // Os compromissos de todos (a sugestão só usa os horários, e nunca os mostra).
  const ocorrencias = await listarAgenda(c, [{ pessoaId: quem, alcance: "tudo", areas: [] }], {
    de: somarDias(de, -1),
    ate: somarDias(ate, 1),
    pessoas: ids,
    fuso,
  });
  const ocupados: Ocupado[] = ocorrencias.flatMap((o) =>
    o.pessoas.map((pessoaId) => ({ pessoaId, de: Date.parse(o.inicioEm), ate: Date.parse(o.fimEm) })),
  );
  const achados = horariosEmQueTodosPodem({
    pessoas: [...pessoas.values()],
    feriados,
    ocupados,
    fuso,
    de,
    ate,
    duracaoEmMinutos: p.duracaoEmMinutos,
    agora,
  });
  const sugestoes = achados.map((h) => ({
    inicio: { dia: h.dia, hora: h.hora },
    fim: { dia: diaNoFuso(h.fim, fuso), hora: horaNoFuso(h.fim, fuso) },
    inicioEm: h.inicio.toISOString(),
    fimEm: h.fim.toISOString(),
  }));
  return sugestoes.length > 0
    ? { fuso, sugestoes }
    : {
        fuso,
        sugestoes,
        mensagem: "Nenhum horário em que todos podem nesses dias. Tente outro período ou uma duração menor.",
      };
}
