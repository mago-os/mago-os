/**
 * As rotas da voz em tempo real (M12-16, decisão 0134):
 * - Agentes › Voz (quem vê e edita as contas de IA): o painel e a configuração de quem pode usar e do limite.
 * - Cada pessoa (quem conversa com o coordenador): a escolha da voz e as sessões (abrir, avisar o minuto, encerrar).
 * - Contas de IA: escolher a conta da voz em tempo real (uma principal e uma reserva, decisão 0141).
 */
import {
  CONTINUE_POR_ESCRITO,
  conferir,
  conferirConfiguracaoDeVoz,
  MINUTOS_POR_SESSAO,
  NOMES_DOS_PROVEDORES_DE_VOZ,
  PedidoDeEncerrarSessao,
  PedidoDePreferenciaDeVoz,
  PedidoDeSessaoDeVoz,
  PedidoDeTempoRealDaConta,
  PROVEDORES_DE_TEMPO_REAL,
  type ProvedorDeIa,
  type SessaoDeVoz,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { FORMATO_UUID } from "../comum.ts";
import type { Cofre } from "../contas-de-ia/cofre.ts";
import { avisarQueAReservaEntrou } from "../contas-de-ia/reserva-da-voz.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import { ErroDaVozEmTempoReal, type VozEmTempoReal } from "./provedores.ts";
import {
  contarMinuto,
  encerrarSessao,
  gravarSessao,
  minhaVoz,
  nomeDeOutroAgente,
  painelDaVoz,
  prepararSessao,
  salvarConfiguracaoDeVoz,
  salvarPreferenciaDeVoz,
} from "./servico.ts";

export interface OpcoesDaVozEmTempoReal {
  verificador: Verificador;
  poolApp: pg.Pool;
  cofre: Cofre | null;
  voz: VozEmTempoReal;
}

function naoEncontrado(resposta: FastifyReply, oQue: string) {
  return resposta.code(404).send({ code: "NAO_ENCONTRADO", message: `${oQue} não encontrada.` });
}

export function registrarRotasDaVozEmTempoReal(app: FastifyInstance, o: OpcoesDaVozEmTempoReal): void {
  function naEmpresa<T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) {
    const { sessao } = acessoDo(pedido);
    return comPessoa(o.poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  }
  function registrar(
    pedido: FastifyRequest,
    acao: string,
    alvo: { tipo: string; id: string },
    detalhes = {},
  ) {
    const { sessao } = acessoDo(pedido);
    return auditar(
      o.poolApp,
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
  }
  const verConfiguracao = { preHandler: o.verificador.exigir("contas_de_ia", "ver") };
  const editarConfiguracao = { preHandler: o.verificador.exigir("contas_de_ia", "editar") };
  const conversar = { preHandler: o.verificador.exigir("agentes", "ver") };

  app.get("/voz", verConfiguracao, (pedido) => naEmpresa(pedido, painelDaVoz));

  app.post("/voz/configuracao", editarConfiguracao, async (pedido, resposta) => {
    const r = conferirConfiguracaoDeVoz(pedido.body);
    if (!r.ok) return resposta.code(400).send({ code: "PEDIDO_INVALIDO", problemas: r.problemas });
    const { sessao } = acessoDo(pedido);
    const salva = await naEmpresa(pedido, (c) => salvarConfiguracaoDeVoz(c, r.valor, sessao.pessoa.id));
    await registrar(
      pedido,
      "voz.mudou_configuracao",
      { tipo: "empresa", id: sessao.empresaId },
      {
        tempoReal: salva.tempoReal,
        perfis: salva.perfis.length,
        pessoas: salva.pessoas.length,
        limiteMensal: salva.limiteMensal,
        personagem: salva.personagem,
        pessoasEscolhemPersonagem: salva.pessoasEscolhemPersonagem,
      },
    );
    return salva;
  });

  app.get("/voz/minha", conversar, (pedido) =>
    naEmpresa(pedido, (c) => minhaVoz(c, acessoDo(pedido).sessao.pessoa.id)),
  );

  app.post("/voz/minha", conversar, async (pedido, resposta) => {
    const r = conferir(PedidoDePreferenciaDeVoz, pedido.body);
    if (!r.ok) return resposta.code(400).send({ code: "PEDIDO_INVALIDO", problemas: r.problemas });
    const pessoaId = acessoDo(pedido).sessao.pessoa.id;
    return naEmpresa(pedido, async (c) => {
      const agora = await minhaVoz(c, pessoaId);
      if (r.valor.voz === "tempo_real" && !agora.avisoAceito && !r.valor.aceitoOAviso)
        return resposta.code(400).send({
          code: "AVISO_NAO_ACEITO",
          message: "Na primeira vez, aceite o aviso de que o áudio vai para o provedor de voz.",
        });
      // Decisão 0147: só com a chave da empresa ligada, e nunca o nome de outro agente.
      const nome = r.valor.nomeDoCoordenador;
      if (nome !== undefined && nome !== null) {
        if (!agora.nomeDoCoordenador.podeEscolher)
          return resposta.code(403).send({
            code: "NOME_DO_COORDENADOR_FECHADO",
            message: "A empresa usa um único nome para o coordenador.",
          });
        if (await nomeDeOutroAgente(c, nome))
          return resposta.code(409).send({
            code: "NOME_DE_OUTRO_AGENTE",
            message:
              "Esse é o nome de outro agente da empresa. Escolha outro, para ninguém confundir quem faz o quê.",
          });
      }
      await salvarPreferenciaDeVoz(
        c,
        pessoaId,
        r.valor.voz,
        r.valor.aceitoOAviso === true,
        r.valor.rosto,
        nome,
      );
      return minhaVoz(c, pessoaId);
    });
  });

  // Abrir: confere conta, liberação e limites; o provedor cria a conexão temporária; conta o primeiro minuto.
  app.post("/voz/sessoes", conversar, async (pedido, resposta) => {
    const pedidoDeSessao = conferir(PedidoDeSessaoDeVoz, pedido.body ?? {});
    if (!pedidoDeSessao.ok)
      return resposta.code(400).send({ code: "PEDIDO_INVALIDO", problemas: pedidoDeSessao.problemas });
    const { sessao } = acessoDo(pedido);
    const pessoaId = sessao.pessoa.id;
    const preparo = await naEmpresa(pedido, (c) => prepararSessao(c, sessao.empresaId, pessoaId, o.cofre));
    if ("motivo" in preparo)
      return resposta.code(409).send({ code: "SEM_VOZ_EM_TEMPO_REAL", message: preparo.motivo });
    // A principal; se ela falhar ao abrir, a reserva (decisão 0141). A falha no meio da conversa não troca. Quando a
    // tela pede a reserva (a principal abriu, mas o provedor fechou no navegador antes da primeira fala), só a reserva.
    const pediuAReserva = pedidoDeSessao.valor.reserva;
    if (pediuAReserva && !preparo.reserva)
      return resposta
        .code(409)
        .send({ code: "SEM_RESERVA", message: "Não há conta reserva para a voz em tempo real." });
    let conectado: Awaited<ReturnType<VozEmTempoReal["conectar"]>> | null = null;
    let usada = preparo.principal;
    let falhaDaPrincipal: unknown = pediuAReserva ? new Error(pediuAReserva.motivo) : null;
    const tentativas =
      pediuAReserva && preparo.reserva
        ? [preparo.reserva]
        : preparo.reserva
          ? [preparo.principal, preparo.reserva]
          : [preparo.principal];
    for (const tentativa of tentativas) {
      try {
        conectado = await o.voz.conectar(tentativa.conta, {
          voz: tentativa.voz,
          instrucoes: preparo.instrucoes,
        });
        usada = tentativa;
        break;
      } catch (erro) {
        falhaDaPrincipal ??= erro;
        pedido.log.warn(
          { erro, reserva: tentativa !== preparo.principal },
          "Voz em tempo real: o provedor recusou a sessão",
        );
      }
    }
    if (!conectado) {
      // 424, não 502: a Cloudflare troca o corpo das respostas 502 pela página dela, e o motivo se perdia.
      return resposta.code(424).send({
        code: "PROVEDOR_DE_VOZ_FALHOU",
        message:
          falhaDaPrincipal instanceof ErroDaVozEmTempoReal
            ? falhaDaPrincipal.message
            : `O provedor de voz não respondeu. ${CONTINUE_POR_ESCRITO}`,
      });
    }
    const aberto = conectado;
    const provedor = aberto.conexao.tipo === "falso" ? "falso" : usada.conta.provedor;
    const gravada = await naEmpresa(pedido, async (c) => {
      if (usada !== preparo.principal)
        await avisarQueAReservaEntrou(c, {
          contaPrincipalId: preparo.principal.conta.id,
          reservaNome: usada.nome,
          qual: "a voz em tempo real",
          motivo: falhaDaPrincipal instanceof Error ? falhaDaPrincipal.message : "o provedor não respondeu",
        });
      return gravarSessao(c, {
        pessoaId,
        conta: usada.conta,
        provedor,
        ...(aberto.agenteNoProvedor ? { agenteNoProvedor: aberto.agenteNoProvedor } : {}),
      });
    });
    await registrar(
      pedido,
      "voz.abriu_sessao",
      { tipo: "sessao_de_voz", id: gravada.id },
      {
        provedor,
        modelo: usada.conta.modelo,
        ...(usada !== preparo.principal ? { reserva: true } : {}),
      },
    );
    const resposta_: SessaoDeVoz = {
      id: gravada.id,
      provedor,
      modelo: usada.conta.modelo,
      conexao: aberto.conexao,
      iniciadaEm: gravada.iniciadaEm.toISOString(),
      terminaEm: new Date(gravada.iniciadaEm.getTime() + MINUTOS_POR_SESSAO * 60_000).toISOString(),
    };
    return resposta.code(201).send(resposta_);
  });

  app.post("/voz/sessoes/:id/minuto", conversar, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!FORMATO_UUID.test(id)) return naoEncontrado(resposta, "Sessão de voz");
    const pessoaId = acessoDo(pedido).sessao.pessoa.id;
    const r = await naEmpresa(pedido, (c) => contarMinuto(c, id, pessoaId));
    if (r.situacao === "nao_encontrada") return naoEncontrado(resposta, "Sessão de voz");
    if (r.situacao === "continua") return { continua: true, motivo: null };
    if (r.porLimite)
      await registrar(pedido, "voz.encerrou_sessao", { tipo: "sessao_de_voz", id }, { motivo: "limite" });
    return { continua: false, motivo: r.motivo };
  });

  app.post("/voz/sessoes/:id/encerrar", conversar, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const r = conferir(PedidoDeEncerrarSessao, pedido.body);
    if (!r.ok) return resposta.code(400).send({ code: "PEDIDO_INVALIDO", problemas: r.problemas });
    if (!FORMATO_UUID.test(id)) return naoEncontrado(resposta, "Sessão de voz");
    const pessoaId = acessoDo(pedido).sessao.pessoa.id;
    const feito = await naEmpresa(pedido, (c) => encerrarSessao(c, id, pessoaId, r.valor.motivo));
    if (!feito) return naoEncontrado(resposta, "Sessão de voz");
    await registrar(pedido, "voz.encerrou_sessao", { tipo: "sessao_de_voz", id }, { motivo: r.valor.motivo });
    return resposta.code(204).send();
  });

  // A conta da voz em tempo real (uma principal e uma reserva), por chave de API, de OpenAI, ElevenLabs ou Google.
  app.post("/ia/contas/:id/tempo-real", editarConfiguracao, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const r = conferir(PedidoDeTempoRealDaConta, pedido.body);
    if (!r.ok) return resposta.code(400).send({ code: "PEDIDO_INVALIDO", problemas: r.problemas });
    if (!FORMATO_UUID.test(id)) return naoEncontrado(resposta, "Conta");
    const feito = await naEmpresa(pedido, async (c) => {
      const conta = await c.query<{ provedor: string; credencial: string; modelo_antes: string | null }>(
        `select provedor, credencial, modelo_de_tempo_real as modelo_antes from contas_de_ia
          where id = $1 and empresa_id = empresa_ativa() for update`,
        [id],
      );
      const l = conta.rows[0];
      if (!l) return null;
      if (
        r.valor.modelo &&
        (!PROVEDORES_DE_TEMPO_REAL.includes(l.provedor as ProvedorDeIa) || l.credencial !== "chave_de_api")
      )
        return "nao_fala" as const;
      // Uma principal e uma reserva (decisão 0141): escolher esta tira a mesma escolha das outras.
      const reserva = r.valor.reserva === true;
      if (r.valor.modelo)
        await c.query(
          `update contas_de_ia set modelo_de_tempo_real = null, preco_do_tempo_real = null, tempo_real_reserva = false
            where empresa_id = empresa_ativa() and id <> $1 and modelo_de_tempo_real is not null
              and tempo_real_reserva = $2`,
          [id, reserva],
        );
      // Na ElevenLabs, o agente criado vale para o modelo de voz: trocar o modelo cria outro na próxima sessão.
      await c.query(
        `update contas_de_ia set modelo_de_tempo_real = $2,
                preco_do_tempo_real = case when $2::text is null then null else $3::integer end,
                agente_no_provedor = case when $2::text is distinct from $4::text then null else agente_no_provedor end,
                tempo_real_reserva = $2::text is not null and $5, atualizada_em = now()
          where id = $1 and empresa_id = empresa_ativa()`,
        [id, r.valor.modelo, r.valor.precoPorMinuto ?? null, l.modelo_antes, reserva],
      );
      return { provedor: l.provedor };
    });
    if (!feito) return naoEncontrado(resposta, "Conta");
    if (feito === "nao_fala")
      return resposta.code(400).send({
        code: "NAO_FALA_EM_TEMPO_REAL",
        message: `Só uma conta por chave de API de ${["compativel_openai", "elevenlabs", "google"]
          .map((p) => NOMES_DOS_PROVEDORES_DE_VOZ[p])
          .join(", ")
          .replace(/, ([^,]*)$/, " ou $1")} faz a voz em tempo real.`,
      });
    await registrar(pedido, "custos.mudou_tempo_real", { tipo: "conta_de_ia", id }, r.valor);
    return {
      modelo: r.valor.modelo,
      precoPorMinuto: r.valor.precoPorMinuto ?? null,
      reserva: r.valor.modelo !== null && r.valor.reserva === true,
    };
  });
}
