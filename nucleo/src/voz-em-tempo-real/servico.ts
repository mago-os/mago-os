/**
 * A voz em tempo real com o coordenador (M12-16, decisão 0134): quem pode usar, a escolha de cada pessoa e as
 * sessões. O áudio vai do aparelho direto ao provedor; o servidor só abre a sessão (a conexão temporária), conta os
 * minutos que a tela avisa (cada um entra no consumo) e fecha a sessão no limite, depois de 15 minutos ou sem sinal.
 */
import {
  CONFIGURACAO_DE_VOZ_PADRAO,
  type ConfiguracaoDeVoz,
  FRACAO_DO_AVISO_DO_LIMITE,
  instrucoesDaVozEmTempoReal,
  MINUTOS_POR_SESSAO,
  type MinhaVoz,
  type PainelDaVoz,
  PERSONAGENS,
  type Personagem,
  type RostoDaConversa,
  SEGUNDOS_SEM_SINAL,
  type VozDaConversa,
} from "@mago-os/contratos";
import type pg from "pg";
import { criarAviso } from "../avisos/index.ts";
import type { Cofre } from "../contas-de-ia/cofre.ts";
import { chaveCifradaDaConta } from "../contas-de-ia/servico.ts";
import {
  gastoDoTempoRealNoMes,
  inicioDoMes,
  registrarMinutoDeTempoReal,
  tetoDoTempoReal,
} from "../custos/servico.ts";
import type { ContaDaVozEmTempoReal, ProvedorDaVoz } from "./provedores.ts";

const PERSONAGEM_PADRAO: Personagem = "mago_neon";
/** O rosto gravado, se ainda está na galeria. Os de pontos saíram (decisão 0148), mas a versão anterior da API ainda
 * pode gravar um deles durante a publicação: sem rosto da galeria, vale o padrão. */
const rostoDaGaleria = (nome: string | null): Personagem | null =>
  PERSONAGENS.find((p) => p === nome) ?? null;

interface LinhaDaConfiguracao {
  tempo_real: ConfiguracaoDeVoz["tempoReal"];
  perfis: ConfiguracaoDeVoz["perfis"];
  pessoas: string[];
  voz: string | null;
  limite_mensal: number | null;
  avisou_no_mes: string | null;
  personagem: string;
  pessoas_escolhem_personagem: boolean;
  pessoas_escolhem_nome: boolean;
}

export async function configuracaoDeVoz(
  c: pg.PoolClient,
): Promise<ConfiguracaoDeVoz & { avisouNoMes: string | null }> {
  const l = (
    await c.query<LinhaDaConfiguracao>(
      `select tempo_real, perfis, pessoas, voz, limite_mensal, to_char(avisou_no_mes, 'YYYY-MM-DD') as avisou_no_mes,
              personagem, pessoas_escolhem_personagem, pessoas_escolhem_nome
         from configuracoes_de_voz where empresa_id = empresa_ativa()`,
    )
  ).rows[0];
  if (!l) return { ...CONFIGURACAO_DE_VOZ_PADRAO, avisouNoMes: null };
  return {
    tempoReal: l.tempo_real,
    perfis: l.perfis,
    pessoas: l.pessoas,
    voz: l.voz,
    limiteMensal: l.limite_mensal,
    personagem: rostoDaGaleria(l.personagem) ?? PERSONAGEM_PADRAO,
    pessoasEscolhemPersonagem: l.pessoas_escolhem_personagem,
    pessoasEscolhemNome: l.pessoas_escolhem_nome,
    avisouNoMes: l.avisou_no_mes,
  };
}

/** Grava a configuração; as pessoas que não estão na empresa saem da lista. */
export async function salvarConfiguracaoDeVoz(
  c: pg.PoolClient,
  cfg: ConfiguracaoDeVoz,
  pessoaId: string,
): Promise<ConfiguracaoDeVoz> {
  const pessoas =
    cfg.pessoas.length === 0
      ? []
      : (
          await c.query<{ pessoa_id: string }>(
            "select pessoa_id from vinculos where empresa_id = empresa_ativa() and pessoa_id = any($1::uuid[])",
            [cfg.pessoas],
          )
        ).rows.map((l) => l.pessoa_id);
  const alguns = cfg.tempoReal === "alguns";
  // M12-18: sem os campos do rosto, fica o que estava.
  const antes = await configuracaoDeVoz(c);
  const personagem = cfg.personagem ?? antes.personagem ?? PERSONAGEM_PADRAO;
  const escolhem = cfg.pessoasEscolhemPersonagem ?? antes.pessoasEscolhemPersonagem ?? true;
  // Decisão 0147: sem o campo, fica o que estava.
  const escolhemNome = cfg.pessoasEscolhemNome ?? antes.pessoasEscolhemNome ?? false;
  await c.query(
    `insert into configuracoes_de_voz (empresa_id, tempo_real, perfis, pessoas, voz, limite_mensal, atualizada_por,
                                       personagem, pessoas_escolhem_personagem, pessoas_escolhem_nome)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8, $9)
     on conflict (empresa_id) do update set tempo_real = excluded.tempo_real, perfis = excluded.perfis,
        pessoas = excluded.pessoas, voz = excluded.voz, limite_mensal = excluded.limite_mensal,
        personagem = excluded.personagem, pessoas_escolhem_personagem = excluded.pessoas_escolhem_personagem,
        pessoas_escolhem_nome = excluded.pessoas_escolhem_nome,
        atualizada_por = excluded.atualizada_por, atualizada_em = now(),
        avisou_no_mes = case when configuracoes_de_voz.limite_mensal is distinct from excluded.limite_mensal
                             then null else configuracoes_de_voz.avisou_no_mes end`,
    [
      cfg.tempoReal,
      alguns ? cfg.perfis : [],
      alguns ? pessoas : [],
      cfg.voz,
      cfg.limiteMensal,
      pessoaId,
      personagem,
      escolhem,
      escolhemNome,
    ],
  );
  return {
    ...cfg,
    perfis: alguns ? cfg.perfis : [],
    pessoas: alguns ? pessoas : [],
    personagem,
    pessoasEscolhemPersonagem: escolhem,
    pessoasEscolhemNome: escolhemNome,
  };
}

interface LinhaDaConta {
  id: string;
  nome: string;
  provedor: ProvedorDaVoz;
  endereco: string | null;
  modelo: string;
  agente_no_provedor: string | null;
}

/** A conta da voz em tempo real (a principal, ou a reserva com reserva = true), sem a chave (nula: nenhuma). */
export async function contaDaVozEmTempoReal(c: pg.PoolClient, reserva = false): Promise<LinhaDaConta | null> {
  return (
    (
      await c.query<LinhaDaConta>(
        `select id, nome, provedor, endereco, modelo_de_tempo_real as modelo, agente_no_provedor from contas_de_ia
          where empresa_id = empresa_ativa() and modelo_de_tempo_real is not null and credencial = 'chave_de_api'
            and tempo_real_reserva = $1 and provedor in ('compativel_openai', 'elevenlabs', 'google')`,
        [reserva],
      )
    ).rows[0] ?? null
  );
}

export async function painelDaVoz(c: pg.PoolClient): Promise<PainelDaVoz> {
  const { avisouNoMes: _, ...configuracao } = await configuracaoDeVoz(c);
  const conta = await contaDaVozEmTempoReal(c);
  const gasto = await gastoDoTempoRealNoMes(c);
  return {
    configuracao,
    conta: conta ? { id: conta.id, nome: conta.nome, provedor: conta.provedor, modelo: conta.modelo } : null,
    gastoDoMes: gasto.custo,
    minutosDoMes: gasto.minutos,
  };
}

/** A empresa liberou a voz em tempo real para esta pessoa? */
async function liberadaPara(c: pg.PoolClient, cfg: ConfiguracaoDeVoz, pessoaId: string): Promise<boolean> {
  if (cfg.tempoReal === "todos") return true;
  if (cfg.tempoReal === "ninguem") return false;
  if (cfg.pessoas.includes(pessoaId)) return true;
  const perfil = (
    await c.query<{ perfil: string }>(
      "select perfil from vinculos where empresa_id = empresa_ativa() and pessoa_id = $1 and situacao = 'ativo'",
      [pessoaId],
    )
  ).rows[0]?.perfil;
  return perfil !== undefined && (cfg.perfis as string[]).includes(perfil);
}

/** Pode abrir agora? Nulo: pode (com a conta); senão, o motivo para a tela. */
async function podeUsar(
  c: pg.PoolClient,
  pessoaId: string,
): Promise<
  | { motivo: string; conta: LinhaDaConta | null; cfg: ConfiguracaoDeVoz }
  | { motivo: null; conta: LinhaDaConta; cfg: ConfiguracaoDeVoz }
> {
  const cfg = await configuracaoDeVoz(c);
  const conta = await contaDaVozEmTempoReal(c);
  if (!conta) return { motivo: "A empresa ainda não tem uma conta de voz em tempo real.", conta, cfg };
  if (!(await liberadaPara(c, cfg, pessoaId)))
    return { motivo: "A empresa não liberou a voz em tempo real para você.", conta, cfg };
  const teto = await tetoDoTempoReal(c, conta.id, cfg.limiteMensal);
  if (teto) return { motivo: `Sem voz em tempo real agora: ${teto}.`, conta, cfg };
  return { motivo: null, conta, cfg };
}

export async function minhaVoz(c: pg.PoolClient, pessoaId: string): Promise<MinhaVoz> {
  const pref = (
    await c.query<{
      voz: VozDaConversa | "aparelho";
      aviso_aceito_em: Date | null;
      rosto: string | null;
      nome_do_coordenador: string | null;
    }>(
      `select voz, aviso_aceito_em, rosto, nome_do_coordenador from preferencias_de_voz
        where empresa_id = empresa_ativa() and pessoa_id = $1`,
      [pessoaId],
    )
  ).rows[0];
  const pode = await podeUsar(c, pessoaId);
  const cfg = await configuracaoDeVoz(c);
  const padrao = cfg.personagem ?? PERSONAGEM_PADRAO;
  const podeEscolher = cfg.pessoasEscolhemPersonagem ?? true;
  const escolhido = pref?.rosto === "desligado" ? "desligado" : rostoDaGaleria(pref?.rosto ?? null);
  // Sem poder escolher, vale o padrão; "desligado" a pessoa sempre pode (é só não ver o rosto).
  const efetivo: RostoDaConversa =
    escolhido === "desligado" ? "desligado" : podeEscolher && escolhido ? escolhido : padrao;
  // Decisão 0147: o nome da empresa é o nome do coordenador (o agente); o da pessoa só vale com a chave ligada.
  const nomeDaEmpresa = await nomeDoCoordenadorDaEmpresa(c);
  const podeEscolherNome = cfg.pessoasEscolhemNome === true;
  const nomeEscolhido = pref?.nome_do_coordenador ?? null;
  return {
    rosto: { efetivo, escolhido, padrao, podeEscolher },
    nomeDoCoordenador: {
      efetivo: podeEscolherNome && nomeEscolhido ? nomeEscolhido : nomeDaEmpresa,
      escolhido: nomeEscolhido,
      padrao: nomeDaEmpresa,
      podeEscolher: podeEscolherNome,
    },
    // "aparelho" (o valor antigo, gravado pela versão anterior durante a publicação) vale como "texto" (decisão 0141).
    preferencia: pref?.voz === "tempo_real" ? "tempo_real" : "texto",
    avisoAceito: pref?.aviso_aceito_em != null,
    tempoReal: {
      liberada: pode.motivo === null,
      motivo: pode.motivo,
      provedor: pode.conta?.provedor ?? null,
    },
  };
}

/** Decisão 0147: o nome do coordenador da empresa (o nome do agente vivo; "Coordenador" se não houver). */
export async function nomeDoCoordenadorDaEmpresa(c: pg.PoolClient): Promise<string> {
  return (
    (
      await c.query<{ nome: string }>(
        `select nome from agentes where empresa_id = empresa_ativa() and papel = 'coordenador' and situacao <> 'desligado'
          order by criado_em limit 1`,
      )
    ).rows[0]?.nome ?? "Coordenador"
  );
}

/**
 * Decisão 0147: o nome que a pessoa usa para o coordenador, quando a empresa deixa e é diferente do nome do agente
 * (nulo: vale o nome do agente).
 */
export async function apelidoDoCoordenador(
  c: pg.PoolClient,
  pessoaId: string,
  nomeDoAgente: string,
): Promise<string | null> {
  const l = (
    await c.query<{ nome: string | null }>(
      `select p.nome_do_coordenador as nome from preferencias_de_voz p
         join configuracoes_de_voz v on v.empresa_id = p.empresa_id and v.pessoas_escolhem_nome
        where p.empresa_id = empresa_ativa() and p.pessoa_id = $1`,
      [pessoaId],
    )
  ).rows[0];
  const nome = l?.nome?.trim();
  return nome && nome.toLowerCase() !== nomeDoAgente.trim().toLowerCase() ? nome : null;
}

/** Decisão 0147: o nome igual ao de outro agente da empresa (para ninguém confundir quem faz o quê)? */
export async function nomeDeOutroAgente(c: pg.PoolClient, nome: string): Promise<boolean> {
  return (
    ((
      await c.query(
        `select 1 from agentes where empresa_id = empresa_ativa() and papel is distinct from 'coordenador' and situacao <> 'desligado'
            and lower(trim(nome)) = lower(trim($1))`,
        [nome],
      )
    ).rowCount ?? 0) > 0
  );
}

export async function salvarPreferenciaDeVoz(
  c: pg.PoolClient,
  pessoaId: string,
  voz: VozDaConversa | undefined,
  aceitoOAviso: boolean,
  rosto?: RostoDaConversa | null,
  nomeDoCoordenador?: string | null,
): Promise<void> {
  // Sem a voz, o rosto ou o nome no pedido, fica o que estava (M12-18, decisão 0147).
  await c.query(
    `insert into preferencias_de_voz (empresa_id, pessoa_id, voz, aviso_aceito_em, rosto, nome_do_coordenador)
     values (empresa_ativa(), $1, coalesce($2, 'texto'), case when $3 then now() end, $5, $7)
     on conflict (empresa_id, pessoa_id) do update set voz = coalesce($2, preferencias_de_voz.voz),
        rosto = case when $4 then excluded.rosto else preferencias_de_voz.rosto end,
        nome_do_coordenador = case when $6 then excluded.nome_do_coordenador
                                   else preferencias_de_voz.nome_do_coordenador end,
        atualizada_em = now(),
        aviso_aceito_em = coalesce(preferencias_de_voz.aviso_aceito_em, excluded.aviso_aceito_em)`,
    [
      pessoaId,
      voz ?? null,
      aceitoOAviso,
      rosto !== undefined,
      rosto ?? null,
      nomeDoCoordenador !== undefined,
      nomeDoCoordenador?.replace(/\s+/g, " ").trim() || null,
    ],
  );
}

/** Fecha as sessões da empresa que pararam de avisar (sem sinal há mais de 2 minutos). */
async function fecharSessoesSemSinal(c: pg.PoolClient): Promise<void> {
  await c.query(
    `update sessoes_de_voz set encerrada_em = now(), motivo_do_fim = 'sem_sinal'
      where empresa_id = empresa_ativa() and encerrada_em is null
        and ultimo_sinal_em < now() - make_interval(secs => $1)`,
    [SEGUNDOS_SEM_SINAL],
  );
}

/** Uma conta pronta para abrir: com a chave aberta do cofre e a voz a pedir ao provedor. */
export interface ContaParaAbrir {
  nome: string;
  conta: ContaDaVozEmTempoReal;
  voz: string | null;
}

/**
 * O que é preciso para abrir: a principal com a chave aberta do cofre (ou o motivo de não poder) e, se houver e couber
 * no teto dela, a reserva, que só entra quando a principal falha ao abrir (decisão 0141).
 */
export async function prepararSessao(
  c: pg.PoolClient,
  empresaId: string,
  pessoaId: string,
  cofre: Cofre | null,
): Promise<
  { motivo: string } | { principal: ContaParaAbrir; reserva: ContaParaAbrir | null; instrucoes: string }
> {
  await fecharSessoesSemSinal(c);
  const pode = await podeUsar(c, pessoaId);
  if (pode.motivo !== null) return { motivo: pode.motivo };
  const abrir = async (l: LinhaDaConta, voz: string | null): Promise<ContaParaAbrir | null> => {
    const cifrada = cofre ? await chaveCifradaDaConta(c, l.id) : null;
    if (!cofre || !cifrada) return null;
    return {
      nome: l.nome,
      voz,
      conta: {
        id: l.id,
        provedor: l.provedor,
        endereco: l.endereco,
        modelo: l.modelo,
        agenteNoProvedor: l.agente_no_provedor,
        chave: await cofre.abrirChaveDeIa(c, empresaId, l.id, cifrada),
      },
    };
  };
  const principal = await abrir(pode.conta, pode.cfg.voz);
  if (!principal) return { motivo: "A chave da conta de voz em tempo real não está disponível." };
  const r = await contaDaVozEmTempoReal(c, true);
  // A voz escolhida é de um provedor; na reserva de outro provedor, vale a voz padrão dela.
  const reserva =
    r && !(await tetoDoTempoReal(c, r.id, pode.cfg.limiteMensal))
      ? await abrir(r, r.provedor === pode.conta.provedor ? pode.cfg.voz : null)
      : null;
  // Decisão 0147: a voz se apresenta pelo nome que esta pessoa usa para o coordenador.
  const instrucoes = instrucoesDaVozEmTempoReal((await minhaVoz(c, pessoaId)).nomeDoCoordenador.efetivo);
  return { principal, reserva, instrucoes };
}

/** Grava a sessão aberta (a anterior da pessoa termina) e conta o primeiro minuto. */
export async function gravarSessao(
  c: pg.PoolClient,
  d: { pessoaId: string; conta: ContaDaVozEmTempoReal; agenteNoProvedor?: string; provedor: string },
): Promise<{ id: string; iniciadaEm: Date }> {
  await c.query(
    `update sessoes_de_voz set encerrada_em = now(), motivo_do_fim = 'pessoa_encerrou'
      where empresa_id = empresa_ativa() and pessoa_id = $1 and encerrada_em is null`,
    [d.pessoaId],
  );
  if (d.agenteNoProvedor)
    await c.query(
      "update contas_de_ia set agente_no_provedor = $2 where id = $1 and empresa_id = empresa_ativa()",
      [d.conta.id, d.agenteNoProvedor],
    );
  const s = (
    await c.query<{ id: string; iniciada_em: Date }>(
      `insert into sessoes_de_voz (empresa_id, pessoa_id, conta_id, provedor, modelo, minutos)
       values (empresa_ativa(), $1, $2, $3, $4, 1) returning id, iniciada_em`,
      [d.pessoaId, d.conta.id, d.provedor, d.conta.modelo],
    )
  ).rows[0] as { id: string; iniciada_em: Date };
  await registrarMinutoDeTempoReal(c, { contaId: d.conta.id, modelo: d.conta.modelo, pessoaId: d.pessoaId });
  await avisarSePertoDoLimite(c);
  return { id: s.id, iniciadaEm: s.iniciada_em };
}

/** Aos 80% do limite do mês, um aviso aos administradores (uma vez por mês). */
async function avisarSePertoDoLimite(c: pg.PoolClient): Promise<void> {
  const cfg = await configuracaoDeVoz(c);
  if (cfg.limiteMensal === null || cfg.limiteMensal === 0) return;
  const mes = await inicioDoMes(c);
  if (cfg.avisouNoMes === mes) return;
  const { custo } = await gastoDoTempoRealNoMes(c);
  if (custo < cfg.limiteMensal * 10_000 * FRACAO_DO_AVISO_DO_LIMITE) return;
  await c.query("update configuracoes_de_voz set avisou_no_mes = $1 where empresa_id = empresa_ativa()", [
    mes,
  ]);
  const admins = await c.query<{ pessoa_id: string }>(
    "select pessoa_id from vinculos where empresa_id = empresa_ativa() and perfil = 'administrador' and situacao = 'ativo'",
  );
  const dolares = (cfg.limiteMensal / 100).toLocaleString("pt-BR", { style: "currency", currency: "USD" });
  for (const a of admins.rows)
    await criarAviso(c, {
      pessoaId: a.pessoa_id,
      tipo: "voz_em_tempo_real_perto_do_limite",
      texto: `A voz em tempo real passou de 80% do limite do mês (${dolares}). No limite, a conversa falada para e segue por escrito.`,
      link: "/agentes/voz",
    });
}

export type ResultadoDoMinuto =
  | { situacao: "nao_encontrada" }
  | { situacao: "continua" }
  | { situacao: "terminou"; motivo: string; porLimite: boolean };

/**
 * O minuto avisado pela tela: a sessão continua (e o minuto é contado), ou termina (passou dos 15 minutos, chegou ao
 * limite). Avisos em menos de 50 segundos não contam de novo.
 */
export async function contarMinuto(
  c: pg.PoolClient,
  sessaoId: string,
  pessoaId: string,
): Promise<ResultadoDoMinuto> {
  const s = (
    await c.query<{
      conta_id: string | null;
      modelo: string;
      encerrada: boolean;
      passou: boolean;
      cedo: boolean;
    }>(
      `select conta_id, modelo, encerrada_em is not null as encerrada,
              iniciada_em < now() - make_interval(mins => $3 + 1) as passou,
              ultimo_sinal_em > now() - interval '50 seconds' as cedo
         from sessoes_de_voz where id = $1 and pessoa_id = $2 and empresa_id = empresa_ativa() for update`,
      [sessaoId, pessoaId, MINUTOS_POR_SESSAO],
    )
  ).rows[0];
  if (!s) return { situacao: "nao_encontrada" };
  if (s.encerrada) return { situacao: "terminou", motivo: "A sessão já terminou.", porLimite: false };
  const encerrar = (motivo: string) =>
    c.query(
      "update sessoes_de_voz set encerrada_em = now(), motivo_do_fim = $2 where id = $1 and empresa_id = empresa_ativa()",
      [sessaoId, motivo],
    );
  if (s.passou) {
    await encerrar("terminou_o_tempo");
    return { situacao: "terminou", motivo: "A sessão passou de 15 minutos.", porLimite: false };
  }
  if (s.cedo) return { situacao: "continua" };
  const cfg = await configuracaoDeVoz(c);
  const teto = s.conta_id ? await tetoDoTempoReal(c, s.conta_id, cfg.limiteMensal) : "a conta foi apagada";
  if (teto) {
    await encerrar("limite");
    return { situacao: "terminou", motivo: teto, porLimite: true };
  }
  await c.query(
    `update sessoes_de_voz set minutos = least(minutos + 1, 1440), ultimo_sinal_em = now()
      where id = $1 and empresa_id = empresa_ativa()`,
    [sessaoId],
  );
  await registrarMinutoDeTempoReal(c, { contaId: s.conta_id, modelo: s.modelo, pessoaId });
  await avisarSePertoDoLimite(c);
  return { situacao: "continua" };
}

export async function encerrarSessao(
  c: pg.PoolClient,
  sessaoId: string,
  pessoaId: string,
  motivo: string,
): Promise<boolean> {
  const r = await c.query(
    `update sessoes_de_voz set encerrada_em = coalesce(encerrada_em, now()), motivo_do_fim = coalesce(motivo_do_fim, $3)
      where id = $1 and pessoa_id = $2 and empresa_id = empresa_ativa()`,
    [sessaoId, pessoaId, motivo],
  );
  return (r.rowCount ?? 0) > 0;
}
