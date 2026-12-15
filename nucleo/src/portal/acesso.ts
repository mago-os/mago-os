/**
 * O acesso do cliente ao portal (M11-07, decisão 0110).
 *
 * 1. A equipe dá o acesso pela ficha do contato (pessoa) e manda o convite por e-mail; o acesso automático (gatilho do
 *    banco) dá o acesso ao contato que abre um chamado ou entra num projeto, se a empresa ligou. Tirar o acesso derruba
 *    na hora as sessões e os links que ainda valem.
 * 2. O cliente entra sem senha: um link de uso único por e-mail (15 minutos; o do convite, 72 horas) ou, se a empresa
 *    ligou, um código pelo WhatsApp (10 minutos, 5 tentativas). No máximo 3 links ou códigos a cada 15 minutos.
 * 3. A sessão do portal é própria: cookie aleatório (o banco guarda só o resumo), 7 dias sem uso ou 30 no máximo.
 * 4. Ação sensível pede um código na hora (hoje, trocar o e-mail: o código vai para o e-mail novo).
 * 5. O cliente vê o que é dele; com "vê tudo da organização", também o das organizações dele (alcanceDoCliente).
 *
 * Os links e os códigos nunca ficam guardados (só o resumo SHA-256), e as respostas públicas não dizem se o e-mail ou
 * o telefone tem acesso. Os textos não usam o travessão.
 */
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import {
  type AcessoAoPortal,
  type AcessoDoContatoAoPortal,
  type ClienteNoPortal,
  CODIGOS_DO_PORTAL_A_CADA_15_MINUTOS,
  type ConfiguracaoDoPortal,
  DIAS_MAXIMOS_DA_SESSAO_DO_PORTAL,
  DIAS_SEM_USO_DA_SESSAO_DO_PORTAL,
  HORAS_DO_CONVITE_DO_PORTAL,
  MINUTOS_DO_CODIGO_DO_PORTAL,
  MINUTOS_DO_LINK_DO_PORTAL,
  type PedidoDeConfiguracaoDoPortal,
  type PortalPublico,
  TENTATIVAS_DO_CODIGO_DO_PORTAL,
} from "@mago-os/contratos";
import type pg from "pg";
import type { EmailDaEmpresaAoContato } from "../acesso/login.ts";
import { anexosDoLogoDaEmpresa, montarEmailDaEmpresa } from "../financeiro/emails.ts";

export class RecusaDoPortal extends Error {}

const resumo = (texto: string) => createHash("sha256").update(texto).digest("hex");
const resumoDoCodigo = (id: string, codigo: string) => resumo(`${id}:${codigo}`);
const novoToken = () => randomBytes(32).toString("base64url");
const novoCodigo = () => String(randomInt(0, 1_000_000)).padStart(6, "0");
const corta = (s: string | null | undefined, n: number) => (s ? s.slice(0, n) : null);

export interface OrigemNoPortal {
  ip: string | null;
  aparelho: string | null;
}

/** O cliente de uma sessão válida do portal. */
export interface ClienteDaSessao {
  sessaoId: string;
  acessoId: string;
  contatoId: string;
  veTudoDaOrganizacao: boolean;
}

/** Um e-mail pronto para o carteiro (o link ou o código já dentro). */
export type EmailDoPortal = EmailDaEmpresaAoContato;

// --- Configuração -----------------------------------------------------------------------------------------------

export async function configuracaoDoPortal(c: pg.PoolClient): Promise<ConfiguracaoDoPortal> {
  const r = await c.query<{
    ligado: boolean | null;
    entrada_por_whatsapp: boolean | null;
    acesso_automatico: boolean | null;
    mostra_faturas: boolean | null;
    mostra_propostas: boolean | null;
    mostra_contratos: boolean | null;
    endereco: string | null;
  }>(
    `select p.ligado, p.entrada_por_whatsapp, p.acesso_automatico, p.mostra_faturas, p.mostra_propostas,
            p.mostra_contratos, ca.endereco
       from (select empresa_ativa() as empresa_id) e
       left join portais_do_cliente p on p.empresa_id = e.empresa_id
       left join centrais_de_ajuda ca on ca.empresa_id = e.empresa_id`,
  );
  const l = r.rows[0];
  return {
    ligado: l?.ligado ?? false,
    entradaPorWhatsapp: l?.entrada_por_whatsapp ?? false,
    acessoAutomatico: l?.acesso_automatico ?? false,
    mostraFaturas: l?.mostra_faturas ?? false,
    mostraPropostas: l?.mostra_propostas ?? false,
    mostraContratos: l?.mostra_contratos ?? false,
    endereco: l?.endereco ?? null,
  };
}

export async function salvarConfiguracaoDoPortal(
  c: pg.PoolClient,
  pessoaId: string,
  p: PedidoDeConfiguracaoDoPortal,
): Promise<ConfiguracaoDoPortal> {
  const atual = await configuracaoDoPortal(c);
  const ligado = p.ligado ?? atual.ligado;
  if (ligado && !atual.endereco)
    throw new RecusaDoPortal(
      "Escolha antes o endereço público em Atendimento > Central de ajuda: o portal usa o mesmo endereço.",
    );
  await c.query(
    `insert into portais_do_cliente (empresa_id, ligado, entrada_por_whatsapp, acesso_automatico, mostra_faturas,
                                     mostra_propostas, mostra_contratos, atualizado_por)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7)
     on conflict (empresa_id) do update set ligado = excluded.ligado,
       entrada_por_whatsapp = excluded.entrada_por_whatsapp, acesso_automatico = excluded.acesso_automatico,
       mostra_faturas = excluded.mostra_faturas, mostra_propostas = excluded.mostra_propostas,
       mostra_contratos = excluded.mostra_contratos, atualizado_por = excluded.atualizado_por, atualizado_em = now()`,
    [
      ligado,
      p.entradaPorWhatsapp ?? atual.entradaPorWhatsapp,
      p.acessoAutomatico ?? atual.acessoAutomatico,
      p.mostraFaturas ?? atual.mostraFaturas,
      p.mostraPropostas ?? atual.mostraPropostas,
      p.mostraContratos ?? atual.mostraContratos,
      pessoaId,
    ],
  );
  return configuracaoDoPortal(c);
}

// --- O acesso, pela ficha do contato -------------------------------------------------------------------------------

interface LinhaDoAcesso {
  id: string;
  situacao: "ativo" | "tirado";
  ve_tudo_da_organizacao: boolean;
  origem: AcessoAoPortal["origem"];
  criado_em: Date;
  convidado_em: Date | null;
  ultimo_acesso_em: Date | null;
  tirado_em: Date | null;
}

const paraAcesso = (l: LinhaDoAcesso): AcessoAoPortal => ({
  situacao: l.situacao,
  veTudoDaOrganizacao: l.ve_tudo_da_organizacao,
  origem: l.origem,
  criadoEm: l.criado_em.toISOString(),
  convidadoEm: l.convidado_em?.toISOString() ?? null,
  ultimoAcessoEm: l.ultimo_acesso_em?.toISOString() ?? null,
  tiradoEm: l.tirado_em?.toISOString() ?? null,
});

async function linhaDoAcesso(
  c: pg.PoolClient,
  contatoId: string,
  travar = false,
): Promise<LinhaDoAcesso | null> {
  const r = await c.query<LinhaDoAcesso>(
    `select id, situacao, ve_tudo_da_organizacao, origem, criado_em, convidado_em, ultimo_acesso_em, tirado_em
       from acessos_ao_portal where empresa_id = empresa_ativa() and contato_id = $1${travar ? " for update" : ""}`,
    [contatoId],
  );
  return r.rows[0] ?? null;
}

/** O e-mail principal do contato (o primeiro, sem principal marcado). */
export async function emailPrincipal(c: pg.PoolClient, contatoId: string): Promise<string | null> {
  const r = await c.query<{ valor: string }>(
    `select valor from identificadores_de_contato
      where empresa_id = empresa_ativa() and contato_id = $1 and tipo = 'email'
      order by principal desc, ordem limit 1`,
    [contatoId],
  );
  return r.rows[0]?.valor ?? null;
}

/** O acesso de um contato, como a ficha mostra (quem chama já conferiu que pode ver o contato). */
export async function acessoDoContato(c: pg.PoolClient, contatoId: string): Promise<AcessoDoContatoAoPortal> {
  const l = await linhaDoAcesso(c, contatoId);
  const portal = await configuracaoDoPortal(c);
  return {
    acesso: l ? paraAcesso(l) : null,
    portalLigado: portal.ligado,
    email: await emailPrincipal(c, contatoId),
  };
}

async function contatoPessoaAtivo(c: pg.PoolClient, contatoId: string) {
  const r = await c.query<{ nome: string; tipo: string; situacao: string }>(
    "select nome, tipo, situacao from contatos where empresa_id = empresa_ativa() and id = $1",
    [contatoId],
  );
  const k = r.rows[0];
  if (!k) return null;
  if (k.tipo !== "pessoa") throw new RecusaDoPortal("Só um contato do tipo pessoa entra no portal.");
  if (k.situacao !== "ativo") throw new RecusaDoPortal("O contato não está ativo.");
  return k;
}

export async function nomeDaEmpresa(c: pg.PoolClient): Promise<{ nome: string; email: string | null }> {
  const r = await c.query<{ nome: string; email: string | null }>(
    "select nome, email from empresas where id = empresa_ativa()",
  );
  return r.rows[0] ?? { nome: "Empresa", email: null };
}

/** Quantos links e códigos o acesso pediu nos últimos 15 minutos (o limite vale para todos os tipos juntos). */
async function codigosRecentes(c: pg.PoolClient, acessoId: string): Promise<number> {
  const r = await c.query<{ n: number }>(
    `select count(*)::int as n from codigos_do_portal
      where empresa_id = empresa_ativa() and acesso_id = $1 and criado_em > now() - interval '15 minutes'`,
    [acessoId],
  );
  return r.rows[0]?.n ?? 0;
}

export async function montarEmail(
  c: pg.PoolClient,
  d: {
    contatoId: string;
    assunto: string;
    titulo: string;
    paragrafos: string[];
    botao?: { texto: string; link: string };
  },
): Promise<Omit<EmailDoPortal, "para">> {
  const empresa = await nomeDaEmpresa(c);
  const contato = await c.query<{ nome: string }>(
    "select nome from contatos where empresa_id = empresa_ativa() and id = $1",
    [d.contatoId],
  );
  const primeiroNome = (contato.rows[0]?.nome ?? "").trim().split(/\s+/)[0] ?? "";
  const anexos = await anexosDoLogoDaEmpresa(c);
  const { html, text } = montarEmailDaEmpresa({
    empresa: empresa.nome,
    temLogo: anexos.length > 0,
    contato: contato.rows[0]?.nome ?? "",
    titulo: d.titulo,
    paragrafos: [primeiroNome ? `Olá, ${primeiroNome}.` : "Olá.", ...d.paragrafos],
    itens: [],
    totalCentavos: 0,
    moeda: "BRL",
    parcelas: [],
    linkDaProposta: null,
    botao: d.botao ?? null,
    rodape: `Este e-mail foi mandado pelo Mago OS em nome de ${empresa.nome}.`,
  });
  return {
    empresa: empresa.nome,
    responderPara: empresa.email,
    assunto: `${empresa.nome}: ${d.assunto}`,
    html,
    text,
    anexos,
  };
}

const linkDeEntrar = (urlPublica: string, endereco: string, token: string) =>
  `${urlPublica}/portal/${endereco}/entrar#${token}`;

/**
 * Convida (ou manda o convite de novo): dá o acesso, se ainda não tem (ou volta a dar, se foi tirado), e prepara o
 * e-mail com o link de 72 horas. O e-mail sai depois da transação, pela rota.
 */
export async function convidarAoPortal(
  c: pg.PoolClient,
  d: {
    pessoaId: string;
    contatoId: string;
    veTudoDaOrganizacao?: boolean | undefined;
    urlPublica: string;
    origem: OrigemNoPortal;
  },
): Promise<{ email: EmailDoPortal; novo: boolean; reativado: boolean } | null> {
  const contato = await contatoPessoaAtivo(c, d.contatoId);
  if (!contato) return null;
  const portal = await configuracaoDoPortal(c);
  if (!portal.ligado || !portal.endereco)
    throw new RecusaDoPortal("Ponha o portal no ar antes (Atendimento > Configurações > Portal do cliente).");
  const email = await emailPrincipal(c, d.contatoId);
  if (!email)
    throw new RecusaDoPortal("O contato não tem e-mail: cadastre um na ficha para mandar o convite.");
  // Um e-mail entra num cliente só: outro contato com acesso e este e-mail deixaria a entrada ambígua.
  const outro = await c.query(
    `select 1 from acessos_ao_portal a
       join identificadores_de_contato i on i.empresa_id = a.empresa_id and i.contato_id = a.contato_id
      where a.empresa_id = empresa_ativa() and a.situacao = 'ativo' and a.contato_id <> $1
        and i.tipo = 'email' and i.valor = $2 limit 1`,
    [d.contatoId, email],
  );
  if ((outro.rowCount ?? 0) > 0)
    throw new RecusaDoPortal(
      "Outro contato com este e-mail já tem acesso ao portal. Junte os dois contatos antes.",
    );

  let l = await linhaDoAcesso(c, d.contatoId, true);
  const novo = !l;
  const reativado = l?.situacao === "tirado";
  if (!l) {
    const r = await c.query<{ id: string }>(
      `insert into acessos_ao_portal (empresa_id, contato_id, origem, criado_por, ve_tudo_da_organizacao)
       values (empresa_ativa(), $1, 'convite', $2, $3) returning id`,
      [d.contatoId, d.pessoaId, d.veTudoDaOrganizacao ?? false],
    );
    l = await linhaDoAcesso(c, d.contatoId);
    if (!l || l.id !== r.rows[0]?.id) throw new Error("acesso ao portal não gravado");
  } else {
    if (l.situacao === "ativo" && (await codigosRecentes(c, l.id)) >= CODIGOS_DO_PORTAL_A_CADA_15_MINUTOS)
      throw new RecusaDoPortal("Já mandamos convites demais para este contato. Espere alguns minutos.");
    await c.query(
      `update acessos_ao_portal set situacao = 'ativo', tirado_em = null, tirado_por = null,
              ve_tudo_da_organizacao = coalesce($2, ve_tudo_da_organizacao)
        where id = $1 and empresa_id = empresa_ativa()`,
      [l.id, d.veTudoDaOrganizacao ?? null],
    );
  }
  const token = novoToken();
  await c.query(
    `insert into codigos_do_portal (empresa_id, acesso_id, finalidade, meio, destino, segredo_hash, vale_ate, ip, aparelho)
     values (empresa_ativa(), $1, 'convite', 'email', $2, $3, now() + make_interval(hours => $4), $5, $6)`,
    [
      l.id,
      email,
      resumo(token),
      HORAS_DO_CONVITE_DO_PORTAL,
      corta(d.origem.ip, 100),
      corta(d.origem.aparelho, 500),
    ],
  );
  await c.query(
    "update acessos_ao_portal set convidado_em = now() where id = $1 and empresa_id = empresa_ativa()",
    [l.id],
  );
  const empresa = (await nomeDaEmpresa(c)).nome;
  const montado = await montarEmail(c, {
    contatoId: d.contatoId,
    assunto: "seu acesso ao portal",
    titulo: `Seu acesso ao portal de ${empresa}`,
    paragrafos: [
      `${empresa} abriu para você um portal onde você acompanha seus pedidos de atendimento, projetos e faturas.`,
      `O botão abaixo entra direto, sem senha. Ele vale por ${HORAS_DO_CONVITE_DO_PORTAL} horas e funciona uma vez só. Depois, é só pedir um link novo na página do portal com este e-mail.`,
    ],
    botao: { texto: "Entrar no portal", link: linkDeEntrar(d.urlPublica, portal.endereco, token) },
  });
  return { email: { para: email, ...montado }, novo, reativado };
}

export async function mudarAcessoAoPortal(
  c: pg.PoolClient,
  contatoId: string,
  veTudoDaOrganizacao: boolean,
): Promise<AcessoAoPortal | null> {
  const r = await c.query(
    `update acessos_ao_portal set ve_tudo_da_organizacao = $2
      where empresa_id = empresa_ativa() and contato_id = $1 and situacao = 'ativo'`,
    [contatoId, veTudoDaOrganizacao],
  );
  if ((r.rowCount ?? 0) === 0) return null;
  const l = await linhaDoAcesso(c, contatoId);
  return l ? paraAcesso(l) : null;
}

/** Tira o acesso: as sessões caem na hora e os links e códigos que ainda valem param de valer. */
export async function tirarAcessoAoPortal(
  c: pg.PoolClient,
  pessoaId: string,
  contatoId: string,
): Promise<boolean> {
  const r = await c.query<{ id: string }>(
    `update acessos_ao_portal set situacao = 'tirado', tirado_em = now(), tirado_por = $2
      where empresa_id = empresa_ativa() and contato_id = $1 and situacao = 'ativo' returning id`,
    [contatoId, pessoaId],
  );
  const id = r.rows[0]?.id;
  if (!id) return false;
  await c.query(
    `update sessoes_do_portal set encerrada_em = now()
      where empresa_id = empresa_ativa() and acesso_id = $1 and encerrada_em is null`,
    [id],
  );
  await c.query(
    `update codigos_do_portal set vale_ate = least(vale_ate, now())
      where empresa_id = empresa_ativa() and acesso_id = $1 and usado_em is null and vale_ate > now()`,
    [id],
  );
  return true;
}

// --- A página pública ----------------------------------------------------------------------------------------------

export async function portalPublico(c: pg.PoolClient): Promise<PortalPublico> {
  const r = await c.query<{
    nome: string;
    cor: string;
    entrada_por_whatsapp: boolean;
    central_no_ar: boolean;
    tem_logo: boolean;
  }>(
    `select e.nome, ca.cor, p.entrada_por_whatsapp, ca.ligada as central_no_ar,
            exists (select 1 from logos_de_empresa l where l.empresa_id = e.id) as tem_logo
       from empresas e
       join portais_do_cliente p on p.empresa_id = e.id
       join centrais_de_ajuda ca on ca.empresa_id = e.id
      where e.id = empresa_ativa()`,
  );
  const l = r.rows[0];
  return {
    empresa: l?.nome ?? "Empresa",
    cor: l?.cor ?? "#4f46e5",
    temLogo: l?.tem_logo ?? false,
    entradaPorWhatsapp: l?.entrada_por_whatsapp ?? false,
    centralNoAr: l?.central_no_ar ?? false,
  };
}

/** O acesso ativo (de contato ativo) com este e-mail; com mais de um, o de uso mais recente. */
async function acessoPeloEmail(c: pg.PoolClient, email: string) {
  const r = await c.query<{ id: string; contato_id: string }>(
    `select a.id, a.contato_id from acessos_ao_portal a
       join contatos k on k.empresa_id = a.empresa_id and k.id = a.contato_id and k.situacao = 'ativo'
       join identificadores_de_contato i on i.empresa_id = a.empresa_id and i.contato_id = a.contato_id
      where a.empresa_id = empresa_ativa() and a.situacao = 'ativo' and i.tipo = 'email' and i.valor = $1
      order by a.ultimo_acesso_em desc nulls last, a.criado_em desc limit 1`,
    [email],
  );
  return r.rows[0] ?? null;
}

/**
 * Pede o link de entrar por e-mail. Nulo quando não há o que mandar (sem acesso, ou passou do limite): a rota responde
 * igual nos dois casos.
 */
export async function pedirLinkDoPortal(
  c: pg.PoolClient,
  d: { email: string; endereco: string; urlPublica: string; origem: OrigemNoPortal },
): Promise<EmailDoPortal | null> {
  const a = await acessoPeloEmail(c, d.email);
  if (!a) return null;
  if ((await codigosRecentes(c, a.id)) >= CODIGOS_DO_PORTAL_A_CADA_15_MINUTOS) return null;
  const token = novoToken();
  await c.query(
    `insert into codigos_do_portal (empresa_id, acesso_id, finalidade, meio, destino, segredo_hash, vale_ate, ip, aparelho)
     values (empresa_ativa(), $1, 'entrar', 'email', $2, $3, now() + make_interval(mins => $4), $5, $6)`,
    [
      a.id,
      d.email,
      resumo(token),
      MINUTOS_DO_LINK_DO_PORTAL,
      corta(d.origem.ip, 100),
      corta(d.origem.aparelho, 500),
    ],
  );
  const empresa = (await nomeDaEmpresa(c)).nome;
  const montado = await montarEmail(c, {
    contatoId: a.contato_id,
    assunto: "seu link para entrar no portal",
    titulo: "Seu link para entrar no portal",
    paragrafos: [
      `Use o botão abaixo para entrar no portal de ${empresa}. Ele vale por ${MINUTOS_DO_LINK_DO_PORTAL} minutos e funciona uma vez só.`,
      "Se não foi você que pediu, ignore este e-mail: ninguém entra sem este link.",
    ],
    botao: { texto: "Entrar no portal", link: linkDeEntrar(d.urlPublica, d.endereco, token) },
  });
  return { para: d.email, ...montado };
}

/**
 * Pede o código de entrar pelo WhatsApp: vai pela conversa mais recente do contato num WhatsApp conectado da empresa,
 * com o mesmo número. A equipe vê a mensagem com o código escondido. Nulo quando não há o que mandar (a rota responde
 * igual); senão, a mensagem a levar à fila.
 */
export async function pedirCodigoDoPortal(
  c: pg.PoolClient,
  d: { telefone: string; origem: OrigemNoPortal },
): Promise<{ mensagemId: string } | null> {
  const r = await c.query<{ id: string; contato_id: string; conversa_id: string; canal_id: string }>(
    `select a.id, a.contato_id, cv.id as conversa_id, cn.id as canal_id
       from acessos_ao_portal a
       join contatos k on k.empresa_id = a.empresa_id and k.id = a.contato_id and k.situacao = 'ativo'
       join identificadores_de_contato i on i.empresa_id = a.empresa_id and i.contato_id = a.contato_id
       join conversas_com_contatos cv on cv.empresa_id = a.empresa_id and cv.contato_id = a.contato_id
                                     and cv.identificador = i.valor
       join canais_de_contato cn on cn.empresa_id = cv.empresa_id and cn.id = cv.canal_id
      where a.empresa_id = empresa_ativa() and a.situacao = 'ativo' and i.tipo = 'telefone' and i.whatsapp
        and i.valor = $1 and cn.provedor in ('evolution', 'meta') and cn.situacao = 'conectado'
      order by coalesce(cv.ultima_mensagem_em, cv.aberta_em) desc limit 1`,
    [d.telefone],
  );
  const a = r.rows[0];
  if (!a) return null;
  if ((await codigosRecentes(c, a.id)) >= CODIGOS_DO_PORTAL_A_CADA_15_MINUTOS) return null;
  const id = randomUUID();
  const codigo = novoCodigo();
  await c.query(
    `insert into codigos_do_portal (id, empresa_id, acesso_id, finalidade, meio, destino, segredo_hash, vale_ate, ip,
                                    aparelho)
     values ($1, empresa_ativa(), $2, 'entrar', 'whatsapp', $3, $4, now() + make_interval(mins => $5), $6, $7)`,
    [
      id,
      a.id,
      d.telefone,
      resumoDoCodigo(id, codigo),
      MINUTOS_DO_CODIGO_DO_PORTAL,
      corta(d.origem.ip, 100),
      corta(d.origem.aparelho, 500),
    ],
  );
  const empresa = (await nomeDaEmpresa(c)).nome;
  const texto = (c6: string) =>
    `Código para entrar no portal de ${empresa}: ${c6}. Vale por ${MINUTOS_DO_CODIGO_DO_PORTAL} minutos. Se não foi você que pediu, ignore esta mensagem.`;
  const m = await c.query<{ id: string }>(
    `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto,
       texto_para_o_contato, entrega)
     values (empresa_ativa(), $1, $2, 'saiu', 'sistema', 'texto', $3, $4, 'pendente') returning id`,
    [a.conversa_id, a.canal_id, texto("******"), texto(codigo)],
  );
  return { mensagemId: m.rows[0]?.id as string };
}

const iguais = (a: string, b: string) => {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && timingSafeEqual(x, y);
};

const LINK_QUE_NAO_VALE = "Este link venceu ou já foi usado. Peça um link novo nesta página.";
const CODIGO_ERRADO = "Código errado ou vencido. Confira ou peça um código novo.";

/**
 * Entra no portal com o link do e-mail ou com o código do WhatsApp: o link ou o código passa a valer como usado, e
 * nasce a sessão. Devolve o cookie (só aqui ele existe inteiro) ou o motivo da recusa.
 */
export async function entrarNoPortal(
  c: pg.PoolClient,
  pedido: { token: string } | { telefone: string; codigo: string },
  origem: OrigemNoPortal,
): Promise<{ token: string; acessoId: string; contatoId: string } | { erro: string }> {
  let acessoId: string;
  if ("token" in pedido) {
    const r = await c.query<{ id: string; acesso_id: string }>(
      `update codigos_do_portal cp set usado_em = now()
         from acessos_ao_portal a
        where cp.empresa_id = empresa_ativa() and cp.segredo_hash = $1 and cp.finalidade in ('convite', 'entrar')
          and cp.meio = 'email' and cp.usado_em is null and cp.vale_ate > now()
          and a.empresa_id = cp.empresa_id and a.id = cp.acesso_id and a.situacao = 'ativo'
        returning cp.id, cp.acesso_id`,
      [resumo(pedido.token)],
    );
    const l = r.rows[0];
    if (!l) return { erro: LINK_QUE_NAO_VALE };
    acessoId = l.acesso_id;
  } else {
    const r = await c.query<{ id: string; acesso_id: string; segredo_hash: string }>(
      `select cp.id, cp.acesso_id, cp.segredo_hash from codigos_do_portal cp
         join acessos_ao_portal a on a.empresa_id = cp.empresa_id and a.id = cp.acesso_id and a.situacao = 'ativo'
        where cp.empresa_id = empresa_ativa() and cp.finalidade = 'entrar' and cp.meio = 'whatsapp'
          and cp.destino = $1 and cp.usado_em is null and cp.vale_ate > now() and cp.tentativas < $2
        order by cp.criado_em desc limit 1 for update of cp`,
      [pedido.telefone, TENTATIVAS_DO_CODIGO_DO_PORTAL],
    );
    const l = r.rows[0];
    if (!l) return { erro: CODIGO_ERRADO };
    if (!iguais(l.segredo_hash, resumoDoCodigo(l.id, pedido.codigo))) {
      await c.query(
        "update codigos_do_portal set tentativas = tentativas + 1 where id = $1 and empresa_id = empresa_ativa()",
        [l.id],
      );
      return { erro: CODIGO_ERRADO };
    }
    await c.query(
      "update codigos_do_portal set usado_em = now() where id = $1 and empresa_id = empresa_ativa()",
      [l.id],
    );
    acessoId = l.acesso_id;
  }
  const a = await c.query<{ contato_id: string; situacao: string }>(
    `select a.contato_id, k.situacao from acessos_ao_portal a
       join contatos k on k.empresa_id = a.empresa_id and k.id = a.contato_id
      where a.empresa_id = empresa_ativa() and a.id = $1`,
    [acessoId],
  );
  const contato = a.rows[0];
  if (!contato || contato.situacao !== "ativo") return { erro: LINK_QUE_NAO_VALE };
  const token = novoToken();
  await c.query(
    `insert into sessoes_do_portal (empresa_id, acesso_id, token_hash, expira_em, ip, aparelho)
     values (empresa_ativa(), $1, $2, now() + make_interval(days => $3), $4, $5)`,
    [
      acessoId,
      resumo(token),
      DIAS_MAXIMOS_DA_SESSAO_DO_PORTAL,
      corta(origem.ip, 100),
      corta(origem.aparelho, 500),
    ],
  );
  await c.query(
    "update acessos_ao_portal set ultimo_acesso_em = now() where id = $1 and empresa_id = empresa_ativa()",
    [acessoId],
  );
  return { token, acessoId, contatoId: contato.contato_id };
}

/**
 * O cliente da sessão: só com a sessão aberta, dentro dos prazos (7 dias sem uso, 30 no máximo), o acesso ativo e o
 * contato ativo. O último uso é gravado no máximo a cada 5 minutos.
 */
export async function clienteDaSessao(c: pg.PoolClient, token: string): Promise<ClienteDaSessao | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const r = await c.query<{
    id: string;
    acesso_id: string;
    contato_id: string;
    ve_tudo_da_organizacao: boolean;
    ultimo_uso_em: Date;
  }>(
    `select s.id, s.acesso_id, a.contato_id, a.ve_tudo_da_organizacao, s.ultimo_uso_em
       from sessoes_do_portal s
       join acessos_ao_portal a on a.empresa_id = s.empresa_id and a.id = s.acesso_id and a.situacao = 'ativo'
       join contatos k on k.empresa_id = a.empresa_id and k.id = a.contato_id and k.situacao = 'ativo'
      where s.empresa_id = empresa_ativa() and s.token_hash = $1 and s.encerrada_em is null
        and s.expira_em > now() and s.ultimo_uso_em > now() - make_interval(days => $2)`,
    [resumo(token), DIAS_SEM_USO_DA_SESSAO_DO_PORTAL],
  );
  const l = r.rows[0];
  if (!l) return null;
  if (Date.now() - l.ultimo_uso_em.getTime() > 5 * 60_000) {
    await c.query(
      "update sessoes_do_portal set ultimo_uso_em = now() where id = $1 and empresa_id = empresa_ativa()",
      [l.id],
    );
    await c.query(
      "update acessos_ao_portal set ultimo_acesso_em = now() where id = $1 and empresa_id = empresa_ativa()",
      [l.acesso_id],
    );
  }
  return {
    sessaoId: l.id,
    acessoId: l.acesso_id,
    contatoId: l.contato_id,
    veTudoDaOrganizacao: l.ve_tudo_da_organizacao,
  };
}

/**
 * O que o cliente alcança (decisão D): o contato dele e, com "vê tudo da organização", as organizações ativas em que
 * está na ficha. As telas do portal (M11-08 em diante) filtram por aqui, na consulta.
 */
export async function alcanceDoCliente(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
): Promise<{ contatoId: string; organizacoes: string[] }> {
  if (!cliente.veTudoDaOrganizacao) return { contatoId: cliente.contatoId, organizacoes: [] };
  const r = await c.query<{ id: string }>(
    `select o.id from contatos_em_organizacoes co
       join contatos o on o.empresa_id = co.empresa_id and o.id = co.organizacao_id and o.situacao = 'ativo'
      where co.empresa_id = empresa_ativa() and co.pessoa_id = $1 order by co.ordem`,
    [cliente.contatoId],
  );
  return { contatoId: cliente.contatoId, organizacoes: r.rows.map((l) => l.id) };
}

export async function clienteNoPortal(c: pg.PoolClient, cliente: ClienteDaSessao): Promise<ClienteNoPortal> {
  const k = await c.query<{ nome: string }>(
    "select nome from contatos where empresa_id = empresa_ativa() and id = $1",
    [cliente.contatoId],
  );
  const orgs = await c.query<{ id: string; nome: string }>(
    `select o.id, o.nome from contatos_em_organizacoes co
       join contatos o on o.empresa_id = co.empresa_id and o.id = co.organizacao_id and o.situacao = 'ativo'
      where co.empresa_id = empresa_ativa() and co.pessoa_id = $1 order by co.ordem`,
    [cliente.contatoId],
  );
  return {
    nome: k.rows[0]?.nome ?? "",
    email: await emailPrincipal(c, cliente.contatoId),
    empresa: (await nomeDaEmpresa(c)).nome,
    veTudoDaOrganizacao: cliente.veTudoDaOrganizacao,
    organizacoes: orgs.rows,
  };
}

/** Sai: esta sessão, ou (todas) as sessões abertas do acesso, em todos os aparelhos. */
export async function sairDoPortal(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  todas: boolean,
): Promise<number> {
  const r = await c.query(
    todas
      ? `update sessoes_do_portal set encerrada_em = now()
          where empresa_id = empresa_ativa() and acesso_id = $1 and encerrada_em is null`
      : `update sessoes_do_portal set encerrada_em = now()
          where empresa_id = empresa_ativa() and id = $1 and encerrada_em is null`,
    [todas ? cliente.acessoId : cliente.sessaoId],
  );
  return r.rowCount ?? 0;
}

// --- Ação sensível: trocar o e-mail --------------------------------------------------------------------------------

/** O e-mail que já entra em outro cliente (ou que é de outro contato com acesso) não serve. */
async function emailDeOutro(c: pg.PoolClient, contatoId: string, email: string): Promise<boolean> {
  const r = await c.query(
    `select 1 from acessos_ao_portal a
       join identificadores_de_contato i on i.empresa_id = a.empresa_id and i.contato_id = a.contato_id
      where a.empresa_id = empresa_ativa() and a.situacao = 'ativo' and a.contato_id <> $1
        and i.tipo = 'email' and i.valor = $2 limit 1`,
    [contatoId, email],
  );
  return (r.rowCount ?? 0) > 0;
}

/** Pede a troca do e-mail: o código vai para o e-mail novo (prova que é dele). */
export async function pedirTrocaDeEmail(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  email: string,
  origem: OrigemNoPortal,
): Promise<EmailDoPortal> {
  if (email === (await emailPrincipal(c, cliente.contatoId)))
    throw new RecusaDoPortal("Este já é o seu e-mail.");
  if (await emailDeOutro(c, cliente.contatoId, email))
    throw new RecusaDoPortal("Não dá para usar este e-mail aqui. Fale com a equipe.");
  if ((await codigosRecentes(c, cliente.acessoId)) >= CODIGOS_DO_PORTAL_A_CADA_15_MINUTOS)
    throw new RecusaDoPortal("Já mandamos códigos demais. Espere alguns minutos e peça de novo.");
  const id = randomUUID();
  const codigo = novoCodigo();
  await c.query(
    `insert into codigos_do_portal (id, empresa_id, acesso_id, finalidade, meio, destino, segredo_hash, dado, sessao_id,
                                    vale_ate, ip, aparelho)
     values ($1, empresa_ativa(), $2, 'trocar_email', 'email', $3, $4, $3, $5, now() + make_interval(mins => $6), $7, $8)`,
    [
      id,
      cliente.acessoId,
      email,
      resumoDoCodigo(id, codigo),
      cliente.sessaoId,
      MINUTOS_DO_CODIGO_DO_PORTAL,
      corta(origem.ip, 100),
      corta(origem.aparelho, 500),
    ],
  );
  const montado = await montarEmail(c, {
    contatoId: cliente.contatoId,
    assunto: "código para confirmar seu e-mail",
    titulo: `Seu código: ${codigo}`,
    paragrafos: [
      `Digite este código no portal para confirmar o seu e-mail novo. Ele vale por ${MINUTOS_DO_CODIGO_DO_PORTAL} minutos.`,
      "Se não foi você que pediu, ignore este e-mail: nada muda sem o código.",
    ],
  });
  return { para: email, ...montado };
}

/**
 * Confirma a troca com o código: o e-mail novo vira o principal (no lugar do antigo) e as outras sessões do cliente
 * caem (ele continua neste aparelho).
 */
export async function confirmarTrocaDeEmail(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  codigo: string,
): Promise<{ email: string } | { erro: string }> {
  const r = await c.query<{ id: string; segredo_hash: string; dado: string }>(
    `select id, segredo_hash, dado from codigos_do_portal
      where empresa_id = empresa_ativa() and sessao_id = $1 and finalidade = 'trocar_email' and usado_em is null
        and vale_ate > now() and tentativas < $2
      order by criado_em desc limit 1 for update`,
    [cliente.sessaoId, TENTATIVAS_DO_CODIGO_DO_PORTAL],
  );
  const l = r.rows[0];
  if (!l) return { erro: CODIGO_ERRADO };
  if (!iguais(l.segredo_hash, resumoDoCodigo(l.id, codigo))) {
    await c.query(
      "update codigos_do_portal set tentativas = tentativas + 1 where id = $1 and empresa_id = empresa_ativa()",
      [l.id],
    );
    return { erro: CODIGO_ERRADO };
  }
  if (await emailDeOutro(c, cliente.contatoId, l.dado))
    return { erro: "Não dá para usar este e-mail aqui. Fale com a equipe." };
  await c.query(
    "update codigos_do_portal set usado_em = now() where id = $1 and empresa_id = empresa_ativa()",
    [l.id],
  );
  // O e-mail novo pode já estar na ficha (sem ser o principal): sai a cópia e ele vira o principal.
  const principal = await c.query<{ id: string }>(
    `select id from identificadores_de_contato
      where empresa_id = empresa_ativa() and contato_id = $1 and tipo = 'email'
      order by principal desc, ordem limit 1`,
    [cliente.contatoId],
  );
  await c.query(
    `delete from identificadores_de_contato
      where empresa_id = empresa_ativa() and contato_id = $1 and tipo = 'email' and valor = $2 and id <> $3`,
    [cliente.contatoId, l.dado, principal.rows[0]?.id ?? "00000000-0000-0000-0000-000000000000"],
  );
  if (principal.rows[0])
    await c.query(
      "update identificadores_de_contato set valor = $2, principal = true where id = $1 and empresa_id = empresa_ativa()",
      [principal.rows[0].id, l.dado],
    );
  else
    await c.query(
      `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal, ordem)
       values (empresa_ativa(), $1, 'email', $2, true, 0)`,
      [cliente.contatoId, l.dado],
    );
  await c.query("update contatos set atualizado_em = now() where id = $1 and empresa_id = empresa_ativa()", [
    cliente.contatoId,
  ]);
  await c.query(
    `update sessoes_do_portal set encerrada_em = now()
      where empresa_id = empresa_ativa() and acesso_id = $1 and id <> $2 and encerrada_em is null`,
    [cliente.acessoId, cliente.sessaoId],
  );
  return { email: l.dado };
}

// --- Código de ação sensível (M11-09: aprovar a entrega; M11-10: aceitar a proposta) --------------------------------

/**
 * Manda o código de uma ação sensível ao e-mail principal do cliente, preso à sessão e ao que ele vai confirmar (a
 * entrega). Devolve o e-mail pronto (sai depois da transação, pela rota).
 */
export async function pedirCodigoDeAcao(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  d: {
    finalidade: "aprovar_entrega";
    dado: string;
    assunto: string;
    paragrafos: string[];
    origem: OrigemNoPortal;
  },
): Promise<EmailDoPortal> {
  const email = await emailPrincipal(c, cliente.contatoId);
  if (!email) throw new RecusaDoPortal("Você não tem e-mail no cadastro. Fale com a equipe.");
  if ((await codigosRecentes(c, cliente.acessoId)) >= CODIGOS_DO_PORTAL_A_CADA_15_MINUTOS)
    throw new RecusaDoPortal("Já mandamos códigos demais. Espere alguns minutos e peça de novo.");
  const id = randomUUID();
  const codigo = novoCodigo();
  await c.query(
    `insert into codigos_do_portal (id, empresa_id, acesso_id, finalidade, meio, destino, segredo_hash, dado, sessao_id,
                                    vale_ate, ip, aparelho)
     values ($1, empresa_ativa(), $2, $3, 'email', $4, $5, $6, $7, now() + make_interval(mins => $8), $9, $10)`,
    [
      id,
      cliente.acessoId,
      d.finalidade,
      email,
      resumoDoCodigo(id, codigo),
      d.dado,
      cliente.sessaoId,
      MINUTOS_DO_CODIGO_DO_PORTAL,
      corta(d.origem.ip, 100),
      corta(d.origem.aparelho, 500),
    ],
  );
  const montado = await montarEmail(c, {
    contatoId: cliente.contatoId,
    assunto: d.assunto,
    titulo: `Seu código: ${codigo}`,
    paragrafos: [
      ...d.paragrafos,
      `O código vale por ${MINUTOS_DO_CODIGO_DO_PORTAL} minutos. Se não foi você que pediu, ignore este e-mail: nada muda sem o código.`,
    ],
  });
  return { para: email, ...montado };
}

/** Confere o código da ação (na mesma sessão e para o mesmo dado); certo, ele passa a valer como usado. */
export async function confirmarCodigoDeAcao(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  d: { finalidade: "aprovar_entrega"; dado: string; codigo: string },
): Promise<boolean> {
  const r = await c.query<{ id: string; segredo_hash: string }>(
    `select id, segredo_hash from codigos_do_portal
      where empresa_id = empresa_ativa() and sessao_id = $1 and finalidade = $2 and dado = $3 and usado_em is null
        and vale_ate > now() and tentativas < $4
      order by criado_em desc limit 1 for update`,
    [cliente.sessaoId, d.finalidade, d.dado, TENTATIVAS_DO_CODIGO_DO_PORTAL],
  );
  const l = r.rows[0];
  if (!l) return false;
  if (!iguais(l.segredo_hash, resumoDoCodigo(l.id, d.codigo))) {
    await c.query(
      "update codigos_do_portal set tentativas = tentativas + 1 where id = $1 and empresa_id = empresa_ativa()",
      [l.id],
    );
    return false;
  }
  await c.query(
    "update codigos_do_portal set usado_em = now() where id = $1 and empresa_id = empresa_ativa()",
    [l.id],
  );
  return true;
}
