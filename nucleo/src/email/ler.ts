/**
 * A leitura das caixas de e-mail (M13-06, decisão 0157), pela fila, a cada minuto: a Caixa de entrada e os Enviados
 * de cada caixa conectada, do ponto em que parou. Na primeira leitura (e quando o servidor recria a pasta), só marca
 * onde a pasta está: entra só o que chegar depois da conexão (pergunta C).
 *
 * Cada e-mail: filtrado (propaganda, resposta automática, aviso de sistema) fica em "Filtrados" por 30 dias, sem
 * conversa e sem IA; o do cliente entra na troca certa, com os anexos pelo antivírus, e o agente do canal é chamado;
 * o dos Enviados que a pessoa mandou pelo Gmail ou Outlook entra na troca a que responde.
 */
import { EMAILS_POR_LEITURA, MINUTOS_ENTRE_LEITURAS_DO_EMAIL } from "@mago-os/contratos";
import type pg from "pg";
import type { ServicosDosAnexos } from "../anexos/servico.ts";
import { type OpcoesDoAtendimento, pedirAoAtendente } from "../conversas/atendimento.ts";
import { gravarArquivo } from "../conversas/envio.ts";
import { comEmpresa } from "../empresa.ts";
import { ConexaoIndisponivel, type OpcoesDasIntegracoes, usarConexao } from "../integracoes/servico.ts";
import { abrirEmail } from "./abrir.ts";
import type { ClienteDeEmail, EmailBruto, PastaDoEmail } from "./cliente.ts";
import { acessoDaCredencial, ehProvedorDeEmail } from "./provedores.ts";
import {
  canaisDaCaixa,
  canalDoEmail,
  type EmailLido,
  mensagemDoAnexo,
  receberEmail,
  receberEnviadoPorFora,
} from "./receber.ts";

type Log = {
  info(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
};

export interface OpcoesDaLeitura extends OpcoesDasIntegracoes {
  cliente: ClienteDeEmail;
  arquivos: ServicosDosAnexos | null;
  atendimento?: OpcoesDoAtendimento;
  log: Log;
}

interface LeituraParaFazer {
  id: string;
  conexao_id: string;
  pasta: PastaDoEmail;
  uid_validity: string | null;
  ultimo_uid: string;
}

export const caminhoDoFiltrado = (empresaId: string, id: string) => `emails-filtrados/${empresaId}/${id}.eml`;

/** Cria as leituras da caixa que acabou de ser conectada (a primeira só marca onde cada pasta está). */
export async function comecarLeituras(c: pg.PoolClient, conexaoId: string): Promise<void> {
  await c.query(
    `insert into leituras_de_email (empresa_id, conexao_id, pasta)
     select empresa_ativa(), $1, p from unnest(array['entrada', 'enviados']) as p
     on conflict (conexao_id, pasta) do update set proxima_em = now()`,
    [conexaoId],
  );
}

/** O trabalho da fila: lê as caixas vencidas de todas as empresas e apaga os filtrados vencidos. */
export async function lerCaixasDeEmail(o: OpcoesDaLeitura): Promise<{ lidos: number }> {
  const empresas = await o.poolApp.query<{ empresa_id: string }>(
    "select empresa_id from empresas_com_caixas_de_email_a_ler()",
  );
  let lidos = 0;
  for (const { empresa_id: empresaId } of empresas.rows) {
    try {
      await apagarFiltradosVencidos(o, empresaId);
      lidos += await lerDaEmpresa(o, empresaId);
    } catch (erro) {
      o.log.error(
        { evento: "email.leitura_falhou", erro: (erro as Error).message },
        "E-mail: a leitura falhou",
      );
    }
  }
  return { lidos };
}

async function apagarFiltradosVencidos(o: OpcoesDaLeitura, empresaId: string): Promise<void> {
  const apagados = await comEmpresa(o.poolApp, empresaId, (c) =>
    c
      .query<{ caminho: string | null }>(
        "delete from emails_filtrados where empresa_id = empresa_ativa() and apagar_em <= now() returning caminho",
      )
      .then((r) => r.rows),
  );
  for (const a of apagados)
    if (a.caminho && o.arquivos) await o.arquivos.deposito.apagar(a.caminho).catch(() => {});
}

async function lerDaEmpresa(o: OpcoesDaLeitura, empresaId: string): Promise<number> {
  const leituras = await comEmpresa(o.poolApp, empresaId, async (c) => {
    // Trava as leituras (duas réplicas da API não leem a mesma pasta) e já marca a próxima.
    const r = await c.query<LeituraParaFazer>(
      `update leituras_de_email l set proxima_em = now() + make_interval(mins => $1)
        where l.id in (select l2.id from leituras_de_email l2
                         join conexoes x on x.id = l2.conexao_id and x.empresa_id = l2.empresa_id and x.estado = 'funcionando'
                        where l2.empresa_id = empresa_ativa() and l2.proxima_em <= now()
                        order by l2.proxima_em limit 20 for update of l2 skip locked)
        returning l.id, l.conexao_id, l.pasta, l.uid_validity::text, l.ultimo_uid::text`,
      [MINUTOS_ENTRE_LEITURAS_DO_EMAIL],
    );
    return r.rows;
  });
  let lidos = 0;
  for (const l of leituras) lidos += await lerPasta(o, empresaId, l);
  return lidos;
}

async function lerPasta(o: OpcoesDaLeitura, empresaId: string, l: LeituraParaFazer): Promise<number> {
  const primeira = l.uid_validity === null;
  let leitura: Awaited<ReturnType<ClienteDeEmail["ler"]>>;
  try {
    leitura = await usarConexao(o, empresaId, l.conexao_id, async (cred, camada) => {
      if (!ehProvedorDeEmail(camada.id)) throw new ConexaoIndisponivel(l.conexao_id, "nao_encontrada");
      return o.cliente.ler(
        acessoDaCredencial(cred),
        l.pasta,
        primeira ? null : Number(l.ultimo_uid),
        EMAILS_POR_LEITURA,
      );
    });
  } catch (erro) {
    // A conexão caiu: a saúde dela já foi marcada (e o responsável avisado). A leitura volta quando ela voltar.
    if (erro instanceof ConexaoIndisponivel) return 0;
    throw erro;
  }
  // A pasta não existe (ex.: a caixa sem Enviados) ou o servidor a recriou: recomeça do ponto atual, sem reler tudo.
  if (
    !leitura.pasta ||
    (leitura.uidValidity !== null && !primeira && leitura.uidValidity !== l.uid_validity)
  ) {
    await marcar(o, empresaId, l.id, leitura.uidValidity, Math.max(leitura.proximoUid - 1, 0));
    return 0;
  }
  if (primeira) {
    await marcar(o, empresaId, l.id, leitura.uidValidity, Math.max(leitura.proximoUid - 1, 0));
    return 0;
  }
  let lidos = 0;
  for (const bruto of leitura.emails) {
    try {
      await tratarEmail(o, empresaId, l, bruto);
    } catch (erro) {
      // Um e-mail com defeito não trava a caixa: fica registrado e a leitura segue.
      o.log.warn(
        { evento: "email.nao_entrou", uid: bruto.uid, erro: (erro as Error).message },
        "E-mail: não entrou",
      );
    }
    await marcar(o, empresaId, l.id, leitura.uidValidity, bruto.uid);
    lidos++;
  }
  if (leitura.emails.length === 0)
    await marcar(o, empresaId, l.id, leitura.uidValidity, Number(l.ultimo_uid));
  // Sobrou e-mail na pasta: a próxima leitura é já.
  if (leitura.emails.length >= EMAILS_POR_LEITURA)
    await comEmpresa(o.poolApp, empresaId, (c) =>
      c.query("update leituras_de_email set proxima_em = now() where id = $1", [l.id]),
    );
  return lidos;
}

function marcar(
  o: OpcoesDaLeitura,
  empresaId: string,
  id: string,
  uidValidity: string | null,
  ultimo: number,
) {
  return comEmpresa(o.poolApp, empresaId, (c) =>
    c.query(
      `update leituras_de_email set uid_validity = $2::bigint, ultimo_uid = greatest($3::bigint, 0), lida_em = now()
        where id = $1 and empresa_id = empresa_ativa()`,
      [id, uidValidity, ultimo],
    ),
  );
}

async function tratarEmail(o: OpcoesDaLeitura, empresaId: string, l: LeituraParaFazer, bruto: EmailBruto) {
  const e = await abrirEmail(bruto.fonte);
  if (l.pasta === "enviados") return tratarEnviado(o, empresaId, l.conexao_id, e);
  const canais = await comEmpresa(o.poolApp, empresaId, (c) => canaisDaCaixa(c, l.conexao_id));
  const canal = canalDoEmail(canais, e);
  // A caixa ainda não tem canal: o e-mail não entra (o que chegou antes do canal não é trazido depois).
  if (!canal) return;
  // A própria caixa não é cliente: um e-mail dela para ela mesma (ou de outro canal da empresa) não abre conversa.
  if (canais.some((k) => k.identificador === e.de.endereco)) return;
  if (e.motivoDoFiltro) return filtrar(o, empresaId, canal.id, e, bruto.fonte);
  const r = await comEmpresa(o.poolApp, empresaId, (c) => receberEmail(c, l.conexao_id, canal, e));
  if (!r.mensagemId) return;
  await gravarAnexos(o, empresaId, r.conversaId, canal.id, e, "chegou");
  if (o.atendimento)
    await pedirAoAtendente(o.atendimento, empresaId, r.conversaId).catch((erro: unknown) =>
      o.log.error({ erro: (erro as Error).message }, "Atendimento: não pediu ao agente"),
    );
}

async function tratarEnviado(o: OpcoesDaLeitura, empresaId: string, conexaoId: string, e: EmailLido) {
  const r = await comEmpresa(o.poolApp, empresaId, (c) => receberEnviadoPorFora(c, conexaoId, e));
  if (r) await gravarAnexos(o, empresaId, r.conversaId, r.canalId, e, "saiu", r.enviadaEm);
}

async function gravarAnexos(
  o: OpcoesDaLeitura,
  empresaId: string,
  conversaId: string,
  canalId: string,
  e: EmailLido,
  direcao: "chegou" | "saiu",
  enviadaEm = (e.data ?? new Date()).toISOString(),
) {
  for (const [n, anexo] of e.anexos.entries()) {
    const mensagemId = await comEmpresa(o.poolApp, empresaId, (c) =>
      mensagemDoAnexo(c, conversaId, canalId, e.messageId, n, anexo, direcao, enviadaEm),
    );
    // Todo anexo passa pelo antivírus antes de ir para o depósito (pergunta F).
    if (mensagemId)
      await gravarArquivo(o, empresaId, mensagemId, {
        nome: anexo.nome,
        mime: anexo.tipo,
        dados: anexo.dados,
      });
  }
}

/** Guarda o e-mail filtrado (o e-mail inteiro no depósito, para liberar depois), sem conversa e sem IA. */
async function filtrar(o: OpcoesDaLeitura, empresaId: string, canalId: string, e: EmailLido, fonte: Buffer) {
  const id = crypto.randomUUID();
  const caminho = o.arquivos ? caminhoDoFiltrado(empresaId, id) : null;
  if (o.arquivos && caminho) await o.arquivos.deposito.gravar(caminho, fonte, "message/rfc822");
  const gravou = await comEmpresa(o.poolApp, empresaId, (c) =>
    c.query(
      `insert into emails_filtrados (id, empresa_id, canal_id, motivo, de, nome_de, assunto, inicio, id_no_provedor, caminho, recebido_em)
       values ($1, empresa_ativa(), $2, $3, $4, $5, $6, $7, $8, $9, $10)
       on conflict (canal_id, id_no_provedor) do nothing`,
      [
        id,
        canalId,
        e.motivoDoFiltro,
        e.de.endereco.slice(0, 320),
        e.de.nome?.slice(0, 200) ?? null,
        e.assunto?.slice(0, 300) ?? null,
        e.texto?.replace(/\s+/g, " ").slice(0, 300) ?? null,
        e.messageId,
        caminho,
        (e.data && !Number.isNaN(e.data.getTime()) && e.data <= new Date()
          ? e.data
          : new Date()
        ).toISOString(),
      ],
    ),
  );
  if ((gravou.rowCount ?? 0) === 0 && caminho && o.arquivos)
    await o.arquivos.deposito.apagar(caminho).catch(() => {});
}

/**
 * Libera um e-mail filtrado (a pessoa viu que era de um cliente): abre a conversa como se tivesse chegado agora. Não
 * chama o agente: quem liberou decide se responde.
 */
export async function liberarFiltrado(
  o: OpcoesDaLeitura,
  empresaId: string,
  filtradoId: string,
  pessoaId: string,
): Promise<{ conversaId: string } | null> {
  const f = await comEmpresa(o.poolApp, empresaId, (c) =>
    c
      .query<{ canal_id: string; caminho: string | null; liberado_em: Date | null; conexao_id: string }>(
        `select f.canal_id, f.caminho, f.liberado_em, cn.conexao_id from emails_filtrados f
           join canais_de_contato cn on cn.id = f.canal_id and cn.empresa_id = f.empresa_id
          where f.id = $1 and f.empresa_id = empresa_ativa()`,
        [filtradoId],
      )
      .then((r) => r.rows[0]),
  );
  if (!f?.caminho || f.liberado_em || !o.arquivos) return null;
  const fonte = await o.arquivos.deposito.ler(f.caminho);
  const e = { ...(await abrirEmail(fonte)), motivoDoFiltro: null };
  const canais = await comEmpresa(o.poolApp, empresaId, (c) => canaisDaCaixa(c, f.conexao_id));
  const canal = canais.find((k) => k.id === f.canal_id);
  if (!canal) return null;
  const r = await comEmpresa(o.poolApp, empresaId, async (c) => {
    const recebido = await receberEmail(c, f.conexao_id, canal, e);
    await c.query(
      "update emails_filtrados set liberado_em = now(), liberado_por = $2 where id = $1 and empresa_id = empresa_ativa()",
      [filtradoId, pessoaId],
    );
    return recebido;
  });
  await gravarAnexos(o, empresaId, r.conversaId, canal.id, e, "chegou");
  return { conversaId: r.conversaId };
}
