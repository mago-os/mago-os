/**
 * "Criar cadência com IA" (M9-15, decisão 0082): a pessoa escreve o objetivo e, se quiser, escolhe o funil; a IA do
 * coordenador propõe a cadência inteira (o nome, os passos, as esperas e o que cada passo diz) a partir do funil, do
 * perfil de cliente ideal e do catálogo. A proposta abre no editor para a pessoa revisar e salvar; nada é salvo aqui.
 */
import {
  conferirPedidoDeCadencia,
  ESPERA_MAXIMA_DO_PASSO,
  ESPERA_MINIMA_ENTRE_PASSOS,
  MAXIMO_DE_PASSOS,
  type PassoDaCadencia,
  type PedidoDeSugestaoDeCadencia,
  type SugestaoDeCadencia,
} from "@mago-os/contratos";
import { type OpcoesDaSugestao, sugerirPeloCoordenador } from "./ia-do-coordenador.ts";
import { RecusaDeVendas } from "./recusa.ts";

const FERRAMENTA = {
  nome: "propor_cadencia",
  descricao: "Propõe a cadência de follow-up inteira: o nome e os passos, em ordem.",
  entrada: {
    type: "object",
    additionalProperties: false,
    required: ["nome", "passos"],
    properties: {
      nome: { type: "string", maxLength: 80, description: "Nome curto, ex.: Orçamento sem resposta." },
      passos: {
        type: "array",
        minItems: 2,
        maxItems: MAXIMO_DE_PASSOS,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["esperaEmMinutos", "modo", "texto"],
          properties: {
            esperaEmMinutos: {
              type: "integer",
              minimum: 0,
              maximum: ESPERA_MAXIMA_DO_PASSO,
              description: `Minutos depois do passo anterior (no primeiro, depois de entrar na cadência). 1 hora = 60, 1 dia = 1440. Do segundo passo em diante, pelo menos ${ESPERA_MINIMA_ENTRE_PASSOS}.`,
            },
            modo: {
              type: "string",
              enum: ["texto", "agente"],
              description:
                "texto: a mensagem sai como está escrita (serve para qualquer cliente); agente: o agente da conversa escreve na hora, com o contexto da conversa, seguindo o texto como orientação.",
            },
            texto: {
              type: "string",
              maxLength: 2000,
              description: "A mensagem (modo texto) ou a orientação ao agente (modo agente).",
            },
          },
        },
      },
    },
  },
};

/** Ajusta a proposta da IA às regras do contrato: até 10 passos com texto e as esperas mínima e máxima. */
export function ajustarCadencia(bruta: unknown): SugestaoDeCadencia | null {
  const b = (bruta ?? {}) as { nome?: unknown; passos?: unknown };
  const passos: PassoDaCadencia[] = [];
  for (const x of Array.isArray(b.passos) ? b.passos : []) {
    const p = x as Partial<Record<keyof PassoDaCadencia, unknown>>;
    const texto = String(p.texto ?? "")
      .trim()
      .slice(0, 2000);
    if (!texto || (p.modo !== "texto" && p.modo !== "agente")) continue;
    const espera = Math.round(Number(p.esperaEmMinutos));
    const minima = passos.length === 0 ? 0 : ESPERA_MINIMA_ENTRE_PASSOS;
    passos.push({
      esperaEmMinutos: Math.min(
        ESPERA_MAXIMA_DO_PASSO,
        Math.max(minima, Number.isFinite(espera) ? espera : minima),
      ),
      modo: p.modo,
      texto,
    });
    if (passos.length === MAXIMO_DE_PASSOS) break;
  }
  const nome =
    String(b.nome ?? "")
      .trim()
      .slice(0, 80) || "Cadência sugerida";
  const r = conferirPedidoDeCadencia({ nome, passos });
  return r.ok ? { nome: r.valor.nome, passos: r.valor.passos } : null;
}

export async function sugerirCadencia(
  o: OpcoesDaSugestao,
  empresaId: string,
  pessoaId: string,
  p: PedidoDeSugestaoDeCadencia,
): Promise<SugestaoDeCadencia> {
  const entrada = await sugerirPeloCoordenador(
    o,
    empresaId,
    pessoaId,
    async (c) => {
      if (!p.funilId) return null;
      const f = await c.query<{ nome: string; etapas: string[] }>(
        `select f.nome, array(select e.nome from etapas_de_funil e where e.funil_id = f.id and e.empresa_id = f.empresa_id
                                order by e.ordem) as etapas
           from funis f where f.id = $1 and f.empresa_id = empresa_ativa()`,
        [p.funilId],
      );
      const funil = f.rows[0];
      if (!funil) throw new RecusaDeVendas("Funil não encontrado.");
      return funil;
    },
    (funil, empresa) => ({
      sistema: `Você ajuda uma empresa a fazer o follow-up de vendas pelo WhatsApp. Proponha uma cadência de 3 a 6 passos para o objetivo:
mensagens curtas e cordiais, uma pergunta por mensagem, sem pressão, cada passo trazendo algo novo (uma dúvida comum, um benefício,
um caso, uma facilidade), e o último se despedindo com a porta aberta. Use o modo agente nos passos que dependem do que foi conversado
e o modo texto nos que servem para qualquer cliente. Esperas crescentes, como 2 horas, 1 dia, 3 dias e 7 dias. O sistema já respeita
o horário de silêncio e o limite de mensagens por semana da empresa, e para a cadência quando o cliente responde. Use o funil, o
perfil de cliente ideal e o catálogo quando houver. Em português do Brasil, sem travessão. Responda só com a ferramenta
propor_cadencia.`,
      ferramenta: FERRAMENTA,
      texto: `O objetivo da cadência: ${p.objetivo.trim()}\nOs dados da empresa:\n${JSON.stringify({
        ...(funil ? { funil: { nome: funil.nome, etapas: funil.etapas } } : {}),
        ...empresa,
      })}`,
      maximoDeTokens: 3000,
    }),
  );
  const sugestao = ajustarCadencia(entrada);
  if (!sugestao) throw new RecusaDeVendas("A IA não devolveu uma sugestão. Tente de novo.");
  return sugestao;
}
