/**
 * Rotas da base do financeiro (M10-01, decisão 0084). Módulo de permissão "financeiro": ver (listar e ver
 * categorias, centros de custo e contas) e aprovar (configurar: criar, mudar, arquivar e usar um modelo). Os dados
 * sensíveis das contas (saldo inicial, agência e número) só vão para quem tem "ver dados sensíveis". Nada se apaga
 * de vez. Cada mudança vira o evento de auditoria financeiro.configurou, sem valores nem dados bancários.
 */
import {
  conferir,
  conferirPedidoDeCategoria,
  conferirPedidoDeCentroDeCusto,
  conferirPedidoDeContaFinanceira,
  conferirPedidoDeMudarCategoria,
  conferirPedidoDeMudarCentroDeCusto,
  conferirPedidoDeMudarContaFinanceira,
  FiltroDoFinanceiro,
  PedidoDeModeloDoPlano,
  type Problema,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import {
  buscarCategoria,
  buscarCentroDeCusto,
  buscarConta,
  camposQueMudaram,
  criarCategoria,
  criarCentroDeCusto,
  criarConta,
  listarCategorias,
  listarCentrosDeCusto,
  listarContas,
  mudarCategoria,
  mudarCentroDeCusto,
  mudarConta,
  RecusaDoFinanceiro,
  temLancamentos,
  usarModelo,
} from "./servico.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

const naoEncontrado = (resposta: FastifyReply) =>
  resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Não encontrado no financeiro." });

/** Os campos sensíveis nunca entram nos detalhes da auditoria: só o nome deles, trocado por "dados sensíveis". */
const SENSIVEIS = new Set(["agencia", "numero", "saldoInicialCentavos", "saldoInicialEm", "sensiveis"]);
function camposParaAuditoria(campos: string[]): string[] {
  const fora = campos.filter((c) => !SENSIVEIS.has(c));
  return campos.some((c) => SENSIVEIS.has(c) && c !== "sensiveis") ? [...fora, "dados_sensiveis"] : fora;
}

export function registrarRotasDoFinanceiro(
  app: FastifyInstance,
  verificador: Verificador,
  poolApp: pg.Pool,
): void {
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  const autor = (pedido: FastifyRequest) => ({ pessoaId: acessoDo(pedido).sessao.pessoa.id });
  /** Ver os dados sensíveis vem da permissão do módulo, não da ação que a rota exigiu. */
  const verSensiveis = (pedido: FastifyRequest) =>
    acessoDo(pedido).permissoes.modulos.get("financeiro")?.verSensiveis === true;
  const configurou = (
    pedido: FastifyRequest,
    tipo: string,
    id: string,
    detalhes: Record<string, unknown>,
  ) => {
    const { sessao } = acessoDo(pedido);
    return auditar(
      poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao: "financeiro.configurou",
        alvo: { tipo, id },
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        detalhes,
      },
      pedido.log,
    );
  };
  const comRecusa = async (resposta: FastifyReply, trabalho: () => Promise<unknown>) => {
    try {
      return await trabalho();
    } catch (erro) {
      if (erro instanceof RecusaDoFinanceiro)
        return resposta.code(400).send({ code: "RECUSADO", message: erro.message });
      throw erro;
    }
  };
  const filtroDe = (pedido: FastifyRequest, resposta: FastifyReply) => {
    const q = { ...(pedido.query as Record<string, string>) };
    for (const k of Object.keys(q)) if (q[k] === "") delete q[k];
    const r = conferir(FiltroDoFinanceiro, q);
    if (!r.ok) {
      invalido(resposta, r.problemas);
      return null;
    }
    return r.valor;
  };
  const ver = { preHandler: verificador.exigir("financeiro", "ver") };
  const configurar = { preHandler: verificador.exigir("financeiro", "aprovar") };

  // ---------- Plano de contas ----------

  app.get("/financeiro/categorias", ver, async (pedido, resposta) => {
    const filtro = filtroDe(pedido, resposta);
    if (!filtro) return resposta;
    return naEmpresa(pedido, async (c) => ({
      categorias: await listarCategorias(c, filtro),
      temLancamentos: await temLancamentos(c),
    }));
  });

  app.get("/financeiro/categorias/:id", ver, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    const categoria = await naEmpresa(pedido, (c) => buscarCategoria(c, id));
    return categoria ? { categoria } : naoEncontrado(resposta);
  });

  app.post("/financeiro/categorias", configurar, async (pedido, resposta) => {
    const r = conferirPedidoDeCategoria(pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const categoria = await naEmpresa(pedido, (c) => criarCategoria(c, autor(pedido), r.valor));
      await configurou(pedido, "categoria_financeira", categoria.id, {
        mudanca: "criou",
        tipo: categoria.tipo,
      });
      return resposta.code(201).send({ categoria });
    });
  });

  app.post("/financeiro/categorias/:id", configurar, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    const r = conferirPedidoDeMudarCategoria(pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, (c) => mudarCategoria(c, id, r.valor));
      if (!feito) return naoEncontrado(resposta);
      const campos = camposQueMudaram(feito.antes, feito.depois);
      if (campos.length > 0)
        await configurou(pedido, "categoria_financeira", id, {
          mudanca: campos.includes("situacao")
            ? feito.depois.situacao === "arquivada"
              ? "arquivou"
              : "desarquivou"
            : "mudou",
          campos,
        });
      return { categoria: feito.depois };
    });
  });

  app.post("/financeiro/categorias/modelo", configurar, async (pedido, resposta) => {
    const r = conferir(PedidoDeModeloDoPlano, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, (c) =>
        usarModelo(c, autor(pedido), r.valor.modelo, r.valor.modo),
      );
      const { sessao } = acessoDo(pedido);
      await configurou(pedido, "plano_de_contas", sessao.empresaId, {
        mudanca: r.valor.modo === "trocar" ? "trocou_de_modelo" : "trouxe_categorias_de_modelo",
        modelo: r.valor.modelo,
        ...feito,
      });
      return feito;
    });
  });

  // ---------- Centros de custo ----------

  app.get("/financeiro/centros-de-custo", ver, async (pedido, resposta) => {
    const filtro = filtroDe(pedido, resposta);
    if (!filtro) return resposta;
    return { centros: await naEmpresa(pedido, (c) => listarCentrosDeCusto(c, filtro)) };
  });

  app.get("/financeiro/centros-de-custo/:id", ver, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    const centro = await naEmpresa(pedido, (c) => buscarCentroDeCusto(c, id));
    return centro ? { centro } : naoEncontrado(resposta);
  });

  app.post("/financeiro/centros-de-custo", configurar, async (pedido, resposta) => {
    const r = conferirPedidoDeCentroDeCusto(pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const centro = await naEmpresa(pedido, (c) => criarCentroDeCusto(c, autor(pedido), r.valor));
      await configurou(pedido, "centro_de_custo", centro.id, { mudanca: "criou" });
      return resposta.code(201).send({ centro });
    });
  });

  app.post("/financeiro/centros-de-custo/:id", configurar, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    const r = conferirPedidoDeMudarCentroDeCusto(pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, (c) => mudarCentroDeCusto(c, id, r.valor));
      if (!feito) return naoEncontrado(resposta);
      const campos = camposQueMudaram(feito.antes, feito.depois);
      if (campos.length > 0) await configurou(pedido, "centro_de_custo", id, { mudanca: "mudou", campos });
      return { centro: feito.depois };
    });
  });

  // ---------- Contas ----------

  app.get("/financeiro/contas", ver, async (pedido, resposta) => {
    const filtro = filtroDe(pedido, resposta);
    if (!filtro) return resposta;
    return { contas: await naEmpresa(pedido, (c) => listarContas(c, verSensiveis(pedido), filtro)) };
  });

  app.get("/financeiro/contas/:id", ver, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    const conta = await naEmpresa(pedido, (c) => buscarConta(c, id, verSensiveis(pedido)));
    return conta ? { conta } : naoEncontrado(resposta);
  });

  app.post("/financeiro/contas", configurar, async (pedido, resposta) => {
    const r = conferirPedidoDeContaFinanceira(pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const conta = await naEmpresa(pedido, (c) =>
        criarConta(c, autor(pedido), r.valor, verSensiveis(pedido)),
      );
      await configurou(pedido, "conta_financeira", conta.id, {
        mudanca: "criou",
        tipo: conta.tipo,
        moeda: conta.moeda,
      });
      return resposta.code(201).send({ conta });
    });
  });

  app.post("/financeiro/contas/:id", configurar, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    const r = conferirPedidoDeMudarContaFinanceira(pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, (c) => mudarConta(c, id, r.valor, verSensiveis(pedido)));
      if (!feito) return naoEncontrado(resposta);
      const campos = camposParaAuditoria(camposQueMudaram(feito.antes, feito.depois));
      if (campos.length > 0) await configurou(pedido, "conta_financeira", id, { mudanca: "mudou", campos });
      return { conta: feito.depois };
    });
  });
}
