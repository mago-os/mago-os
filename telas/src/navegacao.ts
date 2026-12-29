/**
 * Troca de tela sem recarregar a página (decisão 0144, item A). O App escolhe a tela pelo endereço, como antes; o que
 * muda é que ir para outra tela do Mago OS não baixa o app de novo, e a conversa falada com o coordenador continua.
 *
 * - `irPara` guarda o endereço com `history.pushState` e avisa o App, que monta a tela nova do zero (como fazia o
 *   recarregamento: as telas que leem o endereço ao abrir continuam funcionando).
 * - `interceptarLinks` pega o clique comum num link do próprio Mago OS. Ctrl/Cmd, Shift, botão do meio, `target`,
 *   `download` e endereço de fora continuam como o navegador faz.
 * - Voltar e avançar do navegador também trocam a tela sem recarregar.
 * - Algumas páginas sempre recarregam (entrar, convite, páginas públicas e portal, arquivos da API): o que elas montam
 *   é outro app, e lá não há conversa falada.
 */

import { useSyncExternalStore } from "react";

/** As páginas que sempre abrem com o recarregamento (fora da casca do app). */
const SEMPRE_RECARREGA =
  /^\/(entrar|convite|nova-conta|recuperar-senha|redefinir-senha|sobre|termos|privacidade)(\/|$)|^\/(p|s|ajuda|portal|api)\//;

const EVENTO = "mago:navegou";
let versao = 0;
let ultimo = typeof location === "undefined" ? "" : location.pathname + location.search;

function avisar() {
  const agora = location.pathname + location.search;
  if (agora === ultimo) return;
  ultimo = agora;
  versao += 1;
  window.dispatchEvent(new Event(EVENTO));
}

/** O endereço vai para dentro do app (sem recarregar)? */
export function dentroDoApp(url: URL): boolean {
  return (
    url.origin === location.origin &&
    !SEMPRE_RECARREGA.test(url.pathname) &&
    !SEMPRE_RECARREGA.test(location.pathname)
  );
}

/** Vai para um endereço: dentro do app, sem recarregar; fora dele, como o navegador faz. */
export function irPara(destino: string, opcoes: { substituir?: boolean } = {}): void {
  const url = new URL(destino, location.href);
  if (!dentroDoApp(url)) {
    if (opcoes.substituir) location.replace(url.href);
    else location.assign(url.href);
    return;
  }
  const caminho = url.pathname + url.search + url.hash;
  if (opcoes.substituir) history.replaceState(null, "", caminho);
  else history.pushState(null, "", caminho);
  window.scrollTo(0, 0);
  avisar();
}

/** Um ouvinte só, na casca: o clique comum num link do Mago OS troca a tela sem recarregar. Devolve o desligar. */
export function interceptarLinks(): () => void {
  const aoClicar = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.("a[href]");
    if (!(a instanceof HTMLAnchorElement)) return;
    if ((a.target && a.target !== "_self") || a.hasAttribute("download")) return;
    const url = new URL(a.href, location.href);
    if (!dentroDoApp(url)) return;
    // Só a âncora na mesma tela: o navegador rola sozinho.
    if (url.pathname === location.pathname && url.search === location.search && url.hash) return;
    e.preventDefault();
    irPara(url.pathname + url.search + url.hash);
  };
  const aoVoltar = () => avisar();
  document.addEventListener("click", aoClicar);
  window.addEventListener("popstate", aoVoltar);
  return () => {
    document.removeEventListener("click", aoClicar);
    window.removeEventListener("popstate", aoVoltar);
  };
}

/** Avisa a cada troca de tela (as janelas que ficam acima das telas se fecham). Devolve o desligar. */
export function aoNavegar(aoMudar: () => void): () => void {
  return assinar(aoMudar);
}

function assinar(aoMudar: () => void) {
  window.addEventListener(EVENTO, aoMudar);
  return () => window.removeEventListener(EVENTO, aoMudar);
}

/** O endereço atual e a versão (muda a cada troca de tela: a tela é montada de novo). */
export function useEndereco(): { caminho: string; versao: number } {
  const v = useSyncExternalStore(assinar, () => versao);
  return { caminho: location.pathname, versao: v };
}
