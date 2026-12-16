/**
 * Rotas da central de ajuda (M11-06, decisão 0109).
 *
 * A equipe (módulo "atendimento"): ver (a configuração e os artigos, inclusive os rascunhos), criar (escrever rascunho),
 * editar (mudar artigo e pôr imagem) e aprovar (configurar a central e as categorias, publicar, voltar para rascunho e
 * apagar). Cada mudança vira evento de auditoria, sem o texto.
 *
 * A página pública (sem login, em /publico/ajuda/<endereço>): só com a central no ar e só o publicado; o "isto ajudou?"
 * e o "não achei" com limites por endereço de internet (o endereço não é guardado, só o resumo com sal).
 */
import {
  conferir,
  conferirPedidoDeNaoAchei,
  FiltroDeArtigos,
  PedidoDeArtigo,
  PedidoDeBuscaNaCentral,
  PedidoDeCategoriaDaAjuda,
  PedidoDeConfiguracaoDaCentral,
  PedidoDeImagemDoArtigo,
  PedidoDeMudarArtigo,
  PedidoDeMudarCategoriaDaAjuda,
  PedidoDeVotoNoArtigo,
  type Problema,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import type { ServicosDosAnexos } from "../anexos/servico.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comEmpresa, comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import {
  apagarArtigo,
  apagarCategoriaDaAjuda,
  artigoPublico,
  buscarArtigo,
  buscarNaCentral,
  centralPublica,
  configuracaoDaCentral,
  criarArtigo,
  criarCategoriaDaAjuda,
  empresaDaCentral,
  gravarImagemDoArtigo,
  guardarImagemDoArtigo,
  imagemDoArtigo,
  LimiteDaCentral,
  listarArtigos,
  listarCategoriasDaAjuda,
  logoDaCentral,
  mudarArtigo,
  mudarCategoriaDaAjuda,
  naoAchei,
  publicarArtigo,
  resumoDoEndereco,
  salvarConfiguracaoDaCentral,
  votarNoArtigo,
} from "./central.ts";
import { RecusaDoAtendimento } from "./servico.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

const naoEncontrado = (resposta: FastifyReply, o = "Artigo") =>
  resposta.code(404).send({ code: "NAO_ENCONTRADO", message: `${o} não encontrado.` });

export interface OpcoesDaCentral {
  verificador: Verificador;
  poolApp: pg.Pool;
  arquivos: ServicosDosAnexos | null;
  /** O sal do resumo dos endereços de internet. */
  segredo: string;
  /** O endereço do Mago OS, para o link do portal na confirmação do "não achei". */
  urlPublica?: string | null;
}

export function registrarRotasDaCentral(app: FastifyInstance, o: OpcoesDaCentral): void {
  const { verificador, poolApp, arquivos } = o;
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
  const comRecusa = async (resposta: FastifyReply, trabalho: () => Promise<unknown>) => {
    try {
      return await trabalho();
    } catch (erro) {
      if (erro instanceof RecusaDoAtendimento)
        return resposta.code(400).send({ code: "RECUSADO", message: erro.message });
      if (erro instanceof LimiteDaCentral)
        return resposta
          .code(429)
          .send({ code: "MUITOS_PEDIDOS", message: "Muitos pedidos seguidos. Tente de novo daqui a pouco." });
      throw erro;
    }
  };
  const pessoa = (pedido: FastifyRequest) => acessoDo(pedido).sessao.pessoa.id;
  /** O artigo publicado já está no ar: mudar o texto ou pôr imagem nele é de quem publica. */
  const publicadoSemAprovar = async (pedido: FastifyRequest, c: pg.PoolClient, id: string) => {
    if (acessoDo(pedido).permissoes.modulos.get("atendimento")?.acoes.aprovar !== "nada") return false;
    return (await buscarArtigo(c, id))?.situacao === "publicado";
  };
  const RECUSA_DO_PUBLICADO =
    "O artigo já está no ar: só quem publica muda o artigo publicado. Peça para voltar para rascunho.";
  const ver = { preHandler: verificador.exigir("atendimento", "ver") };
  const escrever = { preHandler: verificador.exigir("atendimento", "criar") };
  const editar = { preHandler: verificador.exigir("atendimento", "editar") };
  const aprovar = { preHandler: verificador.exigir("atendimento", "aprovar") };
  const artigoAlvo = (id: string) => ({ tipo: "artigo_de_ajuda", id });

  // --- A configuração e as categorias ---

  app.get("/atendimento/central", ver, async (pedido) =>
    naEmpresa(pedido, async (c) => ({
      configuracao: await configuracaoDaCentral(c),
      categorias: await listarCategoriasDaAjuda(c),
    })),
  );

  app.post("/atendimento/central", aprovar, async (pedido, resposta) => {
    const r = conferir(PedidoDeConfiguracaoDaCentral, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const configuracao = await naEmpresa(pedido, (c) =>
        salvarConfiguracaoDaCentral(c, pessoa(pedido), r.valor),
      );
      const { sessao } = acessoDo(pedido);
      await registrar(
        pedido,
        "central.configurou",
        { tipo: "empresa", id: sessao.empresaId as string },
        {
          campos: Object.keys(r.valor),
          ligada: configuracao.ligada,
        },
      );
      return { configuracao };
    });
  });

  app.post("/atendimento/central/categorias", aprovar, async (pedido, resposta) => {
    const r = conferir(PedidoDeCategoriaDaAjuda, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const categoria = await naEmpresa(pedido, (c) => criarCategoriaDaAjuda(c, r.valor));
      await registrar(pedido, "central.criou_categoria", { tipo: "categoria_da_ajuda", id: categoria.id });
      return resposta.code(201).send({ categoria });
    });
  });

  app.post("/atendimento/central/categorias/:id", aprovar, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const r = conferir(PedidoDeMudarCategoriaDaAjuda, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const categoria = await naEmpresa(pedido, (c) => mudarCategoriaDaAjuda(c, id, r.valor));
      if (!categoria) return naoEncontrado(resposta, "Categoria");
      await registrar(
        pedido,
        "central.mudou_categoria",
        { tipo: "categoria_da_ajuda", id },
        {
          campos: Object.keys(r.valor),
        },
      );
      return { categoria };
    });
  });

  app.delete("/atendimento/central/categorias/:id", aprovar, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const apagou = await naEmpresa(pedido, (c) => apagarCategoriaDaAjuda(c, id));
    if (!apagou) return naoEncontrado(resposta, "Categoria");
    await registrar(pedido, "central.apagou_categoria", { tipo: "categoria_da_ajuda", id });
    return resposta.code(204).send();
  });

  // --- Os artigos ---

  app.get("/atendimento/central/artigos", ver, async (pedido, resposta) => {
    const r = conferir(FiltroDeArtigos, pedido.query ?? {});
    if (!r.ok) return invalido(resposta, r.problemas);
    return { artigos: await naEmpresa(pedido, (c) => listarArtigos(c, r.valor)) };
  });

  app.post("/atendimento/central/artigos", escrever, async (pedido, resposta) => {
    const r = conferir(PedidoDeArtigo, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const artigo = await naEmpresa(pedido, async (c) =>
        buscarArtigo(c, await criarArtigo(c, { pessoaId: pessoa(pedido), agenteId: null }, r.valor)),
      );
      if (!artigo) return naoEncontrado(resposta);
      await registrar(pedido, "central.criou_artigo", artigoAlvo(artigo.id), { tipo: artigo.tipo });
      return resposta.code(201).send({ artigo });
    });
  });

  app.get("/atendimento/central/artigos/:id", ver, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const artigo = await naEmpresa(pedido, (c) => buscarArtigo(c, id));
    return artigo ? { artigo } : naoEncontrado(resposta);
  });

  app.post("/atendimento/central/artigos/:id", editar, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const r = conferir(PedidoDeMudarArtigo, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const artigo = await naEmpresa(pedido, async (c) => {
        if (await publicadoSemAprovar(pedido, c, id)) throw new RecusaDoAtendimento(RECUSA_DO_PUBLICADO);
        return (await mudarArtigo(c, id, r.valor)) ? buscarArtigo(c, id) : null;
      });
      if (!artigo) return naoEncontrado(resposta);
      await registrar(pedido, "central.mudou_artigo", artigoAlvo(id), { campos: Object.keys(r.valor) });
      return { artigo };
    });
  });

  for (const [rota, publicar] of [
    ["publicar", true],
    ["despublicar", false],
  ] as const)
    app.post(`/atendimento/central/artigos/:id/${rota}`, aprovar, async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const feito = await naEmpresa(pedido, async (c) => {
        const mudou = await publicarArtigo(c, id, pessoa(pedido), publicar);
        return mudou === null ? null : { mudou, artigo: await buscarArtigo(c, id) };
      });
      if (!feito?.artigo) return naoEncontrado(resposta);
      if (feito.mudou)
        await registrar(
          pedido,
          publicar ? "central.publicou_artigo" : "central.despublicou_artigo",
          artigoAlvo(id),
        );
      return { artigo: feito.artigo };
    });

  app.delete("/atendimento/central/artigos/:id", aprovar, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    const caminhos = await naEmpresa(pedido, (c) => apagarArtigo(c, id));
    if (!caminhos) return naoEncontrado(resposta);
    for (const caminho of caminhos) await arquivos?.deposito.apagar(caminho).catch(() => {});
    await registrar(pedido, "central.apagou_artigo", artigoAlvo(id));
    return resposta.code(204).send();
  });

  // As imagens (PNG, JPG ou WebP até 5 MB, conferidas pelo antivírus). O texto usa o endereço da imagem.
  app.post(
    "/atendimento/central/artigos/:id/imagens",
    { ...editar, bodyLimit: 8 * 1024 * 1024 },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const r = conferir(PedidoDeImagemDoArtigo, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao } = acessoDo(pedido);
      return comRecusa(resposta, async () => {
        const existe = await naEmpresa(pedido, async (c) => {
          if (await publicadoSemAprovar(pedido, c, id)) throw new RecusaDoAtendimento(RECUSA_DO_PUBLICADO);
          return (await buscarArtigo(c, id)) !== null;
        });
        if (!existe) return naoEncontrado(resposta);
        const guardada = await guardarImagemDoArtigo(arquivos, sessao.empresaId as string, r.valor.arquivo);
        try {
          const imagem = await naEmpresa(pedido, (c) =>
            gravarImagemDoArtigo(c, id, pessoa(pedido), { ...guardada, nome: r.valor.nome }),
          );
          await registrar(pedido, "central.pos_imagem", artigoAlvo(id), {
            imagemId: imagem.id,
            tipo: imagem.tipo,
          });
          return resposta.code(201).send({ imagem });
        } catch (erro) {
          await arquivos?.deposito.apagar(guardada.caminho).catch(() => {});
          throw erro;
        }
      });
    },
  );

  app.get("/atendimento/central/imagens/:id", ver, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!arquivos)
      return resposta.code(503).send({ code: "SEM_ARQUIVOS", message: "Os arquivos não estão ligados." });
    const i = await naEmpresa(pedido, (c) => imagemDoArtigo(c, id, false));
    if (!i) return naoEncontrado(resposta, "Imagem");
    return resposta.redirect(arquivos.deposito.linkDeDownload(i.caminho, i.nome, i.tipo, 300).url, 302);
  });

  // --- A página pública ---

  const naCentral = async <T>(
    pedido: FastifyRequest,
    resposta: FastifyReply,
    trabalho: (c: pg.PoolClient, empresaId: string) => Promise<T>,
  ) => {
    const { endereco } = pedido.params as { endereco: string };
    const empresaId = await empresaDaCentral(poolApp, endereco);
    if (!empresaId) return naoEncontrado(resposta, "Central de ajuda");
    resposta.header("cache-control", "no-store");
    return comRecusa(resposta, () => comEmpresa(poolApp, empresaId, (c) => trabalho(c, empresaId)));
  };
  const ipHash = (pedido: FastifyRequest) => resumoDoEndereco(o.segredo, origemDoPedido(pedido).ip);

  app.get("/publico/ajuda/:endereco", async (pedido, resposta) =>
    naCentral(pedido, resposta, async (c) => {
      const central = await centralPublica(c);
      return central ? { central } : naoEncontrado(resposta, "Central de ajuda");
    }),
  );

  app.get("/publico/ajuda/:endereco/busca", async (pedido, resposta) => {
    const r = conferir(PedidoDeBuscaNaCentral, pedido.query ?? {});
    if (!r.ok) return invalido(resposta, r.problemas);
    return naCentral(pedido, resposta, async (c) => ({ artigos: await buscarNaCentral(c, r.valor.q, 10) }));
  });

  app.get("/publico/ajuda/:endereco/artigos/:id", async (pedido, resposta) =>
    naCentral(pedido, resposta, async (c) => {
      const artigo = await artigoPublico(c, (pedido.params as { id: string }).id);
      return artigo ? { artigo } : naoEncontrado(resposta);
    }),
  );

  app.post("/publico/ajuda/:endereco/artigos/:id/voto", { bodyLimit: 1024 }, async (pedido, resposta) => {
    const r = conferir(PedidoDeVotoNoArtigo, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return naCentral(pedido, resposta, async (c) => {
      const contou = await votarNoArtigo(
        c,
        (pedido.params as { id: string }).id,
        r.valor.ajudou,
        ipHash(pedido),
      );
      return contou === null ? naoEncontrado(resposta) : { contou };
    });
  });

  app.post("/publico/ajuda/:endereco/nao-achei", { bodyLimit: 16 * 1024 }, async (pedido, resposta) => {
    // O e-mail chega como a pessoa digitou: em minúsculas antes de conferir.
    const corpo = pedido.body as { email?: unknown } | null;
    if (corpo && typeof corpo.email === "string") corpo.email = corpo.email.trim().toLowerCase();
    const r = conferirPedidoDeNaoAchei(corpo);
    if (!r.ok) return invalido(resposta, r.problemas);
    // O campo escondido preenchido: robô. Responde como se tivesse dado certo, sem abrir nada.
    if (r.valor.site) return resposta.code(201).send({ numero: null });
    const { endereco } = pedido.params as { endereco: string };
    const empresaId = await empresaDaCentral(poolApp, endereco);
    if (!empresaId) return naoEncontrado(resposta, "Central de ajuda");
    return comRecusa(resposta, async () => {
      const feito = await comEmpresa(poolApp, empresaId, (c) =>
        naoAchei(c, r.valor, ipHash(pedido), o.urlPublica ?? null),
      );
      await auditar(
        poolApp,
        {
          empresaId,
          ator: { tipo: "sistema", servico: "central-de-ajuda" },
          acao: "chamado.criou",
          alvo: { tipo: "chamado", id: feito.chamadoId },
          origem: { canal: "sistema", ip: origemDoPedido(pedido).ip, aparelho: null },
          rastreio: pedido.id,
          detalhes: { origem: "central" },
        },
        pedido.log,
      );
      return resposta.code(201).send({ numero: feito.numero });
    });
  });

  app.get("/publico/ajuda/:endereco/logo", async (pedido, resposta) =>
    naCentral(pedido, resposta, async (c) => {
      const l = await logoDaCentral(c);
      return l
        ? resposta
            .header("content-type", l.tipo)
            .header("cache-control", "public, max-age=300")
            .send(l.imagem)
        : naoEncontrado(resposta, "Logo");
    }),
  );

  app.get("/publico/ajuda/:endereco/imagens/:id", async (pedido, resposta) => {
    if (!arquivos)
      return resposta.code(503).send({ code: "SEM_ARQUIVOS", message: "Os arquivos não estão ligados." });
    return naCentral(pedido, resposta, async (c) => {
      const i = await imagemDoArtigo(c, (pedido.params as { id: string }).id, true);
      if (!i) return naoEncontrado(resposta, "Imagem");
      return resposta.redirect(arquivos.deposito.linkDeDownload(i.caminho, i.nome, i.tipo, 300).url, 302);
    });
  });
}
