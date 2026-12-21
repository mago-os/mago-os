/**
 * "Nova etiqueta" (decisão 0137): cria uma etiqueta da empresa ali mesmo, em qualquer tela que escolhe etiquetas
 * (tarefas, contatos, catálogo e base de conhecimento). A etiqueta nova volta para a tela, que já a deixa marcada.
 */
import { CORES_DE_ETIQUETA, type Etiqueta } from "@mago-os/contratos";
import { useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { cn } from "@/lib/utils";
import { criarEtiqueta, listarEtiquetas } from "@/tarefas";

/**
 * As etiquetas da empresa, divididas entre as telas abertas: a que uma tela cria aparece nas outras sem recarregar.
 */
let carregadas: Etiqueta[] | null = null;
let pedido: Promise<void> | null = null;
const ouvintes = new Set<(lista: Etiqueta[]) => void>();

function avisar(lista: Etiqueta[]) {
  carregadas = [...lista].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  for (const o of ouvintes) o(carregadas);
}

/** Lê de novo do servidor; pedidos ao mesmo tempo (várias telas abrindo juntas) viram um só. */
export function recarregarEtiquetas(): Promise<void> {
  pedido ??= listarEtiquetas()
    .then((r) => avisar(r.dados?.etiquetas ?? []))
    .finally(() => {
      pedido = null;
    });
  return pedido;
}

/** A etiqueta criada entra na lista de todas as telas abertas. */
export function acrescentarEtiqueta(e: Etiqueta) {
  avisar([...(carregadas ?? []).filter((x) => x.id !== e.id), e]);
}

export function useEtiquetasDaEmpresa(): Etiqueta[] {
  const [lista, setLista] = useState<Etiqueta[]>(carregadas ?? []);
  useEffect(() => {
    ouvintes.add(setLista);
    // Lê sempre ao abrir a tela: a lista pode ter mudado (outra pessoa, outra empresa escolhida).
    void recarregarEtiquetas();
    return () => {
      ouvintes.delete(setLista);
    };
  }, []);
  return lista;
}

export function NovaEtiqueta({ aoCriar }: { aoCriar: (etiqueta: Etiqueta) => void }) {
  const [aberta, setAberta] = useState(false);
  const [nome, setNome] = useState("");
  const [cor, setCor] = useState<string>(CORES_DE_ETIQUETA[0]);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  function fechar() {
    setAberta(false);
    setNome("");
    setErro("");
  }

  async function criar() {
    const limpo = nome.trim();
    if (!limpo) return setErro("Escreva o nome da etiqueta.");
    setSalvando(true);
    const r = await criarEtiqueta(limpo, cor);
    setSalvando(false);
    if (!r.ok || !r.dados) return setErro(r.mensagem ?? "Não deu para criar a etiqueta.");
    acrescentarEtiqueta(r.dados);
    aoCriar(r.dados);
    fechar();
  }

  if (!aberta)
    return (
      <Button type="button" variant="fantasma" size="pequeno" onClick={() => setAberta(true)}>
        Nova etiqueta
      </Button>
    );

  return (
    <div className="grid w-full gap-2 rounded-md border border-linha p-3">
      <label className="grid gap-1 text-sm font-medium">
        Nome da etiqueta
        <input
          // biome-ignore lint/a11y/noAutofocus: o campo abre porque a pessoa pediu uma etiqueta nova
          autoFocus
          maxLength={40}
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void criar();
            }
            if (e.key === "Escape") fechar();
          }}
          className="h-11 rounded-md border border-linha bg-cartao px-3 text-base font-normal outline-none focus-visible:border-tinta"
        />
      </label>
      <fieldset className="grid gap-1">
        <legend className="text-sm font-medium">Cor</legend>
        <div className="flex flex-wrap gap-2">
          {CORES_DE_ETIQUETA.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Cor ${c}`}
              aria-pressed={cor === c}
              onClick={() => setCor(c)}
              className={cn(
                "size-8 rounded-full border-2",
                cor === c ? "border-tinta" : "border-transparent",
              )}
              style={{ backgroundColor: c }}
            />
          ))}
        </div>
      </fieldset>
      {erro && (
        <p role="alert" className="text-sm text-perigo">
          {erro}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="button" size="pequeno" disabled={salvando} onClick={() => void criar()}>
          Criar etiqueta
        </Button>
        <Button type="button" variant="fantasma" size="pequeno" onClick={fechar}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}
