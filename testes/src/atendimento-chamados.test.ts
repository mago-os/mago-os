/**
 * Chamados do atendimento (M11-01, decisão 0102): número por empresa, nada sem dono (regra 13), permissões pela área
 * atendimento (o gestor vê todos, o membro só os dele, quem é de outra área não vê), situações e datas, a mensagem do
 * cliente que reabre ou abre outro chamado, o fechamento sozinho, os webhooks só com ids e a auditoria sem o texto.
 */
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import {
  executarFerramentaDoAtendimento,
  fecharChamadosResolvidos,
  mensagemDoCliente,
  quemOlhaChamados,
} from "@mago-os/nucleo/atendimento";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import { quemOlhaContatos } from "@mago-os/nucleo/contatos";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import { catalogoDeModulos, permissoesNaEmpresa } from "@mago-os/nucleo/permissoes";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";

describe.skipIf(!bancoDisponivel)("atendimento: chamados", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let app: pg.Pool;
  let api: ApiDeTeste;
  const E: Record<string, string> = {};
  const P: Record<string, string> = {};
  const C: Record<string, string> = {};
  const K: Record<string, string> = {};
  let ip = 0;

  async function entrar(email: string): Promise<string> {
    ip += 1;
    const r = await api.app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.94.${ip}` },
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

  const pedir = (metodo: "GET" | "POST" | "DELETE", url: string, cookie: string, corpo?: unknown) =>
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

  const abrir = async (cookie: string, corpo: Record<string, unknown>) => {
    const r = await pedir("POST", "/atendimento/chamados", cookie, { contatoId: K.clara, ...corpo });
    expect(r.statusCode, r.body).toBe(201);
    return r.json().chamado as { id: string; numero: number; situacao: string; responsavel: { id: string } };
  };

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
    // A administradora entra primeiro: é ela quem cuida quando ninguém mais cuida.
    P.ana = await pessoa("Ana Admin", "ana@teste.invalid", "Um", "administrador", null);
    P.gil = await pessoa("Gil Gestor", "gil@teste.invalid", "Um", "gestor_area", "atendimento");
    P.mia = await pessoa("Mia Membro", "mia@teste.invalid", "Um", "funcionario", "atendimento");
    P.rui = await pessoa("Rui Membro", "rui@teste.invalid", "Um", "funcionario", "atendimento");
    P.vic = await pessoa("Vic Vendas", "vic@teste.invalid", "Um", "funcionario", "comercial");
    P.otto = await pessoa("Otto Outra", "otto@teste.invalid", "Dois", "administrador", null);
    for (const k of ["ana", "gil", "mia", "rui", "vic", "otto"]) C[k] = await entrar(`${k}@teste.invalid`);
    for (const [k, nome, tipo, empresa] of [
      ["clara", "Clara Moura", "pessoa", "Um"],
      ["acme", "Acme Ltda", "organizacao", "Um"],
      ["outra", "Contato da Dois", "pessoa", "Dois"],
    ] as const)
      K[k] = (
        await dono.query<{ id: string }>(
          "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, $2, $3, $4) returning id",
          [E[empresa], tipo, nome, empresa === "Um" ? P.ana : P.otto],
        )
      ).rows[0]?.id as string;
    const canal = (
      await dono.query<{ id: string }>(
        `insert into canais_de_contato (empresa_id, nome, provedor, situacao, identificador, criado_por, finalidade)
         values ($1, 'WhatsApp', 'evolution', 'conectado', '+5511900003333', $2, 'clientes') returning id`,
        [E.Um, P.ana],
      )
    ).rows[0]?.id as string;
    K.conversa = (
      await dono.query<{ id: string }>(
        `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador)
         values ($1, $2, $3, '+5511966667777') returning id`,
        [E.Um, canal, K.clara],
      )
    ).rows[0]?.id as string;
  });

  afterAll(async () => {
    await api?.fechar();
    await app?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("numera por empresa, nasce com quem abriu, avisa quem recebe e audita sem o texto", async () => {
    const a = await abrir(C.gil as string, {
      titulo: "Não consigo emitir a segunda via",
      descricao: "segredo do cliente",
    });
    expect(a).toMatchObject({ numero: 1, situacao: "novo", responsavel: { id: P.gil } });
    const b = await abrir(C.gil as string, { titulo: "Outro pedido", responsavelPessoaId: P.mia });
    expect(b).toMatchObject({ numero: 2, responsavel: { id: P.mia } });
    // A outra empresa começa do 1.
    const outra = await pedir("POST", "/atendimento/chamados", C.otto as string, {
      contatoId: K.outra,
      titulo: "Da Dois",
    });
    expect(outra.statusCode, outra.body).toBe(201);
    expect(outra.json().chamado.numero).toBe(1);

    const avisos = await dono.query("select pessoa_id, tipo from avisos where tipo = 'chamado_para_voce'");
    expect(avisos.rows).toEqual([{ pessoa_id: P.mia, tipo: "chamado_para_voce" }]);
    const auditoria = await dono.query<{ detalhes: unknown }>(
      "select detalhes from auditoria.eventos where acao = 'chamado.criou'",
    );
    expect(auditoria.rowCount).toBe(3);
    expect(JSON.stringify(auditoria.rows)).not.toContain("segredo");
  });

  it("o gestor vê todos, o membro só os dele, a outra área e a outra empresa não veem", async () => {
    const doGestor = await pedir("GET", "/atendimento/chamados", C.gil as string);
    expect(doGestor.json().chamados).toHaveLength(2);
    const daMia = await pedir("GET", "/atendimento/chamados", C.mia as string);
    expect(daMia.json().chamados.map((x: { numero: number }) => x.numero)).toEqual([2]);
    const doRui = await pedir("GET", "/atendimento/chamados", C.rui as string);
    expect(doRui.json().chamados).toEqual([]);
    expect((await pedir("GET", "/atendimento/chamados", C.vic as string)).statusCode).toBe(403);
    const daOutra = await pedir("GET", "/atendimento/chamados", C.otto as string);
    expect(daOutra.json().chamados.map((x: { numero: number }) => x.numero)).toEqual([1]);
    const primeiro = doGestor.json().chamados.find((x: { numero: number }) => x.numero === 1).id;
    expect((await pedir("GET", `/atendimento/chamados/${primeiro}`, C.otto as string)).statusCode).toBe(404);
    expect((await pedir("GET", `/atendimento/chamados/${primeiro}`, C.mia as string)).statusCode).toBe(404);
    // O membro não abre chamado para outra pessoa (deixaria de vê-lo).
    const passar = await pedir("POST", "/atendimento/chamados", C.mia as string, {
      contatoId: K.clara,
      titulo: "Para o Rui",
      responsavelPessoaId: P.rui,
    });
    expect(passar.statusCode).toBe(400);
  });

  it("nada sem dono: o banco recusa responsável inativo e o sistema cai no gestor da área", async () => {
    await expect(
      comEmpresa(app, E.Um as string, (c) =>
        c.query(
          `insert into chamados (empresa_id, numero, titulo, contato_id, responsavel_pessoa_id, origem)
           values (empresa_ativa(), 99, 'x', $1, $2, 'api')`,
          [K.clara, P.otto],
        ),
      ),
    ).rejects.toThrow(/responsável/);
    const r = await pedir("POST", "/atendimento/chamados", C.ana as string, {
      contatoId: K.clara,
      titulo: "Para alguém da outra empresa",
      responsavelPessoaId: P.otto,
    });
    expect(r.statusCode).toBe(400);
  });

  it("situações: a ação da equipe abre, a resposta marca a primeira resposta, resolver e reabrir acertam as datas", async () => {
    const ch = await abrir(C.gil as string, { titulo: "Fatura errada", prioridade: "alta" });
    const nota = await pedir("POST", `/atendimento/chamados/${ch.id}/escrever`, C.gil as string, {
      tipo: "nota",
      texto: "conferir com o financeiro",
    });
    expect(nota.json().chamado).toMatchObject({ situacao: "aberto", primeiraRespostaEm: null });
    const resposta = await pedir("POST", `/atendimento/chamados/${ch.id}/escrever`, C.gil as string, {
      tipo: "resposta",
      texto: "Já estamos vendo.",
    });
    expect(resposta.json().chamado.primeiraRespostaEm).not.toBeNull();
    const resolvido = await pedir("POST", `/atendimento/chamados/${ch.id}`, C.gil as string, {
      situacao: "resolvido",
    });
    expect(resolvido.json().chamado).toMatchObject({ situacao: "resolvido" });
    expect(resolvido.json().chamado.resolvidoEm).not.toBeNull();

    // O cliente responde: o resolvido reabre e o responsável é avisado.
    const r = await comEmpresa(app, E.Um as string, (c) =>
      mensagemDoCliente(c, ch.id, "ainda não funcionou"),
    );
    expect(r).toEqual({ chamadoId: ch.id, reabriu: true, novo: false });
    const visto = await pedir("GET", `/atendimento/chamados/${ch.id}`, C.gil as string);
    expect(visto.json().chamado).toMatchObject({ situacao: "aberto", resolvidoEm: null });
    expect(visto.json().acontecimentos.map((x: { tipo: string }) => x.tipo)).toEqual([
      "criou",
      "nota",
      "resposta",
      "mudou",
      "mensagem_do_cliente",
      "reabriu",
    ]);
  });

  it("fecha sozinho depois dos dias da empresa, e a mensagem no fechado abre outro chamado ligado", async () => {
    const ch = await abrir(C.gil as string, { titulo: "Senha do portal", responsavelPessoaId: P.mia });
    const c = await pedir("POST", "/atendimento/configuracao", C.gil as string, { diasParaFechar: 2 });
    expect(c.statusCode, c.body).toBe(200);
    expect(
      (await pedir("POST", "/atendimento/configuracao", C.mia as string, { diasParaFechar: 5 })).statusCode,
    ).toBe(403);
    await pedir("POST", `/atendimento/chamados/${ch.id}`, C.mia as string, { situacao: "resolvido" });
    // Um dia depois ainda não fecha; três dias depois, fecha.
    expect(await fecharChamadosResolvidos(app, new Date(Date.now() + 86_400_000))).toBe(0);
    expect(await fecharChamadosResolvidos(app, new Date(Date.now() + 3 * 86_400_000))).toBeGreaterThanOrEqual(
      1,
    );
    const fechado = await pedir("GET", `/atendimento/chamados/${ch.id}`, C.mia as string);
    expect(fechado.json().chamado.situacao).toBe("fechado");
    expect(fechado.json().acontecimentos.at(-1)).toMatchObject({
      tipo: "fechou_sozinho",
      autor: { tipo: "sistema" },
    });
    // Fechado não muda e não recebe resposta.
    expect(
      (await pedir("POST", `/atendimento/chamados/${ch.id}`, C.mia as string, { prioridade: "alta" }))
        .statusCode,
    ).toBe(400);
    const r = await comEmpresa(app, E.Um as string, (k) => mensagemDoCliente(k, ch.id, "voltou a dar erro"));
    expect(r.novo).toBe(true);
    const novo = await pedir("GET", `/atendimento/chamados/${r.chamadoId}`, C.mia as string);
    expect(novo.json().chamado).toMatchObject({
      situacao: "novo",
      responsavel: { id: P.mia },
      chamadoAnterior: { id: ch.id },
    });
  });

  it("liga conversas e itens, filtra por eles e passa para outra pessoa com aviso", async () => {
    const ch = await abrir(C.gil as string, { titulo: "Dúvida no contrato", organizacaoId: K.acme });
    const ligar = await pedir("POST", `/atendimento/chamados/${ch.id}/conversas`, C.gil as string, {
      conversaId: K.conversa,
      ligar: true,
    });
    expect(ligar.json().chamado.conversaIds).toEqual([K.conversa]);
    const porConversa = await pedir("GET", `/atendimento/chamados?conversaId=${K.conversa}`, C.gil as string);
    expect(porConversa.json().chamados.map((x: { id: string }) => x.id)).toEqual([ch.id]);
    const porOrganizacao = await pedir(
      "GET",
      `/atendimento/chamados?organizacaoId=${K.acme}`,
      C.gil as string,
    );
    expect(porOrganizacao.json().chamados).toHaveLength(1);
    const passar = await pedir("POST", `/atendimento/chamados/${ch.id}`, C.gil as string, {
      responsavelPessoaId: P.rui,
    });
    expect(passar.json().chamado.responsavel.id).toBe(P.rui);
    const aviso = await dono.query(
      "select texto from avisos where pessoa_id = $1 and tipo = 'chamado_para_voce'",
      [P.rui],
    );
    expect(aviso.rows[0]?.texto).toContain("passado para você");
    // A conversa da outra empresa não entra.
    const daOutra = await pedir("POST", `/atendimento/chamados/${ch.id}/conversas`, C.gil as string, {
      conversaId: K.outra,
      ligar: true,
    });
    expect(daOutra.statusCode).toBe(400);
  });

  it("o histórico do contato mostra os chamados que quem olha vê", async () => {
    const r = await pedir("GET", `/contatos/${K.clara}/historico?grupo=atendimento`, C.gil as string);
    expect(r.statusCode, r.body).toBe(200);
    const itens = r.json().itens as { tipo: string; titulo: string; link: { tipo: string } }[];
    expect(itens.some((i) => i.tipo === "chamado_aberto" && i.titulo.startsWith("Chamado #1 aberto"))).toBe(
      true,
    );
    expect(itens.some((i) => i.tipo === "chamado_resolvido")).toBe(true);
    expect(itens.every((i) => i.link.tipo === "chamado")).toBe(true);
    // Quem não é do atendimento não vê os chamados no histórico.
    const vic = await pedir("GET", `/contatos/${K.clara}/historico?grupo=atendimento`, C.vic as string);
    if (vic.statusCode === 200) expect(vic.json().itens).toEqual([]);
  });

  it("webhooks do chamado levam só ids e situações", async () => {
    const w = await pedir("POST", "/empresa/webhooks", C.ana as string, {
      nome: "n8n",
      url: "https://n8n.exemplo.com.br/webhook",
      eventos: ["chamado.criado", "chamado.mudou_de_situacao", "chamado.resolvido"],
    });
    expect(w.statusCode, w.body).toBe(201);
    const webhookId = w.json().webhook.id as string;
    const ch = await abrir(C.gil as string, { titulo: "Texto que não pode sair", descricao: "nada disto" });
    await pedir("POST", `/atendimento/chamados/${ch.id}`, C.gil as string, { situacao: "resolvido" });
    const e = await dono.query<{ evento: string; corpo: { dados: Record<string, unknown> } }>(
      "select evento, corpo from entregas_de_webhook where webhook_id = $1 order by criada_em, id",
      [webhookId],
    );
    expect(e.rows.map((x) => `${x.evento}:${x.corpo.dados.id}`)).toEqual([
      `chamado.criado:${ch.id}`,
      `chamado.mudou_de_situacao:${ch.id}`,
      `chamado.resolvido:${ch.id}`,
    ]);
    expect(JSON.stringify(e.rows)).not.toContain("não pode sair");
  });

  it("anexos: PDF e imagem conferidos, na linha do tempo, e a outra empresa não baixa", async () => {
    const ch = await abrir(C.gil as string, { titulo: "Erro na tela" });
    const pdf = Buffer.from("%PDF-1.4\n%%EOF").toString("base64");
    const r = await pedir("POST", `/atendimento/chamados/${ch.id}/anexos`, C.gil as string, {
      nome: "print.pdf",
      tipo: "application/pdf",
      arquivo: pdf,
    });
    expect(r.statusCode, r.body).toBe(201);
    const anexo = r.json().anexos[0];
    expect(anexo).toMatchObject({ nome: "print.pdf", tipo: "application/pdf" });
    expect(r.json().acontecimentos.at(-1)).toMatchObject({ tipo: "anexou", autor: { tipo: "pessoa" } });
    const falso = await pedir("POST", `/atendimento/chamados/${ch.id}/anexos`, C.gil as string, {
      nome: "nao.png",
      tipo: "image/png",
      arquivo: pdf,
    });
    expect(falso.statusCode).toBe(400);
    expect(
      (await pedir("GET", `/atendimento/chamados/${ch.id}/anexos/${anexo.id}`, C.gil as string)).statusCode,
    ).toBe(302);
    expect(
      (await pedir("GET", `/atendimento/chamados/${ch.id}/anexos/${anexo.id}`, C.otto as string)).statusCode,
    ).toBe(404);
    await pedir("POST", `/atendimento/chamados/${ch.id}`, C.gil as string, { situacao: "fechado" });
    const fechado = await pedir("POST", `/atendimento/chamados/${ch.id}/anexos`, C.gil as string, {
      nome: "depois.pdf",
      tipo: "application/pdf",
      arquivo: pdf,
    });
    expect(fechado.statusCode).toBe(400);
  });

  it("apagar anexo: quem anexou apaga o seu, o administrador e o gestor apagam qualquer um, e o arquivo sai", async () => {
    // A Mia é a responsável: o membro vê o chamado que é dele.
    const ch = await abrir(C.gil as string, { titulo: "Print com dado errado", responsavelPessoaId: P.mia });
    const pdf = Buffer.from("%PDF-1.4\n%%EOF").toString("base64");
    const anexar = async (quem: string, nome: string) => {
      const r = await pedir("POST", `/atendimento/chamados/${ch.id}/anexos`, C[quem] as string, {
        nome,
        tipo: "application/pdf",
        arquivo: pdf,
      });
      expect(r.statusCode, r.body).toBe(201);
      return (r.json().anexos as { id: string; nome: string }[]).find((a) => a.nome === nome)?.id as string;
    };
    const daMia = await anexar("mia", "da-mia.pdf");
    const doGil = await anexar("gil", "do-gil.pdf");
    const ficha = (await pedir("GET", `/atendimento/chamados/${ch.id}`, C.mia as string)).json();
    expect(ficha.anexos.find((a: { id: string }) => a.id === daMia).enviadoPor).toMatchObject({
      id: P.mia,
      lado: "equipe",
    });
    const apagar = (quem: string, anexo: string) =>
      pedir("DELETE", `/atendimento/chamados/${ch.id}/anexos/${anexo}`, C[quem] as string);
    // O membro não apaga o do outro; a outra empresa e quem não é do atendimento, nada.
    const recusa = await apagar("mia", doGil);
    expect(recusa.statusCode).toBe(400);
    expect(recusa.json().message).toContain("Só quem anexou");
    expect((await apagar("otto", daMia)).statusCode).toBe(404);
    expect((await apagar("vic", daMia)).statusCode).toBe(403);
    // Quem anexou apaga o seu: some da ficha, fica na linha do tempo e o arquivo vai para a fila que apaga.
    const caminho = (
      await dono.query<{ caminho: string }>("select caminho from anexos_de_chamado where id = $1", [daMia])
    ).rows[0]?.caminho;
    const r = await apagar("mia", daMia);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().anexos.map((a: { nome: string }) => a.nome)).toEqual(["do-gil.pdf"]);
    expect(r.json().acontecimentos.at(-1)).toMatchObject({ tipo: "apagou_anexo", autor: { tipo: "pessoa" } });
    const fila = await dono.query("select 1 from arquivos_para_apagar where caminho = $1", [caminho]);
    expect(fila.rowCount).toBe(1);
    expect((await apagar("mia", daMia)).statusCode).toBe(404);
    const auditoria = await dono.query<{ detalhes: unknown }>(
      "select detalhes from auditoria.eventos where acao = 'chamado.apagou_anexo'",
    );
    expect(auditoria.rows[0]?.detalhes).toEqual({ anexoId: daMia });
    // A administradora apaga o de outra pessoa.
    expect((await apagar("ana", doGil)).statusCode).toBe(200);
  });

  it("ferramentas dos agentes: o alcance de quem pediu vale, e abrir fica com quem pediu", async () => {
    const permissoes = await permissoesNaEmpresa(app, P.mia as string, E.Um as string, catalogoDeModulos());
    if (!permissoes) throw new Error("sem permissões");
    const agente = (
      await dono.query<{ id: string }>(
        "insert into agentes (empresa_id, nome, responsavel_id) values ($1, 'Suporte', $2) returning id",
        [E.Um, P.gil],
      )
    ).rows[0]?.id as string;
    // O membro só vê os próprios contatos (decisão 0045): o agente que age por ela também.
    const daMia = (
      await dono.query<{ id: string }>(
        "insert into contatos (empresa_id, tipo, nome, criado_por, responsavel_id) values ($1, 'pessoa', 'Bia da Mia', $2, $2) returning id",
        [E.Um, P.mia],
      )
    ).rows[0]?.id as string;
    const ctx = {
      poolApp: app,
      empresaId: E.Um as string,
      agenteId: agente,
      autorId: P.mia as string,
      olham: (acao: "ver" | "criar" | "editar" | "aprovar") => [
        quemOlhaChamados(permissoes, P.mia as string, acao),
      ],
      olhamContatos: [quemOlhaContatos(permissoes, P.mia as string, "ver")],
      origem: { canal: "painel" as const, ip: null, aparelho: null },
      rastreio: null,
      detalhes: {},
      log: { error() {}, warn() {} },
      externo: false,
    };
    const lista = await executarFerramentaDoAtendimento(ctx, "listar_chamados", {});
    const visiveis = lista.chamados as { responsavel: { id: string } }[];
    expect(visiveis.length).toBeGreaterThan(0);
    expect(visiveis.every((x) => x.responsavel.id === P.mia)).toBe(true);
    const aberto = await executarFerramentaDoAtendimento(ctx, "abrir_chamado", {
      titulo: "Aberto pelo agente",
      contatoId: daMia,
    });
    expect(aberto.chamado).toMatchObject({ origem: "agente", responsavel: { id: P.mia }, situacao: "novo" });
    const id = (aberto.chamado as { id: string }).id;
    // O agente agiu por ela: ela é avisada, mesmo sendo quem pediu.
    const aviso = await dono.query("select 1 from avisos where pessoa_id = $1 and link like $2", [
      P.mia,
      `%${id}`,
    ]);
    expect(aviso.rowCount).toBe(1);
    await expect(
      executarFerramentaDoAtendimento(ctx, "abrir_chamado", {
        titulo: "Para o Rui",
        contatoId: daMia,
        responsavelPessoaId: P.rui,
      }),
    ).rejects.toThrow(/fiquem com ele/);
    const nota = await executarFerramentaDoAtendimento(ctx, "escrever_nota_no_chamado", {
      chamadoId: id,
      texto: "Verificar o boleto",
    });
    expect(nota.chamado).toMatchObject({ situacao: "aberto", primeiraRespostaEm: null });
    const mudou = await executarFerramentaDoAtendimento(ctx, "mudar_situacao_do_chamado", {
      chamadoId: id,
      situacao: "esperando_cliente",
    });
    expect(mudou.chamado).toMatchObject({ situacao: "esperando_cliente" });
    const visto = await executarFerramentaDoAtendimento(ctx, "ver_chamado", { chamadoId: id });
    expect((visto.acontecimentos as { autor: { tipo: string } }[]).at(-1)?.autor.tipo).toBe("agente");
    // Um chamado do Gil não aparece para o agente que age pela Mia.
    const doGil = await abrir(C.gil as string, { titulo: "Só do Gil" });
    await expect(
      executarFerramentaDoAtendimento(ctx, "ver_chamado", { chamadoId: doGil.id }),
    ).rejects.toThrow(/não encontrado/);
  });
});
