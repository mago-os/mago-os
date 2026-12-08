/**
 * Rotas dos times de vendas e dos agentes personalizáveis (M9-13, decisão 0080).
 *
 * - O time do funil: ver, quem vê vendas; mudar, quem configura vendas ("aprovar", o administrador).
 * - O time visto do canal e "Usar o time do funil": quem vê e quem configura canais.
 * - "Criar outro SDR" (duplicar o agente): quem cadastra agentes. "Voltar ao original": quem edita instruções.
 *   "Duplicar e editar" a skill pronta: quem publica skills ("aprovar" das instruções), porque a cópia já entra publicada.
 *
 * Cada mudança vira evento de auditoria, sem textos nos detalhes.
 */
import {
  conferir,
  conferirPedidoDeTimeDeVendas,
  PedidoDeDuplicarAgente,
  PedidoDeDuplicarSkill,
  type Problema,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import { RecusaDeVendas } from "./recusa.ts";
import {
  duplicarAgente,
  duplicarSkill,
  modeloDeOrigem,
  salvarTimeDoFunil,
  timeDoCanal,
  timeDoFunil,
  usarOTimeDoFunil,
  voltarAoOriginal,
} from "./times.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

const naoEncontrado = (resposta: FastifyReply, o: string) =>
  resposta.code(404).send({ code: "NAO_ENCONTRADO", message: `${o} não encontrado.` });

const comRecusa = async (resposta: FastifyReply, trabalho: () => Promise<unknown>) => {
  try {
    return await trabalho();
  } catch (erro) {
    if (erro instanceof RecusaDeVendas)
      return resposta.code(400).send({ code: "RECUSADO", message: erro.message });
    throw erro;
  }
};

export function registrarRotasDosTimes(
  app: FastifyInstance,
  verificador: Verificador,
  poolApp: pg.Pool,
): void {
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  const quem = (pedido: FastifyRequest) => acessoDo(pedido).sessao.pessoa.id;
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
  const idDo = (pedido: FastifyRequest) => (pedido.params as { id: string }).id;

  // O time do funil (Vendas › Configurações, no editor do funil).
  app.get(
    "/vendas/funis/:id/time",
    { preHandler: verificador.exigir("vendas", "ver") },
    async (pedido, resposta) => {
      const id = idDo(pedido);
      if (!UUID.test(id)) return naoEncontrado(resposta, "Funil");
      const time = await naEmpresa(pedido, (c) => timeDoFunil(c, id));
      return time ? { time } : naoEncontrado(resposta, "Funil");
    },
  );
  app.post(
    "/vendas/funis/:id/time",
    { preHandler: verificador.exigir("vendas", "aprovar") },
    async (pedido, resposta) => {
      const id = idDo(pedido);
      if (!UUID.test(id)) return naoEncontrado(resposta, "Funil");
      const r = conferirPedidoDeTimeDeVendas(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const time = await naEmpresa(pedido, (c) => salvarTimeDoFunil(c, id, r.valor));
        if (!time) return naoEncontrado(resposta, "Funil");
        await registrar(
          pedido,
          "funil.mudou_time",
          { tipo: "funil", id },
          {
            agenteGeralId: r.valor.agenteGeralId,
            especialistas: r.valor.especialistas.map((e) => e.agenteId),
          },
        );
        return { time };
      });
    },
  );

  // O time que atende o canal (Configurações › Canais) e "Usar o time do funil".
  app.get(
    "/canais/:id/time",
    { preHandler: verificador.exigir("canais", "ver") },
    async (pedido, resposta) => {
      const id = idDo(pedido);
      if (!UUID.test(id)) return naoEncontrado(resposta, "Canal");
      const time = await naEmpresa(pedido, (c) => timeDoCanal(c, id));
      return time ? { time } : naoEncontrado(resposta, "Canal");
    },
  );
  app.post(
    "/canais/:id/time/usar-do-funil",
    { preHandler: verificador.exigir("canais", "editar") },
    async (pedido, resposta) => {
      const id = idDo(pedido);
      if (!UUID.test(id)) return naoEncontrado(resposta, "Canal");
      const time = await naEmpresa(pedido, (c) => usarOTimeDoFunil(c, id));
      if (!time) return naoEncontrado(resposta, "Canal");
      await registrar(
        pedido,
        "canal.usou_time_do_funil",
        { tipo: "canal", id },
        { funilId: time.funilDoTimeId },
      );
      return { time };
    },
  );

  // Agentes personalizáveis (Agentes › o agente).
  app.get(
    "/agentes/:id/modelo-de-origem",
    { preHandler: verificador.exigir("agentes", "ver") },
    async (pedido, resposta) => {
      const id = idDo(pedido);
      if (!UUID.test(id)) return naoEncontrado(resposta, "Agente");
      const feito = await naEmpresa(pedido, (c) => modeloDeOrigem(c, id));
      return feito ?? naoEncontrado(resposta, "Agente");
    },
  );
  app.post(
    "/agentes/:id/duplicar",
    { preHandler: verificador.exigir("agentes", "criar") },
    async (pedido, resposta) => {
      const id = idDo(pedido);
      if (!UUID.test(id)) return naoEncontrado(resposta, "Agente");
      const r = conferir(PedidoDeDuplicarAgente, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const feito = await naEmpresa(pedido, (c) => duplicarAgente(c, quem(pedido), id, r.valor.nome)).catch(
          (erro: unknown) => {
            // Outro agente com o mesmo nome nasceu ao mesmo tempo (índice agentes_nome_unico).
            if ((erro as { constraint?: string }).constraint === "agentes_nome_unico")
              return "nome_em_uso" as const;
            throw erro;
          },
        );
        if (!feito) return naoEncontrado(resposta, "Agente");
        if (feito === "nome_em_uso")
          return resposta
            .code(409)
            .send({ code: "NOME_EM_USO", message: "Já existe um agente com esse nome." });
        await registrar(pedido, "agente.duplicou", { tipo: "agente", id: feito.agenteId }, { original: id });
        return resposta.code(201).send(feito);
      });
    },
  );
  app.post(
    "/agentes/:id/voltar-ao-original",
    { preHandler: verificador.exigir("instrucoes", "editar") },
    async (pedido, resposta) => {
      const id = idDo(pedido);
      if (!UUID.test(id)) return naoEncontrado(resposta, "Agente");
      const feito = await naEmpresa(pedido, (c) => voltarAoOriginal(c, quem(pedido), id));
      if (!feito) return naoEncontrado(resposta, "Agente");
      if (feito === "sem_modelo")
        return resposta
          .code(409)
          .send({ code: "SEM_MODELO", message: "Este agente não nasceu de um modelo pronto." });
      await registrar(
        pedido,
        "instrucoes.voltou_ao_original",
        { tipo: "agente", id },
        { modelo: feito.modelo, versao: feito.versao },
      );
      return feito;
    },
  );
  app.post(
    "/agentes/:id/skills/duplicar",
    { preHandler: verificador.exigir("instrucoes", "aprovar") },
    async (pedido, resposta) => {
      const id = idDo(pedido);
      if (!UUID.test(id)) return naoEncontrado(resposta, "Agente");
      const r = conferir(PedidoDeDuplicarSkill, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const feito = await naEmpresa(pedido, (c) => duplicarSkill(c, quem(pedido), id, r.valor));
        if (!feito) return naoEncontrado(resposta, "Agente");
        if (feito === "nome_em_uso")
          return resposta
            .code(409)
            .send({ code: "NOME_EM_USO", message: "Já existe uma skill com esse nome." });
        await registrar(
          pedido,
          "skill.duplicou_pronta",
          { tipo: "skill", id: feito.skillId },
          { agenteId: id, pronta: r.valor.skillDaPlataforma },
        );
        return resposta.code(201).send(feito);
      });
    },
  );
}
