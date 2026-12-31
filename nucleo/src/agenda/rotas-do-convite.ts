/**
 * A página do convite ao contato (M13-04, decisão 0155): sem login, em /publico/convites/:codigo. O código abre só
 * aquele convite (a chave e a assinatura do servidor), vence 24 horas depois do fim da reunião e deixa de valer quando
 * o contato sai do evento. A última resposta vale; cancelar e pedir para remarcar avisam o responsável na hora.
 */
import {
  type ConviteAoContato,
  conferirPedidoDeRespostaAoConvite,
  type PedidoDeRespostaAoConvite,
  type RespostaDoContato,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { limitarPedidos } from "../acesso/limite-de-pedidos.ts";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comEmpresa } from "../empresa.ts";
import { avisarResponsavel, conviteDoCodigo, linkVenceu } from "./contatos-do-evento.ts";
import { proximaVez, quandoParaOContato } from "./email-do-evento.ts";
import { horariosDosContatos } from "./fuso-do-contato.ts";
import type { BaseDoEvento } from "./ocorrencias.ts";

export interface OpcoesDoConvitePublico {
  poolApp: pg.Pool;
  poolAcesso: pg.Pool;
  segredo: string;
}

interface LinhaDoConvite {
  titulo: string;
  inicio_dia: string;
  inicio_hora: string | null;
  fim_dia: string;
  fim_hora: string | null;
  dia_inteiro: boolean;
  fuso: string;
  inicio_em: Date;
  fim_em: Date;
  local: string | null;
  link: string | null;
  regra: BaseDoEvento["regra"];
  situacao: "marcado" | "cancelado";
  resposta: RespostaDoContato;
  recado: string | null;
  nome: string;
  empresa: string;
  tem_logo: boolean;
}

async function lerConvite(
  c: pg.PoolClient,
  alvo: { eventoId: string; contatoId: string },
  agora: Date,
): Promise<ConviteAoContato | null> {
  const l = (
    await c.query<LinhaDoConvite>(
      `select e.titulo, e.inicio_dia::text, to_char(e.inicio_hora, 'HH24:MI') as inicio_hora, e.fim_dia::text,
              to_char(e.fim_hora, 'HH24:MI') as fim_hora, e.dia_inteiro, e.fuso, e.inicio_em, e.fim_em, e.local, e.link,
              e.regra, e.situacao, x.resposta, x.recado, k.nome,
              (select m.nome from empresas m where m.id = empresa_ativa()) as empresa,
              exists (select 1 from logos_de_empresa g where g.empresa_id = empresa_ativa()) as tem_logo
         from contatos_de_evento x
         join eventos e on e.id = x.evento_id and e.empresa_id = x.empresa_id
         join contatos k on k.id = x.contato_id and k.empresa_id = x.empresa_id
        where x.empresa_id = empresa_ativa() and x.evento_id = $1 and x.contato_id = $2`,
      [alvo.eventoId, alvo.contatoId],
    )
  ).rows[0];
  if (!l) return null;
  const vez = await proximaVez(
    c,
    alvo.eventoId,
    {
      inicioDia: l.inicio_dia,
      inicioHora: l.inicio_hora,
      fimDia: l.fim_dia,
      fimHora: l.fim_hora,
      diaInteiro: l.dia_inteiro,
      fuso: l.fuso,
      regra: l.regra,
      inicioEm: l.inicio_em,
      fimEm: l.fim_em,
    },
    agora,
  );
  const fim = vez?.fimEm ?? l.fim_em;
  if (linkVenceu(fim, agora) && l.situacao !== "cancelado") return null;
  const [contato] = await horariosDosContatos(c, [alvo.contatoId]);
  const fuso = contato?.fuso ?? l.fuso;
  const momento = vez ?? {
    inicioEm: l.inicio_em,
    fimEm: l.fim_em,
    inicioDia: l.inicio_dia,
    fimDia: l.fim_dia,
  };
  return {
    empresa: l.empresa,
    temLogo: l.tem_logo,
    nome: l.nome.trim().split(/\s+/)[0] ?? "",
    titulo: l.titulo,
    quando: quandoParaOContato({ ...momento, diaInteiro: l.dia_inteiro }, fuso),
    fuso,
    inicioEm: momento.inicioEm.toISOString(),
    fimEm: momento.fimEm.toISOString(),
    local: l.local,
    link: l.link,
    resposta: l.resposta,
    recado: l.recado,
    situacao:
      l.situacao === "cancelado"
        ? "cancelado"
        : momento.fimEm.getTime() < agora.getTime()
          ? "vencido"
          : "marcado",
  };
}

/** Grava a resposta do contato e avisa o responsável quando ele cancela ou pede para remarcar. */
export async function responderPeloLink(
  c: pg.PoolClient,
  alvo: { eventoId: string; contatoId: string },
  p: PedidoDeRespostaAoConvite,
  agora = new Date(),
): Promise<ConviteAoContato | "fechado" | null> {
  const antes = await lerConvite(c, alvo, agora);
  if (!antes) return null;
  if (antes.situacao !== "marcado") return "fechado";
  const recado = p.resposta === "vou" ? null : p.recado?.trim() || null;
  await c.query(
    `update contatos_de_evento set resposta = $3, recado = $4, respondeu_em = now()
      where empresa_id = empresa_ativa() and evento_id = $1 and contato_id = $2`,
    [alvo.eventoId, alvo.contatoId, p.resposta, recado],
  );
  const mudou = antes.resposta !== p.resposta || (antes.recado ?? null) !== recado;
  if (mudou && p.resposta !== "vou") {
    const nome = (
      await c.query<{ nome: string }>(
        "select nome from contatos where empresa_id = empresa_ativa() and id = $1",
        [alvo.contatoId],
      )
    ).rows[0]?.nome;
    await avisarResponsavel(c, {
      eventoId: alvo.eventoId,
      contatoId: alvo.contatoId,
      tipo: "cliente_respondeu_ao_evento",
      texto: `${nome ?? "O cliente"} ${p.resposta === "nao_vou" ? "cancelou" : "pediu para remarcar"} ${antes.titulo}${
        recado ? `: "${recado.slice(0, 200)}"` : "."
      }`,
    });
  }
  return lerConvite(c, alvo, agora);
}

export function registrarRotasDoConvitePublico(app: FastifyInstance, o: OpcoesDoConvitePublico): void {
  const naoEncontrado = (resposta: FastifyReply) =>
    resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Este convite não existe ou já venceu." });
  const limite = limitarPedidos(o.poolAcesso, {
    nome: "convite-ao-contato",
    janelaEmSegundos: 600,
    maximo: 60,
  });
  const alvoDo = (pedido: FastifyRequest) =>
    conviteDoCodigo(o.poolApp, o.segredo, (pedido.params as { codigo: string }).codigo);

  app.get("/publico/convites/:codigo", { preHandler: limite }, async (pedido, resposta) => {
    const alvo = await alvoDo(pedido);
    if (!alvo) return naoEncontrado(resposta);
    const convite = await comEmpresa(o.poolApp, alvo.empresaId, (c) => lerConvite(c, alvo, new Date()));
    if (!convite) return naoEncontrado(resposta);
    resposta.header("cache-control", "no-store");
    return { convite };
  });

  app.get("/publico/convites/:codigo/logo", { preHandler: limite }, async (pedido, resposta) => {
    const alvo = await alvoDo(pedido);
    if (!alvo) return naoEncontrado(resposta);
    const l = await comEmpresa(o.poolApp, alvo.empresaId, async (c) => {
      const r = await c.query<{ imagem: Buffer; tipo: string }>(
        "select imagem, tipo from logos_de_empresa where empresa_id = empresa_ativa()",
      );
      return r.rows[0] ?? null;
    });
    return l
      ? resposta.header("content-type", l.tipo).header("cache-control", "private, max-age=300").send(l.imagem)
      : naoEncontrado(resposta);
  });

  app.post(
    "/publico/convites/:codigo/resposta",
    { preHandler: limite, bodyLimit: 4096 },
    async (pedido, resposta) => {
      const r = conferirPedidoDeRespostaAoConvite(pedido.body);
      if (!r.ok)
        return resposta
          .code(400)
          .send({ code: "PEDIDO_INVALIDO", message: "Pedido inválido.", problemas: r.problemas });
      const alvo = await alvoDo(pedido);
      if (!alvo) return naoEncontrado(resposta);
      const feito = await comEmpresa(o.poolApp, alvo.empresaId, (c) => responderPeloLink(c, alvo, r.valor));
      if (!feito) return naoEncontrado(resposta);
      if (feito === "fechado")
        return resposta
          .code(409)
          .send({ code: "FECHADO", message: "Esta reunião já passou ou foi cancelada. Fale com a empresa." });
      await auditar(
        o.poolApp,
        {
          empresaId: alvo.empresaId,
          ator: { tipo: "sistema", servico: "convite-publico" },
          acao: "evento.contato_respondeu",
          alvo: { tipo: "evento", id: alvo.eventoId },
          origem: { canal: "sistema", ip: origemDoPedido(pedido).ip, aparelho: null },
          rastreio: pedido.id,
          detalhes: { contatoId: alvo.contatoId, resposta: r.valor.resposta },
        },
        pedido.log,
      );
      return { convite: feito };
    },
  );
}
