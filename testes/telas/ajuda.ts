/**
 * Ajuda dos testes de tela: cria uma pessoa falsa com senha (e, se pedido, um vínculo numa empresa falsa) e entra.
 * Tudo com o domínio .invalid, que nunca existe na internet.
 */
import { randomUUID } from "node:crypto";
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { expect, type Locator, type Page } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";

export const SENHA = "uma frase longa para os testes de tela";

export interface PessoaDeTeste {
  email: string;
  nome: string;
  empresaId: string | null;
  limpar(): Promise<void>;
}

export async function criarPessoaDeTeste(
  rotulo: string,
  opcoes: {
    nome?: string;
    perfil?: "administrador" | "gestor_area" | "funcionario";
    area?: string;
    /** Põe a pessoa numa empresa que já existe, em vez de criar uma nova. */
    empresaId?: string;
  } = {},
): Promise<PessoaDeTeste> {
  const nome = opcoes.nome ?? "Pessoa Teste";
  const email = `${rotulo}-${randomUUID().slice(0, 8)}@teste.invalid`;
  const dono = new pg.Client({ connectionString: BANCO_DONO });
  await dono.connect();
  const p = await dono.query<{ id: string }>(
    "insert into pessoas (nome, email, email_verificado) values ($1, $2, true) returning id",
    [nome, email],
  );
  const id = p.rows[0]?.id as string;
  await dono.query(
    "insert into acesso.credenciais (pessoa_id, provedor, conta_no_provedor, senha) values ($1, 'credential', $2, $3)",
    [id, id, await embaralharSenha(SENHA)],
  );
  let empresaId: string | null = opcoes.empresaId ?? null;
  const criouEmpresa = opcoes.perfil !== undefined && !opcoes.empresaId;
  if (opcoes.perfil) {
    if (!empresaId) {
      const e = await dono.query<{ id: string }>("insert into empresas (nome) values ($1) returning id", [
        `Empresa ${email}`,
      ]);
      empresaId = e.rows[0]?.id ?? null;
    }
    await dono.query(
      `insert into vinculos (empresa_id, pessoa_id, perfil, area, situacao, convidado_em, entrou_em)
         values ($1, $2, $3, $4, 'ativo', now(), now())`,
      [empresaId, id, opcoes.perfil, opcoes.area ?? null],
    );
  }
  await dono.end();
  return {
    email,
    nome,
    empresaId,
    async limpar() {
      const c = new pg.Client({ connectionString: BANCO_DONO });
      await c.connect();
      await c.query("delete from acesso.travas where email = $1", [email]);
      // Os agentes internos que a empresa ganhou no primeiro uso (M4-02) têm a pessoa como responsável.
      const pessoa = await c.query<{ id: string }>("select id from pessoas where email = $1", [email]);
      const pessoaId = pessoa.rows[0]?.id;
      if (pessoaId) {
        await c.query("delete from conversas where pessoa_id = $1", [pessoaId]);
        // Os avisos da pessoa (M9-06: o lead quente) prendem o vínculo.
        await c.query("delete from avisos where pessoa_id = $1", [pessoaId]);
        await c.query("delete from execucoes_de_agente where pedido_por = $1", [pessoaId]);
        // Os lançamentos do financeiro (M10-02) prendem o vínculo de quem lançou, é responsável ou deu baixa.
        const seus =
          "select id from lancamentos_financeiros where lancado_por_pessoa_id = $1 or responsavel_id = $1 " +
          "union select lancamento_id from baixas_financeiras where feita_por = $1";
        // Os pedidos de reembolso (M10-02) prendem a pessoa, quem decidiu e a conta a pagar.
        await c.query(
          `delete from reembolsos where pessoa_id = $1 or decidido_por = $1 or lancamento_id in (${seus})`,
          [pessoaId],
        );
        // A régua de cobrança (M10-08) guarda os lembretes de cada conta.
        await c.query(`delete from envios_de_regua where lancamento_id in (${seus})`, [pessoaId]);
        await c.query(`delete from comprovantes_financeiros where lancamento_id in (${seus})`, [pessoaId]);
        await c.query(`delete from baixas_financeiras where lancamento_id in (${seus})`, [pessoaId]);
        await c.query(
          "delete from lancamentos_financeiros where lancado_por_pessoa_id = $1 or responsavel_id = $1",
          [pessoaId],
        );
        await c.query(
          "delete from repeticoes_financeiras where criada_por_pessoa_id = $1 or responsavel_id = $1",
          [pessoaId],
        );
        // Os contratos recorrentes (M10-07) prendem quem criou e o responsável.
        const contratos =
          "select id from contratos_financeiros where criado_por_pessoa_id = $1 or responsavel_id = $1";
        await c.query(`delete from lancamentos_financeiros where contrato_id in (${contratos})`, [pessoaId]);
        await c.query(`delete from itens_dos_contratos_financeiros where contrato_id in (${contratos})`, [
          pessoaId,
        ]);
        await c.query(`delete from contratos_financeiros where id in (${contratos})`, [pessoaId]);
        // A conta de pagamentos (M10-04) prende quem ligou; os avisos recebidos, a conta.
        await c.query(
          "delete from avisos_de_pagamento where conta_de_pagamentos_id in (select id from contas_de_pagamentos where ligada_por = $1)",
          [pessoaId],
        );
        await c.query("delete from contas_de_pagamentos where ligada_por = $1", [pessoaId]);
        // As transferências entre contas (M10-03) prendem quem registrou e quem estornou.
        await c.query("delete from transferencias_financeiras where feita_por = $1 or estornada_por = $1", [
          pessoaId,
        ]);
        // A central de ajuda (M11-06): os artigos e a configuração prendem quem escreveu, publicou e configurou.
        await c.query("delete from artigos_de_ajuda where escrito_por = $1 or publicado_por = $1", [
          pessoaId,
        ]);
        await c.query("delete from imagens_de_artigo where enviada_por = $1", [pessoaId]);
        await c.query("delete from centrais_de_ajuda where atualizada_por = $1", [pessoaId]);
        // As filas do atendimento (M11-02) prendem o gestor e as pessoas delas.
        await c.query("delete from membros_da_fila where pessoa_id = $1", [pessoaId]);
        await c.query("delete from filas_de_atendimento where gestor_pessoa_id = $1", [pessoaId]);
        await c.query(
          "delete from agentes where responsavel_id = $1 and tipo = 'interno' and papel = 'especialista'",
          [pessoaId],
        );
        await c.query("delete from agentes where responsavel_id = $1 and tipo = 'interno'", [pessoaId]);
      }
      await c.query("delete from pessoas where email = $1", [email]);
      // A empresa de teste fica (suspensa): a auditoria guarda os eventos dela e não deixa apagar.
      if (empresaId && criouEmpresa) {
        await c.query("update empresas set situacao = 'suspensa' where id = $1", [empresaId]);
      }
      await c.end();
    },
  };
}

/** IP próprio para o teste, para o limite de tentativas por minuto de um não atrapalhar o outro. */
export async function ipProprio(page: Page) {
  const parte = () => Math.floor(Math.random() * 250) + 1;
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.${parte()}.${parte()}.${parte()}` });
}

export async function entrar(page: Page, email: string) {
  await ipProprio(page);
  await page.goto("/entrar");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await responderAcessosAntigos(email);
}

/**
 * Cada teste entra por um navegador novo, e cada entrada de aparelho novo deixa um aviso de acesso no alto da tela.
 * Numa pasta com muitos testes da mesma pessoa, os avisos se empilham e tomam a tela: os mais antigos ficam como
 * respondidos ("Foi eu"), e só o do último acesso continua, como na vida real.
 */
async function responderAcessosAntigos(email: string) {
  const c = new pg.Client({ connectionString: BANCO_DONO });
  await c.connect();
  try {
    await c.query(
      `update acesso.avisos a set respondido_em = now(), resposta = 'foi_eu'
        where a.respondido_em is null
          and a.pessoa_id = (select id from pessoas where email = $1)
          and a.id <> (select b.id from acesso.avisos b where b.pessoa_id = a.pessoa_id order by b.id desc limit 1)`,
      [email],
    );
  } finally {
    await c.end();
  }
}

/**
 * Tira as passkeys da pessoa antes de um teste que entra com um autenticador virtual novo. Com os testes em paralelo, o
 * mesmo trabalhador pode rodar dois testes do mesmo bloco: o segundo já acharia a passkey do primeiro (que o
 * autenticador novo não tem) e a tela de entrar pediria outra coisa.
 */
export async function semPasskey(email: string) {
  const c = new pg.Client({ connectionString: BANCO_DONO });
  await c.connect();
  await c.query("delete from acesso.passkeys where pessoa_id = (select id from pessoas where email = $1)", [
    email,
  ]);
  await c.end();
}

/**
 * O contraste (WCAG) entre a cor do texto e o fundo que fica atrás dele, somando as camadas de fundo até a página. As
 * cores vêm em oklch/oklab e com transparência: o canvas do navegador converte e soma. Legível: 4,5 ou mais.
 */
export function contrasteDoTexto(texto: Locator): Promise<number> {
  return texto.evaluate((p) => {
    const tela = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
    const pintar = (cores: string[]) => {
      tela.clearRect(0, 0, 1, 1);
      for (const cor of cores) {
        tela.fillStyle = cor;
        tela.fillRect(0, 0, 1, 1);
      }
      return [...tela.getImageData(0, 0, 1, 1).data].slice(0, 3);
    };
    const luz = (rgb: number[]) => {
      const [r = 0, g = 0, b = 0] = rgb.map((v) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const camadas: string[] = [];
    for (let e: Element | null = p; e; e = e.parentElement)
      camadas.unshift(getComputedStyle(e).backgroundColor);
    const a = luz(pintar([...camadas, getComputedStyle(p).color]));
    const b = luz(pintar(camadas));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
}
