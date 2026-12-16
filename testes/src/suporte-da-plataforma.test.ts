import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

describe.skipIf(!bancoDisponivel)("atendimento: o suporte da plataforma", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let api: ApiDeTeste;
  const E: Record<string, string> = {};
  const P: Record<string, string> = {};
  const C: Record<string, string> = {};
  let ip = 0;
  const novoIp = () => {
    ip += 1;
    return `198.18.96.${ip}`;
  };

  async function entrar(email: string): Promise<string> {
    const r = await api.app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": novoIp() },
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

  const pedir = (
    metodo: "GET" | "POST" | "PUT" | "DELETE",
    url: string,
    cookie: string | undefined,
    corpo?: unknown,
  ) =>
    api.app.inject({
      method: metodo,
      url,
      headers: {
        origin: SITE,
        "x-forwarded-for": novoIp(),
        ...(cookie ? { cookie } : {}),
        ...(corpo ? { "content-type": "application/json" } : {}),
      },
      ...(corpo ? { payload: JSON.stringify(corpo) } : {}),
    });

  async function pessoa(nome: string, email: string, empresa: string, perfil: string) {
    const id = (
      await dono.query<{ id: string }>(
        "insert into pessoas (nome, email, email_verificado) values ($1, $2, true) returning id",
        [nome, email],
      )
    ).rows[0]?.id as string;
    await dono.query(
      "insert into acesso.credenciais (pessoa_id, provedor, conta_no_provedor, senha) values ($1, 'credential', $2, $3)",
      [id, id, await embaralharSenha(SENHA)],
    );
    await dono.query(
      `insert into vinculos (empresa_id, pessoa_id, perfil, area, situacao, convidado_em, entrou_em)
         values ($1, $2, $3, $4, 'ativo', now(), now())`,
      [E[empresa], id, perfil, perfil === "administrador" ? null : "atendimento"],
    );
    return id;
  }

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    api = await montarApiDeTeste(banco, { modelos: modelosFalsos([]) });
    for (const nome of ["Nolask", "Loja", "Outra"])
      E[nome] = (
        await dono.query<{ id: string }>("insert into empresas (nome) values ($1) returning id", [nome])
      ).rows[0]?.id as string;
    P.sandro = await pessoa("Sandro Dono", "sandro@teste.invalid", "Nolask", "administrador");
    P.lia = await pessoa("Lia Loja", "lia@teste.invalid", "Loja", "administrador");
    P.rui = await pessoa("Rui Loja", "rui@teste.invalid", "Loja", "funcionario");
    P.otto = await pessoa("Otto Outra", "otto@teste.invalid", "Outra", "administrador");
    await dono.query("insert into papeis_plataforma (pessoa_id, papel) values ($1, 'dono')", [P.sandro]);
    for (const k of ["sandro", "lia", "rui", "otto"]) C[k] = await entrar(`${k}@teste.invalid`);
  });

  afterAll(async () => {
    await api?.fechar();
    await dono?.end();
    await banco?.apagar();
  });

  const pedido = {
    titulo: "Erro ao salvar o contato",
    texto: "Cliquei em salvar e deu erro.",
    tela: "/contatos/novo",
    rastreio: "rastreio-123",
    passos: ["/inicio", "/contatos", "/contatos/novo"],
  };
  let id = "";

  it("sem a empresa do suporte escolhida, o botão some e o pedido é recusado", async () => {
    const r = await pedir("GET", "/suporte", C.lia);
    expect(r.json().suporte.disponivel).toBe(false);
    expect((await pedir("POST", "/suporte/pedidos", C.lia, pedido)).statusCode).toBe(409);
    expect((await pedir("GET", "/suporte", undefined)).statusCode).toBe(401);
  });

  it("só o Dono escolhe a empresa do suporte, e só entre as que ele administra", async () => {
    expect((await pedir("GET", "/plataforma/suporte", C.lia)).statusCode).toBe(403);
    expect((await pedir("PUT", "/plataforma/suporte", C.lia, { empresaId: E.Loja })).statusCode).toBe(403);
    const fora = await pedir("PUT", "/plataforma/suporte", C.sandro, { empresaId: E.Outra });
    expect(fora.statusCode).toBe(400);
    const r = await pedir("PUT", "/plataforma/suporte", C.sandro, { empresaId: E.Nolask });
    expect(r.statusCode, r.body).toBe(200);
    const g = await pedir("GET", "/plataforma/suporte", C.sandro);
    expect(g.json()).toEqual({
      empresa: { id: E.Nolask, nome: "Nolask" },
      opcoes: [{ id: E.Nolask, nome: "Nolask" }],
    });
    expect((await pedir("GET", "/suporte", C.lia)).json().suporte.disponivel).toBe(true);
  });

  it("o pedido vira chamado na empresa do suporte, com dono e o contexto, e não na empresa de quem pediu", async () => {
    const r = await pedir("POST", "/suporte/pedidos", C.lia, pedido);
    expect(r.statusCode, r.body).toBe(201);
    id = r.json().pedido.id;
    const ch = (
      await dono.query(
        `select empresa_id, origem, pessoa_solicitante_id, empresa_de_origem_id, responsavel_pessoa_id, descricao,
                contexto_do_pedido from chamados where id = $1`,
        [id],
      )
    ).rows[0];
    expect(ch.empresa_id).toBe(E.Nolask);
    expect(ch.origem).toBe("plataforma");
    expect(ch.pessoa_solicitante_id).toBe(P.lia);
    expect(ch.empresa_de_origem_id).toBe(E.Loja);
    // Nada sem dono: o chamado tem responsável ativo na empresa do suporte.
    expect(ch.responsavel_pessoa_id).toBe(P.sandro);
    expect(ch.descricao).toContain("Número de rastreio: rastreio-123");
    expect(ch.descricao).toContain("Empresa: Loja");
    expect(ch.contexto_do_pedido.passos).toEqual(pedido.passos);
    const naLoja = await dono.query("select 1 from chamados where empresa_id = $1", [E.Loja]);
    expect(naLoja.rowCount).toBe(0);
    // A Loja não vê o chamado pela tela de chamados.
    const lista = await pedir("GET", "/atendimento/chamados", C.lia);
    expect(lista.statusCode, lista.body).toBe(200);
    expect(JSON.stringify(lista.json())).not.toContain(id);
  });

  it("só quem pediu acompanha o pedido", async () => {
    const meus = await pedir("GET", "/suporte/pedidos", C.lia);
    expect(meus.json().pedidos.map((x: { id: string }) => x.id)).toEqual([id]);
    for (const k of ["rui", "otto", "sandro"]) {
      expect((await pedir("GET", "/suporte/pedidos", C[k])).json().pedidos).toEqual([]);
      expect((await pedir("GET", `/suporte/pedidos/${id}`, C[k])).statusCode).toBe(404);
      expect(
        (await pedir("POST", `/suporte/pedidos/${id}/mensagens`, C[k], { texto: "oi" })).statusCode,
      ).toBe(404);
    }
    const aberto = await pedir("GET", `/suporte/pedidos/${id}`, C.lia);
    expect(aberto.statusCode, aberto.body).toBe(200);
    expect(aberto.json().acontecimentos[0]).toMatchObject({ tipo: "abriu", autor: { lado: "cliente" } });
  });

  it("a resposta do suporte chega a quem pediu, e a mensagem dele avisa o responsável", async () => {
    const r = await pedir("POST", `/atendimento/chamados/${id}/escrever`, C.sandro, {
      tipo: "resposta",
      texto: "Já corrigimos, tente de novo.",
    });
    expect(r.statusCode, r.body).toBe(200);
    const email = (
      await dono.query("select para, texto from emails_aos_contatos where chamado_id = $1", [id])
    ).rows[0];
    expect(email.para).toBe("lia@teste.invalid");
    expect(email.texto).toContain(`/suporte/pedidos/${id}`);
    const aberto = (await pedir("GET", `/suporte/pedidos/${id}`, C.lia)).json();
    expect(aberto.acontecimentos.map((x: { tipo: string }) => x.tipo)).toContain("resposta");
    const m = await pedir("POST", `/suporte/pedidos/${id}/mensagens`, C.lia, {
      texto: "Funcionou, obrigada.",
    });
    expect(m.statusCode, m.body).toBe(200);
    const aviso = await dono.query(
      "select 1 from avisos where empresa_id = $1 and pessoa_id = $2 and tipo = 'mensagem_no_chamado'",
      [E.Nolask, P.sandro],
    );
    expect(aviso.rowCount).toBe(1);
    expect((await pedir("POST", "/suporte/pedidos", C.lia, { titulo: "x" })).statusCode).toBe(400);
  });

  it("quem pediu manda o print da tela; a equipe vê, e mais ninguém", async () => {
    const imagem = { nome: "print-da-tela.png", tipo: "image/png", arquivo: PNG };
    const r = await pedir("POST", `/suporte/pedidos/${id}/anexos`, C.lia, imagem);
    expect(r.statusCode, r.body).toBe(201);
    const anexo = r.json().anexo as { id: string; nome: string };
    expect(anexo.nome).toBe("print-da-tela.png");
    // Fica no chamado da empresa do suporte, em nome do contato de quem pediu.
    const gravado = await dono.query<{ empresa_id: string; enviado_por_contato_id: string | null }>(
      "select empresa_id, enviado_por_contato_id from anexos_de_chamado where id = $1",
      [anexo.id],
    );
    expect(gravado.rows[0]?.empresa_id).toBe(E.Nolask);
    expect(gravado.rows[0]?.enviado_por_contato_id).not.toBeNull();
    // Quem pediu vê na linha do tempo e abre a imagem.
    const aberto = (await pedir("GET", `/suporte/pedidos/${id}`, C.lia)).json();
    expect(aberto.acontecimentos.at(-1)).toMatchObject({
      tipo: "anexo",
      anexo: { nome: "print-da-tela.png" },
    });
    expect((await pedir("GET", `/suporte/pedidos/${id}/anexos/${anexo.id}`, C.lia)).statusCode).toBe(302);
    // A equipe do suporte vê na ficha do chamado.
    const ficha = (await pedir("GET", `/atendimento/chamados/${id}`, C.sandro)).json();
    expect(ficha.anexos).toMatchObject([
      { nome: "print-da-tela.png", enviadoPor: { nome: expect.any(String), lado: "contato" } },
    ]);
    // Mais ninguém manda nem abre.
    for (const k of Object.keys(C).filter((k) => k !== "lia")) {
      expect((await pedir("POST", `/suporte/pedidos/${id}/anexos`, C[k], imagem)).statusCode).toBe(404);
      expect((await pedir("GET", `/suporte/pedidos/${id}/anexos/${anexo.id}`, C[k])).statusCode).toBe(404);
    }
    // Sem sessão, nada; o arquivo que não é PNG de verdade é recusado.
    expect((await pedir("POST", `/suporte/pedidos/${id}/anexos`, undefined, imagem)).statusCode).toBe(401);
    const falso = await pedir("POST", `/suporte/pedidos/${id}/anexos`, C.lia, {
      ...imagem,
      arquivo: "YWJjZA==",
    });
    expect(falso.statusCode).toBe(400);
    // O pedido encerrado não recebe imagem.
    await dono.query(
      "update chamados set situacao = 'fechado', fechado_em = now(), resolvido_em = coalesce(resolvido_em, now()) where id = $1",
      [id],
    );
    const fechado = await pedir("POST", `/suporte/pedidos/${id}/anexos`, C.lia, imagem);
    expect(fechado.statusCode).toBe(400);
    expect(fechado.json().message).toContain("encerrado");
  });

  it("quem pediu apaga a própria imagem, e só ela; a do suporte fica", async () => {
    // O teste anterior encerrou o pedido: abre de novo para anexar.
    await dono.query(
      "update chamados set situacao = 'aberto', fechado_em = null, resolvido_em = null where id = $1",
      [id],
    );
    const imagem = { nome: "com-dado.png", tipo: "image/png", arquivo: PNG };
    const minha = (await pedir("POST", `/suporte/pedidos/${id}/anexos`, C.lia, imagem)).json().anexo
      .id as string;
    // Na linha do tempo, a imagem dela vem marcada como dela.
    const antes = (await pedir("GET", `/suporte/pedidos/${id}`, C.lia)).json();
    const evento = antes.acontecimentos.find((a: { anexo: { id: string } | null }) => a.anexo?.id === minha);
    expect(evento.anexo.meu).toBe(true);
    // O suporte anexa uma também: ela não pode apagar essa.
    const doSuporte = (
      await pedir("POST", `/atendimento/chamados/${id}/anexos`, C.sandro, {
        ...imagem,
        nome: "do-suporte.png",
      })
    )
      .json()
      .anexos.find((a: { nome: string }) => a.nome === "do-suporte.png").id as string;
    const recusa = await pedir("DELETE", `/suporte/pedidos/${id}/anexos/${doSuporte}`, C.lia);
    expect(recusa.statusCode).toBe(400);
    for (const k of ["rui", "otto", "sandro"])
      expect((await pedir("DELETE", `/suporte/pedidos/${id}/anexos/${minha}`, C[k])).statusCode).toBe(404);
    expect((await pedir("DELETE", `/suporte/pedidos/${id}/anexos/${minha}`, undefined)).statusCode).toBe(401);
    // Ela apaga a dela: some da ficha da equipe e a linha do tempo diz que foi apagada.
    expect((await pedir("DELETE", `/suporte/pedidos/${id}/anexos/${minha}`, C.lia)).statusCode).toBe(204);
    const depois = (await pedir("GET", `/suporte/pedidos/${id}`, C.lia)).json();
    expect(depois.acontecimentos.at(-1)).toMatchObject({ tipo: "anexo_apagado", autor: { lado: "cliente" } });
    expect(depois.acontecimentos.some((a: { anexo: { id: string } | null }) => a.anexo?.id === minha)).toBe(
      false,
    );
    const ficha = (await pedir("GET", `/atendimento/chamados/${id}`, C.sandro)).json();
    expect(ficha.anexos.some((a: { id: string }) => a.id === minha)).toBe(false);
    expect(ficha.anexos.some((a: { id: string }) => a.id === doSuporte)).toBe(true);
  });
});
