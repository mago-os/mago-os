/**
 * Rotas do núcleo que usam as permissões (M1-06): as pessoas da empresa (cada um vê conforme o alcance) e o
 * ajuste de permissão pelo administrador. As telas chegam na M1-10.
 */
import { conferirPedidoDeAjuste, type Perfil } from "@mago-os/contratos";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comPessoa } from "../empresa.ts";
import { type Ajuste, type AreaDoVinculo, permissaoNoModulo } from "./calcular.ts";
import { acessoDo, lerAreasDoVinculo, permissoesNaEmpresa, type Verificador } from "./verificar.ts";

export function registrarRotasDePermissoes(
  app: FastifyInstance,
  verificador: Verificador,
  poolApp: pg.Pool,
): void {
  // As pessoas da empresa ativa, filtradas pelo alcance de "pessoas.ver". E-mail é dado pessoal: só com a
  // liberação de dados sensíveis.
  app.get("/empresa/pessoas", { preHandler: verificador.exigir("pessoas", "ver") }, async (pedido) => {
    const { sessao, filtro, verSensiveis } = acessoDo(pedido);
    const linhas = await comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, async (c) => {
      const condicao =
        filtro.tipo === "tudo"
          ? { sql: "true", valores: [] as string[] }
          : filtro.tipo === "equipe"
            ? {
                sql: "(p.id = $2 or exists (select 1 from areas_do_vinculo av where av.vinculo_id = v.id and av.area = any($1::text[])))",
                valores: [filtro.areas, filtro.pessoaId],
              }
            : { sql: "p.id = $1", valores: [filtro.pessoaId] };
      const r = await c.query<{
        vinculo_id: string;
        id: string;
        nome: string;
        email: string;
        perfil: string;
        area: string | null;
        areas: AreaDoVinculo[];
        situacao: string;
      }>(
        `select v.id as vinculo_id, p.id, p.nome, p.email, v.perfil, v.area, v.situacao,
                coalesce((select json_agg(json_build_object('area', av.area, 'papel', av.papel)
                                          order by av.papel = 'gestor' desc, av.area)
                            from areas_do_vinculo av where av.vinculo_id = v.id), '[]') as areas
           from vinculos v join pessoas p on p.id = v.pessoa_id
          where v.empresa_id = empresa_ativa() and ${condicao.sql}
          order by p.nome`,
        condicao.valores,
      );
      return r.rows;
    });
    return linhas.map(({ vinculo_id, ...l }) => ({
      ...l,
      vinculoId: vinculo_id,
      email: verSensiveis ? l.email : null,
    }));
  });

  // O que a própria pessoa pode, para a tela mostrar só o que vale para ela.
  app.get(
    "/empresa/minhas-permissoes",
    { preHandler: verificador.exigir("pessoas", "ver") },
    async (pedido) => {
      const { permissoes } = acessoDo(pedido);
      return {
        perfil: permissoes.perfil,
        area: permissoes.area,
        areas: permissoes.areas,
        modulos: Object.fromEntries(permissoes.modulos),
      };
    },
  );

  // Ajuste de permissão de uma pessoa (padrão: só o administrador tem "permissoes.editar").
  app.put(
    "/empresa/permissoes",
    { preHandler: verificador.exigir("permissoes", "editar") },
    async (pedido, resposta) => {
      const { sessao } = acessoDo(pedido);
      const r = conferirPedidoDeAjuste(pedido.body);
      if (!r.ok) return resposta.code(400).send({ code: "PEDIDO_INVALIDO", problemas: r.problemas });
      const { vinculoId, modulo, acao, alcance } = r.valor;
      const declaracao = verificador.catalogo.get(modulo);
      if (!declaracao)
        return resposta.code(400).send({ code: "MODULO_DESCONHECIDO", message: "Módulo desconhecido." });
      const acaoValida =
        acao === "ver_sensiveis"
          ? declaracao.temDadosSensiveis
          : (declaracao.acoes as string[]).includes(acao);
      if (!acaoValida)
        return resposta.code(400).send({ code: "ACAO_INVALIDA", message: "Esse módulo não tem essa ação." });

      const resultado = await comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, async (c) => {
        const alvo = await c.query<{ perfil: string }>(
          "select perfil from vinculos where id = $1 and empresa_id = empresa_ativa()",
          [vinculoId],
        );
        if (!alvo.rows[0]) return "nao_encontrado" as const;
        if (alvo.rows[0].perfil === "administrador") return "administrador" as const;
        await c.query(
          `insert into ajustes_de_permissao (empresa_id, vinculo_id, modulo, acao, alcance, feito_por)
           values (empresa_ativa(), $1, $2, $3, $4, $5)
           on conflict (vinculo_id, modulo, acao)
           do update set alcance = excluded.alcance, feito_por = excluded.feito_por, feito_em = now()`,
          [vinculoId, modulo, acao, alcance, sessao.pessoa.id],
        );
        return "ok" as const;
      });
      if (resultado === "nao_encontrado") {
        return resposta
          .code(404)
          .send({ code: "VINCULO_NAO_ENCONTRADO", message: "Pessoa não encontrada nesta empresa." });
      }
      if (resultado === "administrador") {
        return resposta.code(400).send({
          code: "ADMINISTRADOR_SEM_AJUSTE",
          message: "O administrador já pode tudo na empresa; não há o que ajustar.",
        });
      }
      pedido.log.info(
        { evento: "permissao.alterou", vinculoId, modulo, acao, alcance },
        "Permissão ajustada",
      );
      await auditar(
        poolApp,
        {
          empresaId: sessao.empresaId,
          ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
          acao: "permissao.alterou",
          alvo: { tipo: "vinculo", id: vinculoId },
          origem: origemDoPedido(pedido),
          rastreio: pedido.id,
          detalhes: { modulo, acao, alcance },
        },
        pedido.log,
      );
      return { ok: true };
    },
  );
}

/** Filtros da consulta da auditoria, todos opcionais. */
interface FiltrosDaAuditoria {
  pessoa?: string;
  acao?: string;
  desde?: string;
  ate?: string;
  limite?: string;
}

/** Igual à regra da coluna areas_do_vinculo.area. */
const AREA = /^[a-z][a-z0-9_]{1,39}$/;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function registrarRotaDaAuditoria(
  app: FastifyInstance,
  verificador: Verificador,
  poolApp: pg.Pool,
): void {
  // Consulta simples para o administrador (M1-09): os eventos da empresa ativa, dos mais novos para os mais
  // antigos, com filtro por pessoa, ação e período. O banco só mostra os eventos da própria empresa. Quando quem fez
  // foi um agente, vem o nome dele (também de agente desligado; pedido do Sandro em 12/12/2026, cartão #365).
  app.get(
    "/empresa/auditoria",
    { preHandler: verificador.exigir("auditoria", "ver") },
    async (pedido, resposta) => {
      const { sessao } = acessoDo(pedido);
      const f = pedido.query as FiltrosDaAuditoria;
      const condicoes: string[] = ["empresa_id = empresa_ativa()"];
      const valores: unknown[] = [];
      if (f.pessoa) {
        if (!UUID.test(f.pessoa)) return resposta.code(400).send({ code: "PEDIDO_INVALIDO" });
        valores.push(f.pessoa);
        condicoes.push(`ator->>'pessoaId' = $${valores.length}`);
      }
      if (f.acao) {
        if (!/^[a-z_.]{2,80}$/.test(f.acao)) return resposta.code(400).send({ code: "PEDIDO_INVALIDO" });
        valores.push(f.acao.includes(".") ? f.acao : `${f.acao}.%`);
        condicoes.push(f.acao.includes(".") ? `acao = $${valores.length}` : `acao like $${valores.length}`);
      }
      for (const [campo, operador] of [
        ["desde", ">="],
        ["ate", "<="],
      ] as const) {
        const valor = f[campo];
        if (!valor) continue;
        if (Number.isNaN(Date.parse(valor))) return resposta.code(400).send({ code: "PEDIDO_INVALIDO" });
        valores.push(valor);
        condicoes.push(`ocorrido_em ${operador} $${valores.length}`);
      }
      const limite = Math.min(Math.max(Number(f.limite ?? 100) || 100, 1), 500);
      valores.push(limite);
      return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, async (c) => {
        const r = await c.query(
          `select sequencia, ator, acao, alvo, origem, ocorrido_em, rastreio, detalhes,
                  (select g.nome from agentes g
                    where g.empresa_id = eventos.empresa_id and g.id::text = eventos.ator->>'agenteId') as nome_do_agente
           from auditoria.eventos where ${condicoes.join(" and ")}
          order by sequencia desc limit $${valores.length}`,
          valores,
        );
        return r.rows;
      });
    },
  );
}

/** Telas do administrador (M1-10): permissões de uma pessoa e a segurança da empresa. */
export function registrarRotasDoAdministrador(
  app: FastifyInstance,
  verificador: Verificador,
  poolApp: pg.Pool,
): void {
  // As permissões calculadas de uma pessoa da empresa, módulo por módulo, com os ajustes feitos.
  app.get(
    "/empresa/pessoas/:vinculoId/permissoes",
    { preHandler: verificador.exigir("permissoes", "ver") },
    async (pedido, resposta) => {
      const { sessao } = acessoDo(pedido);
      const { vinculoId } = pedido.params as { vinculoId: string };
      if (!/^[0-9a-f-]{36}$/i.test(vinculoId)) return resposta.code(400).send({ code: "PEDIDO_INVALIDO" });
      const dados = await comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, async (c) => {
        const v = await c.query<{ perfil: Perfil; area: string | null; nome: string; pessoa_id: string }>(
          `select v.perfil, v.area, p.nome, p.id as pessoa_id from vinculos v join pessoas p on p.id = v.pessoa_id
            where v.id = $1 and v.empresa_id = empresa_ativa()`,
          [vinculoId],
        );
        const a = await c.query<Ajuste>(
          "select modulo, acao, alcance from ajustes_de_permissao where vinculo_id = $1",
          [vinculoId],
        );
        return { vinculo: v.rows[0], ajustes: a.rows, areas: await lerAreasDoVinculo(c, vinculoId) };
      });
      if (!dados.vinculo) return resposta.code(404).send({ code: "VINCULO_NAO_ENCONTRADO" });
      const { vinculo, ajustes, areas } = dados;
      return {
        pessoa: { nome: vinculo.nome, perfil: vinculo.perfil, area: vinculo.area, areas },
        modulos: [...verificador.catalogo.values()].map((m) => ({
          id: m.id,
          nome: m.nome,
          acoes: m.acoes,
          temDadosSensiveis: m.temDadosSensiveis,
          permissao: permissaoNoModulo({ ...vinculo, areas }, m, ajustes),
          ajustes: Object.fromEntries(
            ajustes.filter((x) => x.modulo === m.id).map((x) => [x.acao, x.alcance]),
          ),
        })),
      };
    },
  );

  // Trocar o perfil e as áreas de quem já está na empresa (decisões 0067 e 0068): administrador, ou as áreas, sem
  // limite, com o papel em cada uma (gestor ou membro). Além de "permissoes.editar", só o administrador: o banco
  // confere de novo (ninguém o próprio, nunca sem administrador). Os ajustes continuam.
  app.put(
    "/empresa/pessoas/:vinculoId/perfil",
    { preHandler: verificador.exigir("permissoes", "editar") },
    async (pedido, resposta) => {
      const { sessao, permissoes } = acessoDo(pedido);
      const { vinculoId } = pedido.params as { vinculoId: string };
      const corpo = (pedido.body ?? {}) as { administrador?: unknown; areas?: unknown };
      const administrador = corpo.administrador;
      const lista = administrador === true ? [] : corpo.areas;
      const areasValidas =
        Array.isArray(lista) &&
        lista.every(
          (x) =>
            typeof x === "object" &&
            x !== null &&
            typeof (x as AreaDoVinculo).area === "string" &&
            AREA.test((x as AreaDoVinculo).area) &&
            ((x as AreaDoVinculo).papel === "gestor" || (x as AreaDoVinculo).papel === "membro") &&
            Object.keys(x).length === 2,
        );
      if (!/^[0-9a-f-]{36}$/i.test(vinculoId) || typeof administrador !== "boolean" || !areasValidas) {
        return resposta.code(400).send({ code: "PEDIDO_INVALIDO", message: "Perfil ou áreas inválidos." });
      }
      const areas = lista as AreaDoVinculo[];
      if (new Set(areas.map((a) => a.area)).size !== areas.length) {
        return resposta
          .code(400)
          .send({ code: "PEDIDO_INVALIDO", message: "A mesma área aparece mais de uma vez." });
      }
      if (permissoes.perfil !== "administrador") {
        return resposta.code(403).send({
          code: "SEM_PERMISSAO",
          message: "Só o administrador troca o perfil e as áreas de uma pessoa.",
        });
      }
      let antes: { perfil_antes: string; areas_antes: AreaDoVinculo[] } | undefined;
      try {
        antes = await comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, async (c) => {
          const r = await c.query<{ perfil_antes: string; areas_antes: AreaDoVinculo[] }>(
            "select * from trocar_perfil_e_areas($1, $2, $3::jsonb, $4)",
            [vinculoId, administrador, JSON.stringify(areas), sessao.pessoa.id],
          );
          return r.rows[0];
        });
      } catch (erro) {
        const texto = String(erro);
        if (/não está nesta empresa/.test(texto))
          return resposta
            .code(404)
            .send({ code: "VINCULO_NAO_ENCONTRADO", message: "Pessoa não encontrada nesta empresa." });
        const message = /o próprio perfil/.test(texto)
          ? "Você não pode trocar o seu próprio perfil."
          : /sem administrador/.test(texto)
            ? "A empresa não pode ficar sem administrador. Promova outra pessoa antes."
            : "Não foi possível trocar o perfil.";
        return resposta.code(400).send({ code: "NAO_PODE_TROCAR", message });
      }
      await auditar(
        poolApp,
        {
          empresaId: sessao.empresaId,
          ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
          acao: "vinculo.mudou_perfil",
          alvo: { tipo: "vinculo", id: vinculoId },
          origem: origemDoPedido(pedido),
          rastreio: pedido.id,
          detalhes: {
            perfilAntes: antes?.perfil_antes ?? null,
            areasAntes: antes?.areas_antes ?? [],
            administrador,
            areas: administrador ? [] : areas,
          },
        },
        pedido.log,
      );
      return { ok: true };
    },
  );

  app.get("/empresa/seguranca", { preHandler: verificador.exigir("seguranca", "ver") }, async (pedido) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, async (c) => {
      const r = await c.query<{ exigir_dois_fatores: boolean; exigir_passkey: boolean }>(
        "select exigir_dois_fatores, exigir_passkey from empresas where id = empresa_ativa()",
      );
      return {
        exigirDoisFatores: r.rows[0]?.exigir_dois_fatores ?? false,
        exigirPasskey: r.rows[0]?.exigir_passkey ?? false,
      };
    });
  });

  app.put(
    "/empresa/seguranca",
    { preHandler: verificador.exigir("seguranca", "editar") },
    async (pedido, resposta) => {
      const { sessao } = acessoDo(pedido);
      const corpo = (pedido.body ?? {}) as { exigirDoisFatores?: unknown; exigirPasskey?: unknown };
      if (typeof corpo.exigirDoisFatores !== "boolean" || typeof corpo.exigirPasskey !== "boolean") {
        return resposta.code(400).send({ code: "PEDIDO_INVALIDO" });
      }
      await comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, (c) =>
        c.query(
          "update empresas set exigir_dois_fatores = $1, exigir_passkey = $2, atualizada_em = now() where id = empresa_ativa()",
          [corpo.exigirDoisFatores, corpo.exigirPasskey],
        ),
      );
      await auditar(
        poolApp,
        {
          empresaId: sessao.empresaId,
          ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
          acao: "empresa.alterou",
          alvo: { tipo: "empresa", id: sessao.empresaId },
          origem: origemDoPedido(pedido),
          rastreio: pedido.id,
          detalhes: { exigirDoisFatores: corpo.exigirDoisFatores, exigirPasskey: corpo.exigirPasskey },
        },
        pedido.log,
      );
      return { ok: true };
    },
  );
}

export { permissoesNaEmpresa };
