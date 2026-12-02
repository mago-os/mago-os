/**
 * Textos e filtros da tela de permissões de uma pessoa (M1-10, pedido do Sandro em 01/12/2026, decisão 0067): o que
 * cada ação faz em cada módulo, o que "Só os meus" e "Da equipe" querem dizer ali, a pesquisa e os filtros.
 * Os textos ficam só na tela: o contrato dos módulos continua com as ações de sempre (ver, criar, editar...).
 */
import type { AcaoNoModulo, Alcance, ModuloComPermissao } from "@/acesso";

export const NOME_DA_ACAO: Record<AcaoNoModulo, string> = {
  ver: "Ver",
  criar: "Criar",
  editar: "Editar",
  aprovar: "Aprovar",
  excluir: "Excluir",
};

export const NOME_DO_ALCANCE: Record<Alcance, string> = {
  nada: "Não pode",
  meus: "Só os meus",
  equipe: "Da equipe",
  tudo: "Tudo",
};

export const ALCANCES: Alcance[] = ["nada", "meus", "equipe", "tudo"];

interface TextosDoModulo {
  /** O que cada ação faz neste módulo, em poucas palavras. */
  acoes: Partial<Record<AcaoNoModulo, string>>;
  /** O que "Só os meus" quer dizer neste módulo. */
  meus?: string;
  /** O que "Da equipe" quer dizer neste módulo. */
  equipe?: string;
}

const TEXTOS: Record<string, TextosDoModulo> = {
  pessoas: {
    acoes: {
      ver: "Ver as pessoas da empresa",
      criar: "Convidar pessoas e cuidar dos convites",
      editar: "Mudar os dados das pessoas",
      excluir: "Desligar pessoas da empresa",
    },
    meus: "só ela mesma",
    equipe: "as pessoas da equipe",
  },
  permissoes: {
    acoes: { ver: "Ver as permissões das pessoas", editar: "Ajustar as permissões das pessoas" },
  },
  auditoria: { acoes: { ver: "Ver a auditoria (quem fez o quê)" } },
  empresa: { acoes: { ver: "Ver os dados da empresa", editar: "Mudar os dados da empresa" } },
  seguranca: {
    acoes: { ver: "Ver as regras de segurança", editar: "Mudar as regras de segurança (2FA e passkey)" },
  },
  tarefas: {
    acoes: {
      ver: "Ver as tarefas",
      criar: "Criar tarefas",
      editar: "Mudar, mover e comentar tarefas",
      aprovar: "Destravar a tarefa pegada por outro",
      excluir: "Apagar tarefas",
    },
    meus: "as tarefas de que é responsável ou que criou",
    equipe: "também as tarefas da equipe",
  },
  agentes: {
    acoes: {
      ver: "Ver os agentes",
      criar: "Cadastrar agentes",
      editar: "Configurar os agentes (modelo, limites e instruções)",
      excluir: "Desligar agentes",
    },
  },
  contas_de_ia: {
    acoes: {
      ver: "Ver as contas de IA",
      criar: "Cadastrar contas de IA",
      editar: "Trocar a chave e os ajustes das contas de IA",
      excluir: "Remover contas de IA",
    },
  },
  instrucoes: {
    acoes: {
      ver: "Ver as instruções e as skills",
      criar: "Criar skills",
      editar: "Mudar as instruções da empresa e dos agentes",
      aprovar: "Publicar skills",
    },
  },
  espacos: {
    acoes: { ver: "Ver os espaços", criar: "Criar espaços", editar: "Mudar e arquivar espaços" },
  },
  agenda: {
    acoes: {
      ver: "Ver os eventos inteiros",
      criar: "Criar eventos",
      editar: "Mudar e cancelar eventos dos outros",
    },
    meus: "os eventos em que está",
    equipe: "também os eventos da equipe",
  },
  rotinas: {
    acoes: {
      ver: "Ver as rotinas",
      criar: "Criar rotinas",
      editar: "Desligar rotinas",
      excluir: "Apagar rotinas",
    },
    meus: "as rotinas que criou",
    equipe: "também as rotinas da equipe",
  },
  contatos: {
    acoes: {
      ver: "Ver os contatos",
      criar: "Cadastrar contatos",
      editar: "Mudar os contatos",
      aprovar: "Juntar contatos repetidos",
      excluir: "Apagar contatos",
    },
    meus: "os contatos de que é responsável, que cadastrou ou de um projeto de que é membro",
    equipe: "também os contatos da equipe",
  },
  conversas: {
    acoes: {
      ver: "Ver as conversas",
      criar: "Responder e escrever nota interna",
      editar: "Assumir, passar, devolver, resolver e reabrir",
      excluir: "Apagar conversas",
    },
    meus: "as conversas de que é dona",
    equipe: "também as dos números da equipe e as dos números sem equipe",
  },
  canais: {
    acoes: {
      ver: "Ver os números de WhatsApp e os balões do site",
      criar: "Conectar números e balões",
      editar: "Configurar números e balões",
      excluir: "Remover números e balões",
    },
  },
  api: {
    acoes: {
      ver: "Ver as chaves de API e os webhooks",
      criar: "Criar chaves de API",
      editar: "Trocar e revogar chaves e cuidar dos webhooks",
    },
  },
  projetos: {
    acoes: {
      ver: "Ver os projetos",
      criar: "Criar projetos",
      editar: "Mudar e arquivar projetos",
      excluir: "Apagar projetos",
    },
    meus: "ver: os projetos de que é membro; editar: os de que é diretor",
    equipe: "também os projetos da equipe",
  },
};

/** O que a ação faz no módulo (ou o nome da ação, num módulo novo sem texto). */
export function textoDaAcao(modulo: string, acao: AcaoNoModulo): string {
  return TEXTOS[modulo]?.acoes[acao] ?? NOME_DA_ACAO[acao];
}

/** O que um alcance quer dizer no módulo; em "Da equipe", com as áreas que ele cobre ali (decisão 0068). */
export function explicacaoDoAlcance(
  modulo: string,
  alcance: Alcance,
  areas?: readonly string[],
): string | null {
  if (alcance === "meus") return TEXTOS[modulo]?.meus ?? null;
  if (alcance !== "equipe") return null;
  const texto = TEXTOS[modulo]?.equipe ?? null;
  if (!areas) return texto;
  const quais =
    areas.length === 0
      ? 'sem área, vale como "Só os meus"'
      : `${areas.length === 1 ? "área" : "áreas"}: ${areas.join(", ")}`;
  return texto ? `${texto} (${quais})` : quais;
}

/** Quantos ajustes o módulo tem (ações e dados sensíveis). */
export function ajustesDoModulo(m: ModuloComPermissao): number {
  return Object.keys(m.ajustes).length;
}

/** O módulo deixa a pessoa fazer alguma coisa? */
export function podeAlgumaCoisa(m: ModuloComPermissao): boolean {
  return m.acoes.some((a) => m.permissao.acoes[a] !== "nada");
}

/** Resumo de uma linha: "Ver: Tudo · Responder e escrever nota interna: Só os meus", ou "Não pode nada". */
export function resumoDoModulo(m: ModuloComPermissao): string {
  const pode = m.acoes.filter((a) => m.permissao.acoes[a] !== "nada");
  if (pode.length === 0) return "Não pode nada";
  return pode.map((a) => `${NOME_DA_ACAO[a]}: ${NOME_DO_ALCANCE[m.permissao.acoes[a]]}`).join(" · ");
}

export type FiltroDaSituacao = "todos" | "ajustados" | "pode" | "nada";

export interface FiltrosDasPermissoes {
  texto: string;
  situacao: FiltroDaSituacao;
  /** Só os módulos com pelo menos uma ação neste alcance (nulo: qualquer). */
  alcance: Alcance | null;
}

/** Tira acentos e maiúsculas, para "excluir" achar "Excluir" e "permissao" achar "Permissões". */
function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/** As ações do módulo que batem com a pesquisa (todas, se a pesquisa estiver vazia ou bater com o módulo). */
export function acoesQueBatem(m: ModuloComPermissao, texto: string): AcaoNoModulo[] {
  const t = normalizar(texto);
  if (!t || normalizar(m.nome).includes(t)) return m.acoes;
  return m.acoes.filter((a) => normalizar(`${NOME_DA_ACAO[a]} ${textoDaAcao(m.id, a)}`).includes(t));
}

/** Os módulos que aparecem com a pesquisa e os filtros. */
export function filtrarModulos(modulos: ModuloComPermissao[], f: FiltrosDasPermissoes): ModuloComPermissao[] {
  return modulos.filter((m) => {
    if (f.situacao === "ajustados" && ajustesDoModulo(m) === 0) return false;
    if (f.situacao === "pode" && !podeAlgumaCoisa(m)) return false;
    if (f.situacao === "nada" && podeAlgumaCoisa(m)) return false;
    if (f.alcance && !m.acoes.some((a) => m.permissao.acoes[a] === f.alcance)) return false;
    return acoesQueBatem(m, f.texto).length > 0;
  });
}
