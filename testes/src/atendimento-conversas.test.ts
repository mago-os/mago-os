/**
 * O chamado a partir das conversas (M11-04, decisão 0105): o botão "Abrir chamado" da caixa (uma vez só por conversa),
 * as mensagens novas da conversa no chamado em andamento (as do cliente e as da equipe, sem repetir), o canal de
 * suporte (a conversa atendida por pessoas vira chamado; a conversa resolvida não fecha o chamado; a conversa nova do
 * mesmo contato continua nele), a passagem do agente num canal de suporte e o isolamento entre empresas.
 */
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import {
  INSTRUCOES_DO_SUPORTE,
  instrucoesDoAtendimento,
  passarParaUmaPessoa,
  receberMensagem,
} from "@mago-os/nucleo/conversas";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";

interface ChamadoVisto {
  id: string;
  numero: number;
  titulo: string;
  descricao: string;
  situacao: string;
  origem: string;
  responsavel: { id: string };
  categoria: { id: string } | null;
  naFila: boolean;
  conversaIds: string[];
  primeiraRespostaEm: string | null;
  chamadoAnterior: { id: string } | null;
}

describe.skipIf(!bancoDisponivel)("atendimento: o chamado a partir das conversas", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let app: pg.Pool;
  let api: ApiDeTeste;
  const E: Record<string, string> = {};
  const P: Record<string, string> = {};
  const C: Record<string, string> = {};
  const K: Record<string, string> = {};
  let ip = 0;
  let provedor = 0;

  async function entrar(email: string): Promise<string> {
    ip += 1;
    const r = await api.app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.96.${ip}` },
      payload: JSON.stringify({ email, password: SENHA }),
    });
    expect(r.statusCode, r.body).toBe(200);
    await dono.query(
      "update acesso.sessoes set dois_fatores_em = now(), dois_fatores_metodo = 'passkey' where pessoa_id = (select id from pessoas where email = $1)",
      [email],
    );
    await dono.query(
      "insert into acesso.passkeys (pessoa_id, chave_publica, credencial_id, tipo_aparelho) select id, 'c', $1, 'multiDevice' from pessoas where email = $1 on conflict do nothing",
      [email],
    );
    return ([] as string[])
      .concat(r.headers["set-cookie"] ?? [])
      .map((c) => c.split(";")[0])
      .join("; ");
  }

  const pedir = (metodo: "GET" | "POST", url: string, cookie: string, corpo?: unknown) =>
    api.app.inject({
      method: metodo,
      url,
      headers: { cookie, origin: SITE, ...(corpo ? { "content-type": "application/json" } : {}) },
      ...(corpo ? { payload: JSON.stringify(corpo) } : {}),
    });

  async function pessoa(
    nome: string,
    email: string,
    empresa: string,
    perfil: "administrador" | "gestor_area" | "funcionario",
    area: string | null,
  ) {
    const p = await dono.query<{ id: string }>(
      "insert into pessoas (nome, email, email_verificado) values ($1, $2, true) returning id",
      [nome, email],
    );
    const id = p.rows[0]?.id as string;
    await dono.query(
      "insert into acesso.credenciais (pessoa_id, provedor, conta_no_provedor, senha) values ($1, 'credential', $2, $3)",
      [id, id, await embaralharSenha(SENHA)],
    );
    await dono.query(
      `insert into vinculos (empresa_id, pessoa_id, perfil, area, situacao, convidado_em, entrou_em)
         values ($1, $2, $3, $4, 'ativo', now(), now())`,
      [E[empresa], id, perfil, area],
    );
    return id;
  }

  async function canal(nome: string, numero: string, empresa = "Um", finalidade = "clientes") {
    return (
      await dono.query<{ id: string }>(
        `insert into canais_de_contato (empresa_id, nome, provedor, situacao, identificador, criado_por, finalidade)
         values ($1, $2, 'evolution', 'conectado', $3, $4, $5) returning id`,
        [E[empresa], nome, numero, empresa === "Um" ? P.ana : P.otto, finalidade],
      )
    ).rows[0]?.id as string;
  }

  /** O cliente escreve no WhatsApp (o aviso da Evolution, dentro da empresa). */
  const chega = (canalId: string, telefone: string, texto: string, idNoProvedor?: string) =>
    comEmpresa(app, E.Um as string, (c) =>
      receberMensagem(c, {
        canalId,
        identificador: telefone,
        tipo: "texto",
        texto,
        idNoProvedor: idNoProvedor ?? `msg-${++provedor}`,
      }),
    );

  const ver = async (id: string, cookie = C.ana as string) => {
    const r = await pedir("GET", `/atendimento/chamados/${id}`, cookie);
    expect(r.statusCode, r.body).toBe(200);
    return r.json() as {
      chamado: ChamadoVisto;
      acontecimentos: { tipo: string; texto: string | null; detalhes: Record<string, unknown> }[];
    };
  };

  const chamadosDaConversa = async (conversaId: string) =>
    (
      await dono.query<{ id: string; situacao: string }>(
        `select ch.id, ch.situacao from conversas_de_chamado cc join chamados ch on ch.id = cc.chamado_id
          where cc.conversa_id = $1 order by ch.criado_em`,
        [conversaId],
      )
    ).rows;

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    app = new pg.Pool({ connectionString: banco.urlApp });
    api = await montarApiDeTeste(banco, { modelos: modelosFalsos([]) });
    for (const nome of ["Um", "Dois"]) {
      const e = await dono.query<{ id: string }>("insert into empresas (nome) values ($1) returning id", [
        nome,
      ]);
      E[nome] = e.rows[0]?.id as string;
    }
    P.ana = await pessoa("Ana Admin", "ana@conv.invalid", "Um", "administrador", null);
    P.gil = await pessoa("Gil Gestor", "gil@conv.invalid", "Um", "gestor_area", "atendimento");
    P.mia = await pessoa("Mia Membro", "mia@conv.invalid", "Um", "funcionario", "atendimento");
    P.otto = await pessoa("Otto Outra", "otto@conv.invalid", "Dois", "administrador", null);
    for (const k of ["ana", "gil", "mia", "otto"]) C[k] = await entrar(`${k}@conv.invalid`);
    K.clara = (
      await dono.query<{ id: string }>(
        "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', 'Clara Moura', $2) returning id",
        [E.Um, P.ana],
      )
    ).rows[0]?.id as string;
    await dono.query(
      `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal)
       values ($1, $2, 'telefone', '+5511966668888', true)`,
      [E.Um, K.clara],
    );
    K.comercial = await canal("WhatsApp comercial", "+5511900001111");
    K.suporte = await canal("WhatsApp do suporte", "+5511900002222");
    K.daDois = await canal("WhatsApp da Dois", "+5511900003333", "Dois");
  });

  afterAll(async () => {
    await api?.fechar();
    await app?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("o botão abre o chamado uma vez só, com as últimas mensagens, e a conversa segue nele", async () => {
    const primeira = await chega(
      K.comercial as string,
      "+5511966668888",
      "Oi, comprei e o produto veio quebrado",
    );
    const conversa = primeira.conversaId;
    K.conversaComercial = conversa;
    // No canal comum, a mensagem do cliente não abre chamado sozinha.
    expect(await chamadosDaConversa(conversa)).toEqual([]);
    await chega(K.comercial as string, "+5511966668888", "Mandei a foto por e-mail");

    const r = await pedir("POST", `/atendimento/conversas/${conversa}/chamado`, C.gil as string, {});
    expect(r.statusCode, r.body).toBe(201);
    const { chamado, novo } = r.json() as { chamado: ChamadoVisto; novo: boolean };
    expect(novo).toBe(true);
    expect(chamado).toMatchObject({
      titulo: "Mandei a foto por e-mail",
      origem: "conversa",
      conversaIds: [conversa],
      responsavel: { id: P.gil },
    });
    expect(chamado.descricao).toMatch(/^Últimas mensagens da conversa:\nCliente \(.+\): Oi, comprei/);
    expect(chamado.descricao).toMatch(/Cliente \(.+\): Mandei a foto por e-mail$/);

    // De novo: devolve o mesmo, sem abrir outro. Pela rota comum, também não abre.
    const deNovo = await pedir("POST", `/atendimento/conversas/${conversa}/chamado`, C.mia as string, {
      titulo: "Outro título",
    });
    expect(deNovo.statusCode, deNovo.body).toBe(200);
    expect(deNovo.json()).toMatchObject({ novo: false, chamado: { id: chamado.id } });
    const pelaRota = await pedir("POST", "/atendimento/chamados", C.gil as string, {
      titulo: "Repetido",
      contatoId: K.clara,
      conversaId: conversa,
    });
    expect(pelaRota.statusCode).toBe(400);
    expect(pelaRota.json().message).toBe(`Essa conversa já tem o chamado #${chamado.numero} em andamento.`);
    expect(await chamadosDaConversa(conversa)).toHaveLength(1);

    // A mensagem nova do cliente entra no chamado, uma vez só (o provedor manda o aviso de novo).
    await chega(K.comercial as string, "+5511966668888", "Alguma novidade?", "repetida-1");
    await chega(K.comercial as string, "+5511966668888", "Alguma novidade?", "repetida-1");
    // A resposta da equipe pela caixa também entra, e conta como a primeira resposta.
    const resposta = await pedir("POST", `/conversas-com-contatos/${conversa}/mensagens`, C.mia as string, {
      texto: "Oi, Clara! Já vamos trocar.",
    });
    expect(resposta.statusCode, resposta.body).toBe(201);
    const visto = await ver(chamado.id);
    const daConversa = visto.acontecimentos.filter(
      (a) => a.tipo === "mensagem_do_cliente" || a.tipo === "resposta",
    );
    expect(daConversa.map((a) => [a.tipo, a.texto])).toEqual([
      ["mensagem_do_cliente", "Alguma novidade?"],
      ["resposta", "Oi, Clara! Já vamos trocar."],
    ]);
    expect(daConversa[1]?.detalhes).toMatchObject({
      canal: "conversa",
      conversaId: conversa,
      pelaCaixa: true,
    });
    expect(visto.chamado.primeiraRespostaEm).not.toBeNull();
    expect(visto.chamado.situacao).toBe("aberto");

    // A resposta pelo próprio chamado (M11-03) não entra duas vezes.
    const peloChamado = await pedir("POST", `/atendimento/chamados/${chamado.id}/escrever`, C.gil as string, {
      tipo: "resposta",
      texto: "A troca sai amanhã.",
      canal: "conversa",
    });
    expect(peloChamado.statusCode, peloChamado.body).toBe(200);
    const depois = await ver(chamado.id);
    expect(depois.acontecimentos.filter((a) => a.texto === "A troca sai amanhã.")).toHaveLength(1);
  });

  it("o cliente que escreve no chamado de outra pessoa gera um aviso a ela, no máximo um a cada 5 minutos", async () => {
    const conversa = K.conversaComercial as string;
    // A conversa fica com a Mia; o chamado é do Gil.
    await dono.query("update conversas_com_contatos set dono_id = $2 where id = $1", [conversa, P.mia]);
    await dono.query("delete from avisos where tipo = 'mensagem_no_chamado'");
    await chega(K.comercial as string, "+5511966668888", "Oi de novo");
    await chega(K.comercial as string, "+5511966668888", "Estão aí?");
    const avisos = await dono.query<{ pessoa_id: string; texto: string }>(
      "select pessoa_id, texto from avisos where tipo = 'mensagem_no_chamado'",
    );
    expect(avisos.rows).toEqual([
      { pessoa_id: P.gil, texto: expect.stringMatching(/^Chamado #\d+: o cliente Clara/) },
    ]);
    // O texto do aviso nunca leva o que o cliente escreveu.
    expect(avisos.rows[0]?.texto).not.toMatch(/Estão aí/);
  });

  it("quem não vê a conversa não abre o chamado dela, e outra empresa nem a encontra", async () => {
    const conversa = K.conversaComercial as string;
    const outra = await pedir("POST", `/atendimento/conversas/${conversa}/chamado`, C.otto as string, {});
    expect(outra.statusCode).toBe(404);
    const invalido = await pedir("POST", "/atendimento/conversas/nao-e-id/chamado", C.gil as string, {});
    expect(invalido.statusCode).toBe(404);
  });

  it("o número da equipe não vira canal de suporte; o canal de suporte guarda a categoria", async () => {
    const equipe = await canal("WhatsApp da equipe", "+5511900004444", "Um", "equipe");
    const recusado = await pedir("POST", `/canais/${equipe}`, C.ana as string, {
      chamados: { categoriaId: null, filaId: null },
    });
    expect(recusado.statusCode).toBe(400);
    const cat = await pedir("POST", "/atendimento/categorias", C.ana as string, { nome: "Suporte técnico" });
    expect(cat.statusCode, cat.body).toBe(201);
    K.categoria = cat.json().categoria.id;
    const ligado = await pedir("POST", `/canais/${K.suporte}`, C.ana as string, {
      chamados: { categoriaId: K.categoria, filaId: null },
    });
    expect(ligado.statusCode, ligado.body).toBe(200);
    expect(ligado.json().canal.chamados).toEqual({ categoriaId: K.categoria, filaId: null });
    const auditoria = await dono.query("select 1 from auditoria.eventos where acao = 'canal.mudou_chamados'");
    expect(auditoria.rowCount).toBe(1);
  });

  it("no canal de suporte, a conversa vira chamado; resolvida, o chamado segue; a conversa nova continua nele", async () => {
    const primeira = await chega(K.suporte as string, "+5511966668888", "O sistema não abre desde ontem");
    const conversa = primeira.conversaId;
    const [ligado] = await chamadosDaConversa(conversa);
    expect(ligado).toBeDefined();
    // M11-05: no canal de suporte, o agente responde só com a base e passa para uma pessoa quando ela não resolve.
    const empresa = (
      await dono.query<{ empresa_id: string }>(
        "select empresa_id from conversas_com_contatos where id = $1",
        [conversa],
      )
    ).rows[0]?.empresa_id as string;
    const instrucoes = await comEmpresa(app, empresa, (c) =>
      instrucoesDoAtendimento(c, conversa, "Atendimento"),
    );
    expect(instrucoes).toContain(INSTRUCOES_DO_SUPORTE);
    expect(INSTRUCOES_DO_SUPORTE).toMatch(/consultar_base_de_conhecimento/);
    expect(INSTRUCOES_DO_SUPORTE).toMatch(/passar_para_uma_pessoa/);
    const comercial = await comEmpresa(app, empresa, (c) =>
      instrucoesDoAtendimento(c, K.conversaComercial as string, "Atendimento"),
    );
    expect(comercial).not.toContain("canal de suporte");
    const visto = await ver(ligado?.id as string);
    expect(visto.chamado).toMatchObject({
      titulo: "O sistema não abre desde ontem",
      descricao: "O sistema não abre desde ontem",
      origem: "conversa",
      categoria: { id: K.categoria },
    });
    // A primeira mensagem fica na descrição, não repete na linha do tempo; a próxima entra.
    await chega(K.suporte as string, "+5511966668888", "Aparece uma tela branca");
    const depois = await ver(ligado?.id as string);
    expect(depois.acontecimentos.filter((a) => a.tipo === "mensagem_do_cliente").map((a) => a.texto)).toEqual(
      ["Aparece uma tela branca"],
    );
    // A conversa sem dono ficou com o responsável pelo chamado (nada sem dono).
    if (!visto.chamado.naFila) {
      const cv = await dono.query<{ dono_id: string }>(
        "select dono_id from conversas_com_contatos where id = $1",
        [conversa],
      );
      expect(cv.rows[0]?.dono_id).toBe(visto.chamado.responsavel.id);
    }

    // A conversa resolvida não mexe no chamado; passada a folga, a conversa nova do mesmo contato continua nele.
    await dono.query(
      "update conversas_com_contatos set situacao = 'resolvida', resolvida_em = now() - interval '2 hours' where id = $1",
      [conversa],
    );
    expect((await chamadosDaConversa(conversa))[0]?.situacao).not.toBe("fechado");
    const nova = await chega(K.suporte as string, "+5511966668888", "Voltou a acontecer");
    expect(nova.conversaId).not.toBe(conversa);
    expect(await chamadosDaConversa(nova.conversaId)).toEqual([
      { id: ligado?.id, situacao: expect.any(String) },
    ]);
    const final = await ver(ligado?.id as string);
    expect(final.chamado.conversaIds.sort()).toEqual([conversa, nova.conversaId].sort());
    expect(final.acontecimentos.at(-1)).toMatchObject({
      tipo: "mensagem_do_cliente",
      texto: "Voltou a acontecer",
    });

    // Fechado o chamado, a mensagem seguinte abre outro, ligado ao anterior.
    await dono.query(
      "update chamados set situacao = 'fechado', resolvido_em = now(), fechado_em = now() where id = $1",
      [ligado?.id],
    );
    await chega(K.suporte as string, "+5511966668888", "Agora é outro problema");
    const ambos = await chamadosDaConversa(nova.conversaId);
    expect(ambos).toHaveLength(2);
    const segundo = await ver(ambos[1]?.id as string);
    expect(segundo.chamado.chamadoAnterior?.id).toBe(ligado?.id);
  });

  it("no canal de suporte com agente, o chamado nasce na passagem para uma pessoa, com o resumo", async () => {
    // A conversa que o agente atende (com_agente), como o canal com agente faz na primeira mensagem.
    const tel = "+5511955554444";
    const davi = (
      await dono.query<{ id: string }>(
        "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', 'Davi Lopes', $2) returning id",
        [E.Um, P.ana],
      )
    ).rows[0]?.id as string;
    await dono.query(
      `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador, com_agente)
       values ($1, $2, $3, $4, true)`,
      [E.Um, K.suporte, davi, tel],
    );
    const r = await chega(K.suporte as string, tel, "Quero cancelar meu plano");
    const conversa = r.conversaId;
    // Com o agente atendendo, a conversa ainda não vira chamado.
    expect(await chamadosDaConversa(conversa)).toEqual([]);
    await dono.query("delete from avisos where tipo = 'conversa_precisa_de_pessoa'");
    await comEmpresa(app, E.Um as string, (c) =>
      passarParaUmaPessoa(c, conversa, {
        motivo: "pediu_pessoa",
        resumo: "Cliente quer cancelar o plano anual.",
      }),
    );
    const [ch] = await chamadosDaConversa(conversa);
    expect(ch).toBeDefined();
    const visto = await ver(ch?.id as string);
    expect(visto.chamado.descricao).toMatch(/^Resumo do agente: Cliente quer cancelar o plano anual\./);
    expect(visto.chamado.descricao).toMatch(/Cliente \(.+\): Quero cancelar meu plano/);
    // Os avisos do chamado substituem os da passagem, e o prazo de assumir não escala.
    const avisos = await dono.query("select 1 from avisos where tipo = 'conversa_precisa_de_pessoa'");
    expect(avisos.rowCount).toBe(0);
    const cv = await dono.query<{ escalada_em: Date | null }>(
      "select escalada_em from conversas_com_contatos where id = $1",
      [conversa],
    );
    expect(cv.rows[0]?.escalada_em).not.toBeNull();
    const prazo = await dono.query<{ responder_ate: Date | null }>(
      "select responder_ate from chamados where id = $1",
      [ch?.id],
    );
    expect(prazo.rows[0]?.responder_ate).not.toBeNull();
  });

  it("a mensagem da outra empresa nunca entra num chamado desta", async () => {
    const r = await comEmpresa(app, E.Dois as string, (c) =>
      receberMensagem(c, {
        canalId: K.daDois as string,
        identificador: "+5511966668888",
        tipo: "texto",
        texto: "Oi",
      }),
    );
    expect(await chamadosDaConversa(r.conversaId)).toEqual([]);
    const daUm = await dono.query("select 1 from chamados where empresa_id = $1", [E.Dois]);
    expect(daUm.rowCount).toBe(0);
  });
});
