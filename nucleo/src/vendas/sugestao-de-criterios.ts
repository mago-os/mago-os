/**
 * "Sugerir critérios" (M9-12, decisão 0079): a IA do coordenador da empresa propõe os critérios de qualificação de um
 * funil a partir do nome e das etapas dele, do perfil de cliente ideal, do catálogo e do objetivo que a pessoa escreve.
 * A resposta só aparece na tela para a pessoa revisar; nada é salvo aqui. O custo entra no gasto do coordenador, com os
 * tetos dele.
 */
import { MAXIMO_DE_CRITERIOS, PONTOS_DOS_CRITERIOS } from "@mago-os/contratos";
import type pg from "pg";
import type { Cofre } from "../contas-de-ia/cofre.ts";
import type { Modelos } from "../contas-de-ia/conversa.ts";
import { buscarConta, chaveCifradaDaConta, modelosDoAgente } from "../contas-de-ia/servico.ts";
import { conferirTetos, registrarConsumo } from "../custos/servico.ts";
import { comEmpresa, comPessoa } from "../empresa.ts";
import { RecusaDeVendas } from "./recusa.ts";
import { buscarPerfil, perfilComoInstrucao } from "./sdr.ts";

export interface OpcoesDaSugestao {
  poolApp: pg.Pool;
  cofre: Cofre | null;
  modelos: Modelos;
}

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
  if (!o.cofre) throw new RecusaDeVendas("As contas de IA não estão ligadas neste ambiente.");
  const cofre = o.cofre;
  // O pedido é de uma pessoa (quem aprova vendas); o consumo de IA, depois, é registro do sistema.
  const preparo = await comPessoa(o.poolApp, pessoaId, empresaId, async (c) => {
    const f = await c.query<{ nome: string; etapas: string[] }>(
      `select f.nome, array(select e.nome from etapas_de_funil e where e.funil_id = f.id and e.empresa_id = f.empresa_id
                              order by e.ordem) as etapas
         from funis f where f.id = $1 and f.empresa_id = empresa_ativa()`,
      [funilId],
    );
    const funil = f.rows[0];
    if (!funil) return null;
    const a = await c.query<{ id: string; nome: string; responsavel_id: string }>(
      `select id, nome, responsavel_id from agentes where empresa_id = empresa_ativa() and papel = 'coordenador'
          and situacao = 'ativo' order by criado_em limit 1`,
    );
    const coordenador = a.rows[0];
    if (!coordenador)
      throw new RecusaDeVendas("Para sugerir, a empresa precisa de um coordenador ligado (em Agentes).");
    const modelos = await modelosDoAgente(c, coordenador.id);
    if (!modelos)
      throw new RecusaDeVendas("O coordenador ainda não tem um modelo de IA escolhido (em Agentes).");
    const tetos = await conferirTetos(
      c,
      { id: coordenador.id, nome: coordenador.nome, responsavelId: coordenador.responsavel_id },
      {
        principal: modelos.principal.contaId,
        reserva: modelos.reserva?.contaId ?? null,
      },
    );
    if (tetos.parar !== null) throw new RecusaDeVendas(`Não deu para sugerir agora: ${tetos.parar}`);
    const m = tetos.usarReserva && modelos.reserva ? modelos.reserva : modelos.principal;
    const conta = await buscarConta(c, m.contaId);
    const cifrada = await chaveCifradaDaConta(c, m.contaId);
    if (!conta || !cifrada) throw new RecusaDeVendas("A conta de IA do coordenador não existe mais.");
    if (conta.provedor === "anthropic" && conta.credencial === "assinatura")
      throw new RecusaDeVendas(
        "O plano de assinatura da Anthropic só roda pelo Claude Code: para sugerir, o coordenador precisa de uma conta com chave de API.",
      );
    const catalogo = await c.query<{ nome: string; tipo: string }>(
      "select nome, tipo from itens_do_catalogo where empresa_id = empresa_ativa() and situacao = 'ativo' order by nome limit 30",
    );
    return {
      funil,
      coordenador,
      m,
      conta,
      chave: await cofre.abrirChaveDeIa(c, empresaId, m.contaId, cifrada),
      perfil: perfilComoInstrucao(await buscarPerfil(c)),
      catalogo: catalogo.rows,
    };
  });
  if (!preparo) throw new RecusaDeVendas("Funil não encontrado.");
  const dados = {
    funil: { nome: preparo.funil.nome, etapas: preparo.funil.etapas },
    perfilDeClienteIdeal: preparo.perfil || "(ainda não preenchido)",
    catalogo: preparo.catalogo.map((x) => `${x.nome} (${x.tipo})`),
    ...(objetivo?.trim() ? { objetivo: objetivo.trim() } : {}),
  };
  const resposta = await o.modelos.conversar(
    {
      provedor: preparo.conta.provedor,
      credencial: preparo.conta.credencial,
      endereco: preparo.conta.endereco,
      chave: preparo.chave,
    },
    {
      modelo: preparo.m.modelo,
      sistema: `Você ajuda uma empresa a qualificar leads de vendas. Proponha de 4 a 8 critérios de qualificação para o funil, cada um com
um nome curto, uma pergunta de sim ou não que um agente de atendimento consegue responder conversando com o cliente, e os pontos
(os mais importantes valem mais; o total é 100). Use o perfil de cliente ideal, o catálogo e o objetivo quando houver. Em português
do Brasil, sem travessão. Responda só com a ferramenta propor_criterios.`,
      partes: [{ papel: "usuario", texto: `Os dados da empresa:\n${JSON.stringify(dados)}` }],
      ferramentas: [FERRAMENTA],
      maximoDeTokens: 1500,
    },
  );
  await comEmpresa(o.poolApp, empresaId, (c) =>
    registrarConsumo(c, {
      execucaoId: null,
      agenteId: preparo.coordenador.id,
      contaId: preparo.m.contaId,
      modelo: preparo.m.modelo,
      tokens: resposta.tokens,
    }),
  );
  const chamada = resposta.chamadas.find((x) => x.nome === FERRAMENTA.nome);
  const criterios = ajustarCriterios((chamada?.entrada as { criterios?: unknown } | undefined)?.criterios);
  if (criterios.length === 0) throw new RecusaDeVendas("A IA não devolveu uma sugestão. Tente de novo.");
  return criterios;
}
