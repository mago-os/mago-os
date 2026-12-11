/**
 * Caixa única de arquivos recebidos (M10-09, decisão 0092): o arquivo que a pessoa da equipe manda por um canal
 * (Telegram, WhatsApp ou o chat do app) espera um uso por até 24 horas. Só quem mandou usa, uma vez: vira anexo de
 * uma tarefa (anexar_arquivo) ou o comprovante de um pedido de reembolso (pedir_reembolso). O antivírus confere o
 * arquivo antes do uso, e o comprovante tem o tipo real conferido pelos primeiros bytes.
 *
 * O Telegram guarda só o número do arquivo e baixa na hora de usar. O WhatsApp (o endereço da mídia vence em
 * minutos) e o app guardam o arquivo no depósito, apagado quando vence ou depois de usado.
 */
import { type Static, Type } from "typebox";
import { DataHora, Id, OuNulo } from "../comum.ts";

/** Por onde o arquivo chegou. */
export const CANAIS_DO_ARQUIVO_RECEBIDO = ["telegram", "whatsapp", "app"] as const;
export const CanalDoArquivoRecebido = Type.Enum(CANAIS_DO_ARQUIVO_RECEBIDO, {
  description: "telegram, whatsapp ou app.",
});
export type CanalDoArquivoRecebido = Static<typeof CanalDoArquivoRecebido>;

/** O arquivo espera o uso por até 24 horas; depois, vence (o guardado é apagado do depósito). */
export const HORAS_PARA_USAR_O_ARQUIVO_RECEBIDO = 24;

/** O limite da caixa é o dos anexos (o Telegram, sozinho, para em 20 MB). */
export const TAMANHO_MAXIMO_DO_ARQUIVO_RECEBIDO = 25 * 1024 * 1024;

/**
 * esperando: recebido, sem uso; anexado: virou anexo (o antivírus confere); usado: virou o comprovante de um pedido
 * de reembolso; vencido: passou das 24 horas.
 */
export const SITUACOES_DO_ARQUIVO_RECEBIDO = ["esperando", "anexado", "usado", "vencido"] as const;

/** O arquivo recebido, como o agente e a tela veem (sem o número no canal nem o caminho no depósito). */
export const ArquivoRecebido = Type.Object(
  {
    id: Id,
    canal: CanalDoArquivoRecebido,
    nome: Type.String({ minLength: 1, maxLength: 200 }),
    tipo: Type.String({ pattern: "^[a-z0-9.+-]+/[a-z0-9.+-]+$", maxLength: 120 }),
    tamanho: OuNulo(Type.Integer({ minimum: 0, maximum: TAMANHO_MAXIMO_DO_ARQUIVO_RECEBIDO })),
    situacao: Type.Enum(SITUACOES_DO_ARQUIVO_RECEBIDO),
    /** O anexo que ele virou, quando anexado. */
    anexoId: OuNulo(Id),
    recebidoEm: DataHora,
    venceEm: DataHora,
  },
  { additionalProperties: false, description: "Arquivo recebido por um canal, esperando um uso." },
);
export type ArquivoRecebido = Static<typeof ArquivoRecebido>;

/** O nome do canal numa frase ("pelo Telegram", "pelo WhatsApp", "pelo chat do app"). */
export const PELO_CANAL_DO_ARQUIVO: Record<CanalDoArquivoRecebido, string> = {
  telegram: "pelo Telegram",
  whatsapp: "pelo WhatsApp",
  app: "pelo chat do app",
};

/** Como a mensagem com o arquivo chega ao agente: só os dados do arquivo, nunca o conteúdo. */
export const textoDoArquivoParaOAgente = (
  a: { id: string; nome: string; tipo: string; tamanho: number | null },
  canal: CanalDoArquivoRecebido = "telegram",
) =>
  `[Arquivo recebido ${PELO_CANAL_DO_ARQUIVO[canal]}, esperando uma tarefa: ${a.nome} (${a.tipo}${a.tamanho === null ? "" : `, ${Math.max(1, Math.round(a.tamanho / 1024))} KB`}), id ${a.id}]`;

/**
 * O arquivo dentro do texto de uma mensagem da pessoa (como textoDoArquivoParaOAgente escreveu): a tela mostra o
 * arquivo à parte, sem o id. Nulo: a mensagem não tem arquivo.
 */
export function arquivoNoTextoDaMensagem(
  texto: string,
): { legenda: string; pelo: string; nome: string; detalhes: string } | null {
  const m =
    /^([\s\S]*?)\s*\[Arquivo recebido (pelo [^,\]]+), esperando uma tarefa: (.+) \(([^()]*)\), id [0-9a-f-]{36}\]$/.exec(
      texto.trim(),
    );
  if (!m) return null;
  return {
    legenda: (m[1] ?? "").trim(),
    pelo: m[2] as string,
    nome: m[3] as string,
    detalhes: m[4] as string,
  };
}
