/**
 * Rotas da conta de pagamentos e dos avisos do gateway (M10-04, decisão 0087).
 *
 * - ver (com "ver dados sensíveis"): a conta de cada gateway e os últimos avisos recebidos.
 * - aprovar (com "ver dados sensíveis" e o segundo fator): ligar, trocar a chave, testar, mudar as notificações e
 *   desligar. Ligar testa a chave e cadastra o endereço dos avisos no gateway, com um token novo.
 * - Pública: POST /publico/pagamentos/:gateway/:conta, os avisos do gateway, com o token no cabeçalho.
 * A chave nunca volta, nem na auditoria (só gateway e ambiente).
 */
import {
  conferir,
  GATEWAYS_DE_PAGAMENTO,
  type GatewayDePagamento,
  PedidoDeContaDePagamentos,
  PedidoDeMudarContaDePagamentos,
  type Problema,
  type TesteDaContaDePagamentos,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { temSegundoFator } from "../acesso/dois-fatores.ts";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import type { Cofre } from "../contas-de-ia/cofre.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import { CABECALHO_DO_TOKEN_DO_ASAAS, ErroDoGateway } from "./asaas.ts";
import { processarAvisoDePagamento } from "./baixa-automatica.ts";
import {
  abrirChave,
  buscarContaDePagamentos,
  conectoresDeVerdade,
  desligarConta,
  enderecoDosAvisos,
  type FabricaDeConectores,
  gerarTokenDosAvisos,
  gravarContaDePagamentos,
  LEITORES_DE_AVISO,
  listarAvisosRecebidos,
  listarContasDePagamentos,
  marcarFalha,
  mudarNotificacoes,
  novoIdDeConta,
  receberAviso,
} from "./pagamentos.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** O cabeçalho do token dos avisos, por gateway. */
const CABECALHO_DO_TOKEN: Record<GatewayDePagamento, string> = { asaas: CABECALHO_DO_TOKEN_DO_ASAAS };

export interface OpcoesDosPagamentos {
  verificador: Verificador;
  poolApp: pg.Pool;
  /** Sem o cofre, a conta não liga (a chave não teria onde ficar). */
  cofre: Cofre | null;
  /** Endereço público do site (o gateway manda os avisos para ele). */
  urlPublica: string;
  /** Nos testes: o gateway falso. */
  conectores?: FabricaDeConectores;
}

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

const naoEncontrada = (resposta: FastifyReply) =>
  resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Essa conta de pagamentos não existe." });

export function registrarRotasDosPagamentos(app: FastifyInstance, o: OpcoesDosPagamentos): void {
  const { verificador, poolApp, cofre, urlPublica } = o;
  const conectores = o.conectores ?? conectoresDeVerdade;
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  const registrar = (pedido: FastifyRequest, acao: string, id: string, detalhes: Record<string, unknown>) => {
    const { sessao } = acessoDo(pedido);
    return auditar(
      poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao,
        alvo: { tipo: "conta_de_pagamentos", id },
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        detalhes,
      },
      pedido.log,
    );
  };
  const semSensiveis = (pedido: FastifyRequest, resposta: FastifyReply) => {
    if (acessoDo(pedido).permissoes.modulos.get("financeiro")?.verSensiveis === true) return false;
    resposta.code(403).send({
      code: "SEM_PERMISSAO",
      message: "Os pagamentos só para quem pode ver os dados sensíveis do financeiro.",
    });
    return true;
  };
  const semSegundoFator = (pedido: FastifyRequest, resposta: FastifyReply) => {
    if (temSegundoFator(acessoDo(pedido).sessao.estado.dois)) return false;
    resposta.code(403).send({
      code: "SEGUNDO_FATOR_NECESSARIO",
      message: "Para configurar os pagamentos, ligue a verificação em duas etapas na sua conta.",
    });
    return true;
  };
  const semCofre = (resposta: FastifyReply) => {
    if (cofre) return false;
    resposta.code(503).send({
      code: "INDISPONIVEL",
      message: "Os pagamentos ainda não estão disponíveis neste servidor (falta o cofre das chaves).",
    });
    return true;
  };
  /** Erro do gateway vira 400 com a mensagem simples dele. */
  const comGateway = async (resposta: FastifyReply, trabalho: () => Promise<unknown>) => {
    try {
      return await trabalho();
    } catch (erro) {
      if (erro instanceof ErroDoGateway)
        return resposta.code(400).send({ code: "GATEWAY", message: erro.message });
      throw erro;
    }
  };
  const ver = { preHandler: verificador.exigir("financeiro", "ver") };
  const configurar = { preHandler: verificador.exigir("financeiro", "aprovar") };
  const podeConfigurar = (pedido: FastifyRequest, resposta: FastifyReply) =>
    !semSensiveis(pedido, resposta) && !semSegundoFator(pedido, resposta) && !semCofre(resposta);

  app.get("/financeiro/pagamentos", ver, async (pedido, resposta) => {
    if (semSensiveis(pedido, resposta)) return resposta;
    return naEmpresa(pedido, async (c) => {
      const contas = await listarContasDePagamentos(c, urlPublica);
      return {
        contas: contas.map((x) => x.conta),
        avisos: contas[0] ? await listarAvisosRecebidos(c, contas[0].conta.id) : [],
      };
    });
  });

  // Ligar (ou trocar a chave): testa a chave, cadastra o endereço dos avisos com um token novo e só então grava. O
  // cadastro antigo sai do gateway depois (com a chave antiga, que pode ser de outra conta do gateway).
  app.post("/financeiro/pagamentos", configurar, async (pedido, resposta) => {
    if (!podeConfigurar(pedido, resposta)) return resposta;
    const r = conferir(PedidoDeContaDePagamentos, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const p = r.valor;
    const { sessao } = acessoDo(pedido);
    const empresaId = sessao.empresaId;
    const cofreAberto = cofre as Cofre;
    return comGateway(resposta, async () => {
      const antes = await naEmpresa(pedido, async (c) => {
        const atual = await buscarContaDePagamentos(c, urlPublica, { gateway: p.gateway });
        return {
          atual,
          id: atual?.conta.id ?? (await novoIdDeConta(c)),
          chaveAntiga: atual?.avisosNoGatewayId ? await abrirChave(c, cofreAberto, empresaId, atual) : null,
        };
      });
      const conector = conectores(p.gateway, p.ambiente, p.chave);
      const { saldoCentavos } = await conector.conferirConexao();
      const token = gerarTokenDosAvisos();
      const cadastro = await conector.cadastrarAvisos(
        enderecoDosAvisos(urlPublica, p.gateway, antes.id),
        token,
        sessao.pessoa.email,
      );
      try {
        await naEmpresa(pedido, (c) =>
          gravarContaDePagamentos(c, cofreAberto, empresaId, {
            id: antes.id,
            gateway: p.gateway,
            ambiente: p.ambiente,
            chave: p.chave,
            token,
            avisosNoGatewayId: cadastro.id,
            notificacoesDoGateway:
              p.notificacoesDoGateway ?? antes.atual?.conta.notificacoesDoGateway ?? false,
            pessoaId: sessao.pessoa.id,
          }),
        );
      } catch (erro) {
        await conector.descadastrarAvisos(cadastro.id).catch(() => undefined);
        throw erro;
      }
      if (antes.atual?.avisosNoGatewayId && antes.chaveAntiga)
        await conectores(p.gateway, antes.atual.conta.ambiente, antes.chaveAntiga)
          .descadastrarAvisos(antes.atual.avisosNoGatewayId)
          .catch((erro) =>
            pedido.log.warn({ erro }, "Pagamentos: o cadastro antigo dos avisos não saiu do gateway"),
          );
      const conta = await naEmpresa(pedido, (c) => buscarContaDePagamentos(c, urlPublica, { id: antes.id }));
      await registrar(
        pedido,
        antes.atual ? "financeiro.trocou_chave_de_pagamentos" : "financeiro.ligou_pagamentos",
        antes.id,
        {
          gateway: p.gateway,
          ambiente: p.ambiente,
        },
      );
      const teste: TesteDaContaDePagamentos = { ok: true, saldoCentavos, mensagem: "A chave funcionou." };
      return resposta.code(antes.atual ? 200 : 201).send({ conta: conta?.conta, teste });
    });
  });

  app.post("/financeiro/pagamentos/:id", configurar, async (pedido, resposta) => {
    if (!podeConfigurar(pedido, resposta)) return resposta;
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrada(resposta);
    const r = conferir(PedidoDeMudarContaDePagamentos, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const conta = await naEmpresa(pedido, async (c) =>
      (await mudarNotificacoes(c, id, r.valor.notificacoesDoGateway))
        ? buscarContaDePagamentos(c, urlPublica, { id })
        : null,
    );
    if (!conta) return naoEncontrada(resposta);
    await registrar(pedido, "financeiro.mudou_pagamentos", id, {
      notificacoesDoGateway: r.valor.notificacoesDoGateway,
    });
    return { conta: conta.conta };
  });

  // Testar: abre a chave e pergunta o saldo ao gateway. A falha fica marcada na conta (e some quando volta).
  app.post("/financeiro/pagamentos/:id/testar", configurar, async (pedido, resposta) => {
    if (!podeConfigurar(pedido, resposta)) return resposta;
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrada(resposta);
    const { sessao } = acessoDo(pedido);
    const achada = await naEmpresa(pedido, async (c) => {
      const conta = await buscarContaDePagamentos(c, urlPublica, { id });
      if (!conta || conta.conta.situacao === "desligada") return null;
      return { conta, chave: await abrirChave(c, cofre as Cofre, sessao.empresaId, conta) };
    });
    if (!achada) return naoEncontrada(resposta);
    let teste: TesteDaContaDePagamentos;
    try {
      const { saldoCentavos } = await conectores(
        achada.conta.conta.gateway,
        achada.conta.conta.ambiente,
        achada.chave,
      ).conferirConexao();
      teste = { ok: true, saldoCentavos, mensagem: "A chave funcionou." };
    } catch (erro) {
      if (!(erro instanceof ErroDoGateway)) throw erro;
      teste = { ok: false, saldoCentavos: null, mensagem: erro.message };
    }
    const conta = await naEmpresa(pedido, async (c) => {
      await marcarFalha(c, id, teste.ok ? null : teste.mensagem);
      return buscarContaDePagamentos(c, urlPublica, { id });
    });
    return { conta: conta?.conta, teste };
  });

  // Desligar: tira o endereço dos avisos do gateway (se der) e para de receber.
  app.post("/financeiro/pagamentos/:id/desligar", configurar, async (pedido, resposta) => {
    if (!podeConfigurar(pedido, resposta)) return resposta;
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrada(resposta);
    const { sessao } = acessoDo(pedido);
    const achada = await naEmpresa(pedido, async (c) => {
      const conta = await buscarContaDePagamentos(c, urlPublica, { id });
      if (!conta || conta.conta.situacao === "desligada") return null;
      return {
        conta,
        chave: conta.avisosNoGatewayId ? await abrirChave(c, cofre as Cofre, sessao.empresaId, conta) : null,
      };
    });
    if (!achada) return naoEncontrada(resposta);
    if (achada.conta.avisosNoGatewayId && achada.chave)
      await conectores(achada.conta.conta.gateway, achada.conta.conta.ambiente, achada.chave)
        .descadastrarAvisos(achada.conta.avisosNoGatewayId)
        .catch((erro) => pedido.log.warn({ erro }, "Pagamentos: o cadastro dos avisos não saiu do gateway"));
    const conta = await naEmpresa(pedido, async (c) => {
      await desligarConta(c, id);
      return buscarContaDePagamentos(c, urlPublica, { id });
    });
    await registrar(pedido, "financeiro.desligou_pagamentos", id, { gateway: achada.conta.conta.gateway });
    return { conta: conta?.conta };
  });

  // Pública: os avisos do gateway. Sem a conta ou com o token errado, nada é guardado nem dito sobre a conta.
  app.post("/publico/pagamentos/:gateway/:conta", { bodyLimit: 256 * 1024 }, async (pedido, resposta) => {
    const { gateway, conta } = pedido.params as { gateway: string; conta: string };
    if (!(GATEWAYS_DE_PAGAMENTO as readonly string[]).includes(gateway) || !UUID.test(conta))
      return resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Endereço desconhecido." });
    const g = gateway as GatewayDePagamento;
    const cabecalho = pedido.headers[CABECALHO_DO_TOKEN[g]];
    const token = typeof cabecalho === "string" ? cabecalho : null;
    const r = await receberAviso(poolApp, g, conta, token, pedido.body);
    switch (r.tipo) {
      case "sem_conta":
        return resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Endereço desconhecido." });
      case "token_errado":
        pedido.log.warn(
          { evento: "pagamentos.token_errado", gateway: g, contaId: conta },
          "Aviso com token errado",
        );
        return resposta.code(401).send({ code: "NAO_AUTORIZADO", message: "Token inválido." });
      case "invalido":
        return resposta.code(400).send({ code: "PEDIDO_INVALIDO", message: "Aviso sem id ou sem evento." });
      case "guardado": {
        // A baixa automática (só o que ainda está "recebido": o repetido já processado não volta).
        const processado = await processarAvisoDePagamento(
          poolApp,
          r.empresaId,
          r.avisoId,
          LEITORES_DE_AVISO[g],
          pedido.log,
        );
        return { recebido: true, repetido: r.repetido, processado };
      }
    }
  });
}
