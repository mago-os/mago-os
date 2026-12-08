import { CRITERIOS_PADRAO } from "@mago-os/contratos";
import type pg from "pg";

/** M9-12: os critérios padrão de qualificação num funil novo (a pessoa ajusta depois). Num arquivo próprio, sem ciclo. */
export async function inserirCriteriosPadrao(c: pg.PoolClient, funilId: string): Promise<void> {
  await c.query(
    `insert into criterios_de_qualificacao (empresa_id, funil_id, ordem, nome, pergunta, pontos)
     select empresa_ativa(), $1, x.ordem - 1, x.nome, x.pergunta, x.pontos
       from unnest($2::text[], $3::text[], $4::int[]) with ordinality as x(nome, pergunta, pontos, ordem)`,
    [
      funilId,
      CRITERIOS_PADRAO.map((k) => k.nome),
      CRITERIOS_PADRAO.map((k) => k.pergunta),
      CRITERIOS_PADRAO.map((k) => k.pontos),
    ],
  );
}
