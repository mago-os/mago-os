/**
 * A visão "E-mails" em Conversas (M13-06, decisão 0157 item 10). À esquerda, as caixas da equipe com quantas trocas
 * esperam resposta, os Filtrados e os rascunhos; no meio, a lista com remetente, assunto, começo do texto, hora e
 * responsável; à direita, a troca inteira, com os anexos e a sugestão do agente. Escrever um novo, responder,
 * responder a todos, encaminhar, rascunho guardado sozinho, passar para um colega, resolver e buscar.
 *
 * O e-mail formatado aparece num quadro isolado (sem scripts), sem as imagens de fora até a pessoa pedir.
 */
import type {
  CaixaNaVisaoDeEmails,
  ConversaComContato,
  EmailFiltrado,
  MensagemDaConversa,
  ModoDoRascunho,
  PessoaNaConversa,
  RascunhoDeEmail,
  ResumoDaConversa,
  SugestaoDeResposta,
} from "@mago-os/contratos";
import {
  ArrowLeft,
  CircleCheck,
  FileText,
  Filter,
  Forward,
  Image as Imagem,
  Inbox,
  Mail,
  Paperclip,
  PenLine,
  Reply,
  ReplyAll,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { assuntoCom, destinatariosDaResposta, escreverEnderecos, lerEnderecos } from "@/emails";
import { cn } from "@/lib/utils";
import { dasPessoasDaConversa } from "@/pessoas-na-conversa";
import { pedir } from "@/tarefas";
import { useTempoReal } from "@/tempo-real";
import { usePessoas } from "./Tarefas";

type Aviso = { tipo: "erro" | "ok"; texto: string } | null;

/** O que está selecionado na coluna da esquerda. */
type Pasta =
  | { tipo: "caixa"; canalId: string | null }
  | { tipo: "filtrados"; canalId: string }
  | { tipo: "rascunhos" };

const SITUACOES = [
  { id: "esperando", nome: "Esperando resposta", situacoes: ["esperando_equipe"] },
  { id: "abertas", nome: "Abertas", situacoes: ["aberta", "esperando_equipe", "esperando_cliente"] },
  { id: "resolvidas", nome: "Resolvidas", situacoes: ["resolvida"] },
] as const;

const MOTIVOS: Record<EmailFiltrado["motivo"], string> = {
  propaganda: "Propaganda",
  resposta_automatica: "Resposta automática",
  aviso_de_sistema: "Aviso de sistema",
};

const quando = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const hoje = new Date();
  return d.toDateString() === hoje.toDateString()
    ? d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
};

const dataCompleta = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

function emBase64(arquivo: File): Promise<string> {
  return new Promise((ok, erro) => {
    const leitor = new FileReader();
    leitor.onload = () => ok(String(leitor.result).replace(/^data:[^,]*,/, ""));
    leitor.onerror = () => erro(leitor.error);
    leitor.readAsDataURL(arquivo);
  });
}

const classeDaPasta = (ativa: boolean) =>
  cn(
    "flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm",
    ativa ? "bg-tinta text-sobre-tinta" : "text-tinta hover:bg-suave",
  );

const classeDoFiltro = (ativo: boolean) =>
  cn(
    "shrink-0 rounded-md border px-2.5 py-1 text-[13px] font-medium",
    ativo
      ? "border-tinta bg-tinta text-sobre-tinta"
      : "border-linha text-texto-2 hover:bg-suave hover:text-tinta",
  );

/** O que a pessoa está escrevendo (novo, resposta ou encaminhamento). */
interface Escrita {
  modo: ModoDoRascunho;
  canalId: string;
  conversaId: string | null;
  mensagemId: string | null;
  rascunhoId: string | null;
  para: string;
  cc: string;
  assunto: string;
  texto: string;
}

export function VisaoDeEmails({
  euId,
  caixas,
  aoMudarCaixas,
  versao,
}: {
  euId: string;
  caixas: CaixaNaVisaoDeEmails[];
  aoMudarCaixas: () => void;
  versao: number;
}) {
  const [pasta, setPasta] = useState<Pasta>({ tipo: "caixa", canalId: null });
  const [situacao, setSituacao] = useState<(typeof SITUACOES)[number]["id"]>("abertas");
  const [texto, setTexto] = useState("");
  const [busca, setBusca] = useState("");
  const [trocas, setTrocas] = useState<ResumoDaConversa[] | null>(null);
  const [nomes, setNomes] = useState<Record<string, string>>({});
  const [rascunhos, setRascunhos] = useState<RascunhoDeEmail[]>([]);
  const [aberta, setAberta] = useState<string | null>(null);
  const [escrita, setEscrita] = useState<Escrita | null>(null);

  const daEmpresa = useMemo(() => new Set(caixas.map((c) => c.endereco.toLowerCase())), [caixas]);
  const paraEscrever = caixas.filter((c) => c.podeEscrever);

  const carregarRascunhos = useCallback(async () => {
    const r = await pedir<{ rascunhos: RascunhoDeEmail[] }>("GET", "/email/rascunhos");
    setRascunhos(r.dados?.rascunhos ?? []);
  }, []);

  const carregar = useCallback(async () => {
    if (pasta.tipo !== "caixa") return;
    const q = new URLSearchParams({ porEmail: "1" });
    // A busca olha todas as situações; sem busca, a aba escolhida.
    if (busca.length < 2)
      q.set("situacoes", SITUACOES.find((s) => s.id === situacao)?.situacoes.join(",") ?? "");
    else q.set("texto", busca);
    if (pasta.canalId) q.set("canal", pasta.canalId);
    const r = await pedir<{ conversas: ResumoDaConversa[]; pessoas?: PessoaNaConversa[] }>(
      "GET",
      `/conversas-com-contatos?${q.toString()}`,
    );
    setTrocas(r.ok ? (r.dados?.conversas ?? []) : []);
    setNomes(dasPessoasDaConversa(r.ok ? r.dados?.pessoas : []).nomes);
  }, [pasta, situacao, busca]);
  useEffect(() => {
    void carregar();
  }, [carregar, versao]);
  useEffect(() => {
    void carregarRascunhos();
  }, [carregarRascunhos]);

  function escreverNovo() {
    const canal =
      (pasta.tipo !== "rascunhos" && paraEscrever.find((c) => c.canalId === pasta.canalId)) ||
      paraEscrever[0];
    if (!canal) return;
    setAberta(null);
    setEscrita({
      modo: "novo",
      canalId: canal.canalId,
      conversaId: null,
      mensagemId: null,
      rascunhoId: null,
      para: "",
      cc: "",
      assunto: "",
      texto: "",
    });
  }

  function abrirRascunho(r: RascunhoDeEmail) {
    if (r.conversaId) setAberta(r.conversaId);
    else setAberta(null);
    setEscrita({
      modo: r.modo,
      canalId: r.canalId,
      conversaId: r.conversaId,
      mensagemId: r.mensagemId,
      rascunhoId: r.id,
      para: escreverEnderecos(r.para),
      cc: escreverEnderecos(r.cc),
      assunto: r.assunto ?? "",
      texto: r.texto ?? "",
    });
  }

  const totalEsperando = caixas.reduce((n, c) => n + c.esperando, 0);
  const lado = escrita || aberta || pasta.tipo === "filtrados";

  return (
    <main className="grid h-full min-h-0 md:grid-cols-[14rem_19rem_minmax(0,1fr)] xl:grid-cols-[15rem_22rem_minmax(0,1fr)]">
      {/* As caixas */}
      <nav
        aria-label="Caixas de e-mail"
        className={cn(
          "min-h-0 overflow-y-auto border-linha bg-cartao p-3 md:border-r",
          (lado || pasta.tipo === "rascunhos" || pasta.canalId) && "hidden md:block",
        )}
      >
        {paraEscrever.length > 0 && (
          <Button className="mb-3 w-full" onClick={escreverNovo}>
            <PenLine /> Escrever e-mail
          </Button>
        )}
        <ul className="grid gap-0.5">
          <li>
            <button
              type="button"
              className={classeDaPasta(pasta.tipo === "caixa" && pasta.canalId === null)}
              onClick={() => setPasta({ tipo: "caixa", canalId: null })}
            >
              <Inbox className="size-4 shrink-0" aria-hidden="true" />
              <span className="flex-1 truncate">Todas as caixas</span>
              {totalEsperando > 0 && <Contador n={totalEsperando} />}
            </button>
          </li>
          {caixas.map((c) => (
            <li key={c.canalId} className="grid gap-0.5">
              <button
                type="button"
                className={classeDaPasta(pasta.tipo === "caixa" && pasta.canalId === c.canalId)}
                onClick={() => setPasta({ tipo: "caixa", canalId: c.canalId })}
                title={c.endereco}
              >
                <Mail className="size-4 shrink-0" aria-hidden="true" />
                <span className="grid min-w-0 flex-1">
                  <span className="truncate">{c.nome}</span>
                  <span className="truncate text-xs opacity-70">{c.endereco}</span>
                </span>
                {c.esperando > 0 && <Contador n={c.esperando} />}
              </button>
              {c.filtrados > 0 && (
                <button
                  type="button"
                  className={cn(
                    classeDaPasta(pasta.tipo === "filtrados" && pasta.canalId === c.canalId),
                    "py-1 pl-8 text-[13px]",
                  )}
                  onClick={() => {
                    setAberta(null);
                    setEscrita(null);
                    setPasta({ tipo: "filtrados", canalId: c.canalId });
                  }}
                >
                  <Filter className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="flex-1">Filtrados</span>
                  <span className="text-xs opacity-70">{c.filtrados}</span>
                </button>
              )}
            </li>
          ))}
          <li>
            <button
              type="button"
              className={classeDaPasta(pasta.tipo === "rascunhos")}
              onClick={() => {
                void carregarRascunhos();
                setPasta({ tipo: "rascunhos" });
              }}
            >
              <FileText className="size-4 shrink-0" aria-hidden="true" />
              <span className="flex-1">Rascunhos</span>
              {rascunhos.length > 0 && <span className="text-xs opacity-70">{rascunhos.length}</span>}
            </button>
          </li>
        </ul>
        <Assinaturas caixas={caixas.filter((c) => c.podeEditar)} aoMudar={aoMudarCaixas} />
      </nav>

      {/* A lista */}
      <section
        aria-label="Lista de e-mails"
        className={cn("flex min-h-0 flex-col border-linha bg-cartao md:border-r", lado && "hidden md:flex")}
      >
        <div className="grid shrink-0 gap-3 border-b border-linha p-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="grid size-8 place-items-center rounded-md hover:bg-suave md:hidden"
              aria-label="Voltar para as caixas"
              onClick={() => setPasta({ tipo: "caixa", canalId: null })}
            >
              <ArrowLeft className="size-4" />
            </button>
            <h2 className="truncate text-lg font-bold tracking-tight">
              {pasta.tipo === "rascunhos"
                ? "Rascunhos"
                : pasta.tipo === "filtrados"
                  ? "Filtrados"
                  : (caixas.find((c) => c.canalId === pasta.canalId)?.nome ?? "Todas as caixas")}
            </h2>
          </div>
          {pasta.tipo === "caixa" && (
            <>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  setBusca(texto.trim());
                }}
              >
                <label className="sr-only" htmlFor="busca-emails">
                  Buscar e-mails
                </label>
                <input
                  id="busca-emails"
                  className="h-9 min-w-0 flex-1 rounded-md border border-linha bg-cartao px-3 text-sm"
                  placeholder="Pessoa, assunto ou texto"
                  value={texto}
                  onChange={(e) => {
                    setTexto(e.target.value);
                    if (!e.target.value.trim()) setBusca("");
                  }}
                />
                <Button type="submit" variant="contorno" size="icone" className="size-9" aria-label="Buscar">
                  <Search />
                </Button>
              </form>
              {busca.length < 2 && (
                <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Situação">
                  {SITUACOES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      role="tab"
                      aria-selected={situacao === s.id}
                      className={classeDoFiltro(situacao === s.id)}
                      onClick={() => setSituacao(s.id)}
                    >
                      {s.nome}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {pasta.tipo === "rascunhos" ? (
            <ListaDeRascunhos
              rascunhos={rascunhos}
              caixas={caixas}
              aoAbrir={abrirRascunho}
              aoApagar={async (id) => {
                await pedir("DELETE", `/email/rascunhos/${id}`);
                if (escrita?.rascunhoId === id) setEscrita(null);
                void carregarRascunhos();
              }}
            />
          ) : pasta.tipo === "filtrados" ? (
            <p className="p-4 text-sm text-texto-2">
              Propaganda, respostas automáticas e avisos de sistema ficam aqui por 30 dias, sem abrir conversa
              e sem passar pelo agente.
            </p>
          ) : (
            <ListaDeTrocas
              trocas={trocas}
              euId={euId}
              nomes={nomes}
              aberta={aberta}
              aoAbrir={(id) => {
                setEscrita(null);
                setAberta(id);
              }}
            />
          )}
        </div>
      </section>

      {/* A troca, o que se escreve ou os filtrados */}
      <section aria-label="E-mail aberto" className={cn("min-h-0 min-w-0", !lado && "hidden md:block")}>
        {pasta.tipo === "filtrados" && !escrita && !aberta ? (
          <Filtrados
            canalId={pasta.canalId}
            aoVoltar={() => setPasta({ tipo: "caixa", canalId: pasta.canalId })}
            aoLiberar={(conversaId) => {
              aoMudarCaixas();
              setPasta({ tipo: "caixa", canalId: pasta.canalId });
              setAberta(conversaId);
            }}
          />
        ) : escrita && !escrita.conversaId ? (
          <Escrever
            escrita={escrita}
            caixas={paraEscrever}
            aoMudar={setEscrita}
            aoFechar={() => {
              setEscrita(null);
              void carregarRascunhos();
            }}
            aoEnviar={(conversaId) => {
              setEscrita(null);
              setAberta(conversaId);
              void carregarRascunhos();
              void carregar();
            }}
          />
        ) : aberta ? (
          <TrocaAberta
            key={aberta}
            id={aberta}
            euId={euId}
            versao={versao}
            daEmpresa={daEmpresa}
            escrita={escrita?.conversaId === aberta ? escrita : null}
            aoEscrever={setEscrita}
            aoVoltar={() => {
              setAberta(null);
              setEscrita(null);
            }}
            aoMudar={() => {
              void carregar();
              aoMudarCaixas();
              void carregarRascunhos();
            }}
            caixas={paraEscrever}
          />
        ) : (
          <div className="grid h-full place-items-center p-6 text-center text-sm text-texto-2">
            <span className="grid justify-items-center gap-2">
              <Mail className="size-8 opacity-60" aria-hidden="true" />
              Escolha um e-mail na lista.
            </span>
          </div>
        )}
      </section>
    </main>
  );
}

function Contador({ n }: { n: number }) {
  return (
    <span
      className="min-w-5 rounded-full bg-aviso px-1.5 text-center text-xs font-semibold text-tinta"
      title="Esperando resposta"
    >
      {n}
    </span>
  );
}

function ListaDeTrocas({
  trocas,
  euId,
  nomes,
  aberta,
  aoAbrir,
}: {
  trocas: ResumoDaConversa[] | null;
  euId: string;
  nomes: Record<string, string>;
  aberta: string | null;
  aoAbrir: (id: string) => void;
}) {
  if (trocas === null) return <p className="p-4 text-sm text-texto-2">Carregando...</p>;
  if (trocas.length === 0) return <p className="p-4 text-sm text-texto-2">Nenhum e-mail aqui.</p>;
  const responsavel = (c: ConversaComContato) =>
    c.donoId
      ? c.donoId === euId
        ? "Você"
        : (nomes[c.donoId] ?? "Alguém da equipe")
      : c.comAgente
        ? "Agente"
        : "Sem responsável";
  return (
    <ul className="divide-y divide-linha">
      {trocas.map(({ conversa: c, ultimaMensagem: u }) => {
        const esta = aberta === c.id;
        const esperando = c.situacao === "esperando_equipe";
        return (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => aoAbrir(c.id)}
              aria-current={esta ? "true" : undefined}
              className={cn(
                "relative grid w-full gap-0.5 px-3 py-3 text-left text-sm hover:bg-suave",
                esta &&
                  "bg-suave before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-tinta",
              )}
            >
              <span className="flex items-center justify-between gap-2">
                <span className={cn("truncate", esperando ? "font-bold" : "font-medium")}>
                  {c.contatoNome}
                </span>
                <span className="shrink-0 text-xs text-texto-2">
                  {quando(c.ultimaMensagemEm ?? c.abertaEm)}
                </span>
              </span>
              <span className={cn("truncate", esperando && "font-semibold")}>
                {c.assunto || "(sem assunto)"}
              </span>
              <span className="truncate text-texto-2">{u?.trecho ?? ""}</span>
              <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-texto-2">
                <span className="inline-flex items-center gap-1">
                  {c.comAgente && !c.donoId ? (
                    <Sparkles className="size-3 text-agente" aria-hidden="true" />
                  ) : (
                    <UserRound className="size-3" aria-hidden="true" />
                  )}
                  <span className="sr-only">Responsável: </span>
                  {responsavel(c)}
                </span>
                <span className="truncate">{c.canal.nome}</span>
                {c.situacao === "resolvida" && (
                  <span className="inline-flex items-center gap-1 text-ok">
                    <CircleCheck className="size-3" aria-hidden="true" /> Resolvido
                  </span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

const NOMES_DO_MODO: Record<ModoDoRascunho, string> = {
  novo: "Novo",
  responder: "Resposta",
  responder_a_todos: "Resposta a todos",
  encaminhar: "Encaminhado",
};

function ListaDeRascunhos({
  rascunhos,
  caixas,
  aoAbrir,
  aoApagar,
}: {
  rascunhos: RascunhoDeEmail[];
  caixas: CaixaNaVisaoDeEmails[];
  aoAbrir: (r: RascunhoDeEmail) => void;
  aoApagar: (id: string) => Promise<void>;
}) {
  if (rascunhos.length === 0) return <p className="p-4 text-sm text-texto-2">Nenhum rascunho.</p>;
  return (
    <ul className="divide-y divide-linha">
      {rascunhos.map((r) => (
        <li key={r.id} className="flex items-start gap-2 px-3 py-3 text-sm">
          <button type="button" className="grid min-w-0 flex-1 gap-0.5 text-left" onClick={() => aoAbrir(r)}>
            <span className="flex items-center justify-between gap-2">
              <span className="truncate font-medium">
                {r.para.length > 0 ? escreverEnderecos(r.para) : "(sem destinatário)"}
              </span>
              <span className="shrink-0 text-xs text-texto-2">{quando(r.atualizadoEm)}</span>
            </span>
            <span className="truncate">{r.assunto || "(sem assunto)"}</span>
            <span className="truncate text-xs text-texto-2">
              {NOMES_DO_MODO[r.modo]} · {caixas.find((c) => c.canalId === r.canalId)?.nome ?? "Caixa"}
            </span>
          </button>
          <button
            type="button"
            className="grid size-8 shrink-0 place-items-center rounded-md text-texto-2 hover:bg-suave hover:text-perigo"
            aria-label="Descartar o rascunho"
            onClick={() => {
              if (confirm("Descartar este rascunho?")) void aoApagar(r.id);
            }}
          >
            <Trash2 className="size-4" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function Filtrados({
  canalId,
  aoVoltar,
  aoLiberar,
}: {
  canalId: string;
  aoVoltar: () => void;
  aoLiberar: (conversaId: string) => void;
}) {
  const [lista, setLista] = useState<EmailFiltrado[] | null>(null);
  const [aviso, setAviso] = useState<Aviso>(null);
  useEffect(() => {
    void pedir<{ filtrados: EmailFiltrado[] }>("GET", "/email/filtrados").then((r) =>
      setLista((r.dados?.filtrados ?? []).filter((f) => f.canalId === canalId)),
    );
  }, [canalId]);
  async function liberar(f: EmailFiltrado) {
    const r = await pedir<{ conversaId: string }>("POST", `/email/filtrados/${f.id}/liberar`);
    if (r.ok && r.dados) aoLiberar(r.dados.conversaId);
    else setAviso({ tipo: "erro", texto: r.mensagem ?? "Não deu para liberar agora." });
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-linha p-3">
        <button
          type="button"
          className="grid size-8 place-items-center rounded-md hover:bg-suave md:hidden"
          aria-label="Voltar"
          onClick={aoVoltar}
        >
          <ArrowLeft className="size-4" />
        </button>
        <h2 className="text-lg font-bold tracking-tight">Filtrados</h2>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {aviso && <p className="mb-2 text-sm text-perigo">{aviso.texto}</p>}
        {lista === null && <p className="text-sm text-texto-2">Carregando...</p>}
        {lista?.length === 0 && <p className="text-sm text-texto-2">Nada filtrado nesta caixa.</p>}
        <ul className="grid gap-2">
          {lista?.map((f) => (
            <li key={f.id} className="grid gap-1 rounded-lg border border-linha bg-cartao p-3 text-sm">
              <span className="flex items-center justify-between gap-2">
                <span className="truncate font-medium">{f.de.nome || f.de.endereco}</span>
                <span className="shrink-0 text-xs text-texto-2">{quando(f.recebidoEm)}</span>
              </span>
              <span className="truncate">{f.assunto || "(sem assunto)"}</span>
              {f.inicio && <span className="line-clamp-2 text-texto-2">{f.inicio}</span>}
              <span className="flex items-center justify-between gap-2">
                <span className="text-xs text-texto-2">
                  {MOTIVOS[f.motivo]} · sai em {new Date(f.apagarEm).toLocaleDateString("pt-BR")}
                </span>
                <Button size="pequeno" variant="contorno" onClick={() => void liberar(f)}>
                  Não é {MOTIVOS[f.motivo].toLowerCase()}: abrir conversa
                </Button>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** As assinaturas das caixas que a pessoa pode mudar (no fim dos e-mails que saem). */
function Assinaturas({ caixas, aoMudar }: { caixas: CaixaNaVisaoDeEmails[]; aoMudar: () => void }) {
  const [editando, setEditando] = useState<string | null>(null);
  const [texto, setTexto] = useState("");
  const [aviso, setAviso] = useState<Aviso>(null);
  if (caixas.length === 0) return null;
  async function salvar(canalId: string) {
    const r = await pedir("POST", `/canais/${canalId}/email`, { assinaturaDoEmail: texto.trim() || null });
    if (r.ok) {
      setEditando(null);
      setAviso({ tipo: "ok", texto: "Assinatura guardada." });
      aoMudar();
    } else setAviso({ tipo: "erro", texto: r.mensagem ?? "Não deu para guardar." });
  }
  return (
    <details className="mt-4 border-t border-linha pt-3 text-sm">
      <summary className="cursor-pointer text-texto-2">Assinaturas das caixas</summary>
      <ul className="mt-2 grid gap-2">
        {caixas.map((c) => (
          <li key={c.canalId} className="grid gap-1">
            <span className="text-[13px] font-medium">{c.nome}</span>
            {editando === c.canalId ? (
              <>
                <label className="sr-only" htmlFor={`assinatura-${c.canalId}`}>
                  Assinatura de {c.nome}
                </label>
                <textarea
                  id={`assinatura-${c.canalId}`}
                  className="min-h-20 rounded-md border border-linha bg-cartao p-2 text-[13px]"
                  maxLength={2000}
                  value={texto}
                  onChange={(e) => setTexto(e.target.value)}
                />
                <span className="flex gap-1">
                  <Button size="pequeno" onClick={() => void salvar(c.canalId)}>
                    Guardar
                  </Button>
                  <Button size="pequeno" variant="fantasma" onClick={() => setEditando(null)}>
                    Cancelar
                  </Button>
                </span>
              </>
            ) : (
              <button
                type="button"
                className="whitespace-pre-line rounded-md border border-dashed border-linha p-2 text-left text-[13px] text-texto-2 hover:bg-suave"
                onClick={() => {
                  setEditando(c.canalId);
                  setTexto(c.assinatura ?? "");
                  setAviso(null);
                }}
              >
                {c.assinatura || "Sem assinatura. Toque para escrever."}
              </button>
            )}
          </li>
        ))}
      </ul>
      {aviso && (
        <p className={cn("mt-2 text-[13px]", aviso.tipo === "erro" ? "text-perigo" : "text-ok")}>
          {aviso.texto}
        </p>
      )}
    </details>
  );
}

// A troca aberta ----------------------------------------------------------------------------------------------------

interface TrocaCompleta {
  conversa: ConversaComContato;
  mensagens: MensagemDaConversa[];
  pode: { responder: boolean; editar: boolean };
  sugestoes: SugestaoDeResposta[];
  pessoas?: PessoaNaConversa[];
}

function TrocaAberta({
  id,
  euId,
  versao,
  daEmpresa,
  escrita,
  aoEscrever,
  aoVoltar,
  aoMudar,
  caixas,
}: {
  id: string;
  euId: string;
  versao: number;
  daEmpresa: ReadonlySet<string>;
  escrita: Escrita | null;
  aoEscrever: (e: Escrita | null) => void;
  aoVoltar: () => void;
  aoMudar: () => void;
  caixas: CaixaNaVisaoDeEmails[];
}) {
  const [dados, setDados] = useState<TrocaCompleta | null | undefined>(undefined);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [passando, setPassando] = useState(false);
  const pessoas = usePessoas();

  const carregar = useCallback(async () => {
    const r = await pedir<TrocaCompleta>("GET", `/conversas-com-contatos/${id}`);
    setDados(r.ok ? (r.dados ?? null) : null);
  }, [id]);
  useEffect(() => {
    void carregar();
  }, [carregar, versao]);

  if (dados === undefined) return <p className="p-4 text-sm text-texto-2">Carregando...</p>;
  if (dados === null) return <p className="p-4 text-sm text-texto-2">Este e-mail não foi encontrado.</p>;
  const { conversa: c, mensagens, pode, sugestoes } = dados;
  const nomes = dasPessoasDaConversa(dados.pessoas).nomes;

  // Cada e-mail é uma mensagem com os cabeçalhos; os anexos que chegaram vêm logo depois, como mensagens próprias.
  const cartoes: { email: MensagemDaConversa; anexos: MensagemDaConversa[] }[] = [];
  const notas: MensagemDaConversa[] = [];
  for (const m of mensagens) {
    if (m.direcao === "interna") notas.push(m);
    else if (m.email || cartoes.length === 0 || !m.arquivo) cartoes.push({ email: m, anexos: [] });
    else cartoes.at(-1)?.anexos.push(m);
  }

  function comecar(modo: "responder" | "responder_a_todos" | "encaminhar", m?: MensagemDaConversa) {
    if (modo === "encaminhar") {
      aoEscrever({
        modo,
        canalId: c.canal.id,
        conversaId: null,
        mensagemId: m?.id ?? null,
        rascunhoId: null,
        para: "",
        cc: "",
        assunto: assuntoCom("Enc", m?.email?.assunto ?? c.assunto),
        texto: "",
      });
      return;
    }
    const d = destinatariosDaResposta(mensagens, modo === "responder_a_todos", daEmpresa);
    aoEscrever({
      modo,
      canalId: c.canal.id,
      conversaId: c.id,
      mensagemId: m?.id ?? null,
      rascunhoId: escrita?.rascunhoId ?? null,
      para: escreverEnderecos(d.para),
      cc: escreverEnderecos(d.cc),
      assunto: assuntoCom("Re", c.assunto),
      texto: escrita?.texto ?? "",
    });
  }

  async function acao(caminho: string, corpo?: unknown) {
    const r = await pedir("POST", `/conversas-com-contatos/${id}/${caminho}`, corpo);
    if (!r.ok) setAviso({ tipo: "erro", texto: r.mensagem ?? "Não deu certo agora." });
    else {
      setAviso(null);
      await carregar();
      aoMudar();
    }
  }

  const responsavel = c.donoId
    ? c.donoId === euId
      ? "Você"
      : (nomes[c.donoId] ?? "Alguém da equipe")
    : c.comAgente
      ? "Agente"
      : "Sem responsável";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="grid shrink-0 gap-2 border-b border-linha p-3">
        <div className="flex items-start gap-2">
          <button
            type="button"
            className="grid size-8 shrink-0 place-items-center rounded-md hover:bg-suave md:hidden"
            aria-label="Voltar para a lista"
            onClick={aoVoltar}
          >
            <ArrowLeft className="size-4" />
          </button>
          <div className="grid min-w-0 flex-1 gap-0.5">
            <h2 className="text-lg font-bold leading-snug tracking-tight">{c.assunto || "(sem assunto)"}</h2>
            <p className="truncate text-[13px] text-texto-2">
              {c.contatoNome} · {c.canal.nome} · {responsavel}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {pode.responder && c.situacao !== "resolvida" && (
            <>
              <Button size="pequeno" variant="contorno" onClick={() => comecar("responder")}>
                <Reply /> Responder
              </Button>
              <Button size="pequeno" variant="contorno" onClick={() => comecar("responder_a_todos")}>
                <ReplyAll /> Responder a todos
              </Button>
            </>
          )}
          {pode.responder && caixas.length > 0 && (
            <Button
              size="pequeno"
              variant="contorno"
              onClick={() => comecar("encaminhar", cartoes.at(-1)?.email)}
            >
              <Forward /> Encaminhar
            </Button>
          )}
          {pode.editar && (
            <Button size="pequeno" variant="contorno" onClick={() => setPassando((p) => !p)}>
              <UserRound /> Passar
            </Button>
          )}
          {pode.editar &&
            (c.situacao === "resolvida" ? (
              <Button size="pequeno" variant="contorno" onClick={() => void acao("reabrir")}>
                <RotateCcw /> Reabrir
              </Button>
            ) : (
              <Button size="pequeno" variant="contorno" onClick={() => void acao("resolver")}>
                <CircleCheck /> Resolver
              </Button>
            ))}
        </div>
        {passando && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-[13px]" htmlFor="passar-para">
              Passar para
            </label>
            <select
              id="passar-para"
              className="h-8 min-w-0 rounded-md border border-linha bg-cartao px-2 text-[13px]"
              defaultValue=""
              onChange={(e) => {
                if (!e.target.value) return;
                setPassando(false);
                void acao("passar", { pessoaId: e.target.value });
              }}
            >
              <option value="">Escolha uma pessoa</option>
              {pessoas
                .filter((p) => p.id !== c.donoId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome}
                  </option>
                ))}
            </select>
          </div>
        )}
        {aviso && <p className="text-sm text-perigo">{aviso.texto}</p>}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
        <ol className="grid gap-3">
          {cartoes.map(({ email: m, anexos }) => (
            <li key={m.id}>
              <CartaoDoEmail
                conversaId={id}
                m={m}
                anexos={anexos}
                quem={
                  m.autor === "agente" ? "Agente" : m.autorPessoaId ? (nomes[m.autorPessoaId] ?? null) : null
                }
                aoEncaminhar={pode.responder && caixas.length > 0 ? () => comecar("encaminhar", m) : null}
                aoTentar={async () => {
                  await acao(`mensagens/${m.id}/tentar`);
                }}
              />
            </li>
          ))}
        </ol>
        {notas.length > 0 && (
          <div className="mt-3 grid gap-2">
            {notas.map((n) => (
              <p key={n.id} className="rounded-lg border border-aviso/40 bg-aviso/10 p-2 text-[13px]">
                <span className="font-medium">Nota interna: </span>
                {n.texto}
              </p>
            ))}
          </div>
        )}
        {pode.responder &&
          sugestoes.map((s) => (
            <SugestaoDoAgente
              key={s.id}
              conversaId={id}
              s={s}
              aoMudar={() => {
                void carregar();
                aoMudar();
              }}
              aoEditar={(textoSugerido) => {
                comecar("responder_a_todos");
                const d = destinatariosDaResposta(mensagens, true, daEmpresa);
                aoEscrever({
                  modo: "responder_a_todos",
                  canalId: c.canal.id,
                  conversaId: c.id,
                  mensagemId: null,
                  rascunhoId: escrita?.rascunhoId ?? null,
                  para: escreverEnderecos(d.para),
                  cc: escreverEnderecos(d.cc),
                  assunto: assuntoCom("Re", c.assunto),
                  texto: textoSugerido,
                });
              }}
            />
          ))}
        {escrita && (
          <div className="mt-3">
            <Escrever
              escrita={escrita}
              caixas={caixas}
              aoMudar={aoEscrever}
              aoFechar={() => {
                aoEscrever(null);
                aoMudar();
              }}
              aoEnviar={() => {
                aoEscrever(null);
                void carregar();
                aoMudar();
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function CartaoDoEmail({
  conversaId,
  m,
  anexos,
  quem,
  aoEncaminhar,
  aoTentar,
}: {
  conversaId: string;
  m: MensagemDaConversa;
  anexos: MensagemDaConversa[];
  quem: string | null;
  aoEncaminhar: (() => void) | null;
  aoTentar: () => Promise<void>;
}) {
  const [formatado, setFormatado] = useState(!!m.temHtml);
  const e = m.email;
  const nomeDe = (p: { endereco: string; nome: string | null }) =>
    p.nome ? `${p.nome} <${p.endereco}>` : p.endereco;
  const todosOsAnexos = [...(m.arquivo ? [m] : []), ...anexos];
  return (
    <article
      className={cn(
        "grid gap-2 rounded-lg border border-linha bg-cartao p-3 text-sm",
        m.direcao === "saiu" && "border-l-4 border-l-tinta/40",
      )}
    >
      <header className="grid gap-0.5 text-[13px]">
        <div className="flex items-start justify-between gap-2">
          <span className="min-w-0 truncate font-semibold">
            {e ? nomeDe(e.de) : m.direcao === "saiu" ? "Enviado pela equipe" : "Cliente"}
            {quem && <span className="font-normal text-texto-2"> · por {quem}</span>}
          </span>
          <span className="shrink-0 text-xs text-texto-2">{dataCompleta(m.enviadaEm)}</span>
        </div>
        {e && e.para.length > 0 && (
          <span className="truncate text-texto-2">Para: {e.para.map(nomeDe).join(", ")}</span>
        )}
        {e && e.cc.length > 0 && (
          <span className="truncate text-texto-2">Cópia: {e.cc.map(nomeDe).join(", ")}</span>
        )}
        {m.entrega === "pendente" && <span className="text-texto-2">Enviando...</span>}
        {m.entrega === "falhou" && (
          <span className="flex flex-wrap items-center gap-2 text-perigo">
            Não foi enviado{m.motivoDaFalha ? `: ${m.motivoDaFalha}` : "."}
            <Button size="pequeno" variant="contorno" onClick={() => void aoTentar()}>
              Tentar de novo
            </Button>
          </span>
        )}
      </header>
      {formatado && m.temHtml ? (
        <EmailFormatado conversaId={conversaId} mensagemId={m.id} />
      ) : (
        <p className="whitespace-pre-wrap break-words">{m.texto}</p>
      )}
      {todosOsAnexos.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Anexos">
          {todosOsAnexos.map((a) => a.arquivo && <Anexo key={a.id} conversaId={conversaId} m={a} />)}
        </ul>
      )}
      <footer className="flex flex-wrap gap-1.5">
        {m.temHtml && (
          <Button
            size="pequeno"
            variant="fantasma"
            className="h-7 px-2"
            onClick={() => setFormatado((f) => !f)}
          >
            {formatado ? "Ver só o texto" : "Ver formatado"}
          </Button>
        )}
        {aoEncaminhar && (
          <Button size="pequeno" variant="fantasma" className="h-7 px-2" onClick={aoEncaminhar}>
            <Forward /> Encaminhar este
          </Button>
        )}
      </footer>
    </article>
  );
}

function Anexo({ conversaId, m }: { conversaId: string; m: MensagemDaConversa }) {
  const a = m.arquivo;
  if (!a) return null;
  const disponivel = a.situacao === "disponivel";
  async function abrir() {
    const r = await pedir<{ url: string }>("GET", `/conversas-com-contatos/${conversaId}/arquivos/${a?.id}`);
    if (r.dados?.url) window.open(r.dados.url, "_blank", "noopener");
  }
  return (
    <li>
      <button
        type="button"
        disabled={!disponivel}
        onClick={() => void abrir()}
        className="inline-flex max-w-64 items-center gap-1.5 rounded-md border border-linha px-2 py-1 text-[13px] hover:bg-suave disabled:opacity-60"
        title={disponivel ? "Abrir o anexo" : "Bloqueado pelo antivírus ou indisponível"}
      >
        <Paperclip className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">{a.nome}</span>
        {!disponivel && <span className="shrink-0 text-perigo">bloqueado</span>}
      </button>
    </li>
  );
}

/** O e-mail formatado, num quadro isolado: sem scripts e sem as imagens de fora até a pessoa pedir. */
function EmailFormatado({ conversaId, mensagemId }: { conversaId: string; mensagemId: string }) {
  const [imagens, setImagens] = useState(false);
  const [doc, setDoc] = useState<{ documento: string; temImagens: boolean } | null>(null);
  useEffect(() => {
    void pedir<{ documento: string; temImagens: boolean }>(
      "GET",
      `/conversas-com-contatos/${conversaId}/mensagens/${mensagemId}/html${imagens ? "?imagens=1" : ""}`,
    ).then((r) => setDoc(r.dados ?? null));
  }, [conversaId, mensagemId, imagens]);
  if (!doc) return <p className="text-texto-2">Carregando o e-mail...</p>;
  return (
    <div className="grid gap-1.5">
      {doc.temImagens && !imagens && (
        <p className="flex flex-wrap items-center gap-2 rounded-md bg-suave px-2 py-1.5 text-[13px] text-texto-2">
          <Imagem className="size-3.5" aria-hidden="true" />
          As imagens de fora estão escondidas (elas avisam o remetente de que o e-mail foi aberto).
          <Button size="pequeno" variant="contorno" className="h-7" onClick={() => setImagens(true)}>
            Mostrar imagens
          </Button>
        </p>
      )}
      <iframe
        title="E-mail formatado"
        sandbox="allow-popups allow-popups-to-escape-sandbox"
        referrerPolicy="no-referrer"
        srcDoc={doc.documento}
        className="h-96 w-full resize-y rounded-md border border-linha bg-white"
      />
    </div>
  );
}

function SugestaoDoAgente({
  conversaId,
  s,
  aoMudar,
  aoEditar,
}: {
  conversaId: string;
  s: SugestaoDeResposta;
  aoMudar: () => void;
  aoEditar: (texto: string) => void;
}) {
  const [aviso, setAviso] = useState<Aviso>(null);
  async function enviar() {
    const r = await pedir("POST", `/conversas-com-contatos/${conversaId}/sugestoes/${s.id}/enviar`, {});
    if (r.ok) aoMudar();
    else setAviso({ tipo: "erro", texto: r.mensagem ?? "Não deu para enviar." });
  }
  async function descartar() {
    const r = await pedir("POST", `/conversas-com-contatos/${conversaId}/sugestoes/${s.id}/descartar`);
    if (r.ok) aoMudar();
  }
  return (
    <section
      className="mt-3 grid gap-2 rounded-lg border border-agente/40 bg-agente/5 p-3 text-sm"
      aria-label="Sugestão do agente"
    >
      <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-agente-texto">
        <Sparkles className="size-3.5" aria-hidden="true" /> Sugestão do agente
      </span>
      <p className="whitespace-pre-wrap">{s.texto}</p>
      <span className="flex flex-wrap gap-1.5">
        <Button size="pequeno" onClick={() => void enviar()}>
          <Send /> Enviar a todos
        </Button>
        <Button size="pequeno" variant="contorno" onClick={() => aoEditar(s.texto)}>
          <PenLine /> Editar
        </Button>
        <Button size="pequeno" variant="fantasma" onClick={() => void descartar()}>
          <X /> Descartar
        </Button>
      </span>
      {aviso && <p className="text-[13px] text-perigo">{aviso.texto}</p>}
    </section>
  );
}

// Escrever ----------------------------------------------------------------------------------------------------------

const TITULO_DA_ESCRITA: Record<ModoDoRascunho, string> = {
  novo: "E-mail novo",
  responder: "Responder",
  responder_a_todos: "Responder a todos",
  encaminhar: "Encaminhar",
};

/** Escrever um e-mail: o rascunho é guardado sozinho enquanto a pessoa escreve. */
function Escrever({
  escrita,
  caixas,
  aoMudar,
  aoFechar,
  aoEnviar,
}: {
  escrita: Escrita;
  caixas: CaixaNaVisaoDeEmails[];
  aoMudar: (e: Escrita) => void;
  aoFechar: () => void;
  aoEnviar: (conversaId: string) => void;
}) {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [enviando, setEnviando] = useState(false);
  const [guardado, setGuardado] = useState<string | null>(null);
  const resposta = escrita.modo === "responder" || escrita.modo === "responder_a_todos";
  const caixa = caixas.find((c) => c.canalId === escrita.canalId);
  const atual = useRef(escrita);
  atual.current = escrita;
  const mudar = (parte: Partial<Escrita>) => aoMudar({ ...escrita, ...parte });

  // Guarda o rascunho 1,5 segundo depois da última letra.
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);
  const primeira = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: guarda quando o que a pessoa escreveu muda.
  useEffect(() => {
    if (primeira.current) {
      primeira.current = false;
      return;
    }
    if (espera.current) clearTimeout(espera.current);
    espera.current = setTimeout(() => void guardar(), 1500);
    return () => {
      if (espera.current) clearTimeout(espera.current);
    };
  }, [escrita.para, escrita.cc, escrita.assunto, escrita.texto, escrita.canalId]);

  async function guardar(): Promise<string | null> {
    const e = atual.current;
    if (!e.texto.trim() && !e.para.trim() && !e.assunto.trim()) return e.rascunhoId;
    const corpo = {
      canalId: e.canalId,
      conversaId: e.conversaId,
      modo: e.modo,
      mensagemId: e.mensagemId,
      para: lerEnderecos(e.para).enderecos.slice(0, 50),
      cc: lerEnderecos(e.cc).enderecos.slice(0, 50),
      assunto: e.assunto.slice(0, 300) || null,
      texto: e.texto.slice(0, 20000) || null,
    };
    const r = e.rascunhoId
      ? await pedir<{ rascunho: RascunhoDeEmail }>("PUT", `/email/rascunhos/${e.rascunhoId}`, corpo)
      : await pedir<{ rascunho: RascunhoDeEmail }>("POST", "/email/rascunhos", corpo);
    if (r.ok && r.dados) {
      const id = r.dados.rascunho.id;
      if (id !== atual.current.rascunhoId) aoMudar({ ...atual.current, rascunhoId: id });
      setGuardado(new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
      return id;
    }
    return e.rascunhoId;
  }

  async function descartar() {
    if (espera.current) clearTimeout(espera.current);
    if (escrita.rascunhoId) await pedir("DELETE", `/email/rascunhos/${escrita.rascunhoId}`);
    aoFechar();
  }

  async function enviar() {
    const para = lerEnderecos(escrita.para);
    const cc = lerEnderecos(escrita.cc);
    const ruins = [...para.ruins, ...cc.ruins];
    if (ruins.length > 0) return setAviso({ tipo: "erro", texto: `Confira o endereço ${ruins[0]}.` });
    if (para.enderecos.length === 0)
      return setAviso({ tipo: "erro", texto: "Escreva para quem vai o e-mail." });
    if (!escrita.texto.trim()) return setAviso({ tipo: "erro", texto: "Escreva o texto do e-mail." });
    if (!resposta && !escrita.assunto.trim()) return setAviso({ tipo: "erro", texto: "Escreva o assunto." });
    if (arquivo && arquivo.size > 25 * 1024 * 1024)
      return setAviso({ tipo: "erro", texto: "O arquivo precisa ter até 25 MB." });
    if (espera.current) clearTimeout(espera.current);
    setEnviando(true);
    setAviso(null);
    const anexo = arquivo
      ? {
          nome: arquivo.name,
          tipo: arquivo.type || "application/octet-stream",
          base64: await emBase64(arquivo),
        }
      : undefined;
    const r = resposta
      ? await pedir<{ mensagemId: string }>(
          "POST",
          `/conversas-com-contatos/${escrita.conversaId}/mensagens`,
          {
            texto: escrita.texto,
            destinatarios: { para: para.enderecos, cc: cc.enderecos },
            ...(anexo ? { arquivo: anexo } : {}),
            ...(escrita.rascunhoId ? { rascunhoId: escrita.rascunhoId } : {}),
          },
        )
      : await pedir<{ conversaId: string }>("POST", "/email/escrever", {
          canalId: escrita.canalId,
          para: para.enderecos,
          cc: cc.enderecos,
          assunto: escrita.assunto.trim(),
          texto: escrita.texto,
          ...(anexo ? { arquivo: anexo } : {}),
          ...(escrita.modo === "encaminhar" && escrita.mensagemId
            ? { encaminharMensagemId: escrita.mensagemId }
            : {}),
          ...(escrita.rascunhoId ? { rascunhoId: escrita.rascunhoId } : {}),
        });
    setEnviando(false);
    if (!r.ok) return setAviso({ tipo: "erro", texto: r.mensagem ?? "Não deu para enviar agora." });
    const dados = r.dados as { conversaId?: string } | undefined;
    aoEnviar(dados?.conversaId ?? escrita.conversaId ?? "");
  }

  const campo = "h-9 min-w-0 flex-1 rounded-md border border-linha bg-cartao px-2 text-sm";
  return (
    <section
      aria-label={TITULO_DA_ESCRITA[escrita.modo]}
      className={cn(
        "grid gap-2 bg-cartao p-3 text-sm",
        resposta ? "rounded-lg border border-linha" : "h-full content-start overflow-y-auto",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">{TITULO_DA_ESCRITA[escrita.modo]}</h2>
        <span className="text-xs text-texto-2">{guardado ? `Rascunho guardado às ${guardado}` : ""}</span>
      </div>
      {!resposta && (
        <div className="flex items-center gap-2">
          <label className="w-14 shrink-0 text-[13px] text-texto-2" htmlFor="escrever-caixa">
            De
          </label>
          <select
            id="escrever-caixa"
            className={campo}
            value={escrita.canalId}
            onChange={(e) => mudar({ canalId: e.target.value })}
          >
            {caixas.map((c) => (
              <option key={c.canalId} value={c.canalId}>
                {c.nome} ({c.endereco})
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="flex items-center gap-2">
        <label className="w-14 shrink-0 text-[13px] text-texto-2" htmlFor="escrever-para">
          Para
        </label>
        <input
          id="escrever-para"
          className={campo}
          value={escrita.para}
          placeholder="nome@empresa.com.br"
          onChange={(e) => mudar({ para: e.target.value })}
        />
      </div>
      <div className="flex items-center gap-2">
        <label className="w-14 shrink-0 text-[13px] text-texto-2" htmlFor="escrever-cc">
          Cópia
        </label>
        <input
          id="escrever-cc"
          className={campo}
          value={escrita.cc}
          onChange={(e) => mudar({ cc: e.target.value })}
        />
      </div>
      {!resposta && (
        <div className="flex items-center gap-2">
          <label className="w-14 shrink-0 text-[13px] text-texto-2" htmlFor="escrever-assunto">
            Assunto
          </label>
          <input
            id="escrever-assunto"
            className={campo}
            maxLength={300}
            value={escrita.assunto}
            onChange={(e) => mudar({ assunto: e.target.value })}
          />
        </div>
      )}
      <label className="sr-only" htmlFor="escrever-texto">
        Texto do e-mail
      </label>
      <textarea
        id="escrever-texto"
        className="min-h-40 rounded-md border border-linha bg-cartao p-2 text-sm"
        maxLength={20000}
        value={escrita.texto}
        placeholder={
          escrita.modo === "encaminhar"
            ? "Escreva algo antes do e-mail encaminhado (o original vai embaixo, com os anexos)."
            : ""
        }
        onChange={(e) => mudar({ texto: e.target.value })}
      />
      {caixa?.assinatura && (
        <p className="whitespace-pre-line text-[13px] text-texto-2">
          <span className="font-medium">Assinatura da caixa, no fim:</span> {caixa.assinatura}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => void enviar()} disabled={enviando}>
          <Send /> {enviando ? "Enviando..." : "Enviar"}
        </Button>
        <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-md border border-linha px-3 text-[13px] hover:bg-suave">
          <Paperclip className="size-4" aria-hidden="true" />
          {arquivo ? arquivo.name : "Anexar"}
          <input type="file" className="sr-only" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
        </label>
        {arquivo && (
          <Button
            size="pequeno"
            variant="fantasma"
            onClick={() => setArquivo(null)}
            aria-label="Tirar o anexo"
          >
            <X />
          </Button>
        )}
        <Button variant="fantasma" onClick={() => void guardar().then(() => aoFechar())}>
          Fechar e guardar
        </Button>
        <Button variant="fantasma" onClick={() => void descartar()}>
          <Trash2 /> Descartar
        </Button>
      </div>
      {aviso && (
        <p className={cn("text-[13px]", aviso.tipo === "erro" ? "text-perigo" : "text-ok")} role="alert">
          {aviso.texto}
        </p>
      )}
    </section>
  );
}

/** As caixas de e-mail que a pessoa vê (atualiza com o tempo real). Vazia: a visão E-mails não aparece. */
export function useCaixasDeEmail(): { caixas: CaixaNaVisaoDeEmails[] | null; recarregar: () => void } {
  const [caixas, setCaixas] = useState<CaixaNaVisaoDeEmails[] | null>(null);
  const carregar = useCallback(async () => {
    const r = await pedir<{ caixas: CaixaNaVisaoDeEmails[] }>("GET", "/email/caixas");
    // Uma falha passageira (sem conexão, muitos pedidos) não tira a visão de quem está escrevendo: fica a lista anterior.
    if (r.ok) setCaixas(r.dados?.caixas ?? []);
    else setCaixas((antes) => antes ?? []);
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);
  useTempoReal((aviso) => {
    if (aviso.tipo !== "conversa" && aviso.tipo !== "reconectou") return;
    if (espera.current) clearTimeout(espera.current);
    espera.current = setTimeout(() => void carregar(), 1000);
  });
  return { caixas, recarregar: () => void carregar() };
}
