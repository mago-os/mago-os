/**
 * O histórico do contato (M8-01, ajuste de 13/12/2026, decisão 0101): tudo o que aconteceu entre o contato e a
 * empresa numa linha do tempo só, do mais novo ao mais antigo. Junta as conversas, os negócios e as propostas, as
 * contas, as cobranças, os e-mails ao cliente, os lembretes da régua, os contratos e as tarefas, cada grupo com a
 * permissão de quem olha (quem não vê o financeiro não vê as cobranças). Só leitura: nada novo é guardado.
 *
 * Cada item diz quem fez (o contato, uma pessoa da equipe, um agente ou o próprio Mago OS) e aponta para o detalhe.
 * As mensagens não entram uma a uma: cada conversa é um item, com quantas mensagens teve.
 */
import { type Static, Type } from "typebox";
import { DataHora, Id, OuNulo } from "../comum.ts";

export const GRUPOS_DO_HISTORICO = [
  "conversas",
  "vendas",
  "financeiro",
  "tarefas",
  "atendimento",
  "agenda",
] as const;
export const GrupoDoHistorico = Type.Enum(GRUPOS_DO_HISTORICO, {
  description:
    "conversas, vendas (negócios e propostas), financeiro (contas, cobranças, e-mails, régua, contratos), tarefas, atendimento (chamados) ou agenda (reuniões com o contato).",
});
export type GrupoDoHistorico = Static<typeof GrupoDoHistorico>;

export const NOMES_DOS_GRUPOS_DO_HISTORICO: Record<GrupoDoHistorico, string> = {
  conversas: "Conversas",
  vendas: "Vendas",
  financeiro: "Financeiro",
  tarefas: "Tarefas",
  atendimento: "Atendimento",
  agenda: "Agenda",
};

export const TIPOS_DO_HISTORICO = [
  "conversa",
  "negocio_criado",
  "negocio_ganho",
  "negocio_perdido",
  "proposta_enviada",
  "proposta_vista",
  "proposta_aceita",
  "proposta_recusada",
  "conta_lancada",
  "conta_paga",
  "cobranca_gerada",
  "cobranca_enviada",
  "cobranca_vista",
  "email_ao_cliente",
  "lembrete_da_regua",
  "contrato_criado",
  "contrato_encerrado",
  "tarefa_criada",
  "tarefa_encerrada",
  // M11-01: os chamados do atendimento.
  "chamado_aberto",
  "chamado_resolvido",
  // M13-04: as reuniões com o contato e a resposta dele pela página do link.
  "evento_marcado",
  "evento_respondido",
] as const;
export const TipoDoHistorico = Type.Enum(TIPOS_DO_HISTORICO);
export type TipoDoHistorico = Static<typeof TipoDoHistorico>;

export const QUEM_NO_HISTORICO = ["contato", "pessoa", "agente", "sistema"] as const;

export const ItemDoHistorico = Type.Object(
  {
    /** Único na lista (o tipo e o id de onde veio). */
    id: Type.String(),
    grupo: GrupoDoHistorico,
    tipo: TipoDoHistorico,
    quando: DataHora,
    titulo: Type.String({ description: "O que aconteceu, em uma linha." }),
    detalhe: OuNulo(Type.String({ description: "Mais uma linha: valor, situação, canal." })),
    quem: OuNulo(
      Type.Object(
        {
          tipo: Type.Enum(QUEM_NO_HISTORICO, {
            description: "contato, pessoa (da equipe), agente ou sistema (o Mago OS sozinho).",
          }),
          nome: Type.String(),
        },
        { additionalProperties: false },
      ),
    ),
    link: OuNulo(
      Type.Object(
        {
          tipo: Type.Enum([
            "conversa",
            "negocio",
            "conta_a_receber",
            "conta_a_pagar",
            "contrato",
            "tarefa",
            "chamado",
            "evento",
          ] as const),
          id: Id,
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);
export type ItemDoHistorico = Static<typeof ItemDoHistorico>;

/** Uma página do histórico; com mais itens antigos, "antes" é o que pede a próxima. */
export const HistoricoDoContato = Type.Object(
  {
    itens: Type.Array(ItemDoHistorico),
    /** Passe em "antes" para a próxima página (nulo: acabou). */
    antes: OuNulo(DataHora),
  },
  { additionalProperties: false },
);
export type HistoricoDoContato = Static<typeof HistoricoDoContato>;

export const LIMITE_DO_HISTORICO = 30;

/** O pedido de uma página: o grupo (ou todos) e "antes" para continuar. */
export const PedidoDeHistorico = Type.Object(
  {
    grupo: Type.Optional(GrupoDoHistorico),
    antes: Type.Optional(DataHora),
  },
  { additionalProperties: false },
);
export type PedidoDeHistorico = Static<typeof PedidoDeHistorico>;

/** A entrada da ferramenta dos agentes: o contato e, se quiser, o grupo e a página. */
export const EntradaDoHistorico = Type.Object(
  {
    contatoId: Id,
    grupo: Type.Optional(GrupoDoHistorico),
    antes: Type.Optional(DataHora),
  },
  { additionalProperties: false },
);
