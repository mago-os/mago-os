/**
 * Rotas da área de testes do agente (M12-08, decisão 0126). Testa quem pode editar o agente e o responsável por ele.
 * Cada pessoa vê as próprias conversas de teste; o administrador vê todas do agente. Mudar as instruções em rascunho
 * pede a permissão de editar as instruções; o modelo em rascunho, a de editar o agente.
 */
import {
  conferir,
  PedidoDeCasoDeProva,
  PedidoDeMensagemDeTeste,
  PedidoDeTeste,
  type Problema,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { FORMATO_UUID } from "../comum.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import {
  apagarCasoDeProva,
  apagarTeste,
  buscarCasoDeProva,
  buscarTeste,
  criarCasoDeProva,
  criarTeste,
  custoDoTeste,
  listarCasosDeProva,
  listarTestes,
  mandarMensagemNoTeste,
  mensagensDoTeste,
  mudarTeste,
  RecusaDoTeste,
  testeTrabalhando,
} from "./testes.ts";

export interface OpcoesDosTestes {
  verificador: Verificador;
  poolApp: pg.Pool;
  acordar(empresaId: string, execucaoId: string): void;
}

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

export function registrarRotasDosTestes(app: FastifyInstance, o: OpcoesDosTestes): void {
  const { verificador, poolApp } = o;
  const logado = { preHandler: verificador.exigir("agentes", "ver") };
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  const pode = (pedido: FastifyRequest, modulo: string, acao: "ver" | "editar") =>
    (acessoDo(pedido).permissoes.modulos.get(modulo)?.acoes[acao] ?? "nada") !== "nada";
  const eAdministrador = (pedido: FastifyRequest) => acessoDo(pedido).permissoes.perfil === "administrador";
  const eu = (pedido: FastifyRequest) => acessoDo(pedido).sessao.pessoa.id;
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
  const naoEncontrado = (resposta: FastifyReply, o = "Conversa de teste") =>
    resposta.code(404).send({ code: "NAO_ENCONTRADO", message: `${o} não encontrada.` });
  const proibido = (resposta: FastifyReply, message: string) =>
    resposta.code(403).send({ code: "SEM_PERMISSAO", message });
  const comRecusa = async (resposta: FastifyReply, trabalho: () => Promise<unknown>) => {
    try {
      return await trabalho();
    } catch (erro) {
      if (erro instanceof RecusaDoTeste)
        return resposta.code(400).send({ code: "RECUSADO", message: erro.message });
      throw erro;
    }
  };
  /** Testa o agente quem pode editá-lo e o responsável por ele (só agentes internos). */
  const podeTestar = async (c: pg.PoolClient, pedido: FastifyRequest, agenteId: string) => {
    if (!FORMATO_UUID.test(agenteId)) return false;
    const r = await c.query<{ responsavel_id: string }>(
      "select responsavel_id from agentes where id = $1 and empresa_id = empresa_ativa() and tipo = 'interno'",
      [agenteId],
    );
    const a = r.rows[0];
    if (!a) return false;
    return pode(pedido, "agentes", "editar") || a.responsavel_id === eu(pedido);
  };
  /** O rascunho pede a mesma permissão de mudar de verdade. */
  const rascunhoProibido = (pedido: FastifyRequest, corpo: PedidoDeTeste): string | null => {
    if (
      corpo.instrucoesEmRascunho !== undefined &&
      corpo.instrucoesEmRascunho !== null &&
      !pode(pedido, "instrucoes", "editar")
    )
      return "Para testar outras instruções, é preciso poder editar as instruções.";
    if (
      corpo.modeloEmRascunho !== undefined &&
      corpo.modeloEmRascunho !== null &&
      !pode(pedido, "agentes", "editar")
    )
      return "Para testar outro modelo, é preciso poder editar o agente.";
    return null;
  };

  app.get("/agentes/:id/testes", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const feito = await naEmpresa(pedido, async (c) =>
      (await podeTestar(c, pedido, id)) ? listarTestes(c, id, eu(pedido), eAdministrador(pedido)) : null,
    );
    return feito ?? naoEncontrado(resposta, "Agente");
  });

  app.post("/agentes/:id/testes", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const r = conferir(PedidoDeTeste, pedido.body ?? {});
    if (!r.ok) return invalido(resposta, r.problemas);
    const sem = rascunhoProibido(pedido, r.valor);
    if (sem) return proibido(resposta, sem);
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, async (c) =>
        (await podeTestar(c, pedido, id)) ? criarTeste(c, id, eu(pedido), r.valor) : null,
      );
      if (!feito) return naoEncontrado(resposta, "Agente");
      await registrar(pedido, "teste.criou", { tipo: "agente", id }, { conversaDeTesteId: feito.id });
      return resposta.code(201).send(feito);
    });
  });

  app.get("/testes/:id", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const feito = await naEmpresa(pedido, async (c) => {
      const conversa = await buscarTeste(c, id);
      if (!conversa || (conversa.pessoaId !== eu(pedido) && !eAdministrador(pedido))) return null;
      return {
        conversa,
        mensagens: await mensagensDoTeste(c, id),
        trabalhando: await testeTrabalhando(c, id),
        custo: await custoDoTeste(c, id),
        podeMudarInstrucoes: pode(pedido, "instrucoes", "editar"),
      };
    });
    return feito ?? naoEncontrado(resposta);
  });

  app.post("/testes/:id", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const r = conferir(PedidoDeTeste, pedido.body ?? {});
    if (!r.ok) return invalido(resposta, r.problemas);
    const sem = rascunhoProibido(pedido, r.valor);
    if (sem) return proibido(resposta, sem);
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, async (c) => {
        const conversa = await buscarTeste(c, id);
        if (!conversa || conversa.pessoaId !== eu(pedido)) return null;
        return mudarTeste(c, id, r.valor);
      });
      return feito ?? naoEncontrado(resposta);
    });
  });

  app.delete("/testes/:id", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const feito = await naEmpresa(pedido, async (c) => {
      const conversa = await buscarTeste(c, id);
      if (!conversa || (conversa.pessoaId !== eu(pedido) && !eAdministrador(pedido))) return null;
      return (await apagarTeste(c, id)) ? conversa : null;
    });
    if (!feito) return naoEncontrado(resposta);
    await registrar(
      pedido,
      "teste.apagou",
      { tipo: "agente", id: feito.agenteId },
      { conversaDeTesteId: id },
    );
    return { ok: true };
  });

  app.post("/testes/:id/mensagens", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const r = conferir(PedidoDeMensagemDeTeste, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const execucaoId = await naEmpresa(pedido, async (c) => {
        const conversa = await buscarTeste(c, id);
        if (!conversa || conversa.pessoaId !== eu(pedido)) return null;
        // Quem perdeu a permissão de testar o agente não continua o teste.
        if (!(await podeTestar(c, pedido, conversa.agenteId))) return null;
        return mandarMensagemNoTeste(c, conversa, eu(pedido), r.valor.texto);
      });
      if (!execucaoId) return naoEncontrado(resposta);
      o.acordar(acessoDo(pedido).sessao.empresaId, execucaoId);
      return resposta.code(202).send({ execucaoId });
    });
  });

  app.get("/agentes/:id/casos-de-prova", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const feito = await naEmpresa(pedido, async (c) =>
      (await podeTestar(c, pedido, id)) ? listarCasosDeProva(c, id) : null,
    );
    return feito ?? naoEncontrado(resposta, "Agente");
  });

  app.post("/agentes/:id/casos-de-prova", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const r = conferir(PedidoDeCasoDeProva, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, async (c) =>
        (await podeTestar(c, pedido, id)) ? criarCasoDeProva(c, id, eu(pedido), r.valor) : null,
      );
      if (!feito) return naoEncontrado(resposta, "Agente");
      await registrar(pedido, "caso_de_prova.criou", { tipo: "agente", id }, { casoId: feito.id });
      return resposta.code(201).send(feito);
    });
  });

  app.delete("/casos-de-prova/:id", logado, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const feito = await naEmpresa(pedido, async (c) => {
      const caso = await buscarCasoDeProva(c, id);
      if (!caso || !(await podeTestar(c, pedido, caso.agenteId))) return null;
      return (await apagarCasoDeProva(c, id)) ? caso : null;
    });
    if (!feito) return naoEncontrado(resposta, "Caso de prova");
    await registrar(pedido, "caso_de_prova.apagou", { tipo: "agente", id: feito.agenteId }, { casoId: id });
    return { ok: true };
  });
}
