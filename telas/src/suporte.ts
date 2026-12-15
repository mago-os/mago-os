/**
 * O suporte da plataforma (M11-13, decisão 0116): os últimos passos (as telas abertas nesta aba, só o endereço, sem
 * o que vem depois do "?"), se o suporte está no ar e o pedido para abrir o "Falar com o suporte" de qualquer lugar.
 */
import { PASSOS_NO_PEDIDO } from "@mago-os/contratos";
import { pedir } from "./tarefas";

const CHAVE = "mago.passos";
const EVENTO = "mago:falar-com-o-suporte";

export function ultimosPassos(): string[] {
  try {
    const lista = JSON.parse(sessionStorage.getItem(CHAVE) ?? "[]");
    return Array.isArray(lista) ? lista.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Guarda a tela aberta (a navegação recarrega a página, então basta chamar ao carregar). */
export function registrarPasso(caminho: string) {
  try {
    const lista = ultimosPassos();
    if (lista.at(-1) !== caminho) lista.push(caminho.slice(0, 300));
    sessionStorage.setItem(CHAVE, JSON.stringify(lista.slice(-PASSOS_NO_PEDIDO)));
  } catch {
    // Sem o armazenamento da aba (modo privado), o pedido só vai sem os passos.
  }
}

let disponivel: Promise<boolean> | null = null;

/** Se o suporte da plataforma está no ar (pergunta uma vez por página). */
export function suporteDisponivel(): Promise<boolean> {
  disponivel ??= pedir<{ suporte: { disponivel: boolean } }>("GET", "/suporte").then(
    (r) => r.ok && r.dados?.suporte.disponivel === true,
  );
  return disponivel;
}

export interface DetalhesDoPedido {
  rastreio?: string | null;
}

export function abrirFalarComOSuporte(detalhes: DetalhesDoPedido = {}) {
  window.dispatchEvent(new CustomEvent<DetalhesDoPedido>(EVENTO, { detail: detalhes }));
}

export function ouvirFalarComOSuporte(aoAbrir: (d: DetalhesDoPedido) => void): () => void {
  const ouvinte = (e: Event) => aoAbrir((e as CustomEvent<DetalhesDoPedido>).detail ?? {});
  window.addEventListener(EVENTO, ouvinte);
  return () => window.removeEventListener(EVENTO, ouvinte);
}
