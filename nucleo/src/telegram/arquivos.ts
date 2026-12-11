/**
 * Arquivos mandados pelo Telegram (M5-03, decisão 0034), na verificação a cada minuto. Desde a M10-09 eles ficam na
 * caixa única de arquivos recebidos (decisão 0092): o que passou das 24 horas sem uso vence, e o anexo que o
 * antivírus bloqueou é avisado no Telegram de quem mandou, uma vez só (só os que vieram pelo Telegram).
 */
import { respostaDeArquivoBloqueado } from "@mago-os/contratos";
import { vencerArquivosRecebidos } from "../anexos/caixa.ts";
import { comEmpresa } from "../empresa.ts";
import type { OpcoesDoTelegram } from "./servico.ts";

export async function cuidarDosArquivosDoTelegram(
  o: Pick<OpcoesDoTelegram, "poolApp" | "carteiro" | "log">,
  empresaId: string,
): Promise<{ vencidos: number; avisados: number }> {
  const { vencidos, bloqueados } = await comEmpresa(o.poolApp, empresaId, async (c) => {
    const vencidos = await vencerArquivosRecebidos(c);
    // O antivírus já decidiu: os limpos só ficam conferidos; os bloqueados, conferidos e avisados. Marca antes de
    // mandar: um aviso que não chegar não é repetido a cada minuto (o anexo bloqueado já está no app).
    const b = await c.query<{ nome: string; chat_id: string | null; bloqueado: boolean }>(
      `update arquivos_recebidos a set antivirus_conferido_em = now()
         from anexos x
         left join vinculos_do_telegram t on t.empresa_id = x.empresa_id and t.pessoa_id = x.enviado_por_pessoa_id
        where a.empresa_id = empresa_ativa() and x.empresa_id = a.empresa_id and x.id = a.anexo_id
          and a.canal = 'telegram' and a.situacao = 'anexado' and a.antivirus_conferido_em is null
          and x.situacao in ('bloqueado', 'disponivel')
       returning a.nome, t.chat_id, x.situacao = 'bloqueado' as bloqueado`,
    );
    return { vencidos, bloqueados: b.rows.filter((x) => x.bloqueado) };
  });
  let avisados = 0;
  for (const b of bloqueados) {
    if (!b.chat_id) continue;
    await o.carteiro
      .enviar(Number(b.chat_id), respostaDeArquivoBloqueado(b.nome))
      .then(() => {
        avisados++;
      })
      .catch((erro) => o.log.warn({ erro }, "Telegram: aviso de arquivo bloqueado não foi enviado"));
  }
  return { vencidos, avisados };
}
