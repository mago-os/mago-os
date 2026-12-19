/**
 * O formulário preenchido pelo coordenador (M12-17, decisão 0135). O endereço traz só o código do rascunho
 * (?rascunho=): os campos ficam no núcleo, presos a quem pediu e por 1 hora. A tela abre o formulário com eles e só
 * salva no toque em Salvar. O código sai do endereço depois de lido (recarregar não abre de novo).
 */
import type { CamposDoFormulario, NomeDoFormulario, RascunhoDeFormulario } from "@mago-os/contratos";
import { Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { pedir } from "@/tarefas";

export type EstadoDoRascunho =
  | { tipo: "sem" }
  | { tipo: "carregando" }
  | { tipo: "pronto"; campos: CamposDoFormulario }
  | { tipo: "vencido" };

/** O rascunho deste formulário, se o endereço trouxer um. */
export function useRascunho(formulario: NomeDoFormulario): EstadoDoRascunho {
  const [id] = useState(() => new URLSearchParams(window.location.search).get("rascunho"));
  const [estado, setEstado] = useState<EstadoDoRascunho>(id ? { tipo: "carregando" } : { tipo: "sem" });
  useEffect(() => {
    if (!id) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("rascunho");
    window.history.replaceState(null, "", url);
    void pedir<{ rascunho: RascunhoDeFormulario | null }>(
      "GET",
      `/conversas/rascunhos/${encodeURIComponent(id)}`,
    ).then((r) => {
      const rascunho = r.ok ? r.dados?.rascunho : null;
      setEstado(
        rascunho && rascunho.formulario === formulario
          ? { tipo: "pronto", campos: rascunho.campos }
          : { tipo: "vencido" },
      );
    });
  }, [id, formulario]);
  return estado;
}

/** O aviso no topo do formulário preenchido. */
export function AvisoDoRascunho() {
  return (
    <p className="flex items-center gap-1.5 rounded-md bg-suave px-3 py-2 text-sm" role="note">
      <Sparkles className="size-4 shrink-0" aria-hidden />
      Preenchido pelo coordenador. Confira e toque em salvar: nada foi salvo ainda.
    </p>
  );
}

export const AVISO_DO_RASCUNHO_VENCIDO =
  "O formulário preenchido pelo coordenador não vale mais (ele dura 1 hora). Peça de novo ou preencha aqui.";

/** O contato sugerido pelo coordenador (negócio e conta), pela ficha: a permissão de quem olha vale. */
export function useContatoSugerido(contatoId: string | undefined): { id: string; nome: string } | null {
  const [contato, setContato] = useState<{ id: string; nome: string } | null>(null);
  useEffect(() => {
    if (!contatoId) return;
    void pedir<{ contato?: { id: string; nome: string } }>(
      "GET",
      `/contatos/${encodeURIComponent(contatoId)}`,
    ).then((r) => {
      const c = r.ok ? r.dados?.contato : undefined;
      if (c) setContato({ id: c.id, nome: c.nome });
    });
  }, [contatoId]);
  return contato;
}
