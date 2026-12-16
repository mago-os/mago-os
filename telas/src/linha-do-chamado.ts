/**
 * A linha do tempo do chamado em palavras (M11-03): quem fez e o quê, sem mostrar ids. Os nomes das pessoas, das
 * categorias e das filas vêm de quem chama (a ficha já tem as listas); o que não tiver nome aparece de forma genérica.
 */
import {
  type AcontecimentoDoChamado,
  NOMES_DAS_PRIORIDADES_DO_CHAMADO,
  NOMES_DAS_SITUACOES_DO_CHAMADO,
  type PrioridadeDoChamado,
  type SituacaoDoChamado,
} from "@mago-os/contratos";

export function nomeDoAutor(a: AcontecimentoDoChamado): string {
  return a.autor.tipo === "sistema" ? "Mago OS" : a.autor.nome;
}

const NOMES_DOS_CAMPOS: Record<string, string> = {
  titulo: "o título",
  descricao: "a descrição",
  organizacaoId: "a organização",
  prioridade: "a prioridade",
  categoriaId: "a categoria",
  filaId: "a fila",
  naFila: "a fila",
  situacao: "a situação",
  responsavelPessoaId: "o responsável",
  agenteId: "o agente",
  negocioId: "o negócio ligado",
  projetoId: "o projeto ligado",
  contratoId: "o contrato ligado",
  lancamentoId: "a conta ligada",
};

const CANAIS: Record<string, string> = {
  conversa: "pela conversa",
  email: "por e-mail",
  portal: "no portal",
};

/** Como a resposta saiu: pendente, enviada, entregue, lida ou falhou (da conversa ou do e-mail). */
export function entregaDaResposta(
  detalhes: Record<string, unknown>,
): { texto: string; falhou: boolean } | null {
  const entrega = typeof detalhes.entrega === "string" ? detalhes.entrega : null;
  if (!entrega) return null;
  const nomes: Record<string, string> = {
    pendente: "Saindo",
    enviada: "Enviada",
    enviado: "Enviado",
    entregue: "Entregue",
    lida: "Lida",
    falhou: "Não saiu",
  };
  const motivo = typeof detalhes.motivo === "string" && detalhes.motivo ? `: ${detalhes.motivo}` : "";
  return {
    texto: `${nomes[entrega] ?? entrega}${entrega === "falhou" ? motivo : ""}`,
    falhou: entrega === "falhou",
  };
}

const numero = (x: unknown) => (typeof x === "number" ? `Nº ${x}` : "outro chamado");

/** "a, b e c". */
function emLista(partes: string[]): string {
  return partes.length <= 1 ? (partes[0] ?? "") : `${partes.slice(0, -1).join(", ")} e ${partes.at(-1)}`;
}

/** "mudou a situação para Resolvido e a prioridade para Alta e pegou o chamado da fila". */
function textoDasMudancas(
  detalhes: Record<string, unknown>,
  nomes: (campo: string, valor: unknown) => string | null,
): string {
  const campos = Array.isArray(detalhes.campos) ? [...new Set(detalhes.campos as string[])] : [];
  const mudancas = (detalhes.mudancas ?? {}) as Record<string, { para?: unknown }>;
  const mudou: string[] = [];
  const outras: string[] = [];
  for (const campo of campos) {
    const nomeDoCampo = NOMES_DOS_CAMPOS[campo] ?? campo;
    const para = mudancas[campo]?.para;
    if (campo === "naFila") {
      outras.push(para ? "pôs o chamado na fila" : "pegou o chamado da fila");
      continue;
    }
    if (para === null) {
      outras.push(`tirou ${nomeDoCampo}`);
      continue;
    }
    const nome =
      campo === "situacao" && typeof para === "string"
        ? (NOMES_DAS_SITUACOES_DO_CHAMADO[para as SituacaoDoChamado] ?? null)
        : campo === "prioridade" && typeof para === "string"
          ? (NOMES_DAS_PRIORIDADES_DO_CHAMADO[para as PrioridadeDoChamado] ?? null)
          : para === undefined
            ? null
            : nomes(campo, para);
    mudou.push(nome ? `${nomeDoCampo} para ${nome}` : nomeDoCampo);
  }
  const frases = [...(mudou.length ? [`mudou ${emLista(mudou)}`] : []), ...outras];
  return frases.length ? emLista(frases) : "mudou o chamado";
}

/**
 * O que aconteceu, sem o nome de quem fez (a tela põe o nome antes). `nomes` traduz o id de uma pessoa, categoria ou
 * fila para o nome; nulo quando não sabe.
 */
export function textoDoAcontecimento(
  a: AcontecimentoDoChamado,
  nomes: (campo: string, valor: unknown) => string | null = () => null,
): string {
  const d = a.detalhes;
  switch (a.tipo) {
    case "criou":
      if (typeof d.chamadoAnteriorId === "string") return "abriu o chamado (o anterior estava fechado)";
      return d.origem === "conversa" ? "abriu o chamado a partir da conversa" : "abriu o chamado";
    case "resposta": {
      // A resposta dada pela caixa de conversas (M11-04) entra no chamado sozinha.
      if (d.pelaCaixa === true) return "respondeu ao cliente pela caixa de conversas";
      const canal = typeof d.canal === "string" ? CANAIS[d.canal] : null;
      const texto = canal ? `respondeu ao cliente ${canal}` : "respondeu ao cliente";
      // A resposta sugerida pelo agente e enviada por uma pessoa (M11-05).
      return typeof d.sugestaoId === "string" ? `${texto}, com a sugestão do agente` : texto;
    }
    case "nota":
      return "escreveu uma nota interna";
    case "mensagem_do_cliente":
      return "escreveu";
    case "mudou":
      return textoDasMudancas(d, nomes);
    case "reabriu":
      return "reabriu o chamado";
    case "ligou":
      return "ligou uma conversa ao chamado";
    case "desligou":
      return "desligou uma conversa do chamado";
    case "fechou_sozinho":
      return "fechou o chamado, sem resposta do cliente nos dias combinados";
    case "anexou":
      return "anexou um arquivo";
    case "apagou_anexo":
      return "apagou um arquivo";
    case "juntou": {
      const chamados = Array.isArray(d.chamados) ? (d.chamados as { numero?: number }[]) : [];
      return chamados.length === 1
        ? `juntou o chamado ${numero(chamados[0]?.numero)} a este`
        : `juntou ${chamados.length} chamados a este (${chamados.map((x) => numero(x.numero)).join(", ")})`;
    }
    case "foi_juntado":
      return `juntou este chamado ao ${numero(d.numero)}`;
    case "dividiu":
      return `dividiu o chamado: nasceu o ${numero(d.numero)}`;
    case "veio_de":
      return `criou este chamado dividindo o ${numero(d.numero)}`;
    case "criou_tarefa":
      return typeof d.titulo === "string" ? `criou a tarefa "${d.titulo}"` : "criou uma tarefa";
    default:
      return "mudou o chamado";
  }
}
