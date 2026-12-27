/**
 * A voz do agente nas respostas em áudio (M12-14, decisão 0132): ver e escolher a voz e a velocidade, e ouvir uma
 * amostra. As vozes vêm da conta da empresa que fala (compatível com OpenAI ou ElevenLabs); sem ela, as respostas saem
 * por escrito. A amostra conta no teto do coordenador.
 */
import {
  type ACOES_CONTAS_DE_IA,
  conferir,
  type IdiomaDaConversa,
  PedidoDaVozDoAgente,
  PedidoDeAmostraDaVoz,
  segundosFalados,
  type VozDoAgente,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { alcanceCobreAgente, buscarAgente } from "../agentes/servico.ts";
import { auditar } from "../auditoria/registrar.ts";

import { registrarVoz, tetoDaVoz } from "../custos/servico.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import type { Cofre } from "./cofre.ts";
import { abrirContaQueFala, contaQueFala, vozPadrao } from "./conta-que-fala.ts";
import { ErroDaVoz, type Falador, type VozDaConta } from "./voz.ts";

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
  app.get(
    "/agentes/:id/voz",
    { preHandler: o.verificador.exigir("agentes", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const { sessao } = acessoDo(pedido);
      const feito = await naEmpresa(pedido, async (c) => {
        const agente = await buscarAgente(c, id);
        if (agente?.tipo !== "interno") return null;
        const v = await c.query<{ voz: VozDoAgente | null }>(
          "select voz from agentes where id = $1 and empresa_id = empresa_ativa()",
          [id],
        );
        const conta = await contaQueFala(c);
        const aberta = conta && o.cofre ? await abrirContaQueFala(c, sessao.empresaId, o.cofre, conta) : null;
        return { voz: v.rows[0]?.voz ?? null, conta, aberta };
      });
      if (!feito)
        return resposta.code(404).send({ code: "AGENTE_NAO_ENCONTRADO", message: "Agente não encontrado." });
      let vozes: VozDaConta[] = [];
      let erro: string | null = null;
      if (feito.aberta)
        try {
          vozes = await o.falador.vozes(feito.aberta);
        } catch (e) {
          if (!(e instanceof ErroDaVoz)) throw e;
          erro = e.message;
        }
      return {
        voz: feito.voz,
        conta:
          feito.conta && feito.aberta
            ? {
                provedor: feito.conta.provedor,
                modelo: feito.conta.modelo,
                vozes,
                padrao:
                  vozes[0] && feito.conta.provedor === "elevenlabs"
                    ? vozes[0].id
                    : await vozPadrao(o.falador, feito.aberta),
                erro,
              }
            : null,
      };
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
      const feito = await naEmpresa(pedido, async (c) => {
        const agente = await buscarAgente(c, id, true);
        if (agente?.tipo !== "interno" || !(await alcanceCobreAgente(c, acessoDo(pedido).filtro, agente)))
          return "nao_encontrado" as const;
        if (voz && !(await contaQueFala(c))) return "sem_conta" as const;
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
        const conta = await contaQueFala(c);
        if (!conta) return "sem_conta" as const;
        const coordenador = (
          await c.query<{ id: string }>(
            "select id from agentes where empresa_id = empresa_ativa() and tipo = 'interno' and papel = 'coordenador'",
          )
        ).rows[0];
        if (!coordenador || !o.cofre) return "sem_conta" as const;
        const motivo = await tetoDaVoz(c, conta.id, coordenador.id);
        if (motivo) return { teto: motivo };
        const aberta = await abrirContaQueFala(c, sessao.empresaId, o.cofre, conta);
        if (!aberta) return "sem_conta" as const;
        return { contaId: conta.id, coordenadorId: coordenador.id, aberta };
      });
      if (preparo === "nao_encontrado")
        return resposta.code(404).send({ code: "AGENTE_NAO_ENCONTRADO", message: "Agente não encontrado." });
      if (preparo === "sem_conta")
        return resposta.code(400).send({
          code: "SEM_CONTA_DE_VOZ",
          message: "Escolha antes, em Contas de IA, a conta que fala as respostas.",
        });
      if ("teto" in preparo)
        return resposta.code(409).send({ code: "NO_TETO", message: `Sem amostra agora: ${preparo.teto}.` });
      try {
        const nome = voz.nome ?? (await vozPadrao(o.falador, preparo.aberta));
        if (!nome) throw new ErroDaVoz("A conta que fala não tem nenhuma voz.");
        const audio = await o.falador.falar({
          ...preparo.aberta,
          voz: nome,
          velocidade: voz.velocidade,
          texto,
          // A amostra toca no navegador: MP3, que todos tocam (o Safari não toca o Ogg Opus do WhatsApp).
          formato: "mp3",
        });
        await naEmpresa(pedido, (c) =>
          registrarVoz(c, {
            contaId: preparo.contaId,
            modelo: preparo.aberta.modelo,
            segundos: segundosFalados(texto, voz.velocidade),
            agenteId: preparo.coordenadorId,
            execucaoId: null,
          }),
        );
        return { mime: audio.mime, base64: audio.dados.toString("base64") };
      } catch (erro) {
        if (!(erro instanceof ErroDaVoz)) throw erro;
        // 424, não 502: a Cloudflare troca o corpo das respostas 502 pela página dela, e o motivo se perdia.
        return resposta.code(424).send({ code: "VOZ_FALHOU", message: erro.message });
      }
    },
  );
}
