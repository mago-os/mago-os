/**
 * Times de vendas por funil e agentes personalizáveis (M9-13, decisão 0080). Cada funil pode ter o próprio time: um
 * agente geral (o SDR) e até cinco especialistas, cada um nas etapas daquele funil. O canal escolhe o funil (o mesmo
 * de "Criar negócio para contato novo") e o time vem junto; o funil sem time usa o time do funil padrão da empresa.
 * O canal sem funil (por exemplo, o de suporte) continua com o agente e os especialistas dele, como hoje.
 *
 * Os agentes ficam personalizáveis: "Criar outro SDR" (uma cópia com outro nome), "voltar ao original" nas instruções
 * de um agente que nasceu de um modelo pronto e "Duplicar e editar" numa skill pronta da plataforma.
 */
import { type Static, Type } from "typebox";
import { conferir, Id, OuNulo, type Problema, Texto } from "../comum.ts";
import { EspecialistaDoCanal, MAXIMO_DE_ESPECIALISTAS } from "../conversas/especialistas.ts";

/** O time de vendas de um funil (Vendas › Configurações, no editor do funil). */
export const TimeDeVendas = Type.Object(
  {
    funilId: Id,
    /** O funil não tem time próprio e usa o do funil padrão (o que vem abaixo é o do padrão, para mostrar). */
    usaOTimePadrao: Type.Boolean(),
    /** O agente geral (o SDR ou outro agente de atendimento). Vazio: o canal atende com o agente dele. */
    agenteGeralId: OuNulo(Id),
    /** Os especialistas, com as etapas deste funil em que entram (a mesma forma dos especialistas do canal). */
    especialistas: Type.Array(EspecialistaDoCanal, { maxItems: MAXIMO_DE_ESPECIALISTAS }),
    /** Os canais que vendem por este funil (só para mostrar). */
    canais: Type.Array(Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false }), {
      maxItems: 200,
    }),
  },
  { additionalProperties: false },
);
export type TimeDeVendas = Static<typeof TimeDeVendas>;

/**
 * Salvar o time do funil (só quem configura vendas e canais, o administrador). Troca o time inteiro. Sem agente geral
 * e sem especialistas, o funil volta a usar o time padrão (no funil padrão, os canais atendem com o agente deles).
 */
export const PedidoDeTimeDeVendas = Type.Object(
  {
    agenteGeralId: OuNulo(Id),
    especialistas: Type.Array(EspecialistaDoCanal, { maxItems: MAXIMO_DE_ESPECIALISTAS }),
  },
  { additionalProperties: false },
);
export type PedidoDeTimeDeVendas = Static<typeof PedidoDeTimeDeVendas>;

export function conferirPedidoDeTimeDeVendas(valor: unknown) {
  return conferir(PedidoDeTimeDeVendas, valor, [
    (p): Problema[] =>
      new Set(p.especialistas.map((e) => e.agenteId)).size === p.especialistas.length
        ? []
        : [{ caminho: "/especialistas", mensagem: "o mesmo agente aparece duas vezes" }],
    (p): Problema[] =>
      p.agenteGeralId && p.especialistas.some((e) => e.agenteId === p.agenteGeralId)
        ? [{ caminho: "/especialistas", mensagem: "o agente geral não pode ser também especialista" }]
        : [],
    (p): Problema[] =>
      !p.agenteGeralId && p.especialistas.length > 0
        ? [{ caminho: "/agenteGeralId", mensagem: "escolha o agente geral antes dos especialistas" }]
        : [],
  ]);
}

// Agentes personalizáveis ------------------------------------------------------------------------------------------

/**
 * "Criar outro SDR" (e, do mesmo jeito, duplicar qualquer agente de atendimento): a cópia leva as instruções atuais,
 * as skills, o modelo, os limites e as regras, nasce pausada, com o mesmo responsável e com o nome escolhido.
 */
export const PedidoDeDuplicarAgente = Type.Object(
  { nome: Texto(80, "Nome da cópia, ex.: SDR Tráfego.") },
  { additionalProperties: false },
);
export type PedidoDeDuplicarAgente = Static<typeof PedidoDeDuplicarAgente>;

/**
 * "Duplicar e editar" uma skill pronta da plataforma no agente: vira uma skill da empresa com o mesmo texto e o nome
 * escolhido, e o agente passa a usar a cópia no lugar da pronta (os outros agentes continuam com a pronta).
 */
export const PedidoDeDuplicarSkill = Type.Object(
  {
    skillDaPlataforma: Type.String({ pattern: "^[a-z0-9]+(-[a-z0-9]+)*$", maxLength: 64 }),
    nome: Type.String({
      pattern: "^[a-z0-9]+(-[a-z0-9]+)*$",
      minLength: 2,
      maxLength: 64,
      description: "Nome da skill da empresa (minúsculas, números e hífen), ex.: qualificar-lead-clinicas.",
    }),
  },
  { additionalProperties: false },
);
export type PedidoDeDuplicarSkill = Static<typeof PedidoDeDuplicarSkill>;
