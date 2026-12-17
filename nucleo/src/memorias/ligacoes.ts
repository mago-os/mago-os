/**
 * As ligações da busca (M12-02, decisão 0121, item 7; ideia do Hindsight): a partir de um contato ou de uma
 * organização, o que já está ligado a ela no banco (a organização ou os contatos dela, os negócios e os chamados
 * abertos e a última conversa), até 5 itens, sem IA e sem banco de grafo. Só o que todos os que olham (quem pediu e o
 * responsável pelo agente) podem ver, pelas mesmas condições das telas de cada módulo.
 */
import { type ItemLigado, LIGADOS_NA_BUSCA } from "@mago-os/contratos";
import type pg from "pg";
import { condicaoDosChamados, quemOlhaChamados } from "../atendimento/servico.ts";
import { condicaoDosContatos, quemOlhaContatos } from "../contatos/servico.ts";
import { condicaoDasConversas, quemOlhaConversas } from "../conversas/servico.ts";
import type { PermissoesNaEmpresa } from "../permissoes/verificar.ts";
import { condicaoDosNegocios, quemOlhaNegocios } from "../vendas/servico.ts";

const NOMES_DAS_SITUACOES: Record<string, string> = {
  aberto: "aberto",
  novo: "novo",
  esperando_cliente: "esperando o cliente",
  esperando_terceiros: "esperando terceiros",
  esperando_equipe: "esperando a equipe",
  aberta: "aberta",
  resolvida: "resolvida",
};

/** Os itens ligados ao contato, na ordem: organização ou contatos, negócios, chamados e a última conversa. */
export async function ligadosDoContato(
  c: pg.PoolClient,
  contatoId: string,
  olham: { pessoaId: string; permissoes: PermissoesNaEmpresa }[],
): Promise<ItemLigado[]> {
  if (olham.length === 0) return [];
  const valores: unknown[] = [contatoId];
  const contatos = condicaoDosContatos(
    olham.map((o) => quemOlhaContatos(o.permissoes, o.pessoaId, "ver")),
    valores,
    "k",
  );
  // Quem não vê o próprio contato não vê nada ligado a ele.
  const base = await c.query<{ tipo: string }>(
    `select k.tipo from contatos k where k.id = $1 and k.empresa_id = empresa_ativa() and ${contatos}`,
    valores,
  );
  const tipo = base.rows[0]?.tipo;
  if (!tipo) return [];
  // O contato e a organização dele (ou a organização e os contatos dela): os ids que valem para negócios e chamados.
  const vizinhos = await c.query<{ id: string; nome: string; tipo: string }>(
    `select k.id, k.nome, k.tipo from contatos_em_organizacoes co
       join contatos k on k.empresa_id = co.empresa_id
        and k.id = case when $2 = 'organizacao' then co.pessoa_id else co.organizacao_id end
      where co.empresa_id = empresa_ativa()
        and (case when $2 = 'organizacao' then co.organizacao_id else co.pessoa_id end) = $1
        and k.situacao <> 'juntado' and ${contatos}
      order by k.nome limit ${LIGADOS_NA_BUSCA}`,
    [...valores, tipo],
  );
  const itens: ItemLigado[] = vizinhos.rows.map((k) => ({
    tipo: k.tipo === "organizacao" ? "organizacao" : "contato",
    id: k.id,
    titulo: k.nome,
    situacao: null,
  }));
  const ids = [contatoId, ...vizinhos.rows.map((k) => k.id)];

  const vNeg: unknown[] = [ids];
  const negocios = await c.query<{ id: string; titulo: string; situacao: string }>(
    `select n.id, n.titulo, n.situacao from negocios n
      where n.empresa_id = empresa_ativa() and n.contato_id = any($1::uuid[]) and n.situacao = 'aberto'
        and ${condicaoDosNegocios(
          olham.map((o) => quemOlhaNegocios(o.permissoes, o.pessoaId, "ver")),
          vNeg,
          "n",
        )}
      order by n.criado_em desc limit ${LIGADOS_NA_BUSCA}`,
    vNeg,
  );
  const vCh: unknown[] = [ids];
  const chamados = await c.query<{ id: string; numero: number; titulo: string; situacao: string }>(
    `select ch.id, ch.numero, ch.titulo, ch.situacao from chamados ch
      where ch.empresa_id = empresa_ativa() and ch.situacao not in ('resolvido', 'fechado')
        and (ch.contato_id = any($1::uuid[]) or ch.organizacao_id = any($1::uuid[]))
        and ${condicaoDosChamados(
          olham.map((o) => quemOlhaChamados(o.permissoes, o.pessoaId, "ver")),
          vCh,
          "ch",
        )}
      order by ch.criado_em desc limit ${LIGADOS_NA_BUSCA}`,
    vCh,
  );
  const vCv: unknown[] = [ids];
  const conversa = await c.query<{ id: string; canal: string; situacao: string }>(
    `select cv.id, cn.nome as canal, cv.situacao from conversas_com_contatos cv
       join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
      where cv.empresa_id = empresa_ativa() and cv.contato_id = any($1::uuid[])
        and ${condicaoDasConversas(
          olham.map((o) => quemOlhaConversas(o.permissoes, o.pessoaId, "ver")),
          vCv,
          "cv",
          "cn",
        )}
      order by coalesce(cv.ultima_mensagem_em, cv.aberta_em) desc limit 1`,
    vCv,
  );
  // Primeiro o que pede ação (negócios e chamados), depois a conversa e as pessoas ou a organização.
  const todos: ItemLigado[] = [
    ...negocios.rows.map((n) => ({
      tipo: "negocio" as const,
      id: n.id,
      titulo: n.titulo,
      situacao: NOMES_DAS_SITUACOES[n.situacao] ?? n.situacao,
    })),
    ...chamados.rows.map((ch) => ({
      tipo: "chamado" as const,
      id: ch.id,
      titulo: `#${ch.numero} ${ch.titulo}`,
      situacao: NOMES_DAS_SITUACOES[ch.situacao] ?? ch.situacao,
    })),
    ...conversa.rows.map((cv) => ({
      tipo: "conversa" as const,
      id: cv.id,
      titulo: `Conversa em ${cv.canal}`,
      situacao: NOMES_DAS_SITUACOES[cv.situacao] ?? cv.situacao,
    })),
    ...itens,
  ];
  return todos.slice(0, LIGADOS_NA_BUSCA);
}
