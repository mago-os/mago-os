/**
 * A transcrição do áudio que chega (M8-08, decisão 0058). O áudio entra na fila; a transcrição usa a conta de IA que
 * a empresa escolheu para transcrever (custo do cliente, no teto do mês) e fica na mensagem. Só sai o arquivo, já
 * conferido pelo antivírus, com até 10 minutos e 25 MB. Depois, o agente do canal atende lendo a transcrição (como
 * texto de outros); sem transcrição (sem conta, longa demais, no teto ou com falha), a conversa vai para as pessoas.
 * Se a principal falhar, transcreve a reserva, e os administradores são avisados (decisão 0142).
 */
import {
  BYTES_MAXIMOS_DA_TRANSCRICAO,
  SEGUNDOS_MAXIMOS_DA_TRANSCRICAO,
  type SituacaoDaTranscricao,
} from "@mago-os/contratos";
import type pg from "pg";
import type { ServicosDosAnexos } from "../anexos/servico.ts";
import type { Cofre } from "../contas-de-ia/cofre.ts";
import { avisarQueAReservaEntrou } from "../contas-de-ia/reserva-da-voz.ts";
import { chaveCifradaDaConta } from "../contas-de-ia/servico.ts";
import type { Transcritor } from "../contas-de-ia/transcricao.ts";
import { registrarTranscricao, tetoDaTranscricao } from "../custos/servico.ts";
import { comEmpresa } from "../empresa.ts";
import { type OpcoesDoAtendimento, pedirAoAtendente, voltarParaAsPessoas } from "./atendimento.ts";
import { responderAudioSemTranscricao } from "./resposta-em-audio.ts";

export interface OpcoesDaTranscricao {
  poolApp: pg.Pool;
  arquivos: Pick<ServicosDosAnexos, "deposito"> | null;
  /** Sem o cofre (as contas de IA desligadas), nada é transcrito. */
  cofre: Cofre | null;
  transcritor: Transcritor;
  /** O agente do canal: atende depois da transcrição (sem ele, a transcrição só aparece na caixa). */
  atendimento?: OpcoesDoAtendimento;
  log: { warn(o: unknown, m?: string): void };
}

interface ContaQueTranscreve {
  id: string;
  nome: string;
  endereco: string;
  modelo: string;
  chave: string;
}

/** Sem a duração do WhatsApp: estima pelo tamanho (o áudio do WhatsApp tem cerca de 16 kbit/s). */
const segundosPeloTamanho = (bytes: number) => Math.max(1, Math.round(bytes / 2000));

const MOTIVOS: Record<Exclude<SituacaoDaTranscricao, "pronta" | "transcrevendo">, string> = {
  sem_conta: "o cliente mandou um áudio, e a empresa ainda não escolheu quem transcreve",
  longa_demais: "o cliente mandou um áudio longo demais para transcrever",
  no_teto: "o cliente mandou um áudio que não deu para transcrever (o gasto com IA chegou ao teto do mês)",
  falhou: "o cliente mandou um áudio que não deu para transcrever",
};

/**
 * Transcreve o áudio de uma mensagem que chegou. "automatica": a chegada da mensagem (depois, o agente atende ou a
 * conversa vai para as pessoas); falsa: uma pessoa pediu de novo pela caixa (só a transcrição muda). Devolve a
 * situação, ou nula quando a mensagem não é um áudio que chegou.
 */
export async function transcreverMensagem(
  o: OpcoesDaTranscricao,
  empresaId: string,
  mensagemId: string,
  automatica = true,
): Promise<SituacaoDaTranscricao | null> {
  type Preparo =
    | { fim: SituacaoDaTranscricao; conversaId: string }
    | {
        conversaId: string;
        agenteId: string | null;
        /** A principal e, se houver e couber no teto, a reserva. */
        contas: ContaQueTranscreve[];
        caminho: string;
        mime: string;
        nome: string;
        segundos: number;
      };
  const preparo = await comEmpresa(o.poolApp, empresaId, async (c): Promise<Preparo | null> => {
    const r = await c.query<{
      conversa_id: string;
      agente_id: string | null;
      situacao: string | null;
      caminho: string | null;
      tipo: string | null;
      nome: string | null;
      tamanho: number | null;
      segundos: number | null;
    }>(
      `select m.conversa_id, agente_geral_do_canal(cn.id) as agente_id, a.situacao, a.caminho, a.tipo, a.nome, a.tamanho, a.segundos
         from mensagens_com_contatos m
         join canais_de_contato cn on cn.id = m.canal_id and cn.empresa_id = m.empresa_id
         left join arquivos_de_conversa a on a.mensagem_id = m.id and a.empresa_id = m.empresa_id
        where m.id = $1 and m.empresa_id = empresa_ativa() and m.tipo = 'audio' and m.direcao = 'chegou'
        for update of m`,
      [mensagemId],
    );
    const l = r.rows[0];
    if (!l) return null;
    const fim = (s: SituacaoDaTranscricao) => ({ fim: s, conversaId: l.conversa_id });
    const buscar = async (reserva: boolean) =>
      (
        await c.query<{ id: string; nome: string; endereco: string | null; modelo: string }>(
          `select id, nome, endereco, modelo_de_transcricao as modelo from contas_de_ia
            where empresa_id = empresa_ativa() and modelo_de_transcricao is not null and transcricao_reserva = $1
              and provedor = 'compativel_openai' and credencial = 'chave_de_api'`,
          [reserva],
        )
      ).rows[0];
    const conta = await buscar(false);
    if (!conta?.endereco || !o.cofre) return fim("sem_conta");
    if (l.situacao !== "disponivel" || !l.caminho) return fim("falhou");
    const segundos = l.segundos ?? segundosPeloTamanho(l.tamanho ?? 0);
    if (segundos > SEGUNDOS_MAXIMOS_DA_TRANSCRICAO || (l.tamanho ?? 0) > BYTES_MAXIMOS_DA_TRANSCRICAO)
      return fim("longa_demais");
    // A principal no teto não troca para a reserva: segue para as pessoas, como antes (decisão 0142).
    if (await tetoDaTranscricao(c, conta.id)) return fim("no_teto");
    const cofre = o.cofre;
    const abrir = async (l2: { id: string; nome: string; endereco: string | null; modelo: string }) => {
      const cifrada = await chaveCifradaDaConta(c, l2.id);
      if (!cifrada || !l2.endereco) return null;
      return {
        id: l2.id,
        nome: l2.nome,
        endereco: l2.endereco,
        modelo: l2.modelo,
        chave: await cofre.abrirChaveDeIa(c, empresaId, l2.id, cifrada),
      };
    };
    const principal = await abrir(conta);
    if (!principal) return fim("sem_conta");
    const r2 = await buscar(true);
    const reserva = r2 && !(await tetoDaTranscricao(c, r2.id)) ? await abrir(r2) : null;
    await c.query(
      "update mensagens_com_contatos set transcricao_situacao = 'transcrevendo' where id = $1 and empresa_id = empresa_ativa()",
      [mensagemId],
    );
    return {
      conversaId: l.conversa_id,
      agenteId: l.agente_id,
      contas: reserva ? [principal, reserva] : [principal],
      caminho: l.caminho,
      mime: l.tipo ?? "audio/ogg",
      nome: l.nome ?? "audio.ogg",
      segundos,
    };
  });
  if (!preparo) return null;

  let situacao: SituacaoDaTranscricao = "falhou";
  let texto: string | null = null;
  let usada: ContaQueTranscreve | null = null;
  let motivoDaPrincipal = "";
  if ("fim" in preparo) situacao = preparo.fim;
  else if (!o.arquivos) o.log.warn({ mensagemId }, "Transcrição do áudio falhou: sem depósito");
  else {
    const dados = await o.arquivos.deposito.ler(preparo.caminho).catch((erro: Error) => {
      o.log.warn({ erro: erro.message, mensagemId }, "Transcrição do áudio falhou: o arquivo não abriu");
      return null;
    });
    // A principal; se o provedor falhar, a reserva (decisão 0142).
    for (const conta of dados ? preparo.contas : []) {
      try {
        texto = (
          await o.transcritor.transcrever({
            endereco: conta.endereco,
            chave: conta.chave,
            modelo: conta.modelo,
            dados: dados as Buffer,
            nome: preparo.nome,
            mime: preparo.mime,
          })
        ).texto;
        usada = conta;
        situacao = "pronta";
        break;
      } catch (erro) {
        if (conta === preparo.contas[0]) motivoDaPrincipal = (erro as Error).message;
        o.log.warn(
          { erro: (erro as Error).message, mensagemId, reserva: conta !== preparo.contas[0] },
          "Transcrição do áudio falhou",
        );
      }
    }
  }
  const aviso = await comEmpresa(o.poolApp, empresaId, async (c) => {
    await c.query(
      `update mensagens_com_contatos set transcricao = coalesce($3, transcricao), transcricao_situacao = $2,
              transcrita_em = now()
        where id = $1 and empresa_id = empresa_ativa()`,
      [mensagemId, situacao, texto],
    );
    if (situacao === "pronta" && !("fim" in preparo) && usada) {
      const principal = preparo.contas[0];
      if (principal && usada !== principal)
        await avisarQueAReservaEntrou(c, {
          contaPrincipalId: principal.id,
          reservaNome: usada.nome,
          qual: "a transcrição de áudio",
          motivo: motivoDaPrincipal,
        });
      await registrarTranscricao(c, {
        contaId: usada.id,
        modelo: usada.modelo,
        segundos: preparo.segundos,
        agenteId: preparo.agenteId,
      });
    }
    // M12-14: sem conta de transcrição, o cliente recebe uma resposta fixa (uma vez a cada 24 horas por conversa).
    const aviso =
      automatica && situacao === "sem_conta"
        ? await responderAudioSemTranscricao(c, preparo.conversaId)
        : null;
    // Sem transcrição, o agente não entende o áudio: a conversa vai para as pessoas (só na chegada).
    if (automatica && situacao !== "pronta" && situacao !== "transcrevendo")
      await voltarParaAsPessoas(c, preparo.conversaId, MOTIVOS[situacao]);
    return aviso;
  });
  if (aviso && o.atendimento) await o.atendimento.enviar(empresaId, aviso);
  if (automatica && situacao === "pronta" && o.atendimento)
    await pedirAoAtendente(o.atendimento, empresaId, preparo.conversaId);
  return situacao;
}
