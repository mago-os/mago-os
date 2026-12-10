/**
 * "Sugerir critérios" (M9-12, decisão 0079): a IA do coordenador da empresa propõe os critérios de qualificação de um
 * funil a partir do nome e das etapas dele, do perfil de cliente ideal, do catálogo e do objetivo que a pessoa escreve.
 * A resposta só aparece na tela para a pessoa revisar; nada é salvo aqui. O custo entra no gasto do coordenador, com os
 * tetos dele.
 */
import { MAXIMO_DE_CRITERIOS, PONTOS_DOS_CRITERIOS } from "@mago-os/contratos";
import { type OpcoesDaSugestao, sugerirPeloCoordenador } from "./ia-do-coordenador.ts";
import { RecusaDeVendas } from "./recusa.ts";

export type { OpcoesDaSugestao } from "./ia-do-coordenador.ts";

export interface CriterioSugerido {
  nome: string;
  pergunta: string;
  pontos: number;
}

const FERRAMENTA = {
  nome: "propor_criterios",
  descricao: "Propõe os critérios de qualificação do funil, do mais importante para o menos importante.",
  entrada: {
    type: "object",
    additionalProperties: false,
    required: ["criterios"],
    properties: {
      criterios: {
        type: "array",
        minItems: 3,
        maxItems: MAXIMO_DE_CRITERIOS,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["nome", "pergunta", "pontos"],
          properties: {
            nome: { type: "string", maxLength: 80, description: "Nome curto, ex.: Orçamento." },
            pergunta: {
              type: "string",
              maxLength: 300,
              description:
                "Pergunta de sim ou não que o agente precisa responder, ex.: o orçamento chega a R$ 3.000?",
            },
            pontos: { type: "integer", minimum: 1, maximum: 100 },
          },
        },
      },
    },
  },
};

/** Ajusta a proposta da IA: nomes únicos, até 12 critérios, e os pontos refeitos para somar 100. */
export function ajustarCriterios(brutos: unknown): CriterioSugerido[] {
  const lista = Array.isArray(brutos) ? brutos : [];
  const vistos = new Set<string>();
  const limpos: CriterioSugerido[] = [];
  for (const x of lista) {
    const k = x as Partial<CriterioSugerido>;
    const nome = String(k.nome ?? "")
      .trim()
      .slice(0, 80);
    const pergunta = String(k.pergunta ?? "")
      .trim()
      .slice(0, 300);
    const pontos = Number(k.pontos);
    if (!nome || !pergunta || !Number.isFinite(pontos) || pontos <= 0 || vistos.has(nome.toLowerCase()))
      continue;
    vistos.add(nome.toLowerCase());
    limpos.push({ nome, pergunta, pontos });
    if (limpos.length === MAXIMO_DE_CRITERIOS) break;
  }
  if (limpos.length === 0) return [];
  // Pontos proporcionais, com o resto distribuído aos maiores restos (soma exata de 100; cada um com pelo menos 1).
  const soma = limpos.reduce((s, k) => s + k.pontos, 0);
  const brutosPontos = limpos.map((k) => (k.pontos / soma) * PONTOS_DOS_CRITERIOS);
  const inteiros = brutosPontos.map((p) => Math.max(1, Math.floor(p)));
  let falta = PONTOS_DOS_CRITERIOS - inteiros.reduce((s, p) => s + p, 0);
  const ordem = brutosPontos
    .map((p, i) => ({ i, resto: p - Math.floor(p) }))
    .sort((a, b) => b.resto - a.resto);
  for (let j = 0; falta > 0; j = (j + 1) % ordem.length, falta--) {
    const i = ordem[j]?.i ?? 0;
    inteiros[i] = (inteiros[i] ?? 0) + 1;
  }
  for (let j = inteiros.length - 1; falta < 0; j = (j - 1 + inteiros.length) % inteiros.length)
    if ((inteiros[j] ?? 0) > 1) {
      inteiros[j] = (inteiros[j] ?? 0) - 1;
      falta++;
    }
  return limpos.map((k, i) => ({ ...k, pontos: inteiros[i] ?? 1 }));
}

export async function sugerirCriterios(
  o: OpcoesDaSugestao,
  empresaId: string,
  pessoaId: string,
  funilId: string,
  objetivo: string | null,
): Promise<CriterioSugerido[]> {
  const entrada = await sugerirPeloCoordenador(
    o,
    empresaId,
    pessoaId,
    async (c) => {
      const f = await c.query<{ nome: string; etapas: string[] }>(
        `select f.nome, array(select e.nome from etapas_de_funil e where e.funil_id = f.id and e.empresa_id = f.empresa_id
                                order by e.ordem) as etapas
           from funis f where f.id = $1 and f.empresa_id = empresa_ativa()`,
        [funilId],
      );
      const funil = f.rows[0];
      if (!funil) throw new RecusaDeVendas("Funil não encontrado.");
      return funil;
    },
    (funil, empresa) => ({
      sistema: `Você ajuda uma empresa a qualificar leads de vendas. Proponha de 4 a 8 critérios de qualificação para o funil, cada um com
um nome curto, uma pergunta de sim ou não que um agente de atendimento consegue responder conversando com o cliente, e os pontos
(os mais importantes valem mais; o total é 100). Use o perfil de cliente ideal, o catálogo e o objetivo quando houver. Em português
do Brasil, sem travessão. Responda só com a ferramenta propor_criterios.`,
      ferramenta: FERRAMENTA,
      texto: `Os dados da empresa:\n${JSON.stringify({
        funil: { nome: funil.nome, etapas: funil.etapas },
        ...empresa,
        ...(objetivo?.trim() ? { objetivo: objetivo.trim() } : {}),
      })}`,
      maximoDeTokens: 1500,
    }),
  );
  const criterios = ajustarCriterios((entrada as { criterios?: unknown } | undefined)?.criterios);
  if (criterios.length === 0) throw new RecusaDeVendas("A IA não devolveu uma sugestão. Tente de novo.");
  return criterios;
}
