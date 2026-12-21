/**
 * Rotas das etiquetas da empresa (decisão 0137). A etiqueta é de vários módulos: vê a lista quem vê algum deles,
 * cria quem edita algum, e só o administrador renomeia, troca a cor, junta e apaga.
 */
import {
  conferir,
  PedidoDeEtiqueta,
  PedidoDeJuntarEtiquetas,
  PedidoDeMudarEtiqueta,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import {
  criarEtiqueta,
  excluirEtiqueta,
  juntarEtiquetas,
  listarEtiquetas,
  mudarEtiqueta,
  usoDasEtiquetas,
} from "./servico.ts";

/** Os módulos que usam etiqueta (decisão 0137). */
export const MODULOS_COM_ETIQUETAS = ["tarefas", "contatos", "vendas", "catalogo", "conhecimento"];

const invalido = (resposta: FastifyReply, problemas: unknown) =>
  resposta.code(400).send({ code: "PEDIDO_INVALIDO", problemas });

const SO_O_ADMINISTRADOR = {
  code: "SEM_PERMISSAO",
  message: "Só o administrador renomeia, junta ou apaga etiquetas.",
};
const NAO_ENCONTRADA = { code: "ETIQUETA_NAO_ENCONTRADA", message: "Etiqueta não encontrada." };
const REPETIDA = { code: "ETIQUETA_REPETIDA", message: "Já existe uma etiqueta com esse nome." };

export function registrarRotasDasEtiquetas(
  app: FastifyInstance,
  verificador: Verificador,
  poolApp: pg.Pool,
): void {
  function naEmpresa<T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  }

  const ehAdministrador = (pedido: FastifyRequest) => acessoDo(pedido).permissoes.perfil === "administrador";

  async function registrar(
    pedido: FastifyRequest,
    acao: string,
    id: string,
    detalhes: Record<string, unknown>,
  ) {
    const { sessao } = acessoDo(pedido);
    await auditar(
      poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao,
        alvo: { tipo: "etiqueta", id },
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        detalhes,
      },
      pedido.log,
    );
  }

  app.get(
    "/etiquetas",
    { preHandler: verificador.exigirEmAlgum(MODULOS_COM_ETIQUETAS, "ver") },
    async (pedido) => naEmpresa(pedido, async (c) => ({ etiquetas: await listarEtiquetas(c) })),
  );

  /** A página Etiquetas: cada etiqueta e onde ela é usada (só o administrador). */
  app.get(
    "/etiquetas/uso",
    { preHandler: verificador.exigirEmAlgum(MODULOS_COM_ETIQUETAS, "ver") },
    async (pedido, resposta) => {
      if (!ehAdministrador(pedido)) return resposta.code(403).send(SO_O_ADMINISTRADOR);
      return naEmpresa(pedido, async (c) => {
        const usos = await usoDasEtiquetas(c);
        const etiquetas = await listarEtiquetas(c);
        return { etiquetas: etiquetas.map((etiqueta) => ({ etiqueta, uso: usos.get(etiqueta.id) })) };
      });
    },
  );

  app.post(
    "/etiquetas",
    { preHandler: verificador.exigirEmAlgum(MODULOS_COM_ETIQUETAS, "editar") },
    async (pedido, resposta) => {
      const r = conferir(PedidoDeEtiqueta, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const etiqueta = await naEmpresa(pedido, (c) => criarEtiqueta(c, r.valor.nome, r.valor.cor));
      if (!etiqueta) return resposta.code(409).send(REPETIDA);
      await registrar(pedido, "etiqueta.criou", etiqueta.id, {});
      return resposta.code(201).send(etiqueta);
    },
  );

  app.post(
    "/etiquetas/:id",
    { preHandler: verificador.exigirEmAlgum(MODULOS_COM_ETIQUETAS, "editar") },
    async (pedido, resposta) => {
      if (!ehAdministrador(pedido)) return resposta.code(403).send(SO_O_ADMINISTRADOR);
      const { id } = pedido.params as { id: string };
      const r = conferir(PedidoDeMudarEtiqueta, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const feito = await naEmpresa(pedido, (c) => mudarEtiqueta(c, id, r.valor));
      if (feito.tipo === "repetida") return resposta.code(409).send(REPETIDA);
      if (feito.tipo !== "ok") return resposta.code(404).send(NAO_ENCONTRADA);
      await registrar(pedido, "etiqueta.mudou", id, {
        antes: { nome: feito.antes.nome, cor: feito.antes.cor },
        depois: { nome: feito.depois.nome, cor: feito.depois.cor },
      });
      return feito.depois;
    },
  );

  app.post(
    "/etiquetas/:id/juntar",
    { preHandler: verificador.exigirEmAlgum(MODULOS_COM_ETIQUETAS, "editar") },
    async (pedido, resposta) => {
      if (!ehAdministrador(pedido)) return resposta.code(403).send(SO_O_ADMINISTRADOR);
      const { id } = pedido.params as { id: string };
      const r = conferir(PedidoDeJuntarEtiquetas, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const feito = await naEmpresa(pedido, (c) => juntarEtiquetas(c, id, r.valor.ficaCom));
      if (feito.tipo === "mesma") {
        return resposta
          .code(400)
          .send({ code: "PEDIDO_INVALIDO", message: "Escolha outra etiqueta para juntar." });
      }
      if (feito.tipo !== "ok") return resposta.code(404).send(NAO_ENCONTRADA);
      await registrar(pedido, "etiqueta.juntou", feito.para.id, {
        apagada: { id: feito.de.id, nome: feito.de.nome },
        ficou: { id: feito.para.id, nome: feito.para.nome },
      });
      return feito.para;
    },
  );

  app.delete(
    "/etiquetas/:id",
    { preHandler: verificador.exigirEmAlgum(MODULOS_COM_ETIQUETAS, "editar") },
    async (pedido, resposta) => {
      if (!ehAdministrador(pedido)) return resposta.code(403).send(SO_O_ADMINISTRADOR);
      const { id } = pedido.params as { id: string };
      const { sessao } = acessoDo(pedido);
      const feito = await naEmpresa(pedido, (c) => excluirEtiqueta(c, id, sessao.pessoa.id));
      if (!feito) return resposta.code(404).send(NAO_ENCONTRADA);
      await registrar(pedido, "etiqueta.excluiu", id, { nome: feito.etiqueta.nome, uso: feito.uso });
      return { ok: true };
    },
  );
}
