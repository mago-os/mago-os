/**
 * Propostas com aceite simples (M9-08, decisão 0076): o rascunho do negócio com o preço do momento; mudar o rascunho
 * e a versão nova da enviada (a anterior fica substituída e o link dela para); o PDF com a impressão digital; enviar
 * pela conversa; a página pública (vista, o código pela conversa, o código errado e a trava, o limite de códigos, o
 * aceite com as provas e o comprovante, o negócio ganho, o projeto e o aviso; aceitar duas vezes); a recusa; o link
 * vencido e o inventado; o isolamento entre empresas; e apagar só o rascunho da primeira versão (ajuste da M9-08,
 * decisão 0098).
 */
import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Proposta } from "@mago-os/contratos";
import { criarLogin, criarPoolDoLogin, embaralharSenha, registrarRotasDoLogin } from "@mago-os/nucleo/acesso";
import { antivirusDeTeste } from "@mago-os/nucleo/anexos/antivirus";
import { criarDepositoEmDisco } from "@mago-os/nucleo/anexos/deposito";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { criarCanal, receberMensagem, registrarRotasDasConversas } from "@mago-os/nucleo/conversas";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import { catalogoDeModulos, criarVerificador } from "@mago-os/nucleo/permissoes";
import { registrarRotasDasPropostas, registrarRotasDeVendas } from "@mago-os/nucleo/vendas";
import Fastify, { type FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const SITE = "https://teste.osmago.invalid";
const SENHA = "uma frase longa e boa para entrar";
const SEGREDO = "segredo-de-teste-com-mais-de-32-caracteres";

describe.skipIf(!bancoDisponivel)("propostas com aceite simples", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolAcesso: pg.Pool;
  let poolApp: pg.Pool;
  let app: FastifyInstance;
  let ip = 0;
  type Chave =
    | "empresa"
    | "outra"
    | "ana"
    | "rita"
    | "olga"
    | "canal"
    | "item"
    | "item2"
    | "contato"
    | "conversa"
    | "negocio"
    | "funil"
    | "espaco";
  const ids = {} as Record<Chave, string>;
  const cookies: Record<string, string> = {};
  const enviadas: string[] = [];
  const arquivos = {
    deposito: criarDepositoEmDisco(SITE, mkdtempSync(join(tmpdir(), "mago-propostas-"))),
    antivirus: antivirusDeTeste,
  };

  async function criarPessoa(empresa: string, nome: string, email: string, perfil: string) {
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
      `insert into vinculos (empresa_id, pessoa_id, perfil, situacao, convidado_em, entrou_em)
         values ($1, $2, $3, 'ativo', now(), now())`,
      [empresa, id, perfil],
    );
    return id;
  }

  async function como(email: string): Promise<string> {
    if (cookies[email]) return cookies[email];
    ip += 1;
    const r = await app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.55.${ip}` },
      payload: JSON.stringify({ email, password: SENHA }),
    });
    expect(r.statusCode).toBe(200);
    cookies[email] = ([] as string[])
      .concat(r.headers["set-cookie"] ?? [])
      .map((c) => c.split(";")[0])
      .join("; ");
    await dono.query(
      "insert into acesso.passkeys (pessoa_id, chave_publica, credencial_id, tipo_aparelho) select id, 'c', $1, 'multiDevice' from pessoas where email = $1 on conflict do nothing",
      [email],
    );
    await dono.query(
      "update acesso.sessoes set dois_fatores_em = now(), dois_fatores_metodo = 'passkey' where pessoa_id = (select id from pessoas where email = $1)",
      [email],
    );
    return cookies[email];
  }

  async function pedir(metodo: "GET" | "POST" | "DELETE", url: string, email: string, corpo?: unknown) {
    return app.inject({
      method: metodo,
      url,
      headers: {
        cookie: await como(email),
        origin: SITE,
        ...(corpo !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(corpo !== undefined ? { payload: JSON.stringify(corpo) } : {}),
    });
  }

  /** Sem login, como o contato pelo link. */
  async function publico(metodo: "GET" | "POST", url: string, corpo?: unknown) {
    return app.inject({
      method: metodo,
      url,
      headers: {
        "user-agent": "Mozilla/5.0 (iPhone) Safari",
        "x-forwarded-for": "203.0.113.7",
        ...(corpo !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(corpo !== undefined ? { payload: JSON.stringify(corpo) } : {}),
    });
  }

  const codigoDo = (link: string) => link.split("/p/")[1] as string;
  /** O código de 6 dígitos da última mensagem do sistema na conversa (o contato leu no WhatsApp). */
  const ultimoCodigo = async () => {
    const m = (
      await dono.query<{ texto: string; para: string }>(
        `select texto, texto_para_o_contato as para from mensagens_com_contatos
          where conversa_id = $1 and autor = 'sistema' order by enviada_em desc, id desc limit 1`,
        [ids.conversa],
      )
    ).rows[0];
    // A equipe vê o código escondido; só o contato recebe o código.
    expect(m?.texto).toContain(": ******.");
    return m?.para.match(/: (\d{6})\./)?.[1] as string;
  };

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    ids.empresa = (
      await dono.query<{ id: string }>(
        "insert into empresas (nome, fuso_horario) values ('Clínicas Web', 'America/Sao_Paulo') returning id",
      )
    ).rows[0]?.id as string;
    ids.outra = (
      await dono.query<{ id: string }>("insert into empresas (nome) values ('Outra') returning id")
    ).rows[0]?.id as string;
    ids.ana = await criarPessoa(ids.empresa, "Ana Admin", "ana@prop.invalid", "administrador");
    ids.rita = await criarPessoa(ids.empresa, "Rita Vendas", "rita@prop.invalid", "administrador");
    ids.olga = await criarPessoa(ids.outra, "Olga Outra", "olga@prop.invalid", "administrador");

    poolAcesso = criarPoolDoLogin(banco.urlAcesso);
    poolApp = new pg.Pool({ connectionString: banco.urlApp });
    const carteiro = { async enviarLinkDeSenha() {}, async enviarAparelhoNovo() {} };
    const login = criarLogin(
      {
        bancoUrl: banco.urlAcesso,
        segredo: SEGREDO,
        urlPublica: SITE,
        ambiente: "local",
        conferirSenhasVazadas: false,
        carteiro,
      },
      poolAcesso,
    );
    app = Fastify({ logger: { level: "error" } });
    registrarRotasDoLogin(app, login, poolAcesso);
    const verificador = criarVerificador(login, poolAcesso, poolApp, catalogoDeModulos());
    registrarRotasDasConversas(app, verificador, poolApp);
    registrarRotasDeVendas(app, verificador, poolApp);
    registrarRotasDasPropostas(app, {
      verificador,
      poolApp,
      arquivos,
      segredo: SEGREDO,
      urlPublica: SITE,
      enviar: async (_e, mensagemId) => {
        enviadas.push(mensagemId);
      },
    });

    ids.canal = (
      await comEmpresa(poolApp, ids.empresa, (c) =>
        criarCanal(c, ids.ana, { nome: "WhatsApp comercial", provedor: "evolution", area: null }),
      )
    ).id;
    const r = await comEmpresa(poolApp, ids.empresa, (c) =>
      receberMensagem(c, {
        canalId: ids.canal,
        identificador: "5511966665555",
        nomeDoPerfil: "Dra. Clara",
        idNoProvedor: "P1",
        tipo: "texto",
        texto: "Oi, quero a proposta do site.",
      }),
    );
    ids.conversa = r.conversaId;
    await dono.query("update canais_de_contato set situacao = 'conectado' where id = $1", [ids.canal]);
    ids.contato = (
      await dono.query<{ contato_id: string }>(
        "select contato_id from conversas_com_contatos where id = $1",
        [ids.conversa],
      )
    ).rows[0]?.contato_id as string;
    for (const [chave, nome, preco] of [
      ["item", "Site institucional", 500000],
      ["item2", "Hospedagem anual", 60000],
    ] as const)
      ids[chave] = (
        await dono.query<{ id: string }>(
          "insert into itens_do_catalogo (empresa_id, tipo, nome, descricao, preco_centavos) values ($1, 'servico', $2, 'Com 5 páginas', $3) returning id",
          [ids.empresa, nome, preco],
        )
      ).rows[0]?.id as string;
    const negocio = await pedir("POST", "/vendas/negocios", "ana@prop.invalid", {
      titulo: "Site da clínica",
      contatoId: ids.contato,
      itens: [{ itemId: ids.item, quantidade: 1, descontoPorcento: 10 }],
      responsavel: { tipo: "pessoa", pessoaId: ids.rita },
    });
    expect(negocio.statusCode, negocio.body).toBe(201);
    ids.negocio = negocio.json().negocio.id;
    ids.funil = negocio.json().negocio.funilId;
    ids.espaco = (
      await dono.query<{ id: string }>(
        "insert into espacos (empresa_id, nome) values ($1, 'Clientes') returning id",
        [ids.empresa],
      )
    ).rows[0]?.id as string;
  });

  afterAll(async () => {
    await app?.close();
    await poolApp?.end();
    await poolAcesso?.end();
    await dono?.end();
    await banco?.apagar();
  });

  let v1: Proposta;
  let v2: Proposta;

  it("o rascunho nasce do negócio com o preço de agora; o rascunho muda nele mesmo", async () => {
    // O preço do catálogo mudou depois de o item entrar no negócio: a proposta usa o de agora.
    await dono.query("update itens_do_catalogo set preco_centavos = 520000 where id = $1", [ids.item]);
    const r = await pedir("POST", "/vendas/propostas", "ana@prop.invalid", {
      negocioId: ids.negocio,
      condicoes: "50% na entrada e 50% na entrega.",
    });
    expect(r.statusCode, r.body).toBe(201);
    v1 = r.json().proposta;
    expect(v1).toMatchObject({
      numero: 1,
      versao: 1,
      situacao: "rascunho",
      titulo: "Site da clínica",
      valorCentavos: 468000,
      link: null,
      itens: [{ itemId: ids.item, nome: "Site institucional", precoCentavos: 520000, descontoPorcento: 10 }],
    });
    const mudou = await pedir("POST", `/vendas/propostas/${v1.id}`, "ana@prop.invalid", {
      itens: [
        { itemId: ids.item, quantidade: 1, descontoPorcento: 10 },
        { itemId: ids.item2, quantidade: 1 },
      ],
    });
    expect(mudou.statusCode, mudou.body).toBe(200);
    expect(mudou.json().proposta).toMatchObject({ id: v1.id, versao: 1, valorCentavos: 528000 });
    // Item arquivado não entra; validade no passado também não.
    await dono.query("update itens_do_catalogo set situacao = 'arquivado' where id = $1", [ids.item2]);
    expect(
      (
        await pedir("POST", "/vendas/propostas", "ana@prop.invalid", {
          negocioId: ids.negocio,
          itens: [{ itemId: ids.item2, quantidade: 1 }],
        })
      ).statusCode,
    ).toBe(400);
    await dono.query("update itens_do_catalogo set situacao = 'ativo' where id = $1", [ids.item2]);
    expect(
      (await pedir("POST", `/vendas/propostas/${v1.id}`, "ana@prop.invalid", { validaAte: "2020-01-01" }))
        .statusCode,
    ).toBe(400);
  });

  it("enviar pela conversa: o PDF com a impressão digital, o link na mensagem; mudar a enviada cria a versão 2", async () => {
    const r = await pedir("POST", `/vendas/propostas/${v1.id}/enviar`, "ana@prop.invalid", {
      meio: "conversa",
      conversaId: ids.conversa,
    });
    expect(r.statusCode, r.body).toBe(200);
    const { proposta, link, mensagemId } = r.json() as {
      proposta: Proposta;
      link: string;
      mensagemId: string;
    };
    expect(proposta.situacao).toBe("enviada");
    expect(link).toMatch(/^https:\/\/teste\.osmago\.invalid\/p\/[A-Za-z0-9_-]{43}$/);
    expect(proposta.link).toBe(link);
    expect(enviadas).toContain(mensagemId);
    const m = await dono.query<{ texto: string; autor: string }>(
      "select texto, autor from mensagens_com_contatos where id = $1",
      [mensagemId],
    );
    expect(m.rows[0]).toMatchObject({ autor: "pessoa" });
    expect(m.rows[0]?.texto).toContain(link);
    // O PDF que a empresa baixa tem a impressão digital guardada.
    const pdf = await pedir("GET", `/vendas/propostas/${v1.id}/pdf`, "ana@prop.invalid");
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");
    expect(createHash("sha256").update(pdf.rawPayload).digest("hex")).toBe(proposta.pdfSha256);
    // O banco guarda só o resumo do código do link.
    const guardado = await dono.query<{ token_hash: string }>(
      "select token_hash from propostas where id = $1",
      [v1.id],
    );
    expect(guardado.rows[0]?.token_hash).toBe(createHash("sha256").update(codigoDo(link)).digest("hex"));
    expect(JSON.stringify(guardado.rows)).not.toContain(codigoDo(link));

    // Mudar a enviada cria a versão 2 (rascunho); a 1 fica substituída e o link dela para de valer.
    const mudou = await pedir("POST", `/vendas/propostas/${v1.id}`, "ana@prop.invalid", {
      condicoes: "À vista com 5% de desconto.",
    });
    expect(mudou.statusCode, mudou.body).toBe(200);
    v2 = mudou.json().proposta;
    expect(v2).toMatchObject({
      numero: 1,
      versao: 2,
      situacao: "rascunho",
      condicoes: "À vista com 5% de desconto.",
    });
    expect((await publico("GET", `/publico/propostas/${codigoDo(link)}`)).statusCode).toBe(404);
    // O rascunho da versão nova não se apaga: a anterior já foi substituída.
    const apagar = await pedir("DELETE", `/vendas/propostas/${v2.id}`, "ana@prop.invalid");
    expect(apagar.statusCode, apagar.body).toBe(400);
    expect(apagar.json().message).toContain("versão nova");
    const lista = (await pedir("GET", `/vendas/negocios/${ids.negocio}/propostas`, "ana@prop.invalid")).json()
      .propostas as Proposta[];
    expect(lista.map((p) => [p.versao, p.situacao])).toEqual([
      [2, "rascunho"],
      [1, "substituida"],
    ]);
    // A versão velha não muda nem é enviada.
    expect(
      (await pedir("POST", `/vendas/propostas/${v1.id}`, "ana@prop.invalid", { titulo: "x" })).statusCode,
    ).toBe(400);
    const enviada = await pedir("POST", `/vendas/propostas/${v2.id}/enviar`, "ana@prop.invalid", {
      meio: "conversa",
      conversaId: ids.conversa,
    });
    expect(enviada.statusCode, enviada.body).toBe(200);
    v2 = enviada.json().proposta;
  });

  it("a página pública: abrir marca vista; o link inventado é não encontrado; o mesmo PDF", async () => {
    const codigo = codigoDo(v2.link as string);
    expect((await publico("GET", `/publico/propostas/${"x".repeat(43)}`)).statusCode).toBe(404);
    expect((await publico("GET", "/publico/propostas/curto")).statusCode).toBe(404);
    const r = await publico("GET", `/publico/propostas/${codigo}`);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().proposta).toMatchObject({
      empresa: { nome: "Clínicas Web", temLogo: false },
      numero: 1,
      versao: 2,
      contatoNome: "Dra. Clara",
      situacao: "vista",
      codigoPor: "o WhatsApp terminado em 5555",
      valorCentavos: 528000,
    });
    expect(JSON.stringify(r.json())).not.toContain(ids.contato);
    const vista = await dono.query(
      "select situacao, vista_em is not null as viu from propostas where id = $1",
      [v2.id],
    );
    expect(vista.rows[0]).toEqual({ situacao: "vista", viu: true });
    const pdf = await publico("GET", `/publico/propostas/${codigo}/pdf`);
    expect(createHash("sha256").update(pdf.rawPayload).digest("hex")).toBe(v2.pdfSha256);
    expect((await publico("GET", `/publico/propostas/${codigo}/logo`)).statusCode).toBe(404);
  });

  it("o código pela conversa: errado conta, 5 erros travam, e no máximo 3 códigos a cada 15 minutos", async () => {
    const codigo = codigoDo(v2.link as string);
    const r = await publico("POST", `/publico/propostas/${codigo}/codigo`, { nome: "Clara Moura" });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toEqual({ por: "o WhatsApp terminado em 5555" });
    const certo = await ultimoCodigo();
    expect(certo).toMatch(/^\d{6}$/);
    const errado = certo === "000000" ? "111111" : "000000";
    for (let i = 1; i <= 4; i++) {
      const e = await publico("POST", `/publico/propostas/${codigo}/aceitar`, {
        nome: "Clara Moura",
        codigo: errado,
      });
      expect(e.statusCode).toBe(400);
      expect(e.json().message).toMatch(/Código errado/);
    }
    const quinto = await publico("POST", `/publico/propostas/${codigo}/aceitar`, {
      nome: "Clara Moura",
      codigo: errado,
    });
    expect(quinto.json().message).toMatch(/Muitos códigos errados/);
    // Travado: nem o código certo passa.
    const travado = await publico("POST", `/publico/propostas/${codigo}/aceitar`, {
      nome: "Clara Moura",
      codigo: certo,
    });
    expect(travado.statusCode).toBe(400);
    expect(travado.json().message).toMatch(/Muitos códigos errados/);
    // A trava passou; o limite de códigos: mais dois (3 em 15 minutos) e o quarto é recusado.
    await dono.query("update propostas set aceite_travado_ate = null where id = $1", [v2.id]);
    await dono.query("update confirmacoes_de_identidade set tentativas = 0 where proposta_id = $1", [v2.id]);
    expect(
      (await publico("POST", `/publico/propostas/${codigo}/codigo`, { nome: "Clara Moura" })).statusCode,
    ).toBe(200);
    expect(
      (await publico("POST", `/publico/propostas/${codigo}/codigo`, { nome: "Clara Moura" })).statusCode,
    ).toBe(200);
    const quarto = await publico("POST", `/publico/propostas/${codigo}/codigo`, { nome: "Clara Moura" });
    expect(quarto.statusCode).toBe(400);
    expect(quarto.json().message).toMatch(/códigos demais/);
    const provas = await dono.query<{
      meio: string;
      destino: string;
      ip: string;
      aparelho: string;
      pdf_sha256: string;
    }>(
      "select meio, destino, ip, aparelho, pdf_sha256 from confirmacoes_de_identidade where proposta_id = $1",
      [v2.id],
    );
    expect(provas.rows).toHaveLength(3);
    expect(provas.rows[0]).toMatchObject({
      meio: "whatsapp",
      destino: "+5511966665555",
      ip: "203.0.113.7",
      aparelho: "Mozilla/5.0 (iPhone) Safari",
      pdf_sha256: v2.pdfSha256,
    });
  });

  it("o aceite guarda as provas e o comprovante, marca o negócio como ganho, cria o projeto e avisa; não aceita duas vezes", async () => {
    // O funil cria o projeto no espaço Clientes.
    const funis = (await pedir("GET", "/vendas/funis", "ana@prop.invalid")).json().funis as {
      id: string;
      nome: string;
      etapas: { id: string; nome: string; tipo: string }[];
    }[];
    const funil = funis.find((f) => f.id === ids.funil);
    const salvo = await pedir("POST", `/vendas/funis/${ids.funil}`, "ana@prop.invalid", {
      nome: funil?.nome,
      espacoParaProjetoId: ids.espaco,
      etapas: funil?.etapas.map((e) => ({ id: e.id, nome: e.nome, tipo: e.tipo })),
    });
    expect(salvo.statusCode, salvo.body).toBe(200);
    expect(salvo.json().funil.espacoParaProjetoId).toBe(ids.espaco);

    // Outra proposta do mesmo negócio, enviada: com o aceite (negócio ganho), ela vence e o link para.
    const outra = (
      await pedir("POST", "/vendas/propostas", "ana@prop.invalid", { negocioId: ids.negocio })
    ).json().proposta as Proposta;
    const linkDaOutra = (
      await pedir("POST", `/vendas/propostas/${outra.id}/enviar`, "ana@prop.invalid", { meio: "link" })
    ).json().link as string;
    const codigo = codigoDo(v2.link as string);
    const certo = await ultimoCodigo();
    // O nome precisa ser o mesmo de quando pediu o código.
    const outroNome = await publico("POST", `/publico/propostas/${codigo}/aceitar`, {
      nome: "Outra Pessoa",
      codigo: certo,
    });
    expect(outroNome.statusCode).toBe(400);
    const r = await publico("POST", `/publico/propostas/${codigo}/aceitar`, {
      nome: "clara  moura",
      codigo: certo,
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().situacao).toBe("aceita");
    const proposta = (await pedir("GET", `/vendas/propostas/${v2.id}`, "ana@prop.invalid")).json()
      .proposta as Proposta;
    expect(proposta.situacao).toBe("aceita");
    expect(proposta.aceite).toMatchObject({
      nome: "clara  moura",
      meio: "whatsapp",
      destino: "+5511966665555",
      ip: "203.0.113.7",
      pdfSha256: v2.pdfSha256,
    });
    const comprovante = await pedir("GET", `/vendas/propostas/${v2.id}/comprovante`, "ana@prop.invalid");
    expect(comprovante.statusCode).toBe(200);
    expect(comprovante.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");
    const aceite = await dono.query<{ comprovante_sha256: string }>(
      "select comprovante_sha256 from aceites_de_proposta where proposta_id = $1",
      [v2.id],
    );
    expect(aceite.rows[0]?.comprovante_sha256).toBe(
      createHash("sha256").update(comprovante.rawPayload).digest("hex"),
    );
    // O negócio foi ganho; o projeto nasceu no espaço, com a Rita (responsável) como diretora.
    const negocio = await dono.query("select situacao from negocios where id = $1", [ids.negocio]);
    expect(negocio.rows[0].situacao).toBe("ganho");
    const projeto = await dono.query<{ nome: string; espaco_id: string; diretor_id: string }>(
      "select nome, espaco_id, diretor_id from projetos where id = $1",
      [proposta.projetoId],
    );
    expect(projeto.rows[0]).toEqual({
      nome: "Site da clínica (Dra. Clara)",
      espaco_id: ids.espaco,
      diretor_id: ids.rita,
    });
    const avisos = await dono.query<{ pessoa_id: string }>(
      "select pessoa_id from avisos where tipo = 'proposta_aceita' order by pessoa_id",
    );
    expect(avisos.rows.map((a) => a.pessoa_id).sort()).toEqual([ids.ana, ids.rita].sort());
    // Aceitar de novo é recusado.
    const deNovo = await publico("POST", `/publico/propostas/${codigo}/aceitar`, {
      nome: "Clara Moura",
      codigo: certo,
    });
    expect(deNovo.statusCode).toBe(400);
    expect(deNovo.json().message).toMatch(/já foi aceita/);
    // A página mostra que foi aceita; a outra proposta do negócio venceu.
    expect((await publico("GET", `/publico/propostas/${codigo}`)).json().proposta.situacao).toBe("aceita");
    expect((await publico("GET", `/publico/propostas/${codigoDo(linkDaOutra)}`)).statusCode).toBe(404);
    expect((await publico("GET", `/publico/propostas/${codigoDo(linkDaOutra)}/pdf`)).statusCode).toBe(404);
    expect(
      (await pedir("GET", `/vendas/propostas/${outra.id}`, "ana@prop.invalid")).json().proposta.situacao,
    ).toBe("vencida");
  });

  it("recusar com o motivo avisa quem cuida; o link vencido é não encontrado", async () => {
    // Um negócio novo, com outra proposta.
    const negocio = await pedir("POST", "/vendas/negocios", "ana@prop.invalid", {
      titulo: "Hospedagem",
      contatoId: ids.contato,
      itens: [{ itemId: ids.item2, quantidade: 1 }],
    });
    const p = (
      await pedir("POST", "/vendas/propostas", "ana@prop.invalid", { negocioId: negocio.json().negocio.id })
    ).json().proposta as Proposta;
    expect(p.numero).toBe(3);
    const enviada = (
      await pedir("POST", `/vendas/propostas/${p.id}/enviar`, "ana@prop.invalid", { meio: "link" })
    ).json();
    const codigo = codigoDo(enviada.link);
    const r = await publico("POST", `/publico/propostas/${codigo}/recusar`, { motivo: "Achei caro." });
    expect(r.statusCode, r.body).toBe(200);
    const recusada = (await pedir("GET", `/vendas/propostas/${p.id}`, "ana@prop.invalid")).json()
      .proposta as Proposta;
    expect(recusada).toMatchObject({ situacao: "recusada", motivoDaRecusa: "Achei caro." });
    expect((await dono.query("select 1 from avisos where tipo = 'proposta_recusada'")).rowCount).toBe(1);

    // Outra, que vence: passou da validade, o link para e a lista mostra vencida.
    const p3 = (
      await pedir("POST", "/vendas/propostas", "ana@prop.invalid", { negocioId: negocio.json().negocio.id })
    ).json().proposta as Proposta;
    const link3 = (
      await pedir("POST", `/vendas/propostas/${p3.id}/enviar`, "ana@prop.invalid", { meio: "link" })
    ).json().link as string;
    await dono.query("update propostas set valida_ate = current_date - 2 where id = $1", [p3.id]);
    expect((await publico("GET", `/publico/propostas/${codigoDo(link3)}`)).statusCode).toBe(404);
    expect(
      (await pedir("GET", `/vendas/propostas/${p3.id}`, "ana@prop.invalid")).json().proposta.situacao,
    ).toBe("vencida");
  });

  it("a outra empresa não alcança as propostas, nem o PDF, nem o envio", async () => {
    for (const [metodo, url, corpo] of [
      ["GET", `/vendas/propostas/${v2.id}`, undefined],
      ["GET", `/vendas/propostas/${v2.id}/pdf`, undefined],
      ["GET", `/vendas/propostas/${v2.id}/comprovante`, undefined],
      ["GET", `/vendas/negocios/${ids.negocio}/propostas`, undefined],
      ["POST", `/vendas/propostas/${v2.id}`, { titulo: "x" }],
      ["POST", `/vendas/propostas/${v2.id}/enviar`, { meio: "link" }],
      ["POST", "/vendas/propostas", { negocioId: ids.negocio }],
      ["DELETE", `/vendas/propostas/${v2.id}`, undefined],
    ] as const)
      expect((await pedir(metodo, url, "olga@prop.invalid", corpo)).statusCode, url).toBe(404);
  });

  it("apagar só o rascunho da primeira versão; a enviada fica, também no banco; a outra empresa não apaga", async () => {
    const negocio = await pedir("POST", "/vendas/negocios", "ana@prop.invalid", {
      titulo: "Rascunhos a mais",
      contatoId: ids.contato,
      itens: [{ itemId: ids.item2, quantidade: 1 }],
    });
    expect(negocio.statusCode, negocio.body).toBe(201);
    const novo = async () =>
      (
        await pedir("POST", "/vendas/propostas", "ana@prop.invalid", { negocioId: negocio.json().negocio.id })
      ).json().proposta as Proposta;
    const errado = await novo();
    const fica = await novo();

    // A outra empresa não alcança o rascunho.
    expect((await pedir("DELETE", `/vendas/propostas/${errado.id}`, "olga@prop.invalid")).statusCode).toBe(
      404,
    );

    const r = await pedir("DELETE", `/vendas/propostas/${errado.id}`, "ana@prop.invalid");
    expect(r.statusCode, r.body).toBe(200);
    expect((await pedir("GET", `/vendas/propostas/${errado.id}`, "ana@prop.invalid")).statusCode).toBe(404);
    expect((await pedir("DELETE", `/vendas/propostas/${errado.id}`, "ana@prop.invalid")).statusCode).toBe(
      404,
    );
    const itens = await dono.query("select 1 from itens_da_proposta where proposta_id = $1", [errado.id]);
    expect(itens.rowCount).toBe(0);
    const lista = (
      await pedir("GET", `/vendas/negocios/${negocio.json().negocio.id}/propostas`, "ana@prop.invalid")
    ).json().propostas as Proposta[];
    expect(lista.map((p) => p.id)).toEqual([fica.id]);
    const evento = await dono.query<{ ator: { pessoaId: string }; detalhes: { numero: number } }>(
      "select ator, detalhes from auditoria.eventos where acao = 'proposta.apagou' and alvo->>'id' = $1",
      [errado.id],
    );
    expect(evento.rows[0]).toMatchObject({
      ator: { pessoaId: ids.ana },
      detalhes: { numero: errado.numero },
    });

    // A enviada, a aceita e a substituída ficam guardadas: pela API e direto no banco (a política só deixa o rascunho).
    for (const id of [v1.id, v2.id]) {
      const recusa = await pedir("DELETE", `/vendas/propostas/${id}`, "ana@prop.invalid");
      expect(recusa.statusCode, recusa.body).toBe(400);
      expect(recusa.json().message).toContain("Só o rascunho");
    }
    const noBanco = await comEmpresa(poolApp, ids.empresa, (c) =>
      c.query("delete from propostas where id = any($1::uuid[])", [[v1.id, v2.id]]),
    );
    expect(noBanco.rowCount).toBe(0);
    // O rascunho de outra empresa também não sai pelo banco.
    const daOutra = await comEmpresa(poolApp, ids.outra, (c) =>
      c.query("delete from propostas where id = $1", [fica.id]),
    );
    expect(daOutra.rowCount).toBe(0);
    expect((await pedir("GET", `/vendas/propostas/${fica.id}`, "ana@prop.invalid")).statusCode).toBe(200);
  });
});
