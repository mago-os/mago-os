/**
 * "Falar com o suporte" (M11-13, decisão 0116): a janela que abre o pedido de ajuda à Mago Plataforma, de qualquer
 * tela (o botão do topo e o do aviso de erro). Leva a tela, o número de rastreio e os últimos passos, e diz isso a
 * quem pede. O botão do topo só aparece com o suporte no ar. Aceita imagens: o print colado, o desta tela e o anexado.
 */
import { LifeBuoy, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { aoNavegar } from "@/navegacao";
import { type DetalhesDoPedido, ouvirFalarComOSuporte, suporteDisponivel, ultimosPassos } from "@/suporte";
import { pedir } from "@/tarefas";
import { ImagensDoSuporte, imagensColadas, juntarImagens, mandarImagens } from "./ImagensDoSuporte";

export function BotaoDoSuporte({ aoAbrir }: { aoAbrir: () => void }) {
  const [disponivel, setDisponivel] = useState(false);
  useEffect(() => {
    void suporteDisponivel().then(setDisponivel);
  }, []);
  if (!disponivel) return null;
  return (
    <Button
      variant="fantasma"
      size="icone"
      aria-label="Falar com o suporte"
      title="Falar com o suporte"
      onClick={aoAbrir}
    >
      <LifeBuoy />
    </Button>
  );
}

export function FalarComOSuporte() {
  const [aberta, setAberta] = useState<DetalhesDoPedido | null>(null);
  const [titulo, setTitulo] = useState("");
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [feito, setFeito] = useState<{ id: string; numero: number; falhas: number } | null>(null);
  const [imagens, setImagens] = useState<File[]>([]);
  const [aviso, setAviso] = useState<string | null>(null);
  // Decisão 0144: a troca de tela não recarrega a página; a janela se fecha quando a pessoa vai para outra tela.
  useEffect(() => aoNavegar(() => setAberta(null)), []);
  const [escondida, setEscondida] = useState(false);

  useEffect(
    () =>
      ouvirFalarComOSuporte((d) => {
        setTitulo(d.rastreio ? "Deu erro numa tela" : "");
        setTexto("");
        setErro(null);
        setFeito(null);
        setImagens([]);
        setAviso(null);
        setAberta(d);
      }),
    [],
  );

  useEffect(() => {
    if (!aberta) return;
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAberta(null);
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [aberta]);

  if (!aberta) return null;
  const tela = window.location.pathname;

  async function enviar() {
    if (!aberta) return;
    setEnviando(true);
    setErro(null);
    const r = await pedir<{ pedido: { id: string; numero: number } }>("POST", "/suporte/pedidos", {
      titulo: titulo.trim(),
      texto: texto.trim(),
      tela,
      rastreio: aberta.rastreio ?? null,
      passos: ultimosPassos(),
    });
    if (!r.ok || !r.dados) {
      setEnviando(false);
      return setErro(r.mensagem ?? "Não foi possível mandar agora.");
    }
    const falhas = await mandarImagens(r.dados.pedido.id, imagens);
    setEnviando(false);
    setImagens([]);
    setFeito({ ...r.dados.pedido, falhas });
  }

  return (
    <div
      className={`fixed inset-0 z-[60] grid place-items-end p-3 sm:place-items-center ${escondida ? "invisible" : ""}`}
    >
      <button
        type="button"
        aria-label="Fechar"
        tabIndex={-1}
        className="absolute inset-0 cursor-default bg-black/40"
        onClick={() => setAberta(null)}
      />
      <div
        role="dialog"
        aria-label="Falar com o suporte"
        className="relative grid max-h-[90dvh] w-full max-w-lg gap-3 overflow-y-auto rounded-xl border border-linha bg-cartao p-4 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-2">
          <h2 className="text-lg font-semibold">Falar com o suporte</h2>
          <Button
            variant="fantasma"
            size="icone"
            className="-m-2 size-8"
            aria-label="Fechar"
            onClick={() => setAberta(null)}
          >
            <X />
          </Button>
        </div>
        {feito ? (
          <div className="grid gap-3 text-sm">
            <p>Pedido #{feito.numero} enviado. O suporte responde por aqui e por e-mail.</p>
            {feito.falhas > 0 && (
              <p role="alert" className="text-perigo">
                {feito.falhas === 1 ? "Uma imagem não entrou" : `${feito.falhas} imagens não entraram`}: anexe
                de novo em "Acompanhar o pedido".
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button asChild>
                <a href={`/suporte/pedidos/${feito.id}`}>Acompanhar o pedido</a>
              </Button>
              <Button variant="fantasma" onClick={() => setAberta(null)}>
                Fechar
              </Button>
            </div>
          </div>
        ) : (
          <form
            className="grid gap-3"
            onPaste={(e) => {
              const coladas = imagensColadas(e);
              if (coladas.length === 0) return;
              e.preventDefault();
              const r = juntarImagens(imagens, coladas);
              setImagens(r.imagens);
              setAviso(r.aviso);
            }}
            onSubmit={(e) => {
              e.preventDefault();
              void enviar();
            }}
          >
            <Campo
              id="suporte-titulo"
              rotulo="Do que se trata"
              value={titulo}
              maxLength={200}
              onChange={(e) => setTitulo(e.target.value)}
            />
            <label className="grid gap-1 text-sm" htmlFor="suporte-texto">
              <span className="font-medium">O que aconteceu</span>
              <textarea
                id="suporte-texto"
                className="min-h-28 rounded-md border border-linha bg-cartao p-3 text-base"
                value={texto}
                maxLength={10_000}
                onChange={(e) => setTexto(e.target.value)}
              />
            </label>
            <ImagensDoSuporte
              imagens={imagens}
              aoMudar={setImagens}
              aoAvisar={setAviso}
              aoEsconder={setEscondida}
              desligado={enviando}
            />
            {aviso && <p className="text-sm text-perigo">{aviso}</p>}
            <p className="text-xs text-texto-2">
              Vai junto: esta tela{aberta.rastreio ? ", o número de rastreio do erro" : ""} e as últimas telas
              que você abriu (só os endereços, nada do que você digitou).
            </p>
            {erro && (
              <p role="alert" className="text-sm text-perigo">
                {erro}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" disabled={enviando || !titulo.trim() || !texto.trim()}>
                {enviando
                  ? imagens.length > 0
                    ? "Enviando com as imagens..."
                    : "Enviando..."
                  : "Enviar ao suporte"}
              </Button>
              <a href="/suporte" className="text-sm text-texto-2 underline">
                Meus pedidos ao suporte
              </a>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
