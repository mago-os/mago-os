/**
 * A voz em tempo real paga com o coordenador (M12-16, decisão 0134): o aparelho conversa direto com o provedor de voz
 * (OpenAI, ElevenLabs ou Google) por uma chave temporária que o servidor cria, e o coordenador continua o cérebro: o
 * modelo de voz só conversa e tem três ferramentas (pedir ao coordenador, confirmar e cancelar a ação guardada). O
 * gasto é medido pelo tempo de sessão, e a empresa escolhe quem pode usar e o limite mensal. Sem conta, sem liberação
 * ou no limite, a conversa fica em texto (decisão 0141: a voz do aparelho saiu).
 */
import { type Static, Type } from "typebox";
import { conferir, DataHora, Id, OuNulo, type Problema, type Regra } from "../comum.ts";

// Quem pode usar (Agentes › Voz) ------------------------------------------------------------------------------------

export const QUEM_USA_A_VOZ_EM_TEMPO_REAL = ["ninguem", "todos", "alguns"] as const;
export const QuemUsaAVozEmTempoReal = Type.Union(
  [Type.Literal("ninguem"), Type.Literal("todos"), Type.Literal("alguns")],
  { description: "ninguem (o padrão), todos ou alguns (os perfis e as pessoas da lista)." },
);
export type QuemUsaAVozEmTempoReal = Static<typeof QuemUsaAVozEmTempoReal>;

export const PerfilQueUsaAVoz = Type.Union([
  Type.Literal("administrador"),
  Type.Literal("gestor_area"),
  Type.Literal("funcionario"),
]);
export type PerfilQueUsaAVoz = Static<typeof PerfilQueUsaAVoz>;

/** O nome da voz no provedor (ex.: marin, coral) ou, na ElevenLabs, o id da voz da biblioteca. */
export const NomeDaVozEmTempoReal = Type.String({ minLength: 1, maxLength: 60, pattern: "^[A-Za-z0-9_-]+$" });

// O rosto da conversa (M12-18, decisão 0136) ---------------------------------------------------------------------

/** Os rostos futuristas, em cor e luz (decisão 0148). */
export const PERSONAGENS_FUTURISTAS = [
  "mago_neon",
  "rede",
  "holograma",
  "androide",
  "aurora",
  "aneis",
  "circuito",
  "galaxia",
] as const;
/** Os personagens da galeria, todos desenhados no navegador, sem custo: os futuristas e os de pontos. */
export const PERSONAGENS = [
  ...PERSONAGENS_FUTURISTAS,
  "mago",
  "robo",
  "coruja",
  "gato",
  "cachorro",
  "leao",
  "senhor",
  "mulher",
  "homem",
  "alienigena",
  "esfera",
  "onda",
] as const;
export type Personagem = (typeof PERSONAGENS)[number];
export const Personagem = Type.Unsafe<Personagem>(
  Type.Union(
    PERSONAGENS.map((p) => Type.Literal(p)),
    { description: "O personagem do rosto animado da conversa." },
  ),
);
export const NOMES_DOS_PERSONAGENS: Record<Personagem, string> = {
  mago_neon: "Mago neon",
  rede: "Rede neural",
  holograma: "Holograma",
  androide: "Androide",
  aurora: "Aurora",
  aneis: "Anéis",
  circuito: "Circuito",
  galaxia: "Galáxia",
  mago: "Mago",
  robo: "Robô",
  coruja: "Coruja",
  gato: "Gato",
  cachorro: "Cachorro",
  leao: "Leão",
  senhor: "Senhor de idade",
  mulher: "Mulher",
  homem: "Homem",
  alienigena: "Alienígena",
  esfera: "Esfera",
  onda: "Onda",
};
/** A escolha da pessoa: um personagem ou "desligado" (fica só o ícone). */
export const RostoDaConversa = Type.Union([Personagem, Type.Literal("desligado")]);
export type RostoDaConversa = Static<typeof RostoDaConversa>;

/** O limite mensal da voz em tempo real, em centavos de dólar (US$ 20 = 2000). */
export const LimiteDaVoz = Type.Integer({ minimum: 0, maximum: 10_000_000 });

export const ConfiguracaoDeVoz = Type.Object(
  {
    tempoReal: QuemUsaAVozEmTempoReal,
    perfis: Type.Array(PerfilQueUsaAVoz, { maxItems: 3, uniqueItems: true }),
    pessoas: Type.Array(Id, { maxItems: 500, uniqueItems: true }),
    /** A voz do provedor (nula: a padrão dele). */
    voz: OuNulo(NomeDaVozEmTempoReal),
    /** Nulo: sem limite próprio (o teto de IA da empresa continua valendo). */
    limiteMensal: OuNulo(LimiteDaVoz),
    /** M12-18: o personagem padrão da empresa (sem o campo, fica o que estava). */
    personagem: Type.Optional(Personagem),
    /** M12-18: se cada pessoa pode escolher o próprio personagem (sem o campo, fica o que estava). */
    pessoasEscolhemPersonagem: Type.Optional(Type.Boolean()),
    /** Decisão 0147: se cada pessoa pode escolher como chamar o coordenador (sem o campo, fica o que estava). */
    pessoasEscolhemNome: Type.Optional(Type.Boolean()),
  },
  {
    additionalProperties: false,
    description: "Quem pode usar a voz em tempo real, o limite mensal e o rosto.",
  },
);
export type ConfiguracaoDeVoz = Static<typeof ConfiguracaoDeVoz>;

export const regrasDaConfiguracaoDeVoz: Regra<ConfiguracaoDeVoz>[] = [
  (c): Problema[] =>
    c.tempoReal === "alguns" && c.perfis.length === 0 && c.pessoas.length === 0
      ? [{ caminho: "/perfis", mensagem: "escolha ao menos um perfil ou uma pessoa" }]
      : [],
];

export function conferirConfiguracaoDeVoz(valor: unknown) {
  return conferir(ConfiguracaoDeVoz, valor, regrasDaConfiguracaoDeVoz);
}

export const CONFIGURACAO_DE_VOZ_PADRAO: ConfiguracaoDeVoz = {
  tempoReal: "ninguem",
  perfis: [],
  pessoas: [],
  voz: null,
  limiteMensal: null,
  personagem: "mago",
  pessoasEscolhemPersonagem: true,
  pessoasEscolhemNome: false,
};

/** A tela Agentes › Voz: a configuração, a conta (se houver) e o gasto do mês. */
export const PainelDaVoz = Type.Object(
  {
    configuracao: ConfiguracaoDeVoz,
    /** A conta da voz em tempo real (nula: nenhuma; a tela leva para Contas de IA). */
    conta: OuNulo(
      Type.Object(
        { id: Id, nome: Type.String(), provedor: Type.String(), modelo: Type.String() },
        { additionalProperties: false },
      ),
    ),
    /** O gasto do mês com a voz em tempo real, em microdólares, e os minutos. */
    gastoDoMes: Type.Integer({ minimum: 0 }),
    minutosDoMes: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);
export type PainelDaVoz = Static<typeof PainelDaVoz>;

// A escolha de cada pessoa ------------------------------------------------------------------------------------------

/** Decisão 0147: como a pessoa chama o coordenador (de 1 a 40 caracteres, sem quebra de linha). */
export const NomeDoCoordenador = Type.String({
  minLength: 1,
  maxLength: 40,
  pattern: "^[^\\n\\r\\t]*\\S[^\\n\\r\\t]*$",
});
export type NomeDoCoordenador = Static<typeof NomeDoCoordenador>;

/** Decisão 0141: a voz do aparelho saiu; sem a voz em tempo real, a conversa fica em texto. */
export const VOZES_DA_CONVERSA = ["texto", "tempo_real"] as const;
export const VozDaConversa = Type.Union([Type.Literal("texto"), Type.Literal("tempo_real")], {
  description: "texto (o padrão, sem voz) ou tempo_real (paga, se a empresa liberar).",
});
export type VozDaConversa = Static<typeof VozDaConversa>;

export const PedidoDePreferenciaDeVoz = Type.Object(
  {
    /** Sem o campo, a voz fica a que estava. */
    voz: Type.Optional(VozDaConversa),
    aceitoOAviso: Type.Optional(Type.Literal(true)),
    /** M12-18: o personagem da pessoa, "desligado" (só o ícone) ou nulo (volta ao padrão da empresa). */
    rosto: Type.Optional(OuNulo(RostoDaConversa)),
    /** Decisão 0147: como a pessoa chama o coordenador, ou nulo (volta ao nome da empresa). */
    nomeDoCoordenador: Type.Optional(OuNulo(NomeDoCoordenador)),
  },
  { additionalProperties: false },
);
export type PedidoDePreferenciaDeVoz = Static<typeof PedidoDePreferenciaDeVoz>;

/** O que a pessoa pode usar agora: a escolha dela e se a voz em tempo real está liberada (ou por que não). */
export const MinhaVoz = Type.Object(
  {
    preferencia: VozDaConversa,
    avisoAceito: Type.Boolean(),
    tempoReal: Type.Object(
      {
        liberada: Type.Boolean(),
        /** Por que não dá agora (sem conta, não liberada, limite), em texto para a tela. */
        motivo: OuNulo(Type.String({ maxLength: 200 })),
        provedor: OuNulo(Type.String()),
      },
      { additionalProperties: false },
    ),
    /** M12-18: o rosto que aparece para a pessoa, a escolha dela, o padrão da empresa e se ela pode escolher. */
    rosto: Type.Object(
      {
        efetivo: RostoDaConversa,
        escolhido: OuNulo(RostoDaConversa),
        padrao: Personagem,
        podeEscolher: Type.Boolean(),
      },
      { additionalProperties: false },
    ),
    /**
     * Decisão 0147: o nome que aparece para a pessoa (efetivo), a escolha dela, o da empresa (o nome do agente) e se
     * ela pode escolher.
     */
    nomeDoCoordenador: Type.Object(
      {
        efetivo: Type.String(),
        escolhido: OuNulo(Type.String()),
        padrao: Type.String(),
        podeEscolher: Type.Boolean(),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);
export type MinhaVoz = Static<typeof MinhaVoz>;

/** O aviso da primeira vez em tempo real (o provedor entra no lugar de {provedor}). */
export const AVISO_DA_VOZ_EM_TEMPO_REAL =
  "Na voz em tempo real, o áudio vai direto do seu aparelho para o provedor de voz ({provedor}), e o gasto entra na conta da empresa.";

export const NOMES_DOS_PROVEDORES_DE_VOZ: Record<string, string> = {
  compativel_openai: "OpenAI",
  elevenlabs: "ElevenLabs",
  google: "Google",
  falso: "provedor de teste",
};

// A sessão ------------------------------------------------------------------------------------------------------------

/**
 * Cada sessão dura até 15 minutos (a tela pede outra e continua) e fecha com 1 minuto sem fala da pessoa. Era 2; passou
 * a 1 em 28/12/2026 (pedido do Sandro): a ElevenLabs puxa assunto a cada 30 segundos de silêncio, e com 1 minuto a voz
 * fala no máximo uma vez antes de fechar.
 */
export const MINUTOS_POR_SESSAO = 15;
export const MINUTOS_SEM_FALA = 1;
export const SEGUNDOS_SEM_SINAL = 120;
/** A chave temporária só serve para conectar. */
export const SEGUNDOS_DA_CHAVE_TEMPORARIA = 60;
/** O aviso aos administradores quando o gasto do mês passa desta fração do limite. */
export const FRACAO_DO_AVISO_DO_LIMITE = 0.8;

/**
 * Como o aparelho conecta: no WebRTC da OpenAI, com a chave temporária no endereço; no WebSocket da ElevenLabs, pelo
 * endereço assinado (as instruções e as ferramentas vão junto, como trocas da conversa); no WebSocket do Google, com
 * o token temporário que travou a configuração. falso: só nos testes.
 */
export const ConexaoDeVoz = Type.Union([
  Type.Object(
    {
      tipo: Type.Literal("openai"),
      endereco: Type.String({ maxLength: 300 }),
      chave: Type.String({ maxLength: 2000 }),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      tipo: Type.Literal("elevenlabs"),
      endereco: Type.String({ maxLength: 2000 }),
      instrucoes: Type.String({ maxLength: 20_000 }),
      voz: OuNulo(Type.String({ maxLength: 60 })),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      tipo: Type.Literal("google"),
      endereco: Type.String({ maxLength: 2000 }),
      modelo: Type.String({ maxLength: 120 }),
    },
    { additionalProperties: false },
  ),
  Type.Object({ tipo: Type.Literal("falso") }, { additionalProperties: false }),
]);
export type ConexaoDeVoz = Static<typeof ConexaoDeVoz>;

export const SessaoDeVoz = Type.Object(
  {
    id: Id,
    provedor: Type.String(),
    modelo: Type.String(),
    conexao: ConexaoDeVoz,
    iniciadaEm: DataHora,
    /** Até quando a sessão vai (15 minutos); depois, a tela abre outra. */
    terminaEm: DataHora,
  },
  { additionalProperties: false },
);
export type SessaoDeVoz = Static<typeof SessaoDeVoz>;

/** A resposta ao minuto avisado pela tela: continua, ou termina (e por quê, para seguir por escrito). */
export const MinutoDaSessao = Type.Object(
  {
    continua: Type.Boolean(),
    motivo: OuNulo(Type.String({ maxLength: 200 })),
  },
  { additionalProperties: false },
);
export type MinutoDaSessao = Static<typeof MinutoDaSessao>;

/**
 * Abrir a sessão. Vazio: a principal (e a reserva, se a principal falhar ao abrir). Com `reserva`: só a reserva,
 * porque a principal abriu mas o provedor fechou a conversa no navegador antes da primeira fala (como a ElevenLabs
 * sem créditos, código 3000); o motivo vai no aviso aos administradores.
 */
export const PedidoDeSessaoDeVoz = Type.Object(
  {
    reserva: Type.Optional(
      Type.Object({ motivo: Type.String({ minLength: 1, maxLength: 300 }) }, { additionalProperties: false }),
    ),
  },
  { additionalProperties: false },
);
export type PedidoDeSessaoDeVoz = Static<typeof PedidoDeSessaoDeVoz>;

export const PedidoDeEncerrarSessao = Type.Object(
  {
    motivo: Type.Union([
      Type.Literal("pessoa_encerrou"),
      Type.Literal("sem_fala"),
      Type.Literal("terminou_o_tempo"),
      Type.Literal("falhou"),
    ]),
  },
  { additionalProperties: false },
);
export type PedidoDeEncerrarSessao = Static<typeof PedidoDeEncerrarSessao>;

export const MOTIVOS_DO_FIM: Record<string, string> = {
  pessoa_encerrou: "A pessoa encerrou.",
  sem_fala: "Dois minutos sem fala.",
  terminou_o_tempo: "Passou dos 15 minutos (a tela abre outra).",
  falhou: "A conexão com o provedor falhou.",
  sem_sinal: "A tela parou de avisar.",
  limite: "Chegou ao limite de gasto.",
};

/** O fim da conversa falada (decisão 0141): sem a voz paga, a conversa segue por escrito. */
export const CONTINUE_POR_ESCRITO = "Continue por escrito.";

/** O texto que a tela mostra no limite do mês. */
export const ACABOU_O_LIMITE_DA_VOZ = `O limite de voz em tempo real deste mês acabou. ${CONTINUE_POR_ESCRITO}`;

// O modelo de voz: as instruções e as três ferramentas, fixadas pelo servidor -----------------------------------------

/**
 * Decisão 0147: a voz se apresenta pelo nome do coordenador (o da empresa ou o que a pessoa escolheu). Sem nome, ou com
 * o nome "Coordenador", fica como antes.
 */
export function instrucoesDaVozEmTempoReal(nome?: string | null): string {
  const limpo = nome?.replace(/\s+/g, " ").trim().slice(0, 40) ?? "";
  const semNome = !limpo || limpo.toLowerCase() === "coordenador";
  const quem = semNome ? "o coordenador do Mago OS" : `${limpo}, o coordenador da empresa no Mago OS`;
  return [
    `Você é ${quem}, numa conversa falada.`,
    `Se perguntarem quem você é, diga que é ${quem}, sem falar em voz, modelo ou provedor.`,
    ...LINHAS_DA_VOZ_EM_TEMPO_REAL,
  ].join("\n");
}

const LINHAS_DA_VOZ_EM_TEMPO_REAL = [
  "Fale na língua em que a pessoa falar. Se não der para saber, fale em português do Brasil.",
  "Fale curto, em frases simples, com no máximo três frases por vez. Nunca leia listas, tabelas, links ou códigos: diga que os detalhes estão na tela.",
  'Para qualquer pedido, consulta, tarefa ou ação da pessoa, chame pedir_ao_coordenador com o pedido nas palavras dela, na língua dela. Enquanto espera, diga só "Um momento". Depois, fale o que o coordenador respondeu (já vem curto, com os detalhes na tela), sem acrescentar nem inventar nada.',
  "Você não tem dados da empresa: nunca invente nomes, valores, datas ou resultados.",
  'Quando a resposta do coordenador pedir confirmação, leia exatamente o resumo e pergunte "Confirma?". Se a pessoa disser sim, chame confirmar_acao; se disser não, chame cancelar_acao.',
  "Cumprimentos e agradecimentos simples você responde sozinho, numa frase.",
  'Se a pessoa ficar calada, não puxe assunto nem pergunte se ela está aí. Se precisar dizer algo no silêncio, diga uma vez só "Estou aqui quando precisar." e depois fique calada até ela falar de novo.',
];

export const INSTRUCOES_DA_VOZ_EM_TEMPO_REAL = instrucoesDaVozEmTempoReal();

export const FERRAMENTAS_DA_VOZ_EM_TEMPO_REAL = [
  {
    nome: "pedir_ao_coordenador",
    descricao:
      "Manda o pedido, a pergunta ou a ação da pessoa ao coordenador do Mago OS e devolve a resposta dele (com as ferramentas, as permissões e as confirmações do sistema).",
    parametros: {
      type: "object",
      properties: { texto: { type: "string", description: "O pedido da pessoa, nas palavras dela." } },
      required: ["texto"],
      additionalProperties: false,
    },
  },
  {
    nome: "confirmar_acao",
    descricao: "A pessoa disse sim à ação que espera a confirmação: roda exatamente a ação guardada.",
    parametros: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    nome: "cancelar_acao",
    descricao: "A pessoa disse não à ação que espera a confirmação: cancela a ação guardada.",
    parametros: { type: "object", properties: {}, additionalProperties: false },
  },
] as const;
export type FerramentaDaVoz = (typeof FERRAMENTAS_DA_VOZ_EM_TEMPO_REAL)[number]["nome"];

export const ACOES_DA_VOZ_EM_TEMPO_REAL = [
  "voz.mudou_configuracao",
  "voz.abriu_sessao",
  "voz.encerrou_sessao",
  "custos.mudou_tempo_real",
] as const;
