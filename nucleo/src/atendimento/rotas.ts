/**
 * Rotas do atendimento (M11-01, decisão 0102). Módulo de permissão "atendimento": ver, criar (abrir chamado, responder
 * e escrever nota), editar (mudar situação, prioridade, responsável e itens ligados) e aprovar (configurar). O alcance
 * vira o filtro. Cada mudança vira evento de auditoria, sem o texto do chamado.
 */
import {
  type ConfiguracaoDoAtendimento,
  conferir,
  conferirPedidoDeChamado,
  conferirPedidoDeMudarChamado,
  FiltroDeChamados,
  PedidoDeAnexoDoChamado,
  PedidoDeChamadoDaConversa,
  PedidoDeConfiguracaoDoAtendimento,
  PedidoDeConversaNoChamado,
  PedidoDeEnviarSugestaoDoChamado,
  PedidoDeEscreverNoChamado,
  type Problema,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import type { ServicosDosAnexos } from "../anexos/servico.ts";
import { auditar } from "../auditoria/registrar.ts";
import { quemOlhaContatos } from "../contatos/servico.ts";
import { buscarConversa, quemOlhaConversas } from "../conversas/servico.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import { mandarResposta, type RespostaMandada } from "./acoes.ts";
import { abrirChamadoDaConversa } from "./conversas.ts";
import { registrarRotasDaSatisfacao } from "./rotas-da-satisfacao.ts";
import { registrarRotasDasAcoes } from "./rotas-das-acoes.ts";
import { registrarRotasDasFilas } from "./rotas-das-filas.ts";
import {
  type AcaoNoAtendimento,
  apagarAnexoDoChamado,
  buscarChamado,
  caminhoDoAnexoDoChamado,
  chamadoCompleto,
  configuracaoDoAtendimento,
  conversaNoChamado,
  criarChamado,
  escreverNoChamado,
  gravarAnexoDoChamado,
  guardarAnexoDoChamado,
  listarChamados,
  mudarChamado,
  quemOlhaChamados,
  RecusaDoAtendimento,
  salvarConfiguracaoDoAtendimento,
} from "./servico.ts";
import { descartarSugestao, enviarSugestao } from "./sugestoes.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

const naoEncontrado = (resposta: FastifyReply, o = "Chamado") =>
  resposta.code(404).send({ code: "NAO_ENCONTRADO", message: `${o} não encontrado.` });

export function registrarRotasDoAtendimento(
  app: FastifyInstance,
  verificador: Verificador,
  poolApp: pg.Pool,
  arquivos: ServicosDosAnexos | null = null,
  /** Põe na fila de envio a mensagem da resposta pela conversa (M11-03). */
  enviar: ((empresaId: string, mensagemId: string) => Promise<void>) | null = null,
  /** O endereço do Mago OS, para o link do chamado no aviso ao cliente do portal (M11-08). */
  urlPublica: string | null = null,
): void {
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  const olha = (pedido: FastifyRequest, acao: AcaoNoAtendimento) => {
    const { sessao, permissoes } = acessoDo(pedido);
    return quemOlhaChamados(permissoes, sessao.pessoa.id, acao);
  };
  const autor = (pedido: FastifyRequest) => ({ pessoaId: acessoDo(pedido).sessao.pessoa.id, agenteId: null });
  const registrar = (pedido: FastifyRequest, acao: string, id: string, detalhes = {}) => {
    const { sessao } = acessoDo(pedido);
    return auditar(
      poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao,
        alvo: { tipo: "chamado", id },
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
      throw erro;
    }
  };

  // O botão "Abrir chamado" da caixa (M11-04): quem abre precisa ver a conversa. A conversa com um chamado em
  // andamento devolve o que já existe (200, novo falso), sem abrir outro.
  app.post(
    "/atendimento/conversas/:id/chamado",
    { preHandler: verificador.exigir("atendimento", "criar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const naoAchou = () =>
        resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Conversa não encontrada." });
      if (!UUID.test(id)) return naoAchou();
      const r = conferir(PedidoDeChamadoDaConversa, pedido.body ?? {});
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao, permissoes } = acessoDo(pedido);
      return comRecusa(resposta, async () => {
        const feito = await naEmpresa(pedido, async (c) => {
          if (!(await buscarConversa(c, [quemOlhaConversas(permissoes, sessao.pessoa.id, "ver")], id)))
            return null;
          return abrirChamadoDaConversa(c, autor(pedido), id, r.valor);
        });
        if (!feito) return naoAchou();
        if (feito.novo) await registrar(pedido, "chamado.criou", feito.chamado.id, { origem: "conversa" });
        return resposta.code(feito.novo ? 201 : 200).send(feito);
      });
    },
  );

  app.get(
    "/atendimento/chamados",
    { preHandler: verificador.exigir("atendimento", "ver") },
    async (pedido, resposta) => {
      const q: Record<string, unknown> = { ...(pedido.query as Record<string, string>) };
      for (const k of Object.keys(q)) if (q[k] === "") delete q[k];
      for (const k of ["naFila", "minhasFilas"])
        if (q[k] === "true" || q[k] === "false") q[k] = q[k] === "true";
      const r = conferir(FiltroDeChamados, q);
      if (!r.ok) return invalido(resposta, r.problemas);
      return { chamados: await naEmpresa(pedido, (c) => listarChamados(c, [olha(pedido, "ver")], r.valor)) };
    },
  );

  app.post(
    "/atendimento/chamados",
    { preHandler: verificador.exigir("atendimento", "criar") },
    async (pedido, resposta) => {
      const r = conferirPedidoDeChamado(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao, permissoes } = acessoDo(pedido);
      // Quem só alcança "os meus" não passa o chamado que abre para outra pessoa (deixaria de vê-lo).
      if (
        olha(pedido, "criar").alcance === "meus" &&
        r.valor.responsavelPessoaId &&
        r.valor.responsavelPessoaId !== sessao.pessoa.id
      )
        return resposta
          .code(400)
          .send({ code: "RECUSADO", message: "Você só pode abrir chamados que fiquem com você." });
      // Pela API pública (chave da empresa), a origem é "api".
      const origem = origemDoPedido(pedido).canal === "api" ? "api" : "equipe";
      return comRecusa(resposta, async () => {
        const chamado = await naEmpresa(pedido, (c) =>
          criarChamado(c, autor(pedido), r.valor, origem, {
            olhamContatos: [quemOlhaContatos(permissoes, sessao.pessoa.id, "ver")],
          }),
        );
        await registrar(pedido, "chamado.criou", chamado.id, { origem });
        return resposta.code(201).send({ chamado });
      });
    },
  );

  app.get(
    "/atendimento/chamados/:id",
    { preHandler: verificador.exigir("atendimento", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const feito = await naEmpresa(pedido, (c) => chamadoCompleto(c, [olha(pedido, "ver")], id));
      return feito ?? naoEncontrado(resposta);
    },
  );

  app.post(
    "/atendimento/chamados/:id",
    { preHandler: verificador.exigir("atendimento", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const r = conferirPedidoDeMudarChamado(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const feito = await naEmpresa(pedido, (c) =>
          mudarChamado(c, [olha(pedido, "editar"), olha(pedido, "ver")], autor(pedido), id, r.valor),
        );
        if (!feito) return naoEncontrado(resposta);
        if (feito.campos.length > 0)
          await registrar(pedido, "chamado.mudou", id, {
            campos: feito.campos,
            ...(feito.chamado.situacao !== feito.situacaoAntes
              ? { de: feito.situacaoAntes, para: feito.chamado.situacao }
              : {}),
          });
        return { chamado: feito.chamado };
      });
    },
  );

  app.post(
    "/atendimento/chamados/:id/escrever",
    { preHandler: verificador.exigir("atendimento", "criar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const r = conferir(PedidoDeEscreverNoChamado, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      if (!r.valor.texto.trim())
        return invalido(resposta, [{ caminho: "/texto", mensagem: "escreva o texto" }]);
      if (r.valor.tipo === "nota" && (r.valor.canal || r.valor.conversaId))
        return invalido(resposta, [
          { caminho: "/canal", mensagem: "a nota interna não sai por canal nenhum" },
        ]);
      const canal = r.valor.canal ?? (r.valor.conversaId ? "conversa" : null);
      if (r.valor.conversaId && canal !== "conversa")
        return invalido(resposta, [
          { caminho: "/conversaId", mensagem: "a conversa só vale com o canal conversa" },
        ]);
      const { sessao } = acessoDo(pedido);
      return comRecusa(resposta, async () => {
        // A resposta sai pelo canal escolhido (M11-03); sem canal, fica no chamado e o cliente do portal recebe o
        // aviso (M11-08).
        let mandada: RespostaMandada | null = null;
        const chamado = await naEmpresa(pedido, (c) =>
          escreverNoChamado(
            c,
            [olha(pedido, "criar"), olha(pedido, "ver")],
            autor(pedido),
            id,
            r.valor,
            r.valor.tipo === "resposta"
              ? async (ch) => {
                  mandada = await mandarResposta(
                    { poolApp, arquivos, urlPublica },
                    c,
                    sessao.empresaId,
                    autor(pedido),
                    ch,
                    {
                      canal: canal ?? "portal",
                      ...(r.valor.conversaId ? { conversaId: r.valor.conversaId } : {}),
                      texto: r.valor.texto,
                    },
                  );
                  return mandada.detalhes;
                }
              : undefined,
          ),
        );
        if (!chamado) return naoEncontrado(resposta);
        const mensagemId = (mandada as RespostaMandada | null)?.mensagemId ?? null;
        if (mensagemId && enviar) await enviar(sessao.empresaId, mensagemId);
        await registrar(
          pedido,
          r.valor.tipo === "resposta" ? "chamado.respondeu" : "chamado.anotou",
          id,
          r.valor.tipo === "resposta" ? { canal: canal ?? "portal" } : {},
        );
        return { chamado };
      });
    },
  );

  // A resposta do agente que espera uma pessoa (M11-05, decisão 0106): quem responde no chamado envia ou descarta.
  app.post(
    "/atendimento/chamados/:id/sugestoes/:sugestaoId/enviar",
    { preHandler: verificador.exigir("atendimento", "criar") },
    async (pedido, resposta) => {
      const { id, sugestaoId } = pedido.params as { id: string; sugestaoId: string };
      if (!UUID.test(id) || !UUID.test(sugestaoId)) return naoEncontrado(resposta);
      const r = conferir(PedidoDeEnviarSugestaoDoChamado, pedido.body ?? {});
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao } = acessoDo(pedido);
      return comRecusa(resposta, async () => {
        const feito = await naEmpresa(pedido, (c) =>
          enviarSugestao(
            { poolApp, arquivos, urlPublica },
            c,
            sessao.empresaId,
            [olha(pedido, "criar"), olha(pedido, "ver")],
            sessao.pessoa.id,
            id,
            sugestaoId,
            r.valor.texto,
          ),
        );
        if (!feito) return naoEncontrado(resposta);
        if (feito.mensagemId && enviar) await enviar(sessao.empresaId, feito.mensagemId);
        await registrar(pedido, "chamado.respondeu", id, { sugestao: feito.editada ? "editada" : "enviada" });
        return { chamado: feito.chamado };
      });
    },
  );

  app.post(
    "/atendimento/chamados/:id/sugestoes/:sugestaoId/descartar",
    { preHandler: verificador.exigir("atendimento", "criar") },
    async (pedido, resposta) => {
      const { id, sugestaoId } = pedido.params as { id: string; sugestaoId: string };
      if (!UUID.test(id) || !UUID.test(sugestaoId)) return naoEncontrado(resposta);
      const { sessao } = acessoDo(pedido);
      const feito = await naEmpresa(pedido, (c) =>
        descartarSugestao(c, [olha(pedido, "criar"), olha(pedido, "ver")], sessao.pessoa.id, id, sugestaoId),
      );
      if (!feito)
        return resposta
          .code(404)
          .send({ code: "NAO_ENCONTRADO", message: "Sugestão não encontrada ou já decidida." });
      await registrar(pedido, "chamado.descartou_sugestao", id);
      return resposta.code(204).send();
    },
  );

  app.post(
    "/atendimento/chamados/:id/conversas",
    { preHandler: verificador.exigir("atendimento", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const r = conferir(PedidoDeConversaNoChamado, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const feito = await naEmpresa(pedido, (c) =>
          conversaNoChamado(c, [olha(pedido, "editar"), olha(pedido, "ver")], autor(pedido), id, r.valor),
        );
        if (!feito) return naoEncontrado(resposta);
        if (feito.mudou)
          await registrar(pedido, r.valor.ligar ? "chamado.ligou" : "chamado.desligou", id, {
            conversaId: r.valor.conversaId,
          });
        return { chamado: feito.chamado };
      });
    },
  );

  // Anexos (imagens e PDF, até 25 MB, conferidos pelo antivírus): anexar pede "criar", como responder.
  app.post(
    "/atendimento/chamados/:id/anexos",
    { preHandler: verificador.exigir("atendimento", "criar"), bodyLimit: 36 * 1024 * 1024 },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const r = conferir(PedidoDeAnexoDoChamado, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao } = acessoDo(pedido);
      return comRecusa(resposta, async () => {
        const visto = await naEmpresa(pedido, (c) =>
          buscarChamado(c, [olha(pedido, "criar"), olha(pedido, "ver")], id),
        );
        if (!visto) return naoEncontrado(resposta);
        const guardado = await guardarAnexoDoChamado(
          arquivos,
          sessao.empresaId,
          r.valor.tipo,
          r.valor.arquivo,
        );
        try {
          await naEmpresa(pedido, (c) =>
            gravarAnexoDoChamado(c, autor(pedido), id, {
              ...guardado,
              nome: r.valor.nome,
              tipo: r.valor.tipo,
            }),
          );
        } catch (erro) {
          await arquivos?.deposito.apagar(guardado.caminho).catch(() => {});
          throw erro;
        }
        await registrar(pedido, "chamado.anexou", id, { anexoId: guardado.id, tipo: r.valor.tipo });
        const completo = await naEmpresa(pedido, (c) => chamadoCompleto(c, [olha(pedido, "ver")], id));
        return resposta.code(201).send(completo);
      });
    },
  );

  // Apagar o anexo (decisão 0119): quem anexou, ou quem configura o atendimento (o administrador e o gestor da área),
  // num chamado que a pessoa vê. O arquivo sai do depósito pela fila.
  app.delete(
    "/atendimento/chamados/:id/anexos/:anexo",
    { preHandler: verificador.exigir("atendimento", "criar") },
    async (pedido, resposta) => {
      const { id, anexo } = pedido.params as { id: string; anexo: string };
      if (!UUID.test(id) || !UUID.test(anexo)) return naoEncontrado(resposta);
      const { permissoes } = acessoDo(pedido);
      const gestor = (permissoes.modulos.get("atendimento")?.acoes.aprovar ?? "nada") !== "nada";
      return comRecusa(resposta, async () => {
        const apagou = await naEmpresa(pedido, async (c) =>
          (await buscarChamado(c, [olha(pedido, "ver")], id))
            ? apagarAnexoDoChamado(c, autor(pedido), id, anexo, { gestor })
            : false,
        );
        if (!apagou) return naoEncontrado(resposta);
        await registrar(pedido, "chamado.apagou_anexo", id, { anexoId: anexo });
        return naEmpresa(pedido, (c) => chamadoCompleto(c, [olha(pedido, "ver")], id));
      });
    },
  );

  // O anexo: um link curto do depósito (abre na tela a imagem e o PDF).
  app.get(
    "/atendimento/chamados/:id/anexos/:anexo",
    { preHandler: verificador.exigir("atendimento", "ver") },
    async (pedido, resposta) => {
      const { id, anexo } = pedido.params as { id: string; anexo: string };
      if (!UUID.test(id) || !UUID.test(anexo)) return naoEncontrado(resposta);
      if (!arquivos)
        return resposta.code(503).send({ code: "SEM_ARQUIVOS", message: "Os arquivos não estão ligados." });
      const a = await naEmpresa(pedido, async (c) =>
        (await buscarChamado(c, [olha(pedido, "ver")], id)) ? caminhoDoAnexoDoChamado(c, id, anexo) : null,
      );
      if (!a) return naoEncontrado(resposta);
      return resposta.redirect(arquivos.deposito.linkDeDownload(a.caminho, a.nome, a.tipo, 300).url, 302);
    },
  );

  app.get(
    "/atendimento/configuracao",
    { preHandler: verificador.exigir("atendimento", "ver") },
    async (pedido) => ({ configuracao: await naEmpresa(pedido, configuracaoDoAtendimento) }),
  );

  app.post(
    "/atendimento/configuracao",
    { preHandler: verificador.exigir("atendimento", "aprovar") },
    async (pedido, resposta) => {
      // "aprovar" é do administrador e do gestor da área atendimento (o membro não configura).
      const r = conferir(PedidoDeConfiguracaoDoAtendimento, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      let configuracao: ConfiguracaoDoAtendimento;
      try {
        configuracao = await naEmpresa(pedido, (c) => salvarConfiguracaoDoAtendimento(c, r.valor));
      } catch (erro) {
        if (erro instanceof RecusaDoAtendimento)
          return resposta.code(400).send({ code: "RECUSADO", message: erro.message });
        throw erro;
      }
      const { sessao } = acessoDo(pedido);
      await auditar(
        poolApp,
        {
          empresaId: sessao.empresaId,
          ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
          acao: "atendimento.configurou",
          alvo: { tipo: "empresa", id: sessao.empresaId },
          origem: origemDoPedido(pedido),
          rastreio: pedido.id,
          detalhes: {
            diasParaFechar: configuracao.diasParaFechar,
            agenteDeSuporteId: configuracao.agenteDeSuporteId ?? null,
            pesquisaDoChamado: configuracao.pesquisaDoChamado,
            pesquisaDaEntrega: configuracao.pesquisaDaEntrega,
            pesquisaDaConversa: configuracao.pesquisaDaConversa,
            minutosAntesDaPesquisa: configuracao.minutosAntesDaPesquisa,
            diasEntrePesquisas: configuracao.diasEntrePesquisas,
          },
        },
        pedido.log,
      );
      return { configuracao };
    },
  );
  registrarRotasDasFilas(app, verificador, poolApp);
  registrarRotasDasAcoes(app, verificador, poolApp);
  registrarRotasDaSatisfacao(app, verificador, poolApp);
}
