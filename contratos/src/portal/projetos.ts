/**
 * Os projetos do cliente no portal (M11-09, decisão 0112): a equipe marca o que o cliente vê (o projeto, as listas e
 * as tarefas; o padrão é nada), pede a aprovação de uma entrega e conversa com o cliente na tarefa. O cliente vê os
 * projetos em que é contato, as etapas e as tarefas visíveis, comenta nelas, aprova a entrega com um código ou pede
 * ajuste com o comentário.
 *
 * Regras:
 * 1. O cliente vê o projeto marcado em que ele é contato (`contatos_de_projeto`), ou em que a organização dele é
 *    contato, com "vê tudo da organização". Dentro dele, só as listas marcadas e, nelas, só as tarefas marcadas (sem
 *    as subtarefas e sem as canceladas). Da tarefa, só o título, a situação, o prazo, as entregas e a conversa com o
 *    cliente: nunca a descrição, os comentários da equipe, o responsável ou os anexos que não são da entrega.
 * 2. A conversa com o cliente é separada dos comentários da equipe: um comentário interno nunca vira público.
 * 3. Aprovar a entrega pede um código, mandado ao e-mail do cliente na hora. Pedir ajuste pede o comentário: a tarefa
 *    volta a "a fazer" (se estava concluída) e o responsável é avisado.
 * 4. Sem resposta no prazo, o responsável pela tarefa é avisado uma vez (regra 13: sem ele, quem pediu a aprovação, o
 *    gerente e o diretor do projeto).
 */
import { type Static, Type } from "typebox";
import { DataHora, Dia, Id, OuNulo, Texto } from "../comum.ts";

/** Prazo padrão do cliente para responder a uma entrega (dias) e os limites. */
export const DIAS_PARA_APROVAR_PADRAO = 5;
export const COMENTARIOS_NO_PORTAL_POR_HORA = 60;

// --- A equipe --------------------------------------------------------------------------------------------------------

export const VisibilidadeNoPortal = Type.Object(
  {
    portalLigado: Type.Boolean(),
    projeto: Type.Object(
      { id: Id, nome: Type.String(), visivel: Type.Boolean() },
      { additionalProperties: false },
    ),
    listas: Type.Array(
      Type.Object({ id: Id, nome: Type.String(), visivel: Type.Boolean() }, { additionalProperties: false }),
    ),
    tarefas: Type.Array(
      Type.Object(
        { id: Id, titulo: Type.String(), listaId: OuNulo(Id), visivel: Type.Boolean() },
        { additionalProperties: false },
      ),
    ),
    /** Os contatos do projeto e se eles entram no portal (sem acesso, o cliente não vê nada). */
    contatos: Type.Array(
      Type.Object(
        {
          id: Id,
          nome: Type.String(),
          tipo: Type.Enum(["pessoa", "organizacao"] as const),
          temAcesso: Type.Boolean(),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);
export type VisibilidadeNoPortal = Static<typeof VisibilidadeNoPortal>;

const Marca = Type.Object({ id: Id, visivel: Type.Boolean() }, { additionalProperties: false });

export const PedidoDeVisibilidadeNoPortal = Type.Object(
  {
    projeto: Type.Optional(Type.Boolean()),
    listas: Type.Optional(Type.Array(Marca, { maxItems: 200 })),
    tarefas: Type.Optional(Type.Array(Marca, { maxItems: 500 })),
  },
  { additionalProperties: false },
);
export type PedidoDeVisibilidadeNoPortal = Static<typeof PedidoDeVisibilidadeNoPortal>;

export const SITUACOES_DA_ENTREGA_NO_PORTAL = ["pendente", "aprovada", "ajuste", "cancelada"] as const;
export const SituacaoDaEntregaNoPortal = Type.Enum(SITUACOES_DA_ENTREGA_NO_PORTAL);
export type SituacaoDaEntregaNoPortal = Static<typeof SituacaoDaEntregaNoPortal>;
export const NOMES_DAS_SITUACOES_DA_ENTREGA: Record<SituacaoDaEntregaNoPortal, string> = {
  pendente: "Esperando aprovação",
  aprovada: "Aprovada",
  ajuste: "Ajuste pedido",
  cancelada: "Cancelada",
};

export const AnexoDaEntrega = Type.Object(
  { id: Id, nome: Type.String(), tipo: Type.String(), tamanho: Type.Integer() },
  { additionalProperties: false },
);
export type AnexoDaEntrega = Static<typeof AnexoDaEntrega>;

export const EntregaParaAprovar = Type.Object(
  {
    id: Id,
    tarefaId: Id,
    mensagem: OuNulo(Type.String()),
    anexos: Type.Array(AnexoDaEntrega),
    situacao: SituacaoDaEntregaNoPortal,
    diasParaResponder: Type.Integer(),
    responderAte: DataHora,
    pedidaPor: Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false }),
    pedidaEm: DataHora,
    /** Quem decidiu: o cliente (aprovou ou pediu ajuste) ou a equipe (cancelou). */
    decididaPor: OuNulo(
      Type.Object(
        { lado: Type.Enum(["cliente", "equipe"] as const), nome: Type.String() },
        { additionalProperties: false },
      ),
    ),
    decididaEm: OuNulo(DataHora),
    comentario: OuNulo(Type.String()),
  },
  { additionalProperties: false },
);
export type EntregaParaAprovar = Static<typeof EntregaParaAprovar>;

export const PedidoDeEntregaParaAprovar = Type.Object(
  {
    mensagem: Type.Optional(Texto(5000, "O recado ao cliente.")),
    /** Os anexos da tarefa que são a entrega (já liberados pelo antivírus). */
    anexoIds: Type.Array(Id, { maxItems: 20 }),
    diasParaResponder: Type.Optional(Type.Integer({ minimum: 1, maximum: 60 })),
  },
  { additionalProperties: false },
);
export type PedidoDeEntregaParaAprovar = Static<typeof PedidoDeEntregaParaAprovar>;

export const ComentarioComOCliente = Type.Object(
  {
    id: Id,
    autor: Type.Object(
      { lado: Type.Enum(["cliente", "equipe", "sistema"] as const), nome: Type.String() },
      { additionalProperties: false },
    ),
    texto: Type.String(),
    criadoEm: DataHora,
  },
  { additionalProperties: false },
);
export type ComentarioComOCliente = Static<typeof ComentarioComOCliente>;

export const PedidoDeComentarioComOCliente = Type.Object(
  { texto: Texto(10000, "O texto, que o cliente vê.") },
  { additionalProperties: false },
);
export type PedidoDeComentarioComOCliente = Static<typeof PedidoDeComentarioComOCliente>;

/** A tarefa vista pela equipe, do lado do cliente: se ele vê, as entregas e a conversa com ele. */
export const TarefaNoPortalParaAEquipe = Type.Object(
  {
    /** Se o cliente vê a tarefa agora (o projeto, a lista e a tarefa marcados, e o portal no ar). */
    visivel: Type.Boolean(),
    /** Por que não vê (nulo quando vê). */
    motivo: OuNulo(Type.String()),
    entregas: Type.Array(EntregaParaAprovar),
    comentarios: Type.Array(ComentarioComOCliente),
  },
  { additionalProperties: false },
);
export type TarefaNoPortalParaAEquipe = Static<typeof TarefaNoPortalParaAEquipe>;

// --- O cliente -------------------------------------------------------------------------------------------------------

export const SITUACOES_DA_TAREFA_NO_PORTAL = ["a_fazer", "em_andamento", "concluida"] as const;
export const NOMES_DAS_SITUACOES_DA_TAREFA_NO_PORTAL: Record<
  (typeof SITUACOES_DA_TAREFA_NO_PORTAL)[number],
  string
> = { a_fazer: "A fazer", em_andamento: "Em andamento", concluida: "Concluída" };

export const ProjetoNoPortal = Type.Object(
  {
    id: Id,
    nome: Type.String(),
    cor: Type.String(),
    inicio: OuNulo(Dia),
    fim: OuNulo(Dia),
    tarefas: Type.Integer(),
    concluidas: Type.Integer(),
    entregasParaAprovar: Type.Integer(),
  },
  { additionalProperties: false },
);
export type ProjetoNoPortal = Static<typeof ProjetoNoPortal>;

export const TarefaNoPortal = Type.Object(
  {
    id: Id,
    titulo: Type.String(),
    situacao: Type.Enum(SITUACOES_DA_TAREFA_NO_PORTAL),
    prazo: OuNulo(Dia),
    entregaParaAprovar: Type.Boolean(),
  },
  { additionalProperties: false },
);
export type TarefaNoPortal = Static<typeof TarefaNoPortal>;

export const ProjetoAbertoNoPortal = Type.Object(
  {
    projeto: ProjetoNoPortal,
    etapas: Type.Array(
      Type.Object(
        { id: Id, nome: Type.String(), tarefas: Type.Array(TarefaNoPortal) },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);
export type ProjetoAbertoNoPortal = Static<typeof ProjetoAbertoNoPortal>;

export const EntregaNoPortal = Type.Object(
  {
    id: Id,
    mensagem: OuNulo(Type.String()),
    anexos: Type.Array(AnexoDaEntrega),
    situacao: SituacaoDaEntregaNoPortal,
    responderAte: DataHora,
    pedidaEm: DataHora,
    decididaEm: OuNulo(DataHora),
    comentario: OuNulo(Type.String()),
  },
  { additionalProperties: false },
);
export type EntregaNoPortal = Static<typeof EntregaNoPortal>;

export const TarefaAbertaNoPortal = Type.Object(
  {
    tarefa: TarefaNoPortal,
    projeto: Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false }),
    etapa: Type.String(),
    entregas: Type.Array(EntregaNoPortal),
    comentarios: Type.Array(ComentarioComOCliente),
  },
  { additionalProperties: false },
);
export type TarefaAbertaNoPortal = Static<typeof TarefaAbertaNoPortal>;

/** A entrega que espera o cliente, no início do portal. */
export const EntregaEsperandoNoPortal = Type.Object(
  { id: Id, tarefaId: Id, tarefa: Type.String(), projeto: Type.String(), responderAte: DataHora },
  { additionalProperties: false },
);
export type EntregaEsperandoNoPortal = Static<typeof EntregaEsperandoNoPortal>;

export const PedidoDeAprovarEntrega = Type.Object(
  {
    codigo: Type.String({ pattern: "^[0-9]{6}$" }),
    comentario: Type.Optional(Texto(5000, "Um recado junto com a aprovação.")),
  },
  { additionalProperties: false },
);
export type PedidoDeAprovarEntrega = Static<typeof PedidoDeAprovarEntrega>;

export const PedidoDeAjusteNaEntrega = Type.Object(
  { comentario: Texto(5000, "O que precisa mudar.") },
  { additionalProperties: false },
);
export type PedidoDeAjusteNaEntrega = Static<typeof PedidoDeAjusteNaEntrega>;
