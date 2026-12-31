/**
 * Rotas do expediente, das ausências, dos feriados da empresa e da sugestão de horários (M13-03, decisão 0154).
 *
 * Expediente e ausências: cada pessoa cuida dos seus; o gestor da área ("agenda.editar" em equipe) e o administrador
 * ("tudo") cuidam dos de quem eles cuidam. O expediente padrão e os feriados ficam em Dados da empresa ("empresa").
 * A conferência do horário e a sugestão só dizem se a pessoa pode, nunca o que ela tem marcado.
 */
import {
  type AcaoDoExpediente,
  conferir,
  conferirPedidoDeAusencia,
  conferirPedidoDeExpediente,
  conferirPedidoDeExpedientePadrao,
  conferirPedidoDeSugestao,
  PedidoDeConferirHorario,
  PedidoDeFeriado,
  PedidoDeLembretesPadrao,
  type Problema,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { apagarFeriado, criarFeriado } from "../atendimento/filas.ts";
import { RecusaDoAtendimento } from "../atendimento/servico.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import { diaNoFuso } from "../rotinas/horarios.ts";
import {
  agendaDaEmpresa,
  conferirHorario,
  donaDaAusencia,
  expedienteDaPessoa,
  listarAusencias,
  marcarAusencia,
  mudarExpediente,
  podeCuidarDe,
  salvarExpedientePadrao,
  salvarLembretesPadrao,
  sugerirHorarios,
  tirarAusencia,
} from "./expediente.ts";
import { fusoDaPessoa, RecusaDaAgenda } from "./servico.ts";

const ID = /^[0-9a-f-]{36}$/i;

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

const semPermissao = (resposta: FastifyReply) =>
  resposta.code(403).send({
    code: "SEM_PERMISSAO",
    message: "Só a própria pessoa, o gestor da área dela ou o administrador mudam isso.",
  });

export function registrarRotasDoExpediente(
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
    acao: AcaoDoExpediente,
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
  const tratar = async <T>(resposta: FastifyReply, trabalho: () => Promise<T>) => {
    try {
      return await trabalho();
    } catch (erro) {
      if (erro instanceof RecusaDaAgenda || erro instanceof RecusaDoAtendimento)
        return resposta.code(400).send({ code: "PEDIDO_RECUSADO", message: erro.message });
      throw erro;
    }
  };
  /** De quem: a pessoa pedida (?pessoa=) ou quem pede. */
  const alvoDo = (pedido: FastifyRequest): string | null => {
    const q = pedido.query as { pessoa?: string };
    if (q.pessoa === undefined) return acessoDo(pedido).sessao.pessoa.id;
    return ID.test(q.pessoa) ? q.pessoa : null;
  };

  app.get(
    "/agenda/expediente",
    { preHandler: verificador.exigir("agenda", "ver") },
    async (pedido, resposta) => {
      const alvo = alvoDo(pedido);
      if (!alvo) return resposta.code(400).send({ code: "PEDIDO_INVALIDO", message: "Pessoa inválida." });
      const { sessao, permissoes } = acessoDo(pedido);
      const e = await naEmpresa(pedido, (c) => expedienteDaPessoa(c, permissoes, sessao.pessoa.id, alvo));
      if (!e) return resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Pessoa não encontrada." });
      return e;
    },
  );

  app.post(
    "/agenda/expediente",
    { preHandler: verificador.exigir("agenda", "ver") },
    async (pedido, resposta) => {
      const alvo = alvoDo(pedido);
      if (!alvo) return resposta.code(400).send({ code: "PEDIDO_INVALIDO", message: "Pessoa inválida." });
      const r = conferirPedidoDeExpediente(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao, permissoes } = acessoDo(pedido);
      const feito = await naEmpresa(pedido, async (c) => {
        if (!(await podeCuidarDe(c, permissoes, sessao.pessoa.id, alvo))) return null;
        await mudarExpediente(c, sessao.pessoa.id, alvo, r.valor);
        return expedienteDaPessoa(c, permissoes, sessao.pessoa.id, alvo);
      });
      if (!feito) return semPermissao(resposta);
      await registrar(
        pedido,
        "expediente.mudou",
        { tipo: "pessoa", id: alvo },
        {
          padrao: feito.usaOPadrao,
          segueFeriados: feito.segueFeriados,
        },
      );
      return feito;
    },
  );

  app.get(
    "/agenda/ausencias",
    { preHandler: verificador.exigir("agenda", "ver") },
    async (pedido, resposta) => {
      const alvo = alvoDo(pedido);
      if (!alvo) return resposta.code(400).send({ code: "PEDIDO_INVALIDO", message: "Pessoa inválida." });
      const { sessao, permissoes } = acessoDo(pedido);
      return naEmpresa(pedido, async (c) => {
        const hoje = diaNoFuso(new Date(), await fusoDaPessoa(c, sessao.pessoa.id));
        return {
          ausencias: await listarAusencias(c, permissoes, sessao.pessoa.id, alvo, hoje),
          podeMudar: await podeCuidarDe(c, permissoes, sessao.pessoa.id, alvo),
        };
      });
    },
  );

  app.post(
    "/agenda/ausencias",
    { preHandler: verificador.exigir("agenda", "ver") },
    async (pedido, resposta) => {
      const r = conferirPedidoDeAusencia(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao, permissoes } = acessoDo(pedido);
      const alvo = r.valor.pessoaId ?? sessao.pessoa.id;
      return tratar(resposta, async () => {
        const id = await naEmpresa(pedido, async (c) => {
          if (!(await podeCuidarDe(c, permissoes, sessao.pessoa.id, alvo))) return null;
          return marcarAusencia(c, sessao.pessoa.id, alvo, r.valor);
        });
        if (!id) return semPermissao(resposta);
        await registrar(
          pedido,
          "ausencia.marcou",
          { tipo: "ausencia", id },
          {
            pessoaId: alvo,
            de: r.valor.de,
            ate: r.valor.ate,
          },
        );
        return resposta.code(201).send({ id });
      });
    },
  );

  app.delete(
    "/agenda/ausencias/:id",
    { preHandler: verificador.exigir("agenda", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!ID.test(id))
        return resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Ausência não encontrada." });
      const { sessao, permissoes } = acessoDo(pedido);
      const feito = await naEmpresa(pedido, async (c) => {
        const dona = await donaDaAusencia(c, id);
        if (!dona) return "nao_achou" as const;
        if (!(await podeCuidarDe(c, permissoes, sessao.pessoa.id, dona))) return "sem_permissao" as const;
        await tirarAusencia(c, id);
        return dona;
      });
      if (feito === "nao_achou")
        return resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Ausência não encontrada." });
      if (feito === "sem_permissao") return semPermissao(resposta);
      await registrar(pedido, "ausencia.tirou", { tipo: "ausencia", id }, { pessoaId: feito });
      return resposta.code(204).send();
    },
  );

  /** O horário do evento para cada participante, no fuso dele, e os avisos (fora do expediente, feriado, ausente). */
  app.post(
    "/agenda/conferir-horario",
    { preHandler: verificador.exigir("agenda", "ver") },
    async (pedido, resposta) => {
      const r = conferir(PedidoDeConferirHorario, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao } = acessoDo(pedido);
      return naEmpresa(pedido, async (c) =>
        conferirHorario(c, sessao.pessoa.id, await fusoDaPessoa(c, sessao.pessoa.id), r.valor),
      );
    },
  );

  /** Até 5 horários em que todos podem (expediente, feriados, ausências e compromissos, Google incluído). */
  app.post(
    "/agenda/sugestoes",
    { preHandler: verificador.exigir("agenda", "ver") },
    async (pedido, resposta) => {
      const r = conferirPedidoDeSugestao(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao } = acessoDo(pedido);
      return tratar(resposta, () =>
        naEmpresa(pedido, async (c) =>
          sugerirHorarios(c, sessao.pessoa.id, await fusoDaPessoa(c, sessao.pessoa.id), r.valor),
        ),
      );
    },
  );

  // ---------------------------------------------------------------------------------------- Dados da empresa

  app.get(
    "/empresa/agenda",
    { preHandler: verificador.exigir("empresa", "ver") },
    async (pedido, resposta) => {
      const q = pedido.query as { ano?: string };
      const ano = q.ano === undefined ? new Date().getUTCFullYear() : Number(q.ano);
      if (!Number.isInteger(ano) || ano < 2020 || ano > 2100)
        return resposta.code(400).send({ code: "PEDIDO_INVALIDO", message: "Ano inválido." });
      return naEmpresa(pedido, (c) => agendaDaEmpresa(c, ano));
    },
  );

  app.post(
    "/empresa/agenda/expediente-padrao",
    { preHandler: verificador.exigir("empresa", "editar") },
    async (pedido, resposta) => {
      const r = conferirPedidoDeExpedientePadrao(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao } = acessoDo(pedido);
      const feito = await naEmpresa(pedido, async (c) => {
        await salvarExpedientePadrao(c, r.valor.expedientePadrao);
        return agendaDaEmpresa(c, new Date().getUTCFullYear());
      });
      await registrar(
        pedido,
        "expediente.padrao_mudou",
        { tipo: "empresa", id: sessao.empresaId },
        {
          doAtendimento: feito.padraoDoAtendimento,
        },
      );
      return feito;
    },
  );

  app.post(
    "/empresa/agenda/lembretes-ao-contato",
    { preHandler: verificador.exigir("empresa", "editar") },
    async (pedido, resposta) => {
      const r = conferir(PedidoDeLembretesPadrao, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao } = acessoDo(pedido);
      const feito = await naEmpresa(pedido, async (c) => {
        await salvarLembretesPadrao(c, r.valor.lembretesAoContato);
        return agendaDaEmpresa(c, new Date().getUTCFullYear());
      });
      await registrar(
        pedido,
        "lembretes_ao_contato.padrao_mudou",
        { tipo: "empresa", id: sessao.empresaId },
        { padrao: feito.lembretesDoPadrao },
      );
      return feito;
    },
  );

  app.post(
    "/empresa/agenda/feriados",
    { preHandler: verificador.exigir("empresa", "editar") },
    async (pedido, resposta) => {
      const r = conferir(PedidoDeFeriado, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return tratar(resposta, async () =>
        resposta.code(201).send(await naEmpresa(pedido, (c) => criarFeriado(c, r.valor))),
      );
    },
  );

  app.delete(
    "/empresa/agenda/feriados/:id",
    { preHandler: verificador.exigir("empresa", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const apagou = ID.test(id) && (await naEmpresa(pedido, (c) => apagarFeriado(c, id)));
      if (!apagou)
        return resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Feriado não encontrado." });
      return resposta.code(204).send();
    },
  );
}
