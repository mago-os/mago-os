/**
 * Navegação pelo coordenador (M12-17, decisão 0135): "abre o financeiro", "mostra o kanban do projeto X só com as
 * atrasadas", "abre a ficha do João" e "cria uma tarefa para a Ana até sexta". O coordenador escolhe só destinos e
 * filtros desta lista fechada, cada um com a permissão que a tela já confere; nunca monta um endereço livre. O
 * formulário preenchido nunca salva sozinho: os campos sugeridos ficam guardados no núcleo por 1 hora, presos a quem
 * pediu, e a tela só salva quando a pessoa toca em Salvar.
 */
import { type Static, Type } from "typebox";
import { DataHora, Id, OuNulo, Texto } from "../comum.ts";

/** O tipo de um filtro: o valor que a ferramenta aceita e que a tela lê do endereço. */
export type TipoDoFiltro =
  | { tipo: "id" }
  | { tipo: "dia" }
  | { tipo: "texto" }
  | { tipo: "sim" }
  | { tipo: "lista"; valores: readonly string[] };

/** A permissão que a tela confere (a mesma de telas/src/App.tsx). */
export interface PermissaoDoDestino {
  modulo: string;
  acao: "ver" | "criar" | "editar" | "aprovar" | "excluir";
}

export interface Destino {
  /** O nome que aparece no cartão "Abrir". */
  rotulo: string;
  /** O caminho; "{id}" vem do filtro id, obrigatório nesses destinos. */
  caminho: string;
  permissao: PermissaoDoDestino | null;
  filtros: Readonly<Record<string, TipoDoFiltro>>;
}

const VISOES_DAS_TAREFAS = { tipo: "lista", valores: ["lista", "kanban", "calendario"] } as const;
const PRAZOS_DAS_TAREFAS = { tipo: "lista", valores: ["atrasadas", "hoje", "semana", "sem_prazo"] } as const;
const ID = { tipo: "id" } as const;
const TEXTO = { tipo: "texto" } as const;

export const DESTINOS_DA_NAVEGACAO = {
  tarefas: {
    rotulo: "Tarefas",
    caminho: "/tarefas",
    permissao: null,
    filtros: {
      visao: VISOES_DAS_TAREFAS,
      prazo: PRAZOS_DAS_TAREFAS,
      minhas: { tipo: "sim" },
      responsavel: ID,
      texto: TEXTO,
    },
  },
  tarefa: { rotulo: "Tarefa", caminho: "/tarefas/{id}", permissao: null, filtros: { id: ID } },
  projetos: {
    rotulo: "Projetos",
    caminho: "/projetos",
    permissao: { modulo: "projetos", acao: "ver" },
    filtros: {},
  },
  projeto: {
    rotulo: "Projeto",
    caminho: "/projetos/{id}",
    permissao: { modulo: "projetos", acao: "ver" },
    filtros: { id: ID, visao: VISOES_DAS_TAREFAS, prazo: PRAZOS_DAS_TAREFAS, responsavel: ID, texto: TEXTO },
  },
  agenda: {
    rotulo: "Agenda",
    caminho: "/agenda",
    permissao: { modulo: "agenda", acao: "ver" },
    filtros: { dia: { tipo: "dia" } },
  },
  contatos: {
    rotulo: "Contatos",
    caminho: "/contatos",
    permissao: { modulo: "contatos", acao: "ver" },
    filtros: { texto: TEXTO },
  },
  contato: {
    rotulo: "Ficha do contato",
    caminho: "/contatos/{id}",
    permissao: { modulo: "contatos", acao: "ver" },
    filtros: { id: ID },
  },
  vendas: { rotulo: "Vendas", caminho: "/vendas", permissao: { modulo: "vendas", acao: "ver" }, filtros: {} },
  negocio: {
    rotulo: "Negócio",
    caminho: "/vendas/{id}",
    permissao: { modulo: "vendas", acao: "ver" },
    filtros: { id: ID },
  },
  contas_a_pagar: {
    rotulo: "Contas a pagar",
    caminho: "/financeiro/a-pagar",
    permissao: { modulo: "financeiro", acao: "ver" },
    filtros: {
      visao: { tipo: "lista", valores: ["abertos", "atrasados", "pagos", "cancelados", "todos"] },
      lancamento: ID,
    },
  },
  contas_a_receber: {
    rotulo: "Contas a receber",
    caminho: "/financeiro/a-receber",
    permissao: { modulo: "financeiro", acao: "ver" },
    filtros: {
      visao: { tipo: "lista", valores: ["abertos", "atrasados", "pagos", "cancelados", "todos"] },
      lancamento: ID,
    },
  },
  fluxo_de_caixa: {
    rotulo: "Fluxo de caixa",
    caminho: "/financeiro/fluxo-de-caixa",
    permissao: { modulo: "financeiro", acao: "ver" },
    filtros: {},
  },
  chamados: {
    rotulo: "Chamados",
    caminho: "/atendimento/chamados",
    permissao: { modulo: "atendimento", acao: "ver" },
    filtros: {
      visao: {
        tipo: "lista",
        valores: ["meus", "minha_fila", "sem_responsavel", "hoje", "estourados", "todos"],
      },
    },
  },
  chamado: {
    rotulo: "Chamado",
    caminho: "/atendimento/chamados/{id}",
    permissao: { modulo: "atendimento", acao: "ver" },
    filtros: { id: ID },
  },
  caixa_de_conversas: {
    rotulo: "Conversas com contatos",
    caminho: "/conversas",
    permissao: { modulo: "conversas", acao: "ver" },
    filtros: {},
  },
  catalogo: {
    rotulo: "Catálogo",
    caminho: "/catalogo",
    permissao: { modulo: "catalogo", acao: "ver" },
    filtros: {},
  },
  aprovacoes: { rotulo: "Aprovações", caminho: "/aprovacoes", permissao: null, filtros: {} },
  prioridades: { rotulo: "Prioridades", caminho: "/prioridades", permissao: null, filtros: {} },
  paineis: { rotulo: "Painéis", caminho: "/paineis", permissao: null, filtros: {} },
  agentes: {
    rotulo: "Agentes",
    caminho: "/agentes",
    permissao: { modulo: "agentes", acao: "ver" },
    filtros: {},
  },
} as const satisfies Record<string, Destino>;

export type NomeDoDestino = keyof typeof DESTINOS_DA_NAVEGACAO;
export const NOMES_DOS_DESTINOS = Object.keys(DESTINOS_DA_NAVEGACAO) as NomeDoDestino[];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIA = /^\d{4}-\d{2}-\d{2}$/;

/** O valor do filtro, conferido pelo tipo; nulo quando não serve (o filtro é descartado). */
export function valorDoFiltro(tipo: TipoDoFiltro, valor: unknown): string | null {
  if (valor === null || valor === undefined) return null;
  switch (tipo.tipo) {
    case "id":
      return typeof valor === "string" && UUID.test(valor) ? valor.toLowerCase() : null;
    case "dia":
      return typeof valor === "string" && DIA.test(valor) && !Number.isNaN(Date.parse(valor)) ? valor : null;
    case "texto": {
      if (typeof valor !== "string") return null;
      const t = valor.trim().slice(0, 120);
      return t.length >= 2 ? t : null;
    }
    case "sim":
      return valor === true || valor === "1" || valor === "sim" ? "1" : null;
    case "lista":
      return typeof valor === "string" && tipo.valores.includes(valor) ? valor : null;
  }
}

/** O caminho com os filtros aceitos, e os que foram descartados. Nulo: falta o id do destino. */
export function montarCaminho(
  nome: NomeDoDestino,
  filtros: Record<string, unknown> = {},
): { caminho: string; descartados: string[] } | null {
  const destino: Destino = DESTINOS_DA_NAVEGACAO[nome];
  const descartados: string[] = [];
  const q = new URLSearchParams();
  let caminho = destino.caminho;
  for (const [chave, valor] of Object.entries(filtros)) {
    const tipo = destino.filtros[chave];
    const v = tipo ? valorDoFiltro(tipo, valor) : null;
    if (v === null) {
      if (valor !== undefined && valor !== null && valor !== false) descartados.push(chave);
      continue;
    }
    if (chave === "id" && caminho.includes("{id}")) caminho = caminho.replace("{id}", v);
    else q.set(chave, v);
  }
  if (caminho.includes("{id}")) return null;
  const consulta = q.toString();
  return { caminho: consulta ? `${caminho}?${consulta}` : caminho, descartados };
}

/** Os filtros do endereço que a tela aceita (os outros são ignorados). */
export function filtrosDoEndereco(nome: NomeDoDestino, busca: string): Record<string, string> {
  const destino: Destino = DESTINOS_DA_NAVEGACAO[nome];
  const q = new URLSearchParams(busca);
  const saida: Record<string, string> = {};
  for (const [chave, tipo] of Object.entries(destino.filtros)) {
    if (chave === "id") continue;
    const v = valorDoFiltro(tipo, q.get(chave));
    if (v !== null) saida[chave] = v;
  }
  return saida;
}

// Formulários preenchidos.

export const FORMULARIOS_DA_NAVEGACAO = {
  tarefa: { rotulo: "Nova tarefa", caminho: "/tarefas", permissao: { modulo: "tarefas", acao: "criar" } },
  contato: { rotulo: "Novo contato", caminho: "/contatos", permissao: { modulo: "contatos", acao: "criar" } },
  negocio: { rotulo: "Novo negócio", caminho: "/vendas", permissao: { modulo: "vendas", acao: "criar" } },
  conta_a_pagar: {
    rotulo: "Nova conta a pagar",
    caminho: "/financeiro/a-pagar",
    permissao: { modulo: "financeiro", acao: "criar" },
  },
  conta_a_receber: {
    rotulo: "Nova conta a receber",
    caminho: "/financeiro/a-receber",
    permissao: { modulo: "financeiro", acao: "criar" },
  },
} as const satisfies Record<string, { rotulo: string; caminho: string; permissao: PermissaoDoDestino }>;

export type NomeDoFormulario = keyof typeof FORMULARIOS_DA_NAVEGACAO;
export const NOMES_DOS_FORMULARIOS = Object.keys(FORMULARIOS_DA_NAVEGACAO) as NomeDoFormulario[];

/** Por quanto tempo os campos sugeridos ficam guardados. */
export const MINUTOS_DO_RASCUNHO = 60;

/** Os campos sugeridos: todos opcionais, a pessoa confere e completa antes de salvar. */
export const CamposDoFormulario = Type.Object(
  {
    titulo: Type.Optional(Texto(200, "Tarefa ou negócio: o que precisa ser feito ou vendido.")),
    descricao: Type.Optional(Texto(2000, "Tarefa: detalhes. Conta: a descrição.")),
    responsavelId: Type.Optional(Id),
    prazo: Type.Optional(Type.String({ format: "date", description: "Tarefa: o prazo (AAAA-MM-DD)." })),
    nome: Type.Optional(Texto(200, "Contato: o nome.")),
    email: Type.Optional(Texto(200, "Contato: o e-mail.")),
    telefone: Type.Optional(Texto(40, "Contato: o telefone, com DDD.")),
    contatoId: Type.Optional(Id),
    valorCentavos: Type.Optional(Type.Integer({ minimum: 1, maximum: 100_000_000_000 })),
    vencimento: Type.Optional(
      Type.String({ format: "date", description: "Conta: o vencimento (AAAA-MM-DD)." }),
    ),
  },
  { additionalProperties: false },
);
export type CamposDoFormulario = Static<typeof CamposDoFormulario>;

export const RascunhoDeFormulario = Type.Object(
  {
    id: Id,
    formulario: Type.Union(NOMES_DOS_FORMULARIOS.map((f) => Type.Literal(f))),
    campos: CamposDoFormulario,
    venceEm: DataHora,
  },
  { additionalProperties: false },
);
export type RascunhoDeFormulario = Static<typeof RascunhoDeFormulario>;

/** O caminho do formulário com o código do rascunho. */
export const caminhoDoFormulario = (nome: NomeDoFormulario, rascunhoId: string) =>
  `${FORMULARIOS_DA_NAVEGACAO[nome].caminho}?rascunho=${rascunhoId}`;

/** O destino que acompanha a resposta do coordenador: a tela muda sozinha (pedido do momento) ou mostra "Abrir". */
export const DestinoDaMensagem = Type.Object(
  {
    caminho: Texto(500, "O caminho dentro do Mago OS, começando por /."),
    rotulo: Texto(120, "O nome do lugar, para o cartão Abrir."),
  },
  { additionalProperties: false },
);
export type DestinoDaMensagem = Static<typeof DestinoDaMensagem>;

/** O caminho é do próprio Mago OS (começa por uma barra só): nada de endereço de fora. */
export const caminhoInterno = (caminho: string) => /^\/(?!\/)[^\s\\]*$/.test(caminho);

export const RespostaDoRascunho = Type.Object(
  { rascunho: OuNulo(RascunhoDeFormulario) },
  { additionalProperties: false },
);
