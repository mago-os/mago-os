/**
 * Rotas das contas a pagar e a receber (M10-02, decisão 0085). Módulo "financeiro":
 * - ver: listar e ver lançamentos (no alcance de "ver") e baixar os comprovantes;
 * - criar: lançar (uma vez ou parcelado);
 * - editar: mudar, cancelar, parar de repetir, dar baixa, estornar e anexar comprovante (no alcance de "editar").
 * Dar baixa e estornar pedem o segundo fator ligado (o plano: quem mexe em pagamentos usa 2FA). Os valores nunca
 * entram na auditoria.
 */
import {
  conferir,
  conferirPedidoDeLancamento,
  conferirPedidoDeMudarLancamento,
  FiltroDeLancamentos,
  MAXIMO_DE_COMPROVANTES,
  PedidoDeBaixa,
  PedidoDeCancelarLancamento,
  PedidoDeComprovante,
  PedidoDeEstorno,
  PedidoDePararDeRepetir,
  type Problema,
  TAMANHO_MAXIMO_DO_COMPROVANTE,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { temSegundoFator } from "../acesso/dois-fatores.ts";
import { origemDoPedido } from "../acesso/rotas.ts";
import type { ServicosDosAnexos } from "../anexos/servico.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import {
  buscarLancamento,
  caminhoDoComprovante,
  cancelarLancamento,
  comprovanteConfere,
  contarComprovantes,
  criarLancamento,
  darBaixa,
  estornarBaixa,
  gravarComprovante,
  hojeNaEmpresa,
  lancamentoDaBaixa,
  listarLancamentos,
  mudarLancamento,
  pararDeRepetir,
  verLancamento,
} from "./lancamentos.ts";
import { RecusaDoFinanceiro } from "./servico.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

const naoEncontrado = (resposta: FastifyReply) =>
  resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Lançamento não encontrado." });

/** Lê o filtro da consulta: listas como "a,b" ou repetidas. */
export function filtroDaConsulta(query: unknown) {
  const q = { ...(query as Record<string, string | string[]>) } as Record<string, unknown>;
  for (const k of Object.keys(q)) if (q[k] === "") delete q[k];
  if (q.situacoes !== undefined) {
    const lista = Array.isArray(q.situacoes) ? q.situacoes : String(q.situacoes).split(",");
    q.situacoes = lista.map((x) => String(x).trim()).filter(Boolean);
  }
  return conferir(FiltroDeLancamentos, q);
}

export function registrarRotasDosLancamentos(
  app: FastifyInstance,
  verificador: Verificador,
  poolApp: pg.Pool,
  arquivos: ServicosDosAnexos | null,
): void {
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  const registrar = (pedido: FastifyRequest, acao: string, id: string, detalhes: Record<string, unknown>) => {
    const { sessao } = acessoDo(pedido);
    return auditar(
      poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao,
        alvo: { tipo: "lancamento_financeiro", id },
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
      const e = erro as { code?: string };
      if (e.code === "23503")
        return resposta
          .code(400)
          .send({ code: "RECUSADO", message: "Não encontrei o que foi indicado nesta empresa." });
      throw erro;
    }
  };
  /** Dar baixa e estornar: só com o segundo fator ligado. */
  const semSegundoFator = (pedido: FastifyRequest, resposta: FastifyReply) => {
    if (temSegundoFator(acessoDo(pedido).sessao.estado.dois)) return false;
    resposta.code(403).send({
      code: "SEGUNDO_FATOR_NECESSARIO",
      message: "Para registrar pagamentos, ligue a verificação em duas etapas na sua conta.",
    });
    return true;
  };
  const exigir = (acao: "ver" | "criar" | "editar") => ({
    preHandler: verificador.exigir("financeiro", acao),
  });

  app.get("/financeiro/lancamentos", exigir("ver"), async (pedido, resposta) => {
    const r = filtroDaConsulta(pedido.query);
    if (!r.ok) return invalido(resposta, r.problemas);
    const { filtro } = acessoDo(pedido);
    return naEmpresa(pedido, async (c) => listarLancamentos(c, r.valor, filtro, await hojeNaEmpresa(c)));
  });

  app.get("/financeiro/lancamentos/:id", exigir("ver"), async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    const { filtro } = acessoDo(pedido);
    const completo = await naEmpresa(pedido, async (c) =>
      verLancamento(c, id, filtro, await hojeNaEmpresa(c)),
    );
    return completo ?? naoEncontrado(resposta);
  });

  app.post("/financeiro/lancamentos", exigir("criar"), async (pedido, resposta) => {
    const r = conferirPedidoDeLancamento(pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const { sessao } = acessoDo(pedido);
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, async (c) => {
        const ids = await criarLancamento(c, { pessoaId: sessao.pessoa.id }, r.valor, await hojeNaEmpresa(c));
        return {
          ids,
          lancamento: await buscarLancamento(c, ids[0] as string, { tipo: "tudo" }, await hojeNaEmpresa(c)),
        };
      });
      await registrar(pedido, "financeiro.lancou", feito.ids[0] as string, {
        tipo: r.valor.tipo,
        parcelas: feito.ids.length,
      });
      return resposta.code(201).send({ lancamento: feito.lancamento, ids: feito.ids });
    });
  });

  app.post("/financeiro/lancamentos/:id", exigir("editar"), async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    const r = conferirPedidoDeMudarLancamento(pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const { filtro } = acessoDo(pedido);
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, async (c) => {
        const hoje = await hojeNaEmpresa(c);
        const l = await buscarLancamento(c, id, filtro, hoje);
        if (!l) return null;
        const m = await mudarLancamento(c, l, r.valor);
        return { ...m, lancamento: await buscarLancamento(c, id, { tipo: "tudo" }, hoje) };
      });
      if (!feito) return naoEncontrado(resposta);
      await registrar(pedido, "financeiro.mudou_lancamento", id, {
        campos: feito.campos.map((x) => (x === "valorCentavos" ? "valor" : x)),
        lancamentos: feito.ids.length,
      });
      return { lancamento: feito.lancamento, ids: feito.ids };
    });
  });

  app.post("/financeiro/lancamentos/:id/cancelar", exigir("editar"), async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    const r = conferir(PedidoDeCancelarLancamento, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const { filtro } = acessoDo(pedido);
    return comRecusa(resposta, async () => {
      const ids = await naEmpresa(pedido, async (c) => {
        const l = await buscarLancamento(c, id, filtro, await hojeNaEmpresa(c));
        return l ? cancelarLancamento(c, l, r.valor.motivo, r.valor.aplicarEm) : null;
      });
      if (!ids) return naoEncontrado(resposta);
      await registrar(pedido, "financeiro.cancelou", id, { lancamentos: ids.length });
      return { cancelados: ids };
    });
  });

  app.post("/financeiro/lancamentos/:id/parar-de-repetir", exigir("editar"), async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    const r = conferir(PedidoDePararDeRepetir, pedido.body ?? {});
    if (!r.ok) return invalido(resposta, r.problemas);
    const { filtro } = acessoDo(pedido);
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, async (c) => {
        const l = await buscarLancamento(c, id, filtro, await hojeNaEmpresa(c));
        return l ? pararDeRepetir(c, l, r.valor.cancelarEmAberto ?? false) : null;
      });
      if (!feito) return naoEncontrado(resposta);
      await registrar(pedido, "financeiro.parou_de_repetir", id, { cancelados: feito.cancelados.length });
      return feito;
    });
  });

  app.post("/financeiro/lancamentos/:id/baixas", exigir("editar"), async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    const r = conferir(PedidoDeBaixa, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    if (semSegundoFator(pedido, resposta)) return resposta;
    const { filtro, sessao } = acessoDo(pedido);
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, async (c) => {
        const hoje = await hojeNaEmpresa(c);
        const l = await buscarLancamento(c, id, filtro, hoje);
        if (!l) return null;
        const b = await darBaixa(c, sessao.pessoa.id, l, r.valor, hoje);
        return { ...b, completo: await verLancamento(c, id, { tipo: "tudo" }, hoje) };
      });
      if (!feito) return naoEncontrado(resposta);
      await registrar(pedido, "financeiro.deu_baixa", id, {
        baixaId: feito.baixaId,
        situacao: feito.situacao,
      });
      return resposta.code(201).send(feito.completo);
    });
  });

  app.post("/financeiro/baixas/:id/estornar", exigir("editar"), async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    const r = conferir(PedidoDeEstorno, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    if (semSegundoFator(pedido, resposta)) return resposta;
    const { filtro, sessao } = acessoDo(pedido);
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, async (c) => {
        const hoje = await hojeNaEmpresa(c);
        const lancamentoId = await lancamentoDaBaixa(c, id);
        if (!lancamentoId || !(await buscarLancamento(c, lancamentoId, filtro, hoje))) return null;
        const e = await estornarBaixa(c, sessao.pessoa.id, id, r.valor.motivo);
        return e && { ...e, completo: await verLancamento(c, lancamentoId, { tipo: "tudo" }, hoje) };
      });
      if (!feito) return naoEncontrado(resposta);
      await registrar(pedido, "financeiro.estornou", feito.lancamentoId, {
        baixaId: id,
        situacao: feito.situacao,
      });
      return feito.completo;
    });
  });

  app.post(
    "/financeiro/lancamentos/:id/comprovantes",
    { ...exigir("editar"), bodyLimit: 36 * 1024 * 1024 },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const r = conferir(PedidoDeComprovante, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { filtro, sessao } = acessoDo(pedido);
      return comRecusa(resposta, async () => {
        const existe = await naEmpresa(pedido, async (c) => {
          const l = await buscarLancamento(c, id, filtro, await hojeNaEmpresa(c));
          if (!l) return false;
          if ((await contarComprovantes(c, id)) >= MAXIMO_DE_COMPROVANTES)
            throw new RecusaDoFinanceiro(`Cada lançamento tem até ${MAXIMO_DE_COMPROVANTES} comprovantes.`);
          return true;
        });
        if (!existe) return naoEncontrado(resposta);
        const comprovanteId = await guardarComprovante(
          arquivos,
          sessao.empresaId,
          r.valor.tipo,
          r.valor.arquivo,
        );
        try {
          await naEmpresa(pedido, (c) =>
            gravarComprovante(c, {
              id: comprovanteId.id,
              lancamentoId: id,
              nome: r.valor.nome,
              tipo: r.valor.tipo,
              tamanho: comprovanteId.tamanho,
              caminho: comprovanteId.caminho,
              pessoaId: sessao.pessoa.id,
              agenteId: null,
            }),
          );
        } catch (erro) {
          await arquivos?.deposito.apagar(comprovanteId.caminho).catch(() => {});
          throw erro;
        }
        await registrar(pedido, "financeiro.anexou", id, {
          comprovanteId: comprovanteId.id,
          tipo: r.valor.tipo,
        });
        const completo = await naEmpresa(pedido, async (c) =>
          verLancamento(c, id, { tipo: "tudo" }, await hojeNaEmpresa(c)),
        );
        return resposta.code(201).send(completo);
      });
    },
  );

  // O comprovante: um link curto do depósito (abre na tela a imagem e o PDF).
  app.get(
    "/financeiro/lancamentos/:id/comprovantes/:comprovante",
    exigir("ver"),
    async (pedido, resposta) => {
      const { id, comprovante } = pedido.params as { id: string; comprovante: string };
      if (!UUID.test(id) || !UUID.test(comprovante)) return naoEncontrado(resposta);
      if (!arquivos)
        return resposta.code(503).send({ code: "SEM_ARQUIVOS", message: "Os arquivos não estão ligados." });
      const { filtro } = acessoDo(pedido);
      const c = await naEmpresa(pedido, async (cx) =>
        (await buscarLancamento(cx, id, filtro, await hojeNaEmpresa(cx)))
          ? caminhoDoComprovante(cx, id, comprovante)
          : null,
      );
      if (!c) return naoEncontrado(resposta);
      const link = arquivos.deposito.linkDeDownload(c.caminho, c.nome, c.tipo, 300);
      return resposta.redirect(link.url, 302);
    },
  );
}

/** Confere o formato e o antivírus e grava no depósito. Devolve o id, o caminho e o tamanho. */
export async function guardarComprovante(
  arquivos: ServicosDosAnexos | null,
  empresaId: string,
  tipo: Parameters<typeof comprovanteConfere>[0],
  base64: string,
): Promise<{ id: string; caminho: string; tamanho: number }> {
  if (!arquivos) throw new RecusaDoFinanceiro("Os arquivos ainda não estão ligados neste ambiente.");
  const dados = Buffer.from(base64, "base64");
  if (dados.length === 0 || dados.length > TAMANHO_MAXIMO_DO_COMPROVANTE)
    throw new RecusaDoFinanceiro("O comprovante precisa ter até 25 MB.");
  if (!comprovanteConfere(tipo, dados)) throw new RecusaDoFinanceiro("O arquivo não é do formato informado.");
  let limpo: boolean;
  try {
    limpo = (await arquivos.antivirus.conferir(dados)).limpo;
  } catch {
    throw new RecusaDoFinanceiro("O antivírus está fora do ar. Tente de novo em alguns minutos.");
  }
  if (!limpo) throw new RecusaDoFinanceiro("O antivírus recusou esse arquivo.");
  const id = crypto.randomUUID();
  const caminho = `financeiro/${empresaId}/${id}`;
  await arquivos.deposito.gravar(caminho, dados, tipo);
  return { id, caminho, tamanho: dados.length };
}
