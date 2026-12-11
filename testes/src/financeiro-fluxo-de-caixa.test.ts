/**
 * Transferências, saldos e fluxo de caixa (M10-03, decisão 0086), com o banco de verdade:
 * - o saldo de cada conta soma o saldo inicial, as baixas e as transferências (sem as estornadas); o consolidado soma
 *   por moeda, sem converter;
 * - transferência só entre contas ativas da mesma moeda, com o segundo fator, e a estornada sai do saldo;
 * - o fluxo traz o realizado, o previsto (o atrasado entra hoje), o saldo de cada período e o primeiro negativo;
 *   por conta, só aquela conta; por centro de custo, sem saldo;
 * - só quem vê os dados sensíveis do financeiro vê saldos e fluxo (o membro da área, não); outra empresa não vê
 *   nem mexe; a ferramenta dos agentes segue a mesma regra; a auditoria não leva valores.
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

const hoje = new Date().toISOString().slice(0, 10);
const dias = (n: number) => {
  const d = new Date(`${hoje}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

interface Periodo {
  inicio: string;
  entradasRealizadasCentavos: number;
  saidasRealizadasCentavos: number;
  entradasPrevistasCentavos: number;
  saidasPrevistasCentavos: number;
  transferenciasCentavos: number;
  saldoFinalCentavos: number;
  negativo: boolean;
}
interface FluxoDaMoeda {
  moeda: string;
  saldoInicialCentavos: number;
  periodos: Periodo[];
  primeiroNegativo: string | null;
}

describe.skipIf(!bancoDisponivel)("financeiro: transferências, saldos e fluxo de caixa", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let api: ApiDeTeste;
  const E: Record<string, string> = {};
  const P: Record<string, string> = {};
  const C: Record<string, string> = {};
  const K: Record<string, string> = {};
  let despesa = "";
  let receita = "";
  let centro = "";
  let ip = 0;

  async function entrar(email: string, comSegundoFator = true): Promise<string> {
    ip += 1;
    const r = await api.app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.95.${ip}` },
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

  async function criarConta(cookie: string, nome: string, moeda: string, saldo: number) {
    const r = await pedir("POST", "/financeiro/contas", cookie, {
      nome,
      tipo: "conta_corrente",
      moeda,
      saldoInicialCentavos: saldo,
      saldoInicialEm: dias(-30),
    });
    expect(r.statusCode, r.body).toBe(201);
    return r.json().conta.id as string;
  }

  async function lancar(corpo: Record<string, unknown>) {
    const r = await pedir("POST", "/financeiro/lancamentos", C.ana as string, {
      tipo: "despesa",
      categoriaId: despesa,
      ...corpo,
      ...(corpo.tipo === "receita" ? { categoriaId: receita } : {}),
    });
    expect(r.statusCode, r.body).toBe(201);
    return (r.json().ids as string[])[0] as string;
  }

  const fluxo = async (cookie: string, q: string) => {
    const r = await pedir("GET", `/financeiro/fluxo-de-caixa?${q}`, cookie);
    expect(r.statusCode, r.body).toBe(200);
    return r.json() as {
      comSaldo: boolean;
      moedas: FluxoDaMoeda[];
      saldos: { contaId: string; saldoCentavos: number }[];
      consolidado: { moeda: string; saldoCentavos: number }[];
    };
  };
  const periodo = (m: FluxoDaMoeda | undefined, dia: string) => m?.periodos.find((p) => p.inicio === dia);
  const saldoDe = async (contaId: string) => {
    const r = await pedir("GET", "/financeiro/saldos", C.ana as string);
    expect(r.statusCode, r.body).toBe(200);
    return (r.json().saldos as { contaId: string; saldoCentavos: number }[]).find(
      (s) => s.contaId === contaId,
    )?.saldoCentavos;
  };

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
    await dono.query("update empresas set fuso_horario = 'UTC'");
    P.ana = await pessoa("Ana Admin", "ana@teste.invalid", "Um", "administrador", null);
    P.gil = await pessoa("Gil Gestor", "gil@teste.invalid", "Um", "gestor_area", "financeiro");
    P.mia = await pessoa("Mia Membro", "mia@teste.invalid", "Um", "funcionario", "financeiro");
    P.rui = await pessoa("Rui Sem 2FA", "rui@teste.invalid", "Um", "gestor_area", "financeiro");
    P.otto = await pessoa("Otto Outra", "otto@teste.invalid", "Dois", "administrador", null);
    for (const k of ["ana", "gil", "mia", "otto"]) C[k] = await entrar(`${k}@teste.invalid`);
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
    receita = cats.find((c) => c.tipo === "receita" && c.nivel === 2)?.id as string;
    const cc = await pedir("POST", "/financeiro/centros-de-custo", C.ana as string, { nome: "Projeto X" });
    expect(cc.statusCode, cc.body).toBe(201);
    centro = cc.json().centro.id;

    K.banco = await criarConta(C.ana as string, "Banco", "BRL", 100_000);
    K.caixa = await criarConta(C.ana as string, "Caixa", "BRL", 0);
    K.dolar = await criarConta(C.ana as string, "Dólar", "USD", 5_000);
    K.outra = await criarConta(C.otto as string, "Da Dois", "BRL", 999_999);

    // Pago há 5 dias no Banco, do centro Projeto X.
    const pago = await lancar({
      descricao: "Fornecedor",
      valorCentavos: 30_000,
      vencimento: dias(-5),
      contaId: K.banco,
      centroDeCustoId: centro,
    });
    const b = await pedir("POST", `/financeiro/lancamentos/${pago}/baixas`, C.ana as string, {
      pagoEm: dias(-5),
    });
    expect(b.statusCode, b.body).toBe(201);
    // Em aberto: receita daqui a 10 dias, despesa grande daqui a 3 (deixa o saldo negativo) e uma atrasada no Caixa.
    await lancar({
      tipo: "receita",
      descricao: "Cliente",
      valorCentavos: 50_000,
      vencimento: dias(10),
      contaId: K.banco,
    });
    await lancar({ descricao: "Equipamento", valorCentavos: 200_000, vencimento: dias(3), contaId: K.banco });
    await lancar({ descricao: "Atrasada", valorCentavos: 1_000, vencimento: dias(-2), contaId: K.caixa });
  });

  afterAll(async () => {
    await api?.fechar();
    await dono?.end();
    await banco?.apagar();
  });

  it("transfere entre contas da mesma moeda, com o segundo fator, e o saldo das duas muda", async () => {
    const t = await pedir("POST", "/financeiro/transferencias", C.gil as string, {
      contaDeSaidaId: K.banco,
      contaDeEntradaId: K.caixa,
      valorCentavos: 10_000,
      feitaEm: dias(-1),
      descricao: "Troco do caixa",
    });
    expect(t.statusCode, t.body).toBe(201);
    expect(t.json().transferencia).toMatchObject({ moeda: "BRL", valorCentavos: 10_000, estornadaEm: null });
    expect(await saldoDe(K.banco as string)).toBe(100_000 - 30_000 - 10_000);
    expect(await saldoDe(K.caixa as string)).toBe(10_000);

    const moedas = await pedir("POST", "/financeiro/transferencias", C.ana as string, {
      contaDeSaidaId: K.banco,
      contaDeEntradaId: K.dolar,
      valorCentavos: 100,
      feitaEm: hoje,
    });
    expect(moedas.statusCode).toBe(400);
    expect(moedas.json().message).toMatch(/mesma moeda/);
    const mesma = await pedir("POST", "/financeiro/transferencias", C.ana as string, {
      contaDeSaidaId: K.banco,
      contaDeEntradaId: K.banco,
      valorCentavos: 100,
      feitaEm: hoje,
    });
    expect(mesma.statusCode).toBe(400);
    const futuro = await pedir("POST", "/financeiro/transferencias", C.ana as string, {
      contaDeSaidaId: K.banco,
      contaDeEntradaId: K.caixa,
      valorCentavos: 100,
      feitaEm: dias(5),
    });
    expect(futuro.statusCode).toBe(400);
    const sem2fa = await pedir("POST", "/financeiro/transferencias", C.rui as string, {
      contaDeSaidaId: K.banco,
      contaDeEntradaId: K.caixa,
      valorCentavos: 100,
      feitaEm: hoje,
    });
    expect(sem2fa.statusCode).toBe(403);
    expect(sem2fa.json().code).toBe("SEGUNDO_FATOR_NECESSARIO");

    // A auditoria registra quem e quais contas, nunca o valor.
    const ev = await dono.query<{ detalhes: Record<string, unknown> }>(
      "select detalhes from auditoria.eventos where acao = 'financeiro.transferiu'",
    );
    expect(ev.rows).toHaveLength(1);
    expect(JSON.stringify(ev.rows[0]?.detalhes)).not.toContain("10000");
  });

  it("o fluxo traz o realizado, o previsto (o atrasado hoje), o saldo de cada dia e o primeiro negativo", async () => {
    const f = await fluxo(C.ana as string, `de=${dias(-6)}&ate=${dias(12)}&agrupar=dia`);
    expect(f.comSaldo).toBe(true);
    expect(f.consolidado).toEqual([
      { moeda: "BRL", saldoCentavos: 70_000 },
      { moeda: "USD", saldoCentavos: 5_000 },
    ]);
    const brl = f.moedas.find((x) => x.moeda === "BRL");
    expect(brl?.saldoInicialCentavos).toBe(100_000);
    expect(periodo(brl, dias(-5))).toMatchObject({
      saidasRealizadasCentavos: 30_000,
      saldoFinalCentavos: 70_000,
    });
    // No consolidado, a transferência se anula.
    expect(periodo(brl, dias(-1))).toMatchObject({ transferenciasCentavos: 0, saldoFinalCentavos: 70_000 });
    expect(periodo(brl, hoje)).toMatchObject({ saidasPrevistasCentavos: 1_000, saldoFinalCentavos: 69_000 });
    expect(periodo(brl, dias(3))).toMatchObject({
      saidasPrevistasCentavos: 200_000,
      saldoFinalCentavos: -131_000,
      negativo: true,
    });
    expect(periodo(brl, dias(10))).toMatchObject({
      entradasPrevistasCentavos: 50_000,
      saldoFinalCentavos: -81_000,
    });
    expect(brl?.primeiroNegativo).toBe(dias(3));
    expect(f.moedas.find((x) => x.moeda === "USD")?.periodos.at(-1)?.saldoFinalCentavos).toBe(5_000);

    // Por mês, o mesmo saldo no fim.
    const mes = await fluxo(C.ana as string, `de=${dias(-6)}&ate=${dias(12)}&agrupar=mes`);
    expect(mes.moedas.find((x) => x.moeda === "BRL")?.periodos.at(-1)?.saldoFinalCentavos).toBe(-81_000);
  });

  it("por conta, só aquela conta (com a transferência); por centro de custo, só as entradas e saídas, sem saldo", async () => {
    const caixa = await fluxo(
      C.ana as string,
      `de=${dias(-6)}&ate=${dias(1)}&agrupar=dia&contaId=${K.caixa}`,
    );
    const brl = caixa.moedas.find((x) => x.moeda === "BRL");
    expect(caixa.moedas.map((x) => x.moeda)).toEqual(["BRL"]);
    expect(brl?.saldoInicialCentavos).toBe(0);
    expect(periodo(brl, dias(-1))).toMatchObject({
      transferenciasCentavos: 10_000,
      saldoFinalCentavos: 10_000,
    });
    expect(periodo(brl, hoje)).toMatchObject({ saidasPrevistasCentavos: 1_000, saldoFinalCentavos: 9_000 });

    const porCentro = await fluxo(
      C.ana as string,
      `de=${dias(-6)}&ate=${dias(12)}&agrupar=mes&centroDeCustoId=${centro}`,
    );
    expect(porCentro.comSaldo).toBe(false);
    const c = porCentro.moedas.find((x) => x.moeda === "BRL");
    expect(c?.saldoInicialCentavos).toBe(0);
    const total = c?.periodos.reduce((s, p) => s + p.saidasRealizadasCentavos + p.saidasPrevistasCentavos, 0);
    expect(total).toBe(30_000);
    expect(c?.periodos.some((p) => p.negativo)).toBe(false);
  });

  it("a transferência estornada (com motivo) sai do saldo e fica marcada", async () => {
    const lista = await pedir("GET", `/financeiro/transferencias?de=${dias(-6)}`, C.ana as string);
    const t = (lista.json().transferencias as { id: string }[])[0];
    expect(t).toBeDefined();
    const semMotivo = await pedir(
      "POST",
      `/financeiro/transferencias/${t?.id}/estornar`,
      C.ana as string,
      {},
    );
    expect(semMotivo.statusCode).toBe(400);
    const r = await pedir("POST", `/financeiro/transferencias/${t?.id}/estornar`, C.ana as string, {
      motivo: "Valor errado",
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().transferencia.motivoDoEstorno).toBe("Valor errado");
    expect(await saldoDe(K.banco as string)).toBe(70_000);
    expect(await saldoDe(K.caixa as string)).toBe(0);
    const outraVez = await pedir("POST", `/financeiro/transferencias/${t?.id}/estornar`, C.ana as string, {
      motivo: "De novo",
    });
    expect(outraVez.statusCode).toBe(400);
  });

  it("só quem vê os dados sensíveis vê saldos e fluxo; outra empresa não vê nem mexe", async () => {
    for (const url of ["/financeiro/fluxo-de-caixa", "/financeiro/saldos", "/financeiro/transferencias"])
      expect((await pedir("GET", url, C.mia as string)).statusCode).toBe(403);
    expect((await pedir("GET", "/financeiro/fluxo-de-caixa", C.gil as string)).statusCode).toBe(200);

    const daDois = await fluxo(C.otto as string, "agrupar=mes");
    expect(daDois.saldos.map((s) => s.contaId)).toEqual([K.outra]);
    expect(daDois.consolidado).toEqual([{ moeda: "BRL", saldoCentavos: 999_999 }]);
    const invasao = await pedir("POST", "/financeiro/transferencias", C.otto as string, {
      contaDeSaidaId: K.banco,
      contaDeEntradaId: K.outra,
      valorCentavos: 100,
      feitaEm: hoje,
    });
    expect(invasao.statusCode).toBe(400);
    const lista = await pedir("GET", `/financeiro/transferencias?de=${dias(-30)}`, C.otto as string);
    expect(lista.json().transferencias).toEqual([]);
    const contaDeOutra = await pedir(
      "GET",
      `/financeiro/fluxo-de-caixa?contaId=${K.banco}`,
      C.otto as string,
    );
    expect(contaDeOutra.statusCode).toBe(400);

    const longo = await pedir(
      "GET",
      `/financeiro/fluxo-de-caixa?de=2020-01-01&ate=2026-01-01&agrupar=dia`,
      C.ana as string,
    );
    expect(longo.statusCode).toBe(400);
  });

  it("a ferramenta ver_fluxo_de_caixa só responde se todos que limitam o agente veem os dados sensíveis", async () => {
    const permissoesDe = async (id: string) => {
      const p = await permissoesNaEmpresa(api.poolApp, id, E.Um as string, catalogoDeModulos());
      if (!p) throw new Error("sem permissões");
      return p;
    };
    const gil = await permissoesDe(P.gil as string);
    const mia = await permissoesDe(P.mia as string);
    const feito = (await executarFerramentaDoFinanceiro(
      { poolApp: api.poolApp, empresaId: E.Um as string, permissoes: [gil], pessoaId: P.gil as string },
      "ver_fluxo_de_caixa",
      { agrupar: "mes" },
    )) as { consolidado: { moeda: string; saldoCentavos: number }[] };
    expect(feito.consolidado.find((x) => x.moeda === "BRL")?.saldoCentavos).toBe(70_000);
    await expect(
      executarFerramentaDoFinanceiro(
        {
          poolApp: api.poolApp,
          empresaId: E.Um as string,
          permissoes: [gil, mia],
          pessoaId: P.mia as string,
        },
        "ver_fluxo_de_caixa",
        {},
      ),
    ).rejects.toThrow(/saldos/);
  });
});
