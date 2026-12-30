/**
 * Cálculo das permissões (M1-06): perfil + ajustes = o que a pessoa pode em cada módulo.
 * Função pura, sem banco: fácil de testar e igual para a API, o MCP e os agentes (M2).
 * Ver docs/decisoes/0012-permissoes.md.
 */
import {
  ACOES_NO_MODULO,
  type AcaoAjustavel,
  type AcaoNoModulo,
  type Alcance,
  type DeclaracaoDeModulo,
  type Perfil,
  type PermissaoNoModulo,
} from "@mago-os/contratos";

/** O papel da pessoa numa área (decisão 0068): gestora ou membro. */
export interface AreaDoVinculo {
  area: string;
  papel: "gestor" | "membro";
}

export interface VinculoParaPermissao {
  perfil: Perfil;
  /** Resumo (vinculos.area): a primeira área. O cálculo usa "areas". */
  area: string | null;
  /** Todas as áreas e o papel em cada uma. Sem a lista (código antigo), vale a área do resumo com o perfil. */
  areas?: readonly AreaDoVinculo[];
}

/** As áreas do vínculo; sem a lista, a área do resumo com o papel do perfil. */
export function areasDoVinculo(v: VinculoParaPermissao): readonly AreaDoVinculo[] {
  if (v.areas) return v.areas;
  if (v.area === null || v.perfil === "administrador") return [];
  return [{ area: v.area, papel: v.perfil === "gestor_area" ? "gestor" : "membro" }];
}

/** Módulos em que o gestor da área vê os dados sensíveis sem a liberação do administrador (decisão 0084). */
const MODULOS_COM_SENSIVEIS_PARA_O_GESTOR = new Set(["financeiro"]);

const ORDEM: Record<Alcance, number> = { nada: 0, meus: 1, equipe: 2, tudo: 3 };

export interface Ajuste {
  modulo: string;
  acao: AcaoAjustavel;
  alcance: Alcance;
}

/** Padrão dos módulos do núcleo (sem área) para quem não é administrador. */
const PADRAO_DO_NUCLEO: Record<
  "gestor_area" | "funcionario",
  Record<string, Partial<Record<AcaoNoModulo, Alcance>>>
> = {
  gestor_area: {
    empresa: { ver: "tudo" },
    pessoas: { ver: "equipe" },
    tarefas: { ver: "equipe", criar: "equipe", editar: "equipe" },
    agentes: { ver: "tudo" },
    instrucoes: { ver: "tudo" },
    espacos: { ver: "tudo" },
    projetos: { ver: "tudo", criar: "tudo", editar: "tudo" },
    rotinas: { ver: "equipe", criar: "meus", editar: "meus", excluir: "meus" },
    agenda: { ver: "equipe", criar: "meus", editar: "meus" },
    contatos: { ver: "tudo", criar: "tudo", editar: "tudo", aprovar: "tudo" },
    catalogo: { ver: "tudo" },
    conhecimento: { ver: "tudo" },
    memoria: { ver: "equipe", editar: "equipe" },
    vendas: { ver: "tudo", criar: "tudo", editar: "tudo" },
    conversas: { ver: "tudo", criar: "tudo", editar: "tudo" },
    integracoes: { ver: "meus", criar: "meus", editar: "meus", excluir: "meus" },
  },
  funcionario: {
    empresa: { ver: "tudo" },
    pessoas: { ver: "meus" },
    tarefas: { ver: "meus", criar: "meus", editar: "meus" },
    agentes: { ver: "tudo" },
    instrucoes: { ver: "tudo" },
    espacos: { ver: "tudo" },
    projetos: { ver: "meus", editar: "meus" },
    rotinas: { ver: "meus", criar: "meus", editar: "meus", excluir: "meus" },
    agenda: { ver: "meus", criar: "meus", editar: "meus" },
    contatos: { ver: "meus", criar: "meus", editar: "meus" },
    catalogo: { ver: "tudo" },
    conhecimento: { ver: "tudo" },
    vendas: { ver: "equipe", criar: "equipe", editar: "equipe" },
    conversas: { ver: "equipe", criar: "equipe", editar: "equipe" },
    integracoes: { ver: "meus", criar: "meus", editar: "meus", excluir: "meus" },
  },
};

function nada(): Record<AcaoNoModulo, Alcance> {
  return Object.fromEntries(ACOES_NO_MODULO.map((a) => [a, "nada"])) as Record<AcaoNoModulo, Alcance>;
}

/**
 * O ponto de partida pelo perfil (camada 1). Fora o administrador, a pessoa vale como gestor nas áreas em que é
 * gestora e como funcionário nas áreas em que é membro (decisão 0068): em cada ação fica o maior alcance dos papéis,
 * e "equipe" cobre só as áreas do papel que deu esse alcance. Sem área nenhuma, vale como funcionário.
 */
export function padraoDoPerfil(vinculo: VinculoParaPermissao, modulo: DeclaracaoDeModulo): PermissaoNoModulo {
  const acoes = nada();
  const areasDaEquipe: Partial<Record<AcaoNoModulo, string[]>> = {};
  const declaradas = new Set(modulo.acoes);

  if (vinculo.perfil === "administrador") {
    for (const acao of modulo.acoes) acoes[acao] = "tudo";
    return { acoes, verSensiveis: modulo.temDadosSensiveis };
  }

  const areas = areasDoVinculo(vinculo);
  const gestor = areas.filter((a) => a.papel === "gestor").map((a) => a.area);
  const membro = areas.filter((a) => a.papel === "membro").map((a) => a.area);
  const papeis: { perfil: "gestor_area" | "funcionario"; areas: string[] }[] = [];
  if (gestor.length > 0) papeis.push({ perfil: "gestor_area", areas: gestor });
  if (membro.length > 0 || gestor.length === 0) papeis.push({ perfil: "funcionario", areas: membro });

  const dar = (acao: AcaoNoModulo, alcance: Alcance, areasDoPapel: string[]) => {
    if (!declaradas.has(acao)) return;
    if (ORDEM[alcance] > ORDEM[acoes[acao]]) {
      acoes[acao] = alcance;
      areasDaEquipe[acao] = alcance === "equipe" ? [...areasDoPapel] : [];
    } else if (alcance === "equipe" && acoes[acao] === "equipe") {
      areasDaEquipe[acao] = [...new Set([...(areasDaEquipe[acao] ?? []), ...areasDoPapel])];
    }
  };

  for (const papel of papeis) {
    if (modulo.area === null) {
      for (const [acao, alcance] of Object.entries(PADRAO_DO_NUCLEO[papel.perfil][modulo.id] ?? {})) {
        dar(acao as AcaoNoModulo, alcance, papel.areas);
      }
    } else if (papel.areas.includes(modulo.area)) {
      if (papel.perfil === "gestor_area") {
        for (const acao of modulo.acoes) dar(acao, "equipe", [modulo.area]);
      } else {
        dar("ver", "meus", []);
        dar("criar", "meus", []);
        dar("editar", "meus", []);
      }
    }
  }
  // No financeiro, o gestor da área vê os dados sensíveis de saída (decisão 0084, pergunta A do Sandro); nos outros
  // módulos, só com a liberação do administrador.
  const verSensiveis =
    modulo.temDadosSensiveis &&
    MODULOS_COM_SENSIVEIS_PARA_O_GESTOR.has(modulo.id) &&
    modulo.area !== null &&
    gestor.includes(modulo.area);
  return { acoes, verSensiveis, areasDaEquipe };
}

/**
 * Perfil + ajustes do administrador (camada 2) + dados sensíveis (camada 3). Ajustes não valem para o
 * administrador: ele vê e faz tudo na empresa, e assim ninguém tranca a empresa fora dela mesma. Um ajuste em
 * "equipe" vale para todas as áreas da pessoa.
 */
export function permissaoNoModulo(
  vinculo: VinculoParaPermissao,
  modulo: DeclaracaoDeModulo,
  ajustes: readonly Ajuste[],
): PermissaoNoModulo {
  const base = padraoDoPerfil(vinculo, modulo);
  if (vinculo.perfil === "administrador") return base;
  const declaradas = new Set<string>(modulo.acoes);
  const todas = areasDoVinculo(vinculo).map((a) => a.area);
  for (const ajuste of ajustes) {
    if (ajuste.modulo !== modulo.id) continue;
    if (ajuste.acao === "ver_sensiveis") {
      if (modulo.temDadosSensiveis) base.verSensiveis = ajuste.alcance === "tudo";
    } else if (declaradas.has(ajuste.acao)) {
      base.acoes[ajuste.acao] = ajuste.alcance;
      if (base.areasDaEquipe) base.areasDaEquipe[ajuste.acao] = ajuste.alcance === "equipe" ? [...todas] : [];
    }
  }
  return base;
}

export type Filtro =
  | { tipo: "tudo" }
  | { tipo: "equipe"; areas: string[]; pessoaId: string }
  | { tipo: "meus"; pessoaId: string };

/** Transforma o alcance em filtro de consulta. Equipe sem área nenhuma vira "só os meus". */
export function filtroDoAlcance(
  alcance: Alcance,
  pessoaId: string,
  areas: readonly string[] | undefined,
): Filtro | null {
  if (alcance === "nada") return null;
  if (alcance === "tudo") return { tipo: "tudo" };
  if (alcance === "equipe" && areas && areas.length > 0)
    return { tipo: "equipe", areas: [...areas], pessoaId };
  return { tipo: "meus", pessoaId };
}
