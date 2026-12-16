/**
 * Chamados do atendimento (M11-01, decisão 0102): o pedido do cliente, com número, dono, prioridade, situação e a linha
 * do tempo. O chamado é separado da conversa (decisão A da spec do M11): pode juntar várias conversas e existir sem
 * nenhuma.
 *
 * Regras:
 * 1. Número sequencial por empresa (#1, #2...), que nunca se repete.
 * 2. Nada sem dono (regra 13): todo chamado tem uma pessoa responsável ativa. Quando um agente atende, a pessoa
 *    responsável é quem responde pelo agente no chamado. Sem responsável escolhido, fica com quem abriu; aberto por
 *    agente, pela API ou pelo sistema, com o responsável pelo contato, o gestor da área atendimento ou um administrador.
 * 3. Situações: novo, aberto, esperando o cliente, esperando terceiros, resolvido e fechado. "Novo" vira "aberto" na
 *    primeira ação da equipe. Resolvido sem resposta do cliente vira fechado sozinho depois dos dias da empresa (padrão
 *    3). Fechado não muda mais: a resposta do cliente abre outro chamado, ligado a ele (M11-04).
 * 4. O texto do chamado, das respostas e das notas é dado pessoal: nunca vai à auditoria nem aos registros.
 */
import { type Static, Type } from "typebox";
import { conferir, DataHora, Dia, Id, OuNulo, type Problema, Texto } from "../comum.ts";
import { TipoDeComprovante } from "../financeiro/lancamentos.ts";
import {
  MAXIMO_DE_DIAS_ENTRE_PESQUISAS,
  MAXIMO_DE_MINUTOS_ANTES_DA_PESQUISA,
  PesquisaDeSatisfacao,
} from "./satisfacao.ts";

export const PRIORIDADES_DO_CHAMADO = ["baixa", "normal", "alta", "urgente"] as const;
export const PrioridadeDoChamado = Type.Enum(PRIORIDADES_DO_CHAMADO, {
  description: "baixa, normal, alta ou urgente.",
});
export type PrioridadeDoChamado = Static<typeof PrioridadeDoChamado>;

export const NOMES_DAS_PRIORIDADES_DO_CHAMADO: Record<PrioridadeDoChamado, string> = {
  baixa: "Baixa",
  normal: "Normal",
  alta: "Alta",
  urgente: "Urgente",
};

export const SITUACOES_DO_CHAMADO = [
  "novo",
  "aberto",
  "esperando_cliente",
  "esperando_terceiros",
  "resolvido",
  "fechado",
] as const;
export const SituacaoDoChamado = Type.Enum(SITUACOES_DO_CHAMADO, {
  description: "novo, aberto, esperando_cliente, esperando_terceiros, resolvido ou fechado.",
});
export type SituacaoDoChamado = Static<typeof SituacaoDoChamado>;

export const NOMES_DAS_SITUACOES_DO_CHAMADO: Record<SituacaoDoChamado, string> = {
  novo: "Novo",
  aberto: "Aberto",
  esperando_cliente: "Esperando o cliente",
  esperando_terceiros: "Esperando terceiros",
  resolvido: "Resolvido",
  fechado: "Fechado",
};

/** As situações em que o chamado ainda pede trabalho (o prazo do M11-02 conta nas três primeiras). */
export const SITUACOES_EM_ANDAMENTO: readonly SituacaoDoChamado[] = [
  "novo",
  "aberto",
  "esperando_cliente",
  "esperando_terceiros",
];

/** As situações que uma pessoa escolhe à mão ("novo" é só do começo). */
export const SITUACOES_ESCOLHIDAS = [
  "aberto",
  "esperando_cliente",
  "esperando_terceiros",
  "resolvido",
  "fechado",
] as const;
export const SituacaoEscolhida = Type.Enum(SITUACOES_ESCOLHIDAS);
export type SituacaoEscolhida = Static<typeof SituacaoEscolhida>;

export const ORIGENS_DO_CHAMADO = [
  "equipe",
  "conversa",
  "portal",
  "central",
  "agente",
  "api",
  "plataforma",
] as const;
export const OrigemDoChamado = Type.Enum(ORIGENS_DO_CHAMADO, {
  description:
    "equipe, conversa, portal, central (de ajuda), agente, api ou plataforma (o suporte da plataforma).",
});
export type OrigemDoChamado = Static<typeof OrigemDoChamado>;

/** Dias que um chamado resolvido espera a resposta do cliente antes de fechar sozinho. */
export const DIAS_PARA_FECHAR_PADRAO = 3;
export const MAXIMO_DE_DIAS_PARA_FECHAR = 30;
export const MAXIMO_DE_CONVERSAS_NO_CHAMADO = 20;
export const TAMANHO_DO_TEXTO_DO_CHAMADO = 10_000;

const Titulo = Texto(200, "Do que se trata (ex.: Não consigo emitir a segunda via).");
const TextoDoChamado = Type.String({ maxLength: TAMANHO_DO_TEXTO_DO_CHAMADO });
const TextoEscrito = Texto(TAMANHO_DO_TEXTO_DO_CHAMADO, "O texto.");
const Referencia = Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false });

/** O prazo de um chamado (nulo quando a prioridade não tem prazo nenhum). */
export const PrazoDoChamado = Type.Object(
  {
    /** Até quando responder pela primeira vez (nulo: já respondeu, sem prazo ou relógio parado). */
    responderAte: OuNulo(DataHora),
    /** Até quando resolver (nulo: sem prazo, resolvido ou relógio parado). */
    resolverAte: OuNulo(DataHora),
    /** O relógio está parado (esperando o cliente, terceiros ou resolvido). */
    parado: Type.Boolean(),
    estourouResposta: Type.Boolean(),
    estourouSolucao: Type.Boolean(),
    /** Passou do momento do aviso da empresa (80% do prazo, por padrão) e ainda não estourou (M11-03: a cor). */
    perto: Type.Boolean(),
  },
  { additionalProperties: false },
);
export type PrazoDoChamado = Static<typeof PrazoDoChamado>;

/** Os itens a que o chamado pode estar ligado, além das conversas. */
export const VinculosDoChamado = Type.Object(
  {
    negocioId: OuNulo(Id),
    projetoId: OuNulo(Id),
    contratoId: OuNulo(Id),
    lancamentoId: OuNulo(Id),
  },
  { additionalProperties: false },
);
export type VinculosDoChamado = Static<typeof VinculosDoChamado>;

export const ResumoDoChamado = Type.Object(
  {
    id: Id,
    numero: Type.Integer({ minimum: 1 }),
    titulo: Titulo,
    contato: Referencia,
    organizacao: OuNulo(Referencia),
    prioridade: PrioridadeDoChamado,
    situacao: SituacaoDoChamado,
    responsavel: Referencia,
    agente: OuNulo(Referencia),
    origem: OrigemDoChamado,
    /** A categoria e a fila (M11-02). */
    categoria: OuNulo(Referencia),
    fila: OuNulo(Referencia),
    /** Ninguém pegou ainda: está com quem cuida da fila até alguém da fila pegar (M11-02). */
    naFila: Type.Boolean(),
    prazo: OuNulo(PrazoDoChamado),
    criadoEm: DataHora,
    atualizadoEm: DataHora,
  },
  { additionalProperties: false, description: "Um chamado na lista." },
);
export type ResumoDoChamado = Static<typeof ResumoDoChamado>;

export const Chamado = Type.Object(
  {
    ...ResumoDoChamado.properties,
    descricao: TextoDoChamado,
    vinculos: VinculosDoChamado,
    conversaIds: Type.Array(Id, { maxItems: MAXIMO_DE_CONVERSAS_NO_CHAMADO }),
    /** O chamado fechado de que este nasceu (a resposta do cliente depois de fechado). */
    chamadoAnterior: OuNulo(Type.Object({ id: Id, numero: Type.Integer() }, { additionalProperties: false })),
    /** Juntado a outro chamado do mesmo contato (M11-03): fechado, a conversa segue no outro. */
    juntadoEm: OuNulo(Type.Object({ id: Id, numero: Type.Integer() }, { additionalProperties: false })),
    /** Nasceu da divisão de outro chamado (M11-03). */
    divididoDe: OuNulo(Type.Object({ id: Id, numero: Type.Integer() }, { additionalProperties: false })),
    primeiraRespostaEm: OuNulo(DataHora),
    resolvidoEm: OuNulo(DataHora),
    fechadoEm: OuNulo(DataHora),
  },
  { additionalProperties: false, description: "Um chamado com os detalhes." },
);
export type Chamado = Static<typeof Chamado>;

export const TIPOS_DE_ACONTECIMENTO_DO_CHAMADO = [
  "criou",
  "resposta",
  "nota",
  "mensagem_do_cliente",
  "mudou",
  "ligou",
  "desligou",
  "reabriu",
  "fechou_sozinho",
  "anexou",
  // M11-03: juntar e dividir chamados e a tarefa criada a partir do chamado.
  "juntou",
  "foi_juntado",
  "dividiu",
  "veio_de",
  "criou_tarefa",
  // Decisão 0119: quem anexou (ou o administrador e o gestor do atendimento) apagou um arquivo.
  "apagou_anexo",
] as const;
export const TipoDeAcontecimentoDoChamado = Type.Enum(TIPOS_DE_ACONTECIMENTO_DO_CHAMADO);
export type TipoDeAcontecimentoDoChamado = Static<typeof TipoDeAcontecimentoDoChamado>;

/** Quem fez cada coisa no chamado: o contato, uma pessoa da equipe, um agente ou o próprio Mago OS. */
export const AutorNoChamado = Type.Union([
  Type.Object(
    { tipo: Type.Literal("contato"), id: Id, nome: Type.String() },
    { additionalProperties: false },
  ),
  Type.Object({ tipo: Type.Literal("pessoa"), id: Id, nome: Type.String() }, { additionalProperties: false }),
  Type.Object({ tipo: Type.Literal("agente"), id: Id, nome: Type.String() }, { additionalProperties: false }),
  Type.Object({ tipo: Type.Literal("sistema") }, { additionalProperties: false }),
]);
export type AutorNoChamado = Static<typeof AutorNoChamado>;

export const AcontecimentoDoChamado = Type.Object(
  {
    id: Id,
    tipo: TipoDeAcontecimentoDoChamado,
    autor: AutorNoChamado,
    /** O texto da resposta, da nota ou da mensagem do cliente (nulo nos outros). */
    texto: OuNulo(Type.String()),
    /** O que mudou: campos com o antes e o depois, o item ligado ou desligado (sem texto livre). */
    detalhes: Type.Record(Type.String(), Type.Unknown()),
    em: DataHora,
  },
  { additionalProperties: false },
);
export type AcontecimentoDoChamado = Static<typeof AcontecimentoDoChamado>;

/**
 * Abrir um chamado. Sem responsável: com a fila (ou a categoria, que tem fila) escolhida, a fila distribui; senão fica
 * com quem abriu (pessoa); aberto por agente, pela API de agente ou pelo sistema, a fila padrão distribui.
 */
export const PedidoDeChamado = Type.Object(
  {
    titulo: Titulo,
    descricao: Type.Optional(TextoDoChamado),
    contatoId: Id,
    organizacaoId: Type.Optional(OuNulo(Id)),
    prioridade: Type.Optional(PrioridadeDoChamado),
    categoriaId: Type.Optional(OuNulo(Id)),
    filaId: Type.Optional(OuNulo(Id)),
    responsavelPessoaId: Type.Optional(OuNulo(Id)),
    agenteId: Type.Optional(OuNulo(Id)),
    negocioId: Type.Optional(OuNulo(Id)),
    projetoId: Type.Optional(OuNulo(Id)),
    contratoId: Type.Optional(OuNulo(Id)),
    lancamentoId: Type.Optional(OuNulo(Id)),
    conversaId: Type.Optional(OuNulo(Id)),
  },
  { additionalProperties: false },
);
export type PedidoDeChamado = Static<typeof PedidoDeChamado>;

export function conferirPedidoDeChamado(valor: unknown) {
  return conferir(PedidoDeChamado, valor);
}

/**
 * Abrir o chamado de uma conversa (M11-04), pelo botão "Abrir chamado" da caixa: o título (sem ele, a primeira mensagem
 * do cliente), a categoria e a prioridade. As últimas mensagens vão para a descrição e a conversa fica ligada. A conversa
 * que já tem um chamado em andamento não abre outro: a resposta traz o que já existia, com `novo` falso.
 */
export const PedidoDeChamadoDaConversa = Type.Object(
  {
    titulo: Type.Optional(Titulo),
    categoriaId: Type.Optional(OuNulo(Id)),
    prioridade: Type.Optional(PrioridadeDoChamado),
  },
  { additionalProperties: false },
);
export type PedidoDeChamadoDaConversa = Static<typeof PedidoDeChamadoDaConversa>;

/** Quantas mensagens da conversa o botão "Abrir chamado" leva para a descrição. */
export const MENSAGENS_LEVADAS_AO_CHAMADO = 10;

/** Mudar um chamado: só o que vier muda. */
export const PedidoDeMudarChamado = Type.Partial(
  Type.Object(
    {
      titulo: Titulo,
      descricao: TextoDoChamado,
      organizacaoId: OuNulo(Id),
      prioridade: PrioridadeDoChamado,
      situacao: SituacaoEscolhida,
      categoriaId: OuNulo(Id),
      /** Mudar de fila sem escolher o responsável: a fila nova distribui. */
      filaId: Id,
      responsavelPessoaId: Id,
      agenteId: OuNulo(Id),
      negocioId: OuNulo(Id),
      projetoId: OuNulo(Id),
      contratoId: OuNulo(Id),
      lancamentoId: OuNulo(Id),
    },
    { additionalProperties: false },
  ),
);
export type PedidoDeMudarChamado = Static<typeof PedidoDeMudarChamado>;

export function conferirPedidoDeMudarChamado(valor: unknown) {
  return conferir(PedidoDeMudarChamado, valor, [
    (p): Problema[] => (Object.keys(p).length === 0 ? [{ caminho: "/", mensagem: "nada para mudar" }] : []),
  ]);
}

/**
 * Por onde a resposta chega ao cliente (M11-03): conversa (pela conversa ligada ao chamado, no WhatsApp ou no balão do
 * site), email (pela fila dos e-mails ao cliente, com o nome e o logo da empresa) ou portal (fica no chamado e o
 * cliente vê no portal, M11-08).
 */
export const CANAIS_DA_RESPOSTA = ["conversa", "email", "portal"] as const;
export const CanalDaResposta = Type.Enum(CANAIS_DA_RESPOSTA, {
  description: "conversa (a conversa ligada ao chamado), email ou portal (fica só no chamado).",
});
export type CanalDaResposta = Static<typeof CanalDaResposta>;

/** Escrever no chamado: a resposta ao cliente ou a nota interna (só a equipe vê). */
export const PedidoDeEscreverNoChamado = Type.Object(
  {
    tipo: Type.Enum(["resposta", "nota"] as const, {
      description: "resposta (o cliente vê) ou nota (só a equipe vê).",
    }),
    texto: TextoEscrito,
    /** Só na resposta. Sem canal, a resposta fica no chamado (portal). */
    canal: Type.Optional(CanalDaResposta),
    /** Na resposta pela conversa: qual das conversas ligadas (sem ela, a mais recente aberta). */
    conversaId: Type.Optional(Id),
  },
  { additionalProperties: false },
);
export type PedidoDeEscreverNoChamado = Static<typeof PedidoDeEscreverNoChamado>;

/** Ligar ou desligar uma conversa do chamado. */
export const PedidoDeConversaNoChamado = Type.Object(
  { conversaId: Id, ligar: Type.Boolean() },
  { additionalProperties: false },
);
export type PedidoDeConversaNoChamado = Static<typeof PedidoDeConversaNoChamado>;

export const FiltroDeChamados = Type.Object(
  {
    situacao: Type.Optional(Type.Union([SituacaoDoChamado, Type.Literal("em_andamento")])),
    prioridade: Type.Optional(PrioridadeDoChamado),
    categoriaId: Type.Optional(Id),
    filaId: Type.Optional(Id),
    /** Só os que ninguém pegou ainda. */
    naFila: Type.Optional(Type.Boolean()),
    /** perto: passou do aviso e ainda não estourou; estourado: passou do prazo; hoje: o prazo vence hoje. */
    prazo: Type.Optional(Type.Enum(["perto", "estourado", "hoje"] as const)),
    /** Só os das filas em que quem olha está (M11-03). */
    minhasFilas: Type.Optional(Type.Boolean()),
    /** Abertos a partir deste dia e até este dia, no fuso da empresa (M11-03). */
    criadoDe: Type.Optional(Dia),
    criadoAte: Type.Optional(Dia),
    responsavelPessoaId: Type.Optional(Id),
    agenteId: Type.Optional(Id),
    contatoId: Type.Optional(Id),
    organizacaoId: Type.Optional(Id),
    negocioId: Type.Optional(Id),
    projetoId: Type.Optional(Id),
    contratoId: Type.Optional(Id),
    lancamentoId: Type.Optional(Id),
    conversaId: Type.Optional(Id),
    texto: Type.Optional(Type.String({ maxLength: 100 })),
  },
  { additionalProperties: false },
);
export type FiltroDeChamados = Static<typeof FiltroDeChamados>;

/** As configurações do atendimento da empresa (o M11-02 acrescenta filas, prazos e o horário). */
export const ConfiguracaoDoAtendimento = Type.Object(
  {
    diasParaFechar: Type.Integer({
      minimum: 1,
      maximum: MAXIMO_DE_DIAS_PARA_FECHAR,
      description: "Dias que o chamado resolvido espera a resposta do cliente antes de fechar sozinho.",
    }),
    /** O agente de suporte (M11-05, decisão 0107): faz a triagem do chamado novo sem categoria. Nulo: sem triagem. */
    agenteDeSuporteId: Type.Optional(OuNulo(Id)),
    /** A pesquisa de satisfação (M11-11, decisão 0114): cada uma nasce desligada. */
    pesquisaDoChamado: Type.Boolean({ description: "Pergunta a nota depois do chamado resolvido." }),
    pesquisaDaEntrega: Type.Boolean({ description: "Pergunta a nota depois da entrega aprovada no portal." }),
    pesquisaDaConversa: Type.Boolean({
      description: "Pergunta a nota depois da conversa encerrada pelo agente.",
    }),
    minutosAntesDaPesquisa: Type.Integer({
      minimum: 0,
      maximum: MAXIMO_DE_MINUTOS_ANTES_DA_PESQUISA,
      description: "A espera depois do fim do atendimento, em minutos.",
    }),
    diasEntrePesquisas: Type.Integer({
      minimum: 1,
      maximum: MAXIMO_DE_DIAS_ENTRE_PESQUISAS,
      description: "No máximo uma pesquisa por contato a cada tantos dias.",
    }),
  },
  { additionalProperties: false },
);
export type ConfiguracaoDoAtendimento = Static<typeof ConfiguracaoDoAtendimento>;

/** Mudar a configuração: só o que vier muda. */
export const PedidoDeConfiguracaoDoAtendimento = Type.Partial(ConfiguracaoDoAtendimento, {
  additionalProperties: false,
});
export type PedidoDeConfiguracaoDoAtendimento = Static<typeof PedidoDeConfiguracaoDoAtendimento>;

/** Os anexos do chamado (M11-01): imagens e PDF, até 25 MB cada, conferidos pelo antivírus. */
export const MAXIMO_DE_ANEXOS_NO_CHAMADO = 20;
export const TipoDeAnexoDoChamado = TipoDeComprovante;
export type TipoDeAnexoDoChamado = Static<typeof TipoDeAnexoDoChamado>;

export const AnexoDoChamado = Type.Object(
  {
    id: Id,
    nome: Type.String(),
    tipo: TipoDeAnexoDoChamado,
    tamanho: Type.Integer(),
    enviadoEm: DataHora,
    /** Quem anexou: a pessoa da equipe, o agente ou o contato (nulo se o registro de quem anexou já saiu). */
    enviadoPor: OuNulo(
      Type.Object(
        {
          /** O id da pessoa, do agente ou do contato (a tela usa para saber se foi a própria pessoa). */
          id: Id,
          nome: Type.String(),
          lado: Type.Union([Type.Literal("equipe"), Type.Literal("agente"), Type.Literal("contato")]),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);
export type AnexoDoChamado = Static<typeof AnexoDoChamado>;

export const PedidoDeAnexoDoChamado = Type.Object(
  {
    nome: Texto(200, "Nome do arquivo."),
    tipo: TipoDeAnexoDoChamado,
    arquivo: Type.String({ minLength: 4, description: "O arquivo em base64 (até 25 MB)." }),
  },
  { additionalProperties: false },
);
export type PedidoDeAnexoDoChamado = Static<typeof PedidoDeAnexoDoChamado>;

/** Por onde a resposta pode sair: as conversas ligadas e o e-mail do contato (mascarado). */
export const OndeResponder = Type.Object(
  {
    conversas: Type.Array(
      Type.Object(
        {
          id: Id,
          canal: Type.String({ description: "O nome do canal (ex.: WhatsApp do suporte)." }),
          provedor: Type.String({ description: "evolution (WhatsApp), site (balão) ou outro." }),
          aberta: Type.Boolean({ description: "Resolvida não recebe resposta (reabra pela conversa)." }),
        },
        { additionalProperties: false },
      ),
    ),
    email: OuNulo(Type.String({ description: "O e-mail do contato, mascarado (nulo: não tem)." })),
  },
  { additionalProperties: false },
);
export type OndeResponder = Static<typeof OndeResponder>;

export const TarefaDoChamado = Type.Object(
  {
    id: Id,
    titulo: Type.String(),
    status: Type.String({ description: "O status da tarefa." }),
    responsavel: OuNulo(Referencia),
  },
  { additionalProperties: false },
);
export type TarefaDoChamado = Static<typeof TarefaDoChamado>;

/** Juntar chamados repetidos do mesmo contato neste (M11-03): os outros fecham e as conversas vêm para cá. */
export const MAXIMO_DE_CHAMADOS_PARA_JUNTAR = 10;
export const PedidoDeJuntarChamados = Type.Object(
  {
    chamadoIds: Type.Array(Id, { minItems: 1, maxItems: MAXIMO_DE_CHAMADOS_PARA_JUNTAR, uniqueItems: true }),
  },
  { additionalProperties: false },
);
export type PedidoDeJuntarChamados = Static<typeof PedidoDeJuntarChamados>;

/** Dividir: um chamado novo do mesmo contato, com os mesmos itens ligados (M11-03). Sem fila nem responsável, a fila deste distribui. */
export const PedidoDeDividirChamado = Type.Object(
  {
    titulo: Titulo,
    descricao: Type.Optional(TextoDoChamado),
    prioridade: Type.Optional(PrioridadeDoChamado),
    categoriaId: Type.Optional(OuNulo(Id)),
    filaId: Type.Optional(OuNulo(Id)),
    responsavelPessoaId: Type.Optional(OuNulo(Id)),
  },
  { additionalProperties: false },
);
export type PedidoDeDividirChamado = Static<typeof PedidoDeDividirChamado>;

/** A tarefa criada a partir do chamado (M11-03): ligada a ele e ao contato. Sem responsável, a do chamado. */
export const PedidoDeTarefaDoChamado = Type.Object(
  {
    titulo: Texto(200, "O que fazer."),
    descricao: Type.Optional(Type.String({ maxLength: 4000 })),
    responsavelPessoaId: Type.Optional(OuNulo(Id)),
    prazo: Type.Optional(OuNulo(Dia)),
  },
  { additionalProperties: false },
);
export type PedidoDeTarefaDoChamado = Static<typeof PedidoDeTarefaDoChamado>;

/** O chamado com a linha do tempo e os anexos (a tela, a API e as ferramentas dos agentes). */
/**
 * A resposta do agente que espera uma pessoa (M11-05, decisão 0106): o canal da conversa em "sugere", o e-mail e o
 * portal. A pessoa envia (com ou sem mudança) ou descarta; uma pendente por chamado.
 */
export const SugestaoDoChamado = Type.Object(
  {
    id: Id,
    agente: OuNulo(Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false })),
    canal: CanalDaResposta,
    conversaId: OuNulo(Id),
    texto: Type.String(),
    criadaEm: DataHora,
  },
  { additionalProperties: false },
);
export type SugestaoDoChamado = Static<typeof SugestaoDoChamado>;

/** Enviar a sugestão do agente: com o texto mudado pela pessoa, ou como veio. */
export const PedidoDeEnviarSugestaoDoChamado = Type.Object(
  { texto: Type.Optional(TextoEscrito) },
  { additionalProperties: false },
);
export type PedidoDeEnviarSugestaoDoChamado = Static<typeof PedidoDeEnviarSugestaoDoChamado>;

export const ChamadoCompleto = Type.Object(
  {
    chamado: Chamado,
    acontecimentos: Type.Array(AcontecimentoDoChamado),
    anexos: Type.Array(AnexoDoChamado),
    /** Por onde a resposta pode sair (M11-03). */
    ondeResponder: OndeResponder,
    /** As tarefas criadas a partir do chamado (M11-03). */
    tarefas: Type.Array(TarefaDoChamado),
    /** A resposta do agente que espera uma pessoa (M11-05). */
    sugestao: Type.Optional(OuNulo(SugestaoDoChamado)),
    /** A pesquisa de satisfação do chamado (M11-11). */
    satisfacao: Type.Optional(OuNulo(PesquisaDeSatisfacao)),
  },
  { additionalProperties: false },
);
export type ChamadoCompleto = Static<typeof ChamadoCompleto>;

/** Entradas das ferramentas dos agentes (regra 12). Responder ao cliente (M11-05) segue o modo do canal. */
export const EntradaDeVerChamado = Type.Object({ chamadoId: Id }, { additionalProperties: false });
export const EntradaDeNotaNoChamado = Type.Object(
  { chamadoId: Id, texto: Texto(TAMANHO_DO_TEXTO_DO_CHAMADO, "A nota interna (o cliente não vê).") },
  { additionalProperties: false },
);
export const EntradaDeResponderChamado = Type.Object(
  {
    chamadoId: Id,
    texto: Texto(4096, "A resposta ao cliente, no tom da empresa."),
    canal: Type.Optional(CanalDaResposta),
    /** Na conversa: qual das conversas ligadas (sem ela, a mais recente aberta). */
    conversaId: Type.Optional(Id),
  },
  { additionalProperties: false },
);
export type EntradaDeResponderChamado = Static<typeof EntradaDeResponderChamado>;
export const EntradaDeMudarSituacaoDoChamado = Type.Object(
  { chamadoId: Id, situacao: SituacaoEscolhida },
  { additionalProperties: false },
);
