/**
 * Rotas das agendas do Google (M13-02, decisão 0153). Cada pessoa mexe só nas próprias agendas: o módulo
 * "integracoes" com a ação "ver" basta (a conta é dela, como a conexão pessoal da M13-01).
 */
import {
  type ACOES_AGENDA_GOOGLE,
  conferirPedidoDeAgenda,
  conferirPedidoDeMudancaDaAgenda,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../../acesso/rotas.ts";
import { auditar } from "../../auditoria/registrar.ts";
import { comPessoa } from "../../empresa.ts";
import { acessoDo, type Verificador } from "../../permissoes/verificar.ts";
import { ConexaoIndisponivel, ErroDaIntegracao, type OpcoesDasIntegracoes } from "../servico.ts";
import { agendasDaConta, agendasDaPessoa, ligarAgenda, mudarAgenda, tirarAgenda } from "./servico.ts";
import { lerAgenda } from "./sincronizar.ts";

type AcaoDaAgenda = (typeof ACOES_AGENDA_GOOGLE)[number];

export function registrarRotasDasAgendas(
  app: FastifyInstance,
  o: OpcoesDasIntegracoes & { verificador: Verificador },
): void {
  const { verificador, poolApp } = o;

  function naEmpresa<T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  }

  function registrar(
    pedido: FastifyRequest,
    acao: AcaoDaAgenda,
    agendaId: string,
    detalhes: Record<string, unknown>,
  ) {
    const { sessao } = acessoDo(pedido);
    return auditar(
      poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao,
        alvo: { tipo: "agenda", id: agendaId },
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        detalhes,
      },
      pedido.log,
    );
  }

  function responderErro(resposta: FastifyReply, erro: unknown) {
    if (erro instanceof ErroDaIntegracao)
      return resposta.code(erro.status).send({ code: erro.codigo, message: erro.message });
    if (erro instanceof ConexaoIndisponivel)
      return resposta.code(409).send({
        code: "CONEXAO_PARADA",
        message: "A conta do Google não está funcionando. Conecte de novo.",
      });
    throw erro;
  }

  const ver = { preHandler: verificador.exigir("integracoes", "ver") };

  app.get("/integracoes/agendas", ver, async (pedido) => {
    const { sessao } = acessoDo(pedido);
    return { agendas: await naEmpresa(pedido, (c) => agendasDaPessoa(c, sessao.pessoa.id)) };
  });

  app.get("/integracoes/conexoes/:id/agendas", ver, async (pedido, resposta) => {
    const { sessao } = acessoDo(pedido);
    const { id } = pedido.params as { id: string };
    try {
      return { agendas: await agendasDaConta(o, sessao.empresaId, sessao.pessoa.id, id) };
    } catch (erro) {
      return responderErro(resposta, erro);
    }
  });

  app.post("/integracoes/conexoes/:id/agendas", ver, async (pedido, resposta) => {
    const r = conferirPedidoDeAgenda(pedido.body);
    if (!r.ok) return resposta.code(400).send({ code: "PEDIDO_INVALIDO", problemas: r.problemas });
    const { sessao } = acessoDo(pedido);
    const { id } = pedido.params as { id: string };
    try {
      const agenda = await ligarAgenda(o, sessao.empresaId, sessao.pessoa.id, id, r.valor);
      await registrar(pedido, "agenda.ligou", agenda.id, {
        conexaoId: id,
        modo: agenda.modo,
        principal: agenda.principal,
      });
      return resposta.code(201).send({ agenda });
    } catch (erro) {
      return responderErro(resposta, erro);
    }
  });

  app.post("/integracoes/agendas/:id", ver, async (pedido, resposta) => {
    const r = conferirPedidoDeMudancaDaAgenda(pedido.body);
    if (!r.ok) return resposta.code(400).send({ code: "PEDIDO_INVALIDO", problemas: r.problemas });
    const { sessao } = acessoDo(pedido);
    const { id } = pedido.params as { id: string };
    try {
      const agenda = await naEmpresa(pedido, (c) => mudarAgenda(c, sessao.pessoa.id, id, r.valor));
      await registrar(pedido, "agenda.mudou", id, { modo: agenda.modo, principal: agenda.principal });
      return { agenda };
    } catch (erro) {
      return responderErro(resposta, erro);
    }
  });

  app.delete("/integracoes/agendas/:id", ver, async (pedido, resposta) => {
    const { sessao } = acessoDo(pedido);
    const { id } = pedido.params as { id: string };
    try {
      await naEmpresa(pedido, (c) => tirarAgenda(c, sessao.pessoa.id, id));
      await registrar(pedido, "agenda.tirou", id, {});
      return resposta.code(204).send();
    } catch (erro) {
      return responderErro(resposta, erro);
    }
  });

  /** Lê a agenda agora (o botão "Sincronizar agora"). */
  app.post("/integracoes/agendas/:id/sincronizar", ver, async (pedido, resposta) => {
    const { sessao } = acessoDo(pedido);
    const { id } = pedido.params as { id: string };
    const minha = await naEmpresa(pedido, async (c) =>
      (await agendasDaPessoa(c, sessao.pessoa.id)).find((a) => a.id === id),
    );
    if (!minha)
      return resposta.code(404).send({ code: "AGENDA_NAO_ENCONTRADA", message: "Agenda não encontrada." });
    await lerAgenda(o, sessao.empresaId, id);
    const agenda = await naEmpresa(pedido, async (c) =>
      (await agendasDaPessoa(c, sessao.pessoa.id)).find((a) => a.id === id),
    );
    return { agenda };
  });
}
