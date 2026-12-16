/**
 * O portal do cliente visto pela equipe (M11-09, decisão 0112). No projeto: marcar o que o cliente vê (o projeto, as
 * listas e as tarefas; o padrão é nada) e quem entra no portal. Na tarefa: se o cliente vê e, se não, por quê; pedir a
 * aprovação com os anexos da tarefa, cancelar a pendente e a conversa com o cliente. A API confere tudo de novo.
 */
import {
  DIAS_PARA_APROVAR_PADRAO,
  NOMES_DAS_SITUACOES_DA_ENTREGA,
  type TarefaNoPortalParaAEquipe,
  type VisibilidadeNoPortal,
} from "@mago-os/contratos";
import { Eye, EyeOff, Send } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { cn } from "@/lib/utils";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import type { AnexoNaTela } from "./Anexos";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

function Marca({
  rotulo,
  marcado,
  desligado,
  aoMudar,
}: {
  rotulo: string;
  marcado: boolean;
  desligado?: boolean;
  aoMudar: (v: boolean) => void;
}) {
  return (
    <label className={cn("flex items-center gap-2 text-sm", desligado && "opacity-50")}>
      <input
        type="checkbox"
        checked={marcado}
        disabled={desligado}
        onChange={(e) => aoMudar(e.currentTarget.checked)}
        className="size-4"
      />
      <span className="min-w-0 break-words">{rotulo}</span>
    </label>
  );
}

/** No projeto: o que o cliente vê. Só aparece para quem edita o projeto. */
export function PortalDoProjeto({ projetoId }: { projetoId: string }) {
  const [v, setV] = useState<VisibilidadeNoPortal | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const carregar = useCallback(async () => {
    const r = await pedir<VisibilidadeNoPortal>("GET", `/projetos/${projetoId}/portal`);
    if (r.ok && r.dados) setV(r.dados);
  }, [projetoId]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function marcar(corpo: {
    projeto?: boolean;
    listas?: { id: string; visivel: boolean }[];
    tarefas?: { id: string; visivel: boolean }[];
  }) {
    // Marca na tela na hora; a resposta da API acerta (ou desfaz, se recusar).
    const antes = v;
    if (v) {
      const valor = (lista: { id: string; visivel: boolean }[] | undefined, id: string, atual: boolean) =>
        lista?.find((m) => m.id === id)?.visivel ?? atual;
      setV({
        ...v,
        projeto: { ...v.projeto, visivel: corpo.projeto ?? v.projeto.visivel },
        listas: v.listas.map((l) => ({ ...l, visivel: valor(corpo.listas, l.id, l.visivel) })),
        tarefas: v.tarefas.map((x) => ({ ...x, visivel: valor(corpo.tarefas, x.id, x.visivel) })),
      });
    }
    const r = await pedir<VisibilidadeNoPortal>("POST", `/projetos/${projetoId}/portal`, corpo);
    if (r.ok && r.dados) {
      setV(r.dados);
      setMensagem(null);
    } else {
      setV(antes);
      setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo." });
    }
  }

  if (!v) return null;
  const comAcesso = v.contatos.filter((k) => k.temAcesso);
  return (
    <details className="grid gap-3">
      <summary className="cursor-pointer text-sm font-medium text-texto-2">
        Portal do cliente {v.projeto.visivel ? "(visível)" : "(oculto)"}
      </summary>
      <Card className="mt-3 gap-3">
        <CardTitulo>O que o cliente vê</CardTitulo>
        <CardDescricao>
          O cliente vê só o que estiver marcado: o projeto, as listas (etapas) e, dentro delas, as tarefas.
          Nunca a descrição, os comentários da equipe nem o responsável.
        </CardDescricao>
        {!v.portalLigado && (
          <Aviso tipo="erro" texto="O portal do cliente está desligado em Atendimento > Configurações." />
        )}
        {mensagem && <Aviso {...mensagem} />}
        <Marca
          rotulo="Mostrar este projeto no portal"
          marcado={v.projeto.visivel}
          aoMudar={(visivel) => void marcar({ projeto: visivel })}
        />
        <div className="grid gap-3">
          {[...v.listas, { id: "", nome: "Sem lista", visivel: false }].map((l) => {
            const tarefas = v.tarefas.filter((t) => (t.listaId ?? "") === l.id);
            if (!l.id && tarefas.length === 0) return null;
            return (
              <fieldset key={l.id || "sem-lista"} className="grid gap-1.5 rounded-md border border-linha p-3">
                <legend className="px-1 text-sm font-medium">
                  {l.id ? (
                    <Marca
                      rotulo={`Etapa: ${l.nome}`}
                      marcado={l.visivel}
                      desligado={!v.projeto.visivel}
                      aoMudar={(visivel) => void marcar({ listas: [{ id: l.id, visivel }] })}
                    />
                  ) : (
                    <span className="text-texto-2">Sem lista (não aparece no portal)</span>
                  )}
                </legend>
                {tarefas.length === 0 && <span className="text-sm text-texto-2">Nenhuma tarefa.</span>}
                {tarefas.map((t) => (
                  <Marca
                    key={t.id}
                    rotulo={t.titulo}
                    marcado={t.visivel}
                    desligado={!v.projeto.visivel || !l.visivel}
                    aoMudar={(visivel) => void marcar({ tarefas: [{ id: t.id, visivel }] })}
                  />
                ))}
              </fieldset>
            );
          })}
        </div>
        <CardDescricao>
          {v.contatos.length === 0
            ? "O projeto não tem contatos: ligue o cliente ao projeto para ele ver."
            : comAcesso.length === 0
              ? "Nenhum contato do projeto entra no portal. Convide o cliente pela ficha do contato."
              : `Entram no portal: ${comAcesso.map((k) => k.nome).join(", ")}.`}
        </CardDescricao>
      </Card>
    </details>
  );
}

/** Na tarefa: o lado do cliente. */
export function PortalDaTarefa({
  tarefaId,
  anexos,
  podeEditar,
}: {
  tarefaId: string;
  anexos: AnexoNaTela[];
  podeEditar: boolean;
}) {
  const [dados, setDados] = useState<TarefaNoPortalParaAEquipe | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [pedindo, setPedindo] = useState(false);
  const [escolhidos, setEscolhidos] = useState<string[]>([]);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);

  const carregar = useCallback(async () => {
    const r = await pedir<TarefaNoPortalParaAEquipe>("GET", `/tarefas/${tarefaId}/portal`);
    setDados(r.ok ? (r.dados ?? null) : null);
  }, [tarefaId]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  // Sem nada do lado do cliente (oculta, sem entregas nem conversa), o cartão não aparece.
  if (!dados || (!dados.visivel && dados.entregas.length === 0 && dados.comentarios.length === 0))
    return null;
  const pendente = dados.entregas.find((e) => e.situacao === "pendente");
  const prontos = anexos.filter((a) => a.situacao === "disponivel");

  async function pedirAprovacao(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const recado = String(f.get("mensagem") ?? "").trim();
    setEnviando(true);
    const r = await pedir<{ emails: number }>("POST", `/tarefas/${tarefaId}/entregas`, {
      anexoIds: escolhidos,
      diasParaResponder: Number(f.get("dias") ?? DIAS_PARA_APROVAR_PADRAO),
      ...(recado ? { mensagem: recado } : {}),
    });
    setEnviando(false);
    if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo." });
    setPedindo(false);
    setEscolhidos([]);
    setMensagem({
      tipo: "ok",
      texto:
        r.dados?.emails === 0
          ? "Pedido feito, mas o e-mail não saiu. O cliente vê a entrega no portal."
          : "Pedido feito. O cliente recebeu o e-mail com o link.",
    });
    void carregar();
  }

  async function cancelar(entregaId: string) {
    if (!window.confirm("Cancelar o pedido de aprovação? O cliente deixa de ver esta entrega.")) return;
    const r = await pedir("POST", `/tarefas/${tarefaId}/entregas/${entregaId}/cancelar`);
    setMensagem(r.ok ? null : { tipo: "erro", texto: r.mensagem ?? "" });
    void carregar();
  }

  async function comentar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setEnviando(true);
    const r = await pedir<TarefaNoPortalParaAEquipe>("POST", `/tarefas/${tarefaId}/portal/comentarios`, {
      texto: texto.trim(),
    });
    setEnviando(false);
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    setTexto("");
    setDados(r.dados);
  }

  return (
    <Card className="gap-3" aria-label="Portal do cliente">
      <div className="flex flex-wrap items-center gap-2">
        <CardTitulo>Portal do cliente</CardTitulo>
        <span className="inline-flex items-center gap-1 text-sm text-texto-2">
          {dados.visivel ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
          {dados.visivel ? "O cliente vê esta tarefa" : "O cliente não vê esta tarefa"}
        </span>
      </div>
      {dados.motivo && <CardDescricao>{dados.motivo}</CardDescricao>}
      {mensagem && <Aviso {...mensagem} />}

      {dados.entregas.length > 0 && (
        <ul className="grid gap-2" aria-label="Entregas">
          {dados.entregas.map((e) => (
            <li key={e.id} className="grid gap-1 rounded-md border border-linha p-3 text-sm">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <strong>{NOMES_DAS_SITUACOES_DA_ENTREGA[e.situacao]}</strong>
                <span className="text-texto-2">
                  pedida por {e.pedidaPor.nome} em {quando(e.pedidaEm)}
                </span>
              </span>
              {e.anexos.length > 0 && <span>Arquivos: {e.anexos.map((a) => a.nome).join(", ")}</span>}
              {e.situacao === "pendente" && (
                <span className="text-texto-2">Responder até {quando(e.responderAte)}</span>
              )}
              {e.decididaPor && e.decididaEm && (
                <span className="text-texto-2">
                  {e.decididaPor.nome} em {quando(e.decididaEm)}
                  {e.comentario ? `: ${e.comentario}` : ""}
                </span>
              )}
              {e.situacao === "pendente" && podeEditar && (
                <Button
                  variant="fantasma"
                  size="pequeno"
                  className="justify-self-start"
                  onClick={() => void cancelar(e.id)}
                >
                  Cancelar o pedido
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {dados.visivel && podeEditar && !pendente && !pedindo && (
        <Button size="pequeno" className="justify-self-start" onClick={() => setPedindo(true)}>
          Pedir aprovação do cliente
        </Button>
      )}
      {pedindo && (
        <form
          className="grid gap-3 rounded-md border border-linha p-3"
          onSubmit={(e) => void pedirAprovacao(e)}
        >
          <fieldset className="grid gap-1.5">
            <legend className="text-sm font-medium">Arquivos da entrega</legend>
            {prontos.length === 0 && (
              <span className="text-sm text-texto-2">
                Nenhum anexo liberado nesta tarefa. Pode pedir sem arquivo.
              </span>
            )}
            {prontos.map((a) => (
              <Marca
                key={a.id}
                rotulo={a.nome}
                marcado={escolhidos.includes(a.id)}
                aoMudar={(sim) => setEscolhidos((x) => (sim ? [...x, a.id] : x.filter((i) => i !== a.id)))}
              />
            ))}
          </fieldset>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Recado ao cliente (opcional)</span>
            <textarea
              name="mensagem"
              maxLength={5000}
              rows={3}
              className="rounded-md border border-linha bg-cartao px-3 py-2 text-base"
            />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Prazo para responder (dias)</span>
            <input
              name="dias"
              type="number"
              min={1}
              max={60}
              defaultValue={DIAS_PARA_APROVAR_PADRAO}
              className="w-24 rounded-md border border-linha bg-cartao px-3 py-2 text-base"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="pequeno" disabled={enviando}>
              Mandar para o cliente
            </Button>
            <Button type="button" variant="fantasma" size="pequeno" onClick={() => setPedindo(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}

      {(dados.visivel || dados.comentarios.length > 0) && (
        <section className="grid gap-2" aria-label="Conversa com o cliente">
          <h3 className="text-sm font-medium">Conversa com o cliente</h3>
          {dados.comentarios.length === 0 && (
            <span className="text-sm text-texto-2">Nada ainda. O que escrever aqui, o cliente vê.</span>
          )}
          <ol className="grid gap-2">
            {dados.comentarios.map((c) => (
              <li
                key={c.id}
                className={cn(
                  "grid gap-0.5 rounded-md border p-2 text-sm",
                  c.autor.lado === "cliente"
                    ? "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-50"
                    : "border-linha",
                )}
              >
                <span className="text-xs text-texto-2">
                  {c.autor.nome}
                  {c.autor.lado === "cliente" ? " (cliente)" : ""} · {quando(c.criadoEm)}
                </span>
                <p className="whitespace-pre-wrap wrap-anywhere">{c.texto}</p>
              </li>
            ))}
          </ol>
          {podeEditar && dados.visivel && (
            <form className="grid gap-2" onSubmit={(e) => void comentar(e)}>
              <label htmlFor={`portal-comentario-${tarefaId}`} className="sr-only">
                Escrever para o cliente
              </label>
              <textarea
                id={`portal-comentario-${tarefaId}`}
                maxLength={10000}
                rows={2}
                value={texto}
                placeholder="Escrever para o cliente"
                onChange={(e) => setTexto(e.target.value)}
                className="rounded-md border border-linha bg-cartao px-3 py-2 text-base"
              />
              <Button
                type="submit"
                size="pequeno"
                className="justify-self-start"
                disabled={enviando || !texto.trim()}
              >
                <Send /> Mandar ao cliente
              </Button>
            </form>
          )}
        </section>
      )}
    </Card>
  );
}
