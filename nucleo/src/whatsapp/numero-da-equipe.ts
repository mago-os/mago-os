/**
 * O número de equipe da empresa (M8-13, decisão 0062): o número de WhatsApp dela (pela Evolution) com a finalidade
 * "equipe" ou "clientes e equipe". Por ele, cada pessoa vinculada recebe os avisos, as aprovações (por "1" ou "2") e fala com o
 * coordenador, como pelo número do Mago OS (M8-09), mas sem janela de 24 horas nem modelo, e com o custo da empresa.
 *
 * Num número de clientes e equipe, a mensagem de um celular vinculado (ou um código de vínculo) vai para a equipe; a de
 * qualquer outra pessoa segue para a caixa de clientes. Num número só de equipe, quem não é da equipe recebe a resposta
 * fixa e nada é gravado.
 *
 * A foto e o documento de quem é da equipe (M10-10) são baixados da Evolution na hora, com a mensagem como chegou no
 * aviso (a Evolution não guarda as mensagens no banco dela), e esperam o uso na caixa única de arquivos recebidos.
 */
import { type MensagemQueChegou, RESPOSTAS_DO_WHATSAPP, respostaNumerada } from "@mago-os/contratos";
import type pg from "pg";
import { mensagemComArquivo } from "../conversas/envio.ts";
import { type ClienteDaEvolution, nomeDaInstancia } from "../conversas/evolution.ts";
import { comEmpresa } from "../empresa.ts";
import { type CarteiroDaEquipe, carteiroDaEvolution, type EnvioPelaEvolution } from "./carteiro.ts";
import {
  type ArquivoDoWhatsapp,
  type OpcoesDoWhatsapp,
  reconhecerWhatsapp,
  tratarMensagemDaEquipe,
} from "./servico.ts";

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
  return carteiroDaEvolution(cliente, nomeDaInstancia(empresaId, canalId), respostaNumerada);
}

/**
 * Um voto numa enquete (pollUpdateMessage). A Evolution só o decifra se guardar as mensagens no banco dela, o que fica
 * desligado de propósito; então o voto não diz a escolha, e quem é da equipe recebe a instrução do "1" ou "2".
 */
export function eVotoDeEnquete(data: unknown): boolean {
  const d = (data ?? {}) as { message?: Record<string, unknown> };
  return !!d.message?.pollUpdateMessage;
}

/** A foto ou o documento da mensagem (M10-10), baixado da Evolution só quando a pessoa é da equipe; ou nulo. */
function arquivoDaEvolution(
  cliente: Pick<ClienteDaEvolution, "baixarArquivo">,
  instancia: string,
  data: unknown,
  mensagem: Omit<MensagemQueChegou, "canalId">,
  arquivo: { nome: string; mime: string | null } | null,
): ArquivoDoWhatsapp | null {
  const tipoDaMensagem = mensagem.tipo === "foto" || mensagem.tipo === "documento" ? mensagem.tipo : null;
  const original = mensagemComArquivo(data);
  if (!tipoDaMensagem || !arquivo || !original) return null;
  return {
    tipoDaMensagem,
    nome: tipoDaMensagem === "documento" ? arquivo.nome : null,
    tipo: arquivo.mime,
    async baixar(limite) {
      const b = await cliente.baixarArquivo(instancia, original);
      if (!b) return null;
      // O base64 tem 4 letras para cada 3 bytes: o que passa do limite nem é decodificado.
      if (Math.floor((b.base64.length * 3) / 4) > limite + 2) return "grande";
      const dados = Buffer.from(b.base64, "base64");
      return dados.length > limite ? "grande" : { dados, tipo: b.mime };
    },
  };
}

/**
 * A mensagem que chegou num número da empresa pela Evolution (antes da caixa de clientes). Verdadeiro: era da equipe
 * (ou o número é só de equipe) e já foi tratada; falso: segue para a caixa de clientes.
 */
export async function receberDaEquipeNaEvolution(
  o: OpcoesDoWhatsapp,
  cliente: EnvioPelaEvolution & Pick<ClienteDaEvolution, "baixarArquivo">,
  quem: { empresaId: string; canalId: string },
  instancia: string,
  data: unknown,
  mensagem: Omit<MensagemQueChegou, "canalId">,
  arquivo: { nome: string; mime: string | null } | null = null,
): Promise<boolean> {
  const finalidade = await comEmpresa(o.poolApp, quem.empresaId, async (c) => {
    const r = await c.query<{ finalidade: string }>(
      "select finalidade from canais_de_contato where id = $1 and empresa_id = empresa_ativa() and provedor = 'evolution'",
      [quem.canalId],
    );
    return r.rows[0]?.finalidade ?? "clientes";
  });
  if (finalidade === "clientes") return false;
  const carteiro = carteiroDaEvolution(cliente, instancia, respostaNumerada);
  // O identificador vem no formato internacional (+55...); o vínculo guarda só os dígitos (ou o lid:...).
  const numero = mensagem.identificador.replace(/^\+/, "");
  const voto = eVotoDeEnquete(data);
  if (voto) {
    // O voto numa enquete (de um pedido antigo): para quem é da equipe, a instrução do "1" ou "2".
    if (!(await reconhecerWhatsapp(o.poolApp, numero, quem.canalId))) return finalidade === "equipe";
    await carteiro
      .enviarTexto(numero, RESPOSTAS_DO_WHATSAPP.respondaUmOuDois)
      .catch((erro: unknown) =>
        o.log.warn({ erro: (erro as Error).message }, "WhatsApp: a instrução do 1 ou 2 não foi"),
      );
    return true;
  }
  const tratada = await tratarMensagemDaEquipe(o, quem, carteiro, {
    id: mensagem.idNoProvedor ?? `${mensagem.identificador}:${Date.now()}`,
    numero,
    nome: mensagem.nomeDoPerfil ?? "Sem nome",
    texto: mensagem.texto ?? "",
    botao: null,
    soTexto: mensagem.tipo === "texto",
    arquivo: arquivoDaEvolution(cliente, instancia, data, mensagem, arquivo),
  });
  if (tratada) return true;
  if (finalidade !== "equipe") return false;
  // Só de equipe: quem não é da equipe recebe a resposta fixa, e nada é gravado.
  await carteiro
    .enviarTexto(numero, RESPOSTAS_DO_WHATSAPP.soEquipe)
    .catch((erro: unknown) =>
      o.log.warn({ erro: (erro as Error).message }, "WhatsApp: a resposta do número só de equipe não foi"),
    );
  return true;
}
