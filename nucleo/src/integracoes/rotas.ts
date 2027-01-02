/**
 * Rotas das integrações (M13-01, decisão 0152). Todas passam pelo módulo "integracoes": o administrador tem alcance
 * "tudo" (as conexões da empresa e as das pessoas, que ele vê e desliga mas não usa); as outras pessoas, "meus" (só as
 * próprias, pelo Perfil).
 *
 * - Conectar uma conexão da empresa pede o segundo fator recente, como as contas de IA.
 * - O token e a senha só entram: nenhuma resposta, registro ou evento de auditoria os leva.
 * - O retorno do login (`/integracoes/retorno`) só conclui o pedido de quem o abriu, uma vez, em até 10 minutos.
 */
import {
  type ACOES_INTEGRACOES,
  conferir,
  conferirPedidoDeConexao,
  PedidoDeResponsavel,
  type ProvedorDeIntegracao,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { podeFazerAcaoPerigosa } from "../acesso/dois-fatores.ts";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import {
  type CamadaDoProvedor,
  type ConexaoFeita,
  type DadosDaSenha,
  paraProvedorDaTela,
  textoDoErro,
} from "./provedores.ts";
import {
  appDoProvedor,
  buscarConexao,
  ConexaoIndisponivel,
  camadaOuErro,
  desligarConexao,
  ErroDaIntegracao,
  gravarConexao,
  iniciarLogin,
  listarConexoes,
  type OpcoesDasIntegracoes,
  pegarPedidoDoLogin,
  type QuemOlha,
  testarConexao,
  trocarResponsavel,
} from "./servico.ts";

type AcaoDeIntegracao = (typeof ACOES_INTEGRACOES)[number];

export interface OpcoesDasRotasDasIntegracoes extends OpcoesDasIntegracoes {
  verificador: Verificador;
  /** O endereço público do Mago OS, para o retorno do login (https://app.osmago.com). */
  urlPublica: string;
  /** Logo depois de uma conexão por login (ex.: a agenda principal da conta do Google entra sozinha, M13-02). */
  aoConectar?: (empresaId: string, conexaoId: string, provedor: string) => Promise<void>;
}

const enderecoDeRetorno = (urlPublica: string) => `${new URL(urlPublica).origin}/api/integracoes/retorno`;

export function registrarRotasDasIntegracoes(app: FastifyInstance, o: OpcoesDasRotasDasIntegracoes): void {
  const { verificador, poolApp } = o;

  function quem(pedido: FastifyRequest): QuemOlha {
    const { sessao, alcance } = acessoDo(pedido);
    return { pessoaId: sessao.pessoa.id, cuidaDeTodas: alcance === "tudo" };
  }

  function naEmpresa<T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  }

  function registrar(
    pedido: FastifyRequest,
    acao: AcaoDeIntegracao,
    conexaoId: string,
    detalhes: Record<string, unknown> = {},
  ) {
    const { sessao } = acessoDo(pedido);
    return auditar(
      poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao,
        alvo: { tipo: "conexao", id: conexaoId },
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        detalhes,
      },
      pedido.log,
    );
  }

  function segundoFatorRecente(pedido: FastifyRequest): boolean {
    const { sessao } = acessoDo(pedido);
    return podeFazerAcaoPerigosa(sessao.estado.dois, sessao.estado.confirmadoEm, sessao.metodo);
  }

  function responderErro(resposta: FastifyReply, erro: unknown) {
    if (erro instanceof ErroDaIntegracao)
      return resposta.code(erro.status).send({ code: erro.codigo, message: erro.message });
    if (erro instanceof ConexaoIndisponivel)
      return resposta.code(404).send({ code: "CONEXAO_NAO_ENCONTRADA", message: "Conexão não encontrada." });
    throw erro;
  }

  const naoEncontrada = (r: FastifyReply) =>
    r.code(404).send({ code: "CONEXAO_NAO_ENCONTRADA", message: "Conexão não encontrada." });

  app.get(
    "/integracoes/provedores",
    { preHandler: verificador.exigir("integracoes", "ver") },
    async (pedido) => {
      const todas = quem(pedido).cuidaDeTodas;
      const provedores: ProvedorDeIntegracao[] = [...o.provedores.values()]
        .map(paraProvedorDaTela)
        .map((p) => ({ ...p, tipos: todas ? p.tipos : p.tipos.filter((t) => t === "pessoa") }))
        .filter((p) => p.tipos.length > 0);
      return { ligado: o.cofre !== null, provedores };
    },
  );

  app.get(
    "/integracoes/conexoes",
    { preHandler: verificador.exigir("integracoes", "ver") },
    async (pedido) => {
      const so = (pedido.query as { so?: string }).so === "minhas" ? "minhas" : "todas";
      return { conexoes: await naEmpresa(pedido, (c) => listarConexoes(o, c, quem(pedido), so)) };
    },
  );

  /** Conectar: a forma login devolve a página do provedor; a forma senha testa e já devolve a conexão. */
  app.post(
    "/integracoes/conexoes",
    { preHandler: verificador.exigir("integracoes", "criar") },
    async (pedido, resposta) => {
      const r = conferirPedidoDeConexao(pedido.body);
      if (!r.ok) return resposta.code(400).send({ code: "PEDIDO_INVALIDO", problemas: r.problemas });
      const p = r.valor;
      const olha = quem(pedido);
      const { sessao } = acessoDo(pedido);
      try {
        const camada = camadaOuErro(o, p.provedor);
        if (!camada.tipos.includes(p.tipo) || !camada.formas.includes(p.forma))
          throw new ErroDaIntegracao("FORMA_INVALIDA", `${camada.nome} não conecta desse jeito.`);
        if (p.tipo === "empresa") {
          if (!olha.cuidaDeTodas)
            return resposta.code(403).send({
              code: "SEM_PERMISSAO",
              message: "Só quem cuida das integrações da empresa conecta uma conexão da empresa.",
            });
          if (!segundoFatorRecente(pedido))
            return resposta.code(403).send({
              code: "CONFIRMACAO_NECESSARIA",
              message: "Por segurança, confirme com o código do app ou com a passkey antes de conectar.",
            });
        }
        if (p.forma === "login") {
          const irPara = await naEmpresa(pedido, (c) =>
            iniciarLogin(o, c, sessao.empresaId, camada, {
              pessoaId: sessao.pessoa.id,
              tipo: p.tipo,
              retorno: enderecoDeRetorno(o.urlPublica),
            }),
          );
          return { irPara };
        }
        const feita = await conectarComSenha(camada, {
          conta: p.conta ?? "",
          senha: p.senha ?? "",
          ...(p.servidor ? { servidor: p.servidor } : {}),
          ...(p.porta ? { porta: p.porta } : {}),
          ...(p.servidorDeEnvio ? { servidorDeEnvio: p.servidorDeEnvio } : {}),
          ...(p.portaDeEnvio ? { portaDeEnvio: p.portaDeEnvio } : {}),
        });
        const feito = await naEmpresa(pedido, (c) =>
          gravarConexao(o, c, sessao.empresaId, {
            pessoaId: sessao.pessoa.id,
            camada,
            tipo: p.tipo,
            forma: "senha",
            conexaoId: null,
            feita,
          }),
        );
        await registrar(
          pedido,
          feito.reconectou ? "integracao.reconectou" : "integracao.conectou",
          feito.conexaoId,
          {
            provedor: camada.id,
            tipo: p.tipo,
            forma: "senha",
          },
        );
        // M13-06: a caixa de e-mail conectada com senha começa a ser lida (como o login faz no retorno).
        await o
          .aoConectar?.(sessao.empresaId, feito.conexaoId, camada.id)
          .catch((erro: unknown) =>
            pedido.log.warn(
              { provedor: camada.id, erro: textoDoErro(erro) },
              "Integrações: depois de conectar",
            ),
          );
        const conexao = await naEmpresa(pedido, (c) => buscarConexao(o, c, feito.conexaoId, olha));
        return { conexao };
      } catch (erro) {
        return responderErro(resposta, erro);
      }
    },
  );

  /** O provedor devolve a pessoa aqui depois do login. Sempre volta para a tela, com o resultado no endereço. */
  app.get(
    "/integracoes/retorno",
    { preHandler: verificador.exigir("integracoes", "ver") },
    async (pedido, resposta) => {
      const q = pedido.query as { code?: string; state?: string; error?: string };
      const { sessao } = acessoDo(pedido);
      const voltar = (tela: "/integracoes" | "/perfil", parametro: string) =>
        resposta.redirect(`${tela}?${parametro}`, 303);
      if (typeof q.state !== "string" || q.state.length < 20 || q.state.length > 200)
        return voltar("/integracoes", "erro=LOGIN_VENCIDO");
      let aberto: Awaited<ReturnType<typeof pegarPedidoDoLogin>>;
      try {
        aberto = await naEmpresa(pedido, (c) =>
          pegarPedidoDoLogin(o, c, sessao.empresaId, sessao.pessoa.id, q.state as string),
        );
      } catch (erro) {
        if (erro instanceof ErroDaIntegracao) return voltar("/integracoes", `erro=${erro.codigo}`);
        throw erro;
      }
      const tela = aberto.tipo === "pessoa" ? "/perfil" : "/integracoes";
      if (q.error || typeof q.code !== "string" || q.code.length > 2000) return voltar(tela, "erro=RECUSADO");
      const camada = o.provedores.get(aberto.provedor);
      if (!camada?.trocarCodigo) return voltar(tela, "erro=PROVEDOR_DESCONHECIDO");
      let feita: ConexaoFeita;
      try {
        // M13-06: o login pelo app da própria empresa (o app interno do Google Workspace).
        const app = camada.appDaEmpresa
          ? await naEmpresa(pedido, (c) => appDoProvedor(o, c, sessao.empresaId, camada))
          : undefined;
        feita = await camada.trocarCodigo({
          codigo: q.code,
          verificador: aberto.verificador,
          retorno: enderecoDeRetorno(o.urlPublica),
          ...(app ? { app } : {}),
        });
      } catch (erro) {
        pedido.log.warn(
          { provedor: camada.id, erro: textoDoErro(erro) },
          "Integrações: o login não foi aceito",
        );
        return voltar(tela, "erro=LOGIN_RECUSADO");
      }
      try {
        const feito = await naEmpresa(pedido, (c) =>
          gravarConexao(o, c, sessao.empresaId, {
            pessoaId: sessao.pessoa.id,
            camada,
            tipo: aberto.tipo,
            forma: "login",
            conexaoId: aberto.conexao_id,
            feita,
          }),
        );
        await registrar(
          pedido,
          feito.reconectou ? "integracao.reconectou" : "integracao.conectou",
          feito.conexaoId,
          {
            provedor: camada.id,
            tipo: aberto.tipo,
            forma: "login",
          },
        );
        await o
          .aoConectar?.(sessao.empresaId, feito.conexaoId, camada.id)
          .catch((erro: unknown) =>
            pedido.log.warn(
              { provedor: camada.id, erro: textoDoErro(erro) },
              "Integrações: depois de conectar",
            ),
          );
        return voltar(tela, `conexao=${feito.conexaoId}`);
      } catch (erro) {
        // A conta errada ao reconectar: o token novo não fica com a gente.
        await camada.revogar?.(feita.credencial).catch(() => undefined);
        if (erro instanceof ErroDaIntegracao) return voltar(tela, `erro=${erro.codigo}`);
        throw erro;
      }
    },
  );

  app.post(
    "/integracoes/conexoes/:id/testar",
    { preHandler: verificador.exigir("integracoes", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const { sessao } = acessoDo(pedido);
      const atual = await naEmpresa(pedido, (c) => buscarConexao(o, c, id, quem(pedido)));
      if (!atual?.podeMexer) return naoEncontrada(resposta);
      try {
        const estado = await testarConexao(o, sessao.empresaId, id);
        await registrar(pedido, "integracao.testou", id, { provedor: atual.provedor, estado });
        return { conexao: await naEmpresa(pedido, (c) => buscarConexao(o, c, id, quem(pedido))) };
      } catch (erro) {
        return responderErro(resposta, erro);
      }
    },
  );

  /** Reconectar mantém a mesma conexão (o que esperava continua). Na forma senha, a senha nova vem no corpo. */
  app.post(
    "/integracoes/conexoes/:id/reconectar",
    { preHandler: verificador.exigir("integracoes", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const { sessao } = acessoDo(pedido);
      const olha = quem(pedido);
      const atual = await naEmpresa(pedido, (c) => buscarConexao(o, c, id, olha));
      if (!atual?.podeMexer || atual.estado === "parada") return naoEncontrada(resposta);
      try {
        const camada = camadaOuErro(o, atual.provedor);
        if (atual.forma === "login") {
          const irPara = await naEmpresa(pedido, (c) =>
            iniciarLogin(o, c, sessao.empresaId, camada, {
              pessoaId: sessao.pessoa.id,
              tipo: atual.tipo,
              conexaoId: id,
              retorno: enderecoDeRetorno(o.urlPublica),
            }),
          );
          return { irPara };
        }
        const senha = (pedido.body as { senha?: unknown } | undefined)?.senha;
        if (typeof senha !== "string" || senha.length === 0 || senha.length > 500)
          return resposta.code(400).send({ code: "PEDIDO_INVALIDO", message: "Informe a senha nova." });
        const configuracao = await naEmpresa(pedido, (c) =>
          c
            .query<{ configuracao: Partial<Omit<DadosDaSenha, "conta" | "senha">> }>(
              "select configuracao from conexoes where id = $1",
              [id],
            )
            .then((r) => r.rows[0]?.configuracao ?? {}),
        );
        const feita = await conectarComSenha(camada, {
          conta: atual.conta,
          senha,
          ...(configuracao.servidor ? { servidor: configuracao.servidor } : {}),
          ...(configuracao.porta ? { porta: configuracao.porta } : {}),
          ...(configuracao.servidorDeEnvio ? { servidorDeEnvio: configuracao.servidorDeEnvio } : {}),
          ...(configuracao.portaDeEnvio ? { portaDeEnvio: configuracao.portaDeEnvio } : {}),
        });
        await naEmpresa(pedido, (c) =>
          gravarConexao(o, c, sessao.empresaId, {
            pessoaId: sessao.pessoa.id,
            camada,
            tipo: atual.tipo,
            forma: "senha",
            conexaoId: id,
            feita,
          }),
        );
        await registrar(pedido, "integracao.reconectou", id, { provedor: camada.id, forma: "senha" });
        return { conexao: await naEmpresa(pedido, (c) => buscarConexao(o, c, id, olha)) };
      } catch (erro) {
        return responderErro(resposta, erro);
      }
    },
  );

  app.post(
    "/integracoes/conexoes/:id/responsavel",
    { preHandler: verificador.exigir("integracoes", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const r = conferir(PedidoDeResponsavel, pedido.body);
      if (!r.ok) return resposta.code(400).send({ code: "PEDIDO_INVALIDO", problemas: r.problemas });
      const olha = quem(pedido);
      const atual = await naEmpresa(pedido, (c) => buscarConexao(o, c, id, olha));
      if (atual?.tipo !== "empresa" || !atual.podeMexer) return naoEncontrada(resposta);
      const trocou = await naEmpresa(pedido, (c) => trocarResponsavel(c, id, r.valor.pessoaId));
      if (!trocou)
        return resposta
          .code(400)
          .send({ code: "PESSOA_INVALIDA", message: "Escolha uma pessoa ativa na empresa." });
      await registrar(pedido, "integracao.trocou_responsavel", id, { pessoaId: r.valor.pessoaId });
      return { conexao: await naEmpresa(pedido, (c) => buscarConexao(o, c, id, olha)) };
    },
  );

  /** Desligar: o segredo sai na hora e, quando o provedor permite, a autorização é cancelada lá também. */
  app.delete(
    "/integracoes/conexoes/:id",
    { preHandler: verificador.exigir("integracoes", "excluir") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const { sessao } = acessoDo(pedido);
      const atual = await naEmpresa(pedido, (c) => buscarConexao(o, c, id, quem(pedido)));
      if (!atual?.podeDesligar) return naoEncontrada(resposta);
      try {
        const feito = await naEmpresa(pedido, (c) =>
          desligarConexao(o, c, sessao.empresaId, id, sessao.pessoa.id),
        );
        if (!feito) return naoEncontrada(resposta);
        const cancelou = await feito.cancelar();
        await registrar(pedido, "integracao.desligou", id, {
          provedor: feito.provedor,
          cancelouNoProvedor: cancelou,
        });
        const camada: CamadaDoProvedor | undefined = o.provedores.get(feito.provedor);
        return {
          ok: true,
          cancelouNoProvedor: cancelou,
          linkParaTirarOAcesso: cancelou ? null : (camada?.linkParaTirarOAcesso ?? null),
        };
      } catch (erro) {
        return responderErro(resposta, erro);
      }
    },
  );
}

async function conectarComSenha(camada: CamadaDoProvedor, d: DadosDaSenha): Promise<ConexaoFeita> {
  if (!camada.conectarComSenha)
    throw new ErroDaIntegracao("FORMA_INVALIDA", `${camada.nome} não conecta com senha.`);
  try {
    return await camada.conectarComSenha(d);
  } catch (erro) {
    throw new ErroDaIntegracao("CONEXAO_RECUSADA", `${camada.nome} não aceitou: ${textoDoErro(erro)}`, 422);
  }
}
