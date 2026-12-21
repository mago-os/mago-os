/**
 * Etiquetas da empresa (decisão 0137): só o administrador. A lista com onde cada etiqueta é usada e, para cada uma,
 * renomear, trocar a cor, juntar com outra e apagar (com a confirmação quando ela está em uso).
 */
import { CORES_DE_ETIQUETA, type EtiquetaComUso, type UsoDaEtiqueta } from "@mago-os/contratos";
import { useCallback, useEffect, useState } from "react";
import { NovaEtiqueta, recarregarEtiquetas } from "@/componentes/NovaEtiqueta";
import { Button } from "@/componentes/ui/button";
import { Card, CardDescricao } from "@/componentes/ui/card";
import { cn } from "@/lib/utils";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

type Mensagem = { texto: string; tipo: "erro" | "ok" } | null;

const PARTES: [keyof UsoDaEtiqueta, string, string][] = [
  ["tarefas", "tarefa", "tarefas"],
  ["contatos", "contato", "contatos"],
  ["itensDoCatalogo", "item do catálogo", "itens do catálogo"],
  ["midias", "mídia", "mídias"],
  ["documentos", "documento", "documentos"],
  ["agentes", "agente", "agentes"],
  ["rotinas", "rotina", "rotinas"],
];

/** "12 tarefas, 2 documentos, 1 agente" ou "Ainda não usada". */
export function textoDoUso(uso: UsoDaEtiqueta): string {
  const partes = PARTES.filter(([k]) => uso[k] > 0).map(
    ([k, um, varios]) => `${uso[k]} ${uso[k] === 1 ? um : varios}`,
  );
  return partes.length ? partes.join(", ") : "Ainda não usada";
}

const emUso = (uso: UsoDaEtiqueta) => PARTES.some(([k]) => uso[k] > 0);

type Editando = { id: string; modo: "renomear" | "cor" | "juntar" } | null;

export function Etiquetas() {
  const [lista, setLista] = useState<EtiquetaComUso[] | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [editando, setEditando] = useState<Editando>(null);
  const [nome, setNome] = useState("");
  const [destino, setDestino] = useState("");

  const carregar = useCallback(async () => {
    const r = await pedir<{ etiquetas: EtiquetaComUso[] }>("GET", "/etiquetas/uso");
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    setLista(r.dados.etiquetas);
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function depois(r: { ok: boolean; mensagem?: string }, ok: string) {
    if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    setMensagem({ tipo: "ok", texto: ok });
    setEditando(null);
    await Promise.all([carregar(), recarregarEtiquetas()]);
  }

  const mudar = async (id: string, corpo: { nome?: string; cor?: string }, ok: string) =>
    depois(await pedir("POST", `/etiquetas/${encodeURIComponent(id)}`, corpo), ok);

  async function juntar(e: EtiquetaComUso) {
    const fica = lista?.find((x) => x.etiqueta.id === destino);
    if (!fica) return setMensagem({ tipo: "erro", texto: "Escolha com qual etiqueta juntar." });
    if (
      !window.confirm(
        `Juntar "${e.etiqueta.nome}" com "${fica.etiqueta.nome}"? Tudo o que tinha "${e.etiqueta.nome}" passa a ter "${fica.etiqueta.nome}", e "${e.etiqueta.nome}" é apagada.`,
      )
    )
      return;
    await depois(
      await pedir("POST", `/etiquetas/${encodeURIComponent(e.etiqueta.id)}/juntar`, {
        ficaCom: fica.etiqueta.id,
      }),
      `"${e.etiqueta.nome}" foi juntada com "${fica.etiqueta.nome}".`,
    );
  }

  async function apagar(e: EtiquetaComUso) {
    const aviso = emUso(e.uso)
      ? `Apagar "${e.etiqueta.nome}"? Ela está em uso (${textoDoUso(e.uso)}) e sai de todos esses lugares.${e.uso.rotinas ? " As rotinas que filtravam por ela perdem o filtro, e o dono de cada uma recebe um aviso." : ""}`
      : `Apagar "${e.etiqueta.nome}"?`;
    if (!window.confirm(aviso)) return;
    await depois(
      await pedir("DELETE", `/etiquetas/${encodeURIComponent(e.etiqueta.id)}`),
      `"${e.etiqueta.nome}" foi apagada.`,
    );
  }

  return (
    <main className="mx-auto grid max-w-2xl gap-4 px-4 py-5 md:py-8">
      <h1 className="text-2xl font-bold tracking-tight">Etiquetas</h1>
      <CardDescricao>
        As etiquetas da empresa, as mesmas em tarefas, contatos, catálogo, mídias e base de conhecimento. Quem
        trabalha nessas telas pode criar uma nova ali mesmo; renomear, juntar e apagar é aqui.
      </CardDescricao>
      {mensagem && <Aviso {...mensagem} />}
      <NovaEtiqueta aoCriar={() => void carregar()} />
      {lista === null ? (
        <p className="text-sm text-texto-2">Carregando...</p>
      ) : lista.length === 0 ? (
        <p className="text-sm text-texto-2">A empresa ainda não tem etiquetas.</p>
      ) : (
        <ul className="grid gap-3">
          {lista.map((e) => {
            const aberta = editando?.id === e.etiqueta.id ? editando.modo : null;
            return (
              <li key={e.etiqueta.id}>
                <Card className="gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="grid gap-0.5">
                      <span className="flex items-center gap-2 font-medium">
                        <span
                          className="inline-block size-3 rounded-full"
                          style={{ backgroundColor: e.etiqueta.cor }}
                        />
                        {e.etiqueta.nome}
                      </span>
                      <span className="text-xs text-texto-2">{textoDoUso(e.uso)}</span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <Button
                        variant="fantasma"
                        size="pequeno"
                        onClick={() => {
                          setNome(e.etiqueta.nome);
                          setEditando({ id: e.etiqueta.id, modo: "renomear" });
                        }}
                      >
                        Renomear
                      </Button>
                      <Button
                        variant="fantasma"
                        size="pequeno"
                        onClick={() => setEditando({ id: e.etiqueta.id, modo: "cor" })}
                      >
                        Trocar a cor
                      </Button>
                      {lista.length > 1 && (
                        <Button
                          variant="fantasma"
                          size="pequeno"
                          onClick={() => {
                            setDestino("");
                            setEditando({ id: e.etiqueta.id, modo: "juntar" });
                          }}
                        >
                          Juntar com outra
                        </Button>
                      )}
                      <Button variant="fantasma" size="pequeno" onClick={() => void apagar(e)}>
                        Apagar
                      </Button>
                    </div>
                  </div>
                  {aberta === "renomear" && (
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="grid flex-1 gap-1 text-sm font-medium">
                        Novo nome
                        <input
                          maxLength={40}
                          value={nome}
                          onChange={(ev) => setNome(ev.target.value)}
                          className="h-11 rounded-md border border-linha bg-cartao px-3 text-base font-normal"
                        />
                      </label>
                      <Button
                        size="pequeno"
                        disabled={!nome.trim() || nome.trim() === e.etiqueta.nome}
                        onClick={() =>
                          void mudar(e.etiqueta.id, { nome: nome.trim() }, "Etiqueta renomeada.")
                        }
                      >
                        Salvar
                      </Button>
                      <Button variant="fantasma" size="pequeno" onClick={() => setEditando(null)}>
                        Cancelar
                      </Button>
                    </div>
                  )}
                  {aberta === "cor" && (
                    <div className="flex flex-wrap items-center gap-2">
                      {CORES_DE_ETIQUETA.map((c) => (
                        <button
                          key={c}
                          type="button"
                          aria-label={`Cor ${c}`}
                          aria-pressed={e.etiqueta.cor === c}
                          onClick={() => void mudar(e.etiqueta.id, { cor: c }, "Cor trocada.")}
                          className={cn(
                            "size-8 rounded-full border-2",
                            e.etiqueta.cor === c ? "border-tinta" : "border-transparent",
                          )}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                      <Button variant="fantasma" size="pequeno" onClick={() => setEditando(null)}>
                        Cancelar
                      </Button>
                    </div>
                  )}
                  {aberta === "juntar" && (
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="grid flex-1 gap-1 text-sm font-medium">
                        Juntar com
                        <select
                          value={destino}
                          onChange={(ev) => setDestino(ev.target.value)}
                          className="h-11 rounded-md border border-linha bg-cartao px-3 text-base font-normal"
                        >
                          <option value="">Escolha a etiqueta que fica</option>
                          {lista
                            .filter((x) => x.etiqueta.id !== e.etiqueta.id)
                            .map((x) => (
                              <option key={x.etiqueta.id} value={x.etiqueta.id}>
                                {x.etiqueta.nome}
                              </option>
                            ))}
                        </select>
                      </label>
                      <Button size="pequeno" disabled={!destino} onClick={() => void juntar(e)}>
                        Juntar
                      </Button>
                      <Button variant="fantasma" size="pequeno" onClick={() => setEditando(null)}>
                        Cancelar
                      </Button>
                    </div>
                  )}
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
