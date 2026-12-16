/**
 * Rotas do suporte da plataforma (M11-13, decisão 0116).
 *
 * - /suporte e /suporte/pedidos: qualquer pessoa com a sessão completa pede ajuda e acompanha os próprios pedidos. São
 *   rotas da própria pessoa (como /conta): não dependem do módulo de atendimento da empresa em que ela está, e o
 *   trabalho roda dentro da empresa do suporte, filtrado pela pessoa.
 * - /suporte/pedidos/:id/anexos: as imagens do pedido (o print da tela), gravadas em nome de quem pediu.
 * - /plataforma/suporte: só o Dono escolhe a empresa que atende (o banco confere de novo).
 */
import {
  conferir,
  type EmpresaDoSuporte,
  MensagemAoSuporte,
  PedidoDeAjuda,
  PedidoDeAnexoDoChamado,
  PedidoDeEmpresaDoSuporte,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { limitarPedidos } from "../acesso/limite-de-pedidos.ts";
import type { Login } from "../acesso/login.ts";
import { origemDoPedido, type SessaoDoPedido, sessaoDoPedido } from "../acesso/rotas.ts";
import type { ServicosDosAnexos } from "../anexos/servico.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comEmpresa, comPessoa } from "../empresa.ts";
import { guardarAnexoDoChamado, RecusaDoAtendimento } from "./servico.ts";
import {
  anexarNoPedido,
  anexoDoPedido,
  apagarDoPedido,
  escreverNoPedido,
  meuPedido,
  meusPedidos,
  pedirAjuda,
  podeAnexarNoPedido,
} from "./suporte.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function registrarRotasDoSuporte(
  app: FastifyInstance,
  o: {
    login: Login;
    poolAcesso: pg.Pool;
    poolApp: pg.Pool;
    /** O depósito e o antivírus, para as imagens do pedido (o print da tela). */
    arquivos?: ServicosDosAnexos | null;
  },
): void {
  const { login, poolAcesso, poolApp } = o;

  const exigirCompleta = async (
    pedido: FastifyRequest,
    resposta: FastifyReply,
  ): Promise<SessaoDoPedido | null> => {
    const sessao = await sessaoDoPedido(login, poolAcesso, pedido);
    if (!sessao) {
      resposta.code(401).send({ code: "SEM_SESSAO", message: "Entre no Mago OS para continuar." });
      return null;
    }
    if (!sessao.estado.completa) {
      resposta
        .code(403)
        .send({ code: "DOIS_FATORES_CONFIRMAR", message: "Confirme a autenticação em 2 fatores." });
      return null;
    }
    return sessao;
  };

  const empresaDoSuporte = async (): Promise<string | null> =>
    (await poolAcesso.query<{ id: string | null }>("select acesso.empresa_do_suporte() as id")).rows[0]?.id ??
    null;

  const indisponivel = (resposta: FastifyReply) =>
    resposta
      .code(409)
      .send({ code: "SUPORTE_INDISPONIVEL", message: "O suporte da plataforma ainda não está no ar." });
  const naoEncontrado = (resposta: FastifyReply) =>
    resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Pedido não encontrado." });
  const invalido = (resposta: FastifyReply, problemas: unknown) =>
    resposta.code(400).send({ code: "PEDIDO_INVALIDO", message: "Pedido inválido.", problemas });
  const recusado = (resposta: FastifyReply, erro: unknown) => {
    if (erro instanceof RecusaDoAtendimento)
      return resposta.code(400).send({ code: "RECUSADO", message: erro.message });
    throw erro;
  };

  app.get("/suporte", async (pedido, resposta) => {
    const sessao = await exigirCompleta(pedido, resposta);
    if (!sessao) return resposta;
    return { suporte: { disponivel: (await empresaDoSuporte()) !== null } };
  });

  app.post("/suporte/pedidos", { bodyLimit: 32 * 1024 }, async (pedido, resposta) => {
    const sessao = await exigirCompleta(pedido, resposta);
    if (!sessao) return resposta;
    const r = conferir(PedidoDeAjuda, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const suporte = await empresaDoSuporte();
    if (!suporte) return indisponivel(resposta);
    // O nome da empresa de onde a pessoa pede, lido com a sessão dela (só a empresa em que ela tem vínculo).
    const empresaNome = sessao.empresaId
      ? await comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, async (c) => {
          const e = await c.query<{ nome: string }>("select nome from empresas where id = empresa_ativa()");
          return e.rows[0]?.nome ?? null;
        })
      : null;
    try {
      const feito = await comEmpresa(poolApp, suporte, (c) =>
        pedirAjuda(
          c,
          {
            pessoaId: sessao.pessoa.id,
            nome: sessao.pessoa.nome,
            email: sessao.pessoa.email,
            empresaId: empresaNome ? sessao.empresaId : null,
            empresaNome,
          },
          r.valor,
        ),
      );
      return resposta.code(201).send({ pedido: feito });
    } catch (erro) {
      return recusado(resposta, erro);
    }
  });

  app.get("/suporte/pedidos", async (pedido, resposta) => {
    const sessao = await exigirCompleta(pedido, resposta);
    if (!sessao) return resposta;
    const suporte = await empresaDoSuporte();
    if (!suporte) return { pedidos: [] };
    return { pedidos: await comEmpresa(poolApp, suporte, (c) => meusPedidos(c, sessao.pessoa.id)) };
  });

  app.get("/suporte/pedidos/:id", async (pedido, resposta) => {
    const sessao = await exigirCompleta(pedido, resposta);
    if (!sessao) return resposta;
    const { id } = pedido.params as { id: string };
    const suporte = await empresaDoSuporte();
    if (!suporte || !UUID.test(id)) return naoEncontrado(resposta);
    const aberto = await comEmpresa(poolApp, suporte, (c) => meuPedido(c, sessao.pessoa.id, id));
    return aberto ?? naoEncontrado(resposta);
  });

  app.post("/suporte/pedidos/:id/mensagens", { bodyLimit: 32 * 1024 }, async (pedido, resposta) => {
    const sessao = await exigirCompleta(pedido, resposta);
    if (!sessao) return resposta;
    const { id } = pedido.params as { id: string };
    const r = conferir(MensagemAoSuporte, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const suporte = await empresaDoSuporte();
    if (!suporte || !UUID.test(id)) return naoEncontrado(resposta);
    try {
      const onde = await comEmpresa(poolApp, suporte, (c) =>
        escreverNoPedido(c, sessao.pessoa.id, id, r.valor.texto),
      );
      return onde ? { pedidoId: onde } : naoEncontrado(resposta);
    } catch (erro) {
      return recusado(resposta, erro);
    }
  });

  // As imagens do pedido: o print colado, tirado da tela ou anexado. Primeiro o alcance e o limite; o arquivo vai ao
  // antivírus e ao depósito fora da transação, e sai de novo se a gravação não acontecer.
  const limiteDasImagens = limitarPedidos(poolAcesso, {
    nome: "suporte_imagem",
    janelaEmSegundos: 60 * 60,
    maximo: 40,
  });

  app.post(
    "/suporte/pedidos/:id/anexos",
    { bodyLimit: 36 * 1024 * 1024, preHandler: limiteDasImagens },
    async (pedido, resposta) => {
      const sessao = await exigirCompleta(pedido, resposta);
      if (!sessao) return resposta;
      const { id } = pedido.params as { id: string };
      const r = conferir(PedidoDeAnexoDoChamado, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const suporte = await empresaDoSuporte();
      if (!suporte || !UUID.test(id)) return naoEncontrado(resposta);
      let guardado: { id: string; caminho: string; tamanho: number };
      try {
        if (!(await comEmpresa(poolApp, suporte, (c) => podeAnexarNoPedido(c, sessao.pessoa.id, id))))
          return naoEncontrado(resposta);
        guardado = await guardarAnexoDoChamado(o.arquivos ?? null, suporte, r.valor.tipo, r.valor.arquivo);
      } catch (erro) {
        return recusado(resposta, erro);
      }
      let gravou = false;
      try {
        gravou = await comEmpresa(poolApp, suporte, (c) =>
          anexarNoPedido(c, sessao.pessoa.id, id, { ...guardado, nome: r.valor.nome, tipo: r.valor.tipo }),
        );
        if (!gravou) return naoEncontrado(resposta);
        return resposta.code(201).send({ anexo: { id: guardado.id, nome: r.valor.nome.trim() } });
      } catch (erro) {
        return recusado(resposta, erro);
      } finally {
        if (!gravou) await o.arquivos?.deposito.apagar(guardado.caminho).catch(() => {});
      }
    },
  );

  // Apagar uma imagem que a própria pessoa mandou (decisão 0119); o arquivo sai do depósito pela fila.
  app.delete("/suporte/pedidos/:id/anexos/:anexo", async (pedido, resposta) => {
    const sessao = await exigirCompleta(pedido, resposta);
    if (!sessao) return resposta;
    const { id, anexo } = pedido.params as { id: string; anexo: string };
    const suporte = await empresaDoSuporte();
    if (!suporte || !UUID.test(id) || !UUID.test(anexo)) return naoEncontrado(resposta);
    try {
      const apagou = await comEmpresa(poolApp, suporte, (c) =>
        apagarDoPedido(c, sessao.pessoa.id, id, anexo),
      );
      if (!apagou) return naoEncontrado(resposta);
      await auditar(
        poolApp,
        {
          empresaId: suporte,
          ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
          acao: "suporte.apagou_anexo",
          alvo: { tipo: "chamado", id },
          origem: origemDoPedido(pedido),
          rastreio: pedido.id,
          detalhes: { anexoId: anexo },
        },
        pedido.log,
      );
      return resposta.code(204).send();
    } catch (erro) {
      return recusado(resposta, erro);
    }
  });

  // A imagem: um link curto do depósito, só de um pedido da própria pessoa.
  app.get("/suporte/pedidos/:id/anexos/:anexo", async (pedido, resposta) => {
    const sessao = await exigirCompleta(pedido, resposta);
    if (!sessao) return resposta;
    const { id, anexo } = pedido.params as { id: string; anexo: string };
    const suporte = await empresaDoSuporte();
    if (!suporte || !UUID.test(id) || !UUID.test(anexo)) return naoEncontrado(resposta);
    const arquivos = o.arquivos;
    if (!arquivos)
      return resposta.code(503).send({ code: "SEM_ARQUIVOS", message: "Os arquivos não estão ligados." });
    const a = await comEmpresa(poolApp, suporte, (c) => anexoDoPedido(c, sessao.pessoa.id, id, anexo));
    if (!a) return naoEncontrado(resposta);
    return resposta.redirect(arquivos.deposito.linkDeDownload(a.caminho, a.nome, a.tipo, 300).url, 302);
  });

  // --- A Mago Plataforma: a empresa que atende ---------------------------------------------------------------------

  const eDono = async (pessoaId: string) =>
    (await poolAcesso.query<{ e: boolean }>("select acesso.e_dono_da_plataforma($1) as e", [pessoaId]))
      .rows[0]?.e === true;

  const opcoesDoDono = (pessoaId: string) =>
    comPessoa(poolApp, pessoaId, null, async (c) => {
      const r = await c.query<{ id: string; nome: string }>(
        `select e.id, e.nome from vinculos v join empresas e on e.id = v.empresa_id
          where v.pessoa_id = $1 and v.situacao = 'ativo' and v.perfil = 'administrador'
          order by e.nome`,
        [pessoaId],
      );
      return r.rows;
    });

  app.get("/plataforma/suporte", async (pedido, resposta) => {
    const sessao = await exigirCompleta(pedido, resposta);
    if (!sessao) return resposta;
    if (!(await eDono(sessao.pessoa.id)))
      return resposta.code(403).send({ code: "SEM_PERMISSAO", message: "Só o Dono da plataforma." });
    const id = await empresaDoSuporte();
    const opcoes = await opcoesDoDono(sessao.pessoa.id);
    const corpo: EmpresaDoSuporte = {
      empresa: id ? (opcoes.find((x) => x.id === id) ?? { id, nome: "Empresa sem o seu acesso" }) : null,
      opcoes,
    };
    return corpo;
  });

  app.put("/plataforma/suporte", async (pedido, resposta) => {
    const sessao = await exigirCompleta(pedido, resposta);
    if (!sessao) return resposta;
    const r = conferir(PedidoDeEmpresaDoSuporte, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    if (!(await eDono(sessao.pessoa.id)))
      return resposta.code(403).send({ code: "SEM_PERMISSAO", message: "Só o Dono da plataforma." });
    const opcoes = await opcoesDoDono(sessao.pessoa.id);
    if (r.valor.empresaId && !opcoes.some((x) => x.id === r.valor.empresaId))
      return resposta
        .code(400)
        .send({ code: "RECUSADO", message: "Escolha uma empresa em que você é administrador." });
    await poolAcesso.query("select acesso.mudar_empresa_do_suporte($1, $2)", [
      sessao.pessoa.id,
      r.valor.empresaId,
    ]);
    await auditar(
      poolAcesso,
      {
        empresaId: null,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao: "plataforma.escolheu_empresa_do_suporte",
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        detalhes: { empresaId: r.valor.empresaId },
      },
      pedido.log,
    );
    return { ok: true };
  });
}
