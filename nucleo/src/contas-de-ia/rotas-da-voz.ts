/**
 * A voz do agente nas respostas em áudio (M12-14, decisão 0132): ver e escolher a voz e a velocidade, e ouvir uma
 * amostra. A voz paga só aparece com uma conta da empresa que fala; a amostra paga conta no teto do coordenador.
 */
import {
  type ACOES_CONTAS_DE_IA,
  conferir,
  type IdiomaDaConversa,
  PedidoDaVozDoAgente,
  PedidoDeAmostraDaVoz,
  VOZES_GRATIS,
  VOZES_PAGAS,
  type VozDoAgente,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { alcanceCobreAgente, buscarAgente } from "../agentes/servico.ts";
import { auditar } from "../auditoria/registrar.ts";
import { segundosFalados } from "../conversas/fala.ts";
import { registrarVoz, tetoDaVoz } from "../custos/servico.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import type { Cofre } from "./cofre.ts";
import { chaveCifradaDaConta } from "./servico.ts";
import { ErroDaVoz, type Falador } from "./voz.ts";

export interface OpcoesDaVozDoAgente {
  verificador: Verificador;
  poolApp: pg.Pool;
  cofre: Cofre | null;
  falador: Falador;
}

const AMOSTRAS: Record<IdiomaDaConversa, string> = {
  pt: "Olá! Recebi sua mensagem e já estou cuidando do seu pedido. Qualquer dúvida, é só me chamar.",
  en: "Hello! I got your message and I am already taking care of your request. Let me know if you have any questions.",
};

export function registrarRotasDaVozDoAgente(app: FastifyInstance, o: OpcoesDaVozDoAgente): void {
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(o.poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  const registrar = (
    pedido: FastifyRequest,
    acao: (typeof ACOES_CONTAS_DE_IA)[number],
    id: string,
    detalhes: Record<string, unknown>,
  ) => {
    const { sessao } = acessoDo(pedido);
    return auditar(
      o.poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao,
        alvo: { tipo: "agente", id },
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        detalhes,
      },
      pedido.log,
    );
  };
  /** A conta da empresa que fala (só o modelo, sem a chave). */
  const contaQueFala = async (c: pg.PoolClient) =>
    (
      await c.query<{ id: string; endereco: string | null; modelo: string }>(
        `select id, endereco, modelo_de_voz as modelo from contas_de_ia
          where empresa_id = empresa_ativa() and modelo_de_voz is not null
            and provedor = 'compativel_openai' and credencial = 'chave_de_api'`,
      )
    ).rows[0] ?? null;

  app.get(
    "/agentes/:id/voz",
    { preHandler: o.verificador.exigir("agentes", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const feito = await naEmpresa(pedido, async (c) => {
        const agente = await buscarAgente(c, id);
        if (agente?.tipo !== "interno") return null;
        const v = await c.query<{ voz: VozDoAgente | null }>(
          "select voz from agentes where id = $1 and empresa_id = empresa_ativa()",
          [id],
        );
        const conta = await contaQueFala(c);
        return {
          voz: v.rows[0]?.voz ?? null,
          gratis: { ligada: o.falador.gratis !== null, vozes: VOZES_GRATIS },
          paga: conta ? { modelo: conta.modelo, vozes: VOZES_PAGAS } : null,
        };
      });
      return (
        feito ?? resposta.code(404).send({ code: "AGENTE_NAO_ENCONTRADO", message: "Agente não encontrado." })
      );
    },
  );

  app.post(
    "/agentes/:id/voz",
    { preHandler: o.verificador.exigir("agentes", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const r = conferir(PedidoDaVozDoAgente, pedido.body);
      if (!r.ok) return resposta.code(400).send({ code: "PEDIDO_INVALIDO", problemas: r.problemas });
      const voz = r.valor.voz;
      if (voz?.paga && !voz.nome)
        return resposta
          .code(400)
          .send({ code: "PEDIDO_INVALIDO", message: "Escolha uma voz da conta paga." });
      const feito = await naEmpresa(pedido, async (c) => {
        const agente = await buscarAgente(c, id, true);
        if (agente?.tipo !== "interno" || !(await alcanceCobreAgente(c, acessoDo(pedido).filtro, agente)))
          return "nao_encontrado" as const;
        if (voz?.paga && !(await contaQueFala(c))) return "sem_conta" as const;
        await c.query("update agentes set voz = $2 where id = $1 and empresa_id = empresa_ativa()", [
          id,
          voz ? JSON.stringify(voz) : null,
        ]);
        return "ok" as const;
      });
      if (feito === "nao_encontrado")
        return resposta.code(404).send({ code: "AGENTE_NAO_ENCONTRADO", message: "Agente não encontrado." });
      if (feito === "sem_conta")
        return resposta.code(400).send({
          code: "SEM_CONTA_DE_VOZ",
          message: "Escolha antes, em Contas de IA, a conta que fala as respostas.",
        });
      await registrar(pedido, "agente.escolheu_voz", id, {
        paga: voz?.paga ?? false,
        nome: voz?.nome ?? null,
        velocidade: voz?.velocidade ?? 1,
      });
      return { voz };
    },
  );

  app.post(
    "/agentes/:id/voz/amostra",
    { preHandler: o.verificador.exigir("agentes", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const r = conferir(PedidoDeAmostraDaVoz, pedido.body);
      if (!r.ok) return resposta.code(400).send({ code: "PEDIDO_INVALIDO", problemas: r.problemas });
      const { voz } = r.valor;
      const idioma = r.valor.idioma ?? "pt";
      const texto = AMOSTRAS[idioma];
      const { sessao } = acessoDo(pedido);
      const preparo = await naEmpresa(pedido, async (c) => {
        const agente = await buscarAgente(c, id);
        if (agente?.tipo !== "interno") return "nao_encontrado" as const;
        if (!voz.paga) return { paga: null };
        const conta = await contaQueFala(c);
        if (!conta?.endereco || !voz.nome) return "sem_conta" as const;
        const coordenador = (
          await c.query<{ id: string }>(
            "select id from agentes where empresa_id = empresa_ativa() and tipo = 'interno' and papel = 'coordenador'",
          )
        ).rows[0];
        if (!coordenador || !o.cofre) return "sem_conta" as const;
        const motivo = await tetoDaVoz(c, conta.id, coordenador.id);
        if (motivo) return { teto: motivo };
        const cifrada = await chaveCifradaDaConta(c, conta.id);
        if (!cifrada) return "sem_conta" as const;
        return {
          paga: {
            contaId: conta.id,
            endereco: conta.endereco,
            modelo: conta.modelo,
            coordenadorId: coordenador.id,
            chave: await o.cofre.abrirChaveDeIa(c, sessao.empresaId, conta.id, cifrada),
          },
        };
      });
      if (preparo === "nao_encontrado")
        return resposta.code(404).send({ code: "AGENTE_NAO_ENCONTRADO", message: "Agente não encontrado." });
      if (preparo === "sem_conta")
        return resposta.code(400).send({
          code: "SEM_CONTA_DE_VOZ",
          message: "Escolha antes, em Contas de IA, a conta que fala as respostas.",
        });
      if ("teto" in preparo)
        return resposta
          .code(409)
          .send({ code: "NO_TETO", message: `Sem amostra paga agora: ${preparo.teto}.` });
      try {
        if (preparo.paga && voz.nome) {
          const audio = await o.falador.paga({
            endereco: preparo.paga.endereco,
            chave: preparo.paga.chave,
            modelo: preparo.paga.modelo,
            voz: voz.nome,
            velocidade: voz.velocidade,
            texto,
          });
          const paga = preparo.paga;
          await naEmpresa(pedido, (c) =>
            registrarVoz(c, {
              contaId: paga.contaId,
              modelo: paga.modelo,
              segundos: segundosFalados(texto, voz.velocidade),
              agenteId: paga.coordenadorId,
              execucaoId: null,
            }),
          );
          return { mime: audio.mime, base64: audio.dados.toString("base64") };
        }
        if (!o.falador.gratis)
          return resposta.code(503).send({
            code: "VOZ_DESLIGADA",
            message: "A voz grátis não está ligada neste servidor.",
          });
        const audio = await o.falador.gratis({
          texto,
          voz: VOZES_GRATIS[idioma][0],
          velocidade: voz.velocidade,
        });
        return { mime: audio.mime, base64: audio.dados.toString("base64") };
      } catch (erro) {
        if (!(erro instanceof ErroDaVoz)) throw erro;
        return resposta.code(502).send({ code: "VOZ_FALHOU", message: erro.message });
      }
    },
  );
}
