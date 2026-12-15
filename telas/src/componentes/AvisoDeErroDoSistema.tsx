import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { BotaoDeCopiar } from "@/componentes/ui/copiar";
import { ouvirErrosDoSistema } from "@/erros";
import { abrirFalarComOSuporte, suporteDisponivel } from "@/suporte";

/**
 * O aviso do erro do sistema, com o número de rastreio e o botão de copiar (M6-02). Fica no canto da tela. Com o
 * suporte da plataforma no ar (M11-13), o botão "Falar com o suporte" abre o pedido já com o número de rastreio.
 */
export function AvisoDeErroDoSistema() {
  const [erro, setErro] = useState<{ rastreio: string | null; vez: number } | null>(null);
  const [naoCopiou, setNaoCopiou] = useState(false);
  const [comSuporte, setComSuporte] = useState(false);

  useEffect(
    () =>
      ouvirErrosDoSistema((rastreio) => {
        setNaoCopiou(false);
        setErro((atual) => ({ rastreio, vez: (atual?.vez ?? 0) + 1 }));
      }),
    [],
  );

  useEffect(() => {
    if (erro) void suporteDisponivel().then(setComSuporte);
  }, [erro]);

  // Some sozinho depois de 30 segundos (a mensagem da própria tela continua).
  useEffect(() => {
    if (!erro) return;
    const t = setTimeout(() => setErro(null), 30_000);
    return () => clearTimeout(t);
  }, [erro]);

  if (!erro) return null;
  return (
    <div
      role="alert"
      className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+5rem)] z-50 mx-auto grid max-w-md gap-2 rounded-lg border border-perigo/40 bg-cartao p-3 text-sm shadow-lg md:bottom-4"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="font-medium">Algo deu errado do nosso lado.</p>
        <Button
          variant="fantasma"
          size="icone"
          className="-m-2 size-8"
          aria-label="Fechar"
          onClick={() => setErro(null)}
        >
          <X />
        </Button>
      </div>
      {erro.rastreio ? (
        <>
          <p className="text-texto-2">Se continuar, mande este número de rastreio ao suporte:</p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded bg-suave px-2 py-1 font-mono text-xs select-all">
              {erro.rastreio}
            </code>
            <BotaoDeCopiar texto={erro.rastreio} aoCopiar={(copiou) => setNaoCopiou(!copiou)} />
          </div>
          {naoCopiou && (
            <p className="text-texto-2 text-xs">
              Não deu para copiar aqui. Selecione o número e copie à mão.
            </p>
          )}
        </>
      ) : (
        <p className="text-texto-2">Tente de novo em instantes.</p>
      )}
      {comSuporte && (
        <Button
          variant="contorno"
          size="pequeno"
          className="justify-self-start"
          onClick={() => {
            abrirFalarComOSuporte({ rastreio: erro.rastreio });
            setErro(null);
          }}
        >
          Falar com o suporte
        </Button>
      )}
    </div>
  );
}
