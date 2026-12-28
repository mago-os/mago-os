/**
 * A resposta do agente em áudio (M12-14, decisão 0132). O agente escreve a resposta como sempre; quando o canal manda
 * áudio e o cliente mandou um áudio, a mensagem sai marcada "falar". No envio, ela vira fala:
 * - a voz do agente pela conta da empresa que fala, no teto dele (só voz paga: ajuste de 19/12/2026); se a principal
 *   falhar, fala a reserva, com a voz padrão dela quando é de outro provedor, e os administradores são avisados
 *   (decisão 0141);
 * - sem conta que fala, com o teto no fim ou com falha, a resposta sai por escrito, como sempre;
 * - links, valores, listas e códigos não são falados: vão por escrito logo depois do áudio.
 */
import {
  type IdiomaDaFala as Idioma,
  idiomaDoTexto,
  prepararFala,
  RESPOSTA_AO_AUDIO_SEM_TRANSCRICAO,
  segundosFalados,
  type VozDoAgente,
} from "@mago-os/contratos";
import type pg from "pg";
import type { ServicosDosAnexos } from "../anexos/servico.ts";
import type { Cofre } from "../contas-de-ia/cofre.ts";
import { abrirContaQueFala, contaQueFala, vozPadrao } from "../contas-de-ia/conta-que-fala.ts";
import { avisarQueAReservaEntrou } from "../contas-de-ia/reserva-da-voz.ts";
import type { AudioFalado, ContaQueFala, Falador } from "../contas-de-ia/voz.ts";
import { registrarVoz, tetoDaVoz } from "../custos/servico.ts";
import { comEmpresa } from "../empresa.ts";

export interface OpcoesDaFala {
  falador: Falador;
  /** Sem o cofre (as contas de IA desligadas), a resposta sai por escrito. */
  cofre: Cofre | null;
  log: { warn(o: unknown, m?: string): void };
}

/** O idioma da conversa: o das últimas mensagens do cliente; na dúvida, o idioma padrão do canal. */
export async function idiomaDaConversa(c: pg.PoolClient, conversaId: string): Promise<Idioma> {
  const r = await c.query<{ textos: string | null; padrao: Idioma }>(
    `select (select string_agg(coalesce(m.texto, m.transcricao, ''), ' ')
               from (select texto, transcricao from mensagens_com_contatos
                      where conversa_id = cv.id and empresa_id = cv.empresa_id and direcao = 'chegou'
                      order by enviada_em desc limit 5) m) as textos,
            cn.idioma_padrao as padrao
       from conversas_com_contatos cv join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
      where cv.id = $1 and cv.empresa_id = empresa_ativa()`,
    [conversaId],
  );
  const l = r.rows[0];
  return (l?.textos ? idiomaDoTexto(l.textos) : null) ?? l?.padrao ?? "pt";
}

/**
 * A resposta do agente sai em áudio? O canal manda áudio (WhatsApp pela Evolution), a escolha dele é "áudio quando o
 * cliente mandar áudio" e a última mensagem do cliente foi um áudio.
 */
export async function respostaSaiEmAudio(c: pg.PoolClient, conversaId: string): Promise<boolean> {
  const r = await c.query<{ sim: boolean }>(
    `select cn.provedor = 'evolution' and cn.respostas_do_agente = 'audio_quando_o_cliente_mandar'
            and coalesce((select m.tipo = 'audio' from mensagens_com_contatos m
                           where m.conversa_id = cv.id and m.empresa_id = cv.empresa_id and m.direcao = 'chegou'
                           order by m.enviada_em desc limit 1), false) as sim
       from conversas_com_contatos cv join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
      where cv.id = $1 and cv.empresa_id = empresa_ativa()`,
    [conversaId],
  );
  return r.rows[0]?.sim ?? false;
}

const caminhoDoArquivo = (empresaId: string, arquivoId: string) => `conversas/${empresaId}/${arquivoId}`;

/**
 * Transforma em fala a mensagem marcada "falar", antes do envio. Sempre tira a marca: com áudio, a mensagem vira do
 * tipo áudio (a transcrição é o texto falado); sem voz, continua texto. Nunca lança por causa da voz.
 */
export async function falarAntesDeEnviar(
  o: OpcoesDaFala,
  arquivos: Pick<ServicosDosAnexos, "deposito"> | null,
  poolApp: pg.Pool,
  empresaId: string,
  mensagemId: string,
): Promise<void> {
  type Preparo = {
    falado: string;
    textoDepois: string | null;
    idioma: Idioma;
    voz: VozDoAgente | null;
    agenteId: string;
    execucaoId: string | null;
    /** A principal e, se houver e couber no teto, a reserva (decisão 0141). */
    contas: { id: string; nome: string; conta: ContaQueFala }[];
  };
  const preparo = await comEmpresa(poolApp, empresaId, async (c): Promise<Preparo | null> => {
    const r = await c.query<{
      texto: string | null;
      conversa_id: string;
      agente_id: string | null;
      voz: VozDoAgente | null;
      execucao_id: string | null;
    }>(
      `select m.texto, m.conversa_id, m.autor_agente_id as agente_id, a.voz,
              (select e.id from execucoes_de_agente e where e.agente_id = m.autor_agente_id and e.empresa_id = m.empresa_id
                  and e.conversa_com_contato_id = m.conversa_id order by e.criada_em desc limit 1) as execucao_id
         from mensagens_com_contatos m
         left join agentes a on a.id = m.autor_agente_id and a.empresa_id = m.empresa_id
        where m.id = $1 and m.empresa_id = empresa_ativa() and m.falar and m.entrega = 'pendente'
        for update of m`,
      [mensagemId],
    );
    const l = r.rows[0];
    if (!l) return null;
    const tirarMarca = () =>
      c.query(
        "update mensagens_com_contatos set falar = false where id = $1 and empresa_id = empresa_ativa()",
        [mensagemId],
      );
    const idiomaDaResposta = idiomaDoTexto(l.texto ?? "");
    const idioma = idiomaDaResposta ?? (await idiomaDaConversa(c, l.conversa_id));
    const fala = l.texto ? prepararFala(l.texto, idioma) : null;
    if (!fala || !arquivos || !l.agente_id || !o.cofre) {
      await tirarMarca();
      return null;
    }
    const cofre = o.cofre;
    const agenteId = l.agente_id;
    const abrir = async (reserva: boolean) => {
      const conta = await contaQueFala(c, reserva);
      if (!conta || (await tetoDaVoz(c, conta.id, agenteId))) return null;
      const aberta = await abrirContaQueFala(c, empresaId, cofre, conta);
      return aberta ? { id: conta.id, nome: conta.nome, conta: aberta } : null;
    };
    // A reserva só entra quando a principal existe e falha ao falar: sem principal (ou no teto), sai por escrito.
    const principal = await abrir(false);
    if (!principal) {
      await tirarMarca();
      return null;
    }
    const reserva = await abrir(true);
    return {
      ...fala,
      idioma,
      voz: l.voz,
      agenteId,
      execucaoId: l.execucao_id,
      contas: reserva ? [principal, reserva] : [principal],
    };
  });
  if (!preparo || !arquivos) return;

  const velocidade = preparo.voz?.velocidade ?? 1;
  let audio: AudioFalado | null = null;
  let voz: string | null = null;
  let usada: Preparo["contas"][number] | null = null;
  let motivoDaPrincipal = "";
  const [principal] = preparo.contas;
  for (const tentativa of preparo.contas) {
    try {
      // A voz escolhida é de um provedor; na reserva de outro provedor, vale a voz padrão dela.
      const mesmoProvedor = tentativa.conta.provedor === principal?.conta.provedor;
      const nome =
        (mesmoProvedor ? preparo.voz?.nome : undefined) ?? (await vozPadrao(o.falador, tentativa.conta));
      if (!nome) throw new Error("A conta que fala não tem nenhuma voz.");
      audio = await o.falador.falar({ ...tentativa.conta, voz: nome, velocidade, texto: preparo.falado });
      voz = `${tentativa.conta.modelo}:${nome}`.slice(0, 160);
      usada = tentativa;
      break;
    } catch (erro) {
      if (tentativa === principal) motivoDaPrincipal = (erro as Error).message;
      o.log.warn(
        { erro: (erro as Error).message, mensagemId, reserva: tentativa !== principal },
        tentativa === principal && preparo.contas.length > 1
          ? "A voz principal falhou; tenta a reserva"
          : "A voz falhou; a resposta vai por escrito",
      );
    }
  }
  const arquivoId = crypto.randomUUID();
  const caminho = caminhoDoArquivo(empresaId, arquivoId);
  if (audio) await arquivos.deposito.gravar(caminho, audio.dados, audio.mime);
  await comEmpresa(poolApp, empresaId, async (c) => {
    if (!audio || !voz || !usada) {
      await c.query(
        "update mensagens_com_contatos set falar = false where id = $1 and empresa_id = empresa_ativa()",
        [mensagemId],
      );
      return;
    }
    const segundos = segundosFalados(preparo.falado, velocidade);
    await c.query(
      `insert into arquivos_de_conversa (id, empresa_id, mensagem_id, nome, tipo, tamanho, situacao, caminho, segundos)
       values ($1, empresa_ativa(), $2, $3, $4, $5, 'disponivel', $6, $7)`,
      [arquivoId, mensagemId, audio.nome, audio.mime, audio.dados.length, caminho, segundos],
    );
    await c.query(
      `update mensagens_com_contatos set falar = false, tipo = 'audio', texto = null, transcricao = $2,
              transcricao_situacao = 'pronta', transcrita_em = now(), voz = $3, texto_depois = $4
        where id = $1 and empresa_id = empresa_ativa()`,
      [mensagemId, preparo.falado, voz, preparo.textoDepois],
    );
    if (principal && usada !== principal)
      await avisarQueAReservaEntrou(c, {
        contaPrincipalId: principal.id,
        reservaNome: usada.nome,
        qual: "a voz das respostas em áudio",
        motivo: motivoDaPrincipal,
      });
    await registrarVoz(c, {
      contaId: usada.id,
      modelo: usada.conta.modelo,
      segundos,
      agenteId: preparo.agenteId,
      execucaoId: preparo.execucaoId,
    });
  });
}

/**
 * Depois do áudio: a resposta inteira por escrito, quando ela tinha links, valores, listas ou códigos. Devolve a
 * mensagem nova (a pôr na fila), ou nula.
 */
export async function textoDepoisDoAudio(c: pg.PoolClient, mensagemId: string): Promise<string | null> {
  const r = await c.query<{ id: string }>(
    `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, autor_agente_id, tipo, texto, entrega,
                                         traducao)
     select m.empresa_id, m.conversa_id, m.canal_id, 'saiu', m.autor, m.autor_agente_id, 'texto', m.texto_depois, 'pendente',
            m.traducao
       from mensagens_com_contatos m
      where m.id = $1 and m.empresa_id = empresa_ativa() and m.texto_depois is not null
     returning id`,
    [mensagemId],
  );
  if (!r.rows[0]) return null;
  await c.query(
    // Decisão 0143: a tradução é da resposta inteira, que agora vai por escrito; ela fica só na mensagem escrita.
    "update mensagens_com_contatos set texto_depois = null, traducao = null where id = $1 and empresa_id = empresa_ativa()",
    [mensagemId],
  );
  return r.rows[0].id;
}

/**
 * O áudio do cliente sem conta de transcrição: uma resposta fixa, sem IA, no idioma da conversa, uma vez a cada 24
 * horas por conversa (só no WhatsApp, com o agente atendendo sozinho). Devolve a mensagem nova (a pôr na fila), ou nula.
 */
export async function responderAudioSemTranscricao(
  c: pg.PoolClient,
  conversaId: string,
): Promise<string | null> {
  const r = await c.query<{ canal_id: string }>(
    `update conversas_com_contatos cv set aviso_de_audio_em = now()
       from canais_de_contato cn
      where cv.id = $1 and cv.empresa_id = empresa_ativa() and cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
        and cn.provedor = 'evolution' and cn.modo = 'sozinho' and cv.situacao <> 'resolvida' and cv.com_agente
        and (cv.aviso_de_audio_em is null or cv.aviso_de_audio_em < now() - interval '24 hours')
      returning cv.canal_id`,
    [conversaId],
  );
  const l = r.rows[0];
  if (!l) return null;
  const texto = RESPOSTA_AO_AUDIO_SEM_TRANSCRICAO[await idiomaDaConversa(c, conversaId)];
  const m = await c.query<{ id: string }>(
    `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto, entrega)
     values (empresa_ativa(), $1, $2, 'saiu', 'sistema', 'texto', $3, 'pendente') returning id`,
    [conversaId, l.canal_id, texto],
  );
  return m.rows[0]?.id ?? null;
}
