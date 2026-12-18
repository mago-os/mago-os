/**
 * 👍 e 👎 numa resposta de agente (M12-07, decisão 0125). No 👎, a pessoa pode escrever a resposta certa, que vira
 * um exemplo de boa resposta (o padrão) ou uma memória do agente. No 👍, pode guardar a resposta como bom exemplo.
 */
import type { AvaliacaoDeResposta, TipoDeResposta } from "@mago-os/contratos";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { cn } from "@/lib/utils";
import { pedir } from "@/tarefas";

export function AvaliarResposta({
  tipo,
  id,
  carregar = true,
  className,
}: {
  tipo: TipoDeResposta;
  id: string;
  /** Busca a avaliação que a pessoa já deu (nas listas longas, fica desligado para não pesar). */
  carregar?: boolean;
  className?: string;
}) {
  const [avaliacao, setAvaliacao] = useState<AvaliacaoDeResposta | null>(null);
  const [corrigindo, setCorrigindo] = useState(false);
  const [correcao, setCorrecao] = useState("");
  const [aprender, setAprender] = useState<"exemplo" | "memoria">("exemplo");
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    if (!carregar) return;
    void pedir<{ avaliacao: AvaliacaoDeResposta | null }>("GET", `/avaliacoes/${tipo}/${id}`).then((r) => {
      if (r.ok && r.dados) setAvaliacao(r.dados.avaliacao);
    });
  }, [tipo, id, carregar]);

  async function enviar(
    nota: "boa" | "ruim",
    extra: { correcao?: string; aprender?: "exemplo" | "memoria" } = {},
  ) {
    setOcupado(true);
    setErro(null);
    const r = await pedir<{ avaliacao: AvaliacaoDeResposta }>("POST", "/avaliacoes", {
      tipo,
      id,
      nota,
      ...extra,
    });
    setOcupado(false);
    if (!r.ok || !r.dados) {
      setErro(r.mensagem ?? "Não deu para avaliar. Tente de novo.");
      return;
    }
    const a = r.dados.avaliacao;
    setAvaliacao(a);
    setCorrigindo(false);
    setCorrecao("");
    setAviso(
      a.virou === "exemplo"
        ? a.esperaAprovacao
          ? "Guardado como exemplo. Ele fala de dinheiro ou de promessa, então espera a aprovação de um administrador."
          : "Guardado como exemplo. O agente vai usar em pedidos parecidos."
        : a.virou === "memoria"
          ? "Guardado na memória do agente."
          : "Obrigado pela avaliação.",
    );
  }

  const nota = avaliacao?.nota;
  return (
    <div className={cn("grid gap-1.5 text-xs", className)}>
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          aria-label="Boa resposta"
          aria-pressed={nota === "boa"}
          disabled={ocupado}
          onClick={() => void enviar("boa")}
          className={cn(
            "rounded p-1 text-texto-2 hover:bg-suave hover:text-tinta",
            nota === "boa" && "bg-suave text-ok",
          )}
        >
          <ThumbsUp className="size-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Resposta ruim"
          aria-pressed={nota === "ruim"}
          disabled={ocupado}
          onClick={() => setCorrigindo((x) => !x)}
          className={cn(
            "rounded p-1 text-texto-2 hover:bg-suave hover:text-tinta",
            nota === "ruim" && "bg-suave text-perigo",
          )}
        >
          <ThumbsDown className="size-3.5" aria-hidden="true" />
        </button>
        {nota === "boa" && !avaliacao?.virou && (
          <button
            type="button"
            disabled={ocupado}
            onClick={() => void enviar("boa", { aprender: "exemplo" })}
            className="rounded px-1.5 py-0.5 text-texto-2 underline-offset-2 hover:underline"
          >
            Guardar como bom exemplo
          </button>
        )}
        {aviso && (
          <span role="status" className="text-texto-2">
            {aviso}
          </span>
        )}
      </div>
      {corrigindo && (
        <form
          className="grid gap-2 rounded-md border border-linha p-2"
          aria-label="Corrigir a resposta"
          onSubmit={(e) => {
            e.preventDefault();
            const texto = correcao.trim();
            void enviar("ruim", texto ? { correcao: texto, aprender } : {});
          }}
        >
          <label htmlFor={`correcao-${id}`} className="font-medium">
            Qual seria a resposta certa? (opcional)
          </label>
          <textarea
            id={`correcao-${id}`}
            value={correcao}
            onChange={(e) => setCorrecao(e.target.value)}
            rows={3}
            maxLength={4000}
            className="rounded-md border border-linha bg-fundo p-2 text-sm"
          />
          {correcao.trim() && (
            <fieldset className="flex flex-wrap gap-3">
              <legend className="sr-only">O que a correção ensina</legend>
              <label className="flex items-center gap-1">
                <input
                  type="radio"
                  name={`aprender-${id}`}
                  checked={aprender === "exemplo"}
                  onChange={() => setAprender("exemplo")}
                />
                Virar exemplo de resposta
              </label>
              <label className="flex items-center gap-1">
                <input
                  type="radio"
                  name={`aprender-${id}`}
                  checked={aprender === "memoria"}
                  onChange={() => setAprender("memoria")}
                />
                Virar memória do agente
              </label>
            </fieldset>
          )}
          {erro && (
            <p role="alert" className="text-perigo">
              {erro}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" size="pequeno" disabled={ocupado}>
              {correcao.trim() ? "Enviar a correção" : "Marcar como ruim"}
            </Button>
            <Button type="button" size="pequeno" variant="fantasma" onClick={() => setCorrigindo(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
      {erro && !corrigindo && (
        <p role="alert" className="text-perigo">
          {erro}
        </p>
      )}
    </div>
  );
}
