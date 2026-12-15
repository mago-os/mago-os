/**
 * As ações da ficha do chamado (M11-03, decisão 0104): a resposta ao cliente pelo canal escolhido, juntar chamados
 * repetidos, dividir um chamado em dois, a tarefa criada a partir do chamado e as respostas prontas preenchidas.
 */
import {
  type CanalDaResposta,
  type Chamado,
  MAXIMO_DE_CONVERSAS_NO_CHAMADO,
  type PedidoDeDividirChamado,
  type PedidoDeTarefaDoChamado,
  preencherRespostaPronta,
  type RespostaProntaDoChamado,
  TAMANHO_DO_TEXTO_DO_CHAMADO,
} from "@mago-os/contratos";
import type pg from "pg";
import type { ServicosDosAnexos } from "../anexos/servico.ts";
import { avisarSobreTarefa } from "../avisos/eventos.ts";
import { criarMensagemQueSai } from "../conversas/envio.ts";
import { buscarConversa, RecusaDasConversas } from "../conversas/servico.ts";
import { agendarRespostaDoChamado } from "../financeiro/emails.ts";
import { avisarRespostaNoPortal } from "../portal/aviso.ts";
import { diaNoFuso } from "../rotinas/horarios.ts";
import { fusoDaEmpresa, planejar } from "../tarefas/planejamento.ts";
import { autorDe, criarTarefa, type Quem } from "../tarefas/servico.ts";
import { acertarRelogio } from "./filas.ts";
import {
  type AutorDoChamado,
  buscarChamado,
  criarChamado,
  naoAlcanca,
  ondeResponder,
  pessoaAtiva,
  type QuemOlhaChamados,
  RecusaDoAtendimento,
  registrarNoChamado,
} from "./servico.ts";

const NINGUEM = "00000000-0000-0000-0000-000000000000";

/** O que a resposta deixa na linha do tempo e a mensagem que a rota põe na fila de envio depois de gravar. */
export interface RespostaMandada {
  detalhes: Record<string, unknown>;
  mensagemId: string | null;
}

/**
 * Manda a resposta pelo canal escolhido. Conversa: uma das conversas ligadas ao chamado (sem escolher, a aberta mais
 * recente), que precisa estar aberta; quem atende o chamado responde por ela mesmo sem a permissão das conversas.
 * E-mail: pela fila dos e-mails ao cliente, para o e-mail principal do contato. Portal: fica no chamado, e o cliente com
 * acesso ao portal recebe o aviso por e-mail e pelo WhatsApp (M11-08, decisão 0111).
 */
export async function mandarResposta(
  o: { poolApp: pg.Pool; arquivos: ServicosDosAnexos | null; urlPublica?: string | null },
  c: pg.PoolClient,
  empresaId: string,
  autor: AutorDoChamado,
  chamado: Chamado,
  p: { canal: CanalDaResposta; conversaId?: string; texto: string },
): Promise<RespostaMandada> {
  if (p.canal === "portal" && chamado.origem === "plataforma") {
    // O suporte da plataforma (M11-13): quem pediu acompanha pelo Mago OS, e o e-mail leva o link do pedido.
    const base = o.urlPublica?.replace(/\/$/, "") ?? null;
    const final = base
      ? `\n\nVeja o pedido e responda pelo Mago OS: ${base}/suporte/pedidos/${chamado.id}`
      : "";
    const emailId = await agendarRespostaDoChamado(c, {
      contatoId: chamado.contato.id,
      chamadoId: chamado.id,
      numero: chamado.numero,
      titulo: chamado.titulo,
      texto: `${p.texto.trim().slice(0, TAMANHO_DO_TEXTO_DO_CHAMADO - final.length)}${final}`,
    });
    return { detalhes: { canal: "portal", ...(emailId ? { emailId } : {}) }, mensagemId: null };
  }
  if (p.canal === "portal") {
    const aviso = await avisarRespostaNoPortal(c, {
      chamadoId: chamado.id,
      numero: chamado.numero,
      titulo: chamado.titulo,
      contatoId: chamado.contato.id,
      texto: p.texto.trim(),
      urlPublica: o.urlPublica ?? null,
    });
    return {
      detalhes: {
        canal: "portal",
        ...(aviso.emailId ? { emailId: aviso.emailId } : {}),
        ...(aviso.mensagemId ? { avisoMensagemId: aviso.mensagemId } : {}),
      },
      mensagemId: aviso.mensagemId,
    };
  }
  if (p.canal === "email") {
    const emailId = await agendarRespostaDoChamado(c, {
      contatoId: chamado.contato.id,
      chamadoId: chamado.id,
      numero: chamado.numero,
      titulo: chamado.titulo,
      texto: p.texto.trim(),
    });
    if (!emailId)
      throw new RecusaDoAtendimento(
        "O contato não tem e-mail. Responda pela conversa ou cadastre o e-mail dele.",
      );
    return { detalhes: { canal: "email", emailId }, mensagemId: null };
  }
  const onde = await ondeResponder(c, chamado);
  const escolhida = p.conversaId
    ? onde.conversas.find((x) => x.id === p.conversaId)
    : onde.conversas.find((x) => x.aberta);
  if (!escolhida)
    throw new RecusaDoAtendimento(
      p.conversaId
        ? "Essa conversa não está ligada ao chamado."
        : "O chamado não tem conversa aberta. Responda por e-mail ou pelo portal, ou reabra a conversa.",
    );
  if (!escolhida.aberta)
    throw new RecusaDoAtendimento("A conversa está resolvida: reabra a conversa para responder.");
  const conversa = await buscarConversa(
    c,
    [{ pessoaId: NINGUEM, alcance: "tudo", areas: [] }],
    escolhida.id,
    true,
  );
  if (!conversa) throw new RecusaDoAtendimento("Essa conversa não está ligada ao chamado.");
  if (!autor.pessoaId && !autor.agenteId)
    throw new RecusaDoAtendimento("Só a equipe responde pela conversa.");
  try {
    const mensagemId = await criarMensagemQueSai(
      o,
      c,
      empresaId,
      conversa,
      autor.agenteId ? { agenteId: autor.agenteId } : { pessoaId: autor.pessoaId as string },
      { texto: p.texto.trim() },
      null,
      { semChamado: true },
    );
    return { detalhes: { canal: "conversa", conversaId: conversa.id, mensagemId }, mensagemId };
  } catch (erro) {
    if (erro instanceof RecusaDasConversas) throw new RecusaDoAtendimento(erro.message);
    throw erro;
  }
}

/**
 * Junta os chamados repetidos do mesmo contato neste: os outros fecham (com o aviso na linha do tempo dos dois) e as
 * conversas deles passam para este. Nenhum pode estar fechado.
 */
export async function juntarChamados(
  c: pg.PoolClient,
  olham: QuemOlhaChamados[],
  autor: AutorDoChamado,
  id: string,
  outrosIds: string[],
): Promise<Chamado | null> {
  if (naoAlcanca(olham)) return null;
  const principal = await buscarChamado(c, olham, id, true);
  if (!principal) return null;
  if (principal.situacao === "fechado") throw new RecusaDoAtendimento("O chamado fechado não recebe outros.");
  const outros: Chamado[] = [];
  for (const outroId of outrosIds) {
    if (outroId === id) throw new RecusaDoAtendimento("Escolha outros chamados para juntar neste.");
    const outro = await buscarChamado(c, olham, outroId, true);
    if (!outro) throw new RecusaDoAtendimento("Um dos chamados não foi encontrado.");
    if (outro.contato.id !== principal.contato.id)
      throw new RecusaDoAtendimento(
        `O chamado Nº ${outro.numero} é de outro contato: só se juntam os do mesmo contato.`,
      );
    if (outro.situacao === "fechado")
      throw new RecusaDoAtendimento(`O chamado Nº ${outro.numero} já está fechado.`);
    outros.push(outro);
  }
  const conversas = new Set([...principal.conversaIds, ...outros.flatMap((x) => x.conversaIds)]);
  if (conversas.size > MAXIMO_DE_CONVERSAS_NO_CHAMADO)
    throw new RecusaDoAtendimento(
      `Juntos, os chamados passam de ${MAXIMO_DE_CONVERSAS_NO_CHAMADO} conversas. Desligue alguma antes.`,
    );
  for (const outro of outros) {
    for (const conversaId of outro.conversaIds) {
      await c.query(
        `insert into conversas_de_chamado (empresa_id, chamado_id, conversa_id) values (empresa_ativa(), $1, $2)
         on conflict do nothing`,
        [id, conversaId],
      );
      await c.query(
        "delete from conversas_de_chamado where empresa_id = empresa_ativa() and chamado_id = $1 and conversa_id = $2",
        [outro.id, conversaId],
      );
    }
    await c.query(
      `update chamados set situacao = 'fechado', resolvido_em = coalesce(resolvido_em, now()), fechado_em = now(),
              juntado_em_id = $2, atualizado_em = now()
        where id = $1 and empresa_id = empresa_ativa()`,
      [outro.id, id],
    );
    await acertarRelogio(c, outro.id);
    await registrarNoChamado(c, outro.id, "foi_juntado", autor, {
      detalhes: { chamadoId: id, numero: principal.numero },
    });
  }
  await registrarNoChamado(c, id, "juntou", autor, {
    detalhes: { chamados: outros.map((x) => ({ id: x.id, numero: x.numero })) },
  });
  await c.query("update chamados set atualizado_em = now() where id = $1 and empresa_id = empresa_ativa()", [
    id,
  ]);
  return buscarChamado(c, olham, id);
}

/**
 * Divide o chamado: nasce outro do mesmo contato, com a organização e os itens ligados deste. Sem categoria, fica a
 * deste; sem fila nem responsável, a fila (a da categoria escolhida ou a deste) distribui.
 */
export async function dividirChamado(
  c: pg.PoolClient,
  olham: QuemOlhaChamados[],
  autor: AutorDoChamado,
  id: string,
  p: PedidoDeDividirChamado,
): Promise<{ origem: Chamado; novo: Chamado } | null> {
  if (naoAlcanca(olham)) return null;
  const origem = await buscarChamado(c, olham, id, true);
  if (!origem) return null;
  if (origem.situacao === "fechado") throw new RecusaDoAtendimento("O chamado fechado não se divide.");
  const categoriaId = p.categoriaId === undefined ? (origem.categoria?.id ?? null) : p.categoriaId;
  // A fila deste só vale quando a categoria é a mesma (outra categoria traz a fila dela).
  const filaId =
    p.filaId !== undefined
      ? p.filaId
      : categoriaId === (origem.categoria?.id ?? null)
        ? (origem.fila?.id ?? null)
        : null;
  const criado = await criarChamado(
    c,
    autor,
    {
      titulo: p.titulo,
      ...(p.descricao !== undefined ? { descricao: p.descricao } : {}),
      contatoId: origem.contato.id,
      organizacaoId: origem.organizacao?.id ?? null,
      prioridade: p.prioridade ?? origem.prioridade,
      categoriaId,
      filaId,
      ...(p.responsavelPessoaId !== undefined ? { responsavelPessoaId: p.responsavelPessoaId } : {}),
      ...origem.vinculos,
    },
    "equipe",
  );
  await c.query("update chamados set dividido_de_id = $2 where id = $1 and empresa_id = empresa_ativa()", [
    criado.id,
    id,
  ]);
  await registrarNoChamado(c, id, "dividiu", autor, {
    detalhes: { chamadoId: criado.id, numero: criado.numero },
  });
  await registrarNoChamado(c, criado.id, "veio_de", autor, {
    detalhes: { chamadoId: id, numero: origem.numero },
  });
  await c.query("update chamados set atualizado_em = now() where id = $1 and empresa_id = empresa_ativa()", [
    id,
  ]);
  const tudo = [{ pessoaId: autor.pessoaId ?? "", alcance: "tudo" as const }];
  return {
    origem: (await buscarChamado(c, tudo, id)) as Chamado,
    novo: (await buscarChamado(c, tudo, criado.id)) as Chamado,
  };
}

/**
 * A tarefa a partir do chamado: ligada a ele e ao contato, com o link do chamado na descrição. Sem responsável, fica
 * com o do chamado (regra 13: sempre uma pessoa ativa), que recebe o aviso de tarefa passada para ele.
 */
export async function tarefaDoChamado(
  c: pg.PoolClient,
  olham: QuemOlhaChamados[],
  quem: Quem,
  autor: AutorDoChamado,
  id: string,
  p: PedidoDeTarefaDoChamado,
): Promise<{ chamado: Chamado; tarefaId: string } | null> {
  if (naoAlcanca(olham)) return null;
  const chamado = await buscarChamado(c, olham, id, true);
  if (!chamado) return null;
  if (chamado.situacao === "fechado") throw new RecusaDoAtendimento("O chamado fechado não muda mais.");
  const responsavel = p.responsavelPessoaId ?? chamado.responsavel.id;
  if (!(await pessoaAtiva(c, responsavel)))
    throw new RecusaDoAtendimento("O responsável não está ativo nesta empresa.");
  const fuso = await fusoDaEmpresa(c);
  if (p.prazo && p.prazo < diaNoFuso(new Date(), fuso))
    throw new RecusaDoAtendimento("Esse prazo já passou: confira o dia.");
  const descricao = [
    p.descricao?.trim() ?? "",
    `Do chamado Nº ${chamado.numero} (${chamado.titulo}): /atendimento/chamados/${id}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  const tarefa = await criarTarefa(c, quem, {
    titulo: p.titulo.trim(),
    descricao,
    responsavel: { tipo: "pessoa", pessoaId: responsavel },
  });
  await c.query(
    "insert into contatos_de_tarefa (empresa_id, tarefa_id, contato_id) values (empresa_ativa(), $1, $2) on conflict do nothing",
    [tarefa.id, chamado.contato.id],
  );
  await c.query(
    "insert into tarefas_de_chamado (empresa_id, chamado_id, tarefa_id) values (empresa_ativa(), $1, $2)",
    [id, tarefa.id],
  );
  if (p.prazo) await planejar(c, tarefa, { prazo: { dia: p.prazo, hora: null } }, fuso);
  await avisarSobreTarefa(c, autorDe(quem), { tipo: "criou", tarefa });
  await registrarNoChamado(c, id, "criou_tarefa", autor, {
    detalhes: {
      tarefaId: tarefa.id,
      titulo: tarefa.titulo,
      responsavelPessoaId: responsavel,
      prazo: p.prazo ?? null,
    },
  });
  await c.query("update chamados set atualizado_em = now() where id = $1 and empresa_id = empresa_ativa()", [
    id,
  ]);
  return { chamado: (await buscarChamado(c, olham, id)) as Chamado, tarefaId: tarefa.id };
}

/**
 * As respostas prontas da empresa, com a categoria. Com a categoria do chamado: só as dela, as da categoria mãe e as de
 * todas, nessa ordem; sem ela, todas pelo atalho.
 */
export async function listarRespostasProntas(
  c: pg.PoolClient,
  categoriaId: string | null = null,
): Promise<RespostaProntaDoChamado[]> {
  const r = await c.query<{
    id: string;
    nome: string;
    texto: string;
    categoria_id: string | null;
    categoria: string | null;
  }>(
    `select rp.id, rp.nome, rp.texto, rp.categoria_id, cat.nome as categoria
       from respostas_prontas rp
       left join categorias_de_chamado cat on cat.id = rp.categoria_id and cat.empresa_id = rp.empresa_id
      where rp.empresa_id = empresa_ativa()
        and ($1::uuid is null or rp.categoria_id is null or rp.categoria_id = $1
             or rp.categoria_id = (select pai_id from categorias_de_chamado where id = $1 and empresa_id = empresa_ativa()))
      order by coalesce(rp.categoria_id = $1, false) desc, ($1::uuid is not null and rp.categoria_id is not null) desc,
               rp.nome`,
    [categoriaId],
  );
  return r.rows.map((l) => ({
    id: l.id,
    nome: l.nome,
    texto: l.texto,
    categoria: l.categoria_id ? { id: l.categoria_id, nome: l.categoria ?? "" } : null,
  }));
}

/** As respostas prontas para este chamado, com os campos já trocados pelos dados dele e de quem responde. */
export async function respostasProntasDoChamado(
  c: pg.PoolClient,
  chamado: Chamado,
  pessoaId: string,
): Promise<RespostaProntaDoChamado[]> {
  const nomes = await c.query<{ empresa: string; pessoa: string | null }>(
    `select e.nome as empresa, (select nome from pessoas where id = $1) as pessoa
       from empresas e where e.id = empresa_ativa()`,
    [pessoaId],
  );
  const contato = chamado.contato.nome.trim();
  const valores = {
    nome: contato,
    primeiro_nome: contato.split(/\s+/)[0] ?? contato,
    numero: String(chamado.numero),
    titulo: chamado.titulo,
    empresa: nomes.rows[0]?.empresa ?? "",
    responsavel: nomes.rows[0]?.pessoa ?? "",
  };
  return (await listarRespostasProntas(c, chamado.categoria?.id ?? null)).map((r) => ({
    ...r,
    texto: preencherRespostaPronta(r.texto, valores),
  }));
}
