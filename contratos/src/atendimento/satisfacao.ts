/**
 * Pesquisa de satisfação (M11-11, decisão 0114): a nota de 1 a 5 (CSAT) depois do chamado resolvido, da entrega
 * aprovada no portal e da conversa encerrada pelo agente. O NPS fica no M14 (decisão E da spec do M11).
 *
 * Regras:
 * 1. Cada pesquisa é uma chave da empresa (Atendimento > Configurações) e todas nascem desligadas. Ligada, vale só para
 *    o que terminar depois de ligada: nada sai para atendimentos antigos de uma vez.
 * 2. Uma vez só por chamado, por entrega e por conversa, mesmo que o chamado seja reaberto e resolvido de novo.
 * 3. Sai depois da espera da empresa (padrão 1 hora) e fora do horário de silêncio das mensagens automáticas (o de
 *    vendas, M9-10). Nunca para quem pediu para não receber mensagens automáticas, e no máximo uma por contato a cada
 *    N dias (padrão 7). A que não sai fica registrada com o motivo.
 * 4. Por onde: a conversa do cliente (WhatsApp conectado ou chat do site); sem ela, o e-mail do contato; sem ele, só o
 *    portal (com acesso ativo). O cliente responde pelo link (que vale DIAS_PARA_RESPONDER_A_PESQUISA dias) ou no
 *    portal. Responder com um número na conversa não conta: a conversa resolvida abriria outra com o agente.
 * 5. Nota baixa (1 ou 2) avisa quem atendeu, o gestor da área atendimento e, se foi um agente, a pessoa responsável
 *    por ele (regra 13: sem ninguém, quem cuida do atendimento). A nota baixa de agente fica marcada para a melhoria.
 * 6. O comentário é dado pessoal: nunca vai à auditoria nem aos registros.
 */
import { type Static, Type } from "typebox";
import { DataHora, Id, OuNulo } from "../comum.ts";

/** A espera depois do fim do atendimento, em minutos (padrão 1 hora, até 2 dias). */
export const MINUTOS_ANTES_DA_PESQUISA_PADRAO = 60;
export const MAXIMO_DE_MINUTOS_ANTES_DA_PESQUISA = 2880;
/** No máximo uma pesquisa por contato a cada tantos dias (padrão 7). */
export const DIAS_ENTRE_PESQUISAS_PADRAO = 7;
export const MAXIMO_DE_DIAS_ENTRE_PESQUISAS = 90;
/** O link e o portal aceitam a resposta por tantos dias depois do envio. */
export const DIAS_PARA_RESPONDER_A_PESQUISA = 7;
/** Nota até esta é baixa: avisa e marca o agente para a melhoria. */
export const NOTA_BAIXA_ATE = 2;
export const TAMANHO_DO_COMENTARIO_DA_PESQUISA = 2000;

export const ORIGENS_DA_PESQUISA = ["chamado", "entrega", "conversa"] as const;
export const OrigemDaPesquisa = Type.Enum(ORIGENS_DA_PESQUISA, {
  description: "chamado (resolvido), entrega (aprovada no portal) ou conversa (encerrada pelo agente).",
});
export type OrigemDaPesquisa = Static<typeof OrigemDaPesquisa>;

export const NOMES_DAS_ORIGENS_DA_PESQUISA: Record<OrigemDaPesquisa, string> = {
  chamado: "Chamado resolvido",
  entrega: "Entrega aprovada",
  conversa: "Conversa com o agente",
};

export const SITUACOES_DA_PESQUISA = ["agendada", "enviada", "respondida", "pulada"] as const;
export const SituacaoDaPesquisa = Type.Enum(SITUACOES_DA_PESQUISA, {
  description:
    "agendada (esperando o fim do silêncio), enviada, respondida ou pulada (não saiu: o motivo diz por quê).",
});
export type SituacaoDaPesquisa = Static<typeof SituacaoDaPesquisa>;

export const NOMES_DAS_SITUACOES_DA_PESQUISA: Record<SituacaoDaPesquisa, string> = {
  agendada: "Agendada",
  enviada: "Enviada",
  respondida: "Respondida",
  pulada: "Não enviada",
};

export const CANAIS_DA_PESQUISA = ["conversa", "email", "portal"] as const;
export const CanalDaPesquisa = Type.Enum(CANAIS_DA_PESQUISA, {
  description: "conversa (WhatsApp ou chat do site), email ou portal (só no portal do cliente).",
});
export type CanalDaPesquisa = Static<typeof CanalDaPesquisa>;

export const NotaDaPesquisa = Type.Integer({
  minimum: 1,
  maximum: 5,
  description: "A nota: 1 (ruim) a 5 (ótimo).",
});

const Nome = Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false });

/** A pesquisa como a equipe vê (a ficha do chamado, a lista e a ferramenta ver_satisfacao). */
export const PesquisaDeSatisfacao = Type.Object(
  {
    id: Id,
    origem: OrigemDaPesquisa,
    /** Do que se trata, numa frase ("o chamado Nº 12: Não consigo entrar"). */
    sobre: Type.String(),
    chamadoId: OuNulo(Id),
    /** A tarefa da entrega aprovada. */
    tarefaId: OuNulo(Id),
    conversaId: OuNulo(Id),
    contato: Nome,
    /** Quem atendeu: a pessoa (o responsável pelo chamado ou pela tarefa) e o agente, quando houve. */
    pessoa: OuNulo(Nome),
    agente: OuNulo(Nome),
    situacao: SituacaoDaPesquisa,
    /** Por que não saiu (pulada) ou por que espera (agendada). */
    motivo: OuNulo(Type.String()),
    canal: OuNulo(CanalDaPesquisa),
    enviadaEm: OuNulo(DataHora),
    respondidaEm: OuNulo(DataHora),
    nota: OuNulo(NotaDaPesquisa),
    comentario: OuNulo(Type.String()),
    /** Nota baixa de agente: marcada para a melhoria contínua dos agentes. */
    paraMelhoria: Type.Boolean(),
  },
  { additionalProperties: false },
);
export type PesquisaDeSatisfacao = Static<typeof PesquisaDeSatisfacao>;

/** O filtro da lista e da ferramenta. Sem nada: as dos últimos 30 dias. */
export const FiltroDaSatisfacao = Type.Object(
  {
    dias: Type.Optional(
      Type.Integer({ minimum: 1, maximum: 365, description: "Os últimos tantos dias (padrão 30)." }),
    ),
    origem: Type.Optional(OrigemDaPesquisa),
    situacao: Type.Optional(SituacaoDaPesquisa),
    notaAte: Type.Optional(
      Type.Integer({
        minimum: 1,
        maximum: 5,
        description: "Só as respondidas com nota até esta (2: as baixas).",
      }),
    ),
    agenteId: Type.Optional(Id),
    pessoaId: Type.Optional(Id),
    paraMelhoria: Type.Optional(
      Type.Boolean({ description: "Só as notas baixas de agente marcadas para a melhoria." }),
    ),
  },
  { additionalProperties: false },
);
export type FiltroDaSatisfacao = Static<typeof FiltroDaSatisfacao>;

export const SatisfacaoDoPeriodo = Type.Object(
  {
    pesquisas: Type.Array(PesquisaDeSatisfacao),
    enviadas: Type.Integer({ description: "Enviadas no período (respondidas ou não)." }),
    respondidas: Type.Integer(),
    /** A média das notas, com uma casa (nula sem resposta). */
    media: OuNulo(Type.Number()),
    notasBaixas: Type.Integer(),
  },
  { additionalProperties: false },
);
export type SatisfacaoDoPeriodo = Static<typeof SatisfacaoDoPeriodo>;

/** A ferramenta ver_satisfacao (só leitura). */
export const EntradaDeVerSatisfacao = FiltroDaSatisfacao;
export type EntradaDeVerSatisfacao = FiltroDaSatisfacao;

/** A página pública do link (sem login): só o que o cliente precisa para responder. */
export const SITUACOES_DA_PESQUISA_PUBLICA = ["aberta", "respondida", "vencida"] as const;
export const PesquisaPublica = Type.Object(
  {
    empresa: Type.String(),
    sobre: Type.String(),
    situacao: Type.Enum(SITUACOES_DA_PESQUISA_PUBLICA),
    nota: OuNulo(NotaDaPesquisa),
  },
  { additionalProperties: false },
);
export type PesquisaPublica = Static<typeof PesquisaPublica>;

export const PedidoDeNota = Type.Object(
  {
    nota: NotaDaPesquisa,
    comentario: Type.Optional(
      Type.String({ maxLength: TAMANHO_DO_COMENTARIO_DA_PESQUISA, description: "O comentário (opcional)." }),
    ),
  },
  { additionalProperties: false },
);
export type PedidoDeNota = Static<typeof PedidoDeNota>;

/** A pesquisa esperando a resposta do cliente, no início do portal. */
export const PesquisaNoPortal = Type.Object(
  { id: Id, sobre: Type.String(), enviadaEm: DataHora },
  { additionalProperties: false },
);
export type PesquisaNoPortal = Static<typeof PesquisaNoPortal>;
