/**
 * Marca da empresa (M9-02, decisão 0070): o logo (PNG, JPG ou WebP até 1 MB, conferido pelo antivírus antes de entrar,
 * guardado no banco) e o botão "Falar com o mago" (texto e ícone). Só quem tem "empresa.editar" (o administrador)
 * muda; cada mudança vira o evento empresa.alterou, sem a imagem.
 */
import { createHash } from "node:crypto";
import { conferirBotaoDoMago, TAMANHO_MAXIMO_DO_LOGO, type TipoDeLogo } from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import type { Antivirus } from "../anexos/antivirus.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";

/** O formato pelos primeiros bytes do arquivo (não pelo nome): PNG, JPG ou WebP; o resto, nulo. */
export function tipoDoLogo(dados: Buffer): TipoDeLogo | null {
  if (
    dados.length >= 8 &&
    dados.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return "image/png";
  if (dados.length >= 3 && dados[0] === 0xff && dados[1] === 0xd8 && dados[2] === 0xff) return "image/jpeg";
  if (
    dados.length >= 12 &&
    dados.subarray(0, 4).toString("latin1") === "RIFF" &&
    dados.subarray(8, 12).toString("latin1") === "WEBP"
  )
    return "image/webp";
  return null;
}

/** A versão do logo: os 16 primeiros caracteres da impressão digital SHA-256 (muda o endereço quando o logo muda). */
export function versaoDoLogo(dados: Buffer): string {
  return createHash("sha256").update(dados).digest("hex").slice(0, 16);
}

/** O logo de uma empresa, lido com a empresa aberta (o banco confere o vínculo da pessoa nela). */
export async function lerLogo(
  poolApp: pg.Pool,
  pessoaId: string,
  empresaId: string,
): Promise<{ imagem: Buffer; tipo: string; versao: string } | null> {
  return comPessoa(poolApp, pessoaId, empresaId, async (c) => {
    if ((await c.query<{ e: string | null }>("select empresa_ativa() as e")).rows[0]?.e !== empresaId)
      return null;
    const r = await c.query<{ imagem: Buffer; tipo: string; versao: string }>(
      "select imagem, tipo, versao from logos_de_empresa where empresa_id = empresa_ativa()",
    );
    return r.rows[0] ?? null;
  });
}

function recusar(resposta: FastifyReply, codigo: number, code: string, message: string) {
  return resposta.code(codigo).send({ code, message });
}

export function registrarRotasDaMarca(
  app: FastifyInstance,
  verificador: Verificador,
  poolApp: pg.Pool,
  antivirus: Antivirus | null,
): void {
  const registrar = (pedido: FastifyRequest, campos: string[], extra: Record<string, unknown> = {}) => {
    const { sessao } = acessoDo(pedido);
    return auditar(
      poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao: "empresa.alterou",
        alvo: { tipo: "empresa", id: sessao.empresaId },
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        detalhes: { campos, ...extra },
      },
      pedido.log,
    );
  };

  // O logo vem em base64 no JSON (até 1 MB de imagem, um pouco mais no texto).
  app.post(
    "/empresa/logo",
    { preHandler: verificador.exigir("empresa", "editar"), bodyLimit: 1_500_000 },
    async (pedido, resposta) => {
      const texto = (pedido.body as { imagem?: unknown } | undefined)?.imagem;
      if (typeof texto !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(texto))
        return recusar(resposta, 400, "PEDIDO_INVALIDO", "Mande a imagem do logo.");
      const dados = Buffer.from(texto, "base64");
      if (dados.length === 0 || dados.length > TAMANHO_MAXIMO_DO_LOGO)
        return recusar(resposta, 400, "LOGO_GRANDE", "O logo pode ter até 1 MB.");
      const tipo = tipoDoLogo(dados);
      if (!tipo) return recusar(resposta, 400, "LOGO_FORMATO", "Use uma imagem PNG, JPG ou WebP.");
      if (!antivirus)
        return recusar(
          resposta,
          503,
          "ANTIVIRUS_FORA",
          "O antivírus está fora do ar. Tente de novo em alguns minutos.",
        );
      let limpo: boolean;
      try {
        limpo = (await antivirus.conferir(dados)).limpo;
      } catch (erro) {
        pedido.log.warn({ erro }, "Antivírus não conferiu o logo");
        return recusar(
          resposta,
          503,
          "ANTIVIRUS_FORA",
          "O antivírus está fora do ar. Tente de novo em alguns minutos.",
        );
      }
      if (!limpo) return recusar(resposta, 400, "LOGO_RECUSADO", "O antivírus recusou essa imagem.");
      const { sessao } = acessoDo(pedido);
      const versao = versaoDoLogo(dados);
      await comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, (c) =>
        c.query(
          `insert into logos_de_empresa (empresa_id, imagem, tipo, versao, enviado_por_pessoa_id)
           values (empresa_ativa(), $1, $2, $3, $4)
           on conflict (empresa_id) do update set imagem = excluded.imagem, tipo = excluded.tipo,
             versao = excluded.versao, enviado_por_pessoa_id = excluded.enviado_por_pessoa_id, atualizado_em = now()`,
          [dados, tipo, versao, sessao.pessoa.id],
        ),
      );
      await registrar(pedido, ["logo"]);
      return { logo: versao };
    },
  );

  app.post(
    "/empresa/logo/remover",
    { preHandler: verificador.exigir("empresa", "editar") },
    async (pedido) => {
      const { sessao } = acessoDo(pedido);
      const n = await comPessoa(
        poolApp,
        sessao.pessoa.id,
        sessao.empresaId,
        async (c) =>
          (await c.query("delete from logos_de_empresa where empresa_id = empresa_ativa()")).rowCount ?? 0,
      );
      if (n > 0) await registrar(pedido, ["logo"]);
      return { logo: null };
    },
  );

  app.get("/empresa/botao-do-mago", { preHandler: verificador.exigir("empresa", "ver") }, async (pedido) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, async (c) => {
      const r = await c.query<{ texto: string | null; icone: string }>(
        "select texto_do_botao_do_mago as texto, icone_do_botao_do_mago as icone from empresas where id = empresa_ativa()",
      );
      return r.rows[0];
    });
  });

  app.post(
    "/empresa/botao-do-mago",
    { preHandler: verificador.exigir("empresa", "editar") },
    async (pedido, resposta) => {
      const corpo = { ...((pedido.body ?? {}) as Record<string, unknown>) };
      if (typeof corpo.texto === "string") corpo.texto = corpo.texto.trim() || null;
      const r = conferirBotaoDoMago(corpo);
      if (!r.ok) {
        const p = r.problemas[0];
        return recusar(
          resposta,
          400,
          "PEDIDO_INVALIDO",
          p ? `Confira: ${p.mensagem}.` : "Confira o texto e o ícone.",
        );
      }
      const { sessao } = acessoDo(pedido);
      await comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, (c) =>
        c.query(
          `update empresas set texto_do_botao_do_mago = $1, icone_do_botao_do_mago = $2, atualizada_em = now()
            where id = empresa_ativa()`,
          [r.valor.texto, r.valor.icone],
        ),
      );
      await registrar(pedido, ["botaoDoMago"], { texto: r.valor.texto, icone: r.valor.icone });
      return r.valor;
    },
  );
}
