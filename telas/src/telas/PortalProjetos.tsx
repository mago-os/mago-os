/**
 * Os projetos do cliente no portal (M11-09, decisão 0112): o resumo no início (as entregas que esperam o cliente), a
 * lista dos projetos, o projeto com as etapas e as tarefas visíveis e a página da tarefa, com as entregas (baixar os
 * arquivos, aprovar com o código que chega no e-mail ou pedir ajuste) e a conversa com a equipe. Celular primeiro.
 */
import {
  type EntregaNoPortal,
  type InicioDoPortal,
  NOMES_DAS_SITUACOES_DA_ENTREGA,
  NOMES_DAS_SITUACOES_DA_TAREFA_NO_PORTAL,
  type ProjetoAbertoNoPortal,
  type ProjetoNoPortal,
  type TarefaAbertaNoPortal,
  type TarefaNoPortal,
} from "@mago-os/contratos";
import { Check, ChevronLeft, FileText, FolderKanban, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { cn } from "@/lib/utils";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

const dia = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR");
const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

function Voltar({ href, texto }: { href: string; texto: string }) {
  return (
    <a
      href={href}
      className="flex items-center gap-1 justify-self-start text-sm text-texto-2 hover:underline"
    >
      <ChevronLeft className="size-4" /> {texto}
    </a>
  );
}

function SituacaoDaTarefa({ situacao }: { situacao: TarefaNoPortal["situacao"] }) {
  const cor =
    situacao === "concluida"
      ? "bg-emerald-100 text-emerald-900"
      : situacao === "em_andamento"
        ? "bg-sky-100 text-sky-900"
        : "bg-cinza-100 text-texto-2";
  return (
    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", cor)}>
      {NOMES_DAS_SITUACOES_DA_TAREFA_NO_PORTAL[situacao]}
    </span>
  );
}

/** O resumo no início: as entregas que esperam o cliente e o caminho para os projetos (só se ele tiver algum). */
export function ResumoDosProjetos({ base, endereco }: { base: string; endereco: string }) {
  const [inicio, setInicio] = useState<InicioDoPortal | null>(null);
  useEffect(() => {
    void pedir<{ inicio: InicioDoPortal }>("GET", `${base}/inicio`).then((r) => {
      if (r.ok && r.dados) setInicio(r.dados.inicio);
    });
  }, [base]);
  if (!inicio?.temProjetos) return null;
  return (
    <Card className="gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitulo>Meus projetos</CardTitulo>
        <Button asChild size="pequeno" variant="contorno">
          <a href={`/portal/${endereco}/projetos`}>
            <FolderKanban /> Ver projetos
          </a>
        </Button>
      </div>
      {inicio.entregasParaAprovar.length > 0 ? (
        <>
          <CardDescricao>Esperando a sua aprovação:</CardDescricao>
          <ul className="grid gap-2" aria-label="Entregas esperando você">
            {inicio.entregasParaAprovar.map((e) => (
              <li key={e.id}>
                <a
                  href={`/portal/${endereco}/tarefas/${e.tarefaId}`}
                  className="grid gap-1 rounded-md border border-amber-300 bg-cartao p-3 hover:border-tinta"
                >
                  <span className="font-medium">{e.tarefa}</span>
                  <span className="text-sm text-texto-2">
                    {e.projeto} · responda até {quando(e.responderAte)}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <CardDescricao>Nenhuma entrega esperando a sua aprovação.</CardDescricao>
      )}
    </Card>
  );
}

export function ListaDeProjetos({ base, endereco }: { base: string; endereco: string }) {
  const [projetos, setProjetos] = useState<ProjetoNoPortal[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    void pedir<{ projetos: ProjetoNoPortal[] }>("GET", `${base}/projetos`).then((r) => {
      if (r.ok && r.dados) setProjetos(r.dados.projetos);
      else setErro(r.mensagem ?? "Não deu para carregar os projetos.");
    });
  }, [base]);
  return (
    <>
      <Voltar href={`/portal/${endereco}`} texto="Início" />
      <h1 className="text-2xl font-bold tracking-tight">Meus projetos</h1>
      {erro && <Aviso tipo="erro" texto={erro} />}
      {projetos && projetos.length === 0 && <p className="text-texto-2">Nenhum projeto por aqui ainda.</p>}
      {projetos && projetos.length > 0 && (
        <ul className="grid gap-2" aria-label="Projetos">
          {projetos.map((p) => (
            <li key={p.id}>
              <a
                href={`/portal/${endereco}/projetos/${p.id}`}
                className="grid gap-2 rounded-md border border-linha bg-cartao p-3 hover:border-tinta"
              >
                <span className="flex items-center gap-2 font-medium">
                  <span
                    className="size-3 shrink-0 rounded-full"
                    style={{ backgroundColor: p.cor }}
                    aria-hidden
                  />
                  {p.nome}
                </span>
                <Progresso feitas={p.concluidas} total={p.tarefas} />
                {p.entregasParaAprovar > 0 && (
                  <strong className="text-sm text-amber-800 dark:text-amber-300">
                    {p.entregasParaAprovar === 1
                      ? "1 entrega esperando a sua aprovação"
                      : `${p.entregasParaAprovar} entregas esperando a sua aprovação`}
                  </strong>
                )}
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Progresso({ feitas, total }: { feitas: number; total: number }) {
  const pct = total === 0 ? 0 : Math.round((feitas / total) * 100);
  return (
    <span className="grid gap-1">
      <span className="h-2 overflow-hidden rounded-full bg-cinza-100" aria-hidden>
        <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
      </span>
      <span className="text-sm text-texto-2">
        {feitas} de {total} {total === 1 ? "tarefa concluída" : "tarefas concluídas"}
      </span>
    </span>
  );
}

export function ProjetoDoCliente({ base, endereco, id }: { base: string; endereco: string; id: string }) {
  const [aberto, setAberto] = useState<ProjetoAbertoNoPortal | null | undefined>(undefined);
  useEffect(() => {
    void pedir<ProjetoAbertoNoPortal>("GET", `${base}/projetos/${id}`).then((r) =>
      setAberto(r.ok ? (r.dados ?? null) : null),
    );
  }, [base, id]);
  if (aberto === undefined) return <div aria-busy="true" />;
  if (aberto === null)
    return (
      <>
        <Voltar href={`/portal/${endereco}/projetos`} texto="Meus projetos" />
        <p className="text-texto-2">Projeto não encontrado.</p>
      </>
    );
  const p = aberto.projeto;
  return (
    <>
      <Voltar href={`/portal/${endereco}/projetos`} texto="Meus projetos" />
      <div className="grid gap-2">
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: p.cor }} aria-hidden />
          {p.nome}
        </h1>
        {(p.inicio || p.fim) && (
          <p className="text-sm text-texto-2">
            {p.inicio ? `De ${dia(p.inicio)}` : ""}
            {p.fim ? ` até ${dia(p.fim)}` : ""}
          </p>
        )}
        <Progresso feitas={p.concluidas} total={p.tarefas} />
      </div>
      {aberto.etapas.length === 0 && <p className="text-texto-2">Nada para mostrar neste projeto ainda.</p>}
      {aberto.etapas.map((etapa) => (
        <section key={etapa.id} className="grid gap-2" aria-label={etapa.nome}>
          <h2 className="text-lg font-semibold">{etapa.nome}</h2>
          {etapa.tarefas.length === 0 ? (
            <p className="text-sm text-texto-2">Nenhuma tarefa nesta etapa.</p>
          ) : (
            <ul className="grid gap-2">
              {etapa.tarefas.map((t) => (
                <li key={t.id}>
                  <a
                    href={`/portal/${endereco}/tarefas/${t.id}`}
                    className={cn(
                      "grid gap-1 rounded-md border bg-cartao p-3 hover:border-tinta",
                      t.entregaParaAprovar ? "border-amber-300" : "border-linha",
                    )}
                  >
                    <span className="flex items-start justify-between gap-2">
                      <span className="min-w-0 font-medium">{t.titulo}</span>
                      <SituacaoDaTarefa situacao={t.situacao} />
                    </span>
                    {(t.prazo || t.entregaParaAprovar) && (
                      <span className="text-sm text-texto-2">
                        {t.prazo ? `Prazo: ${dia(t.prazo)}` : ""}
                        {t.entregaParaAprovar && (
                          <strong className="ml-1 text-amber-800 dark:text-amber-300">
                            {t.prazo ? "· " : ""}entrega esperando a sua aprovação
                          </strong>
                        )}
                      </span>
                    )}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </>
  );
}

/** A página da tarefa: as entregas (aprovar com código ou pedir ajuste) e a conversa com a equipe. */
export function TarefaDoCliente({ base, endereco, id }: { base: string; endereco: string; id: string }) {
  const [aberta, setAberta] = useState<TarefaAbertaNoPortal | null | undefined>(undefined);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);

  const carregar = () =>
    pedir<TarefaAbertaNoPortal>("GET", `${base}/tarefas/${id}`).then((r) =>
      setAberta(r.ok ? (r.dados ?? null) : null),
    );
  // biome-ignore lint/correctness/useExhaustiveDependencies: carrega quando muda a tarefa.
  useEffect(() => {
    void carregar();
  }, [base, id]);

  if (aberta === undefined) return <div aria-busy="true" />;
  if (aberta === null)
    return (
      <>
        <Voltar href={`/portal/${endereco}/projetos`} texto="Meus projetos" />
        <p className="text-texto-2">Tarefa não encontrada.</p>
      </>
    );

  async function comentar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setEnviando(true);
    const r = await pedir<TarefaAbertaNoPortal>("POST", `${base}/tarefas/${id}/comentarios`, {
      texto: texto.trim(),
    });
    setEnviando(false);
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo." });
    setTexto("");
    setAberta(r.dados);
    setMensagem(null);
  }

  const t = aberta.tarefa;
  return (
    <>
      <Voltar href={`/portal/${endereco}/projetos/${aberta.projeto.id}`} texto={aberta.projeto.nome} />
      <div className="grid gap-1">
        <div className="flex items-start justify-between gap-2">
          <h1 className="text-xl font-bold tracking-tight md:text-2xl">{t.titulo}</h1>
          <SituacaoDaTarefa situacao={t.situacao} />
        </div>
        <p className="text-sm text-texto-2">
          {aberta.etapa}
          {t.prazo ? ` · Prazo: ${dia(t.prazo)}` : ""}
        </p>
      </div>
      {mensagem && <Aviso {...mensagem} />}
      {aberta.entregas.map((e) => (
        <Entrega
          key={e.id}
          base={base}
          tarefaId={id}
          entrega={e}
          aoDecidir={(ok) => {
            setMensagem({ tipo: "ok", texto: ok });
            void carregar();
          }}
        />
      ))}
      <section className="grid gap-3" aria-label="Conversa com a equipe">
        <h2 className="text-lg font-semibold">Conversa</h2>
        {aberta.comentarios.length === 0 && (
          <p className="text-sm text-texto-2">
            Nenhuma mensagem ainda. Escreva abaixo se tiver alguma dúvida.
          </p>
        )}
        <ol className="grid gap-3">
          {aberta.comentarios.map((c) => (
            <li
              key={c.id}
              className={cn(
                "grid max-w-[90%] gap-1 rounded-lg border p-3",
                c.autor.lado === "cliente"
                  ? "justify-self-end border-linha bg-cartao"
                  : "justify-self-start border-sky-200 bg-sky-50 text-sky-950 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-50",
              )}
            >
              <span className="text-xs text-texto-2">
                {c.autor.nome} · {quando(c.criadoEm)}
              </span>
              <p className="whitespace-pre-wrap wrap-anywhere">{c.texto}</p>
            </li>
          ))}
        </ol>
        <Card className="gap-3">
          <form className="grid gap-3" onSubmit={(e) => void comentar(e)}>
            <label htmlFor="tarefa-comentario" className="text-sm font-medium">
              Escrever para a equipe
            </label>
            <textarea
              id="tarefa-comentario"
              required
              maxLength={10000}
              rows={3}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              className="w-full rounded-md border border-linha bg-cartao px-3 py-2 text-base outline-none focus-visible:border-tinta"
            />
            <Button type="submit" className="justify-self-start" disabled={enviando || !texto.trim()}>
              <Send /> Enviar
            </Button>
          </form>
        </Card>
      </section>
    </>
  );
}

function Entrega({
  base,
  tarefaId,
  entrega: e,
  aoDecidir,
}: {
  base: string;
  tarefaId: string;
  entrega: EntregaNoPortal;
  aoDecidir: (ok: string) => void;
}) {
  const [passo, setPasso] = useState<"ver" | "codigo" | "ajuste">("ver");
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [enviando, setEnviando] = useState(false);
  const pendente = e.situacao === "pendente";

  async function pedirCodigo() {
    setEnviando(true);
    const r = await pedir<{ message: string }>("POST", `${base}/entregas/${e.id}/codigo`);
    setEnviando(false);
    if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    setPasso("codigo");
    setMensagem({ tipo: "ok", texto: r.dados?.message ?? "Mandamos um código para o seu e-mail." });
  }

  async function aprovar(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const dados = new FormData(ev.currentTarget);
    const codigo = String(dados.get("codigo") ?? "").replace(/\D/g, "");
    const comentario = String(dados.get("comentario") ?? "").trim();
    setEnviando(true);
    const r = await pedir("POST", `${base}/entregas/${e.id}/aprovar`, {
      codigo,
      ...(comentario ? { comentario } : {}),
    });
    setEnviando(false);
    if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    aoDecidir("Entrega aprovada. Obrigado!");
  }

  async function pedirAjuste(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const comentario = String(new FormData(ev.currentTarget).get("comentario") ?? "").trim();
    setEnviando(true);
    const r = await pedir("POST", `${base}/entregas/${e.id}/ajuste`, { comentario });
    setEnviando(false);
    if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    aoDecidir("Pedido de ajuste enviado à equipe.");
  }

  return (
    <Card className={cn("gap-3", pendente && "border-amber-300")} aria-label="Entrega">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <CardTitulo>{pendente ? "Entrega para aprovar" : "Entrega"}</CardTitulo>
        <span className="text-xs text-texto-2">
          {NOMES_DAS_SITUACOES_DA_ENTREGA[e.situacao]} · {quando(e.decididaEm ?? e.pedidaEm)}
        </span>
      </div>
      {e.mensagem && <p className="whitespace-pre-wrap wrap-anywhere">{e.mensagem}</p>}
      {e.anexos.length > 0 && (
        <ul className="grid gap-1" aria-label="Arquivos da entrega">
          {e.anexos.map((a) => (
            <li key={a.id}>
              <a
                className="inline-flex items-center gap-1.5 text-sm underline underline-offset-2"
                href={`/api${base}/tarefas/${tarefaId}/anexos/${a.id}`}
                target="_blank"
                rel="noopener"
              >
                <FileText className="size-4" /> {a.nome}
              </a>
            </li>
          ))}
        </ul>
      )}
      {e.comentario && !pendente && (
        <CardDescricao>
          {e.situacao === "ajuste" ? "Ajuste pedido: " : "Seu recado: "}
          {e.comentario}
        </CardDescricao>
      )}
      {pendente && <CardDescricao>Responda até {quando(e.responderAte)}.</CardDescricao>}
      {mensagem && <Aviso {...mensagem} />}
      {pendente && passo === "ver" && (
        <div className="flex flex-wrap gap-2">
          <Button disabled={enviando} onClick={() => void pedirCodigo()}>
            <Check /> Aprovar
          </Button>
          <Button
            variant="contorno"
            disabled={enviando}
            onClick={() => {
              setMensagem(null);
              setPasso("ajuste");
            }}
          >
            Pedir ajuste
          </Button>
        </div>
      )}
      {pendente && passo === "codigo" && (
        <form className="grid gap-3" onSubmit={(ev) => void aprovar(ev)}>
          <Campo
            id={`entrega-codigo-${e.id}`}
            name="codigo"
            rotulo="Código que chegou no seu e-mail"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            required
          />
          <Campo
            id={`entrega-recado-${e.id}`}
            name="comentario"
            rotulo="Um recado (opcional)"
            maxLength={5000}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={enviando}>
              Confirmar a aprovação
            </Button>
            <Button type="button" variant="fantasma" onClick={() => setPasso("ver")}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
      {pendente && passo === "ajuste" && (
        <form className="grid gap-3" onSubmit={(ev) => void pedirAjuste(ev)}>
          <label htmlFor={`entrega-ajuste-${e.id}`} className="text-sm font-medium">
            O que precisa mudar?
          </label>
          <textarea
            id={`entrega-ajuste-${e.id}`}
            name="comentario"
            required
            maxLength={5000}
            rows={4}
            className="w-full rounded-md border border-linha bg-cartao px-3 py-2 text-base outline-none focus-visible:border-tinta"
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={enviando}>
              Mandar o pedido de ajuste
            </Button>
            <Button type="button" variant="fantasma" onClick={() => setPasso("ver")}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
