/**
 * Verificação central das permissões (M1-06): toda rota de dados pergunta aqui "esta pessoa pode fazer esta
 * ação neste módulo?". A resposta traz o alcance, que vira o filtro da consulta: quem só pode ver os próprios
 * itens nem recebe os dos outros. O isolamento entre empresas continua no banco, por baixo disto.
 */
import type {
  AcaoNoModulo,
  Alcance,
  DeclaracaoDeModulo,
  Perfil,
  PermissaoNoModulo,
} from "@mago-os/contratos";
import type { FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import type { Login } from "../acesso/login.ts";
import { type SessaoDoPedido, sessaoDoPedido } from "../acesso/rotas.ts";
import { identidadeDaPonte } from "../api-publica/ponte.ts";
import { comPessoa } from "../empresa.ts";
import {
  type Ajuste,
  type AreaDoVinculo,
  type Filtro,
  filtroDoAlcance,
  permissaoNoModulo,
} from "./calcular.ts";

export interface PermissoesNaEmpresa {
  vinculoId: string;
  perfil: Perfil;
  /** Resumo: a primeira área. Para filtrar, use areasDaAcao (a pessoa pode estar em várias, decisão 0068). */
  area: string | null;
  /** Todas as áreas da pessoa e o papel em cada uma. */
  areas: AreaDoVinculo[];
  modulos: Map<string, PermissaoNoModulo>;
}

/** As áreas que "equipe" cobre numa ação de um módulo, para o filtro da consulta. */
export function areasDaAcao(p: PermissoesNaEmpresa, modulo: string, acao: AcaoNoModulo): string[] {
  return p.modulos.get(modulo)?.areasDaEquipe?.[acao] ?? [];
}

/** O filtro de uma ação de um módulo para a pessoa (nulo: não pode). */
export function filtroDaAcao(
  p: PermissoesNaEmpresa,
  pessoaId: string,
  modulo: string,
  acao: AcaoNoModulo,
): Filtro | null {
  return filtroDoAlcance(
    p.modulos.get(modulo)?.acoes[acao] ?? "nada",
    pessoaId,
    areasDaAcao(p, modulo, acao),
  );
}

/** As áreas de um vínculo (para as rotas que mostram ou calculam as permissões de outra pessoa). */
export async function lerAreasDoVinculo(c: pg.PoolClient, vinculoId: string): Promise<AreaDoVinculo[]> {
  const r = await c.query<AreaDoVinculo>(
    "select area, papel from areas_do_vinculo where vinculo_id = $1 order by papel = 'gestor' desc, area",
    [vinculoId],
  );
  return r.rows;
}

/** Carrega o vínculo da pessoa na empresa ativa e os ajustes dele, e calcula as permissões de cada módulo. */
export async function permissoesNaEmpresa(
  poolApp: pg.Pool,
  pessoaId: string,
  empresaId: string,
  catalogo: Map<string, DeclaracaoDeModulo>,
): Promise<PermissoesNaEmpresa | null> {
  return comPessoa(poolApp, pessoaId, empresaId, async (c) => {
    // empresa_ativa() já confere o vínculo ativo: sem ele, nenhuma linha volta.
    const v = await c.query<{ id: string; perfil: Perfil; area: string | null }>(
      `select id, perfil, area from vinculos
        where pessoa_id = $1 and empresa_id = empresa_ativa() and situacao = 'ativo'`,
      [pessoaId],
    );
    const vinculo = v.rows[0];
    if (!vinculo) return null;
    const a = await c.query<Ajuste>(
      "select modulo, acao, alcance from ajustes_de_permissao where vinculo_id = $1",
      [vinculo.id],
    );
    const areas = await lerAreasDoVinculo(c, vinculo.id);
    const modulos = new Map<string, PermissaoNoModulo>();
    for (const modulo of catalogo.values())
      modulos.set(modulo.id, permissaoNoModulo({ ...vinculo, areas }, modulo, a.rows));
    return { vinculoId: vinculo.id, perfil: vinculo.perfil, area: vinculo.area, areas, modulos };
  });
}

/** O que a rota recebe depois de passar pela verificação. */
export interface AcessoDoPedido {
  sessao: SessaoDoPedido & { empresaId: string };
  permissoes: PermissoesNaEmpresa;
  /** A ação que a rota exigiu (o alcance abaixo é o dela). */
  acao: AcaoNoModulo;
  alcance: Alcance;
  filtro: Filtro;
  verSensiveis: boolean;
}

export interface Verificador {
  /** preHandler do Fastify: só deixa passar quem pode fazer a ação no módulo. */
  exigir(
    modulo: string,
    acao: AcaoNoModulo,
  ): (pedido: FastifyRequest, resposta: FastifyReply) => Promise<unknown>;
  /**
   * Passa se a pessoa pode a ação em pelo menos um dos módulos (decisão 0137: as etiquetas são de vários módulos).
   * O acesso do pedido fica com o primeiro módulo da lista que deu certo.
   */
  exigirEmAlgum(
    modulos: string[],
    acao: AcaoNoModulo,
  ): (pedido: FastifyRequest, resposta: FastifyReply) => Promise<unknown>;
  catalogo: Map<string, DeclaracaoDeModulo>;
}

export function acessoDo(pedido: FastifyRequest): AcessoDoPedido {
  const acesso = (pedido as FastifyRequest & { acesso?: AcessoDoPedido }).acesso;
  if (!acesso) throw new Error("Rota sem a verificação de permissão (use verificador.exigir)");
  return acesso;
}

/** A chave de API não tem segundo fator: com ele vazio, as ações perigosas (que pedem o recente) são recusadas. */
const SEM_SEGUNDO_FATOR = { obrigatorio: false, appAutenticador: false, passkeys: 0, exigePasskey: false };

export function criarVerificador(
  login: Login,
  poolAcesso: pg.Pool,
  poolApp: pg.Pool,
  catalogo: Map<string, DeclaracaoDeModulo>,
): Verificador {
  const verificador: Verificador = {
    catalogo,
    exigir(modulo, acao) {
      return verificador.exigirEmAlgum([modulo], acao);
    },
    exigirEmAlgum(modulos, acao) {
      if (modulos.length === 0) throw new Error("Rota sem módulo");
      for (const modulo of modulos) {
        if (!catalogo.has(modulo)) throw new Error(`Módulo desconhecido na rota: ${modulo}`);
      }
      return async (pedido, resposta) => {
        // A API pública (M7-02): o pedido interno da chave de API vem com o bilhete da ponte, em nome da pessoa da
        // chave; não há sessão nem segundo fator (a chave é o fator). As ações perigosas, que pedem o segundo fator
        // recente, continuam recusadas por esse caminho.
        const ponte = identidadeDaPonte(pedido);
        const sessao: SessaoDoPedido | null =
          ponte?.tipo === "pessoa" && ponte.pessoaId
            ? {
                sessaoId: `api:${ponte.chaveId}`,
                pessoa: { id: ponte.pessoaId, nome: "", email: "" },
                empresaId: ponte.empresaId,
                aparelhoId: null,
                metodo: null,
                estado: {
                  dois: SEM_SEGUNDO_FATOR,
                  precisa: false,
                  confirmadoEm: null,
                  completa: true,
                  falta: "nada",
                },
              }
            : await sessaoDoPedido(login, poolAcesso, pedido);
        if (!sessao)
          return resposta.code(401).send({ code: "SEM_SESSAO", message: "Entre no Mago OS para continuar." });
        if (!sessao.estado.completa) {
          return resposta.code(403).send({
            code: sessao.estado.falta === "ativar" ? "DOIS_FATORES_ATIVAR" : "DOIS_FATORES_CONFIRMAR",
            message: "Confirme a autenticação em 2 fatores para continuar.",
          });
        }
        if (!sessao.empresaId) {
          return resposta
            .code(409)
            .send({ code: "EMPRESA_NAO_ESCOLHIDA", message: "Escolha uma empresa para continuar." });
        }
        const permissoes = await permissoesNaEmpresa(poolApp, sessao.pessoa.id, sessao.empresaId, catalogo);
        const modulo =
          modulos.find(
            (m) => permissoes?.modulos.get(m) && filtroDaAcao(permissoes, sessao.pessoa.id, m, acao),
          ) ?? (modulos[0] as string);
        const permissao = permissoes?.modulos.get(modulo);
        const alcance = permissao?.acoes[acao] ?? "nada";
        const filtro = permissoes ? filtroDaAcao(permissoes, sessao.pessoa.id, modulo, acao) : null;
        if (!permissoes || !permissao || !filtro) {
          pedido.log.warn(
            { evento: "permissao.negou", modulo: modulos.join(","), acao },
            "Ação sem permissão",
          );
          return resposta
            .code(403)
            .send({ code: "SEM_PERMISSAO", message: "Você não tem permissão para isso." });
        }
        (pedido as FastifyRequest & { acesso?: AcessoDoPedido }).acesso = {
          sessao: { ...sessao, empresaId: sessao.empresaId },
          permissoes,
          acao,
          alcance,
          filtro,
          verSensiveis: permissao.verSensiveis,
        };
      };
    },
  };
  return verificador;
}
