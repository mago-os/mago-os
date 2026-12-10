/**
 * Qualificação por critérios (M9-12, decisão 0079), com o modelo falso e o relógio falso: cada funil nasce com os
 * critérios padrão (somando 100), só quem aprova vendas muda os critérios e a regra do lead frio, e a IA sugere
 * critérios pela conta do coordenador (ajustados para somar 100, com o consumo registrado); a nota do negócio é a soma
 * dos "sim" marcados na ficha, com a conta (quem marcou e o trecho); a nota de lead quente da empresa avisa quem cuida
 * do negócio; o lead frio que respondeu tudo segue a regra do funil (deixar, perder ou nutrir), a nutrição sem
 * resposta vira perdido e o lead que esquenta na nutrição volta ao fluxo; e o isolamento.
 */
import { randomBytes } from "node:crypto";
import { CRITERIOS_PADRAO, type QualificacaoDoFunil, type QualificacaoDoNegocio } from "@mago-os/contratos";
import { criarLogin, criarPoolDoLogin, embaralharSenha, registrarRotasDoLogin } from "@mago-os/nucleo/acesso";
import { registrarRotasDosAgentes } from "@mago-os/nucleo/agentes";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import {
  criarCofre,
  modelosFalsos,
  type PedidoAoModelo,
  provedoresFalsos,
  registrarRotasDasContasDeIa,
} from "@mago-os/nucleo/contas-de-ia";
import { criarCanal, receberMensagem } from "@mago-os/nucleo/conversas";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import { catalogoDeModulos, criarVerificador } from "@mago-os/nucleo/permissoes";
import {
  cuidarDasCadencias,
  registrarRotasDaQualificacao,
  registrarRotasDasCadencias,
  registrarRotasDeVendas,
} from "@mago-os/nucleo/vendas";
import Fastify, { type FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const SITE = "https://teste.osmago.invalid";
const SENHA = "uma frase longa e boa para entrar";
const CHAVE = "sk-ant-api03-chave-da-qualificacao-Qa01";
const DIA = 86_400_000;
const DEIXAR = {
  regra: "deixar",
  etapaDeNutricaoId: null,
  cadenciaDeNutricaoId: null,
  perderSemResposta: false,
};

describe.skipIf(!bancoDisponivel)("qualificação por critérios", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolAcesso: pg.Pool;
  let poolApp: pg.Pool;
  let app: FastifyInstance;
  let ip = 0;
  let n = 0;
  type Chave = "empresa" | "outra" | "ana" | "rita" | "olga" | "canal" | "contato" | "funil" | "cadencia";
  const ids = {} as Record<Chave, string>;
  const cookies: Record<string, string> = {};
  const etapas: Record<string, string> = {};
  const criterios: Record<string, string> = {};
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

  const cuidar = (agora: Date) =>
    cuidarDasCadencias(
      { poolApp, enviar: async () => {}, acordar: () => {}, log: { error: (o) => console.error(o) } },
      agora,
    );

  /** Um negócio novo do contato da conversa, com a Rita como responsável. */
  const novoNegocio = async (titulo: string) => {
    const r = await pedir("POST", "/vendas/negocios", "ana@qua.invalid", {
      titulo,
      contatoId: ids.contato,
      responsavel: { tipo: "pessoa", pessoaId: ids.rita },
    });
    expect(r.statusCode, r.body).toBe(201);
    return r.json().negocio.id as string;
  };

  const marcar = (
    negocioId: string,
    marcas: Record<string, "sim" | "nao" | "nao_sei">,
    email = "rita@qua.invalid",
  ) =>
    pedir("POST", `/vendas/negocios/${negocioId}/qualificacao`, email, {
      marcas: Object.entries(marcas).map(([nome, marca]) => ({ criterioId: criterios[nome], marca })),
    });

  /** Só "Segmento" e "Porte" com sim (35 pontos); o resto com não: frio e com tudo respondido. */
  const frioCompleto = {
    Segmento: "sim",
    Porte: "sim",
    Região: "nao",
    Orçamento: "nao",
    Prazo: "nao",
    "Quem decide": "nao",
  } as const;

  const negocio = async (id: string) =>
    (
      await dono.query<{ situacao: string; etapa_id: string; nota: number | null; motivo: string | null }>(
        `select n.situacao, n.etapa_id, n.nota, m.nome as motivo from negocios n
           left join motivos_de_perda m on m.id = n.motivo_da_perda_id where n.id = $1`,
        [id],
      )
    ).rows[0];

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
    ids.ana = await criarPessoa(ids.empresa, "Ana Admin", "ana@qua.invalid", "administrador");
    ids.rita = await criarPessoa(ids.empresa, "Rita Vendas", "rita@qua.invalid", "funcionario");
    ids.olga = await criarPessoa(ids.outra, "Olga Outra", "olga@qua.invalid", "administrador");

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
    registrarRotasDeVendas(app, verificador, poolApp);
    const modelos: Parameters<typeof registrarRotasDaQualificacao>[1]["modelos"] = {
      conversar: async (a, p) => {
        pedidos.push(structuredClone(p));
        const passo = roteiro.shift();
        return modelosFalsos(passo ? [passo] : []).conversar(a, p);
      },
    };
    registrarRotasDasCadencias(app, verificador, poolApp, { cofre, modelos });
    registrarRotasDaQualificacao(app, { verificador, poolApp, cofre, modelos });

    ids.canal = (
      await comEmpresa(poolApp, ids.empresa, (c) =>
        criarCanal(c, ids.ana, { nome: "WhatsApp comercial", provedor: "evolution", area: null }),
      )
    ).id;
    await dono.query("update canais_de_contato set situacao = 'conectado' where id = $1", [ids.canal]);
    n += 1;
    const r = await comEmpresa(poolApp, ids.empresa, (c) =>
      receberMensagem(c, {
        canalId: ids.canal,
        identificador: "5511955554444",
        nomeDoPerfil: "Dra. Clara",
        idNoProvedor: `Q${n}`,
        tipo: "texto",
        texto: "Oi, quero um site.",
      }),
    );
    ids.contato = (
      await dono.query<{ contato_id: string }>(
        "select contato_id from conversas_com_contatos where id = $1",
        [r.conversaId],
      )
    ).rows[0]?.contato_id as string;
    const funis = (await pedir("GET", "/vendas/funis", "ana@qua.invalid")).json().funis as {
      id: string;
      etapas: { id: string; nome: string }[];
    }[];
    ids.funil = funis[0]?.id as string;
    for (const e of funis[0]?.etapas ?? []) etapas[e.nome] = e.id;
  });

  afterAll(async () => {
    await app?.close();
    await poolApp?.end();
    await poolAcesso?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("o funil nasce com os critérios padrão; só quem aprova muda, a soma é 100 e os nomes não se repetem", async () => {
    const r = await pedir("GET", `/vendas/funis/${ids.funil}/qualificacao`, "rita@qua.invalid");
    expect(r.statusCode, r.body).toBe(200);
    const q = r.json().qualificacao as QualificacaoDoFunil;
    expect(q.criterios.map((k) => [k.nome, k.pontos])).toEqual(
      CRITERIOS_PADRAO.map((k) => [k.nome, k.pontos]),
    );
    expect(q.criterios.reduce((s, k) => s + k.pontos, 0)).toBe(100);
    expect(q.leadFrio).toEqual({
      regra: "deixar",
      etapaDeNutricaoId: null,
      cadenciaDeNutricaoId: null,
      perderSemResposta: false,
    });
    for (const k of q.criterios) criterios[k.nome] = k.id;

    const pedido = {
      criterios: q.criterios.map((k) => (k.nome === "Prazo" ? { ...k, nome: "Prazo curto" } : k)),
      leadFrio: DEIXAR,
    };
    // A funcionária vê, mas não muda.
    expect(
      (await pedir("POST", `/vendas/funis/${ids.funil}/qualificacao`, "rita@qua.invalid", pedido)).statusCode,
    ).toBe(403);
    // A soma precisa dar 100; os nomes não se repetem; nutrir pede a etapa e a cadência.
    const soma = await pedir("POST", `/vendas/funis/${ids.funil}/qualificacao`, "ana@qua.invalid", {
      ...pedido,
      criterios: pedido.criterios.map((k, i) => (i === 0 ? { ...k, pontos: k.pontos + 5 } : k)),
    });
    expect(soma.statusCode).toBe(400);
    const repetido = await pedir("POST", `/vendas/funis/${ids.funil}/qualificacao`, "ana@qua.invalid", {
      ...pedido,
      criterios: pedido.criterios.map((k, i) => (i === 1 ? { ...k, nome: "Segmento" } : k)),
    });
    expect(repetido.statusCode).toBe(400);
    const semEtapa = await pedir("POST", `/vendas/funis/${ids.funil}/qualificacao`, "ana@qua.invalid", {
      ...pedido,
      leadFrio: { ...DEIXAR, regra: "nutrir" },
    });
    expect(semEtapa.statusCode).toBe(400);
    // Renomear mantém o id (e as marcas).
    const salvo = await pedir("POST", `/vendas/funis/${ids.funil}/qualificacao`, "ana@qua.invalid", pedido);
    expect(salvo.statusCode, salvo.body).toBe(200);
    const depois = salvo.json().qualificacao as QualificacaoDoFunil;
    expect(depois.criterios.find((k) => k.nome === "Prazo curto")?.id).toBe(criterios.Prazo);
    criterios.Prazo = criterios.Prazo as string;
    // Volta o nome, para os testes seguintes.
    await pedir("POST", `/vendas/funis/${ids.funil}/qualificacao`, "ana@qua.invalid", {
      criterios: q.criterios,
      leadFrio: DEIXAR,
    });
    const auditoria = await dono.query(
      "select 1 from auditoria.eventos where acao = 'funil.mudou_qualificacao' and alvo->>'id' = $1",
      [ids.funil],
    );
    expect(auditoria.rowCount).toBe(2);

    // Um funil novo também nasce com os critérios padrão.
    const novo = await pedir("POST", "/vendas/funis", "ana@qua.invalid", {
      nome: "Parcerias",
      etapas: [
        { nome: "Conversa", tipo: "aberta" },
        { nome: "Fechado", tipo: "ganho" },
        { nome: "Não deu", tipo: "perdido" },
      ],
    });
    expect(novo.statusCode, novo.body).toBe(201);
    const doNovo = (
      await pedir("GET", `/vendas/funis/${novo.json().funil.id}/qualificacao`, "ana@qua.invalid")
    ).json().qualificacao as QualificacaoDoFunil;
    expect(doNovo.criterios).toHaveLength(CRITERIOS_PADRAO.length);
  });

  it("a IA sugere critérios pela conta do coordenador, ajustados para somar 100, e o consumo fica registrado", async () => {
    const url = `/vendas/funis/${ids.funil}/qualificacao/sugerir`;
    expect((await pedir("POST", url, "rita@qua.invalid", {})).statusCode).toBe(403);
    // Sem coordenador ligado, a recusa explica.
    const sem = await pedir("POST", url, "ana@qua.invalid", {});
    expect(sem.statusCode).toBe(400);
    expect(sem.json().message).toContain("coordenador");

    const conta = (
      await pedir("POST", "/ia/contas", "ana@qua.invalid", {
        nome: "Principal",
        provedor: "anthropic",
        chave: CHAVE,
      })
    ).json().id as string;
    await pedir("POST", `/ia/contas/${conta}/modelos`, "ana@qua.invalid", {
      modelos: [{ modelo: "modelo-bom", liberado: true }],
    });
    const coordenador = (
      await dono.query<{ id: string }>(
        "insert into agentes (empresa_id, nome, responsavel_id, situacao, tipo, papel) values ($1, 'Coordenador', $2, 'pausado', 'interno', 'coordenador') returning id",
        [ids.empresa, ids.ana],
      )
    ).rows[0]?.id as string;
    const m = await pedir("POST", `/agentes/${coordenador}/modelos`, "ana@qua.invalid", {
      modelos: { principal: { contaId: conta, modelo: "modelo-bom" }, reserva: null },
    });
    expect(m.statusCode, m.body).toBe(200);
    await dono.query("update agentes set situacao = 'ativo' where id = $1", [coordenador]);

    // A IA devolve pontos que somam 90: o sistema ajusta para 100.
    roteiro = [
      () => ({
        chamadas: [
          {
            id: "s1",
            nome: "propor_criterios",
            entrada: {
              criterios: [
                { nome: "Clínica", pergunta: "É uma clínica?", pontos: 30 },
                { nome: "Orçamento", pergunta: "Tem pelo menos R$ 3 mil?", pontos: 30 },
                { nome: "Urgência", pergunta: "Quer começar em até 30 dias?", pontos: 20 },
                { nome: "Decide", pergunta: "Fala com quem decide?", pontos: 10 },
              ],
            },
          },
        ],
      }),
    ];
    const r = await pedir("POST", url, "ana@qua.invalid", { objetivo: "Sites para clínicas" });
    expect(r.statusCode, r.body).toBe(200);
    const sugeridos = r.json().criterios as { nome: string; pontos: number }[];
    expect(sugeridos.map((k) => k.nome)).toEqual(["Clínica", "Orçamento", "Urgência", "Decide"]);
    expect(sugeridos.reduce((s, k) => s + k.pontos, 0)).toBe(100);
    expect(pedidos.at(-1)?.partes[0]).toMatchObject({
      texto: expect.stringContaining("Sites para clínicas"),
    });
    // A sugestão não muda o funil: a pessoa revisa e salva.
    const q = (await pedir("GET", `/vendas/funis/${ids.funil}/qualificacao`, "ana@qua.invalid")).json()
      .qualificacao as QualificacaoDoFunil;
    expect(q.criterios.map((k) => k.nome)).toEqual(CRITERIOS_PADRAO.map((k) => k.nome));
    const consumo = await dono.query("select 1 from consumo_de_ia where agente_id = $1", [coordenador]);
    expect(consumo.rowCount).toBe(1);
  });

  it("a nota é a soma dos sim; a ficha mostra a conta; a nota de lead quente da empresa avisa quem cuida", async () => {
    const id = await novoNegocio("Site da clínica");
    // Segmento 20 + Orçamento 25 = 45: ainda frio, e com critérios sem resposta.
    const r = await marcar(id, { Segmento: "sim", Orçamento: "sim", Região: "nao" });
    expect(r.statusCode, r.body).toBe(200);
    const q = r.json().qualificacao as QualificacaoDoNegocio;
    expect(q).toMatchObject({ nota: 45, quente: false, completa: false });
    expect(q.criterios.find((k) => k.nome === "Segmento")).toMatchObject({
      marca: "sim",
      por: { tipo: "pessoa", id: ids.rita, nome: "Rita Vendas" },
    });
    expect(q.criterios.find((k) => k.nome === "Prazo")?.marca).toBe("nao_sei");
    expect((await negocio(id))?.nota).toBe(45);
    expect((await dono.query("select 1 from avisos where tipo = 'lead_quente'")).rowCount).toBe(0);

    // A empresa baixa a nota de lead quente para 60; Prazo (15) leva a 60: avisa a Rita, uma vez.
    const perfil = (await pedir("GET", "/vendas/perfil", "ana@qua.invalid")).json().perfil;
    const salvo = await pedir("POST", "/vendas/perfil", "ana@qua.invalid", {
      ...perfil,
      notaDeLeadQuente: 60,
    });
    expect(salvo.statusCode, salvo.body).toBe(200);
    expect(
      (await pedir("POST", "/vendas/perfil", "ana@qua.invalid", { ...perfil, notaDeLeadQuente: 40 }))
        .statusCode,
    ).toBe(400);
    const quente = await marcar(id, { Prazo: "sim" });
    expect(quente.json().qualificacao).toMatchObject({ nota: 60, quente: true });
    const avisos = await dono.query("select pessoa_id, link from avisos where tipo = 'lead_quente'");
    expect(avisos.rows).toEqual([{ pessoa_id: ids.rita, link: `/vendas/${id}` }]);
    await marcar(id, { Porte: "sim" });
    expect((await dono.query("select 1 from avisos where tipo = 'lead_quente'")).rowCount).toBe(1);
    // A linha do tempo e a auditoria registram cada avaliação.
    const linha = await dono.query(
      "select 1 from acontecimentos_de_negocio where negocio_id = $1 and tipo = 'avaliou'",
      [id],
    );
    expect(linha.rowCount).toBe(3);
    const auditoria = await dono.query(
      "select 1 from auditoria.eventos where acao = 'negocio.avaliou' and alvo->>'id' = $1",
      [id],
    );
    expect(auditoria.rowCount).toBe(3);
    // Mudar os pontos refaz a nota dos negócios abertos com marcas.
    const funil = (await pedir("GET", `/vendas/funis/${ids.funil}/qualificacao`, "ana@qua.invalid")).json()
      .qualificacao as QualificacaoDoFunil;
    const mudou = await pedir("POST", `/vendas/funis/${ids.funil}/qualificacao`, "ana@qua.invalid", {
      criterios: funil.criterios.map((k) =>
        k.nome === "Segmento" ? { ...k, pontos: 30 } : k.nome === "Quem decide" ? { ...k, pontos: 5 } : k,
      ),
      leadFrio: DEIXAR,
    });
    expect(mudou.statusCode, mudou.body).toBe(200);
    expect((await negocio(id))?.nota).toBe(85);
    await pedir("POST", `/vendas/funis/${ids.funil}/qualificacao`, "ana@qua.invalid", {
      criterios: funil.criterios,
      leadFrio: DEIXAR,
    });
    await pedir("POST", "/vendas/perfil", "ana@qua.invalid", { ...perfil, notaDeLeadQuente: 70 });
  });

  it("marcar recusa critério de outro funil, pedido inválido e negócio fechado", async () => {
    const id = await novoNegocio("Outro site");
    const outroFunil = (await pedir("GET", "/vendas/funis", "ana@qua.invalid"))
      .json()
      .funis.find((f: { id: string }) => f.id !== ids.funil).id as string;
    const deFora = (
      await dono.query<{ id: string }>(
        "select id from criterios_de_qualificacao where funil_id = $1 limit 1",
        [outroFunil],
      )
    ).rows[0]?.id;
    const r = await pedir("POST", `/vendas/negocios/${id}/qualificacao`, "rita@qua.invalid", {
      marcas: [{ criterioId: deFora, marca: "sim" }],
    });
    expect(r.statusCode).toBe(400);
    expect(
      (
        await pedir("POST", `/vendas/negocios/${id}/qualificacao`, "rita@qua.invalid", {
          marcas: [{ criterioId: criterios.Segmento, marca: "talvez" }],
        })
      ).statusCode,
    ).toBe(400);
    await dono.query(
      "update negocios set situacao = 'ganho', etapa_id = (select id from etapas_de_funil where funil_id = $2 and tipo = 'ganho'), fechado_em = now() where id = $1",
      [id, ids.funil],
    );
    expect((await marcar(id, { Segmento: "sim" })).statusCode).toBe(400);
  });

  it("lead frio com tudo respondido: 'deixar' não mexe; 'perder' fecha com 'Não era o perfil'", async () => {
    const deixado = await novoNegocio("Fica onde está");
    const antes = await negocio(deixado);
    const r = await marcar(deixado, frioCompleto);
    expect(r.json()).toMatchObject({
      qualificacao: { nota: 35, quente: false, completa: true },
      leadFrio: "uma pessoa decide",
    });
    expect(await negocio(deixado)).toMatchObject({ situacao: "aberto", etapa_id: antes?.etapa_id });
    // Nada sem dono: quem cuida do negócio é avisado para decidir, uma vez.
    const avisoDoFrio =
      "select pessoa_id, link from avisos where tipo = 'negocio_para_voce' and texto like 'Lead abaixo da nota%'";
    expect((await dono.query(avisoDoFrio)).rows).toEqual([
      { pessoa_id: ids.rita, link: `/vendas/${deixado}` },
    ]);
    await marcar(deixado, { Região: "nao" });
    expect((await dono.query(avisoDoFrio)).rowCount).toBe(1);

    const funil = (await pedir("GET", `/vendas/funis/${ids.funil}/qualificacao`, "ana@qua.invalid")).json()
      .qualificacao as QualificacaoDoFunil;
    await pedir("POST", `/vendas/funis/${ids.funil}/qualificacao`, "ana@qua.invalid", {
      criterios: funil.criterios,
      leadFrio: { ...DEIXAR, regra: "perder" },
    });
    const perdido = await novoNegocio("Fora do perfil");
    // Frio mas incompleto: ainda não perde.
    await marcar(perdido, { Segmento: "nao" });
    expect((await negocio(perdido))?.situacao).toBe("aberto");
    const p = await marcar(perdido, frioCompleto);
    expect(p.json().leadFrio).toBe("perdido: fora do perfil");
    expect(await negocio(perdido)).toMatchObject({ situacao: "perdido", motivo: "Não era o perfil" });
    // Um negócio que já passou da qualificação (na Proposta) não é fechado pela regra: uma pessoa decide.
    const adiante = await novoNegocio("Já na proposta");
    await dono.query("update negocios set etapa_id = $2 where id = $1", [adiante, etapas.Proposta]);
    expect((await marcar(adiante, frioCompleto)).json().leadFrio).toBeNull();
    expect((await negocio(adiante))?.situacao).toBe("aberto");
  });

  it("nutrir: vai para a etapa e a cadência de nutrição; esquentando volta ao fluxo; sem resposta vira perdido", async () => {
    // A cadência de nutrição e a etapa (uma etapa aberta do funil).
    const k = await pedir("POST", "/vendas/cadencias", "ana@qua.invalid", {
      nome: "Nutrição",
      passos: [
        { esperaEmMinutos: 1440, modo: "texto", texto: "Oi! Separei um conteúdo sobre sites para clínicas." },
      ],
    });
    expect(k.statusCode, k.body).toBe(201);
    ids.cadencia = k.json().cadencia.id;
    const funil = (await pedir("GET", `/vendas/funis/${ids.funil}/qualificacao`, "ana@qua.invalid")).json()
      .qualificacao as QualificacaoDoFunil;
    const etapaDeNutricao = etapas["Novo lead"] as string;
    // A etapa precisa ser aberta e deste funil.
    const errada = await pedir("POST", `/vendas/funis/${ids.funil}/qualificacao`, "ana@qua.invalid", {
      criterios: funil.criterios,
      leadFrio: {
        regra: "nutrir",
        etapaDeNutricaoId: etapas.Ganho,
        cadenciaDeNutricaoId: ids.cadencia,
        perderSemResposta: true,
      },
    });
    expect(errada.statusCode).toBe(400);
    const salvo = await pedir("POST", `/vendas/funis/${ids.funil}/qualificacao`, "ana@qua.invalid", {
      criterios: funil.criterios,
      leadFrio: {
        regra: "nutrir",
        etapaDeNutricaoId: etapaDeNutricao,
        cadenciaDeNutricaoId: ids.cadencia,
        perderSemResposta: true,
      },
    });
    expect(salvo.statusCode, salvo.body).toBe(200);

    // Um negócio frio que esquenta na nutrição volta para a segunda etapa aberta.
    const volta = await novoNegocio("Esquenta depois");
    expect((await marcar(volta, frioCompleto)).json().leadFrio).toBe("nutrição");
    expect((await negocio(volta))?.etapa_id).toBe(etapaDeNutricao);
    const inscricao = await dono.query(
      "select situacao, de_nutricao from inscricoes_em_cadencia where negocio_id = $1",
      [volta],
    );
    expect(inscricao.rows).toEqual([{ situacao: "ativa", de_nutricao: true }]);
    // O cliente respondeu (a verificação para a cadência); marcar de novo, ainda frio, não põe na nutrição outra vez.
    await dono.query(
      `update inscricoes_em_cadencia set situacao = 'respondeu', terminou_em = now(), proximo_em = null,
              proximo_passo = null where negocio_id = $1`,
      [volta],
    );
    expect((await marcar(volta, { Região: "sim" })).json()).toMatchObject({
      qualificacao: { nota: 45 },
      leadFrio: null,
    });
    expect(
      (await dono.query("select 1 from inscricoes_em_cadencia where negocio_id = $1", [volta])).rowCount,
    ).toBe(1);
    const voltou = await marcar(volta, { Orçamento: "sim" });
    expect(voltou.json()).toMatchObject({
      qualificacao: { nota: 70, quente: true },
      leadFrio: "voltou da nutrição",
    });
    // Volta para a primeira etapa aberta depois de "Novo lead" (que é a de nutrição aqui).
    expect((await negocio(volta))?.etapa_id).toBe(etapas.Qualificado);
    expect(
      (await dono.query("select situacao from inscricoes_em_cadencia where negocio_id = $1", [volta])).rows,
    ).toEqual([{ situacao: "respondeu" }]);

    // Esquentando com a nutrição ativa (sem resposta à cadência), a nutrição para.
    const direto = await novoNegocio("Esquenta na nutrição");
    expect((await marcar(direto, frioCompleto)).json().leadFrio).toBe("nutrição");
    expect((await marcar(direto, { Região: "sim", Orçamento: "sim" })).json().leadFrio).toBe(
      "voltou da nutrição",
    );
    expect(
      (
        await dono.query("select situacao, motivo from inscricoes_em_cadencia where negocio_id = $1", [
          direto,
        ])
      ).rows,
    ).toEqual([{ situacao: "parada", motivo: "o lead esquentou" }]);
    expect((await negocio(direto))?.etapa_id).toBe(etapas.Qualificado);

    // Outro negócio frio: a nutrição manda o passo, espera uma semana e, sem resposta, o negócio vira perdido.
    const sumiu = await novoNegocio("Não respondeu");
    expect((await marcar(sumiu, frioCompleto)).json().leadFrio).toBe("nutrição");
    // Ao meio-dia em São Paulo daqui a dois dias, fora do silêncio da cadência (antes, a hora do relógio decidia).
    const [ano, mes, dia] = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" })
      .format(new Date())
      .split("-")
      .map(Number) as [number, number, number];
    const agora = new Date(Date.UTC(ano, mes - 1, dia + 2, 15, 0));
    await dono.query(
      "update inscricoes_em_cadencia set proximo_em = $2 where negocio_id = $1 and situacao = 'ativa'",
      [sumiu, new Date(agora.getTime() - 60_000)],
    );
    expect((await cuidar(agora)).enviados).toBe(1);
    const depoisDoPasso = await dono.query<{ situacao: string; proximo_em: Date }>(
      "select situacao, proximo_em from inscricoes_em_cadencia where negocio_id = $1",
      [sumiu],
    );
    expect(depoisDoPasso.rows[0]?.situacao).toBe("ativa");
    expect(depoisDoPasso.rows[0]?.proximo_em.getTime()).toBe(agora.getTime() + 7 * DIA);
    expect((await negocio(sumiu))?.situacao).toBe("aberto");
    const semanaDepois = new Date(agora.getTime() + 7 * DIA + 60_000);
    await cuidar(semanaDepois);
    expect(await negocio(sumiu)).toMatchObject({ situacao: "perdido", motivo: "Parou de responder" });
    expect(
      (await dono.query("select situacao from inscricoes_em_cadencia where negocio_id = $1", [sumiu])).rows[0]
        ?.situacao,
    ).toBe("concluida");
  });

  it("isolamento: a outra empresa não vê nem muda os critérios, a sugestão nem as marcas", async () => {
    const id = (await dono.query<{ id: string }>("select id from negocios limit 1")).rows[0]?.id as string;
    for (const [metodo, url, corpo] of [
      ["GET", `/vendas/funis/${ids.funil}/qualificacao`, undefined],
      ["POST", `/vendas/funis/${ids.funil}/qualificacao`, { criterios: CRITERIOS_PADRAO, leadFrio: DEIXAR }],
      ["GET", `/vendas/negocios/${id}/qualificacao`, undefined],
      [
        "POST",
        `/vendas/negocios/${id}/qualificacao`,
        { marcas: [{ criterioId: criterios.Segmento, marca: "sim" }] },
      ],
    ] as const) {
      const r = await pedir(metodo, url, "olga@qua.invalid", corpo);
      expect(r.statusCode, `${metodo} ${url}`).toBe(404);
    }
    const sugestao = await pedir(
      "POST",
      `/vendas/funis/${ids.funil}/qualificacao/sugerir`,
      "olga@qua.invalid",
      {},
    );
    expect(sugestao.statusCode).toBe(400);
    expect(
      (
        await dono.query("select count(*)::int as n from criterios_de_qualificacao where empresa_id = $1", [
          ids.outra,
        ])
      ).rows[0].n,
    ).toBe(0);
  });
});
