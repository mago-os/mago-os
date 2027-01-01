/**
 * Integrações (M13-01, decisão 0152): conexões da empresa e da pessoa, o token no cofre, a saúde, o trabalho que espera
 * a conexão voltar e os avisos.
 *
 * - O token só é aberto por `usarConexao`, fora de qualquer transação (a chamada ao provedor não segura o banco), e
 *   nunca é devolvido, registrado ou mandado para um agente.
 * - Autorização recusada marca "autorizacao_vencida" e avisa na hora; erro do provedor marca "provedor_fora", e a fila
 *   testa de novo de 15 em 15 minutos (o aviso só depois de 1 hora seguida).
 * - O trabalho que depende de uma conexão caída vai para `esperas_de_conexao` e volta para a fila, na ordem, quando
 *   ela volta.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  type ACOES_INTEGRACOES,
  type Conexao,
  DIAS_ENTRE_AVISOS_DA_CONEXAO_CAIDA,
  type EstadoDaConexao,
  type FormaDeConectar,
  MINUTOS_DO_LOGIN,
  MINUTOS_ENTRE_TESTES,
  MINUTOS_ENTRE_TESTES_COM_O_PROVEDOR_FORA,
  MINUTOS_FORA_ATE_AVISAR,
  type PermissaoDoProvedor,
  type TipoDeConexao,
} from "@mago-os/contratos";
import type pg from "pg";
import { auditar } from "../auditoria/registrar.ts";
import { criarAviso } from "../avisos/index.ts";
import type { Cofre } from "../contas-de-ia/cofre.ts";
import { comEmpresa } from "../empresa.ts";
import {
  type AppDoProvedor,
  type CamadaDoProvedor,
  type ConexaoFeita,
  type Credencial,
  ErroDeAutorizacao,
  ErroDoProvedorFora,
  type Provedores,
  textoDoErro,
} from "./provedores.ts";

type Log = { info(obj: unknown, msg?: string): void; error(obj: unknown, msg?: string): void };
type AcaoDeIntegracao = (typeof ACOES_INTEGRACOES)[number];

/** O que depende de uma conexão (cada tarefa do M13 registra o seu): frases curtas, como "a agenda Trabalho". */
export type Dependentes = (c: pg.PoolClient, conexaoId: string) => Promise<string[]>;

export interface OpcoesDasIntegracoes {
  poolApp: pg.Pool;
  /** Nulo quando a chave mestra do cofre não foi configurada: as integrações ficam desligadas. */
  cofre: Cofre | null;
  provedores: Provedores;
  log: Log;
  /** Devolve à fila dela um trabalho que esperava a conexão voltar. */
  reenviar?: (fila: string, dados: Record<string, unknown>) => Promise<void>;
  dependentes?: Dependentes[];
}

/** A conexão não está funcionando: quem chamou põe o trabalho na espera (ou desiste, se não puder esperar). */
export class ConexaoIndisponivel extends Error {
  readonly conexaoId: string;
  readonly estado: EstadoDaConexao | "nao_encontrada";
  constructor(conexaoId: string, estado: EstadoDaConexao | "nao_encontrada") {
    super(`A conexão ${conexaoId} não está funcionando (${estado}).`);
    this.name = "ConexaoIndisponivel";
    this.conexaoId = conexaoId;
    this.estado = estado;
  }
}

export class ErroDaIntegracao extends Error {
  readonly codigo: string;
  readonly status: number;
  constructor(codigo: string, mensagem: string, status = 400) {
    super(mensagem);
    this.name = "ErroDaIntegracao";
    this.codigo = codigo;
    this.status = status;
  }
}

const rotuloDoSegredo = (conexaoId: string) => `integracoes:${conexaoId}`;
const rotuloDoPkce = (pedidoId: string) => `integracoes-pkce:${pedidoId}`;
const resumo = (texto: string) => createHash("sha256").update(texto).digest("hex");

function cofreOuErro(o: OpcoesDasIntegracoes): Cofre {
  if (!o.cofre)
    throw new ErroDaIntegracao(
      "COFRE_DESLIGADO",
      "As integrações ainda não foram ligadas neste servidor.",
      503,
    );
  return o.cofre;
}

export function camadaOuErro(o: OpcoesDasIntegracoes, provedor: string): CamadaDoProvedor {
  const camada = o.provedores.get(provedor);
  if (!camada) throw new ErroDaIntegracao("PROVEDOR_DESCONHECIDO", "Esse provedor não existe.", 404);
  if (!camada.disponivel)
    throw new ErroDaIntegracao(
      "PROVEDOR_INDISPONIVEL",
      `${camada.nome} ainda não foi configurado neste servidor.`,
      409,
    );
  return camada;
}

// Leitura ------------------------------------------------------------------------------------------------------------

interface LinhaDaConexao {
  id: string;
  provedor: string;
  tipo: TipoDeConexao;
  forma: FormaDeConectar;
  via: "direto";
  conta: string;
  dona_id: string | null;
  dona_nome: string | null;
  responsavel_id: string | null;
  responsavel_nome: string | null;
  conectada_por: string | null;
  conectada_por_nome: string | null;
  permissoes: string[];
  estado: EstadoDaConexao;
  ultimo_erro: string | null;
  conectada_em: Date;
  testada_em: Date | null;
  desligada_em: Date | null;
  esperando: number;
}

const COLUNAS = `c.id, c.provedor, c.tipo, c.forma, c.via, c.conta, c.dona_id, d.nome as dona_nome, c.responsavel_id,
  r.nome as responsavel_nome, c.conectada_por, q.nome as conectada_por_nome, c.permissoes, c.estado, c.ultimo_erro,
  c.conectada_em, c.testada_em, c.desligada_em,
  (select count(*) from esperas_de_conexao e where e.conexao_id = c.id)::int as esperando`;
const JUNCOES = `from conexoes c left join pessoas d on d.id = c.dona_id left join pessoas r on r.id = c.responsavel_id
  left join pessoas q on q.id = c.conectada_por`;

/** Quem olha: a pessoa e se ela cuida de todas as conexões (alcance "tudo" no módulo integracoes). */
export interface QuemOlha {
  pessoaId: string;
  cuidaDeTodas: boolean;
}

function permissoesNaTela(camada: CamadaDoProvedor | undefined, concedidas: string[]) {
  const catalogo = camada?.permissoes ?? [];
  const texto = (id: string) => catalogo.find((p) => p.id === id)?.texto ?? id;
  const permissoes: PermissaoDoProvedor[] = concedidas.map((id) => ({ id, texto: texto(id) }));
  const faltam = catalogo.filter((p) => !concedidas.includes(p.id));
  return { permissoes, faltam };
}

function paraConexao(o: OpcoesDasIntegracoes, l: LinhaDaConexao, quem: QuemOlha): Conexao {
  const pessoa = (id: string | null, nome: string | null) => (id ? { id, nome: nome ?? "" } : null);
  const daPessoa = l.tipo === "pessoa";
  const eDela = daPessoa && l.dona_id === quem.pessoaId;
  return {
    id: l.id,
    provedor: l.provedor,
    tipo: l.tipo,
    forma: l.forma,
    via: l.via,
    conta: l.conta,
    dona: pessoa(l.dona_id, l.dona_nome),
    responsavel: pessoa(l.responsavel_id, l.responsavel_nome),
    conectadaPor: pessoa(l.conectada_por, l.conectada_por_nome),
    ...permissoesNaTela(o.provedores.get(l.provedor), l.permissoes),
    estado: l.estado,
    ultimoErro: l.ultimo_erro,
    conectadaEm: l.conectada_em.toISOString(),
    testadaEm: l.testada_em?.toISOString() ?? null,
    desligadaEm: l.desligada_em?.toISOString() ?? null,
    esperando: l.esperando,
    // Pergunta A: o administrador vê e desliga a conexão de uma pessoa, mas não testa nem reconecta (não usa).
    podeMexer: daPessoa ? eDela : quem.cuidaDeTodas,
    podeDesligar: daPessoa ? eDela || quem.cuidaDeTodas : quem.cuidaDeTodas,
  };
}

/** As conexões que a pessoa vê: só as dela, ou (cuidando de todas) também as da empresa e as das outras pessoas. */
export async function listarConexoes(
  o: OpcoesDasIntegracoes,
  c: pg.PoolClient,
  quem: QuemOlha,
  so: "minhas" | "todas",
): Promise<Conexao[]> {
  const filtro =
    so === "minhas" || !quem.cuidaDeTodas
      ? "and c.tipo = 'pessoa' and c.dona_id = $1"
      : "and $1::uuid is not null";
  const r = await c.query<LinhaDaConexao>(
    `select ${COLUNAS} ${JUNCOES}
      where c.empresa_id = empresa_ativa() and c.estado <> 'desligada' ${filtro}
      order by c.tipo, c.provedor, lower(c.conta)`,
    [quem.pessoaId],
  );
  return r.rows.map((l) => paraConexao(o, l, quem));
}

export async function buscarConexao(
  o: OpcoesDasIntegracoes,
  c: pg.PoolClient,
  id: string,
  quem: QuemOlha,
): Promise<Conexao | null> {
  const r = await c.query<LinhaDaConexao>(
    `select ${COLUNAS} ${JUNCOES} where c.id = $1 and c.empresa_id = empresa_ativa()`,
    [id],
  );
  const l = r.rows[0];
  if (!l) return null;
  // A conexão de outra pessoa só aparece para quem cuida de todas (o banco também barra quem não é administrador).
  if (l.tipo === "pessoa" && l.dona_id !== quem.pessoaId && !quem.cuidaDeTodas) return null;
  if (l.tipo === "empresa" && !quem.cuidaDeTodas) return null;
  return paraConexao(o, l, quem);
}

// Conectar -----------------------------------------------------------------------------------------------------------

export interface PedidoDeLogin {
  pessoaId: string;
  tipo: TipoDeConexao;
  /** Reconectar: a conexão que volta a funcionar (o que esperava continua). */
  conexaoId?: string;
  /** O endereço de retorno deste ambiente (ex.: https://app.osmago.com/api/integracoes/retorno). */
  retorno: string;
}

/** Abre o login na página do provedor: guarda o pedido (state e PKCE) e devolve o endereço a abrir. */
export async function iniciarLogin(
  o: OpcoesDasIntegracoes,
  c: pg.PoolClient,
  empresaId: string,
  camada: CamadaDoProvedor,
  p: PedidoDeLogin,
): Promise<string> {
  const cofre = cofreOuErro(o);
  if (!camada.enderecoDeLogin || !camada.trocarCodigo || !camada.formas.includes("login"))
    throw new ErroDaIntegracao("FORMA_INVALIDA", `${camada.nome} não conecta pelo login.`);
  const estado = randomBytes(32).toString("base64url");
  const verificador = randomBytes(48).toString("base64url");
  const desafio = createHash("sha256").update(verificador).digest("base64url");
  const id = (await c.query<{ id: string }>("select uuidv7() as id")).rows[0]?.id as string;
  await c.query(
    `insert into pedidos_de_conexao (id, empresa_id, pessoa_id, provedor, tipo, conexao_id, resumo_do_estado,
       verificador_cifrado, vence_em)
     values ($1, empresa_ativa(), $2, $3, $4, $5, $6, $7, now() + make_interval(mins => $8))`,
    [
      id,
      p.pessoaId,
      camada.id,
      p.tipo,
      p.conexaoId ?? null,
      resumo(estado),
      await cofre.guardarSegredo(c, empresaId, rotuloDoPkce(id), verificador),
      MINUTOS_DO_LOGIN,
    ],
  );
  const app = camada.appDaEmpresa ? await appDoProvedor(o, c, empresaId, camada) : undefined;
  return camada.enderecoDeLogin({ estado, desafio, retorno: p.retorno, ...(app ? { app } : {}) });
}

const rotuloDoApp = (provedor: string) => `integracoes-app:${provedor}`;

/**
 * O app da própria empresa num provedor (M13-06: o app interno do Google Workspace). Sem ele guardado, o login não
 * começa: o administrador segue o passo a passo e guarda o ID e o segredo antes.
 */
export async function appDoProvedor(
  o: OpcoesDasIntegracoes,
  c: pg.PoolClient,
  empresaId: string,
  camada: CamadaDoProvedor,
): Promise<AppDoProvedor> {
  const cofre = cofreOuErro(o);
  const r = await c.query<{ cliente_id: string; segredo_cifrado: Buffer }>(
    "select cliente_id, segredo_cifrado from apps_das_integracoes where empresa_id = empresa_ativa() and provedor = $1",
    [camada.id],
  );
  const l = r.rows[0];
  if (!l)
    throw new ErroDaIntegracao(
      "APP_NAO_GUARDADO",
      `Antes de conectar, guarde o app da empresa para ${camada.nome} (o passo a passo está na tela).`,
      409,
    );
  return {
    id: l.cliente_id,
    segredo: await cofre.abrirSegredo(c, empresaId, rotuloDoApp(camada.id), l.segredo_cifrado),
  };
}

/** Guarda (ou troca) o app da empresa num provedor. O segredo vai cifrado para o cofre e nunca volta. */
export async function guardarAppDoProvedor(
  o: OpcoesDasIntegracoes,
  c: pg.PoolClient,
  empresaId: string,
  d: { provedor: string; clienteId: string; segredo: string; pessoaId: string },
): Promise<void> {
  const cofre = cofreOuErro(o);
  const cifrado = await cofre.guardarSegredo(c, empresaId, rotuloDoApp(d.provedor), d.segredo);
  await c.query(
    `insert into apps_das_integracoes (empresa_id, provedor, cliente_id, segredo_cifrado, guardado_por)
     values (empresa_ativa(), $1, $2, $3, $4)
     on conflict (empresa_id, provedor) do update set cliente_id = excluded.cliente_id,
        segredo_cifrado = excluded.segredo_cifrado, guardado_por = excluded.guardado_por, guardado_em = now()`,
    [d.provedor, d.clienteId, cifrado, d.pessoaId],
  );
}

/** O app guardado, como a tela mostra (o ID e quando; nunca o segredo). */
export async function appGuardado(
  c: pg.PoolClient,
  provedor: string,
): Promise<{ clienteId: string; guardadoEm: string } | null> {
  const r = await c.query<{ cliente_id: string; guardado_em: Date }>(
    "select cliente_id, guardado_em from apps_das_integracoes where empresa_id = empresa_ativa() and provedor = $1",
    [provedor],
  );
  const l = r.rows[0];
  return l ? { clienteId: l.cliente_id, guardadoEm: l.guardado_em.toISOString() } : null;
}

interface PedidoAberto {
  id: string;
  provedor: string;
  tipo: TipoDeConexao;
  conexao_id: string | null;
  verificador: string;
}

/** Pega o pedido do login pelo state (uso único: sai do banco aqui) e abre o verificador do PKCE. */
export async function pegarPedidoDoLogin(
  o: OpcoesDasIntegracoes,
  c: pg.PoolClient,
  empresaId: string,
  pessoaId: string,
  estado: string,
): Promise<PedidoAberto> {
  const cofre = cofreOuErro(o);
  const r = await c.query<{
    id: string;
    provedor: string;
    tipo: TipoDeConexao;
    conexao_id: string | null;
    verificador_cifrado: Buffer;
    vencido: boolean;
  }>(
    `delete from pedidos_de_conexao where resumo_do_estado = $1 and empresa_id = empresa_ativa() and pessoa_id = $2
     returning id, provedor, tipo, conexao_id, verificador_cifrado, vence_em < now() as vencido`,
    [resumo(estado), pessoaId],
  );
  const p = r.rows[0];
  if (!p || p.vencido)
    throw new ErroDaIntegracao("LOGIN_VENCIDO", "O login demorou demais ou já foi usado. Tente de novo.");
  return {
    id: p.id,
    provedor: p.provedor,
    tipo: p.tipo,
    conexao_id: p.conexao_id,
    verificador: await cofre.abrirSegredo(c, empresaId, rotuloDoPkce(p.id), p.verificador_cifrado),
  };
}

export interface ResultadoDeConectar {
  conexaoId: string;
  tipo: TipoDeConexao;
  reconectou: boolean;
}

/**
 * Grava a conexão feita (nova ou reconectada). Reconectar exige a mesma conta; a mesma conta conectada de novo
 * reaproveita a conexão que já existe, e o que esperava continua.
 */
export async function gravarConexao(
  o: OpcoesDasIntegracoes,
  c: pg.PoolClient,
  empresaId: string,
  d: {
    pessoaId: string;
    camada: CamadaDoProvedor;
    tipo: TipoDeConexao;
    forma: FormaDeConectar;
    conexaoId: string | null;
    feita: ConexaoFeita;
  },
): Promise<ResultadoDeConectar> {
  const cofre = cofreOuErro(o);
  const conta = d.feita.conta.trim().slice(0, 320);
  const dona = d.tipo === "pessoa" ? d.pessoaId : null;
  let existente: { id: string; conta: string } | undefined;
  if (d.conexaoId) {
    const r = await c.query<{ id: string; conta: string }>(
      `select id, conta from conexoes where id = $1 and empresa_id = empresa_ativa() and estado <> 'desligada'
          and provedor = $2 for update`,
      [d.conexaoId, d.camada.id],
    );
    existente = r.rows[0];
    if (!existente)
      throw new ErroDaIntegracao("CONEXAO_NAO_ENCONTRADA", "Essa conexão não existe mais.", 404);
    if (existente.conta.toLowerCase() !== conta.toLowerCase())
      throw new ErroDaIntegracao(
        "CONTA_DIFERENTE",
        `Entre com a mesma conta da conexão (${existente.conta}). Para outra conta, conecte uma nova.`,
        409,
      );
  } else {
    const r = await c.query<{ id: string; conta: string }>(
      `select id, conta from conexoes where empresa_id = empresa_ativa() and provedor = $1 and tipo = $2
          and dona_id is not distinct from $3 and lower(conta) = lower($4) and estado <> 'desligada' for update`,
      [d.camada.id, d.tipo, dona, conta],
    );
    existente = r.rows[0];
  }
  const id =
    existente?.id ?? ((await c.query<{ id: string }>("select uuidv7() as id")).rows[0]?.id as string);
  const cifrado = await cofre.guardarSegredo(
    c,
    empresaId,
    rotuloDoSegredo(id),
    JSON.stringify(d.feita.credencial),
  );
  const permissoes = [...new Set(d.feita.permissoes)].slice(0, 20);
  if (existente) {
    await c.query(
      `update conexoes set segredo_cifrado = $2, permissoes = $3, forma = $4, configuracao = $5, estado = 'funcionando',
              ultimo_erro = null, falhas_seguidas = 0, fora_desde = null, avisada_em = null, saida_de = null,
              testada_em = now(), proximo_teste_em = now() + make_interval(mins => $6), atualizada_em = now()
        where id = $1`,
      [id, cifrado, permissoes, d.forma, JSON.stringify(d.feita.configuracao ?? {}), MINUTOS_ENTRE_TESTES],
    );
  } else {
    await c.query(
      `insert into conexoes (id, empresa_id, provedor, tipo, dona_id, responsavel_id, conectada_por, forma, conta,
         permissoes, configuracao, segredo_cifrado, testada_em, proximo_teste_em)
       values ($1, empresa_ativa(), $2, $3, $4, $5, $5, $6, $7, $8, $9, $10, now(), now() + make_interval(mins => $11))`,
      [
        id,
        d.camada.id,
        d.tipo,
        dona,
        d.pessoaId,
        d.forma,
        conta,
        permissoes,
        JSON.stringify(d.feita.configuracao ?? {}),
        cifrado,
        MINUTOS_ENTRE_TESTES,
      ],
    );
  }
  return { conexaoId: id, tipo: d.tipo, reconectou: existente !== undefined };
}

// Usar ---------------------------------------------------------------------------------------------------------------

interface ConexaoParaUsar {
  provedor: string;
  estado: EstadoDaConexao;
  segredo_cifrado: Buffer | null;
}

/** Marca a saúde depois de um uso ou teste. Devolve o estado novo. */
async function marcarSaude(
  o: OpcoesDasIntegracoes,
  empresaId: string,
  conexaoId: string,
  erro: unknown | null,
): Promise<EstadoDaConexao | null> {
  const estado: EstadoDaConexao =
    erro === null
      ? "funcionando"
      : erro instanceof ErroDeAutorizacao
        ? "autorizacao_vencida"
        : "provedor_fora";
  const caiu = await comEmpresa(o.poolApp, empresaId, async (c) => {
    const r = await c.query<{ antes: EstadoDaConexao }>(
      `update conexoes n set estado = $2, ultimo_erro = $3, testada_em = now(), atualizada_em = now(),
              falhas_seguidas = case when $2 = 'funcionando' then 0 else n.falhas_seguidas + 1 end,
              fora_desde = case when $2 = 'funcionando' then null else coalesce(n.fora_desde, now()) end,
              avisada_em = case when $2 = 'funcionando' then null else n.avisada_em end,
              proximo_teste_em = case
                when $2 = 'funcionando' then now() + make_interval(mins => $4)
                when $2 = 'provedor_fora' then now() + make_interval(mins => $5)
                else null end
         from conexoes a
        where n.id = $1 and a.id = n.id and n.empresa_id = empresa_ativa() and n.estado in
              ('funcionando', 'autorizacao_vencida', 'provedor_fora')
        returning a.estado as antes`,
      [
        conexaoId,
        estado,
        erro === null ? null : textoDoErro(erro),
        MINUTOS_ENTRE_TESTES,
        MINUTOS_ENTRE_TESTES_COM_O_PROVEDOR_FORA,
      ],
    );
    const antes = r.rows[0]?.antes;
    if (!antes) return null;
    // Autorização vencida avisa na hora (pergunta D); o provedor fora espera 1 hora (cuidarDasIntegracoes).
    if (estado === "autorizacao_vencida" && antes !== "autorizacao_vencida")
      await avisarQueCaiu(c, conexaoId);
    return antes;
  });
  if (caiu && caiu !== estado && estado !== "funcionando")
    await registrarDoSistema(o, empresaId, "integracao.caiu", conexaoId, { estado });
  return caiu === null ? null : estado;
}

/**
 * Usa a conexão: abre a credencial (renovando se preciso) fora de transação, chama `uso` e marca a saúde. Lança
 * ConexaoIndisponivel quando ela não está funcionando ou caiu agora, para quem chamou pôr o trabalho na espera.
 */
export async function usarConexao<T>(
  o: OpcoesDasIntegracoes,
  empresaId: string,
  conexaoId: string,
  uso: (credencial: Credencial, camada: CamadaDoProvedor) => Promise<T>,
): Promise<T> {
  const cofre = cofreOuErro(o);
  const aberta = await comEmpresa(o.poolApp, empresaId, async (c) => {
    const r = await c.query<ConexaoParaUsar>(
      "select provedor, estado, segredo_cifrado from conexoes where id = $1 and empresa_id = empresa_ativa()",
      [conexaoId],
    );
    const l = r.rows[0];
    if (!l) throw new ConexaoIndisponivel(conexaoId, "nao_encontrada");
    if (l.estado !== "funcionando" || !l.segredo_cifrado) throw new ConexaoIndisponivel(conexaoId, l.estado);
    const camada = o.provedores.get(l.provedor);
    if (!camada) throw new ConexaoIndisponivel(conexaoId, "nao_encontrada");
    const texto = await cofre.abrirSegredo(c, empresaId, rotuloDoSegredo(conexaoId), l.segredo_cifrado);
    return { camada, credencial: JSON.parse(texto) as Credencial };
  });
  let credencial = aberta.credencial;
  try {
    const renovada = await aberta.camada.renovar?.(credencial);
    if (renovada) {
      credencial = renovada;
      await comEmpresa(o.poolApp, empresaId, async (c) =>
        c.query("update conexoes set segredo_cifrado = $2, atualizada_em = now() where id = $1", [
          conexaoId,
          await cofre.guardarSegredo(c, empresaId, rotuloDoSegredo(conexaoId), JSON.stringify(renovada)),
        ]),
      );
    }
    const resultado = await uso(credencial, aberta.camada);
    await marcarSaude(o, empresaId, conexaoId, null);
    return resultado;
  } catch (erro) {
    if (erro instanceof ErroDeAutorizacao || erro instanceof ErroDoProvedorFora) {
      const estado = await marcarSaude(o, empresaId, conexaoId, erro);
      throw new ConexaoIndisponivel(conexaoId, estado ?? "nao_encontrada");
    }
    throw erro;
  }
}

/** Põe o trabalho na espera da conexão (só ids nos dados). Volta para a fila quando ela voltar. */
export async function esperarConexao(
  c: pg.PoolClient,
  conexaoId: string,
  fila: string,
  dados: Record<string, unknown>,
): Promise<void> {
  await c.query(
    "insert into esperas_de_conexao (empresa_id, conexao_id, fila, dados) values (empresa_ativa(), $1, $2, $3)",
    [conexaoId, fila, JSON.stringify(dados)],
  );
}

/** Usa a conexão ou, se ela não estiver funcionando, deixa o trabalho esperando. Devolve undefined quando esperou. */
export async function usarOuEsperar<T>(
  o: OpcoesDasIntegracoes,
  empresaId: string,
  conexaoId: string,
  espera: { fila: string; dados: Record<string, unknown> },
  uso: (credencial: Credencial, camada: CamadaDoProvedor) => Promise<T>,
): Promise<T | undefined> {
  try {
    return await usarConexao(o, empresaId, conexaoId, uso);
  } catch (erro) {
    if (
      !(erro instanceof ConexaoIndisponivel) ||
      erro.estado === "nao_encontrada" ||
      erro.estado === "desligada"
    )
      throw erro;
    await comEmpresa(o.poolApp, empresaId, (c) => esperarConexao(c, conexaoId, espera.fila, espera.dados));
    return undefined;
  }
}

/** Testa a conexão agora (o botão Testar e a fila). Devolve o estado depois do teste. */
export async function testarConexao(
  o: OpcoesDasIntegracoes,
  empresaId: string,
  conexaoId: string,
): Promise<EstadoDaConexao> {
  const cofre = cofreOuErro(o);
  const aberta = await comEmpresa(o.poolApp, empresaId, async (c) => {
    const r = await c.query<ConexaoParaUsar>(
      "select provedor, estado, segredo_cifrado from conexoes where id = $1 and empresa_id = empresa_ativa()",
      [conexaoId],
    );
    const l = r.rows[0];
    if (!l || !l.segredo_cifrado || l.estado === "parada" || l.estado === "desligada") return null;
    const camada = o.provedores.get(l.provedor);
    if (!camada) return null;
    const texto = await cofre.abrirSegredo(c, empresaId, rotuloDoSegredo(conexaoId), l.segredo_cifrado);
    return { camada, credencial: JSON.parse(texto) as Credencial, estado: l.estado };
  });
  if (!aberta) throw new ConexaoIndisponivel(conexaoId, "nao_encontrada");
  // Autorização vencida só volta reconectando: o teste não insiste no token recusado.
  if (aberta.estado === "autorizacao_vencida") return "autorizacao_vencida";
  let erro: unknown = null;
  try {
    const renovada = await aberta.camada.renovar?.(aberta.credencial);
    if (renovada)
      await comEmpresa(o.poolApp, empresaId, async (c) =>
        c.query("update conexoes set segredo_cifrado = $2, atualizada_em = now() where id = $1", [
          conexaoId,
          await cofre.guardarSegredo(c, empresaId, rotuloDoSegredo(conexaoId), JSON.stringify(renovada)),
        ]),
      );
    await aberta.camada.testar(renovada ?? aberta.credencial);
  } catch (e) {
    erro =
      e instanceof ErroDeAutorizacao ? e : e instanceof ErroDoProvedorFora ? e : new ErroDoProvedorFora();
  }
  return (await marcarSaude(o, empresaId, conexaoId, erro)) ?? aberta.estado;
}

// Desligar -----------------------------------------------------------------------------------------------------------

/**
 * Desliga a conexão: apaga o segredo na hora e cancela a autorização no provedor quando ele permite. O cancelamento
 * acontece depois do commit; se falhar, a conexão fica desligada do mesmo jeito e a resposta diz para tirar o acesso
 * pela conta.
 */
export async function desligarConexao(
  o: OpcoesDasIntegracoes,
  c: pg.PoolClient,
  empresaId: string,
  conexaoId: string,
  pessoaId: string,
): Promise<{ cancelar: () => Promise<boolean>; provedor: string; conta: string } | null> {
  const cofre = cofreOuErro(o);
  const r = await c.query<{ provedor: string; conta: string; segredo_cifrado: Buffer | null }>(
    `select provedor, conta, segredo_cifrado from conexoes
      where id = $1 and empresa_id = empresa_ativa() and estado <> 'desligada' for update`,
    [conexaoId],
  );
  const l = r.rows[0];
  if (!l) return null;
  const credencial = l.segredo_cifrado
    ? (JSON.parse(
        await cofre.abrirSegredo(c, empresaId, rotuloDoSegredo(conexaoId), l.segredo_cifrado),
      ) as Credencial)
    : null;
  await c.query(
    `update conexoes set estado = 'desligada', segredo_cifrado = null, ultimo_erro = null, proximo_teste_em = null,
            saida_de = null, desligada_em = now(), desligada_por = $2, atualizada_em = now()
      where id = $1`,
    [conexaoId, pessoaId],
  );
  await c.query("delete from esperas_de_conexao where conexao_id = $1", [conexaoId]);
  const camada = o.provedores.get(l.provedor);
  return {
    provedor: l.provedor,
    conta: l.conta,
    cancelar: () => cancelarNoProvedor(o, camada, credencial, conexaoId),
  };
}

async function cancelarNoProvedor(
  o: OpcoesDasIntegracoes,
  camada: CamadaDoProvedor | undefined,
  credencial: Credencial | null,
  conexaoId: string,
): Promise<boolean> {
  if (!camada?.revogar || !credencial) return false;
  try {
    await camada.revogar(credencial);
    return true;
  } catch (erro) {
    o.log.error({ conexaoId, erro: textoDoErro(erro) }, "Integrações: o cancelamento no provedor falhou");
    return false;
  }
}

/** Troca o responsável de uma conexão da empresa (só para quem está ativo na empresa). */
export async function trocarResponsavel(
  c: pg.PoolClient,
  conexaoId: string,
  pessoaId: string,
): Promise<boolean> {
  const r = await c.query(
    `update conexoes set responsavel_id = $2, atualizada_em = now()
      where id = $1 and empresa_id = empresa_ativa() and tipo = 'empresa' and estado <> 'desligada'
        and exists (select 1 from vinculos v where v.empresa_id = empresa_ativa() and v.pessoa_id = $2
                      and v.situacao = 'ativo')`,
    [conexaoId, pessoaId],
  );
  return (r.rowCount ?? 0) > 0;
}

// Avisos -------------------------------------------------------------------------------------------------------------

const NOMES_DOS_ESTADOS: Record<EstadoDaConexao, string> = {
  funcionando: "funcionando",
  autorizacao_vencida: "a autorização venceu",
  provedor_fora: "o provedor está fora do ar",
  parada: "parada",
  desligada: "desligada",
};

/** Quem recebe o aviso da conexão: o responsável ativo ou, sem ele, os administradores (regra 13). */
async function quemRecebe(c: pg.PoolClient, responsavelId: string | null): Promise<string[]> {
  if (responsavelId) {
    const r = await c.query(
      "select 1 from vinculos where empresa_id = empresa_ativa() and pessoa_id = $1 and situacao = 'ativo'",
      [responsavelId],
    );
    if ((r.rowCount ?? 0) > 0) return [responsavelId];
  }
  const admins = await c.query<{ pessoa_id: string }>(
    "select pessoa_id from vinculos where empresa_id = empresa_ativa() and perfil = 'administrador' and situacao = 'ativo'",
  );
  return admins.rows.map((a) => a.pessoa_id);
}

async function avisarQueCaiu(c: pg.PoolClient, conexaoId: string): Promise<void> {
  const r = await c.query<{
    provedor: string;
    conta: string;
    tipo: TipoDeConexao;
    estado: EstadoDaConexao;
    responsavel_id: string | null;
    esperando: number;
  }>(
    `select provedor, conta, tipo, estado, responsavel_id,
            (select count(*) from esperas_de_conexao e where e.conexao_id = c.id)::int as esperando
       from conexoes c where id = $1`,
    [conexaoId],
  );
  const l = r.rows[0];
  if (!l) return;
  const espera =
    l.esperando === 1
      ? " 1 trabalho está esperando."
      : l.esperando > 1
        ? ` ${l.esperando} trabalhos estão esperando.`
        : "";
  const oQueFazer =
    l.estado === "autorizacao_vencida"
      ? "Toque em Reconectar para entrar de novo."
      : "Ela volta sozinha quando o provedor voltar.";
  for (const pessoaId of await quemRecebe(c, l.responsavel_id))
    await criarAviso(c, {
      pessoaId,
      tipo: "conexao_caiu",
      texto: `A conexão com ${l.conta} parou: ${NOMES_DOS_ESTADOS[l.estado]}. ${oQueFazer}${espera}`,
      link: l.tipo === "pessoa" && pessoaId === l.responsavel_id ? "/perfil" : "/integracoes",
    });
  await c.query("update conexoes set avisada_em = now() where id = $1", [conexaoId]);
}

async function registrarDoSistema(
  o: OpcoesDasIntegracoes,
  empresaId: string,
  acao: AcaoDeIntegracao,
  conexaoId: string,
  detalhes: Record<string, unknown>,
) {
  await auditar(
    o.poolApp,
    {
      empresaId,
      ator: { tipo: "sistema", servico: "integracoes" },
      acao,
      alvo: { tipo: "conexao", id: conexaoId },
      origem: { canal: "sistema", ip: null, aparelho: null },
      rastreio: null,
      detalhes,
    },
    o.log,
  );
}

// A fila ---------------------------------------------------------------------------------------------------------------

/**
 * O trabalho de cada minuto: limpa os logins vencidos, cuida de quem saiu da empresa, testa as conexões na hora,
 * avisa as que estão caídas e devolve à fila o que esperava uma conexão que voltou.
 */
export async function cuidarDasIntegracoes(o: OpcoesDasIntegracoes, agora = new Date()): Promise<number> {
  const empresas = await o.poolApp.query<{ empresa_id: string }>(
    "select distinct empresa_id from empresas_com_integracoes_a_cuidar()",
  );
  let feitos = 0;
  for (const { empresa_id: empresaId } of empresas.rows) {
    try {
      feitos += await cuidarDaEmpresa(o, empresaId, agora);
    } catch (erro) {
      o.log.error({ empresaId, erro: textoDoErro(erro) }, "Integrações: a verificação da empresa falhou");
    }
  }
  return feitos;
}

async function cuidarDaEmpresa(o: OpcoesDasIntegracoes, empresaId: string, agora: Date): Promise<number> {
  let feitos = 0;
  await comEmpresa(o.poolApp, empresaId, (c) =>
    c.query("delete from pedidos_de_conexao where vence_em < now()"),
  );
  feitos += await cuidarDeQuemSaiu(o, empresaId);
  const paraTestar = await comEmpresa(o.poolApp, empresaId, (c) =>
    c.query<{ id: string }>(
      `select id from conexoes where empresa_id = empresa_ativa() and estado in ('funcionando', 'provedor_fora')
          and proximo_teste_em <= $1 order by proximo_teste_em limit 50`,
      [agora],
    ),
  );
  for (const { id } of paraTestar.rows) {
    await testarConexao(o, empresaId, id).catch((erro) =>
      o.log.error({ conexaoId: id, erro: textoDoErro(erro) }, "Integrações: o teste falhou"),
    );
    feitos += 1;
  }
  // Os avisos: autorização vencida que não foi avisada (ou há 3 dias) e provedor fora há mais de 1 hora.
  await comEmpresa(o.poolApp, empresaId, async (c) => {
    const r = await c.query<{ id: string }>(
      `select id from conexoes where empresa_id = empresa_ativa()
          and (avisada_em is null or avisada_em < $1::timestamptz - make_interval(days => $2))
          and (estado = 'autorizacao_vencida'
               or (estado = 'provedor_fora' and fora_desde < $1::timestamptz - make_interval(mins => $3)))`,
      [agora, DIAS_ENTRE_AVISOS_DA_CONEXAO_CAIDA, MINUTOS_FORA_ATE_AVISAR],
    );
    for (const { id } of r.rows) await avisarQueCaiu(c, id);
    feitos += r.rows.length;
  });
  feitos += await devolverOQueEsperava(o, empresaId);
  return feitos;
}

/** A conexão voltou: o que esperava volta para a fila, na ordem em que chegou. */
async function devolverOQueEsperava(o: OpcoesDasIntegracoes, empresaId: string): Promise<number> {
  if (!o.reenviar) return 0;
  const reenviar = o.reenviar;
  return comEmpresa(o.poolApp, empresaId, async (c) => {
    const r = await c.query<{ id: string; fila: string; dados: Record<string, unknown> }>(
      `select e.id, e.fila, e.dados from esperas_de_conexao e
         join conexoes n on n.id = e.conexao_id and n.estado = 'funcionando'
        where e.empresa_id = empresa_ativa() order by e.id limit 200 for update of e skip locked`,
    );
    for (const e of r.rows) {
      await reenviar(e.fila, { ...e.dados, empresaId });
      await c.query("delete from esperas_de_conexao where id = $1", [e.id]);
    }
    return r.rows.length;
  });
}

/**
 * A pessoa saiu da empresa (o banco já parou as conexões dela e tirou o responsável das da empresa). Aqui: cancela a
 * autorização no provedor, apaga o segredo e avisa os administradores com a lista do que dependia delas.
 */
async function cuidarDeQuemSaiu(o: OpcoesDasIntegracoes, empresaId: string): Promise<number> {
  const cofre = o.cofre;
  const linhas = await comEmpresa(o.poolApp, empresaId, async (c) => {
    const r = await c.query<{
      id: string;
      provedor: string;
      conta: string;
      tipo: TipoDeConexao;
      saida_de: string;
      segredo_cifrado: Buffer | null;
      esperando: number;
    }>(
      `select id, provedor, conta, tipo, saida_de, segredo_cifrado,
              (select count(*) from esperas_de_conexao e where e.conexao_id = c.id)::int as esperando
         from conexoes c where empresa_id = empresa_ativa() and saida_de is not null for update skip locked`,
    );
    const abertas: { id: string; credencial: Credencial | null; dependem: string[] }[] = [];
    for (const l of r.rows) {
      const credencial =
        l.tipo === "pessoa" && l.segredo_cifrado && cofre
          ? (JSON.parse(
              await cofre.abrirSegredo(c, empresaId, rotuloDoSegredo(l.id), l.segredo_cifrado),
            ) as Credencial)
          : null;
      const dependem: string[] = [];
      for (const d of o.dependentes ?? []) dependem.push(...(await d(c, l.id)));
      if (l.esperando > 0)
        dependem.push(l.esperando === 1 ? "1 trabalho esperando" : `${l.esperando} trabalhos esperando`);
      abertas.push({ id: l.id, credencial, dependem });
      if (l.tipo === "pessoa") {
        await c.query(
          "update conexoes set segredo_cifrado = null, saida_de = null, atualizada_em = now() where id = $1",
          [l.id],
        );
        await c.query("delete from esperas_de_conexao where conexao_id = $1", [l.id]);
      } else {
        await c.query("update conexoes set saida_de = null, atualizada_em = now() where id = $1", [l.id]);
      }
    }
    // Um aviso por pessoa que saiu, aos administradores, com a lista.
    const porPessoa = new Map<string, typeof r.rows>();
    for (const l of r.rows) porPessoa.set(l.saida_de, [...(porPessoa.get(l.saida_de) ?? []), l]);
    for (const [pessoaId, conexoes] of porPessoa) {
      const nome =
        (await c.query<{ nome: string }>("select nome from pessoas where id = $1", [pessoaId])).rows[0]
          ?.nome ?? "Uma pessoa";
      const itens = conexoes.map((l) => {
        const dependem = abertas.find((a) => a.id === l.id)?.dependem ?? [];
        const nomeDoProvedor = o.provedores.get(l.provedor)?.nome ?? l.provedor;
        const oQue = l.tipo === "pessoa" ? "parou" : "continua funcionando e precisa de um novo responsável";
        return `${nomeDoProvedor} (${l.conta}) ${oQue}${dependem.length > 0 ? `; dependia dela: ${dependem.join(", ")}` : ""}`;
      });
      const texto = `${nome} saiu da empresa. ${itens.join(". ")}.`;
      for (const adminId of await quemRecebe(c, null))
        await criarAviso(c, { pessoaId: adminId, tipo: "conexoes_paradas", texto, link: "/integracoes" });
    }
    return abertas.map((a) => ({ ...a, provedor: r.rows.find((l) => l.id === a.id)?.provedor as string }));
  });
  for (const l of linhas) {
    if (l.credencial) await cancelarNoProvedor(o, o.provedores.get(l.provedor), l.credencial, l.id);
    await registrarDoSistema(o, empresaId, "integracao.parou", l.id, { provedor: l.provedor });
  }
  return linhas.length;
}
