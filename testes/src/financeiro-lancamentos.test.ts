/**
 * Contas a pagar e a receber (M10-02, decisão 0085): lançar uma vez e parcelado (centavos que sobram na primeira),
 * mudar "esta e as seguintes", baixa parcial e total com juros e desconto, estorno que reabre, cancelar só sem baixa,
 * atrasado calculado, alcance "meus" do membro da área, baixa só com o segundo fator, comprovante conferido pelo
 * formato, ferramentas dos agentes com a permissão de quem pediu, e a outra empresa sem ver nada. Auditoria sem valores.
 */
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import { executarFerramentaDoFinanceiro } from "@mago-os/nucleo/financeiro";
import { catalogoDeModulos, permissoesNaEmpresa } from "@mago-os/nucleo/permissoes";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";
const PASSADO = "2020-03-10";
const FUTURO = "2099-01-15";

describe.skipIf(!bancoDisponivel)("financeiro: contas a pagar e a receber", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let api: ApiDeTeste;
  const E: Record<string, string> = {};
  const P: Record<string, string> = {};
  const C: Record<string, string> = {};
  let despesa = "";
  let receita = "";
  let conta = "";
  let contaUsd = "";
  let ip = 0;

  async function entrar(email: string, comSegundoFator = true): Promise<string> {
    ip += 1;
    const r = await api.app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.94.${ip}` },
      payload: JSON.stringify({ email, password: SENHA }),
    });
    expect(r.statusCode, r.body).toBe(200);
    if (comSegundoFator) {
      await dono.query(
        "update acesso.sessoes set dois_fatores_em = now(), dois_fatores_metodo = 'passkey' where pessoa_id = (select id from pessoas where email = $1)",
        [email],
      );
      await dono.query(
        "insert into acesso.passkeys (pessoa_id, chave_publica, credencial_id, tipo_aparelho) select id, 'c', $1, 'multiDevice' from pessoas where email = $1 on conflict do nothing",
        [email],
      );
    }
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

  const lancar = (cookie: string, corpo: Record<string, unknown>) =>
    pedir("POST", "/financeiro/lancamentos", cookie, {
      tipo: "despesa",
      descricao: "Aluguel",
      valorCentavos: 100000,
      vencimento: FUTURO,
      categoriaId: despesa,
      contaId: conta,
      ...corpo,
    });

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    api = await montarApiDeTeste(banco, { modelos: modelosFalsos([]) });
    for (const nome of ["Um", "Dois"]) {
      const e = await dono.query<{ id: string }>("insert into empresas (nome) values ($1) returning id", [
        nome,
      ]);
      E[nome] = e.rows[0]?.id as string;
    }
    P.ana = await pessoa("Ana Admin", "ana@teste.invalid", "Um", "administrador", null);
    P.gil = await pessoa("Gil Gestor", "gil@teste.invalid", "Um", "gestor_area", "financeiro");
    P.mia = await pessoa("Mia Membro", "mia@teste.invalid", "Um", "funcionario", "financeiro");
    P.vic = await pessoa("Vic Vendas", "vic@teste.invalid", "Um", "funcionario", "comercial");
    P.rui = await pessoa("Rui Sem 2FA", "rui@teste.invalid", "Um", "gestor_area", "financeiro");
    P.otto = await pessoa("Otto Outra", "otto@teste.invalid", "Dois", "administrador", null);
    for (const k of ["ana", "gil", "mia", "vic", "otto"]) C[k] = await entrar(`${k}@teste.invalid`);
    C.rui = await entrar("rui@teste.invalid", false);

    const m = await pedir("POST", "/financeiro/categorias/modelo", C.ana as string, {
      modelo: "servicos",
      modo: "trocar",
    });
    expect(m.statusCode, m.body).toBe(200);
    const cats = (await pedir("GET", "/financeiro/categorias", C.ana as string)).json().categorias as {
      id: string;
      tipo: string;
      nivel: number;
    }[];
    despesa = cats.find((c) => c.tipo === "despesa" && c.nivel === 2)?.id as string;
    receita = cats.find((c) => c.tipo === "receita")?.id as string;
    const c1 = await pedir("POST", "/financeiro/contas", C.ana as string, {
      nome: "Banco",
      tipo: "conta_corrente",
    });
    expect(c1.statusCode, c1.body).toBe(201);
    conta = c1.json().conta.id;
    const c2 = await pedir("POST", "/financeiro/contas", C.ana as string, {
      nome: "Dólar",
      tipo: "conta_corrente",
      moeda: "USD",
    });
    contaUsd = c2.json().conta.id;
  });

  afterAll(async () => {
    await api?.fechar();
    await dono?.end();
    await banco?.apagar();
  });

  it("lança parcelado: centavos que sobram na primeira, um mês por parcela, competência do vencimento", async () => {
    const r = await lancar(C.ana as string, {
      descricao: "Notebook",
      valorCentavos: 100000,
      vencimento: "2099-01-31",
      parcelas: 3,
    });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().ids).toHaveLength(3);
    const ver = await pedir("GET", `/financeiro/lancamentos/${r.json().ids[0]}`, C.ana as string);
    expect(ver.statusCode, ver.body).toBe(200);
    const parcelas = ver.json().parcelas as {
      valorCentavos: number;
      vencimento: string;
      competencia: string;
      parcela: number;
      deParcelas: number;
    }[];
    expect(parcelas.map((p) => p.valorCentavos)).toEqual([33334, 33333, 33333]);
    expect(parcelas.map((p) => p.vencimento)).toEqual(["2099-01-31", "2099-02-28", "2099-03-31"]);
    expect(parcelas.map((p) => p.competencia)).toEqual(["2099-01", "2099-02", "2099-03"]);
    expect(parcelas.every((p) => p.deParcelas === 3)).toBe(true);
    expect(ver.json().lancamento.responsavelId).toBe(P.ana);

    // Mudar a segunda "e as seguintes" muda a segunda e a terceira; a primeira fica.
    const mudou = await pedir("POST", `/financeiro/lancamentos/${r.json().ids[1]}`, C.ana as string, {
      descricao: "Notebook novo",
      aplicarEm: "esta_e_as_seguintes",
    });
    expect(mudou.statusCode, mudou.body).toBe(200);
    expect(mudou.json().ids).toHaveLength(2);
    const depois = (await pedir("GET", `/financeiro/lancamentos/${r.json().ids[0]}`, C.ana as string)).json()
      .parcelas as { descricao: string }[];
    expect(depois.map((p) => p.descricao)).toEqual(["Notebook", "Notebook novo", "Notebook novo"]);

    // O vencimento só muda numa parcela por vez.
    const venc = await pedir("POST", `/financeiro/lancamentos/${r.json().ids[1]}`, C.ana as string, {
      vencimento: "2099-02-20",
      aplicarEm: "esta_e_as_seguintes",
    });
    expect(venc.statusCode).toBe(400);
  });

  it("recusa categoria do outro tipo e conta de outra moeda", async () => {
    const tipo = await lancar(C.ana as string, { categoriaId: receita });
    expect(tipo.statusCode).toBe(400);
    expect(tipo.json().message).toMatch(/despesa/);
    const moeda = await lancar(C.ana as string, { contaId: contaUsd });
    expect(moeda.statusCode).toBe(400);
    expect(moeda.json().message).toMatch(/BRL/);
    const soma = await lancar(C.ana as string, {
      valorCentavos: 1000,
      parcelas: [
        { valorCentavos: 400, vencimento: FUTURO },
        { valorCentavos: 500, vencimento: "2099-02-15" },
      ],
    });
    expect(soma.statusCode).toBe(400);
  });

  it("baixa parcial, total com juros, estorno que reabre e cancelar só sem baixa", async () => {
    const r = await lancar(C.ana as string, {
      descricao: "Conta de luz",
      valorCentavos: 10000,
      vencimento: PASSADO,
    });
    const id = r.json().lancamento.id as string;
    expect(r.json().lancamento.situacao).toBe("atrasado");

    const futura = await pedir("POST", `/financeiro/lancamentos/${id}/baixas`, C.ana as string, {
      pagoEm: FUTURO,
    });
    expect(futura.statusCode).toBe(400);

    const parcial = await pedir("POST", `/financeiro/lancamentos/${id}/baixas`, C.ana as string, {
      pagoEm: PASSADO,
      valorPagoCentavos: 4000,
    });
    expect(parcial.statusCode, parcial.body).toBe(201);
    expect(parcial.json().lancamento).toMatchObject({ situacao: "atrasado", quitadoCentavos: 4000 });

    const demais = await pedir("POST", `/financeiro/lancamentos/${id}/baixas`, C.ana as string, {
      pagoEm: PASSADO,
      valorPagoCentavos: 7000,
    });
    expect(demais.statusCode).toBe(400);

    const cancelar = await pedir("POST", `/financeiro/lancamentos/${id}/cancelar`, C.ana as string, {
      motivo: "Errado",
    });
    expect(cancelar.statusCode).toBe(400);

    // O resto com R$ 5,00 de juros: o valor pago padrão é o que falta mais os juros.
    const total = await pedir("POST", `/financeiro/lancamentos/${id}/baixas`, C.ana as string, {
      pagoEm: "2020-03-20",
      jurosCentavos: 500,
    });
    expect(total.statusCode, total.body).toBe(201);
    expect(total.json().lancamento).toMatchObject({
      situacao: "pago",
      quitadoCentavos: 10000,
      pagoEm: "2020-03-20",
    });
    const ultima = (total.json().baixas as { id: string; valorPagoCentavos: number }[]).at(-1);
    expect(ultima?.valorPagoCentavos).toBe(6500);

    const estorno = await pedir("POST", `/financeiro/baixas/${ultima?.id}/estornar`, C.ana as string, {
      motivo: "Pagamento devolvido",
    });
    expect(estorno.statusCode, estorno.body).toBe(200);
    expect(estorno.json().lancamento).toMatchObject({
      situacao: "atrasado",
      quitadoCentavos: 4000,
      pagoEm: null,
    });
    const deNovo = await pedir("POST", `/financeiro/baixas/${ultima?.id}/estornar`, C.ana as string, {
      motivo: "De novo",
    });
    expect(deNovo.statusCode).toBe(400);

    const ev = await dono.query<{ acao: string; detalhes: Record<string, unknown> }>(
      "select acao, detalhes from auditoria.eventos where empresa_id = $1 and alvo->>'id' = $2 order by sequencia",
      [E.Um, id],
    );
    expect(ev.rows.map((e) => e.acao)).toEqual([
      "financeiro.lancou",
      "financeiro.deu_baixa",
      "financeiro.deu_baixa",
      "financeiro.estornou",
    ]);
    expect(JSON.stringify(ev.rows)).not.toMatch(/10000|6500|4000/);

    // Sem baixa ativa, cancela (com motivo) e sai da lista padrão.
    const outro = (await lancar(C.ana as string, { descricao: "Duplicado" })).json().lancamento.id as string;
    const ok = await pedir("POST", `/financeiro/lancamentos/${outro}/cancelar`, C.ana as string, {
      motivo: "Dobrado",
    });
    expect(ok.statusCode, ok.body).toBe(200);
    const lista = (await pedir("GET", "/financeiro/lancamentos?texto=Duplicado", C.ana as string)).json();
    expect(lista.lancamentos).toHaveLength(0);
    const cancelados = (
      await pedir("GET", "/financeiro/lancamentos?texto=Duplicado&situacoes=cancelado", C.ana as string)
    ).json();
    expect(cancelados.lancamentos[0]).toMatchObject({
      situacao: "cancelado",
      motivoDoCancelamento: "Dobrado",
    });
  });

  it("a lista filtra por situação e soma por moeda", async () => {
    const r = await pedir("GET", "/financeiro/lancamentos?situacoes=atrasado&tipo=despesa", C.ana as string);
    expect(r.statusCode, r.body).toBe(200);
    const { lancamentos, totais } = r.json() as {
      lancamentos: { situacao: string; valorCentavos: number; quitadoCentavos: number }[];
      totais: { moeda: string; atrasadoCentavos: number }[];
    };
    expect(lancamentos.length).toBeGreaterThan(0);
    expect(lancamentos.every((l) => l.situacao === "atrasado")).toBe(true);
    const falta = lancamentos.reduce((s, l) => s + l.valorCentavos - l.quitadoCentavos, 0);
    expect(totais).toEqual([expect.objectContaining({ moeda: "BRL", atrasadoCentavos: falta })]);
  });

  it("o membro da área vê e mexe só nos seus; quem não é da área não vê; dar baixa pede o segundo fator", async () => {
    const daAna = (await lancar(C.ana as string, { descricao: "Só da Ana" })).json().lancamento.id as string;
    const daMia = await lancar(C.mia as string, { descricao: "Da Mia" });
    expect(daMia.statusCode, daMia.body).toBe(201);
    const idMia = daMia.json().lancamento.id as string;
    // A Ana põe a Mia como responsável: vira dela também.
    const paraMia = (await lancar(C.ana as string, { descricao: "Para a Mia", responsavelId: P.mia })).json()
      .lancamento.id as string;

    const lista = (await pedir("GET", "/financeiro/lancamentos", C.mia as string)).json().lancamentos as {
      id: string;
    }[];
    const ids = lista.map((l) => l.id);
    expect(ids).toContain(idMia);
    expect(ids).toContain(paraMia);
    expect(ids).not.toContain(daAna);
    expect((await pedir("GET", `/financeiro/lancamentos/${daAna}`, C.mia as string)).statusCode).toBe(404);
    expect(
      (await pedir("POST", `/financeiro/lancamentos/${daAna}`, C.mia as string, { descricao: "x" }))
        .statusCode,
    ).toBe(404);
    expect(
      (await pedir("POST", `/financeiro/lancamentos/${idMia}/baixas`, C.mia as string, { pagoEm: PASSADO }))
        .statusCode,
    ).toBe(201);

    // O gestor vê todos.
    const doGil = (await pedir("GET", "/financeiro/lancamentos", C.gil as string)).json().lancamentos as {
      id: string;
    }[];
    expect(doGil.map((l) => l.id)).toContain(daAna);

    expect((await pedir("GET", "/financeiro/lancamentos", C.vic as string)).statusCode).toBe(403);
    expect((await lancar(C.vic as string, {})).statusCode).toBe(403);

    // Sem o segundo fator ligado, o gestor lança mas não dá baixa.
    expect((await lancar(C.rui as string, { descricao: "Do Rui" })).statusCode).toBe(201);
    const semDois = await pedir("POST", `/financeiro/lancamentos/${daAna}/baixas`, C.rui as string, {
      pagoEm: PASSADO,
    });
    expect(semDois.statusCode).toBe(403);
    expect(semDois.json().code).toBe("SEGUNDO_FATOR_NECESSARIO");
  });

  it("o comprovante precisa ser do formato dito", async () => {
    const id = (await lancar(C.ana as string, { descricao: "Com comprovante" })).json().lancamento
      .id as string;
    const errado = await pedir("POST", `/financeiro/lancamentos/${id}/comprovantes`, C.ana as string, {
      nome: "nota.pdf",
      tipo: "application/pdf",
      arquivo: Buffer.from("não é um pdf").toString("base64"),
    });
    expect(errado.statusCode).toBe(400);
    const pdf = await pedir("POST", `/financeiro/lancamentos/${id}/comprovantes`, C.ana as string, {
      nome: "nota.pdf",
      tipo: "application/pdf",
      arquivo: Buffer.from("%PDF-1.4\n%%EOF").toString("base64"),
    });
    expect(pdf.statusCode, pdf.body).toBe(201);
    const comp = (pdf.json().comprovantes as { id: string; tamanho: number }[])[0];
    expect(comp?.tamanho).toBeGreaterThan(0);
    const url = `/financeiro/lancamentos/${id}/comprovantes/${comp?.id}`;
    expect((await pedir("GET", url, C.ana as string)).statusCode).toBe(302);
    expect((await pedir("GET", url, C.otto as string)).statusCode).toBe(404);
    expect((await pedir("GET", url, C.vic as string)).statusCode).toBe(403);
  });

  it("as ferramentas dos agentes leem e lançam com o menor alcance entre quem pediu e o responsável", async () => {
    const permissoesDe = async (id: string) => {
      const p = await permissoesNaEmpresa(api.poolApp, id, E.Um as string, catalogoDeModulos());
      if (!p) throw new Error("sem permissões");
      return p;
    };
    const mia = await permissoesDe(P.mia as string);
    const ana = await permissoesDe(P.ana as string);
    const lista = (await executarFerramentaDoFinanceiro(
      { poolApp: api.poolApp, empresaId: E.Um as string, permissoes: [ana, mia], pessoaId: P.mia as string },
      "listar_lancamentos",
      {},
    )) as { lancamentos: { descricao: string }[] };
    expect(lista.lancamentos.map((l) => l.descricao)).not.toContain("Só da Ana");
    expect(lista.lancamentos.map((l) => l.descricao)).toContain("Da Mia");

    const lancou = (await executarFerramentaDoFinanceiro(
      { poolApp: api.poolApp, empresaId: E.Um as string, permissoes: [ana], pessoaId: P.ana as string },
      "lancar_receita",
      { descricao: "Projeto do cliente", valorCentavos: 250000, vencimento: FUTURO, categoriaId: receita },
    )) as { lancamento: { tipo: string; situacao: string } };
    expect(lancou.lancamento).toMatchObject({ tipo: "receita", situacao: "em_aberto" });

    const vic = await permissoesDe(P.vic as string);
    await expect(
      executarFerramentaDoFinanceiro(
        {
          poolApp: api.poolApp,
          empresaId: E.Um as string,
          permissoes: [ana, vic],
          pessoaId: P.vic as string,
        },
        "lancar_despesa",
        { descricao: "X", valorCentavos: 100, vencimento: FUTURO },
      ),
    ).rejects.toThrow(/financeiro/);
  });

  it("a outra empresa não vê nem mexe nos lançamentos", async () => {
    const id = (await lancar(C.ana as string, { descricao: "Segredo da Um" })).json().lancamento.id as string;
    expect((await pedir("GET", `/financeiro/lancamentos/${id}`, C.otto as string)).statusCode).toBe(404);
    const lista = (await pedir("GET", "/financeiro/lancamentos", C.otto as string)).json();
    expect(lista.lancamentos).toEqual([]);
    expect(
      (await pedir("POST", `/financeiro/lancamentos/${id}/cancelar`, C.otto as string, { motivo: "x" }))
        .statusCode,
    ).toBe(404);
    // Nem usando a categoria e a conta da Um.
    const r = await pedir("POST", "/financeiro/lancamentos", C.otto as string, {
      tipo: "despesa",
      descricao: "X",
      valorCentavos: 100,
      vencimento: FUTURO,
      categoriaId: despesa,
      contaId: conta,
    });
    expect(r.statusCode).toBe(400);
  });
});
