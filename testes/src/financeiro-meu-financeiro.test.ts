/**
 * Meu financeiro, repetir todo mês, avisos de vencimento e webhooks (M10-02, segunda parte, decisão 0085):
 * - qualquer pessoa pede reembolso com o comprovante; o aviso vai ao gestor da área financeiro; ninguém decide o
 *   próprio pedido; aprovado vira conta a pagar (daqui a 7 dias, quem aprova como responsável); paga, o pedido fica
 *   pago e a pessoa é avisada; o estorno volta; a conta cancelada recusa o pedido;
 * - os dados para receber são da pessoa e só aparecem a quem vê os dados sensíveis do financeiro;
 * - repetir todo mês gera até dois meses à frente, no último dia do mês menor; "esta e as seguintes" muda o modelo;
 *   parar de repetir encerra e cancela os meses em aberto;
 * - os avisos de vencimento saem às 8h uma vez só, ao responsável ou, sem ele ativo, ao gestor e aos administradores
 *   (regra 13: nunca sem destinatário);
 * - os webhooks lancamento.criado, lancamento.pago e lancamento.cancelado levam só os ids.
 */
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import { avisarVencimentos, gerarRepeticoes } from "@mago-os/nucleo/financeiro";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";
const PASSADO = "2020-03-10";
const FUTURO = "2099-01-15";

describe.skipIf(!bancoDisponivel)("financeiro: meu financeiro, repetir todo mês, avisos e webhooks", () => {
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
    // O dia de hoje e as 8h dos avisos no mesmo fuso do teste.
    await dono.query("update empresas set fuso_horario = 'UTC'");
    P.ana = await pessoa("Ana Admin", "ana@teste.invalid", "Um", "administrador", null);
    P.gil = await pessoa("Gil Gestor", "gil@teste.invalid", "Um", "gestor_area", "financeiro");
    P.mia = await pessoa("Mia Membro", "mia@teste.invalid", "Um", "funcionario", "financeiro");
    P.vic = await pessoa("Vic Vendas", "vic@teste.invalid", "Um", "funcionario", "comercial");
    P.rui = await pessoa("Rui Sem 2FA", "rui@teste.invalid", "Um", "gestor_area", "financeiro");
    P.otto = await pessoa("Otto Outra", "otto@teste.invalid", "Dois", "administrador", null);
    P.ze = await pessoa("Zé da Dois", "ze@teste.invalid", "Dois", "funcionario", "comercial");
    for (const k of ["ana", "gil", "mia", "vic", "otto", "ze"]) C[k] = await entrar(`${k}@teste.invalid`);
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

  const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]).toString("base64");
  const hojeUtc = () => new Date().toISOString().slice(0, 10);
  const maisDias = (dia: string, n: number) => {
    const d = new Date(`${dia}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const avisos = async (pessoaId: string, tipo: string) =>
    (
      await dono.query<{ texto: string }>(
        "select texto from avisos where pessoa_id = $1 and tipo = $2 order by criado_em",
        [pessoaId, tipo],
      )
    ).rows.map((x) => x.texto);
  const pedirReembolso = (cookie: string, corpo: Record<string, unknown> = {}) =>
    pedir("POST", "/meu-financeiro/reembolsos", cookie, {
      descricao: "Uber para o cliente",
      valorCentavos: 4590,
      gastoEm: hojeUtc(),
      comprovante: { nome: "recibo.jpg", tipo: "image/jpeg", arquivo: JPG },
      ...corpo,
    });

  it("reembolso: pede quem nem vê o financeiro, aprova o gestor, paga e avisa; o estorno volta", async () => {
    const r = await pedirReembolso(C.vic as string);
    expect(r.statusCode, r.body).toBe(201);
    const id = r.json().id as string;
    expect(r.json()).toMatchObject({ situacao: "enviado", pessoaId: P.vic, valorCentavos: 4590 });
    // O aviso vai ao gestor da área financeiro; com gestor, não aos administradores.
    expect(await avisos(P.gil as string, "reembolso_pedido")).toEqual([
      'Vic Vendas pediu reembolso: "Uber para o cliente".',
    ]);
    expect(await avisos(P.ana as string, "reembolso_pedido")).toEqual([]);
    // Vic vê o próprio pedido, mas não a lista de quem aprova; a data do gasto não pode ser no futuro.
    const meu = await pedir("GET", "/meu-financeiro", C.vic as string);
    expect(meu.json().reembolsos.map((x: { id: string }) => x.id)).toEqual([id]);
    expect((await pedir("GET", "/financeiro/reembolsos", C.vic as string)).statusCode).toBe(403);
    expect((await pedir("GET", "/financeiro/reembolsos", C.mia as string)).statusCode).toBe(403);
    expect((await pedirReembolso(C.vic as string, { gastoEm: FUTURO })).statusCode).toBe(400);
    // Um arquivo que não é do formato informado é recusado.
    const falso = await pedirReembolso(C.vic as string, {
      comprovante: { nome: "x.jpg", tipo: "image/jpeg", arquivo: Buffer.from("texto").toString("base64") },
    });
    expect(falso.statusCode).toBe(400);
    // A comprovação: só a dona e quem aprova baixam.
    expect(
      (await pedir("GET", `/meu-financeiro/reembolsos/${id}/comprovante`, C.vic as string)).statusCode,
    ).toBe(302);
    expect(
      (await pedir("GET", `/meu-financeiro/reembolsos/${id}/comprovante`, C.mia as string)).statusCode,
    ).toBe(404);
    expect((await pedir("GET", `/financeiro/reembolsos/${id}/comprovante`, C.gil as string)).statusCode).toBe(
      302,
    );

    // Aprovar sem data: daqui a 7 dias, com quem aprova como responsável.
    const ok = await pedir("POST", `/financeiro/reembolsos/${id}/decidir`, C.gil as string, {
      decisao: "aprovar",
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toMatchObject({
      situacao: "aprovado",
      decididoPor: P.gil,
      pagarAte: maisDias(hojeUtc(), 7),
    });
    const lancamentoId = ok.json().lancamentoId as string;
    const aPagar = (await pedir("GET", `/financeiro/lancamentos/${lancamentoId}`, C.gil as string)).json()
      .lancamento;
    expect(aPagar).toMatchObject({
      tipo: "despesa",
      valorCentavos: 4590,
      responsavelId: P.gil,
      descricao: "Reembolso: Uber para o cliente",
      situacao: "em_aberto",
    });
    expect(await avisos(P.vic as string, "reembolso_decidido")).toEqual([
      `O seu reembolso "Uber para o cliente" foi aprovado. Pagamento previsto até ${maisDias(hojeUtc(), 7)
        .split("-")
        .reverse()
        .join("/")}.`,
    ]);
    const deNovo = await pedir("POST", `/financeiro/reembolsos/${id}/decidir`, C.gil as string, {
      decisao: "aprovar",
    });
    expect(deNovo.statusCode).toBe(400);

    // Paga: o pedido fica pago e Vic é avisada.
    const comConta = await pedir("POST", `/financeiro/lancamentos/${lancamentoId}/baixas`, C.gil as string, {
      pagoEm: hojeUtc(),
      contaId: conta,
    });
    expect(comConta.statusCode, comConta.body).toBe(201);
    const pago = (await pedir("GET", "/meu-financeiro", C.vic as string)).json().reembolsos[0];
    expect(pago).toMatchObject({ situacao: "pago", pagoEm: hojeUtc() });
    expect(await avisos(P.vic as string, "reembolso_pago")).toEqual([
      'O seu reembolso "Uber para o cliente" foi pago.',
    ]);

    // O estorno da baixa volta o pedido para aprovado.
    const baixaId = (comConta.json().baixas as { id: string }[])[0]?.id;
    const est = await pedir("POST", `/financeiro/baixas/${baixaId}/estornar`, C.gil as string, {
      motivo: "Errado",
    });
    expect(est.statusCode, est.body).toBe(200);
    expect((await pedir("GET", "/meu-financeiro", C.vic as string)).json().reembolsos[0].situacao).toBe(
      "aprovado",
    );

    // A conta cancelada recusa o pedido, com o motivo, e Vic é avisada.
    const canc = await pedir("POST", `/financeiro/lancamentos/${lancamentoId}/cancelar`, C.gil as string, {
      motivo: "Duplicado",
    });
    expect(canc.statusCode, canc.body).toBe(200);
    const recusado = (await pedir("GET", "/meu-financeiro", C.vic as string)).json().reembolsos[0];
    expect(recusado).toMatchObject({ situacao: "recusado", lancamentoId: null });
    expect(recusado.motivoDaRecusa).toContain("Duplicado");
  });

  it("ninguém decide o próprio pedido; recusar pede motivo; a outra empresa não vê", async () => {
    const r = await pedirReembolso(C.gil as string, { descricao: "Almoço com fornecedor" });
    expect(r.statusCode, r.body).toBe(201);
    const id = r.json().id as string;
    // O próprio gestor não recebe o aviso do pedido dele (só o outro gestor da área, Rui).
    expect(await avisos(P.gil as string, "reembolso_pedido")).not.toContain(
      'Gil Gestor pediu reembolso: "Almoço com fornecedor".',
    );
    const proprio = await pedir("POST", `/financeiro/reembolsos/${id}/decidir`, C.gil as string, {
      decisao: "aprovar",
    });
    expect(proprio.statusCode).toBe(400);
    expect(proprio.json().message).toMatch(/Outra pessoa/);
    expect(
      (await pedir("POST", `/financeiro/reembolsos/${id}/decidir`, C.ana as string, { decisao: "recusar" }))
        .statusCode,
    ).toBe(400);
    expect((await pedir("GET", `/financeiro/reembolsos/${id}`, C.otto as string)).statusCode).toBe(404);
    const nao = await pedir("POST", `/financeiro/reembolsos/${id}/decidir`, C.ana as string, {
      decisao: "recusar",
      motivo: "Fora da política",
    });
    expect(nao.statusCode, nao.body).toBe(200);
    expect(nao.json()).toMatchObject({
      situacao: "recusado",
      motivoDaRecusa: "Fora da política",
      lancamentoId: null,
    });
    expect(await avisos(P.gil as string, "reembolso_decidido")).toEqual([
      'O seu reembolso "Almoço com fornecedor" foi recusado: Fora da política',
    ]);
  });

  it("dados para receber: a pessoa grava e apaga; quem aprova vê só se vê os dados sensíveis", async () => {
    expect(
      (
        await pedir("POST", "/meu-financeiro/dados-para-receber", C.mia as string, {
          tipoDaChavePix: "email",
        })
      ).statusCode,
    ).toBe(400);
    const sem = await pedir("POST", "/meu-financeiro/dados-para-receber", C.mia as string, {
      tipoDaChavePix: null,
      chavePix: null,
      banco: null,
      agencia: null,
      conta: null,
      titular: null,
    });
    expect(sem.statusCode).toBe(400);
    const ok = await pedir("POST", "/meu-financeiro/dados-para-receber", C.mia as string, {
      tipoDaChavePix: "email",
      chavePix: "mia@pix.invalid",
      banco: null,
      agencia: null,
      conta: null,
      titular: null,
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect((await pedir("GET", "/meu-financeiro", C.mia as string)).json().dadosParaReceber).toMatchObject({
      chavePix: "mia@pix.invalid",
    });
    const id = (await pedirReembolso(C.mia as string)).json().id as string;
    const gestor = (await pedir("GET", `/financeiro/reembolsos/${id}`, C.gil as string)).json();
    expect(gestor.dadosParaReceber).toMatchObject({ tipoDaChavePix: "email", chavePix: "mia@pix.invalid" });
    // A auditoria do pedido e da mudança dos dados não leva valores nem a chave.
    const aud = await dono.query<{ detalhes: unknown }>(
      "select detalhes from auditoria.eventos where acao in ('financeiro.pediu_reembolso', 'financeiro.mudou_dados_para_receber')",
    );
    expect(JSON.stringify(aud.rows)).not.toMatch(/4590|mia@pix/);
    const apagou = await pedir("DELETE", "/meu-financeiro/dados-para-receber", C.mia as string);
    expect(apagou.statusCode).toBe(200);
    expect((await pedir("GET", "/meu-financeiro", C.mia as string)).json().dadosParaReceber).toBeNull();
  });

  it("repetir todo mês: gera até dois meses à frente, no último dia do mês menor, e para de repetir", async () => {
    expect((await lancar(C.ana as string, { repetirTodoMes: true, parcelas: 2 })).statusCode).toBe(400);
    // Lançado hoje: este mês e os dois seguintes.
    const agora = await lancar(C.ana as string, {
      descricao: "Internet",
      vencimento: hojeUtc(),
      repetirTodoMes: true,
    });
    expect(agora.statusCode, agora.body).toBe(201);
    expect(agora.json().ids).toHaveLength(3);

    // Lançado num futuro distante: só o primeiro; a rotina gera o resto quando chega a hora.
    const r = await lancar(C.ana as string, {
      descricao: "Aluguel",
      vencimento: "2099-01-31",
      repetirTodoMes: true,
    });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().ids).toHaveLength(1);
    const repeticaoId = r.json().lancamento.repeticaoId as string;
    expect(repeticaoId).toBeTruthy();
    expect(await gerarRepeticoes(api.poolApp, new Date("2099-03-15T12:00:00Z"))).toBeGreaterThanOrEqual(4);
    const meses = async () =>
      (
        await dono.query<{ vencimento: string; valor: number; situacao: string; id: string }>(
          `select to_char(vencimento, 'YYYY-MM-DD') as vencimento, valor_centavos::int as valor, situacao, id
             from lancamentos_financeiros where repeticao_id = $1 order by competencia`,
          [repeticaoId],
        )
      ).rows;
    expect((await meses()).map((m) => m.vencimento)).toEqual([
      "2099-01-31",
      "2099-02-28",
      "2099-03-31",
      "2099-04-30",
      "2099-05-31",
    ]);
    // De novo no mesmo dia: nada a mais.
    await gerarRepeticoes(api.poolApp, new Date("2099-03-15T12:00:00Z"));
    expect(await meses()).toHaveLength(5);

    // "Esta e as seguintes" a partir de março muda março a maio e o modelo (junho nasce com o valor novo).
    const marco = (await meses())[2]?.id as string;
    const mudou = await pedir("POST", `/financeiro/lancamentos/${marco}`, C.ana as string, {
      valorCentavos: 120000,
      aplicarEm: "esta_e_as_seguintes",
    });
    expect(mudou.statusCode, mudou.body).toBe(200);
    expect(mudou.json().ids).toHaveLength(3);
    await gerarRepeticoes(api.poolApp, new Date("2099-04-02T12:00:00Z"));
    expect((await meses()).map((m) => m.valor)).toEqual([100000, 100000, 120000, 120000, 120000, 120000]);

    // Parar de repetir a partir de fevereiro, cancelando os meses em aberto depois dele.
    const fevereiro = (await meses())[1]?.id as string;
    const parou = await pedir(
      "POST",
      `/financeiro/lancamentos/${fevereiro}/parar-de-repetir`,
      C.ana as string,
      {
        cancelarEmAberto: true,
      },
    );
    expect(parou.statusCode, parou.body).toBe(200);
    expect(parou.json()).toMatchObject({ encerrou: true });
    expect(parou.json().cancelados).toHaveLength(4);
    expect((await meses()).map((m) => m.situacao)).toEqual([
      "em_aberto",
      "em_aberto",
      "cancelado",
      "cancelado",
      "cancelado",
      "cancelado",
    ]);
    await gerarRepeticoes(api.poolApp, new Date("2099-12-01T12:00:00Z"));
    expect(await meses()).toHaveLength(6);
    const unico = (await lancar(C.ana as string, {})).json().ids[0];
    expect(
      (await pedir("POST", `/financeiro/lancamentos/${unico}/parar-de-repetir`, C.ana as string, {}))
        .statusCode,
    ).toBe(400);
  });

  it("avisos de vencimento: às 8h, uma vez, ao responsável; sem ele ativo, ao gestor; sem gestor, aos administradores", async () => {
    const vencendo = (
      await lancar(C.ana as string, {
        descricao: "Hospedagem",
        vencimento: "2098-06-11",
        responsavelId: P.mia,
      })
    ).json().ids[0] as string;
    const vencido = (
      await lancar(C.ana as string, { descricao: "Domínio", vencimento: "2098-06-09", responsavelId: P.vic })
    ).json().ids[0] as string;
    expect(vencendo && vencido).toBeTruthy();
    // Vic sai da empresa: o aviso do vencido vai a quem cuida do financeiro.
    await dono.query(
      "update vinculos set situacao = 'desligado', desligado_em = now() where pessoa_id = $1 and empresa_id = $2",
      [P.vic, E.Um],
    );
    // Antes das 8h (fuso da empresa: UTC), nada.
    await avisarVencimentos(api.poolApp, new Date("2098-06-10T07:30:00Z"));
    expect(await avisos(P.mia as string, "lancamento_vencendo")).toEqual([]);
    await avisarVencimentos(api.poolApp, new Date("2098-06-10T08:30:00Z"));
    await avisarVencimentos(api.poolApp, new Date("2098-06-10T09:30:00Z"));
    expect(await avisos(P.mia as string, "lancamento_vencendo")).toEqual([
      'A conta a pagar "Hospedagem" vence em 11/06/2098.',
    ]);
    expect(await avisos(P.gil as string, "lancamento_vencido")).toContain(
      'A conta a pagar "Domínio" venceu em 09/06/2098 e ainda não tem baixa.',
    );
    // O texto do aviso nunca leva o valor.
    expect(JSON.stringify(await avisos(P.gil as string, "lancamento_vencido"))).not.toMatch(/1\.000|100000/);
    await dono.query(
      "update vinculos set situacao = 'ativo', desligado_em = null where pessoa_id = $1 and empresa_id = $2",
      [P.vic, E.Um],
    );

    // Regra 13: na empresa Dois não há gestor do financeiro; o responsável saiu; o aviso chega ao administrador.
    const d = await lancar(C.otto as string, {
      descricao: "Contador",
      vencimento: "2098-06-08",
      responsavelId: P.ze,
      categoriaId: undefined,
      contaId: undefined,
    });
    expect(d.statusCode, d.body).toBe(201);
    await dono.query(
      "update vinculos set situacao = 'desligado', desligado_em = now() where pessoa_id = $1",
      [P.ze],
    );
    await avisarVencimentos(api.poolApp, new Date("2098-06-10T10:00:00Z"));
    expect(await avisos(P.otto as string, "lancamento_vencido")).toContain(
      'A conta a pagar "Contador" venceu em 08/06/2098 e ainda não tem baixa.',
    );
  });

  it("webhooks: lancamento.criado, lancamento.pago e lancamento.cancelado, só com os ids", async () => {
    const w = await pedir("POST", "/empresa/webhooks", C.ana as string, {
      nome: "n8n",
      url: "https://n8n.exemplo.com.br/webhook",
      eventos: ["lancamento.criado", "lancamento.pago", "lancamento.cancelado"],
    });
    expect(w.statusCode, w.body).toBe(201);
    const webhookId = w.json().webhook.id as string;
    const a = (await lancar(C.ana as string, { descricao: "Pago", vencimento: hojeUtc() })).json()
      .ids[0] as string;
    const b = (await lancar(C.ana as string, { descricao: "Cancelado" })).json().ids[0] as string;
    expect(
      (await pedir("POST", `/financeiro/lancamentos/${a}/baixas`, C.ana as string, { pagoEm: hojeUtc() }))
        .statusCode,
    ).toBe(201);
    expect(
      (await pedir("POST", `/financeiro/lancamentos/${b}/cancelar`, C.ana as string, { motivo: "Não" }))
        .statusCode,
    ).toBe(200);
    const e = await dono.query<{ evento: string; corpo: { dados: Record<string, unknown> } }>(
      "select evento, corpo from entregas_de_webhook where webhook_id = $1 order by criada_em, id",
      [webhookId],
    );
    expect(e.rows.map((x) => `${x.evento}:${x.corpo.dados.id}`)).toEqual([
      `lancamento.criado:${a}`,
      `lancamento.criado:${b}`,
      `lancamento.pago:${a}`,
      `lancamento.cancelado:${b}`,
    ]);
    expect(JSON.stringify(e.rows)).not.toMatch(/100000|valor/i);
  });
});
