/**
 * Conversa com o coordenador no app (M4-02, decisão 5 da spec). Cada pessoa vê só as conversas dela. A mensagem da
 * pessoa vira uma execução na fila; a resposta do agente chega na conversa (a tela acompanha a execução).
 *
 * A mensagem pode levar um arquivo (M10-11, decisão 0094): ele entra na caixa única de arquivos recebidos (canal
 * "app") na mesma transação da mensagem, e o agente recebe os dados dele, como pelo Telegram e pelo WhatsApp. Se a
 * mensagem não for aceita (agente ocupado, pausado), o arquivo não fica guardado.
 */
import {
  conferir,
  conferirPedidoDeMensagem,
  type DeclaracaoDeModulo,
  PedidoDeConfirmacaoDeVoz,
  textoDoArquivoParaOAgente,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import type { OpcoesDaChave } from "../agentes/chaves.ts";
import { pedidosNaConversa } from "../agentes/regras.ts";
import { garantirAgentesDeNascenca } from "../agentes/servico.ts";
import {
  type ArquivoPreparado,
  prepararArquivoRecebido,
  RecusaDaCaixa,
  registrarArquivoRecebido,
} from "../anexos/caixa.ts";
import type { Deposito } from "../anexos/deposito.ts";
import { auditar } from "../auditoria/registrar.ts";
import { FORMATO_UUID } from "../comum.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import { decidirPorVoz } from "./confirmar-por-voz.ts";
import { listarConfirmacoes } from "./conversa-falada.ts";
import {
  apagarConversa,
  buscarConversa,
  execucoesEmAndamento,
  listarConversas,
  listarMensagens,
} from "./dados.ts";
import {
  podeFalarComEspecialista,
  type ResultadoDaMensagem,
  receberMensagemDaPessoa,
} from "./mensagem-da-pessoa.ts";

export interface OpcoesDaConversa {
  verificador: Verificador;
  poolApp: pg.Pool;
  /** M12-15: para rodar a ação confirmada na conversa falada como o agente (sem eles, a confirmação recusa). */
  catalogo?: Map<string, DeclaracaoDeModulo>;
  opcoesMcp?: OpcoesDaChave;
  acordar(empresaId: string, execucaoId: string): void;
  /** Onde o arquivo anexado no chat espera o uso (M10-11); nulo: o botão de anexar recusa. */
  deposito?: Deposito | null;
}

/** A mensagem com arquivo não foi aceita: a transação volta, e o arquivo não fica na caixa. */
class MensagemRecusada extends Error {
  readonly resultado: ResultadoDaMensagem;
  constructor(resultado: ResultadoDaMensagem) {
    super("mensagem recusada");
    this.resultado = resultado;
  }
}

const naoEncontrada = (r: FastifyReply) =>
  r.code(404).send({ code: "CONVERSA_NAO_ENCONTRADA", message: "Conversa não encontrada." });

export function registrarRotasDaConversa(app: FastifyInstance, o: OpcoesDaConversa): void {
  const { verificador, poolApp } = o;
  // Todo mundo da empresa fala com o coordenador (o que o agente faz depois respeita a permissão de cada um).
  const exigir = verificador.exigir("agentes", "ver");

  function naEmpresa<T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  }

  app.get("/conversas", { preHandler: exigir }, async (pedido) => {
    const { sessao } = acessoDo(pedido);
    return naEmpresa(pedido, async (c) => {
      await garantirAgentesDeNascenca(c);
      const coordenador = await c.query<{ id: string; nome: string; situacao: string }>(
        `select id, nome, situacao from agentes where empresa_id = empresa_ativa() and tipo = 'interno'
            and papel = 'coordenador' and situacao <> 'desligado' limit 1`,
      );
      // Falar direto com um especialista: administrador e gestor (decisão de 13/11/2026).
      const especialistas = podeFalarComEspecialista(acessoDo(pedido).permissoes.perfil)
        ? (
            await c.query<{ id: string; nome: string; situacao: string }>(
              `select id, nome, situacao from agentes where empresa_id = empresa_ativa() and tipo = 'interno'
                  and papel = 'especialista' and situacao <> 'desligado' order by lower(nome)`,
            )
          ).rows
        : [];
      return {
        coordenador: coordenador.rows[0] ?? null,
        especialistas,
        conversas: await listarConversas(c, sessao.pessoa.id),
      };
    });
  });

  app.get("/conversas/:id", { preHandler: exigir }, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const feito = await naEmpresa(pedido, async (c) => {
      const conversa = await buscarConversa(c, id);
      if (!conversa) return null;
      return {
        conversa,
        mensagens: await listarMensagens(c, id),
        emAndamento: await execucoesEmAndamento(c, id),
        // M12-15: as ações guardadas da conversa falada (o cartão Confirmar e Cancelar).
        confirmacoes: await listarConfirmacoes(c, id),
        // Decisão 0146: os pedidos que esperam a confirmação de quem pediu aqui (os botões Fazer e Não fazer).
        pedidos: await pedidosNaConversa(c, id, acessoDo(pedido).sessao.pessoa.id),
      };
    });
    return feito ?? naoEncontrada(resposta);
  });

  // M12-17 (decisão 0135): os campos que o agente sugeriu para um formulário. Só quem pediu abre, por 1 hora.
  app.get("/conversas/rascunhos/:id", { preHandler: exigir }, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!/^[0-9a-f-]{36}$/i.test(id)) return resposta.send({ rascunho: null });
    const { sessao } = acessoDo(pedido);
    const rascunho = await naEmpresa(pedido, async (c) => {
      const r = await c.query<{
        id: string;
        formulario: string;
        campos: Record<string, unknown>;
        vence_em: Date;
      }>(
        `select id, formulario, campos, vence_em from rascunhos_de_formulario
          where id = $1 and empresa_id = empresa_ativa() and pessoa_id = $2 and vence_em > now()`,
        [id, sessao.pessoa.id],
      );
      const l = r.rows[0];
      return l
        ? { id: l.id, formulario: l.formulario, campos: l.campos, venceEm: l.vence_em.toISOString() }
        : null;
    });
    return resposta.send({ rascunho });
  });

  // O arquivo vem em base64 (até 25 MB, mais um terço): o mesmo limite do reembolso e da caixa de conversas.
  app.post(
    "/conversas/mensagens",
    { preHandler: exigir, bodyLimit: 36 * 1024 * 1024 },
    async (pedido, resposta) => {
      const r = conferirPedidoDeMensagem(pedido.body);
      if (!r.ok) return resposta.code(400).send({ code: "PEDIDO_INVALIDO", problemas: r.problemas });
      const { sessao } = acessoDo(pedido);
      const { permissoes } = acessoDo(pedido);
      let preparado: ArquivoPreparado | null = null;
      if (r.valor.arquivo) {
        if (!o.deposito)
          return resposta
            .code(503)
            .send({ code: "SEM_ARQUIVOS", message: "Os arquivos não estão ligados neste ambiente." });
        try {
          preparado = await prepararArquivoRecebido(o.deposito, sessao.empresaId, {
            nome: r.valor.arquivo.nome,
            tipo: r.valor.arquivo.tipo,
            dados: Buffer.from(r.valor.arquivo.base64, "base64"),
          });
        } catch (erro) {
          if (!(erro instanceof RecusaDaCaixa)) throw erro;
          return resposta.code(400).send({ code: "ARQUIVO_RECUSADO", message: erro.message });
        }
      }
      const legenda = r.valor.texto?.trim() ?? "";
      let feito: ResultadoDaMensagem;
      try {
        feito = await naEmpresa(pedido, async (c) => {
          let texto = legenda;
          if (preparado) {
            await registrarArquivoRecebido(c, sessao.pessoa.id, "app", preparado);
            const dados = textoDoArquivoParaOAgente(preparado, "app");
            texto = legenda ? `${legenda}\n\n${dados}` : dados;
          }
          const m = await receberMensagemDaPessoa(c, {
            pessoaId: sessao.pessoa.id,
            perfil: permissoes.perfil,
            texto,
            conversaId: r.valor.conversaId,
            agenteId: r.valor.agenteId,
            canal: "app",
            // Com arquivo, a conversa nova leva a legenda ou o nome dele, não os dados para o agente.
            titulo: preparado ? legenda || preparado.nome : undefined,
            arquivoRecebidoId: preparado?.id,
            porVoz: r.valor.porVoz === true,
          });
          if (preparado && "erro" in m) throw new MensagemRecusada(m);
          return m;
        });
      } catch (erro) {
        if (preparado) await o.deposito?.apagar(preparado.caminho).catch(() => {});
        if (!(erro instanceof MensagemRecusada)) throw erro;
        feito = erro.resultado;
      }
      if ("erro" in feito) {
        if (feito.erro === "nao_encontrada") return naoEncontrada(resposta);
        if (feito.erro === "sem_permissao")
          return resposta.code(403).send({
            code: "SEM_PERMISSAO",
            message:
              "Só o administrador e o gestor falam direto com um especialista. Fale com o coordenador.",
          });
        if (feito.erro === "parados")
          return resposta.code(409).send({
            code: "AGENTES_PARADOS",
            message: `Os agentes foram parados por um administrador: ${feito.motivo}`,
          });
        if (feito.erro === "ocupado")
          return resposta.code(409).send({
            code: "AGENTE_OCUPADO",
            message: "O agente ainda está respondendo a mensagem anterior.",
          });
        return resposta.code(409).send({
          code: "AGENTE_PAUSADO",
          message:
            feito.erro === "pausado"
              ? `${feito.nome} ainda está pausado. O administrador escolhe o modelo de IA e liga em Agentes.`
              : "Esta empresa ainda não tem coordenador.",
        });
      }
      o.acordar(sessao.empresaId, feito.execucaoId);
      return resposta.code(201).send(feito);
    },
  );

  // Conversa falada (M12-15, decisão 0133): o "sim" ou o "não" à ação guardada, falado ou no cartão.
  app.post("/conversas/:id/confirmacoes/:confirmacaoId", { preHandler: exigir }, async (pedido, resposta) => {
    const { id, confirmacaoId } = pedido.params as { id: string; confirmacaoId: string };
    const r = conferir(PedidoDeConfirmacaoDeVoz, pedido.body);
    if (!r.ok) return resposta.code(400).send({ code: "PEDIDO_INVALIDO", problemas: r.problemas });
    if (!FORMATO_UUID.test(id) || !FORMATO_UUID.test(confirmacaoId)) return naoEncontrada(resposta);
    const { catalogo, opcoesMcp } = o;
    if (!catalogo || !opcoesMcp)
      return resposta
        .code(503)
        .send({ code: "SEM_CONFIRMACAO", message: "A confirmação falada não está ligada neste ambiente." });
    const { sessao } = acessoDo(pedido);
    const feito = await decidirPorVoz(
      { poolApp, catalogo, opcoesMcp, acordar: o.acordar },
      {
        empresaId: sessao.empresaId,
        pessoaId: sessao.pessoa.id,
        conversaId: id,
        confirmacaoId,
        decisao: r.valor.decisao,
        porVoz: r.valor.porVoz === true,
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        log: pedido.log,
      },
    );
    if ("erro" in feito) {
      if (feito.erro === "nao_encontrada")
        return resposta.code(404).send({ code: "NAO_ENCONTRADA", message: "Ação guardada não encontrada." });
      return resposta.code(409).send({ code: "MUDOU", message: feito.message });
    }
    return feito;
  });

  app.delete("/conversas/:id", { preHandler: exigir }, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const { sessao } = acessoDo(pedido);
    const apagou = await naEmpresa(pedido, (c) => apagarConversa(c, id));
    if (!apagou) return naoEncontrada(resposta);
    await auditar(
      poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao: "conversa.apagou",
        alvo: { tipo: "conversa", id },
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        detalhes: {},
      },
      pedido.log,
    );
    return resposta.code(204).send();
  });
}
