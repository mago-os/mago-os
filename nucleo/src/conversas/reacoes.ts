/**
 * As reações com emoji no WhatsApp (decisão 0149): a equipe reage a uma mensagem do cliente pela caixa, e a reação do
 * cliente (ou a feita direto no celular do número) chega pelo aviso da Evolution. Cada lado tem uma reação por mensagem.
 *
 * Reagir à última mensagem do cliente conta como resposta: a conversa sai de "esperando a equipe". Reagir a uma mais
 * antiga não muda a situação, porque a última continua sem resposta. O prazo de alguém assumir a conversa que o agente
 * passou não para com a reação: ele pede alguém que assuma ou escreva.
 */
import { conferir, PedidoDeReagir } from "@mago-os/contratos";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comEmpresa, comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import { type ClienteDaEvolution, ErroDaEvolution, nomeDaInstancia } from "./evolution.ts";
import { destinoDoIdentificador, type ReacaoLida } from "./leitura.ts";
import { buscarConversa, quemOlhaConversas } from "./servico.ts";

/** A conversa de uma mensagem que ganhou ou perdeu a reação da equipe. */
interface Alvo {
  mensagemId: string;
  conversaId: string;
}

/**
 * A reação da equipe na última mensagem do cliente vale como resposta (e tirá-la desfaz). As notas internas não contam.
 * Com o agente na conversa nada muda: quem responde é ele.
 */
async function atualizarSituacao(c: pg.PoolClient, alvo: Alvo, reagiu: boolean) {
  await c.query(
    `update conversas_com_contatos cv
        set situacao = $3, ultimo_a_responder = $4
      where cv.id = $1 and cv.empresa_id = empresa_ativa() and cv.situacao = $5 and not cv.com_agente
        and $2::uuid = (select m.id from mensagens_com_contatos m
                         where m.conversa_id = cv.id and m.empresa_id = cv.empresa_id and m.direcao <> 'interna'
                         order by m.enviada_em desc, m.id desc limit 1)`,
    [
      alvo.conversaId,
      alvo.mensagemId,
      reagiu ? "esperando_cliente" : "esperando_equipe",
      reagiu ? "pessoa" : "contato",
      reagiu ? "esperando_equipe" : "esperando_cliente",
    ],
  );
}

/** Guarda a reação da equipe. pessoaId nulo: veio do celular do número (ou é o eco da que saiu pela caixa). */
async function guardarDaEquipe(c: pg.PoolClient, alvo: Alvo, emoji: string | null, pessoaId: string | null) {
  // O eco traz o mesmo emoji e não sabe quem reagiu: só muda quem quando o emoji muda.
  const m = await c.query(
    `update mensagens_com_contatos set reacao_da_equipe = $2, reacao_da_equipe_por = $3
      where id = $1 and empresa_id = empresa_ativa()
        and (reacao_da_equipe is distinct from $2 or ($3::uuid is not null and reacao_da_equipe_por is distinct from $3))`,
    [alvo.mensagemId, emoji, emoji ? pessoaId : null],
  );
  if ((m.rowCount ?? 0) > 0) await atualizarSituacao(c, alvo, emoji !== null);
}

/** A reação que chegou no aviso da Evolution: a do cliente só aparece; a do celular do número é da equipe. */
export async function tratarReacao(
  o: { poolApp: pg.Pool },
  quem: { empresaId: string; canalId: string },
  reacao: ReacaoLida,
): Promise<void> {
  await comEmpresa(o.poolApp, quem.empresaId, async (c) => {
    const m = await c.query<{ id: string; conversa_id: string }>(
      `select id, conversa_id from mensagens_com_contatos
        where empresa_id = empresa_ativa() and canal_id = $1 and id_no_provedor = $2 for update`,
      [quem.canalId, reacao.idNoProvedor],
    );
    const l = m.rows[0];
    if (!l) return;
    if (reacao.doCelular)
      return guardarDaEquipe(c, { mensagemId: l.id, conversaId: l.conversa_id }, reacao.emoji, null);
    await c.query(
      `update mensagens_com_contatos set reacao_do_contato = $2
        where id = $1 and empresa_id = empresa_ativa() and reacao_do_contato is distinct from $2`,
      [l.id, reacao.emoji],
    );
  });
}

export interface OpcoesDasReacoes {
  verificador: Verificador;
  poolApp: pg.Pool;
  /** Nula: a conexão de WhatsApp não está ligada neste ambiente. */
  evolution: ClienteDaEvolution | null;
}

export function registrarRotasDasReacoes(app: FastifyInstance, o: OpcoesDasReacoes): void {
  app.post(
    "/conversas-com-contatos/:id/mensagens/:mensagemId/reacao",
    { preHandler: o.verificador.exigir("conversas", "criar") },
    async (pedido, resposta) => {
      const { id, mensagemId } = pedido.params as { id: string; mensagemId: string };
      const r = conferir(PedidoDeReagir, pedido.body);
      if (!r.ok)
        return resposta
          .code(400)
          .send({ code: "PEDIDO_INVALIDO", message: "Escolha um dos emojis da lista para reagir." });
      const { emoji } = r.valor;
      const { sessao, permissoes } = acessoDo(pedido);
      const naEmpresa = <T>(trabalho: (c: pg.PoolClient) => Promise<T>) =>
        comPessoa(o.poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
      const olha = quemOlhaConversas(permissoes, sessao.pessoa.id, "criar");

      const alvo = await naEmpresa(async (c) => {
        const conversa = await buscarConversa(c, [olha], id);
        if (!conversa || !/^[0-9a-f-]{36}$/i.test(mensagemId)) return null;
        const m = await c.query<{ id: string; direcao: string; id_no_provedor: string | null }>(
          `select id, direcao, id_no_provedor from mensagens_com_contatos
            where id = $1 and conversa_id = $2 and empresa_id = empresa_ativa()`,
          [mensagemId, conversa.id],
        );
        return m.rows[0] ? { conversa, mensagem: m.rows[0] } : null;
      });
      if (!alvo)
        return resposta.code(404).send({ code: "NAO_ENCONTRADA", message: "Mensagem não encontrada." });
      const { conversa, mensagem } = alvo;
      const recusar = (message: string) => resposta.code(400).send({ code: "REACAO_RECUSADA", message });
      const de = destinoDoIdentificador(conversa.identificador);
      if (
        conversa.canal.provedor !== "evolution" ||
        mensagem.direcao !== "chegou" ||
        !mensagem.id_no_provedor ||
        !de
      )
        return recusar("Só dá para reagir às mensagens que o cliente mandou pelo WhatsApp.");
      if (conversa.canal.situacao !== "conectado")
        return recusar("O WhatsApp deste canal está desconectado. Conecte de novo para reagir.");
      // 409, e não 5xx: a tela já diz o porquê, e o 5xx abriria também o aviso de erro do sistema.
      if (!o.evolution)
        return resposta.code(409).send({
          code: "WHATSAPP_DESLIGADO",
          message: "A conexão de WhatsApp ainda não está ligada neste ambiente.",
        });
      try {
        // Fora da transação: o WhatsApp pode demorar, e a reação só é guardada depois de ele aceitar.
        await o.evolution.reagir(
          nomeDaInstancia(sessao.empresaId, conversa.canal.id),
          { de, id: mensagem.id_no_provedor },
          emoji ?? "",
        );
      } catch (erro) {
        if (!(erro instanceof ErroDaEvolution)) throw erro;
        pedido.log.warn({ erro: erro.message, conversaId: id }, "A reação não saiu pela Evolution");
        return resposta.code(409).send({
          code: "EVOLUTION_FORA",
          message: "O WhatsApp não aceitou a reação agora. Tente de novo em alguns minutos.",
        });
      }
      await naEmpresa((c) =>
        guardarDaEquipe(c, { mensagemId: mensagem.id, conversaId: conversa.id }, emoji, sessao.pessoa.id),
      );
      await auditar(
        o.poolApp,
        {
          empresaId: sessao.empresaId,
          ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
          acao: emoji ? "conversa.reagiu" : "conversa.tirou_reacao",
          alvo: { tipo: "conversa", id: conversa.id },
          origem: origemDoPedido(pedido),
          rastreio: pedido.id,
          detalhes: { mensagemId: mensagem.id },
        },
        pedido.log,
      );
      return { ok: true };
    },
  );
}
