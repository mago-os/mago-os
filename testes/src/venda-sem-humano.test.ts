/**
 * Venda sem humano (M9-11, decisão 0083), com o modelo falso: a opção no canal (só com o agente respondendo sozinho,
 * com o valor máximo, quem recebe o resumo e a auditoria); a venda inteira sem pessoa (negócio, itens e proposta pela
 * conversa, sem aprovação, com as condições do canal); o desconto acima do limite vira a oferta do máximo; acima do
 * valor máximo, a venda volta para uma pessoa; o perdido pelo agente, pela recusa no link e pela cadência sem
 * resposta; a opção desligada; o resumo diário (uma vez, às 8h, para quem o canal escolheu); e o isolamento.
 */

import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Canal } from "@mago-os/contratos";
import { criarLogin, criarPoolDoLogin, embaralharSenha, registrarRotasDoLogin } from "@mago-os/nucleo/acesso";
import { registrarRotasDosAgentes } from "@mago-os/nucleo/agentes";
import { type OpcoesDoMotor, rodarExecucao } from "@mago-os/nucleo/agentes-internos";
import { antivirusDeTeste } from "@mago-os/nucleo/anexos/antivirus";
import { criarDepositoEmDisco } from "@mago-os/nucleo/anexos/deposito";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import {
  criarCofre,
  modelosFalsos,
  type PedidoAoModelo,
  provedoresFalsos,
  registrarRotasDasContasDeIa,
} from "@mago-os/nucleo/contas-de-ia";
import {
  criarCanal,
  pedirAoAtendente,
  receberMensagem,
  registrarRotasDasConversas,
  registrarRotasDosCanais,
} from "@mago-os/nucleo/conversas";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import { catalogoDeModulos, criarVerificador } from "@mago-os/nucleo/permissoes";
import {
  cuidarDasCadencias,
  entrarNaCadencia,
  mandarResumosDaEmpresa,
  quemRecebeOResumo,
  recusarProposta,
  registrarRotasDeVendas,
} from "@mago-os/nucleo/vendas";
import Fastify, { type FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const SITE = "https://teste.osmago.invalid";
const SENHA = "uma frase longa e boa para entrar";
const CHAVE = "sk-ant-api03-chave-da-venda-sem-humano-Vs01";
const SEMPRE = { dias: [1, 2, 3, 4, 5, 6, 7], inicio: "00:00", fim: "23:59" };
const DIA_MS = 86_400_000;

describe.skipIf(!bancoDisponivel)("venda sem humano", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolAcesso: pg.Pool;
  let poolApp: pg.Pool;
  let app: FastifyInstance;
  let motor: OpcoesDoMotor;
  let ip = 0;
  let n = 0;
  type Chave = "empresa" | "outra" | "ana" | "rita" | "olga" | "canal" | "sdr" | "conta" | "item";
  const ids = {} as Record<Chave, string>;
  const cookies: Record<string, string> = {};
  const filaDoAgente: { empresaId: string; execucaoId: string }[] = [];
  const enviadas: string[] = [];
  let roteiro: Parameters<typeof modelosFalsos>[0] = [];
  const pedidos: PedidoAoModelo[] = [];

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
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.57.${ip}` },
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

  async function pedir(metodo: "GET" | "POST", url: string, email: string, corpo?: unknown) {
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

  const acordar = (empresaId: string, execucaoId: string) => filaDoAgente.push({ empresaId, execucaoId });

  /** Um cliente escreve e o SDR responde com o roteiro: devolve a conversa e os passos da execução. */
  const atender = async (telefone: string, texto: string, passosDoModelo: typeof roteiro) => {
    n += 1;
    const r = await comEmpresa(poolApp, ids.empresa, (c) =>
      receberMensagem(c, {
        canalId: ids.canal,
        identificador: telefone,
        nomeDoPerfil: `Cliente ${telefone.slice(-4)}`,
        idNoProvedor: `V${n}`,
        tipo: "texto",
        texto,
      }),
    );
    await pedirAoAtendente({ poolApp, acordar, enviar: async () => {} }, ids.empresa, r.conversaId);
    roteiro = passosDoModelo;
    const e = filaDoAgente.shift();
    if (!e) throw new Error("o agente não foi acordado");
    await rodarExecucao(motor, e.empresaId, e.execucaoId);
    const passos = (
      await dono.query<{ ferramenta: string; erro: boolean; resultado: unknown }>(
        `select ferramenta, erro, resultado from passos_de_execucao
          where execucao_id = $1 and tipo = 'ferramenta' order by criado_em, id`,
        [e.execucaoId],
      )
    ).rows;
    return { conversaId: r.conversaId, passos };
  };

  const chama =
    (nome: string, entrada: Record<string, unknown> = {}) =>
    () => ({ chamadas: [{ id: `c${Math.random()}`, nome, entrada }] });
  const responde = (texto: string) => chama("responder_ao_cliente", { texto });

  const negocioDaConversa = async (conversaId: string) =>
    (
      await dono.query<{
        id: string;
        situacao: string;
        motivo: string | null;
        observacao: string | null;
      }>(
        `select n.id, n.situacao, m.nome as motivo, n.observacao_da_perda as observacao
           from negocios n join conversas_com_contatos cv on cv.contato_id = n.contato_id
           left join motivos_de_perda m on m.id = n.motivo_da_perda_id
          where cv.id = $1 order by n.criado_em desc limit 1`,
        [conversaId],
      )
    ).rows[0];

  const canal = async () =>
    (await pedir("GET", "/canais", "ana@vsh.invalid"))
      .json()
      .canais.find((k: Canal) => k.id === ids.canal) as Canal;

  const ligarVenda = (corpo: unknown, email = "ana@vsh.invalid") =>
    pedir("POST", `/canais/${ids.canal}`, email, { vendaSemHumano: corpo });

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    ids.empresa = (
      await dono.query<{ id: string }>(
        "insert into empresas (nome, fuso_horario) values ('Sites Rápidos', 'America/Sao_Paulo') returning id",
      )
    ).rows[0]?.id as string;
    ids.outra = (
      await dono.query<{ id: string }>("insert into empresas (nome) values ('Outra') returning id")
    ).rows[0]?.id as string;
    ids.ana = await criarPessoa(ids.empresa, "Ana Admin", "ana@vsh.invalid", "administrador");
    ids.rita = await criarPessoa(ids.empresa, "Rita Vendas", "rita@vsh.invalid", "funcionario");
    ids.olga = await criarPessoa(ids.outra, "Olga Outra", "olga@vsh.invalid", "administrador");

    poolAcesso = criarPoolDoLogin(banco.urlAcesso);
    poolApp = new pg.Pool({ connectionString: banco.urlApp });
    const carteiro = { async enviarLinkDeSenha() {}, async enviarAparelhoNovo() {} };
    const login = criarLogin(
      {
        bancoUrl: banco.urlAcesso,
        segredo: "segredo-de-teste-com-mais-de-32-caracteres",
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
    const cofre = criarCofre({ atual: { versao: 1, chave: randomBytes(32) }, anteriores: [] });
    registrarRotasDosAgentes(app, {
      verificador,
      poolApp,
      carteiro,
      urlPublica: SITE,
      acordar: () => {},
    } as Parameters<typeof registrarRotasDosAgentes>[1]);
    registrarRotasDasContasDeIa(app, {
      verificador,
      poolApp,
      cofre,
      provedores: provedoresFalsos({ [CHAVE]: ["modelo-bom"] }),
      ambiente: "teste",
    });
    registrarRotasDasConversas(app, verificador, poolApp);
    registrarRotasDosCanais(app, { verificador, poolApp, evolution: null, receber: async () => {} });
    registrarRotasDeVendas(app, verificador, poolApp);
    const enviarAoContato = async (_e: string, mensagemId: string) => {
      enviadas.push(mensagemId);
    };
    motor = {
      poolApp,
      cofre,
      modelos: {
        conversar: async (a, p) => {
          pedidos.push(structuredClone(p));
          const passo = roteiro.shift();
          return modelosFalsos(passo ? [passo] : []).conversar(a, p);
        },
      },
      catalogo: catalogoDeModulos(),
      opcoesMcp: {
        poolApp,
        carteiro,
        urlPublica: SITE,
        log: app.log,
        origem: { canal: "sistema", ip: null, aparelho: null },
        anexos: {
          deposito: criarDepositoEmDisco(SITE, mkdtempSync(join(tmpdir(), "mago-vsh-"))),
          antivirus: antivirusDeTeste,
        },
        segredoDosLinks: "segredo-dos-links-com-mais-de-32-caracteres",
        enviarAoContato,
      },
      log: { error: () => {}, warn: () => {} },
      acordar,
      enviarAoContato,
    } as OpcoesDoMotor;

    ids.canal = (
      await comEmpresa(poolApp, ids.empresa, (c) =>
        criarCanal(c, ids.ana, { nome: "WhatsApp vendas", provedor: "evolution", area: null }),
      )
    ).id;
    await dono.query("update canais_de_contato set situacao = 'conectado' where id = $1", [ids.canal]);
    ids.item = (
      await dono.query<{ id: string }>(
        "insert into itens_do_catalogo (empresa_id, tipo, nome, preco_centavos) values ($1, 'servico', 'Site de uma página', 250000) returning id",
        [ids.empresa],
      )
    ).rows[0]?.id as string;
    ids.sdr = (await pedir("POST", `/canais/${ids.canal}/sdr`, "ana@vsh.invalid")).json().agenteId;
    ids.conta = (
      await pedir("POST", "/ia/contas", "ana@vsh.invalid", {
        nome: "Principal",
        provedor: "anthropic",
        chave: CHAVE,
      })
    ).json().id;
    await pedir("POST", `/ia/contas/${ids.conta}/modelos`, "ana@vsh.invalid", {
      modelos: [{ modelo: "modelo-bom", liberado: true }],
    });
    await pedir("POST", `/agentes/${ids.sdr}/modelos`, "ana@vsh.invalid", {
      modelos: { principal: { contaId: ids.conta, modelo: "modelo-bom" }, reserva: null },
    });
    expect((await pedir("POST", `/agentes/${ids.sdr}/retomar`, "ana@vsh.invalid", {})).statusCode).toBe(200);
  });

  afterAll(async () => {
    await app?.close();
    await poolApp?.end();
    await poolAcesso?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("a opção: só com o agente respondendo sozinho, com o valor máximo; o resumo começa pelo responsável pelo agente", async () => {
    const pedido = {
      valorMaximoCentavos: 600000,
      condicoes: "Pagamento por Pix em até 3 dias após o aceite.",
      quemRecebeOResumo: [],
    };
    // O canal ainda sugere (uma pessoa envia): recusado.
    const antes = await ligarVenda(pedido);
    expect(antes.statusCode).toBe(400);
    expect(antes.json().mensagem ?? antes.body).toContain("agente geral respondendo sozinho");
    await pedir("POST", `/canais/${ids.canal}`, "ana@vsh.invalid", { horario: SEMPRE, modo: "sozinho" });
    // Sem valor máximo (ou abaixo de R$ 1,00), o contrato recusa.
    expect((await ligarVenda({ condicoes: "", quemRecebeOResumo: [] })).statusCode).toBe(400);
    expect((await ligarVenda({ ...pedido, valorMaximoCentavos: 50 })).statusCode).toBe(400);
    // Uma pessoa de outra empresa não recebe o resumo.
    expect((await ligarVenda({ ...pedido, quemRecebeOResumo: [ids.olga] })).statusCode).toBe(400);
    // A Rita (funcionária) não configura canais.
    expect((await ligarVenda(pedido, "rita@vsh.invalid")).statusCode).toBe(403);
    const r = await ligarVenda(pedido);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().canal.vendaSemHumano).toEqual({
      valorMaximoCentavos: 600000,
      condicoes: "Pagamento por Pix em até 3 dias após o aceite.",
      quemRecebeOResumo: [ids.ana],
    });
    expect((await canal()).vendaSemHumano?.quemRecebeOResumo).toEqual([ids.ana]);
    const eventos = await dono.query<{ acao: string; detalhes: Record<string, unknown> }>(
      "select acao, detalhes from auditoria.eventos where acao like 'canal.%venda_sem_humano' order by sequencia",
    );
    expect(eventos.rows).toEqual([
      { acao: "canal.ligou_venda_sem_humano", detalhes: { valorMaximoCentavos: 600000 } },
    ]);
  });

  it("a venda inteira sem pessoa: o agente abre o negócio, põe os itens e manda a proposta pela conversa", async () => {
    const { conversaId, passos } = await atender("5511900001111", "Quero um site de uma página.", [
      chama("abrir_negocio_do_cliente", { titulo: "Site de uma página" }),
      chama("itens_do_negocio_do_cliente", { itens: [{ itemId: ids.item, quantidade: 1 }] }),
      chama("enviar_proposta_ao_cliente", { mensagem: "Segue a proposta do site." }),
      responde("Mandei a proposta aqui na conversa."),
    ]);
    expect(passos.map((p) => [p.ferramenta, p.erro])).toEqual([
      ["abrir_negocio_do_cliente", false],
      ["itens_do_negocio_do_cliente", false],
      ["enviar_proposta_ao_cliente", false],
      ["responder_ao_cliente", false],
    ]);
    // As instruções falam da venda sem humano e do valor máximo.
    expect(pedidos.at(-1)?.sistema).toContain("# Venda sem humano (ligada neste canal)");
    expect(pedidos.at(-1)?.sistema).toContain("R$ 6.000,00");
    const negocio = await negocioDaConversa(conversaId);
    const proposta = await dono.query(
      `select situacao, valor_centavos::int as valor, condicoes, enviada_por_agente_id as agente, conversa_id
         from propostas where negocio_id = $1`,
      [negocio?.id],
    );
    expect(proposta.rows).toEqual([
      {
        situacao: "enviada",
        valor: 250000,
        condicoes: "Pagamento por Pix em até 3 dias após o aceite.",
        agente: ids.sdr,
        conversa_id: conversaId,
      },
    ]);
    // A mensagem com o link saiu pela conversa, sem pedido de aprovação.
    const msg = await dono.query<{ texto: string }>(
      "select texto from mensagens_com_contatos where conversa_id = $1 and direcao = 'saiu' and texto like '%/p/%'",
      [conversaId],
    );
    expect(msg.rows[0]?.texto).toContain("Segue a proposta do site.");
    expect((await dono.query("select 1 from aprovacoes where empresa_id = $1", [ids.empresa])).rowCount).toBe(
      0,
    );
    // De novo: a nova vira a versão seguinte, e a anterior para de valer.
    await atender("5511900001111", "Pode mandar de novo?", [
      chama("enviar_proposta_ao_cliente", {}),
      responde("Mandei de novo."),
    ]);
    const versoes = await dono.query(
      "select versao, situacao from propostas where negocio_id = $1 order by versao",
      [negocio?.id],
    );
    expect(versoes.rows).toEqual([
      { versao: 1, situacao: "substituida" },
      { versao: 2, situacao: "enviada" },
    ]);
    // A anterior venceu: a nova sai como proposta nova, válida por 15 dias.
    await dono.query("update propostas set valida_ate = current_date - 1 where negocio_id = $1", [
      negocio?.id,
    ]);
    const vencida = await atender("5511900001111", "Ainda vale?", [
      chama("enviar_proposta_ao_cliente", {}),
      responde("Mandei uma nova."),
    ]);
    expect(vencida.passos[0]).toMatchObject({ ferramenta: "enviar_proposta_ao_cliente", erro: false });
    const nova = await dono.query(
      `select situacao, (valida_ate - current_date)::int as dias from propostas
        where negocio_id = $1 order by criada_em desc limit 1`,
      [negocio?.id],
    );
    expect(nova.rows[0]).toMatchObject({ situacao: "enviada" });
    expect(nova.rows[0]?.dias).toBeGreaterThanOrEqual(14);
  });

  it("o desconto acima do limite não pede aprovação: o agente sem limite não dá desconto", async () => {
    const { passos } = await atender("5511900002222", "Quero o site, mas com 20% de desconto.", [
      chama("abrir_negocio_do_cliente", { titulo: "Site" }),
      chama("itens_do_negocio_do_cliente", { itens: [{ itemId: ids.item, quantidade: 1 }] }),
      chama("oferecer_desconto", { descontoPorcento: 20, motivo: "O cliente pediu." }),
      responde("Não consigo dar desconto, mas o preço já é o melhor."),
    ]);
    expect(passos[2]).toMatchObject({ ferramenta: "oferecer_desconto", erro: false });
    expect(passos[2]?.resultado).toMatchObject({ situacao: "acima_do_limite", maiorDescontoPorcento: 0 });
    expect((await dono.query("select 1 from aprovacoes where empresa_id = $1", [ids.empresa])).rowCount).toBe(
      0,
    );
  });

  it("acima do valor máximo, a proposta não sai e a venda volta para uma pessoa", async () => {
    const { conversaId, passos } = await atender("5511900003333", "Quero três sites.", [
      chama("abrir_negocio_do_cliente", { titulo: "Três sites" }),
      chama("itens_do_negocio_do_cliente", { itens: [{ itemId: ids.item, quantidade: 3 }] }),
      chama("enviar_proposta_ao_cliente", {}),
      chama("passar_para_uma_pessoa", {
        motivo: "acima_do_valor_maximo",
        resumo: "Cliente quer três sites (R$ 7.500,00).",
      }),
    ]);
    expect(passos.map((p) => [p.ferramenta, p.erro])).toEqual([
      ["abrir_negocio_do_cliente", false],
      ["itens_do_negocio_do_cliente", false],
      ["enviar_proposta_ao_cliente", true],
      ["passar_para_uma_pessoa", false],
    ]);
    expect(JSON.stringify(passos[2]?.resultado)).toContain("acima_do_valor_maximo");
    const cv = await dono.query("select motivo_da_passagem from conversas_com_contatos where id = $1", [
      conversaId,
    ]);
    expect(cv.rows[0]).toEqual({ motivo_da_passagem: "acima_do_valor_maximo" });
    expect(
      (
        await dono.query(
          "select 1 from propostas p join negocios n on n.id = p.negocio_id where n.titulo = 'Três sites'",
        )
      ).rowCount,
    ).toBe(0);
  });

  it("perdido: pelo agente com o motivo da empresa, pela recusa no link e pela cadência que terminou sem resposta", async () => {
    // Pelo agente: ver_negocio_do_cliente mostra os motivos; o motivo de outra empresa (ou inventado) é recusado.
    const motivo = (
      await dono.query<{ id: string }>(
        "select id from motivos_de_perda where empresa_id = $1 and nome = 'Escolheu um concorrente'",
        [ids.empresa],
      )
    ).rows[0]?.id as string;
    const agente = await atender("5511900004444", "Quero um site.", [
      chama("abrir_negocio_do_cliente", { titulo: "Site" }),
      responde("Ótimo! Me conte mais."),
    ]);
    const visto = await atender("5511900004444", "Desisti, fechei com outra agência.", [
      chama("ver_negocio_do_cliente", {}),
      chama("marcar_perdido_do_cliente", { motivoDaPerdaId: ids.olga, observacao: "x" }),
      chama("marcar_perdido_do_cliente", {
        motivoDaPerdaId: motivo,
        observacao: "Fechou com outra agência.",
      }),
      responde("Tudo bem, obrigado pelo contato!"),
    ]);
    expect(visto.passos.map((p) => [p.ferramenta, p.erro])).toEqual([
      ["ver_negocio_do_cliente", false],
      ["marcar_perdido_do_cliente", true],
      ["marcar_perdido_do_cliente", false],
      ["responder_ao_cliente", false],
    ]);
    expect(JSON.stringify(visto.passos[0]?.resultado)).toContain("Escolheu um concorrente");
    expect(await negocioDaConversa(agente.conversaId)).toMatchObject({
      situacao: "perdido",
      motivo: "Escolheu um concorrente",
      observacao: "Pelo agente, na venda sem humano: Fechou com outra agência.",
    });

    // Pela recusa no link: o negócio vira perdido ("Outro"), com o que o cliente escreveu.
    const recusa = await atender("5511900005555", "Quero um site.", [
      chama("abrir_negocio_do_cliente", { titulo: "Site" }),
      chama("itens_do_negocio_do_cliente", { itens: [{ itemId: ids.item, quantidade: 1 }] }),
      chama("enviar_proposta_ao_cliente", {}),
      responde("Mandei a proposta."),
    ]);
    const negocioDaRecusa = await negocioDaConversa(recusa.conversaId);
    const proposta = (
      await dono.query<{ id: string }>("select id from propostas where negocio_id = $1", [
        negocioDaRecusa?.id,
      ])
    ).rows[0]?.id as string;
    await comEmpresa(poolApp, ids.empresa, (c) => recusarProposta(c, proposta, "Achei caro."));
    expect(await negocioDaConversa(recusa.conversaId)).toMatchObject({
      situacao: "perdido",
      motivo: "Outro",
      observacao: "Venda sem humano: o cliente recusou a proposta: Achei caro.",
    });

    // Pela cadência: depois do último passo, uma semana sem resposta fecha o negócio ("Parou de responder").
    const sumiu = await atender("5511900006666", "Quero um site.", [
      chama("abrir_negocio_do_cliente", { titulo: "Site" }),
      responde("Me conte mais."),
    ]);
    const negocio = (await negocioDaConversa(sumiu.conversaId))?.id as string;
    const cadencia = (
      await dono.query<{ id: string }>(
        "insert into cadencias (empresa_id, nome, criada_por) values ($1, 'Sumiu', $2) returning id",
        [ids.empresa, ids.ana],
      )
    ).rows[0]?.id as string;
    await dono.query(
      "insert into passos_de_cadencia (empresa_id, cadencia_id, ordem, espera_em_minutos, modo, texto) values ($1, $2, 0, 0, 'texto', 'Ainda quer o site?')",
      [ids.empresa, cadencia],
    );
    await comEmpresa(poolApp, ids.empresa, (c) =>
      entrarNaCadencia(c, negocio, cadencia, "manual", { pessoaId: ids.ana, agenteId: null }),
    );
    const cuidar = (agora: Date) =>
      cuidarDasCadencias(
        { poolApp, enviar: async () => {}, acordar, log: { error: (o) => console.error(o) } },
        agora,
      );
    // Ao meio-dia de amanhã em São Paulo (fora do silêncio), e oito dias depois.
    const [ano, mes, dia] = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" })
      .format(new Date())
      .split("-")
      .map(Number) as [number, number, number];
    const meioDia = Date.UTC(ano, mes - 1, dia + 1, 15, 0);
    await cuidar(new Date(meioDia));
    const i = await dono.query("select situacao from inscricoes_em_cadencia where negocio_id = $1", [
      negocio,
    ]);
    expect(i.rows[0]).toEqual({ situacao: "ativa" });
    expect((await negocioDaConversa(sumiu.conversaId))?.situacao).toBe("aberto");
    await cuidar(new Date(meioDia + 8 * DIA_MS));
    expect(await negocioDaConversa(sumiu.conversaId)).toMatchObject({
      situacao: "perdido",
      motivo: "Parou de responder",
      observacao: "Venda sem humano: a cadência terminou sem resposta.",
    });
  });

  it("o resumo diário: às 8h, uma vez, para quem o canal escolheu; sem ninguém ativo, os administradores", async () => {
    const fuso = "America/Sao_Paulo";
    const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: fuso }).format(new Date());
    const [a, m, d] = hoje.split("-").map(Number) as [number, number, number];
    // Amanhã às 7h e às 8h05 em São Paulo (UTC-3).
    const amanha = (h: number, mi: number) => new Date(Date.UTC(a, m - 1, d + 1, h + 3, mi));
    const mandar = (agora: Date) => comEmpresa(poolApp, ids.empresa, (c) => mandarResumosDaEmpresa(c, agora));
    expect(await mandar(amanha(7, 0))).toBe(0);
    expect(await mandar(amanha(8, 5))).toBe(1);
    expect(await mandar(amanha(8, 20))).toBe(0);
    const aviso = await dono.query<{ texto: string; link: string; pessoa_id: string }>(
      "select texto, link, pessoa_id from avisos where tipo = 'resumo_da_venda_sem_humano'",
    );
    expect(aviso.rows).toHaveLength(1);
    expect(aviso.rows[0]).toMatchObject({ link: "/vendas", pessoa_id: ids.ana });
    // 4 propostas enviadas (2 versões e a nova depois de vencer, mais a recusada) e 3 perdidos.
    expect(aviso.rows[0]?.texto).toContain("Venda sem humano no canal WhatsApp vendas");
    expect(aviso.rows[0]?.texto).toContain("3 perdidos");
    expect(aviso.rows[0]?.texto).toContain("4 propostas enviadas");
    // A Rita recebe no lugar da Ana; quando ela sai da empresa, vão os administradores.
    expect(
      (await ligarVenda({ valorMaximoCentavos: 600000, condicoes: "", quemRecebeOResumo: [ids.rita] }))
        .statusCode,
    ).toBe(200);
    expect(await comEmpresa(poolApp, ids.empresa, (c) => quemRecebeOResumo(c, ids.canal))).toEqual([
      ids.rita,
    ]);
    await dono.query(
      "update vinculos set situacao = 'desligado', desligado_em = now() where pessoa_id = $1",
      [ids.rita],
    );
    expect(await comEmpresa(poolApp, ids.empresa, (c) => quemRecebeOResumo(c, ids.canal))).toEqual([ids.ana]);
    await dono.query("update vinculos set situacao = 'ativo', desligado_em = null where pessoa_id = $1", [
      ids.rita,
    ]);
  });

  it("com a opção desligada, as ferramentas recusam e o desconto volta a pedir aprovação; a outra empresa não acha o canal", async () => {
    expect((await ligarVenda(null)).statusCode).toBe(200);
    expect((await canal()).vendaSemHumano).toBeNull();
    const { passos } = await atender("5511900007777", "Quero o site com 10% de desconto.", [
      chama("abrir_negocio_do_cliente", { titulo: "Site" }),
      chama("itens_do_negocio_do_cliente", { itens: [{ itemId: ids.item, quantidade: 1 }] }),
      chama("enviar_proposta_ao_cliente", {}),
      chama("oferecer_desconto", { descontoPorcento: 10, motivo: "O cliente pediu." }),
      responde("Vou confirmar com a equipe."),
    ]);
    expect(passos.map((p) => [p.ferramenta, p.erro])).toEqual([
      ["abrir_negocio_do_cliente", false],
      ["itens_do_negocio_do_cliente", false],
      ["enviar_proposta_ao_cliente", true],
      ["oferecer_desconto", false],
      ["responder_ao_cliente", false],
    ]);
    expect(passos[3]?.resultado).toMatchObject({ situacao: "pendente" });
    expect(pedidos.at(-1)?.sistema).not.toContain("# Venda sem humano");
    const eventos = await dono.query<{ acao: string }>(
      "select acao from auditoria.eventos where acao like 'canal.%venda_sem_humano' order by sequencia",
    );
    expect(eventos.rows.map((e) => e.acao)).toEqual([
      "canal.ligou_venda_sem_humano",
      "canal.desligou_venda_sem_humano",
    ]);
    // Isolamento: a outra empresa não acha o canal para ligar a opção.
    expect(
      (
        await ligarVenda(
          { valorMaximoCentavos: 600000, condicoes: "", quemRecebeOResumo: [] },
          "olga@vsh.invalid",
        )
      ).statusCode,
    ).toBe(404);
  });
});
