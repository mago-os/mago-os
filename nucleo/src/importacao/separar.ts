/**
 * Importar um agente (M12-13, decisão 0131): tirar os segredos e separar as peças, sem IA e sem banco. O destino de
 * cada peça sai do nome e do lugar do arquivo; a pessoa troca na revisão.
 */
import {
  type ArquivoParaAnalisar,
  CARACTERES_DA_SKILL,
  CARACTERES_MAXIMOS_DA_MEMORIA,
  CARACTERES_MAXIMOS_DA_RESPOSTA,
  CARACTERES_MAXIMOS_DO_PEDIDO,
  type PecaDaImportacao,
  type PedidoDeAnaliseDaImportacao,
  type SegredoTirado,
} from "@mago-os/contratos";
import { filtrarSensiveis } from "../memorias/filtro.ts";

export const MARCA_DO_SEGREDO = "[segredo removido]";

// ---------------------------------------------------------------------------------------------------------------
// Segredos

const CHAVE_PRIVADA = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g;
/** Além das do filtro da memória: as chaves do próprio Mago OS e "segredo = valor" de arquivos de configuração. */
const OUTRAS_CHAVES = [/\bmago_(?:ag|api)_[A-Za-z0-9_-]{10,}/g, /\bsk_(?:live|test)_[A-Za-z0-9]{10,}/g];
const ATRIBUICAO =
  /\b(api[_-]?key|apikey|secret|client[_-]?secret|access[_-]?key|auth[_-]?token|bearer)(\s*["']?\s*[:=]\s*["']?|(?<=bearer)\s+)(?!\[)([A-Za-z0-9_\-./+=]{8,})/gi;

const NOME_DO_REMOVIDO: Record<string, string> = {
  chave: "chave de API",
  senha: "senha ou token",
  cpf: "CPF",
  cartao: "cartão",
};

/**
 * Tira do texto o que parece segredo: chaves privadas, chaves de API conhecidas, "senha: x", "api_key = x", CPF e
 * cartão (o filtro da memória). No lugar fica "[segredo removido]" (CPF e cartão ficam com a marca deles). Devolve
 * onde estava cada um (a linha), nunca o valor.
 */
export function tirarSegredos(
  texto: string,
  caminho: string | null,
): { texto: string; segredos: SegredoTirado[] } {
  const segredos: SegredoTirado[] = [];
  const linhaDe = (t: string, i: number) => t.slice(0, i).split("\n").length;
  // A chave privada ocupa várias linhas: sai inteira, e o texto guarda uma linha só no lugar.
  let t = texto.replace(CHAVE_PRIVADA, (achado, i: number) => {
    segredos.push({ caminho, linha: linhaDe(texto, i), tipo: "chave privada" });
    return MARCA_DO_SEGREDO + "\n".repeat(Math.max(0, achado.split("\n").length - 1));
  });
  const linhas = t.split("\n").map((linha, i) => {
    let l = linha;
    const achou = (tipo: string) => segredos.push({ caminho, linha: i + 1, tipo });
    for (const chave of OUTRAS_CHAVES)
      l = l.replace(chave, () => {
        achou("chave de API");
        return MARCA_DO_SEGREDO;
      });
    l = l.replace(ATRIBUICAO, (_tudo, palavra: string, meio: string) => {
      achou("chave de API");
      return `${palavra}${meio}${MARCA_DO_SEGREDO}`;
    });
    const filtrado = filtrarSensiveis(l);
    for (const r of filtrado.removidos) achou(NOME_DO_REMOVIDO[r] ?? r);
    return filtrado.texto.replace(/\[(?:chave|senha) removida\]/g, MARCA_DO_SEGREDO);
  });
  t = linhas.join("\n");
  // A mesma linha com dois achados do mesmo tipo aparece uma vez só.
  const vistos = new Set<string>();
  return {
    texto: t,
    segredos: segredos
      .filter((s) => {
        const k = `${s.caminho}:${s.linha}:${s.tipo}`;
        if (vistos.has(k)) return false;
        vistos.add(k);
        return true;
      })
      .sort((a, b) => a.linha - b.linha),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Separar as peças

const ARQUIVOS_DE_INSTRUCOES = new Set([
  "claude.md",
  "agents.md",
  "gemini.md",
  ".cursorrules",
  "copilot-instructions.md",
  ".windsurfrules",
  "instrucoes.md",
  "instructions.md",
  "system-prompt.md",
  "system_prompt.md",
  "prompt.md",
]);
const PASTAS_IGNORADAS = ["node_modules", ".git", ".venv", "__pycache__", ".next", "dist", "build"];

const nomeDe = (caminho: string) => caminho.split("/").pop() ?? caminho;
const partesDe = (caminho: string) => caminho.toLowerCase().split("/").filter(Boolean);
const semExtensao = (nome: string) => nome.replace(/\.[^.]+$/, "");

/** O cabeçalho "--- nome: x ---" de um Markdown (SKILL.md, memórias do Claude Code), e o corpo sem ele. */
export function lerCabecalho(texto: string): { campos: Record<string, string>; corpo: string } {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(texto);
  if (!m) return { campos: {}, corpo: texto };
  const campos: Record<string, string> = {};
  for (const linha of (m[1] ?? "").split(/\r?\n/)) {
    const c = /^([A-Za-z_-]+)\s*:\s*(.*)$/.exec(linha);
    if (c?.[1] && c[2] !== undefined) campos[c[1].toLowerCase()] = c[2].trim().replace(/^["']|["']$/g, "");
  }
  return { campos, corpo: texto.slice(m[0].length) };
}

/** O nome de skill do Mago OS: letras minúsculas, números e hífens (2 a 64). */
export function nomeDeSkill(base: string): string {
  const n = base
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/g, "");
  return n.length >= 2 ? n : "skill-importada";
}

/** Item de lista: fica junto da linha de cima quando o texto não tem linha em branco. */
const ITEM_DE_LISTA = /^\s*(?:[-*•]|\d+[.)])\s/;

/**
 * Os parágrafos das instruções: separados por linha em branco, com o título preso ao parágrafo seguinte. O texto sem
 * nenhuma linha em branco (instruções copiadas de um GPT costumam vir assim) é separado por linha, com os itens de
 * lista presos à linha de cima.
 */
export function paragrafos(texto: string): string[] {
  const limpo = texto.replace(/\r\n/g, "\n").trim();
  const blocos = (
    /\n\s*\n/.test(limpo)
      ? limpo.split(/\n\s*\n/)
      : limpo.split("\n").reduce<string[]>((acc, linha) => {
          if (ITEM_DE_LISTA.test(linha) && acc.length > 0) acc[acc.length - 1] += `\n${linha}`;
          else acc.push(linha);
          return acc;
        }, [])
  )
    .map((b) => b.trim())
    .filter(Boolean);
  const juntos: string[] = [];
  let titulo = "";
  for (const b of blocos) {
    if (/^#{1,6}\s/.test(b) && !b.includes("\n")) {
      titulo = titulo ? `${titulo}\n${b}` : b;
      continue;
    }
    juntos.push(titulo ? `${titulo}\n\n${b}` : b);
    titulo = "";
  }
  if (titulo) juntos.push(titulo);
  return juntos;
}

/** Os pares de exemplo: "Pergunta:/Resposta:", "Cliente:/Agente:", "Q:/A:", "User:/Assistant:". */
export function paresDeExemplo(texto: string): { pedido: string; resposta: string }[] {
  const PEDIDO =
    /^\s*(?:[-*]\s*)?(?:\*\*)?(pergunta|pedido|cliente|usu[aá]rio|user|q)(?:\*\*)?\s*:\s*(?:\*\*)?/i;
  const RESPOSTA =
    /^\s*(?:[-*]\s*)?(?:\*\*)?(resposta|agente|assistente|assistant|atendente|r|a)(?:\*\*)?\s*:\s*(?:\*\*)?/i;
  const pares: { pedido: string; resposta: string }[] = [];
  let atual: { pedido: string[]; resposta: string[] } | null = null;
  let lado: "pedido" | "resposta" | null = null;
  const fechar = () => {
    if (atual && atual.pedido.join(" ").trim() && atual.resposta.join(" ").trim())
      pares.push({
        pedido: atual.pedido.join("\n").trim().slice(0, CARACTERES_MAXIMOS_DO_PEDIDO),
        resposta: atual.resposta.join("\n").trim().slice(0, CARACTERES_MAXIMOS_DA_RESPOSTA),
      });
  };
  for (const linha of texto.replace(/\r\n/g, "\n").split("\n")) {
    if (PEDIDO.test(linha)) {
      fechar();
      atual = { pedido: [linha.replace(PEDIDO, "")], resposta: [] };
      lado = "pedido";
    } else if (atual && RESPOSTA.test(linha)) {
      atual.resposta.push(linha.replace(RESPOSTA, ""));
      lado = "resposta";
    } else if (atual && lado && !/^\s*#/.test(linha)) atual[lado].push(linha);
  }
  fechar();
  return pares;
}

/** As memórias de um arquivo: com cabeçalho (o Claude Code), uma por arquivo; sem ele, uma por item ou parágrafo. */
export function memoriasDe(texto: string): { texto: string; encurtada: boolean }[] {
  const { campos, corpo } = lerCabecalho(texto);
  const corta = (t: string) => {
    const limpo = t.replace(/\s+/g, " ").trim();
    return limpo.length > CARACTERES_MAXIMOS_DA_MEMORIA
      ? { texto: `${limpo.slice(0, CARACTERES_MAXIMOS_DA_MEMORIA - 1)}…`, encurtada: true }
      : { texto: limpo, encurtada: false };
  };
  if (Object.keys(campos).length > 0) {
    const primeiro = paragrafos(corpo).find((p) => !/^#/.test(p)) ?? campos.description ?? "";
    const t = primeiro || campos.description || "";
    return t.trim().length >= 3 ? [corta(t)] : [];
  }
  const itens: string[] = [];
  for (const bloco of paragrafos(corpo)) {
    const linhas = bloco.split("\n").filter((l) => !/^#{1,6}\s/.test(l));
    const marcadas = linhas.filter((l) => /^\s*(?:[-*+]|\d+[.)])\s+/.test(l));
    if (marcadas.length > 0) itens.push(...marcadas.map((l) => l.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "")));
    else if (linhas.join(" ").trim()) itens.push(linhas.join(" "));
  }
  return itens.filter((i) => i.trim().length >= 3).map(corta);
}

/** As memórias de um JSON (uma lista de textos, ou de objetos com content, text, memory ou value). */
export function memoriasDoJson(texto: string): string[] | null {
  let dado: unknown;
  try {
    dado = JSON.parse(texto);
  } catch {
    return null;
  }
  const lista = Array.isArray(dado)
    ? dado
    : dado && typeof dado === "object"
      ? (Object.values(dado).find(Array.isArray) ?? null)
      : null;
  if (!lista) return null;
  const textos = (lista as unknown[]).flatMap((x) => {
    if (typeof x === "string") return [x];
    if (x && typeof x === "object") {
      const o = x as Record<string, unknown>;
      const v = o.content ?? o.text ?? o.memory ?? o.value ?? o.texto;
      return typeof v === "string" ? [v] : [];
    }
    return [];
  });
  return textos.length ? textos : null;
}

const ehMemoria = (caminho: string) => {
  const partes = partesDe(caminho);
  const nome = partes.at(-1) ?? "";
  return (
    nome === "memory.md" ||
    nome === "memories.md" ||
    nome === "memorias.md" ||
    partes.slice(0, -1).some((p) => p === "memory" || p === "memories" || p === "memorias")
  );
};
const ehExemplo = (caminho: string) => /^(exemplos?|examples?)([._-]|$)/i.test(nomeDe(caminho));
const ehInstrucao = (caminho: string) => {
  const partes = partesDe(caminho);
  const nome = partes.at(-1) ?? "";
  return (
    ARQUIVOS_DE_INSTRUCOES.has(nome) ||
    (partes.includes("rules") && partes.includes(".cursor")) ||
    nome.endsWith(".mdc")
  );
};

/**
 * Separa as peças (já sem os segredos). Os ids seguem a ordem: o texto colado primeiro, depois os arquivos por caminho.
 */
export function separarPecas(p: PedidoDeAnaliseDaImportacao): {
  pecas: PecaDaImportacao[];
  segredos: SegredoTirado[];
} {
  const pecas: PecaDaImportacao[] = [];
  const segredos: SegredoTirado[] = [];
  let n = 0;
  const nova = (d: Omit<PecaDaImportacao, "id" | "aviso" | "ligada"> & Partial<PecaDaImportacao>) =>
    pecas.push({ aviso: null, ligada: true, ...d, id: `p${++n}` });
  const instrucoes = (texto: string, caminho: string | null) => {
    for (const par of paragrafos(texto))
      nova({ caminho, destino: "instrucoes", texto: par, camada: "agente", conflito: null });
  };

  if (p.textoColado?.trim()) {
    const limpo = tirarSegredos(p.textoColado, null);
    segredos.push(...limpo.segredos);
    instrucoes(limpo.texto, null);
  }

  const arquivos = [...p.arquivos]
    .map((a) => ({ ...a, caminho: a.caminho.replace(/^\.?\/+/, "") }))
    .sort((a, b) => a.caminho.localeCompare(b.caminho));
  const fora = (a: ArquivoParaAnalisar, aviso: string) =>
    nova({ caminho: a.caminho, destino: "fora", texto: "", aviso, ligada: false });

  // As pastas das skills: tudo o que está ao lado de um SKILL.md vai junto com ela.
  const pastasDeSkill = arquivos
    .filter((a) => nomeDe(a.caminho).toLowerCase() === "skill.md")
    .map((a) => a.caminho.slice(0, a.caminho.length - nomeDe(a.caminho).length));
  const pastaDaSkill = (caminho: string) =>
    pastasDeSkill.filter((d) => caminho.startsWith(d)).sort((a, b) => b.length - a.length)[0] ?? null;
  const textos = new Map<string, string>();
  for (const a of arquivos) {
    if (a.pdf) continue;
    const limpo = tirarSegredos(a.texto, a.caminho);
    segredos.push(...limpo.segredos);
    textos.set(a.caminho, limpo.texto);
  }
  const temOutrasMemorias = arquivos.some(
    (a) =>
      ehMemoria(a.caminho) &&
      !["memory.md", "memories.md", "memorias.md"].includes(nomeDe(a.caminho).toLowerCase()),
  );

  for (const a of arquivos) {
    const partes = partesDe(a.caminho);
    if (partes.some((x) => PASTAS_IGNORADAS.includes(x))) {
      fora(a, "Pasta de sistema (não importa).");
      continue;
    }
    const nome = nomeDe(a.caminho);
    const texto = textos.get(a.caminho) ?? "";
    const pasta = pastaDaSkill(a.caminho);
    if (nome.toLowerCase() === "skill.md") {
      const { campos, corpo } = lerCabecalho(texto);
      const nomeDaPasta = (a.caminho.split("/").at(-2) ?? "") || "skill";
      const vizinhos = arquivos.filter(
        (v) => v.caminho !== a.caminho && !v.pdf && pastaDaSkill(v.caminho) === pasta,
      );
      let completo = corpo.trim();
      const sobras: string[] = [];
      for (const v of vizinhos) {
        const parte = `\n\n## Arquivo: ${v.caminho.slice((pasta ?? "").length)}\n\n${(textos.get(v.caminho) ?? "").trim()}`;
        if (completo.length + parte.length <= CARACTERES_DA_SKILL) completo += parte;
        else sobras.push(v.caminho.slice((pasta ?? "").length));
      }
      const grande = completo.length > CARACTERES_DA_SKILL;
      nova({
        caminho: a.caminho,
        destino: completo ? "skill" : "fora",
        nome: nomeDeSkill(campos.name || nomeDaPasta),
        descricao: (campos.description || `Skill importada de ${nomeDaPasta}.`).slice(0, 1024),
        texto: completo.slice(0, CARACTERES_DA_SKILL),
        aviso: !completo
          ? "Skill vazia."
          : grande
            ? "A skill passou de 30.000 caracteres e foi cortada: revise."
            : sobras.length
              ? `Ficaram de fora da skill (não couberam): ${sobras.join(", ")}.`.slice(0, 300)
              : null,
        ligada: !!completo,
      });
      continue;
    }
    if (pasta) continue; // Arquivo de uma skill: já entrou no texto dela (ou no aviso).
    if (a.pdf) {
      nova({
        caminho: a.caminho,
        destino: "documento",
        nome: semExtensao(nome).slice(0, 200),
        texto: "",
        pdf: true,
      });
      continue;
    }
    if (!texto.trim()) {
      fora(a, "Arquivo vazio.");
      continue;
    }
    if (ehInstrucao(a.caminho)) {
      instrucoes(lerCabecalho(texto).corpo, a.caminho);
      continue;
    }
    if (nome.toLowerCase().endsWith(".json")) {
      const lista = ehMemoria(a.caminho) || /memor/i.test(nome) ? memoriasDoJson(texto) : null;
      if (lista) {
        for (const m of lista.flatMap((x) => memoriasDe(x)))
          nova({
            caminho: a.caminho,
            destino: "memoria",
            texto: m.texto,
            aviso: m.encurtada ? "Encurtada para 500 caracteres: revise." : null,
          });
      } else fora(a, "JSON que não é uma lista de memórias.");
      continue;
    }
    if (ehMemoria(a.caminho)) {
      if (temOutrasMemorias && ["memory.md", "memories.md", "memorias.md"].includes(nome.toLowerCase())) {
        fora(a, "Índice das memórias (cada memória vem do arquivo dela).");
        continue;
      }
      const lista = memoriasDe(texto);
      if (!lista.length) fora(a, "Nenhuma memória no arquivo.");
      for (const m of lista)
        nova({
          caminho: a.caminho,
          destino: "memoria",
          texto: m.texto,
          aviso: m.encurtada ? "Encurtada para 500 caracteres: revise." : null,
        });
      continue;
    }
    const pares = paresDeExemplo(texto);
    if (ehExemplo(a.caminho) || pares.length >= 2) {
      if (pares.length) {
        for (const par of pares)
          nova({
            caminho: a.caminho,
            destino: "exemplo",
            texto: "",
            pedido: par.pedido,
            resposta: par.resposta,
          });
        continue;
      }
    }
    const titulo = /^#\s+(.+)$/m.exec(texto)?.[1]?.trim() || semExtensao(nome);
    nova({ caminho: a.caminho, destino: "documento", nome: titulo.slice(0, 200), texto });
  }
  return { pecas, segredos };
}
