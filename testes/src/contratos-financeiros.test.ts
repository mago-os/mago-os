/**
 * Contratos recorrentes (M10-07, decisão 0090), com o banco de verdade, a API inteira e o relógio falso da rotina:
 * - o período nasce com a antecedência, uma vez só (a rotina de novo não duplica), no dia do vencimento (ou no último
 *   dia do mês menor), com os itens do catálogo e o preço do momento;
 * - fim da vigência sem renovação encerra; com renovação, ganha mais meses e segue; trimestral pula três meses;
 * - pausado não lança; encerrar pode cancelar os períodos em aberto; mudar os itens vale para os próximos;
 * - só quem vê o financeiro vê; "meus" vê só os seus; outra empresa não vê; as ferramentas dos agentes leem.
 */
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import { executarFerramentaDoFinanceiro, gerarContratos } from "@mago-os/nucleo/financeiro";
import { catalogoDeModulos, permissoesNaEmpresa } from "@mago-os/nucleo/permissoes";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";

describe.skipIf(!bancoDisponivel)("contratos recorrentes", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let api: ApiDeTeste;
  let ip = 0;
  const E: Record<string, string> = {};
  const P: Record<string, string> = {};
  const C: Record<string, string> = {};
  const ids = {} as Record<"contato" | "item" | "outroContato", string>;

  async function pessoa(nome: string, email: string, empresa: string, perfil: string, area: string | null) {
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

  async function entrar(email: string): Promise<string> {
    ip += 1;
    const r = await api.app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.98.${ip}` },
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

  async function criar(corpo: Record<string, unknown>) {
    const r = await pedir("POST", "/financeiro/contratos", C.ana as string, {
      contatoId: ids.contato,
      itens: [{ itemId: ids.item, quantidade: 2 }],
      periodicidade: "mensal",
      diaDoVencimento: 10,
      inicio: "2030-01-01",
      ...corpo,
    });
    expect(r.statusCode, r.body).toBe(201);
    return r.json().contrato as { id: string; valorCentavos: number; fimDaVigencia: string | null };
  }

  const periodos = async (contratoId: string) =>
    (
      await dono.query<{ vencimento: string; valor: number; situacao: string; descricao: string }>(
        `select to_char(vencimento, 'YYYY-MM-DD') as vencimento, valor_centavos::int as valor, situacao, descricao
           from lancamentos_financeiros where contrato_id = $1 order by vencimento`,
        [contratoId],
      )
    ).rows;

  const situacao = async (contratoId: string) =>
    (
      await dono.query<{ situacao: string; fim: string | null; proximo: string }>(
        `select situacao, to_char(fim_da_vigencia, 'YYYY-MM-DD') as fim,
                to_char(proximo_vencimento, 'YYYY-MM-DD') as proximo
           from contratos_financeiros where id = $1`,
        [contratoId],
      )
    ).rows[0];

  /** Roda a rotina num instante do relógio falso (meio-dia em São Paulo). */
  const rodar = (diaSp: string) => gerarContratos(api.poolApp, new Date(`${diaSp}T15:00:00Z`));

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    api = await montarApiDeTeste(banco, { modelos: modelosFalsos([]) });
    for (const nome of ["Um", "Dois"]) {
      const e = await dono.query<{ id: string }>(
        "insert into empresas (nome, fuso_horario) values ($1, 'America/Sao_Paulo') returning id",
        [nome],
      );
      E[nome] = e.rows[0]?.id as string;
    }
    P.ana = await pessoa("Ana Admin", "ana@ctr.invalid", "Um", "administrador", null);
    P.mia = await pessoa("Mia Membro", "mia@ctr.invalid", "Um", "funcionario", "financeiro");
    P.rui = await pessoa("Rui Vendas", "rui@ctr.invalid", "Um", "funcionario", "vendas");
    P.otto = await pessoa("Otto Outra", "otto@ctr.invalid", "Dois", "administrador", null);
    for (const k of ["ana", "mia", "rui", "otto"]) C[k] = await entrar(`${k}@ctr.invalid`);
    for (const [chave, empresa, nome] of [
      ["contato", "Um", "Clínica Sorriso"],
      ["outroContato", "Dois", "Outro Cliente"],
    ] as const)
      ids[chave] = (
        await dono.query<{ id: string }>(
          "insert into contatos (empresa_id, tipo, nome, papeis, criado_por) values ($1, 'organizacao', $2, '{cliente}', $3) returning id",
          [E[empresa], nome, empresa === "Um" ? P.ana : P.otto],
        )
      ).rows[0]?.id as string;
    ids.item = (
      await dono.query<{ id: string }>(
        "insert into itens_do_catalogo (empresa_id, tipo, nome, preco_centavos, recorrencia) values ($1, 'servico', 'Suporte mensal', 25000, 'mensal') returning id",
        [E.Um],
      )
    ).rows[0]?.id as string;
  });

  afterAll(async () => {
    await api?.fechar();
    await dono?.end();
    await banco?.apagar();
  });

  it("lança cada período com a antecedência, uma vez só, com o preço do catálogo", async () => {
    const k = await criar({ titulo: "Suporte da clínica", diaDoVencimento: 31 });
    expect(k.valorCentavos).toBe(50_000);
    expect(k.fimDaVigencia).toBe("2030-12-31");
    expect(await periodos(k.id)).toEqual([]);
    // O preço do catálogo muda depois: o contrato guarda o do momento.
    await dono.query("update itens_do_catalogo set preco_centavos = 99999 where id = $1", [ids.item]);
    expect(await rodar("2030-01-20")).toBe(0);
    expect(await rodar("2030-01-21")).toBeGreaterThanOrEqual(1);
    expect(await rodar("2030-01-21")).toBe(0);
    // Fevereiro tem 28 dias: vence no último dia (o lançamento sai 10 dias antes).
    await rodar("2030-02-18");
    expect(await periodos(k.id)).toEqual([
      {
        vencimento: "2030-01-31",
        valor: 50_000,
        situacao: "em_aberto",
        descricao: "Suporte da clínica, 01/2030",
      },
      {
        vencimento: "2030-02-28",
        valor: 50_000,
        situacao: "em_aberto",
        descricao: "Suporte da clínica, 02/2030",
      },
    ]);
    const l = await dono.query(
      "select contato_id, responsavel_id, tipo from lancamentos_financeiros where contrato_id = $1 limit 1",
      [k.id],
    );
    expect(l.rows[0]).toEqual({ contato_id: ids.contato, responsavel_id: P.ana, tipo: "receita" });
    expect((await situacao(k.id))?.proximo).toBe("2030-03-31");
  });

  it("fim da vigência: sem renovação encerra; com renovação ganha mais meses; trimestral pula três meses", async () => {
    const sem = await criar({ titulo: "Projeto curto", mesesDeVigencia: 3, renovacaoAutomatica: false });
    const com = await criar({ titulo: "Projeto que renova", mesesDeVigencia: 3 });
    const tri = await criar({
      titulo: "Relatório trimestral",
      periodicidade: "trimestral",
      fimDaVigencia: null,
    });
    await rodar("2030-04-15");
    expect((await periodos(sem.id)).map((p) => p.vencimento)).toEqual([
      "2030-01-10",
      "2030-02-10",
      "2030-03-10",
    ]);
    expect(await situacao(sem.id)).toMatchObject({ situacao: "encerrado", fim: "2030-03-31" });
    expect((await periodos(com.id)).map((p) => p.vencimento)).toEqual([
      "2030-01-10",
      "2030-02-10",
      "2030-03-10",
      "2030-04-10",
    ]);
    expect(await situacao(com.id)).toMatchObject({
      situacao: "ativo",
      fim: "2030-06-30",
      proximo: "2030-05-10",
    });
    expect((await periodos(tri.id)).map((p) => p.vencimento)).toEqual(["2030-01-10", "2030-04-10"]);
    expect(await situacao(tri.id)).toMatchObject({ fim: null, proximo: "2030-07-10" });
  });

  it("pausado não lança; mudar os itens vale para os próximos; encerrar cancela os em aberto", async () => {
    const k = await criar({ titulo: "Hospedagem", inicio: "2030-06-01" });
    const pausou = await pedir("POST", `/financeiro/contratos/${k.id}/pausar`, C.ana as string, {});
    expect(pausou.statusCode, pausou.body).toBe(200);
    await rodar("2030-06-05");
    expect(await periodos(k.id)).toEqual([]);
    const retomou = await pedir("POST", `/financeiro/contratos/${k.id}/retomar`, C.ana as string, {});
    expect(retomou.json().contrato.situacao).toBe("ativo");
    await rodar("2030-06-05");
    const mudou = await pedir("POST", `/financeiro/contratos/${k.id}`, C.ana as string, {
      itens: [{ nome: "Hospedagem maior", quantidade: 1, precoCentavos: 70_000 }],
    });
    expect(mudou.statusCode, mudou.body).toBe(200);
    expect(mudou.json().contrato.valorCentavos).toBe(70_000);
    await rodar("2030-07-05");
    // O preço do catálogo já tinha mudado (99.999) quando este contrato nasceu: 2 × 99.999.
    expect((await periodos(k.id)).map((p) => p.valor)).toEqual([199_998, 70_000]);
    const sem = await pedir("POST", `/financeiro/contratos/${k.id}/encerrar`, C.ana as string, {});
    expect(sem.statusCode).toBe(400);
    const encerrou = await pedir("POST", `/financeiro/contratos/${k.id}/encerrar`, C.ana as string, {
      motivo: "O cliente mudou de fornecedor.",
      cancelarEmAberto: true,
    });
    expect(encerrou.statusCode, encerrou.body).toBe(200);
    expect(encerrou.json().cancelados).toHaveLength(2);
    expect((await periodos(k.id)).map((p) => p.situacao)).toEqual(["cancelado", "cancelado"]);
    await rodar("2030-09-05");
    expect(await periodos(k.id)).toHaveLength(2);
    const deNovo = await pedir("POST", `/financeiro/contratos/${k.id}/retomar`, C.ana as string, {});
    expect(deNovo.statusCode).toBe(400);
  });

  it("recusa o que não fecha: reajuste incompleto, item fora do catálogo sem preço, contato de outra empresa", async () => {
    const semMes = await pedir("POST", "/financeiro/contratos", C.ana as string, {
      titulo: "X",
      contatoId: ids.contato,
      itens: [{ itemId: ids.item, quantidade: 1 }],
      periodicidade: "anual",
      diaDoVencimento: 5,
      inicio: "2030-01-01",
      reajuste: "indice",
      indiceDoReajuste: "IPCA",
    });
    expect(semMes.statusCode).toBe(400);
    expect(semMes.json().message).toMatch(/mês do reajuste/);
    const semPreco = await pedir("POST", "/financeiro/contratos", C.ana as string, {
      titulo: "X",
      contatoId: ids.contato,
      itens: [{ nome: "Algo", quantidade: 1 }],
      periodicidade: "mensal",
      diaDoVencimento: 5,
      inicio: "2030-01-01",
    });
    expect(semPreco.statusCode).toBe(400);
    const deFora = await pedir("POST", "/financeiro/contratos", C.ana as string, {
      titulo: "X",
      contatoId: ids.outroContato,
      itens: [{ nome: "Algo", quantidade: 1, precoCentavos: 100 }],
      periodicidade: "mensal",
      diaDoVencimento: 5,
      inicio: "2030-01-01",
    });
    expect(deFora.statusCode).toBe(400);
    const comReajuste = await criar({
      titulo: "Com reajuste",
      reajuste: "percentual",
      reajustePercentual: 5.5,
      mesDoReajuste: 1,
    });
    const visto = await pedir("GET", `/financeiro/contratos/${comReajuste.id}`, C.ana as string);
    expect(visto.json().contrato).toMatchObject({
      reajuste: "percentual",
      reajustePercentual: 5.5,
      mesDoReajuste: 1,
    });
  });

  it("quem vê: o membro da área vê os seus; quem não é do financeiro e a outra empresa não veem", async () => {
    const daMia = await pedir("POST", "/financeiro/contratos", C.mia as string, {
      titulo: "Contrato da Mia",
      contatoId: ids.contato,
      itens: [{ nome: "Consultoria", quantidade: 1, precoCentavos: 10_000 }],
      periodicidade: "mensal",
      diaDoVencimento: 5,
      inicio: "2030-01-01",
    });
    expect(daMia.statusCode, daMia.body).toBe(201);
    const lista = (await pedir("GET", "/financeiro/contratos?situacao=ativo", C.mia as string)).json()
      .contratos as {
      titulo: string;
    }[];
    const todos = (await pedir("GET", "/financeiro/contratos?situacao=ativo", C.ana as string)).json()
      .contratos as {
      id: string;
    }[];
    expect(todos.length).toBeGreaterThan(lista.length);
    expect((await pedir("GET", "/financeiro/contratos", C.rui as string)).statusCode).toBe(403);
    expect((await pedir("GET", "/financeiro/contratos", C.otto as string)).json().contratos).toEqual([]);
    expect((await pedir("GET", `/financeiro/contratos/${todos[0]?.id}`, C.otto as string)).statusCode).toBe(
      404,
    );
    expect(
      (await pedir("POST", `/financeiro/contratos/${todos[0]?.id}/pausar`, C.otto as string, {})).statusCode,
    ).toBe(404);
  });

  it("as ferramentas dos agentes listam e veem, com o alcance de quem atendem", async () => {
    const permissoes = await permissoesNaEmpresa(
      api.poolApp,
      P.ana as string,
      E.Um as string,
      catalogoDeModulos(),
    );
    if (!permissoes) throw new Error("sem permissões");
    const ctx = {
      poolApp: api.poolApp,
      empresaId: E.Um as string,
      permissoes: [permissoes],
      pessoaId: P.ana as string,
    };
    const lista = (await executarFerramentaDoFinanceiro(ctx, "listar_contratos", { situacao: "ativo" })) as {
      contratos: { id: string; titulo: string }[];
    };
    expect(lista.contratos.map((k) => k.titulo)).toContain("Suporte da clínica");
    const suporte = lista.contratos.find((k) => k.titulo === "Suporte da clínica");
    const visto = (await executarFerramentaDoFinanceiro(ctx, "ver_contrato", {
      contratoId: suporte?.id,
    })) as {
      lancamentos: unknown[];
    };
    expect(visto.lancamentos.length).toBeGreaterThanOrEqual(2);
    const daOutra = await permissoesNaEmpresa(
      api.poolApp,
      P.otto as string,
      E.Dois as string,
      catalogoDeModulos(),
    );
    if (!daOutra) throw new Error("sem permissões");
    await expect(
      executarFerramentaDoFinanceiro(
        {
          poolApp: api.poolApp,
          empresaId: E.Dois as string,
          permissoes: [daOutra],
          pessoaId: P.otto as string,
        },
        "ver_contrato",
        { contratoId: suporte?.id },
      ),
    ).rejects.toThrow(/não encontrado/);
  });
});
