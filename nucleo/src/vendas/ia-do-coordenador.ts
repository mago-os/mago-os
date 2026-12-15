/**
 * As sugestões de vendas pela IA do coordenador da empresa: "Sugerir critérios" (M9-12, decisão 0079) e "Criar
 * cadência com IA" (M9-15, decisão 0082). A resposta só aparece na tela para a pessoa revisar; nada é salvo aqui. Usa
 * a conta de IA e os tetos de gasto do coordenador, e o consumo entra no gasto dele. Vale qualquer conta do
 * coordenador, plano de assinatura ou chave de API (decisão 0117).
 */
import type pg from "pg";
import type { RodarClaudeCode } from "../contas-de-ia/claude-code.ts";
import type { Cofre } from "../contas-de-ia/cofre.ts";
import { ErroDoModelo, type Modelos } from "../contas-de-ia/conversa.ts";
import { pedirComFerramenta } from "../contas-de-ia/pedido-com-ferramenta.ts";
import { buscarConta, chaveCifradaDaConta, modelosDoAgente } from "../contas-de-ia/servico.ts";
import { conferirTetos, registrarConsumo } from "../custos/servico.ts";
import { comEmpresa, comPessoa } from "../empresa.ts";
import { RecusaDeVendas } from "./recusa.ts";
import { buscarPerfil, perfilComoInstrucao } from "./sdr.ts";

export interface OpcoesDaSugestao {
  poolApp: pg.Pool;
  cofre: Cofre | null;
  modelos: Modelos;
  /** O plano de assinatura da Anthropic roda pelo Claude Code (sem ele, essa conta não serve). */
  claudeCode?: RodarClaudeCode | null;
}

/** O que a empresa já tem e toda sugestão usa: o perfil de cliente ideal e o catálogo ativo. */
export interface DadosDaEmpresa {
  perfilDeClienteIdeal: string;
  catalogo: string[];
}

export interface PedidoAoCoordenador {
  sistema: string;
  ferramenta: { nome: string; descricao: string; entrada: Record<string, unknown> };
  /** O texto com os dados que a IA usa. */
  texto: string;
  maximoDeTokens: number;
}

/**
 * Pede a sugestão à IA do coordenador e devolve a entrada da ferramenta que ela chamou (ou nada). `carregar` lê, com
 * a permissão da pessoa, o que a sugestão precisa (e recusa o que não achar); `montar` escreve o pedido.
 */
export async function sugerirPeloCoordenador<T>(
  o: OpcoesDaSugestao,
  empresaId: string,
  pessoaId: string,
  carregar: (c: pg.PoolClient) => Promise<T>,
  montar: (carregado: T, empresa: DadosDaEmpresa) => PedidoAoCoordenador,
): Promise<unknown> {
  if (!o.cofre) throw new RecusaDeVendas("As contas de IA não estão ligadas neste ambiente.");
  const cofre = o.cofre;
  // O pedido é de uma pessoa (quem aprova vendas); o consumo de IA, depois, é registro do sistema.
  const preparo = await comPessoa(o.poolApp, pessoaId, empresaId, async (c) => {
    const carregado = await carregar(c);
    const a = await c.query<{ id: string; nome: string; responsavel_id: string }>(
      `select id, nome, responsavel_id from agentes where empresa_id = empresa_ativa() and papel = 'coordenador'
          and situacao = 'ativo' order by criado_em limit 1`,
    );
    const coordenador = a.rows[0];
    if (!coordenador)
      throw new RecusaDeVendas("Para sugerir, a empresa precisa de um coordenador ligado (em Agentes).");
    const modelos = await modelosDoAgente(c, coordenador.id);
    if (!modelos)
      throw new RecusaDeVendas("O coordenador ainda não tem um modelo de IA escolhido (em Agentes).");
    const tetos = await conferirTetos(
      c,
      { id: coordenador.id, nome: coordenador.nome, responsavelId: coordenador.responsavel_id },
      {
        principal: modelos.principal.contaId,
        reserva: modelos.reserva?.contaId ?? null,
      },
    );
    if (tetos.parar !== null) throw new RecusaDeVendas(`Não deu para sugerir agora: ${tetos.parar}`);
    const m = tetos.usarReserva && modelos.reserva ? modelos.reserva : modelos.principal;
    const conta = await buscarConta(c, m.contaId);
    const cifrada = await chaveCifradaDaConta(c, m.contaId);
    if (!conta || !cifrada) throw new RecusaDeVendas("A conta de IA do coordenador não existe mais.");
    const catalogo = await c.query<{ nome: string; tipo: string }>(
      "select nome, tipo from itens_do_catalogo where empresa_id = empresa_ativa() and situacao = 'ativo' order by nome limit 30",
    );
    return {
      carregado,
      coordenador,
      m,
      conta,
      cifrada,
      chave: await cofre.abrirChaveDeIa(c, empresaId, m.contaId, cifrada),
      empresa: {
        perfilDeClienteIdeal: perfilComoInstrucao(await buscarPerfil(c)) || "(ainda não preenchido)",
        catalogo: catalogo.rows.map((x) => `${x.nome} (${x.tipo})`),
      },
    };
  });
  const pedido = montar(preparo.carregado, preparo.empresa);
  let resposta: Awaited<ReturnType<typeof pedirComFerramenta>>;
  try {
    resposta = await pedirComFerramenta(
      { modelos: o.modelos, claudeCode: o.claudeCode ?? null },
      {
        provedor: preparo.conta.provedor,
        credencial: preparo.conta.credencial,
        endereco: preparo.conta.endereco,
        chave: preparo.chave,
      },
      { poolApp: o.poolApp, empresaId, cofre, contaId: preparo.m.contaId, cifrada: preparo.cifrada },
      {
        modelo: preparo.m.modelo,
        sistema: pedido.sistema,
        texto: pedido.texto,
        ferramenta: pedido.ferramenta,
        maximoDeTokens: pedido.maximoDeTokens,
      },
    );
  } catch (erro) {
    if (erro instanceof ErroDoModelo) throw new RecusaDeVendas(`Não deu para sugerir agora: ${erro.message}`);
    throw erro;
  }
  await comEmpresa(o.poolApp, empresaId, (c) =>
    registrarConsumo(c, {
      execucaoId: null,
      agenteId: preparo.coordenador.id,
      contaId: preparo.m.contaId,
      modelo: preparo.m.modelo,
      tokens: resposta.tokens,
    }),
  );
  return resposta.entrada;
}
