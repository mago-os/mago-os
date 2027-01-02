/**
 * As rotas do e-mail da empresa (M13-06, decisão 0157): descobrir o servidor de um endereço, guardar o app interno do
 * Google Workspace, criar e mudar o canal de e-mail de uma caixa conectada e os Filtrados (ver e liberar).
 *
 * A caixa em si é uma conexão das integrações (conectar, reconectar, testar e desligar ficam em /integracoes).
 */
import {
  conferir,
  conferirPedidoDeCanalDeEmail,
  conferirPedidoDeEmailNovo,
  conferirPedidoDeRascunhoDeEmail,
  type EmailFiltrado,
  PedidoDeAppDoWorkspace,
  PedidoDeEditarCanalDeEmail,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { podeFazerAcaoPerigosa } from "../acesso/dois-fatores.ts";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { buscarCanal } from "../conversas/canais.ts";
import {
  buscarConversa,
  criarCanal,
  quemOlhaConversas,
  RecusaDasConversas,
  vePeloCanalRestrito,
} from "../conversas/servico.ts";
import { comPessoa } from "../empresa.ts";
import { appGuardado, guardarAppDoProvedor } from "../integracoes/servico.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import { liberarFiltrado, type OpcoesDaLeitura } from "./ler.ts";
import { descobrirServidor, ehProvedorDeEmail, RecusaDoEmail, type ResolverMx } from "./provedores.ts";
import {
  COLUNAS_DO_RASCUNHO,
  caixasDaVisao,
  documentoDoEmail,
  escreverEmailNovo,
  paraRascunho,
  rascunhosDaPessoa,
  temImagemDeFora,
} from "./visao.ts";

export interface OpcoesDasRotasDoEmail extends OpcoesDaLeitura {
  verificador: Verificador;
  mx?: ResolverMx;
  /** Leva a mensagem nova à fila de envio (o e-mail novo e o encaminhado). */
  enviar?: (empresaId: string, mensagemId: string) => Promise<void>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function registrarRotasDoEmail(app: FastifyInstance, o: OpcoesDasRotasDoEmail): void {
  const { verificador, poolApp } = o;
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  const registrar = (
    pedido: FastifyRequest,
    acao: string,
    alvo: { tipo: string; id: string },
    detalhes = {},
  ) => {
    const { sessao } = acessoDo(pedido);
    return auditar(
      poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao,
        alvo,
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        detalhes,
      },
      pedido.log,
    );
  };
  const invalido = (resposta: FastifyReply, mensagem: string) =>
    resposta.code(400).send({ code: "PEDIDO_INVALIDO", message: mensagem });

  /** O jeito de conectar e os servidores de um endereço (a tela preenche o formulário com isto). */
  app.get(
    "/email/servidor",
    { preHandler: verificador.exigir("integracoes", "ver") },
    async (pedido, resposta) => {
      const { endereco } = pedido.query as { endereco?: string };
      if (typeof endereco !== "string" || !/^[^@\s]{1,64}@[a-z0-9.-]{3,253}$/i.test(endereco))
        return invalido(resposta, "Informe o endereço de e-mail completo.");
      try {
        return { servidor: await descobrirServidor(endereco.toLowerCase(), o.mx) };
      } catch (erro) {
        if (erro instanceof RecusaDoEmail)
          return resposta.code(400).send({ code: "PROVEDOR_NAO_ATENDIDO", message: erro.message });
        throw erro;
      }
    },
  );

  /** O app interno do Google Workspace guardado (o ID e quando; nunca o segredo). */
  app.get(
    "/email/app-do-workspace",
    { preHandler: verificador.exigir("integracoes", "ver") },
    async (pedido) => ({ app: await naEmpresa(pedido, (c) => appGuardado(c, "email_workspace")) }),
  );

  /** Guarda (ou troca) o app interno do Google Workspace. Só quem cuida das integrações da empresa, com o 2FA recente. */
  app.put(
    "/email/app-do-workspace",
    { preHandler: verificador.exigir("integracoes", "editar") },
    async (pedido, resposta) => {
      const { sessao, alcance } = acessoDo(pedido);
      if (alcance !== "tudo")
        return resposta.code(403).send({
          code: "SEM_PERMISSAO",
          message: "Só quem cuida das integrações da empresa guarda o app do Google Workspace.",
        });
      if (!podeFazerAcaoPerigosa(sessao.estado.dois, sessao.estado.confirmadoEm, sessao.metodo))
        return resposta.code(403).send({
          code: "CONFIRMACAO_NECESSARIA",
          message: "Por segurança, confirme com o código do app ou com a passkey antes de guardar o app.",
        });
      const r = conferir(PedidoDeAppDoWorkspace, pedido.body);
      if (!r.ok)
        return invalido(
          resposta,
          "Confira o ID do cliente (termina em .apps.googleusercontent.com) e o segredo.",
        );
      await naEmpresa(pedido, (c) =>
        guardarAppDoProvedor(o, c, sessao.empresaId, {
          provedor: "email_workspace",
          clienteId: r.valor.clienteId,
          segredo: r.valor.segredo,
          pessoaId: sessao.pessoa.id,
        }),
      );
      await registrar(
        pedido,
        "email.guardou_app",
        { tipo: "empresa", id: sessao.empresaId },
        { provedor: "email_workspace" },
      );
      return { app: await naEmpresa(pedido, (c) => appGuardado(c, "email_workspace")) };
    },
  );

  /** Cria o canal de e-mail de uma caixa conectada (o endereço da caixa ou um apelido dela). */
  app.post(
    "/canais/email",
    { preHandler: verificador.exigir("canais", "criar") },
    async (pedido, resposta) => {
      const r = conferirPedidoDeCanalDeEmail(pedido.body);
      if (!r.ok) {
        const p = r.problemas[0];
        return invalido(
          resposta,
          p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos.",
        );
      }
      const { sessao } = acessoDo(pedido);
      const p = r.valor;
      try {
        const canal = await naEmpresa(pedido, async (c) => {
          const x = await c.query<{ provedor: string; estado: string; conta: string }>(
            "select provedor, estado, conta from conexoes where id = $1 and empresa_id = empresa_ativa() and tipo = 'empresa'",
            [p.conexaoId],
          );
          const conexao = x.rows[0];
          if (!conexao || !ehProvedorDeEmail(conexao.provedor))
            throw new RecusaDasConversas("Conecte a caixa de e-mail em Integrações antes de criar o canal.");
          if (conexao.estado !== "funcionando")
            throw new RecusaDasConversas("A caixa de e-mail não está funcionando. Reconecte em Integrações.");
          const ja = await c.query<{ n: number }>(
            "select count(*)::int as n from canais_de_contato where empresa_id = empresa_ativa() and conexao_id = $1",
            [p.conexaoId],
          );
          const primeiro = (ja.rows[0]?.n ?? 0) === 0;
          const endereco = p.endereco.toLowerCase();
          // O apelido é da própria caixa: o servidor recusa enviar com outro remetente, então o domínio tem de ser o dela.
          if (endereco.split("@")[1] !== conexao.conta.split("@")[1] && endereco !== conexao.conta)
            throw new RecusaDasConversas(
              "O endereço do canal precisa ser da caixa conectada (ou um apelido dela).",
            );
          return criarCanal(c, sessao.pessoa.id, {
            nome: p.nome,
            provedor: "email",
            identificador: endereco,
            area: p.area ?? null,
            email: {
              conexaoId: p.conexaoId,
              principal: primeiro || p.principalDaCaixa === true,
              soDaArea: p.soDaArea === true,
              assinatura: p.assinaturaDoEmail?.trim() || null,
            },
          });
        });
        await registrar(pedido, "canal.criou", { tipo: "canal", id: canal.id }, { provedor: "email" });
        return resposta.code(201).send({ canal });
      } catch (erro) {
        if (erro instanceof RecusaDasConversas)
          return resposta.code(400).send({ code: "CANAL_RECUSADO", message: erro.message });
        throw erro;
      }
    },
  );

  /** Muda o que é só do canal de e-mail: só da área, principal da caixa e a assinatura. */
  app.post(
    "/canais/:id/email",
    { preHandler: verificador.exigir("canais", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const r = conferir(PedidoDeEditarCanalDeEmail, pedido.body);
      if (!r.ok) return invalido(resposta, "Confira os campos e tente de novo.");
      try {
        const canal = await naEmpresa(pedido, async (c) => {
          const antes = await buscarCanal(c, id, true);
          if (!antes || antes.provedor !== "email") return null;
          if (r.valor.soDaArea === true && !antes.area)
            throw new RecusaDasConversas("Escolha a área do canal antes de deixá-lo só para ela.");
          if (r.valor.principalDaCaixa)
            await c.query(
              "update canais_de_contato set principal_da_caixa = false where empresa_id = empresa_ativa() and conexao_id = $1",
              [antes.conexaoId],
            );
          await c.query(
            `update canais_de_contato set
                so_da_area = coalesce($2, so_da_area),
                principal_da_caixa = coalesce($3, principal_da_caixa),
                assinatura_do_email = case when $4 then $5 else assinatura_do_email end,
                atualizado_em = now()
              where id = $1 and empresa_id = empresa_ativa()`,
            [
              id,
              r.valor.soDaArea ?? null,
              r.valor.principalDaCaixa ?? null,
              r.valor.assinaturaDoEmail !== undefined,
              r.valor.assinaturaDoEmail?.trim() || null,
            ],
          );
          return buscarCanal(c, id);
        });
        if (!canal)
          return resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Canal não encontrado." });
        await registrar(pedido, "canal.editou", { tipo: "canal", id }, { campos: Object.keys(r.valor) });
        return { canal };
      } catch (erro) {
        if (erro instanceof RecusaDasConversas)
          return resposta.code(400).send({ code: "CANAL_RECUSADO", message: erro.message });
        throw erro;
      }
    },
  );

  /** Os e-mails filtrados dos canais que a pessoa vê (os últimos 30 dias). */
  app.get("/email/filtrados", { preHandler: verificador.exigir("conversas", "ver") }, async (pedido) => {
    const { sessao, permissoes } = acessoDo(pedido);
    const q = quemOlhaConversas(permissoes, sessao.pessoa.id, "ver");
    const filtrados = await naEmpresa(pedido, async (c) => {
      const r = await c.query<{
        id: string;
        canal_id: string;
        motivo: EmailFiltrado["motivo"];
        de: string;
        nome_de: string | null;
        assunto: string | null;
        inicio: string | null;
        recebido_em: Date;
        apagar_em: Date;
        area: string | null;
        so_da_area: boolean;
      }>(
        `select f.id, f.canal_id, f.motivo, f.de, f.nome_de, f.assunto, f.inicio, f.recebido_em, f.apagar_em,
                  cn.area, cn.so_da_area
             from emails_filtrados f join canais_de_contato cn on cn.id = f.canal_id and cn.empresa_id = f.empresa_id
            where f.empresa_id = empresa_ativa() and f.liberado_em is null
            order by f.recebido_em desc limit 200`,
      );
      return r.rows.filter(
        (l) =>
          (q.alcance === "tudo" ||
            (q.alcance === "equipe" && (l.area === null || q.areas.includes(l.area)))) &&
          vePeloCanalRestrito(q, { soDaArea: l.so_da_area, area: l.area }),
      );
    });
    return {
      filtrados: filtrados.map(
        (l): EmailFiltrado => ({
          id: l.id,
          canalId: l.canal_id,
          motivo: l.motivo,
          de: { endereco: l.de, nome: l.nome_de },
          assunto: l.assunto,
          inicio: l.inicio,
          recebidoEm: l.recebido_em.toISOString(),
          apagarEm: l.apagar_em.toISOString(),
        }),
      ),
    };
  });

  /** Libera um filtrado: vira conversa (sem chamar o agente). */
  app.post(
    "/email/filtrados/:id/liberar",
    { preHandler: verificador.exigir("conversas", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id))
        return resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "E-mail não encontrado." });
      const { sessao, permissoes } = acessoDo(pedido);
      const q = quemOlhaConversas(permissoes, sessao.pessoa.id, "editar");
      const canal = await naEmpresa(pedido, (c) =>
        c
          .query<{ area: string | null; so_da_area: boolean }>(
            `select cn.area, cn.so_da_area from emails_filtrados f
               join canais_de_contato cn on cn.id = f.canal_id and cn.empresa_id = f.empresa_id
              where f.id = $1 and f.empresa_id = empresa_ativa()`,
            [id],
          )
          .then((r) => r.rows[0]),
      );
      const ve =
        canal &&
        (q.alcance === "tudo" ||
          (q.alcance === "equipe" && (canal.area === null || q.areas.includes(canal.area)))) &&
        vePeloCanalRestrito(q, { soDaArea: canal.so_da_area, area: canal.area });
      if (!ve) return resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "E-mail não encontrado." });
      const feito = await liberarFiltrado(o, sessao.empresaId, id, sessao.pessoa.id);
      if (!feito)
        return resposta
          .code(409)
          .send({ code: "JA_LIBERADO", message: "Este e-mail já foi liberado ou expirou." });
      await registrar(pedido, "email.liberou_filtrado", { tipo: "conversa", id: feito.conversaId });
      return feito;
    },
  );

  // A visão "E-mails" (M13-06, segunda parte) ----------------------------------------------------------------------

  /** As caixas que a pessoa vê, com quantas trocas esperam a equipe, quantas estão abertas e os filtrados. */
  app.get("/email/caixas", { preHandler: verificador.exigir("conversas", "ver") }, async (pedido) => {
    const { sessao, permissoes } = acessoDo(pedido);
    const ver = quemOlhaConversas(permissoes, sessao.pessoa.id, "ver");
    const escrever = quemOlhaConversas(permissoes, sessao.pessoa.id, "criar");
    const podeEditar = (permissoes.modulos.get("canais")?.acoes.editar ?? "nada") !== "nada";
    return { caixas: await naEmpresa(pedido, (c) => caixasDaVisao(c, ver, escrever, podeEditar)) };
  });

  /** Escreve um e-mail novo, ou encaminha um e-mail de uma troca: abre uma troca nova, com quem escreveu. */
  app.post(
    "/email/escrever",
    { preHandler: verificador.exigir("conversas", "criar"), bodyLimit: 36 * 1024 * 1024 },
    async (pedido, resposta) => {
      const r = conferirPedidoDeEmailNovo(pedido.body);
      if (!r.ok) return resposta.code(400).send({ code: "PEDIDO_INVALIDO", problemas: r.problemas });
      if (!o.enviar)
        return resposta
          .code(503)
          .send({ code: "SEM_ENVIO", message: "O envio de e-mail não está ligado neste servidor." });
      const { sessao, permissoes } = acessoDo(pedido);
      try {
        const feito = await naEmpresa(pedido, async (c) => {
          const criado = await escreverEmailNovo(
            { poolApp, arquivos: o.arquivos },
            c,
            sessao.empresaId,
            { pessoaId: sessao.pessoa.id },
            {
              ver: [quemOlhaConversas(permissoes, sessao.pessoa.id, "ver")],
              criar: [quemOlhaConversas(permissoes, sessao.pessoa.id, "criar")],
            },
            { ...r.valor, cc: r.valor.cc ?? [] },
          );
          if (r.valor.rascunhoId)
            await c.query(
              "delete from rascunhos_de_email where id = $1 and empresa_id = empresa_ativa() and pessoa_id = $2",
              [r.valor.rascunhoId, sessao.pessoa.id],
            );
          return criado;
        });
        await o.enviar(sessao.empresaId, feito.mensagemId);
        // Só ids e quantidades (o texto, o assunto e os endereços são pessoais).
        await registrar(
          pedido,
          r.valor.encaminharMensagemId ? "email.encaminhou" : "email.escreveu",
          { tipo: "conversa", id: feito.conversaId },
          {
            mensagemId: feito.mensagemId,
            destinatarios: r.valor.para.length + (r.valor.cc?.length ?? 0),
            comArquivo: !!r.valor.arquivo,
          },
        );
        return resposta.code(201).send(feito);
      } catch (erro) {
        if (erro instanceof RecusaDasConversas)
          return resposta.code(400).send({ code: "EMAIL_RECUSADO", message: erro.message });
        throw erro;
      }
    },
  );

  /** O e-mail formatado, pronto para o quadro isolado da tela. As imagens de fora só com imagens=1. */
  app.get(
    "/conversas-com-contatos/:id/mensagens/:mensagemId/html",
    { preHandler: verificador.exigir("conversas", "ver") },
    async (pedido, resposta) => {
      const { id, mensagemId } = pedido.params as { id: string; mensagemId: string };
      const imagens = (pedido.query as Record<string, unknown>).imagens === "1";
      const { sessao, permissoes } = acessoDo(pedido);
      const q = quemOlhaConversas(permissoes, sessao.pessoa.id, "ver");
      const html = await naEmpresa(pedido, async (c) => {
        if (!UUID.test(mensagemId) || !(await buscarConversa(c, [q], id))) return null;
        const m = await c.query<{ html: string | null }>(
          `select html from mensagens_com_contatos
            where id = $1 and conversa_id = $2 and empresa_id = empresa_ativa() and html is not null`,
          [mensagemId, id],
        );
        return m.rows[0]?.html ?? null;
      });
      if (html === null)
        return resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "E-mail não encontrado." });
      resposta.header("cache-control", "private, no-store");
      return { documento: documentoDoEmail(html, imagens), temImagens: temImagemDeFora(html) };
    },
  );

  /** Os rascunhos da pessoa (só os dela). */
  app.get("/email/rascunhos", { preHandler: verificador.exigir("conversas", "criar") }, async (pedido) => {
    const { sessao } = acessoDo(pedido);
    return { rascunhos: await naEmpresa(pedido, (c) => rascunhosDaPessoa(c, sessao.pessoa.id)) };
  });

  /** Guarda um rascunho: sem id, cria (a resposta numa troca troca o rascunho da pessoa nela); com id, muda. */
  const guardarRascunho = async (pedido: FastifyRequest, resposta: FastifyReply, id: string | null) => {
    const r = conferirPedidoDeRascunhoDeEmail(pedido.body);
    if (!r.ok) return resposta.code(400).send({ code: "PEDIDO_INVALIDO", problemas: r.problemas });
    const p = r.valor;
    const { sessao, permissoes } = acessoDo(pedido);
    const q = quemOlhaConversas(permissoes, sessao.pessoa.id, "criar");
    try {
      const rascunho = await naEmpresa(pedido, async (c) => {
        // A caixa precisa ser de e-mail; na resposta, a troca precisa ser dela e alcançável por quem escreve.
        const canal = await c.query<{ provedor: string }>(
          "select provedor from canais_de_contato where id = $1 and empresa_id = empresa_ativa()",
          [p.canalId],
        );
        if (canal.rows[0]?.provedor !== "email") throw new RecusaDasConversas("Escolha uma caixa de e-mail.");
        if (p.conversaId) {
          const cv = await buscarConversa(c, [q], p.conversaId);
          if (!cv || cv.canal.id !== p.canalId) throw new RecusaDasConversas("Troca não encontrada.");
        }
        const valores = [
          sessao.pessoa.id,
          p.canalId,
          p.conversaId ?? null,
          p.modo,
          p.mensagemId ?? null,
          JSON.stringify(p.para),
          JSON.stringify(p.cc),
          p.assunto?.trim() || null,
          p.texto ?? null,
        ];
        type Linha = Parameters<typeof paraRascunho>[0];
        const l = id
          ? await c.query<Linha>(
              `update rascunhos_de_email set canal_id = $2, conversa_id = $3, modo = $4, mensagem_id = $5, para = $6,
                      cc = $7, assunto = $8, texto = $9, atualizado_em = now()
                where id = $10 and empresa_id = empresa_ativa() and pessoa_id = $1
                returning ${COLUNAS_DO_RASCUNHO}`,
              [...valores, id],
            )
          : await c.query<Linha>(
              `insert into rascunhos_de_email (empresa_id, pessoa_id, canal_id, conversa_id, modo, mensagem_id, para, cc,
                                              assunto, texto)
               values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8, $9)
               on conflict (pessoa_id, conversa_id) where conversa_id is not null do update set
                 modo = excluded.modo, mensagem_id = excluded.mensagem_id, para = excluded.para, cc = excluded.cc,
                 assunto = excluded.assunto, texto = excluded.texto, atualizado_em = now()
               returning ${COLUNAS_DO_RASCUNHO}`,
              valores,
            );
        return l.rows[0] ? paraRascunho(l.rows[0]) : null;
      });
      if (!rascunho)
        return resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Rascunho não encontrado." });
      return resposta.code(id ? 200 : 201).send({ rascunho });
    } catch (erro) {
      if (erro instanceof RecusaDasConversas)
        return resposta.code(400).send({ code: "RASCUNHO_RECUSADO", message: erro.message });
      throw erro;
    }
  };
  app.post("/email/rascunhos", { preHandler: verificador.exigir("conversas", "criar") }, (pedido, resposta) =>
    guardarRascunho(pedido, resposta, null),
  );
  app.put(
    "/email/rascunhos/:id",
    { preHandler: verificador.exigir("conversas", "criar") },
    (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id))
        return resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Rascunho não encontrado." });
      return guardarRascunho(pedido, resposta, id);
    },
  );
  app.delete(
    "/email/rascunhos/:id",
    { preHandler: verificador.exigir("conversas", "criar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const { sessao } = acessoDo(pedido);
      const apagou = UUID.test(id)
        ? await naEmpresa(pedido, (c) =>
            c
              .query(
                "delete from rascunhos_de_email where id = $1 and empresa_id = empresa_ativa() and pessoa_id = $2",
                [id, sessao.pessoa.id],
              )
              .then((x) => (x.rowCount ?? 0) > 0),
          )
        : false;
      if (!apagou)
        return resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Rascunho não encontrado." });
      return { ok: true };
    },
  );
}
