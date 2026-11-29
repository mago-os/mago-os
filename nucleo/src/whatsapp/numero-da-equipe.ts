/**
 * O número de equipe da empresa (M8-13, decisão 0062): o número de WhatsApp dela (pela Evolution) com a finalidade
 * "equipe" ou "clientes e equipe". Por ele, cada pessoa vinculada recebe os avisos, as aprovações e fala com o
 * coordenador, como pelo número do Mago OS (M8-09), mas sem janela de 24 horas nem modelo, e com o custo da empresa.
 *
 * Num número de clientes e equipe, a mensagem de um celular vinculado (ou um código de vínculo) vai para a equipe; a de
 * qualquer outra pessoa segue para a caixa de clientes. Num número só de equipe, quem não é da equipe recebe a resposta
 * fixa e nada é gravado.
 */
import { type MensagemQueChegou, RESPOSTAS_DO_WHATSAPP, reservaDaEnquete } from "@mago-os/contratos";
import type pg from "pg";
import { nomeDaInstancia } from "../conversas/evolution.ts";
import { comEmpresa } from "../empresa.ts";
import { type CarteiroDaEquipe, carteiroDaEvolution, type EnvioPelaEvolution } from "./carteiro.ts";
import { type OpcoesDoWhatsapp, tratarMensagemDaEquipe } from "./servico.ts";

export interface NumeroDaEquipe {
  canalId: string;
  /** O número conectado (só dígitos); nulo: ainda não conectado. */
  numero: string | null;
  conectado: boolean;
  finalidade: "equipe" | "clientes_e_equipe";
}

/** O número de equipe da empresa (só um por empresa), ou nulo. Roda na transação da empresa. */
export async function numeroDaEquipe(c: pg.PoolClient): Promise<NumeroDaEquipe | null> {
  const r = await c.query<{
    id: string;
    identificador: string | null;
    situacao: string;
    finalidade: "equipe" | "clientes_e_equipe";
  }>(
    `select id, identificador, situacao, finalidade from canais_de_contato
      where empresa_id = empresa_ativa() and finalidade <> 'clientes' and provedor = 'evolution' limit 1`,
  );
  const l = r.rows[0];
  if (!l) return null;
  return {
    canalId: l.id,
    numero: l.identificador ? l.identificador.replace(/\D/g, "") : null,
    conectado: l.situacao === "conectado",
    finalidade: l.finalidade,
  };
}

/** O carteiro pela Evolution do número de equipe (conectado) da empresa; nulo se o canal não é mais o da equipe. */
export async function carteiroDoNumeroDaEquipe(
  poolApp: pg.Pool,
  cliente: EnvioPelaEvolution,
  empresaId: string,
  canalId: string,
): Promise<CarteiroDaEquipe | null> {
  const ok = await comEmpresa(poolApp, empresaId, async (c) => {
    const r = await c.query(
      `select 1 from canais_de_contato where id = $1 and empresa_id = empresa_ativa() and provedor = 'evolution'
          and situacao = 'conectado' and finalidade <> 'clientes'`,
      [canalId],
    );
    return (r.rowCount ?? 0) > 0;
  });
  if (!ok) return null;
  return carteiroDaEvolution(
    cliente,
    nomeDaInstancia(empresaId, canalId),
    RESPOSTAS_DO_WHATSAPP.perguntaDaEnquete,
    reservaDaEnquete,
  );
}

/** O voto numa enquete, já decifrado pela Evolution (pollUpdateMessage.vote.selectedOptions); ou nulo. */
export function votoDaEnquete(data: unknown): { enqueteId: string; opcao: string } | null {
  const d = (data ?? {}) as { message?: Record<string, unknown> };
  const p = (d.message?.pollUpdateMessage ?? null) as {
    pollCreationMessageKey?: { id?: unknown };
    vote?: { selectedOptions?: unknown };
  } | null;
  const id = p?.pollCreationMessageKey?.id;
  const opcoes = p?.vote?.selectedOptions;
  const opcao = Array.isArray(opcoes) ? opcoes.find((o) => typeof o === "string") : undefined;
  if (typeof id !== "string" || !id || id.length > 200 || typeof opcao !== "string") return null;
  return { enqueteId: id, opcao: opcao.slice(0, 100) };
}

/**
 * A mensagem que chegou num número da empresa pela Evolution (antes da caixa de clientes). Verdadeiro: era da equipe
 * (ou o número é só de equipe) e já foi tratada; falso: segue para a caixa de clientes.
 */
export async function receberDaEquipeNaEvolution(
  o: OpcoesDoWhatsapp,
  cliente: EnvioPelaEvolution,
  quem: { empresaId: string; canalId: string },
  instancia: string,
  data: unknown,
  mensagem: Omit<MensagemQueChegou, "canalId">,
): Promise<boolean> {
  const finalidade = await comEmpresa(o.poolApp, quem.empresaId, async (c) => {
    const r = await c.query<{ finalidade: string }>(
      "select finalidade from canais_de_contato where id = $1 and empresa_id = empresa_ativa() and provedor = 'evolution'",
      [quem.canalId],
    );
    return r.rows[0]?.finalidade ?? "clientes";
  });
  if (finalidade === "clientes") return false;
  const carteiro = carteiroDaEvolution(
    cliente,
    instancia,
    RESPOSTAS_DO_WHATSAPP.perguntaDaEnquete,
    reservaDaEnquete,
  );
  const voto = votoDaEnquete(data);
  // O identificador vem no formato internacional (+55...); o vínculo guarda só os dígitos (ou o lid:...).
  const numero = mensagem.identificador.replace(/^\+/, "");
  const tratada = await tratarMensagemDaEquipe(o, quem, carteiro, {
    id: mensagem.idNoProvedor ?? `${mensagem.identificador}:${Date.now()}`,
    numero,
    nome: mensagem.nomeDoPerfil ?? "Sem nome",
    texto: mensagem.texto ?? "",
    botao: null,
    voto,
    soTexto: mensagem.tipo === "texto" || voto !== null,
  });
  if (tratada) return true;
  if (finalidade !== "equipe") return false;
  // Só de equipe: quem não é da equipe recebe a resposta fixa, e nada é gravado.
  if (!voto)
    await carteiro
      .enviarTexto(numero, RESPOSTAS_DO_WHATSAPP.soEquipe)
      .catch((erro: unknown) =>
        o.log.warn({ erro: (erro as Error).message }, "WhatsApp: a resposta do número só de equipe não foi"),
      );
  return true;
}
