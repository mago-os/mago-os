/**
 * O envio do e-mail (M13-06, decisão 0157): a mensagem "saiu" de uma troca de e-mail sai pela caixa do canal, pelo
 * SMTP, como resposta a todos da troca (Para e Cópia do último e-mail do cliente, sem os endereços da empresa), no
 * mesmo assunto e com os cabeçalhos que mantêm a troca junta no Gmail e no Outlook do cliente.
 *
 * O Message-ID é gravado antes de enviar: quando a leitura dos Enviados encontra o e-mail, ele já está na conversa
 * e não entra de novo. Fora do Gmail (que guarda sozinho), o e-mail vai também para a pasta Enviados da caixa.
 */
import { randomUUID } from "node:crypto";
import type { CabecalhoDoEmail, EnderecoDeEmail } from "@mago-os/contratos";
import MailComposer from "nodemailer/lib/mail-composer/index.js";
import type { ServicosDosAnexos } from "../anexos/servico.ts";
import { comEmpresa } from "../empresa.ts";
import { ConexaoIndisponivel, type OpcoesDasIntegracoes, usarConexao } from "../integracoes/servico.ts";
import { type ClienteDeEmail, EmailRecusado } from "./cliente.ts";
import { acessoDaCredencial } from "./provedores.ts";

export interface OpcoesDoEnvioDeEmail extends OpcoesDasIntegracoes {
  cliente: ClienteDeEmail;
  arquivos: ServicosDosAnexos | null;
}

interface Linha {
  conversa_id: string;
  canal_nome: string;
  endereco: string;
  conexao_id: string;
  assinatura_do_email: string | null;
  canal_situacao: string;
  assunto: string | null;
  identificador: string;
  texto: string | null;
  email: CabecalhoDoEmail | null;
  arquivo_nome: string | null;
  arquivo_tipo: string | null;
  arquivo_caminho: string | null;
  tentativas: number;
  anexos_encaminhados: string[] | null;
}

/** Os destinatários da resposta: todos da troca, menos a empresa. */
export function destinatariosDaResposta(
  ultimo: CabecalhoDoEmail | null,
  contato: string,
  daEmpresa: Set<string>,
): { para: EnderecoDeEmail[]; cc: EnderecoDeEmail[] } {
  const visto = new Set<string>();
  const limpar = (lista: EnderecoDeEmail[]) =>
    lista.filter((p) => {
      const e = p.endereco.toLowerCase();
      if (daEmpresa.has(e) || visto.has(e)) return false;
      visto.add(e);
      return true;
    });
  if (!ultimo) return { para: limpar([{ endereco: contato, nome: null }]), cc: [] };
  const para = limpar([ultimo.de]);
  const cc = limpar([...ultimo.para, ...ultimo.cc]);
  if (para.length === 0 && cc.length === 0)
    return { para: limpar([{ endereco: contato, nome: null }]), cc: [] };
  return para.length > 0 ? { para, cc } : { para: cc.slice(0, 1), cc: cc.slice(1) };
}

const formatar = (p: EnderecoDeEmail) => (p.nome ? { name: p.nome, address: p.endereco } : p.endereco);

/** Envia a mensagem pendente. Devolve os segundos para tentar de novo, ou nulo (enviada ou falhou de vez). */
export async function enviarEmailPendente(
  o: OpcoesDoEnvioDeEmail,
  empresaId: string,
  mensagemId: string,
): Promise<number | null> {
  const falhar = (motivo: string) =>
    comEmpresa(o.poolApp, empresaId, (c) =>
      c.query(
        `update mensagens_com_contatos set entrega = 'falhou', motivo_da_falha = $2
          where id = $1 and empresa_id = empresa_ativa() and entrega = 'pendente'`,
        [mensagemId, motivo],
      ),
    );
  const preparado = await comEmpresa(o.poolApp, empresaId, async (c) => {
    const r = await c.query<Linha>(
      `select m.conversa_id, cn.nome as canal_nome, cn.identificador as endereco, cn.conexao_id, cn.assinatura_do_email,
              cn.situacao as canal_situacao, cv.assunto, cv.identificador, coalesce(m.texto_para_o_contato, m.texto) as texto,
              m.email, a.nome as arquivo_nome, a.tipo as arquivo_tipo, a.caminho as arquivo_caminho, m.tentativas,
              m.anexos_encaminhados
         from mensagens_com_contatos m
         join canais_de_contato cn on cn.id = m.canal_id and cn.empresa_id = m.empresa_id
         join conversas_com_contatos cv on cv.id = m.conversa_id and cv.empresa_id = m.empresa_id
         left join arquivos_de_conversa a on a.mensagem_id = m.id and a.empresa_id = m.empresa_id
        where m.id = $1 and m.empresa_id = empresa_ativa() and m.entrega = 'pendente' and m.direcao = 'saiu'
          and cn.provedor = 'email'
        for update of m`,
      [mensagemId],
    );
    const l = r.rows[0];
    if (!l) return null;
    const troca = await c.query<{
      id_no_provedor: string | null;
      email: CabecalhoDoEmail | null;
      direcao: string;
    }>(
      `select id_no_provedor, email, direcao from mensagens_com_contatos
        where conversa_id = $1 and empresa_id = empresa_ativa() and email is not null and id <> $2
        order by enviada_em`,
      [l.conversa_id, mensagemId],
    );
    const daEmpresa = await c.query<{ e: string }>(
      `select lower(identificador) as e from canais_de_contato
        where empresa_id = empresa_ativa() and provedor = 'email' and identificador is not null`,
    );
    // O e-mail encaminhado leva os arquivos do original que ainda estão disponíveis (M13-06).
    const encaminhados = l.anexos_encaminhados?.length
      ? (
          await c.query<{ nome: string; tipo: string; caminho: string }>(
            `select nome, tipo, caminho from arquivos_de_conversa
              where empresa_id = empresa_ativa() and id = any($1::uuid[]) and situacao = 'disponivel'
              order by criado_em`,
            [l.anexos_encaminhados],
          )
        ).rows
      : [];
    return { l, troca: troca.rows, daEmpresa: new Set(daEmpresa.rows.map((x) => x.e)), encaminhados };
  });
  if (!preparado) return null;
  const { l, troca, daEmpresa, encaminhados } = preparado;
  if (!l.texto && !l.arquivo_caminho && encaminhados.length === 0) {
    await falhar("A mensagem não tem texto nem arquivo.");
    return null;
  }
  const ultimoDoCliente = [...troca].reverse().find((t) => t.direcao === "chegou")?.email ?? null;
  // A pessoa pode ter escolhido os destinatários (a visão E-mails); senão, responde a todos da troca.
  const { para, cc } =
    l.email && l.email.para.length > 0
      ? { para: l.email.para, cc: l.email.cc }
      : destinatariosDaResposta(ultimoDoCliente, l.identificador, daEmpresa);
  if (para.length === 0) {
    await falhar("A troca não tem para quem responder.");
    return null;
  }
  const ids = troca.map((t) => t.id_no_provedor).filter((x): x is string => !!x && /^<[^<>\s]+>$/.test(x));
  const dominio = l.endereco.split("@")[1] ?? "mago-os.invalid";
  const messageId = `<${randomUUID()}@${dominio}>`;
  const assuntoBase = l.assunto?.trim() || "(sem assunto)";
  const assunto = ids.length > 0 && !/^re:/i.test(assuntoBase) ? `Re: ${assuntoBase}` : assuntoBase;
  const texto = [l.texto ?? "", l.assinatura_do_email ? `\n-- \n${l.assinatura_do_email}` : ""]
    .join("\n")
    .trim();
  const cabecalho: CabecalhoDoEmail = {
    de: { endereco: l.endereco, nome: l.canal_nome },
    para,
    cc,
    assunto,
  };

  // Grava o Message-ID e reserva a tentativa antes de mandar (a leitura dos Enviados não traz de novo).
  await comEmpresa(o.poolApp, empresaId, (c) =>
    c.query(
      `update mensagens_com_contatos set id_no_provedor = $2, email = $3, tentativas = tentativas + 1,
              enviada_ao_provedor_em = now()
        where id = $1 and empresa_id = empresa_ativa()`,
      [mensagemId, messageId, JSON.stringify(cabecalho)],
    ),
  );
  const arquivos = o.arquivos;
  const paraAnexar = [
    ...(l.arquivo_caminho
      ? [{ nome: l.arquivo_nome ?? "arquivo", tipo: l.arquivo_tipo, caminho: l.arquivo_caminho }]
      : []),
    ...encaminhados,
  ];
  const anexos = arquivos
    ? await Promise.all(
        paraAnexar.map(async (a) => ({
          filename: a.nome,
          contentType: a.tipo ?? "application/octet-stream",
          content: await arquivos.deposito.ler(a.caminho),
        })),
      )
    : [];
  const fonte = await new MailComposer({
    from: formatar(cabecalho.de),
    to: para.map(formatar),
    ...(cc.length > 0 ? { cc: cc.map(formatar) } : {}),
    subject: assunto,
    messageId,
    ...(ids.length > 0 ? { inReplyTo: ids[ids.length - 1], references: ids.slice(-20) } : {}),
    text: texto || " ",
    attachments: anexos,
    date: new Date(),
  })
    .compile()
    .build();

  try {
    await usarConexao(o, empresaId, l.conexao_id, async (cred) => {
      const acesso = acessoDaCredencial(cred);
      await o.cliente.enviar(acesso, {
        de: l.endereco,
        para: [...para, ...cc].map((p) => p.endereco),
        fonte,
      });
      if (!acesso.smtpGuardaNosEnviados)
        await o.cliente
          .guardarNosEnviados(acesso, fonte)
          .catch((erro: unknown) =>
            o.log.error(
              { evento: "email.enviados_nao_guardou", erro: (erro as Error).message },
              "E-mail: Enviados",
            ),
          );
    });
  } catch (erro) {
    if (erro instanceof EmailRecusado) {
      await falhar(erro.message);
      return null;
    }
    if (erro instanceof ConexaoIndisponivel) {
      await falhar("A caixa de e-mail do canal está desconectada. Reconecte em Integrações e envie de novo.");
      return null;
    }
    // Outro erro: a fila tenta de novo (até 3 vezes), depois falha.
    if (l.tentativas + 1 >= 3) {
      await falhar("O servidor de e-mail não respondeu.");
      return null;
    }
    return 60;
  }
  await comEmpresa(o.poolApp, empresaId, (c) =>
    c.query(
      `update mensagens_com_contatos set entrega = case when entrega = 'pendente' then 'enviada' else entrega end,
              motivo_da_falha = null
        where id = $1 and empresa_id = empresa_ativa()`,
      [mensagemId],
    ),
  );
  return null;
}
