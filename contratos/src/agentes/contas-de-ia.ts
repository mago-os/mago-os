/**
 * Contas de IA da empresa (M4-01): as chaves de provedores de IA (Anthropic, OpenAI e compatíveis) que os
 * agentes internos usam, guardadas no cofre interno. Ver docs/decisoes/0021.
 *
 * A chave entra uma vez (ao conectar ou trocar) e nunca mais sai: nem pela tela, nem pela API, nem para o
 * administrador, nem para os agentes. O contrato só mostra os 4 últimos caracteres, para reconhecer a conta.
 * Valores de dinheiro são em centavos de dólar (US$), inteiros, como os provedores cobram.
 *
 * M4-10 (decisão 0022): a conta pode ser por chave de API ou por plano de assinatura (Claude Pro ou Max, ChatGPT).
 * Cumprir a política de cada provedor é responsabilidade do administrador, que aceita os termos ao conectar.
 */
import { type Static, Type } from "typebox";
import { conferir, DataHora, Id, OuNulo, type Problema, type Regra, Texto } from "../comum.ts";

/**
 * Provedores do M4 (decisão 2 da spec). anthropic: a API da Anthropic (chave de API ou plano Claude Pro e Max).
 * compativel_openai: qualquer serviço que fale o formato da OpenAI (OpenAI, OpenRouter, DeepSeek, Groq, Ollama e
 * parecidos), pelo endereço e a chave. chatgpt (M4-10): o plano do ChatGPT, pelo login do Codex, só assinatura.
 * elevenlabs (M12-14, decisão 0132): só voz, por chave de API; não conversa (não tem modelos para os agentes).
 * google (M12-16, decisão 0134): o Gemini, por chave de API do Google AI Studio; por enquanto só a voz em tempo real
 * (os planos de assinatura do Google não liberam a API para outros sistemas). xAI e outros entram depois.
 */
export const PROVEDORES_DE_IA = [
  "anthropic",
  "compativel_openai",
  "chatgpt",
  "elevenlabs",
  "google",
] as const;
export const ProvedorDeIa = Type.Enum(PROVEDORES_DE_IA, {
  description:
    "anthropic, compativel_openai (OpenAI, OpenRouter, DeepSeek, Groq, Ollama e parecidos), chatgpt (só assinatura), elevenlabs (só voz) ou google (Gemini, só a voz em tempo real por enquanto).",
});
export type ProvedorDeIa = Static<typeof ProvedorDeIa>;

/**
 * Como a conta entra no provedor (M4-10). chave_de_api: cobrada por uso, com custo e teto. assinatura: o login de um
 * plano (o token do `claude setup-token`, ou o arquivo de login do Codex para o ChatGPT), sem custo por uso.
 */
export const TIPOS_DE_CREDENCIAL = ["chave_de_api", "assinatura"] as const;
export const TipoDeCredencial = Type.Enum(TIPOS_DE_CREDENCIAL, {
  description:
    "chave_de_api (cobrada por uso) ou assinatura (o login de um plano, por conta e risco do administrador).",
});
export type TipoDeCredencial = Static<typeof TipoDeCredencial>;

/** Quais provedores aceitam cada tipo de credencial. */
export const CREDENCIAIS_DO_PROVEDOR: Record<ProvedorDeIa, readonly TipoDeCredencial[]> = {
  anthropic: ["chave_de_api", "assinatura"],
  compativel_openai: ["chave_de_api"],
  chatgpt: ["assinatura"],
  elevenlabs: ["chave_de_api"],
  google: ["chave_de_api"],
};

/** Os provedores que só falam (voz das respostas ou em tempo real): não têm modelos para os agentes conversarem. */
export const PROVEDORES_SO_DE_VOZ: readonly ProvedorDeIa[] = ["elevenlabs", "google"];

/** Os provedores da voz em tempo real com o coordenador (M12-16), sempre por chave de API. */
export const PROVEDORES_DE_TEMPO_REAL: readonly ProvedorDeIa[] = [
  "compativel_openai",
  "elevenlabs",
  "google",
];

/** Os provedores que falam as respostas dos agentes (M12-14), sempre por chave de API. */
export const PROVEDORES_QUE_FALAM: readonly ProvedorDeIa[] = ["compativel_openai", "elevenlabs"];

/**
 * O aviso que o administrador aceita ao conectar uma assinatura. A versão vai para a auditoria com o aceite: se o
 * texto mudar, a versão sobe.
 */
export const AVISO_DA_ASSINATURA = {
  versao: 1,
  texto:
    "Usar um plano de assinatura fora dos apps do provedor pode ir contra os termos dele e levar ao bloqueio da conta. " +
    "Cada provedor tem uma regra diferente, e o Mago OS não decide por você. Ao conectar, você confirma que leu os " +
    "termos do provedor e assume a responsabilidade pelo uso.",
} as const;

/** ativa: o último teste passou. com_erro: o último teste ou a última chamada falhou (chave errada, sem crédito). */
export const SITUACOES_DA_CONTA_DE_IA = ["ativa", "com_erro"] as const;
export const SituacaoDaContaDeIa = Type.Enum(SITUACOES_DA_CONTA_DE_IA);
export type SituacaoDaContaDeIa = Static<typeof SituacaoDaContaDeIa>;

/**
 * Endereço da API de um provedor compatível com OpenAI (ex.: https://openrouter.ai/api/v1). Sempre https, menos
 * para um Ollama na própria máquina (http://localhost ou 127.0.0.1), útil na edição instalável e nos testes.
 */
export const EnderecoDoProvedor = Type.String({
  maxLength: 300,
  pattern:
    "^(https://[a-z0-9.-]+(:[0-9]{2,5})?(/[A-Za-z0-9._~/-]*)?|http://(localhost|127\\.0\\.0\\.1)(:[0-9]{2,5})?(/[A-Za-z0-9._~/-]*)?)$",
  description: "Endereço da API (https; http só para localhost).",
});

/** A chave de API como a pessoa cola ao conectar ou trocar. Só entra, nunca sai. */
export const ChaveDoProvedor = Type.String({
  minLength: 8,
  maxLength: 400,
  pattern: "^[\\x21-\\x7e]+$",
  description: "Chave do provedor. Só entra: nunca é devolvida pela API.",
  writeOnly: true,
});

/**
 * O que entra no campo "chave": a chave de API (até 400 caracteres, sem espaço) ou o login de um plano de assinatura
 * (o token do `claude setup-token`, ou o conteúdo do arquivo de login do Codex, um JSON de alguns KB). A conferência
 * pelo tipo fica em regrasDoPedido.
 */
export const CredencialDoProvedor = Type.String({
  minLength: 8,
  maxLength: 20_000,
  description: "Chave de API ou login do plano. Só entra: nunca é devolvida pela API.",
  writeOnly: true,
});

/** Centavos de dólar por mês. Sem teto: null. */
export const TetoMensal = Type.Integer({
  minimum: 0,
  maximum: 10_000_000,
  description: "Teto de gasto por mês, em centavos de dólar (US$ 20 = 2000).",
});

/** Nome do modelo como o provedor chama (ex.: claude-sonnet-5-5, gpt-5, deepseek/deepseek-chat). */
export const NomeDoModelo = Type.String({
  minLength: 1,
  maxLength: 120,
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:/@-]*$",
  description: "Nome do modelo no provedor.",
});

const NomeDaConta = Texto(80, "Nome da conta como aparece nas telas (ex.: Anthropic da Nolask).");

export const ContaDeIa = Type.Object(
  {
    id: Id,
    empresaId: Id,
    nome: NomeDaConta,
    provedor: ProvedorDeIa,
    /** Só para compativel_openai. A Anthropic usa o endereço oficial, fixo no código. */
    endereco: OuNulo(EnderecoDoProvedor),
    credencial: TipoDeCredencial,
    /** Os 4 últimos caracteres da chave (ou do token do plano), para reconhecer qual é. */
    finalDaChave: Type.String({ pattern: "^[\\x21-\\x7e]{4}$" }),
    situacao: SituacaoDaContaDeIa,
    /** O que deu errado no último teste ou chamada, em texto curto e sem a chave. */
    ultimoErro: OuNulo(Texto(300, "O que deu errado, sem a chave.")),
    /** Só na chave de API: a assinatura não tem custo por uso. */
    tetoMensal: OuNulo(TetoMensal),
    /** Só na assinatura: quem aceitou o aviso de termos, e quando. */
    termosAceitosPor: OuNulo(Id),
    termosAceitosEm: OuNulo(DataHora),
    /** Só na assinatura: o limite do plano acabou e volta nesta hora (até lá, os agentes usam o reserva). */
    limiteDoPlanoAte: OuNulo(DataHora),
    testadaEm: OuNulo(DataHora),
    /** A conta que transcreve os áudios das conversas (M8-08): o modelo e o preço por minuto (nulo: o de referência). */
    transcricao: Type.Optional(
      OuNulo(
        Type.Object(
          {
            modelo: Type.String({ maxLength: 120 }),
            precoPorMinuto: OuNulo(Type.Integer({ minimum: 0 })),
            /** É a reserva: entra só quando a principal falha (decisão 0142). */
            reserva: Type.Optional(Type.Boolean()),
          },
          { additionalProperties: false },
        ),
      ),
    ),
    /** A conta que fala as respostas dos agentes (M12-14): o modelo de voz e o preço por minuto (nulo: o de referência). */
    voz: Type.Optional(
      OuNulo(
        Type.Object(
          {
            modelo: Type.String({ maxLength: 120 }),
            precoPorMinuto: OuNulo(Type.Integer({ minimum: 0 })),
            /** É a reserva: entra só quando a principal falha ao abrir (decisão 0141). */
            reserva: Type.Optional(Type.Boolean()),
          },
          { additionalProperties: false },
        ),
      ),
    ),
    /** A conta da voz em tempo real com o coordenador (M12-16): o modelo e o preço por minuto (nulo: o de referência). */
    tempoReal: Type.Optional(
      OuNulo(
        Type.Object(
          {
            modelo: Type.String({ maxLength: 120 }),
            precoPorMinuto: OuNulo(Type.Integer({ minimum: 0 })),
            /** É a reserva: entra só quando a principal falha ao abrir (decisão 0141). */
            reserva: Type.Optional(Type.Boolean()),
          },
          { additionalProperties: false },
        ),
      ),
    ),
    criadaPor: Id,
    criadaEm: DataHora,
    atualizadaEm: DataHora,
  },
  { additionalProperties: false, description: "Conta de IA da empresa (sem a chave)." },
);
export type ContaDeIa = Static<typeof ContaDeIa>;

export const regrasDaContaDeIa: Regra<ContaDeIa>[] = [
  (c): Problema[] => {
    if (c.provedor === "compativel_openai" && c.endereco === null) {
      return [{ caminho: "/endereco", mensagem: "provedor compatível com OpenAI precisa do endereço" }];
    }
    if (c.provedor !== "compativel_openai" && c.endereco !== null) {
      return [{ caminho: "/endereco", mensagem: "este provedor usa o endereço oficial" }];
    }
    return [];
  },
  (c): Problema[] =>
    c.situacao === "com_erro" && c.ultimoErro === null
      ? [{ caminho: "/ultimoErro", mensagem: "conta com erro diz qual foi" }]
      : [],
  (c): Problema[] =>
    CREDENCIAIS_DO_PROVEDOR[c.provedor].includes(c.credencial)
      ? []
      : [{ caminho: "/credencial", mensagem: "este provedor não aceita este tipo de credencial" }],
  (c): Problema[] => {
    const aceite = c.termosAceitosPor !== null && c.termosAceitosEm !== null;
    if (c.credencial === "assinatura") {
      const problemas: Problema[] = [];
      if (!aceite)
        problemas.push({ caminho: "/termosAceitosEm", mensagem: "assinatura precisa do aceite dos termos" });
      if (c.tetoMensal !== null)
        problemas.push({ caminho: "/tetoMensal", mensagem: "assinatura não tem teto em dólar" });
      return problemas;
    }
    const problemas: Problema[] = [];
    if (c.termosAceitosPor !== null || c.termosAceitosEm !== null)
      problemas.push({ caminho: "/termosAceitosEm", mensagem: "só a assinatura tem aceite de termos" });
    if (c.limiteDoPlanoAte !== null)
      problemas.push({ caminho: "/limiteDoPlanoAte", mensagem: "só a assinatura tem limite do plano" });
    return problemas;
  },
];

/** A conta na lista da tela (GET /ia/contas): com quantos modelos tem e quantos estão liberados. */
export const ContaDeIaNaLista = Type.Object(
  {
    ...ContaDeIa.properties,
    modelos: Type.Integer({ minimum: 0 }),
    liberados: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);
export type ContaDeIaNaLista = Static<typeof ContaDeIaNaLista>;

export function conferirContaDeIa(valor: unknown) {
  return conferir(ContaDeIa, valor, regrasDaContaDeIa);
}

/**
 * Conectar uma conta (só quem tem "Contas de IA: criar", padrão o administrador). O núcleo testa antes de gravar.
 * Sem "credencial", vale chave_de_api. Na assinatura, "aceitoOsTermos" (o aviso AVISO_DA_ASSINATURA) é obrigatório.
 */
export const PedidoDeContaDeIa = Type.Object(
  {
    nome: NomeDaConta,
    provedor: ProvedorDeIa,
    credencial: Type.Optional(TipoDeCredencial),
    endereco: Type.Optional(OuNulo(EnderecoDoProvedor)),
    chave: CredencialDoProvedor,
    tetoMensal: Type.Optional(OuNulo(TetoMensal)),
    aceitoOsTermos: Type.Optional(Type.Literal(true)),
  },
  { additionalProperties: false },
);
export type PedidoDeContaDeIa = Static<typeof PedidoDeContaDeIa>;

/** O login do Codex (auth.json), só com o que o Mago OS usa. O resto do arquivo é guardado como veio. */
export interface LoginDoCodex {
  tokens: { access_token?: string; refresh_token: string; id_token?: string; account_id?: string };
  last_refresh?: string;
  [outro: string]: unknown;
}

const TEXTO_CURTO = (v: unknown) => typeof v === "string" && /^[\x21-\x7e]{1,10000}$/.test(v);

/** Lê e confere o login do Codex (um único lugar para o formato). Nulo se não for um auth.json válido. */
export function lerLoginDoCodex(texto: string): LoginDoCodex | null {
  let login: unknown;
  try {
    login = JSON.parse(texto);
  } catch {
    return null;
  }
  const tokens = (login as { tokens?: Record<string, unknown> } | null)?.tokens;
  if (!tokens || typeof tokens !== "object" || !TEXTO_CURTO(tokens.refresh_token)) return null;
  for (const campo of ["access_token", "id_token", "account_id"])
    if (tokens[campo] !== undefined && tokens[campo] !== null && !TEXTO_CURTO(tokens[campo])) return null;
  return login as LoginDoCodex;
}

/** A chave de API tem o formato curto; o login do plano pode ser um token ou o JSON do Codex. */
function problemasDaCredencial(
  credencial: TipoDeCredencial,
  provedor: ProvedorDeIa,
  chave: string,
): Problema[] {
  if (credencial === "chave_de_api")
    return /^[\x21-\x7e]{8,400}$/.test(chave)
      ? []
      : [{ caminho: "/chave", mensagem: "chave de API com até 400 caracteres e sem espaços" }];
  if (provedor === "chatgpt")
    return lerLoginDoCodex(chave)
      ? []
      : [{ caminho: "/chave", mensagem: "cole o conteúdo do arquivo de login do Codex (auth.json)" }];
  return /^[\x21-\x7e]{8,2000}$/.test(chave)
    ? []
    : [{ caminho: "/chave", mensagem: "cole o token do plano, sem espaços" }];
}

export const regrasDoPedidoDeConta: Regra<PedidoDeContaDeIa>[] = [
  (p): Problema[] => {
    const credencial = p.credencial ?? "chave_de_api";
    if (!CREDENCIAIS_DO_PROVEDOR[p.provedor].includes(credencial))
      return [{ caminho: "/credencial", mensagem: "este provedor não aceita este tipo de credencial" }];
    const problemas = problemasDaCredencial(credencial, p.provedor, p.chave);
    if (credencial === "assinatura") {
      if (p.aceitoOsTermos !== true)
        problemas.push({ caminho: "/aceitoOsTermos", mensagem: "aceite o aviso dos termos do provedor" });
      if (p.tetoMensal !== undefined && p.tetoMensal !== null)
        problemas.push({ caminho: "/tetoMensal", mensagem: "assinatura não tem teto em dólar" });
    }
    return problemas;
  },
];

export function conferirPedidoDeContaDeIa(valor: unknown) {
  return conferir(PedidoDeContaDeIa, valor, regrasDoPedidoDeConta);
}

/**
 * Editar uma conta: nome, teto ou trocar a chave (a troca testa a nova antes de valer e segue o tipo de credencial
 * da conta). O tipo de credencial e o provedor não mudam: para isso, conecte outra conta.
 */
export const PedidoDeEditarContaDeIa = Type.Object(
  {
    nome: Type.Optional(NomeDaConta),
    tetoMensal: Type.Optional(OuNulo(TetoMensal)),
    chave: Type.Optional(CredencialDoProvedor),
  },
  { additionalProperties: false, minProperties: 1 },
);
export type PedidoDeEditarContaDeIa = Static<typeof PedidoDeEditarContaDeIa>;

/** Confere a troca de chave contra o tipo de credencial e o provedor da conta. */
export function problemasDaTrocaDeChave(conta: Pick<ContaDeIa, "credencial" | "provedor">, chave: string) {
  return problemasDaCredencial(conta.credencial, conta.provedor, chave);
}

/**
 * Um modelo que o provedor oferece na conta. Ao conectar (e ao testar de novo), o núcleo lista os modelos; os
 * novos chegam desligados e só o administrador libera. Só modelo liberado pode ser escolhido para um agente.
 */
export const ModeloDaConta = Type.Object(
  {
    contaId: Id,
    modelo: NomeDoModelo,
    liberado: Type.Boolean(),
    /** Saiu da lista do provedor no último teste: continua aparecendo, mas não pode ser escolhido. */
    sumiu: Type.Boolean(),
    descobertoEm: DataHora,
    /** O modelo lê imagens (M12-10): o que o administrador marcou ou, sem marca, pelo começo do nome. */
    leImagens: Type.Boolean(),
    /** O que o administrador marcou (nulo: vale o nome). */
    leImagensMarcado: OuNulo(Type.Boolean()),
  },
  { additionalProperties: false },
);
export type ModeloDaConta = Static<typeof ModeloDaConta>;

/** Liberar ou desligar modelos de uma conta, vários de uma vez. */
export const PedidoDeLiberarModelos = Type.Object(
  {
    modelos: Type.Array(
      Type.Object({ modelo: NomeDoModelo, liberado: Type.Boolean() }, { additionalProperties: false }),
      { minItems: 1, maxItems: 200 },
    ),
  },
  { additionalProperties: false },
);
export type PedidoDeLiberarModelos = Static<typeof PedidoDeLiberarModelos>;

/** Um modelo de uma conta, como o agente usa. */
export const ModeloEscolhido = Type.Object(
  { contaId: Id, modelo: NomeDoModelo },
  { additionalProperties: false },
);
export type ModeloEscolhido = Static<typeof ModeloEscolhido>;

/**
 * Modelo de um agente interno: o principal e o reserva (opcional). Se o principal falha (provedor fora, chave
 * com erro) ou a conta chega no teto, a execução passa para o reserva sem parar e isso fica registrado.
 */
export const ModelosDoAgente = Type.Object(
  { principal: ModeloEscolhido, reserva: OuNulo(ModeloEscolhido) },
  { additionalProperties: false },
);
export type ModelosDoAgente = Static<typeof ModelosDoAgente>;

export const regrasDosModelosDoAgente: Regra<ModelosDoAgente>[] = [
  (m): Problema[] =>
    m.reserva !== null && m.reserva.contaId === m.principal.contaId && m.reserva.modelo === m.principal.modelo
      ? [{ caminho: "/reserva", mensagem: "o reserva precisa ser outro modelo ou outra conta" }]
      : [],
];

export function conferirModelosDoAgente(valor: unknown) {
  return conferir(ModelosDoAgente, valor, regrasDosModelosDoAgente);
}

/** Resultado de testar uma conta: deu certo e quais modelos o provedor listou, ou o erro em texto curto. */
export const TesteDaContaDeIa = Type.Union([
  Type.Object(
    { ok: Type.Literal(true), modelos: Type.Array(NomeDoModelo, { maxItems: 1000 }) },
    { additionalProperties: false },
  ),
  Type.Object(
    { ok: Type.Literal(false), erro: Texto(300, "O que deu errado, sem a chave.") },
    { additionalProperties: false },
  ),
]);
export type TesteDaContaDeIa = Static<typeof TesteDaContaDeIa>;

/** Ações de auditoria das contas de IA. Nunca levam a chave nos detalhes (só o final de 4 caracteres). */
export const ACOES_CONTAS_DE_IA = [
  "ia.conectou",
  "ia.testou",
  "ia.trocou_chave",
  "ia.editou",
  "ia.liberou_modelo",
  "ia.apagou",
  "ia.aceitou_termos",
  "ia.chegou_no_limite_do_plano",
  "agente.escolheu_modelo",
  // M12-14: a voz e a velocidade do agente nas respostas em áudio.
  "agente.escolheu_voz",
  // M12-09: o modelo novo de um agente ativo espera a prova.
  "agente.pediu_prova_do_modelo",
  // M12-10: o administrador marcou se um modelo lê imagens.
  "ia.marcou_le_imagens",
] as const;

// Transcrição de áudio (M8-08, decisão 0058) ---------------------------------------------------------------------

/**
 * Usar esta conta para transcrever os áudios das conversas (uma por empresa; só "compatível com OpenAI", por chave de
 * API). modelo nulo: a conta deixa de transcrever. precoPorMinuto em microdólares (nulo: o de referência).
 */
export const PedidoDeTranscricao = Type.Object(
  {
    modelo: OuNulo(NomeDoModelo),
    precoPorMinuto: Type.Optional(OuNulo(Type.Integer({ minimum: 0, maximum: 10_000_000 }))),
    /** Usar como reserva: transcreve só quando a principal falha (decisão 0142). Sem o campo: a principal. */
    reserva: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);
export type PedidoDeTranscricao = Static<typeof PedidoDeTranscricao>;

/** Preço de referência da transcrição, em microdólares por minuto (as tabelas dos provedores em 28/11/2026). */
const PRECOS_DA_TRANSCRICAO: { comeco: string; porMinuto: number }[] = [
  { comeco: "gpt-4o-mini-transcribe", porMinuto: 3_000 },
  { comeco: "gpt-4o-transcribe", porMinuto: 6_000 },
  { comeco: "whisper-large-v3-turbo", porMinuto: 667 },
  { comeco: "whisper-large-v3", porMinuto: 1_850 },
  { comeco: "whisper-1", porMinuto: 6_000 },
];
/** Sem referência: o mais caro da tabela (o custo nunca fica para menos). */
export const PRECO_DA_TRANSCRICAO_SEM_REFERENCIA = 6_000;

export function precoDeReferenciaDaTranscricao(modelo: string): number | null {
  const nome = modelo.toLowerCase().replace(/^.*\//, "");
  return PRECOS_DA_TRANSCRICAO.find((p) => nome.startsWith(p.comeco))?.porMinuto ?? null;
}

/** O áudio mais longo que vai para a transcrição (10 minutos) e o maior arquivo (25 MB). */
export const SEGUNDOS_MAXIMOS_DA_TRANSCRICAO = 600;
export const BYTES_MAXIMOS_DA_TRANSCRICAO = 25 * 1024 * 1024;

// Voz (M12-14, decisão 0132) --------------------------------------------------------------------------------------

/** A conta de IA que fala as respostas: o modelo de voz e o preço por minuto (nulo: o de referência). */
export const PedidoDeVozDaConta = Type.Object(
  {
    modelo: OuNulo(NomeDoModelo),
    precoPorMinuto: Type.Optional(OuNulo(Type.Integer({ minimum: 0, maximum: 10_000_000 }))),
    /** Usar como reserva: fala só quando a principal falha (decisão 0141). Sem o campo: a principal. */
    reserva: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);
export type PedidoDeVozDaConta = Static<typeof PedidoDeVozDaConta>;

/** Preço de referência da voz, em microdólares por minuto de fala (as tabelas dos provedores em 19/12/2026). */
const PRECOS_DA_VOZ: { comeco: string; porMinuto: number }[] = [
  { comeco: "gpt-4o-mini-tts", porMinuto: 15_000 },
  { comeco: "tts-1-hd", porMinuto: 30_000 },
  { comeco: "tts-1", porMinuto: 15_000 },
  // ElevenLabs cobra por mil caracteres (Flash US$ 0,05; Multilingual e v3 US$ 0,10): com 14 caracteres por segundo
  // falados, cerca de 840 por minuto.
  { comeco: "eleven_flash", porMinuto: 42_000 },
  { comeco: "eleven_turbo", porMinuto: 42_000 },
  { comeco: "eleven_multilingual", porMinuto: 84_000 },
  { comeco: "eleven_v3", porMinuto: 84_000 },
];
/** O modelo de voz que a tela sugere em cada provedor. */
export const MODELO_DE_VOZ_SUGERIDO: Partial<Record<ProvedorDeIa, string>> = {
  compativel_openai: "gpt-4o-mini-tts",
  elevenlabs: "eleven_flash_v2_5",
};
/** Sem referência: o mais caro da tabela (o custo nunca fica para menos). */
export const PRECO_DA_VOZ_SEM_REFERENCIA = 84_000;

export function precoDeReferenciaDaVoz(modelo: string): number | null {
  const nome = modelo.toLowerCase().replace(/^.*\//, "");
  return PRECOS_DA_VOZ.find((p) => nome.startsWith(p.comeco))?.porMinuto ?? null;
}

/** As vozes da conta compatível com OpenAI (gpt-4o-mini-tts). Falam português e inglês. Na ElevenLabs, as vozes vêm da
 * conta (as da biblioteca dela), pelo id. */
export const VOZES_PAGAS = [
  "alloy",
  "ash",
  "ballad",
  "coral",
  "echo",
  "fable",
  "nova",
  "onyx",
  "sage",
  "shimmer",
] as const;
/** A voz de quem não escolheu outra, na conta compatível com OpenAI (na ElevenLabs, a primeira voz da conta). */
export const VOZ_PADRAO = "coral";
/** A ElevenLabs aceita a velocidade de 0,7 a 1,2: acima, fala a 1,2. */
export const VELOCIDADE_MAXIMA_DA_ELEVENLABS = 1.2;

/**
 * A voz do agente nas respostas em áudio, pela conta da empresa que fala (só voz paga: decisão 0132, ajuste de
 * 19/12/2026), e a velocidade. Sem conta que fala, a resposta sai por escrito.
 */
export const VozDoAgente = Type.Object(
  {
    /** O nome da voz do provedor (ex.: coral) ou, na ElevenLabs, o id da voz. Nulo: a voz padrão. */
    nome: OuNulo(Type.String({ minLength: 1, maxLength: 60, pattern: "^[A-Za-z0-9_-]+$" })),
    velocidade: Type.Number({ minimum: 0.75, maximum: 1.5 }),
  },
  { additionalProperties: false },
);
export type VozDoAgente = Static<typeof VozDoAgente>;

/** Escolher a voz do agente (nula: a voz padrão, na velocidade normal). */
export const PedidoDaVozDoAgente = Type.Object({ voz: OuNulo(VozDoAgente) }, { additionalProperties: false });
export type PedidoDaVozDoAgente = Static<typeof PedidoDaVozDoAgente>;

/** Ouvir uma amostra da voz, em português ou inglês. */
export const PedidoDeAmostraDaVoz = Type.Object(
  { voz: VozDoAgente, idioma: Type.Optional(Type.Union([Type.Literal("pt"), Type.Literal("en")])) },
  { additionalProperties: false },
);
export type PedidoDeAmostraDaVoz = Static<typeof PedidoDeAmostraDaVoz>;

/** A resposta mais longa que vira áudio (cerca de 90 segundos falados); acima, sai por escrito. */
export const CARACTERES_MAXIMOS_DA_FALA = 1200;

// Imagens (M12-10, decisão 0128) ------------------------------------------------------------------------------------

/** Os modelos que leem imagens, pelo começo do nome (sem o prefixo do provedor, como "openai/"). */
const LEEM_IMAGENS = ["claude-", "gpt-4o", "gpt-4.1", "gpt-5", "o3", "o4", "gemini"] as const;

/** O modelo lê imagens: o que o administrador marcou ou, sem marca, pelo começo do nome. */
export function leImagens(modelo: string, marcado: boolean | null = null): boolean {
  if (marcado !== null) return marcado;
  const nome = modelo.toLowerCase().replace(/^.*\//, "");
  return LEEM_IMAGENS.some((c) => nome.startsWith(c));
}

/** Os tipos de imagem que vão ao modelo, até 3 por execução e 5 MB cada (o limite da Anthropic). */
export const TIPOS_DE_IMAGEM_PARA_O_MODELO = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
export type TipoDeImagemParaOModelo = (typeof TIPOS_DE_IMAGEM_PARA_O_MODELO)[number];
export const IMAGENS_POR_EXECUCAO = 3;
export const BYTES_MAXIMOS_DA_IMAGEM = 5 * 1024 * 1024;

export function tipoDeImagemParaOModelo(tipo: string): TipoDeImagemParaOModelo | null {
  const t = tipo.toLowerCase().split(";")[0]?.trim() ?? "";
  return (TIPOS_DE_IMAGEM_PARA_O_MODELO as readonly string[]).includes(t)
    ? (t as TipoDeImagemParaOModelo)
    : null;
}

/** Marcar se um modelo da conta lê imagens (nulo: volta a valer o nome). */
export const PedidoDeLeImagens = Type.Object(
  { modelo: NomeDoModelo, leImagens: OuNulo(Type.Boolean()) },
  { additionalProperties: false },
);
export type PedidoDeLeImagens = Static<typeof PedidoDeLeImagens>;

// Voz em tempo real (M12-16, decisão 0134) ------------------------------------------------------------------------

/** Usar esta conta para a voz em tempo real com o coordenador (uma principal e uma reserva). modelo nulo: deixa de ser. */
export const PedidoDeTempoRealDaConta = Type.Object(
  {
    modelo: OuNulo(NomeDoModelo),
    precoPorMinuto: Type.Optional(OuNulo(Type.Integer({ minimum: 0, maximum: 10_000_000 }))),
    /** Usar como reserva: abre só quando a principal falha (decisão 0141). Sem o campo: a principal. */
    reserva: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);
export type PedidoDeTempoRealDaConta = Static<typeof PedidoDeTempoRealDaConta>;

/**
 * Preço de referência da voz em tempo real, em microdólares por minuto de sessão (19/12/2026). Os provedores cobram
 * por token, e o custo cresce com a conversa: a referência fica no alto das estimativas, para o limite não estourar
 * antes da fatura. Na ElevenLabs, os US$ 0,08 do minuto mais o modelo de texto.
 */
const PRECOS_DO_TEMPO_REAL: { comeco: string; porMinuto: number }[] = [
  { comeco: "gpt-realtime-2.1-mini", porMinuto: 50_000 },
  { comeco: "gpt-realtime-mini", porMinuto: 50_000 },
  { comeco: "gpt-realtime", porMinuto: 150_000 },
  { comeco: "eleven", porMinuto: 100_000 },
  { comeco: "gemini-live", porMinuto: 30_000 },
  { comeco: "gemini-4-live", porMinuto: 30_000 },
];
/** Sem referência: o mais caro da tabela (o custo nunca fica para menos). */
export const PRECO_DO_TEMPO_REAL_SEM_REFERENCIA = 150_000;
/** O modelo que a tela sugere em cada provedor. */
export const MODELO_DE_TEMPO_REAL_SUGERIDO: Partial<Record<ProvedorDeIa, string>> = {
  compativel_openai: "gpt-realtime-2.1-mini",
  elevenlabs: "eleven_flash_v2_5",
  google: "gemini-live-1",
};

export function precoDeReferenciaDoTempoReal(modelo: string): number | null {
  const nome = modelo.toLowerCase().replace(/^.*\//, "");
  return PRECOS_DO_TEMPO_REAL.find((p) => nome.startsWith(p.comeco))?.porMinuto ?? null;
}
