/**
 * Rotas das filas, categorias, prazos, horário e feriados do atendimento (M11-02, decisão 0103). Ver é de quem vê
 * chamados; mudar é "aprovar" (o administrador e o gestor da área atendimento). A própria disponibilidade (fora e
 * férias) cada pessoa marca para si; o gestor marca pela pessoa.
 */
import {
  conferir,
  conferirHorarioDoAtendimento,
  conferirPedidoDeFila,
  conferirPedidoDeRegraDePrazo,
  PedidoDeCategoriaDeChamado,
  PedidoDeDisponibilidade,
  PedidoDeFeriado,
  PedidoDeFeriadosNacionais,
  type Problema,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import {
  apagarFeriado,
  apagarFila,
  apagarRegraDePrazo,
  criarCategoria,
  criarFeriado,
  criarFila,
  garantirFilaPadrao,
  horarioDoAtendimento,
  listarCategorias,
  listarFeriados,
  listarFilas,
  listarRegrasDePrazo,
  mudarCategoria,
  mudarDisponibilidade,
  mudarFila,
  salvarHorarioDoAtendimento,
  salvarRegraDePrazo,
  trazerFeriadosNacionais,
} from "./filas.ts";
import { RecusaDoAtendimento } from "./servico.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

const naoEncontrado = (resposta: FastifyReply, o = "Item") =>
  resposta.code(404).send({ code: "NAO_ENCONTRADO", message: `${o} não encontrado.` });

export function registrarRotasDasFilas(
  app: FastifyInstance,
  verificador: Verificador,
  poolApp: pg.Pool,
): void {
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  const registrar = (
    pedido: FastifyRequest,
    acao: string,
    alvo: { tipo: string; id: string },
    detalhes = {},
  ) => {
    const { sessao } = acessoDo(pedido);
    return auditar(
      poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao,
        alvo,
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
      if (erro instanceof RecusaDoAtendimento)
        return resposta.code(400).send({ code: "RECUSADO", message: erro.message });
      throw erro;
    }
  };
  const ver = { preHandler: verificador.exigir("atendimento", "ver") };
  const configurar = { preHandler: verificador.exigir("atendimento", "aprovar") };

  // Filas. A primeira leitura cria a padrão, para a empresa sempre ter uma.
  app.get("/atendimento/filas", ver, async (pedido) => ({
    filas: await naEmpresa(pedido, async (c) => {
      await garantirFilaPadrao(c);
      return listarFilas(c);
    }),
  }));

  app.post("/atendimento/filas", configurar, async (pedido, resposta) => {
    const r = conferirPedidoDeFila(pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const fila = await naEmpresa(pedido, (c) => criarFila(c, r.valor));
      await registrar(pedido, "atendimento.criou_fila", { tipo: "fila_de_atendimento", id: fila.id });
      return resposta.code(201).send({ fila });
    });
  });

  app.post("/atendimento/filas/:id", configurar, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta, "Fila");
    const r = conferirPedidoDeFila(pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const fila = await naEmpresa(pedido, (c) => mudarFila(c, id, r.valor));
      if (!fila) return naoEncontrado(resposta, "Fila");
      await registrar(pedido, "atendimento.mudou_fila", { tipo: "fila_de_atendimento", id });
      return { fila };
    });
  });

  app.delete("/atendimento/filas/:id", configurar, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta, "Fila");
    return comRecusa(resposta, async () => {
      const apagou = await naEmpresa(pedido, (c) => apagarFila(c, id));
      if (!apagou) return naoEncontrado(resposta, "Fila");
      await registrar(pedido, "atendimento.apagou_fila", { tipo: "fila_de_atendimento", id });
      return resposta.code(204).send();
    });
  });

  // A própria disponibilidade (todas as filas da pessoa); o gestor marca por outra pessoa.
  app.post("/atendimento/disponibilidade", ver, async (pedido, resposta) => {
    const r = conferir(PedidoDeDisponibilidade, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const { sessao } = acessoDo(pedido);
    const filas = await naEmpresa(pedido, (c) => mudarDisponibilidade(c, sessao.pessoa.id, r.valor));
    return { filas };
  });

  app.post("/atendimento/disponibilidade/:pessoaId", configurar, async (pedido, resposta) => {
    const { pessoaId } = pedido.params as { pessoaId: string };
    if (!UUID.test(pessoaId)) return naoEncontrado(resposta, "Pessoa");
    const r = conferir(PedidoDeDisponibilidade, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const filas = await naEmpresa(pedido, async (c) => {
      const v = await c.query(
        "select 1 from vinculos where empresa_id = empresa_ativa() and pessoa_id = $1",
        [pessoaId],
      );
      return v.rowCount ? mudarDisponibilidade(c, pessoaId, r.valor) : null;
    });
    if (filas === null) return naoEncontrado(resposta, "Pessoa");
    await registrar(
      pedido,
      "atendimento.mudou_disponibilidade",
      { tipo: "pessoa", id: pessoaId },
      {
        disponivel: r.valor.disponivel,
      },
    );
    return { filas };
  });

  // Categorias.
  app.get("/atendimento/categorias", ver, async (pedido) => {
    const q = pedido.query as { ativas?: string };
    return { categorias: await naEmpresa(pedido, (c) => listarCategorias(c, q.ativas === "true")) };
  });

  app.post("/atendimento/categorias", configurar, async (pedido, resposta) => {
    const r = conferir(PedidoDeCategoriaDeChamado, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const categoria = await naEmpresa(pedido, (c) => criarCategoria(c, r.valor));
      await registrar(pedido, "atendimento.criou_categoria", {
        tipo: "categoria_de_chamado",
        id: categoria.id,
      });
      return resposta.code(201).send({ categoria });
    });
  });

  app.post("/atendimento/categorias/:id", configurar, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta, "Categoria");
    const r = conferir(PedidoDeCategoriaDeChamado, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const categoria = await naEmpresa(pedido, (c) => mudarCategoria(c, id, r.valor));
      if (!categoria) return naoEncontrado(resposta, "Categoria");
      await registrar(pedido, "atendimento.mudou_categoria", { tipo: "categoria_de_chamado", id });
      return { categoria };
    });
  });

  // Prazos.
  app.get("/atendimento/prazos", ver, async (pedido) => ({
    regras: await naEmpresa(pedido, listarRegrasDePrazo),
  }));

  app.post("/atendimento/prazos", configurar, async (pedido, resposta) => {
    const r = conferirPedidoDeRegraDePrazo(pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const regra = await naEmpresa(pedido, (c) => salvarRegraDePrazo(c, r.valor));
      await registrar(
        pedido,
        "atendimento.salvou_prazo",
        { tipo: "regra_de_prazo", id: regra.id },
        {
          prioridade: regra.prioridade,
        },
      );
      return { regra };
    });
  });

  app.delete("/atendimento/prazos/:id", configurar, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta, "Prazo");
    const apagou = await naEmpresa(pedido, (c) => apagarRegraDePrazo(c, id));
    if (!apagou) return naoEncontrado(resposta, "Prazo");
    await registrar(pedido, "atendimento.apagou_prazo", { tipo: "regra_de_prazo", id });
    return resposta.code(204).send();
  });

  // Horário de atendimento e feriados.
  app.get("/atendimento/horario", ver, async (pedido) => ({
    horario: await naEmpresa(pedido, horarioDoAtendimento),
    feriados: await naEmpresa(pedido, listarFeriados),
  }));

  app.post("/atendimento/horario", configurar, async (pedido, resposta) => {
    const r = conferirHorarioDoAtendimento(pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const horario = await naEmpresa(pedido, (c) => salvarHorarioDoAtendimento(c, r.valor));
    const { sessao } = acessoDo(pedido);
    await registrar(pedido, "atendimento.mudou_horario", { tipo: "empresa", id: sessao.empresaId });
    return { horario };
  });

  app.post("/atendimento/feriados", configurar, async (pedido, resposta) => {
    const r = conferir(PedidoDeFeriado, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const feriado = await naEmpresa(pedido, (c) => criarFeriado(c, r.valor));
      await registrar(pedido, "atendimento.criou_feriado", { tipo: "feriado", id: feriado.id });
      return resposta.code(201).send({ feriado });
    });
  });

  app.post("/atendimento/feriados/nacionais", configurar, async (pedido, resposta) => {
    const r = conferir(PedidoDeFeriadosNacionais, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const entraram = await naEmpresa(pedido, (c) => trazerFeriadosNacionais(c, r.valor.ano));
      const { sessao } = acessoDo(pedido);
      await registrar(
        pedido,
        "atendimento.trouxe_feriados",
        { tipo: "empresa", id: sessao.empresaId },
        {
          ano: r.valor.ano,
          entraram,
        },
      );
      return { entraram, feriados: await naEmpresa(pedido, listarFeriados) };
    });
  });

  app.delete("/atendimento/feriados/:id", configurar, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta, "Feriado");
    const apagou = await naEmpresa(pedido, (c) => apagarFeriado(c, id));
    if (!apagou) return naoEncontrado(resposta, "Feriado");
    await registrar(pedido, "atendimento.apagou_feriado", { tipo: "feriado", id });
    return resposta.code(204).send();
  });
}
