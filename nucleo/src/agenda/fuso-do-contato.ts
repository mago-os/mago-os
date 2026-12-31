/**
 * O fuso e o horário comercial do contato (M13-04, decisão 0155, pergunta A). Quem ajustou na ficha vale; sem isso, o
 * fuso é estimado pelo telefone principal (o DDI e, no Brasil, o DDD) ou, sem telefone, é o da empresa, e o horário
 * comercial é de segunda a sexta, das 9h às 18h.
 */
import { HORARIO_COMERCIAL_PADRAO, type HorarioDeAtendimento } from "@mago-os/contratos";
import type pg from "pg";

/** Os DDDs do Brasil fora do horário de Brasília. Os outros ficam em America/Sao_Paulo. */
const FUSOS_DOS_DDDS: Record<string, string> = {
  "68": "America/Rio_Branco",
  "92": "America/Manaus",
  "97": "America/Manaus",
  "95": "America/Boa_Vista",
  "69": "America/Porto_Velho",
  "65": "America/Cuiaba",
  "66": "America/Cuiaba",
  "67": "America/Campo_Grande",
};

/** O fuso principal de cada país pelo DDI (os mais comuns; os outros caem no fuso da empresa). */
const FUSOS_DOS_DDIS: Record<string, string> = {
  "1": "America/New_York",
  "27": "Africa/Johannesburg",
  "31": "Europe/Amsterdam",
  "32": "Europe/Brussels",
  "33": "Europe/Paris",
  "34": "Europe/Madrid",
  "39": "Europe/Rome",
  "41": "Europe/Zurich",
  "44": "Europe/London",
  "49": "Europe/Berlin",
  "51": "America/Lima",
  "52": "America/Mexico_City",
  "54": "America/Argentina/Buenos_Aires",
  "56": "America/Santiago",
  "57": "America/Bogota",
  "58": "America/Caracas",
  "61": "Australia/Sydney",
  "81": "Asia/Tokyo",
  "86": "Asia/Shanghai",
  "91": "Asia/Kolkata",
  "244": "Africa/Luanda",
  "258": "Africa/Maputo",
  "351": "Europe/Lisbon",
  "353": "Europe/Dublin",
  "591": "America/La_Paz",
  "593": "America/Guayaquil",
  "595": "America/Asuncion",
  "598": "America/Montevideo",
};

/** O fuso estimado pelo telefone (nulo: não deu para estimar). Sem DDI e com 10 ou 11 dígitos, é do Brasil. */
export function fusoPeloTelefone(telefone: string | null | undefined): string | null {
  if (!telefone) return null;
  const temMais = telefone.trim().startsWith("+");
  const digitos = telefone.replace(/\D/g, "");
  const brasil = (ddd: string) => FUSOS_DOS_DDDS[ddd] ?? "America/Sao_Paulo";
  if (!temMais && /^[1-9][0-9]{9,10}$/.test(digitos)) return brasil(digitos.slice(0, 2));
  if (/^55[1-9][0-9]{9,10}$/.test(digitos)) return brasil(digitos.slice(2, 4));
  for (const n of [3, 2, 1]) {
    const fuso = FUSOS_DOS_DDIS[digitos.slice(0, n)];
    if (fuso) return fuso;
  }
  return null;
}

export interface HorarioDoContato {
  contatoId: string;
  nome: string;
  fuso: string;
  horario: HorarioDeAtendimento;
  /** O fuso ou o horário ainda são estimados. */
  estimado: boolean;
}

/** O fuso e o horário comercial de cada contato (na ordem pedida; os que não existem ficam de fora). */
export async function horariosDosContatos(c: pg.PoolClient, ids: string[]): Promise<HorarioDoContato[]> {
  if (ids.length === 0) return [];
  const r = await c.query<{
    id: string;
    nome: string;
    fuso: string | null;
    horario_comercial: HorarioDeAtendimento | null;
    telefone: string | null;
    fuso_da_empresa: string | null;
  }>(
    `select k.id, k.nome, k.fuso, k.horario_comercial,
            (select i.valor from identificadores_de_contato i
              where i.empresa_id = k.empresa_id and i.contato_id = k.id and i.tipo = 'telefone'
              order by i.principal desc, i.ordem limit 1) as telefone,
            (select e.fuso_horario from empresas e where e.id = empresa_ativa()) as fuso_da_empresa
       from contatos k where k.empresa_id = empresa_ativa() and k.id = any($1::uuid[])`,
    [ids],
  );
  const porId = new Map(r.rows.map((l) => [l.id, l]));
  return ids.flatMap((id) => {
    const l = porId.get(id);
    if (!l) return [];
    return [
      {
        contatoId: l.id,
        nome: l.nome,
        fuso: l.fuso ?? fusoPeloTelefone(l.telefone) ?? l.fuso_da_empresa ?? "America/Sao_Paulo",
        horario: l.horario_comercial ?? HORARIO_COMERCIAL_PADRAO,
        estimado: l.fuso === null || l.horario_comercial === null,
      },
    ];
  });
}
