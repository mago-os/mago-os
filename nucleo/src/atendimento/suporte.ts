/**
 * O suporte da plataforma (M11-13, decisão 0116): o "Falar com o suporte" vira um chamado na empresa que atende a
 * plataforma. Tudo aqui roda dentro da empresa do suporte (comEmpresa): a empresa de onde a pessoa pediu não guarda
 * nem vê nada. Quem pediu acompanha e responde pelos próprios pedidos (pessoa_solicitante_id), com a linha do tempo
 * pública, como o cliente no portal.
 */
import {
  ANEXOS_AO_SUPORTE_POR_HORA,
  descricaoDoPedido,
  MENSAGENS_AO_SUPORTE_POR_HORA,
  PEDIDOS_AO_SUPORTE_POR_HORA,
  type PedidoAoSuporte,
  type PedidoAoSuporteAberto,
  type PedidoDeAjuda,
  type SituacaoDoChamado,
  type TipoDeAnexoDoChamado,
} from "@mago-os/contratos";
import type pg from "pg";
import { criarAviso } from "../avisos/index.ts";
import { linhaDoTempoPublica } from "../portal/chamados.ts";
import {
  apagarAnexoDoChamado,
  criarChamado,
  gravarAnexoDoChamado,
  mensagemDoCliente,
  pessoaQueCuidaDoAtendimento,
  RecusaDoAtendimento,
} from "./servico.ts";

/** Quem pede: a pessoa do Mago OS e a empresa em que ela estava. */
export interface QuemPedeAjuda {
  pessoaId: string;
  nome: string;
  email: string;
  empresaId: string | null;
  empresaNome: string | null;
}

interface LinhaDoPedido {
  id: string;
  numero: number;
  titulo: string;
  descricao: string;
  origem: string;
  situacao: SituacaoDoChamado;
  contato_id: string;
  contato_nome: string;
  responsavel_pessoa_id: string;
  criado_em: Date;
  atualizado_em: Date;
}

const paraPedido = (l: LinhaDoPedido): PedidoAoSuporte => ({
  id: l.id,
  numero: l.numero,
  titulo: l.titulo,
  situacao: l.situacao,
  criadoEm: l.criado_em.toISOString(),
  atualizadoEm: l.atualizado_em.toISOString(),
  precisaDeVoce: l.situacao === "esperando_cliente" || l.situacao === "resolvido",
});

async function pedidosDaPessoa(
  c: pg.PoolClient,
  pessoaId: string,
  id: string | null = null,
): Promise<LinhaDoPedido[]> {
  const r = await c.query<LinhaDoPedido>(
    `select ch.id, ch.numero, ch.titulo, ch.descricao, ch.origem, ch.situacao, ch.contato_id, k.nome as contato_nome,
            ch.responsavel_pessoa_id, ch.criado_em, ch.atualizado_em
       from chamados ch
       join contatos k on k.empresa_id = ch.empresa_id and k.id = ch.contato_id
      where ch.empresa_id = empresa_ativa() and ch.pessoa_solicitante_id = $1 and ch.juntado_em_id is null
        and ($2::uuid is null or ch.id = $2)
      order by ch.atualizado_em desc, ch.id desc
      limit 200`,
    [pessoaId, id],
  );
  return r.rows;
}

/** O contato de quem pede, pelo e-mail: o que já existe ou um novo, cadastrado por quem cuida do atendimento. */
async function contatoDeQuemPede(c: pg.PoolClient, q: QuemPedeAjuda): Promise<string> {
  const email = q.email.trim().toLowerCase();
  const achado = await c.query<{ contato_id: string }>(
    `select i.contato_id from identificadores_de_contato i
       join contatos k on k.id = i.contato_id and k.empresa_id = i.empresa_id and k.situacao = 'ativo'
      where i.empresa_id = empresa_ativa() and i.tipo = 'email' and lower(i.valor) = $1
      order by k.criado_em limit 1`,
    [email],
  );
  if (achado.rows[0]) return achado.rows[0].contato_id;
  const quemCadastra = await pessoaQueCuidaDoAtendimento(c, null);
  const r = await c.query<{ id: string }>(
    `insert into contatos (empresa_id, tipo, nome, responsavel_id, criado_por, identificado)
     values (empresa_ativa(), 'pessoa', $1, null, $2, true) returning id`,
    [q.nome.replace(/\s+/g, " ").trim().slice(0, 200) || email, quemCadastra],
  );
  const id = (r.rows[0] as { id: string }).id;
  await c.query(
    `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal)
     values (empresa_ativa(), $1, 'email', $2, true)`,
    [id, email],
  );
  return id;
}

/** Abre o pedido de ajuda como chamado da empresa do suporte. A fila e o responsável saem da distribuição de lá. */
export async function pedirAjuda(
  c: pg.PoolClient,
  q: QuemPedeAjuda,
  p: PedidoDeAjuda,
): Promise<{ id: string; numero: number }> {
  const n = await c.query<{ n: number }>(
    `select count(*)::int as n from chamados where empresa_id = empresa_ativa() and pessoa_solicitante_id = $1
        and criado_em > now() - interval '1 hour'`,
    [q.pessoaId],
  );
  if ((n.rows[0]?.n ?? 0) >= PEDIDOS_AO_SUPORTE_POR_HORA)
    throw new RecusaDoAtendimento("Você pediu ajuda muitas vezes na última hora. Tente de novo mais tarde.");
  const contatoId = await contatoDeQuemPede(c, q);
  const ch = await criarChamado(
    c,
    { pessoaId: null, agenteId: null },
    {
      titulo: p.titulo.trim(),
      descricao: descricaoDoPedido(p, { pessoa: q.nome, email: q.email, empresa: q.empresaNome }),
      contatoId,
    },
    "plataforma",
  );
  await c.query(
    `update chamados set pessoa_solicitante_id = $2, empresa_de_origem_id = $3, contexto_do_pedido = $4
      where id = $1 and empresa_id = empresa_ativa()`,
    [
      ch.id,
      q.pessoaId,
      q.empresaId,
      JSON.stringify({ tela: p.tela ?? null, rastreio: p.rastreio ?? null, passos: p.passos ?? [] }),
    ],
  );
  return { id: ch.id, numero: ch.numero };
}

export async function meusPedidos(c: pg.PoolClient, pessoaId: string): Promise<PedidoAoSuporte[]> {
  return (await pedidosDaPessoa(c, pessoaId)).map(paraPedido);
}

export async function meuPedido(
  c: pg.PoolClient,
  pessoaId: string,
  id: string,
): Promise<PedidoAoSuporteAberto | null> {
  const l = (await pedidosDaPessoa(c, pessoaId, id))[0];
  if (!l) return null;
  return {
    pedido: paraPedido(l),
    descricao: l.descricao,
    acontecimentos: await linhaDoTempoPublica(c, l, l.contato_id),
  };
}

/** Quem pediu escreve no pedido: entra na linha do tempo (resolvido reabre; fechado abre outro, que segue com ele). */
export async function escreverNoPedido(
  c: pg.PoolClient,
  pessoaId: string,
  id: string,
  texto: string,
): Promise<string | null> {
  const l = (await pedidosDaPessoa(c, pessoaId, id))[0];
  if (!l) return null;
  const n = await c.query<{ n: number }>(
    `select count(*)::int as n from acontecimentos_de_chamado e
       join chamados ch on ch.id = e.chamado_id and ch.empresa_id = e.empresa_id
      where e.empresa_id = empresa_ativa() and ch.pessoa_solicitante_id = $1 and e.tipo = 'mensagem_do_cliente'
        and e.criado_em > now() - interval '1 hour'`,
    [pessoaId],
  );
  if ((n.rows[0]?.n ?? 0) >= MENSAGENS_AO_SUPORTE_POR_HORA)
    throw new RecusaDoAtendimento("Você mandou muitas mensagens na última hora. Tente de novo mais tarde.");
  const feito = await mensagemDoCliente(c, id, texto.trim(), { canal: "mago" });
  if (!feito.reabriu && !feito.novo)
    await criarAviso(c, {
      pessoaId: l.responsavel_pessoa_id,
      tipo: "mensagem_no_chamado",
      texto: `Chamado #${l.numero}: ${l.contato_nome} escreveu pelo Mago OS.`,
      link: `/atendimento/chamados/${l.id}`,
    });
  return feito.chamadoId;
}

/**
 * Confere, antes de o arquivo ir ao antivírus e ao depósito, que o pedido é da pessoa, que não está encerrado e que ela
 * não passou do limite de imagens da hora. Devolve nulo se o pedido não é dela.
 */
export async function podeAnexarNoPedido(c: pg.PoolClient, pessoaId: string, id: string): Promise<boolean> {
  const l = (await pedidosDaPessoa(c, pessoaId, id))[0];
  if (!l) return false;
  if (l.situacao === "fechado") throw new RecusaDoAtendimento("O pedido encerrado não recebe imagens.");
  const n = await c.query<{ n: number }>(
    `select count(*)::int as n from anexos_de_chamado ax
       join chamados ch on ch.id = ax.chamado_id and ch.empresa_id = ax.empresa_id
      where ax.empresa_id = empresa_ativa() and ch.pessoa_solicitante_id = $1
        and ax.enviado_por_contato_id = ch.contato_id and ax.enviado_em > now() - interval '1 hour'`,
    [pessoaId],
  );
  if ((n.rows[0]?.n ?? 0) >= ANEXOS_AO_SUPORTE_POR_HORA)
    throw new RecusaDoAtendimento("Você mandou muitas imagens na última hora. Tente de novo mais tarde.");
  return true;
}

/** Grava a imagem já guardada no depósito, em nome de quem pediu (o contato dele na empresa do suporte). */
export async function anexarNoPedido(
  c: pg.PoolClient,
  pessoaId: string,
  id: string,
  dados: { id: string; nome: string; tipo: TipoDeAnexoDoChamado; tamanho: number; caminho: string },
): Promise<boolean> {
  const l = (await pedidosDaPessoa(c, pessoaId, id))[0];
  if (!l) return false;
  await gravarAnexoDoChamado(c, { contatoId: l.contato_id }, id, dados);
  return true;
}

/** O caminho da imagem no depósito, só de um pedido da própria pessoa. */
export async function anexoDoPedido(
  c: pg.PoolClient,
  pessoaId: string,
  id: string,
  anexoId: string,
): Promise<{ caminho: string; nome: string; tipo: string } | null> {
  const l = (await pedidosDaPessoa(c, pessoaId, id))[0];
  if (!l) return null;
  const r = await c.query<{ caminho: string; nome: string; tipo: string }>(
    "select caminho, nome, tipo from anexos_de_chamado where empresa_id = empresa_ativa() and chamado_id = $1 and id = $2",
    [id, anexoId],
  );
  return r.rows[0] ?? null;
}

/** Quem pediu apaga uma imagem que ele mesmo mandou (decisão 0119). Devolve falso se o pedido ou a imagem não é dele. */
export async function apagarDoPedido(
  c: pg.PoolClient,
  pessoaId: string,
  id: string,
  anexoId: string,
): Promise<boolean> {
  const l = (await pedidosDaPessoa(c, pessoaId, id))[0];
  if (!l) return false;
  return apagarAnexoDoChamado(c, { contatoId: l.contato_id }, id, anexoId);
}
