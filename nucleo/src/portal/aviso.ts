/**
 * O aviso ao cliente quando a equipe responde o chamado pelo portal (M11-08, decisão 0111). Só com o portal no ar e o
 * acesso ativo do contato. Pelo e-mail (a fila dos e-mails ao contato, com a resposta e o link do chamado no portal) e,
 * se o contato tiver conversa num WhatsApp conectado da empresa, uma mensagem curta com o link (uma por chamado a cada
 * MINUTOS_ENTRE_AVISOS_PELO_WHATSAPP). A resposta que sai pela conversa ou por e-mail não passa por aqui: nada em dobro.
 */
import { MINUTOS_ENTRE_AVISOS_PELO_WHATSAPP, TAMANHO_DO_TEXTO_DO_CHAMADO } from "@mago-os/contratos";
import type pg from "pg";
import { agendarRespostaDoChamado } from "../financeiro/emails.ts";

export interface AvisoNoPortal {
  emailId: string | null;
  /** A mensagem pelo WhatsApp, para a fila de envio depois da transação. */
  mensagemId: string | null;
}

/** O endereço do chamado no portal (nulo: portal desligado, sem endereço ou contato sem acesso ativo). */
export async function linkDoChamadoNoPortal(
  c: pg.PoolClient,
  urlPublica: string | null,
  chamadoId: string,
  contatoId: string,
): Promise<string | null> {
  if (!urlPublica) return null;
  const r = await c.query<{ endereco: string }>(
    `select ca.endereco
       from portais_do_cliente pc
       join centrais_de_ajuda ca on ca.empresa_id = pc.empresa_id
       join acessos_ao_portal a on a.empresa_id = pc.empresa_id and a.contato_id = $1 and a.situacao = 'ativo'
       join contatos k on k.empresa_id = a.empresa_id and k.id = a.contato_id and k.situacao = 'ativo'
      where pc.empresa_id = empresa_ativa() and pc.ligado`,
    [contatoId],
  );
  const endereco = r.rows[0]?.endereco;
  return endereco ? `${urlPublica.replace(/\/$/, "")}/portal/${endereco}/chamados/${chamadoId}` : null;
}

export async function avisarRespostaNoPortal(
  c: pg.PoolClient,
  d: {
    chamadoId: string;
    numero: number;
    titulo: string;
    contatoId: string;
    texto: string;
    urlPublica: string | null;
  },
): Promise<AvisoNoPortal> {
  const nada = { emailId: null, mensagemId: null };
  const link = await linkDoChamadoNoPortal(c, d.urlPublica, d.chamadoId, d.contatoId);
  if (!link) return nada;
  const final = `\n\nVeja o chamado e responda no portal: ${link}`;
  const emailId = await agendarRespostaDoChamado(c, {
    contatoId: d.contatoId,
    chamadoId: d.chamadoId,
    numero: d.numero,
    titulo: d.titulo,
    texto: `${d.texto.slice(0, TAMANHO_DO_TEXTO_DO_CHAMADO - final.length)}${final}`,
  });

  // O WhatsApp: a conversa mais recente do contato num WhatsApp conectado, sem repetir o aviso do mesmo chamado.
  const recente = await c.query(
    `select 1 from acontecimentos_de_chamado
      where empresa_id = empresa_ativa() and chamado_id = $1 and tipo = 'resposta' and detalhes ? 'avisoMensagemId'
        and criado_em > now() - make_interval(mins => $2) limit 1`,
    [d.chamadoId, MINUTOS_ENTRE_AVISOS_PELO_WHATSAPP],
  );
  if (recente.rowCount) return { emailId, mensagemId: null };
  const cv = await c.query<{ conversa_id: string; canal_id: string }>(
    `select cv.id as conversa_id, cn.id as canal_id
       from conversas_com_contatos cv
       join canais_de_contato cn on cn.empresa_id = cv.empresa_id and cn.id = cv.canal_id
       join identificadores_de_contato i on i.empresa_id = cv.empresa_id and i.contato_id = cv.contato_id
                                        and i.tipo = 'telefone' and i.whatsapp and i.valor = cv.identificador
      where cv.empresa_id = empresa_ativa() and cv.contato_id = $1 and cn.provedor in ('evolution', 'meta')
        and cn.situacao = 'conectado'
      order by coalesce(cv.ultima_mensagem_em, cv.aberta_em) desc limit 1`,
    [d.contatoId],
  );
  const conversa = cv.rows[0];
  if (!conversa) return { emailId, mensagemId: null };
  const empresa = await c.query<{ nome: string }>("select nome from empresas where id = empresa_ativa()");
  const texto = `${empresa.rows[0]?.nome ?? "A empresa"} respondeu o seu chamado Nº ${d.numero}. Veja e responda no portal: ${link}`;
  const m = await c.query<{ id: string }>(
    `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto,
       texto_para_o_contato, entrega)
     values (empresa_ativa(), $1, $2, 'saiu', 'sistema', 'texto', $3, $3, 'pendente') returning id`,
    [conversa.conversa_id, conversa.canal_id, texto],
  );
  return { emailId, mensagemId: m.rows[0]?.id ?? null };
}
