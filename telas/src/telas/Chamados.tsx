/**
 * Atendimento › Chamados (M11-03, decisão 0104): a lista com as visões prontas e os filtros, com o prazo de cada
 * chamado em cor, e a ficha do chamado: os dados à esquerda, a linha do tempo no centro e o contato, os vínculos e o
 * histórico ao lado. A ficha se atualiza sozinha (tempo real), para duas pessoas não responderem a mesma coisa.
 *
 * A resposta ao cliente sai pelo canal escolhido (a conversa ligada, o e-mail ou só o portal); a nota interna fica bem
 * diferente na hora de escrever (amarela e tracejada, como na caixa de conversas). A API confere tudo de novo.
 */

import {
  type AnexoDoChamado,
  CANAIS_DA_RESPOSTA,
  type CanalDaResposta,
  type CategoriaDeChamado,
  type ChamadoCompleto,
  type Fila,
  NOMES_DAS_PRIORIDADES_DO_CHAMADO,
  NOMES_DAS_SITUACOES_DO_CHAMADO,
  PRIORIDADES_DO_CHAMADO,
  type PrioridadeDoChamado,
  type RespostaProntaDoChamado,
  type ResumoDoChamado,
  type ResumoDoContato,
  SITUACOES_DO_CHAMADO,
  SITUACOES_ESCOLHIDAS,
  type SituacaoDoChamado,
} from "@mago-os/contratos";
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  FileText,
  ImageIcon,
  Paperclip,
  Plus,
  Settings,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PessoaDaEmpresa } from "@/acesso";
import { AvaliarResposta } from "@/componentes/AvaliarResposta";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { cn } from "@/lib/utils";
import { entregaDaResposta, nomeDoAutor, textoDoAcontecimento } from "@/linha-do-chamado";
import { irPara } from "@/navegacao";
import { CLASSES_DO_PRAZO, estadoDoPrazo } from "@/prazo-do-chamado";
import { pedir } from "@/tarefas";
import { useTempoReal } from "@/tempo-real";
import { Aviso } from "./Acesso";
import { linkParaMarcarReuniao } from "./Agenda";
import { LinkDeReuniao } from "./Agendamento";
import { HistoricoDoContato } from "./HistoricoDoContato";
import { SatisfacaoDoChamado } from "./PesquisaDeSatisfacao";
import { quando, usePessoas } from "./Tarefas";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;
const seletor = "h-11 min-w-0 max-w-full rounded-md border border-linha bg-cartao px-3 text-base";

const CLASSES_DA_SITUACAO: Record<SituacaoDoChamado, string> = {
  novo: "border-tinta/30 bg-suave text-tinta",
  aberto: "border-linha bg-cartao text-tinta",
  esperando_cliente: "border-linha bg-suave text-texto-2",
  esperando_terceiros: "border-linha bg-suave text-texto-2",
  resolvido: "border-ok/40 bg-ok/10 text-ok-texto",
  fechado: "border-linha bg-suave text-texto-3",
};

const NOMES_DOS_CANAIS: Record<CanalDaResposta, string> = {
  conversa: "Pela conversa",
  email: "Por e-mail",
  portal: "Só no portal",
};
const ENVIADA: Record<CanalDaResposta, string> = {
  conversa: "Resposta enviada pela conversa.",
  email: "Resposta na fila do e-mail: sai em instantes.",
  portal: "Resposta salva no chamado: o cliente vê no portal.",
};

const quandoAnexou = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

const tamanhoDoArquivo = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

function Selo({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** O prazo em cor, só enquanto o chamado está em andamento (resolvido e fechado não correm mais). */
export function SeloDoPrazo({ chamado }: { chamado: Pick<ResumoDoChamado, "prazo" | "situacao"> }) {
  if (chamado.situacao === "resolvido" || chamado.situacao === "fechado") return null;
  const estado = estadoDoPrazo(chamado.prazo);
  if (!estado) return null;
  return (
    <Selo className={CLASSES_DO_PRAZO[estado.cor]}>
      <span className="sr-only">Prazo: </span>
      {estado.texto}
    </Selo>
  );
}

function SeloDaSituacao({ situacao }: { situacao: SituacaoDoChamado }) {
  return <Selo className={CLASSES_DA_SITUACAO[situacao]}>{NOMES_DAS_SITUACOES_DO_CHAMADO[situacao]}</Selo>;
}

function SeloDaPrioridade({ prioridade }: { prioridade: PrioridadeDoChamado }) {
  if (prioridade === "normal") return null;
  return (
    <Selo
      className={
        prioridade === "urgente"
          ? "border-perigo/40 bg-perigo/10 text-perigo"
          : prioridade === "alta"
            ? "border-alerta/40 bg-alerta/10 text-alerta-texto"
            : "border-linha bg-suave text-texto-2"
      }
    >
      {NOMES_DAS_PRIORIDADES_DO_CHAMADO[prioridade]}
    </Selo>
  );
}

function useConfiguracao() {
  const [categorias, setCategorias] = useState<CategoriaDeChamado[]>([]);
  const [filas, setFilas] = useState<Fila[]>([]);
  useEffect(() => {
    void pedir<{ categorias: CategoriaDeChamado[] }>("GET", "/atendimento/categorias").then((r) =>
      setCategorias(r.dados?.categorias ?? []),
    );
    void pedir<{ filas: Fila[] }>("GET", "/atendimento/filas").then((r) => setFilas(r.dados?.filas ?? []));
  }, []);
  return { categorias, filas };
}

/** Procura um contato (ou só as organizações) pelo nome, e-mail ou telefone. */
function BuscarContato({
  id,
  rotulo,
  organizacao = false,
  aoEscolher,
}: {
  id: string;
  rotulo: string;
  organizacao?: boolean;
  aoEscolher: (c: ResumoDoContato | null) => void;
}) {
  const [texto, setTexto] = useState("");
  const [achados, setAchados] = useState<ResumoDoContato[]>([]);
  useEffect(() => {
    if (texto.trim().length < 2) return setAchados([]);
    const t = setTimeout(async () => {
      const q = new URLSearchParams({ texto: texto.trim() });
      if (organizacao) q.set("tipo", "organizacao");
      const r = await pedir<{ contatos: ResumoDoContato[] }>("GET", `/contatos?${q}`);
      setAchados((r.dados?.contatos ?? []).slice(0, 8));
    }, 250);
    return () => clearTimeout(t);
  }, [texto, organizacao]);
  return (
    <div className="relative grid gap-1.5">
      <Campo
        id={id}
        rotulo={rotulo}
        placeholder="Procure pelo nome, e-mail ou telefone"
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          if (!e.target.value.trim()) aoEscolher(null);
        }}
      />
      {achados.length > 0 && (
        <ul className="grid rounded-md border border-linha bg-cartao">
          {achados.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className="min-h-11 w-full px-3 text-left text-sm hover:bg-suave"
                onClick={() => {
                  aoEscolher(c);
                  setTexto(c.nome);
                  setAchados([]);
                }}
              >
                {c.nome}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** As categorias em ordem, com o caminho ("Financeiro > Segunda via"). */
function OpcoesDeCategoria({ categorias }: { categorias: CategoriaDeChamado[] }) {
  return (
    <>
      {categorias
        .filter((c) => c.ativa)
        .map((c) => (
          <option key={c.id} value={c.id}>
            {c.caminho}
          </option>
        ))}
    </>
  );
}

// ─── Lista ──────────────────────────────────────────────────────────────────────────────────────────────────────

const VISOES = ["meus", "minha_fila", "sem_responsavel", "hoje", "estourados", "todos"] as const;
type Visao = (typeof VISOES)[number];
const NOMES_DAS_VISOES: Record<Visao, string> = {
  meus: "Meus",
  minha_fila: "Da minha fila",
  sem_responsavel: "Sem responsável",
  hoje: "Vencendo hoje",
  estourados: "Estourados",
  todos: "Todos",
};

interface Filtros {
  situacao: string;
  prioridade: string;
  categoriaId: string;
  filaId: string;
  contato: ResumoDoContato | null;
  organizacao: ResumoDoContato | null;
  criadoDe: string;
  criadoAte: string;
  texto: string;
}

const FILTROS_VAZIOS: Filtros = {
  situacao: "em_andamento",
  prioridade: "",
  categoriaId: "",
  filaId: "",
  contato: null,
  organizacao: null,
  criadoDe: "",
  criadoAte: "",
  texto: "",
};

function consultaDaLista(visao: Visao, f: Filtros, euId: string): string {
  const q = new URLSearchParams();
  if (visao === "meus") q.set("responsavelPessoaId", euId);
  if (visao === "minha_fila") q.set("minhasFilas", "true");
  if (visao === "sem_responsavel") q.set("naFila", "true");
  if (visao === "hoje") q.set("prazo", "hoje");
  if (visao === "estourados") q.set("prazo", "estourado");
  if (f.situacao) q.set("situacao", f.situacao);
  if (f.prioridade) q.set("prioridade", f.prioridade);
  if (f.categoriaId) q.set("categoriaId", f.categoriaId);
  if (f.filaId) q.set("filaId", f.filaId);
  if (f.contato) q.set("contatoId", f.contato.id);
  if (f.organizacao) q.set("organizacaoId", f.organizacao.id);
  if (f.criadoDe) q.set("criadoDe", f.criadoDe);
  if (f.criadoAte) q.set("criadoAte", f.criadoAte);
  if (f.texto.trim()) q.set("texto", f.texto.trim());
  return q.toString();
}

function visaoDoEndereco(): Visao {
  const v = new URLSearchParams(window.location.search).get("visao");
  return (VISOES as readonly string[]).includes(v ?? "") ? (v as Visao) : "meus";
}

export function Chamados({
  euId,
  podeCriar,
  podeConfigurar,
}: {
  euId: string;
  podeCriar: boolean;
  podeConfigurar: boolean;
}) {
  const [visao, setVisao] = useState<Visao>(visaoDoEndereco);
  const [filtros, setFiltros] = useState<Filtros>(FILTROS_VAZIOS);
  const [chamados, setChamados] = useState<ResumoDoChamado[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);
  const { categorias, filas } = useConfiguracao();
  const consulta = consultaDaLista(visao, filtros, euId);

  const carregar = useCallback(async () => {
    const r = await pedir<{ chamados: ResumoDoChamado[] }>("GET", `/atendimento/chamados?${consulta}`);
    setErro(r.ok ? null : (r.mensagem ?? null));
    setChamados(r.dados?.chamados ?? []);
  }, [consulta]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  // Tempo real: um chamado mudou (ou a conexão voltou). Junta os avisos seguidos numa busca só.
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);
  useTempoReal((a) => {
    if (a.tipo !== "chamado" && a.tipo !== "reconectou") return;
    if (espera.current) clearTimeout(espera.current);
    espera.current = setTimeout(() => void carregar(), 300);
  });

  function escolherVisao(v: Visao) {
    setVisao(v);
    const url = new URL(window.location.href);
    url.searchParams.set("visao", v);
    window.history.replaceState(null, "", url);
  }
  const mudar = <K extends keyof Filtros>(k: K, valor: Filtros[K]) =>
    setFiltros((f) => ({ ...f, [k]: valor }));
  const filtrosUsados = Object.entries(filtros).filter(
    ([k, v]) => v && !(k === "situacao" && v === "em_andamento"),
  ).length;

  return (
    <main className="mx-auto grid max-w-5xl gap-4 px-4 py-5 md:py-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">Chamados</h1>
        <div className="flex flex-wrap gap-2">
          {podeCriar && (
            <Button onClick={() => setCriando(true)}>
              <Plus />
              Novo chamado
            </Button>
          )}
          <Button variant="contorno" asChild>
            <a href="/atendimento/painel">
              <BarChart3 />
              Painel
            </a>
          </Button>
          <Button variant="contorno" asChild>
            <a href="/atendimento/central">
              <BookOpen />
              Central de ajuda
            </a>
          </Button>
          <Button variant="contorno" asChild>
            <a href="/atendimento/configuracoes">
              <Settings />
              {podeConfigurar ? "Configurar" : "Configurações"}
            </a>
          </Button>
        </div>
      </div>
      {criando && <NovoChamado categorias={categorias} aoFechar={() => setCriando(false)} />}

      <fieldset className="flex flex-wrap gap-2" aria-label="Visões">
        {VISOES.map((v) => (
          <Button
            key={v}
            size="pequeno"
            variant={visao === v ? "principal" : "contorno"}
            aria-pressed={visao === v}
            onClick={() => escolherVisao(v)}
          >
            {NOMES_DAS_VISOES[v]}
          </Button>
        ))}
      </fieldset>

      <details className="rounded-lg border border-linha bg-cartao p-3">
        <summary className="cursor-pointer text-sm font-medium">
          Filtros{filtrosUsados ? ` (${filtrosUsados})` : ""}
        </summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Campo
            id="chamados-texto"
            rotulo="Procurar"
            placeholder="Título, contato ou número"
            value={filtros.texto}
            onChange={(e) => mudar("texto", e.target.value)}
          />
          <div className="grid gap-1.5">
            <label htmlFor="chamados-situacao" className="text-sm font-medium">
              Situação
            </label>
            <select
              id="chamados-situacao"
              className={seletor}
              value={filtros.situacao}
              onChange={(e) => mudar("situacao", e.target.value)}
            >
              <option value="em_andamento">Em andamento</option>
              <option value="">Todas</option>
              {SITUACOES_DO_CHAMADO.map((s) => (
                <option key={s} value={s}>
                  {NOMES_DAS_SITUACOES_DO_CHAMADO[s]}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="chamados-prioridade" className="text-sm font-medium">
              Prioridade
            </label>
            <select
              id="chamados-prioridade"
              className={seletor}
              value={filtros.prioridade}
              onChange={(e) => mudar("prioridade", e.target.value)}
            >
              <option value="">Todas</option>
              {PRIORIDADES_DO_CHAMADO.map((p) => (
                <option key={p} value={p}>
                  {NOMES_DAS_PRIORIDADES_DO_CHAMADO[p]}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="chamados-categoria" className="text-sm font-medium">
              Categoria
            </label>
            <select
              id="chamados-categoria"
              className={seletor}
              value={filtros.categoriaId}
              onChange={(e) => mudar("categoriaId", e.target.value)}
            >
              <option value="">Todas</option>
              <OpcoesDeCategoria categorias={categorias} />
            </select>
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="chamados-fila" className="text-sm font-medium">
              Fila
            </label>
            <select
              id="chamados-fila"
              className={seletor}
              value={filtros.filaId}
              onChange={(e) => mudar("filaId", e.target.value)}
            >
              <option value="">Todas</option>
              {filas.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nome}
                </option>
              ))}
            </select>
          </div>
          <BuscarContato id="chamados-contato" rotulo="Contato" aoEscolher={(c) => mudar("contato", c)} />
          <BuscarContato
            id="chamados-organizacao"
            rotulo="Organização"
            organizacao
            aoEscolher={(c) => mudar("organizacao", c)}
          />
          <Campo
            id="chamados-de"
            rotulo="Abertos a partir de"
            type="date"
            value={filtros.criadoDe}
            onChange={(e) => mudar("criadoDe", e.target.value)}
          />
          <Campo
            id="chamados-ate"
            rotulo="Abertos até"
            type="date"
            value={filtros.criadoAte}
            onChange={(e) => mudar("criadoAte", e.target.value)}
          />
        </div>
      </details>

      {erro && <Aviso tipo="erro" texto={erro} />}
      {chamados === null ? null : chamados.length === 0 ? (
        <p className="text-sm text-texto-2">Nenhum chamado nesta visão.</p>
      ) : (
        <ul className="grid gap-2" aria-label="Lista de chamados">
          {chamados.map((c) => (
            <li key={c.id}>
              <LinhaDaLista chamado={c} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

function LinhaDaLista({ chamado: c }: { chamado: ResumoDoChamado }) {
  return (
    <a
      href={`/atendimento/chamados/${c.id}`}
      className="grid gap-1.5 rounded-lg border border-linha bg-cartao p-3 hover:bg-suave"
    >
      <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="min-w-0 font-medium">
          <span className="text-texto-2">Nº {c.numero}</span> {c.titulo}
        </span>
        <SeloDoPrazo chamado={c} />
      </span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-texto-2">
        <span>
          {c.contato.nome}
          {c.organizacao ? ` · ${c.organizacao.nome}` : ""}
        </span>
        <span aria-hidden>·</span>
        <span>
          {c.naFila && c.situacao !== "fechado"
            ? `Na fila${c.fila ? ` ${c.fila.nome}` : ""}`
            : c.responsavel.nome}
        </span>
        {c.categoria && (
          <>
            <span aria-hidden>·</span>
            <span>{c.categoria.nome}</span>
          </>
        )}
        <SeloDaSituacao situacao={c.situacao} />
        <SeloDaPrioridade prioridade={c.prioridade} />
      </span>
    </a>
  );
}

function NovoChamado({ categorias, aoFechar }: { categorias: CategoriaDeChamado[]; aoFechar: () => void }) {
  const [escolhido, setEscolhido] = useState<{ id: string; nome: string } | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [enviando, setEnviando] = useState(false);

  async function criar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!escolhido) return setMensagem({ tipo: "erro", texto: "Escolha o contato." });
    const f = new FormData(e.currentTarget);
    const categoriaId = String(f.get("categoria"));
    const prioridade = String(f.get("prioridade"));
    const descricao = String(f.get("descricao")).trim();
    setEnviando(true);
    const r = await pedir<{ chamado: { id: string } }>("POST", "/atendimento/chamados", {
      titulo: String(f.get("titulo")).trim(),
      contatoId: escolhido.id,
      ...(descricao ? { descricao } : {}),
      ...(categoriaId ? { categoriaId } : {}),
      ...(prioridade ? { prioridade } : {}),
    });
    setEnviando(false);
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    irPara(`/atendimento/chamados/${r.dados.chamado.id}`);
  }

  return (
    <Card className="gap-3">
      <CardTitulo>Novo chamado</CardTitulo>
      <form className="grid gap-3" onSubmit={(e) => void criar(e)}>
        <Campo id="chamado-titulo" name="titulo" rotulo="Do que se trata" required maxLength={200} />
        <BuscarContato id="chamado-contato" rotulo="Contato" aoEscolher={setEscolhido} />
        <div className="grid gap-1.5">
          <label htmlFor="chamado-descricao" className="text-sm font-medium">
            Descrição (opcional)
          </label>
          <textarea
            id="chamado-descricao"
            name="descricao"
            rows={3}
            maxLength={10000}
            className="rounded-md border border-linha bg-cartao px-3 py-2 text-base"
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <label htmlFor="chamado-categoria" className="text-sm font-medium">
              Categoria
            </label>
            <select id="chamado-categoria" name="categoria" className={seletor} defaultValue="">
              <option value="">Sem categoria</option>
              <OpcoesDeCategoria categorias={categorias} />
            </select>
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="chamado-prioridade" className="text-sm font-medium">
              Prioridade
            </label>
            <select id="chamado-prioridade" name="prioridade" className={seletor} defaultValue="">
              <option value="">A da categoria (ou normal)</option>
              {PRIORIDADES_DO_CHAMADO.map((p) => (
                <option key={p} value={p}>
                  {NOMES_DAS_PRIORIDADES_DO_CHAMADO[p]}
                </option>
              ))}
            </select>
          </div>
        </div>
        {mensagem && <Aviso {...mensagem} />}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={enviando}>
            Abrir chamado
          </Button>
          <Button type="button" variant="contorno" onClick={aoFechar}>
            Cancelar
          </Button>
        </div>
      </form>
    </Card>
  );
}

// ─── Ficha ──────────────────────────────────────────────────────────────────────────────────────────────────────

export function PaginaDoChamado({
  id,
  euId,
  podeCriar,
  podeEditar,
  podeCriarTarefa,
  podeConfigurar = false,
}: {
  id: string;
  euId: string;
  podeCriar: boolean;
  podeEditar: boolean;
  podeCriarTarefa: boolean;
  /** O administrador e o gestor do atendimento apagam qualquer anexo (decisão 0119). */
  podeConfigurar?: boolean;
}) {
  const [ficha, setFicha] = useState<ChamadoCompleto | null | undefined>(undefined);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [acao, setAcao] = useState<"juntar" | "dividir" | "tarefa" | null>(null);
  const pessoas = usePessoas();
  const { categorias, filas } = useConfiguracao();

  const carregar = useCallback(async () => {
    const r = await pedir<ChamadoCompleto>("GET", `/atendimento/chamados/${id}`);
    setFicha(r.ok ? (r.dados ?? null) : null);
  }, [id]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  // Tempo real (M8-04): o chamado, uma conversa ligada a ele ou a conexão que voltou.
  const conversas = ficha?.chamado.conversaIds ?? [];
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);
  useTempoReal((a) => {
    const dele =
      a.tipo === "reconectou" ||
      (a.tipo === "chamado" && a.id === id) ||
      (a.tipo === "conversa" && conversas.includes(a.id));
    if (!dele) return;
    if (espera.current) clearTimeout(espera.current);
    espera.current = setTimeout(() => void carregar(), 300);
  });

  if (ficha === undefined) return null;
  if (ficha === null)
    return (
      <main className="px-4 py-8 text-sm text-texto-2">Chamado não encontrado entre os que você vê.</main>
    );
  const ch = ficha.chamado;
  const fechado = ch.situacao === "fechado";

  function terminou(texto: string) {
    setAcao(null);
    setMensagem({ tipo: "ok", texto });
    void carregar();
  }

  async function mudar(corpo: Record<string, unknown>, texto: string) {
    const r = await pedir("POST", `/atendimento/chamados/${id}`, corpo);
    setMensagem(r.ok ? { tipo: "ok", texto } : { tipo: "erro", texto: r.mensagem ?? "" });
    void carregar();
  }

  return (
    <main className="mx-auto grid max-w-6xl gap-4 px-4 py-5 md:py-8">
      <a
        href="/atendimento/chamados"
        className="flex items-center gap-1 text-sm text-texto-2 hover:underline"
      >
        <ArrowLeft className="size-4" /> Chamados
      </a>
      <header className="grid gap-1.5">
        <h1 className="text-2xl font-bold tracking-tight">
          <span className="text-texto-2">Nº {ch.numero}</span> {ch.titulo}
        </h1>
        <div className="flex flex-wrap items-center gap-2 text-sm text-texto-2">
          <a href={`/contatos/${ch.contato.id}`} className="underline-offset-2 hover:underline">
            {ch.contato.nome}
          </a>
          {ch.organizacao && <span>· {ch.organizacao.nome}</span>}
          <SeloDaSituacao situacao={ch.situacao} />
          <SeloDaPrioridade prioridade={ch.prioridade} />
          <SeloDoPrazo chamado={ch} />
          <a
            className="text-tinta underline-offset-2 hover:underline"
            href={linkParaMarcarReuniao({
              contato: ch.contato,
              chamadoId: ch.id,
              titulo: `Chamado nº ${ch.numero}: ${ch.titulo}`.slice(0, 200),
            })}
          >
            Marcar reunião
          </a>
        </div>
        <LinkDeReuniao
          euId={euId}
          titulo={`Chamado nº ${ch.numero}: ${ch.titulo}`.slice(0, 200)}
          chamadoId={ch.id}
        />
        {ch.juntadoEm && (
          <p className="text-sm">
            Juntado ao{" "}
            <a className="underline" href={`/atendimento/chamados/${ch.juntadoEm.id}`}>
              chamado Nº {ch.juntadoEm.numero}
            </a>
            : a conversa segue lá.
          </p>
        )}
        {(ch.chamadoAnterior || ch.divididoDe) && (
          <p className="text-sm text-texto-2">
            {ch.chamadoAnterior && (
              <>
                Continua o{" "}
                <a className="underline" href={`/atendimento/chamados/${ch.chamadoAnterior.id}`}>
                  chamado Nº {ch.chamadoAnterior.numero}
                </a>
                .{" "}
              </>
            )}
            {ch.divididoDe && (
              <>
                Nasceu da divisão do{" "}
                <a className="underline" href={`/atendimento/chamados/${ch.divididoDe.id}`}>
                  chamado Nº {ch.divididoDe.numero}
                </a>
                .
              </>
            )}
          </p>
        )}
      </header>
      {mensagem && <Aviso {...mensagem} />}

      {/* No computador, três colunas (dados, linha do tempo, contato). No celular, a caixa de escrever vem primeiro, depois
          os dados, a linha do tempo e o contato. */}
      <div className="grid items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)_18rem] lg:grid-rows-[auto_1fr]">
        <DadosDoChamado
          ficha={ficha}
          euId={euId}
          pessoas={pessoas}
          categorias={categorias}
          filas={filas}
          podeEditar={podeEditar && !fechado}
          aoMudar={(corpo, texto) => void mudar(corpo, texto)}
        />

        <div className="order-1 grid min-w-0 gap-4 empty:hidden lg:order-none lg:col-start-2 lg:row-start-1">
          {ficha.satisfacao && <SatisfacaoDoChamado pesquisa={ficha.satisfacao} />}
          {!fechado && podeCriar && ficha.sugestao && (
            <SugestaoDoAgente
              key={ficha.sugestao.id}
              chamadoId={ch.id}
              sugestao={ficha.sugestao}
              email={ficha.ondeResponder.email}
              aoMudar={(m) => {
                setMensagem(m);
                void carregar();
              }}
            />
          )}
          {!fechado && podeCriar && (
            <CaixaDeEscrever
              ficha={ficha}
              aoEnviar={(texto) => {
                setMensagem(texto);
                void carregar();
              }}
            />
          )}
          {podeEditar && !fechado && (
            <div className="flex flex-wrap gap-2">
              <Button size="pequeno" variant="contorno" onClick={() => setAcao("juntar")}>
                Juntar chamados
              </Button>
              <Button size="pequeno" variant="contorno" onClick={() => setAcao("dividir")}>
                Dividir em dois
              </Button>
              {podeCriar && podeCriarTarefa && (
                <Button size="pequeno" variant="contorno" onClick={() => setAcao("tarefa")}>
                  Criar tarefa
                </Button>
              )}
            </div>
          )}
          {acao === "juntar" && (
            <JuntarChamados
              ficha={ficha}
              aoFechar={() => setAcao(null)}
              aoJuntar={(texto) => terminou(texto)}
            />
          )}
          {acao === "dividir" && (
            <DividirChamado
              ficha={ficha}
              categorias={categorias}
              aoFechar={() => setAcao(null)}
              aoDividir={(texto) => terminou(texto)}
            />
          )}
          {acao === "tarefa" && (
            <TarefaDoChamadoNova
              ficha={ficha}
              pessoas={pessoas}
              aoFechar={() => setAcao(null)}
              aoCriar={(texto) => terminou(texto)}
            />
          )}
        </div>
        <div className="order-3 min-w-0 lg:order-none lg:col-start-2 lg:row-start-2">
          <LinhaDoTempo ficha={ficha} pessoas={pessoas} categorias={categorias} filas={filas} />
        </div>

        <LadoDoChamado
          ficha={ficha}
          podeAnexar={podeCriar && !fechado}
          podeApagarDe={(a) =>
            podeCriar && (podeConfigurar || (a.enviadoPor?.lado === "equipe" && a.enviadoPor.id === euId))
          }
          aoAnexar={() => void carregar()}
        />
      </div>
    </main>
  );
}

function DadosDoChamado({
  ficha,
  euId,
  pessoas,
  categorias,
  filas,
  podeEditar,
  aoMudar,
}: {
  ficha: ChamadoCompleto;
  euId: string;
  pessoas: PessoaDaEmpresa[];
  categorias: CategoriaDeChamado[];
  filas: Fila[];
  podeEditar: boolean;
  aoMudar: (corpo: Record<string, unknown>, texto: string) => void;
}) {
  const ch = ficha.chamado;
  const escolhiveis = (SITUACOES_ESCOLHIDAS as readonly string[]).includes(ch.situacao);
  return (
    <Card
      className="order-2 gap-3 lg:order-none lg:col-start-1 lg:row-span-2 lg:row-start-1"
      role="group"
      aria-label="Dados do chamado"
    >
      <CardTitulo>Dados</CardTitulo>
      {ch.naFila && (
        <div className="grid gap-2 rounded-md border border-alerta/40 bg-alerta/10 p-2 text-sm">
          <span>Na fila{ch.fila ? ` ${ch.fila.nome}` : ""}: ninguém pegou ainda.</span>
          {podeEditar && (
            <Button size="pequeno" onClick={() => aoMudar({ responsavelPessoaId: euId }, "O chamado é seu.")}>
              Pegar o chamado
            </Button>
          )}
        </div>
      )}
      <div className="grid gap-1.5">
        <label htmlFor="ficha-situacao" className="text-sm font-medium">
          Situação
        </label>
        <select
          id="ficha-situacao"
          className={seletor}
          value={ch.situacao}
          disabled={!podeEditar}
          onChange={(e) =>
            aoMudar(
              { situacao: e.target.value },
              `Situação: ${NOMES_DAS_SITUACOES_DO_CHAMADO[e.target.value as SituacaoDoChamado]}.`,
            )
          }
        >
          {!escolhiveis && <option value={ch.situacao}>{NOMES_DAS_SITUACOES_DO_CHAMADO[ch.situacao]}</option>}
          {SITUACOES_ESCOLHIDAS.map((s) => (
            <option key={s} value={s}>
              {NOMES_DAS_SITUACOES_DO_CHAMADO[s]}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-1.5">
        <label htmlFor="ficha-prioridade" className="text-sm font-medium">
          Prioridade
        </label>
        <select
          id="ficha-prioridade"
          className={seletor}
          value={ch.prioridade}
          disabled={!podeEditar}
          onChange={(e) =>
            aoMudar(
              { prioridade: e.target.value },
              `Prioridade: ${NOMES_DAS_PRIORIDADES_DO_CHAMADO[e.target.value as PrioridadeDoChamado]}.`,
            )
          }
        >
          {PRIORIDADES_DO_CHAMADO.map((p) => (
            <option key={p} value={p}>
              {NOMES_DAS_PRIORIDADES_DO_CHAMADO[p]}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-1.5">
        <label htmlFor="ficha-categoria" className="text-sm font-medium">
          Categoria
        </label>
        <select
          id="ficha-categoria"
          className={seletor}
          value={ch.categoria?.id ?? ""}
          disabled={!podeEditar}
          onChange={(e) => aoMudar({ categoriaId: e.target.value || null }, "Categoria mudada.")}
        >
          <option value="">Sem categoria</option>
          <OpcoesDeCategoria categorias={categorias} />
        </select>
      </div>
      <div className="grid gap-1.5">
        <label htmlFor="ficha-fila" className="text-sm font-medium">
          Fila
        </label>
        <select
          id="ficha-fila"
          className={seletor}
          value={ch.fila?.id ?? ""}
          disabled={!podeEditar}
          onChange={(e) =>
            e.target.value && aoMudar({ filaId: e.target.value }, "Fila mudada: a fila nova distribui.")
          }
        >
          {!ch.fila && <option value="">Sem fila</option>}
          {filas.map((f) => (
            <option key={f.id} value={f.id}>
              {f.nome}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-1.5">
        <label htmlFor="ficha-responsavel" className="text-sm font-medium">
          Responsável
        </label>
        <select
          id="ficha-responsavel"
          className={seletor}
          value={ch.responsavel.id}
          disabled={!podeEditar}
          onChange={(e) => aoMudar({ responsavelPessoaId: e.target.value }, "Responsável mudado.")}
        >
          {!pessoas.some((p) => p.id === ch.responsavel.id) && (
            <option value={ch.responsavel.id}>{ch.responsavel.nome}</option>
          )}
          {pessoas.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nome}
            </option>
          ))}
        </select>
      </div>
      {ch.agente && <p className="text-sm text-texto-2">Agente: {ch.agente.nome}</p>}
      <dl className="grid gap-1 text-sm">
        <div className="flex justify-between gap-2">
          <dt className="text-texto-2">Aberto em</dt>
          <dd>{quando(ch.criadoEm)}</dd>
        </div>
        {ch.primeiraRespostaEm && (
          <div className="flex justify-between gap-2">
            <dt className="text-texto-2">Primeira resposta</dt>
            <dd>{quando(ch.primeiraRespostaEm)}</dd>
          </div>
        )}
        {ch.resolvidoEm && (
          <div className="flex justify-between gap-2">
            <dt className="text-texto-2">Resolvido em</dt>
            <dd>{quando(ch.resolvidoEm)}</dd>
          </div>
        )}
        {ch.fechadoEm && (
          <div className="flex justify-between gap-2">
            <dt className="text-texto-2">Fechado em</dt>
            <dd>{quando(ch.fechadoEm)}</dd>
          </div>
        )}
      </dl>
      {ch.descricao && (
        <div className="grid gap-1">
          <h3 className="text-sm font-medium">Descrição</h3>
          <p className="whitespace-pre-wrap wrap-anywhere text-sm">{ch.descricao}</p>
        </div>
      )}
    </Card>
  );
}

/** Os canais que fazem sentido para este chamado, na ordem: a conversa (se houver uma aberta), o e-mail e o portal. */
function canaisPossiveis(ficha: ChamadoCompleto): CanalDaResposta[] {
  // O suporte da plataforma (M11-13): quem pediu acompanha pelo Mago OS, e o e-mail já leva o link do pedido.
  if (ficha.chamado.origem === "plataforma") return ["portal"];
  return CANAIS_DA_RESPOSTA.filter((c) =>
    c === "conversa"
      ? ficha.ondeResponder.conversas.some((x) => x.aberta)
      : c === "email"
        ? ficha.ondeResponder.email !== null
        : true,
  );
}

/** Quanto tempo a sugestão recém-chegada espera antes de aceitar o clique (ela chega em tempo real e empurra a tela). */
const SUGESTAO_PRONTA_EM_MS = 1500;

/**
 * A resposta do agente que espera uma pessoa (M11-05, decisão 0106): enviar como veio, mudar e enviar, ou descartar.
 * Mostra por onde ela vai sair.
 */
function SugestaoDoAgente({
  chamadoId,
  sugestao: s,
  email,
  aoMudar,
}: {
  chamadoId: string;
  sugestao: NonNullable<ChamadoCompleto["sugestao"]>;
  email: string | null;
  aoMudar: (mensagem: Mensagem) => void;
}) {
  const [texto, setTexto] = useState(s.texto);
  const [enviando, setEnviando] = useState(false);
  const [pronta, setPronta] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setPronta(true), SUGESTAO_PRONTA_EM_MS);
    return () => clearTimeout(t);
  }, []);
  const mudou = texto.trim() !== s.texto.trim();
  async function enviar() {
    setEnviando(true);
    const r = await pedir(
      "POST",
      `/atendimento/chamados/${chamadoId}/sugestoes/${s.id}/enviar`,
      mudou ? { texto: texto.trim() } : {},
    );
    setEnviando(false);
    aoMudar(r.ok ? { tipo: "ok", texto: ENVIADA[s.canal] } : { tipo: "erro", texto: r.mensagem ?? "" });
  }
  async function descartar() {
    const r = await pedir("POST", `/atendimento/chamados/${chamadoId}/sugestoes/${s.id}/descartar`);
    aoMudar(r.ok ? { tipo: "ok", texto: "Sugestão descartada." } : { tipo: "erro", texto: r.mensagem ?? "" });
  }
  const onde =
    s.canal === "email" && email ? `por e-mail (${email})` : NOMES_DOS_CANAIS[s.canal].toLowerCase();
  return (
    <section
      className="grid gap-2 rounded-lg border border-agente/60 bg-suave p-3 text-sm"
      aria-label="Sugestão do agente"
    >
      <span className="text-xs font-medium text-texto-2">
        Resposta sugerida por {s.agente?.nome ?? "um agente"}, {onde}. O cliente ainda não viu.
      </span>
      <label className="sr-only" htmlFor={`sugestao-${s.id}`}>
        Texto da sugestão
      </label>
      <textarea
        id={`sugestao-${s.id}`}
        className="w-full rounded-md border border-linha bg-cartao p-2 text-base"
        rows={3}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        maxLength={4096}
      />
      <div className="flex flex-wrap gap-2">
        <Button size="pequeno" disabled={!pronta || enviando || !texto.trim()} onClick={() => void enviar()}>
          {mudou ? "Enviar editada" : "Enviar"}
        </Button>
        <Button size="pequeno" variant="fantasma" disabled={!pronta} onClick={() => void descartar()}>
          Descartar
        </Button>
      </div>
      <AvaliarResposta tipo="sugestao_do_chamado" id={s.id} />
    </section>
  );
}

function CaixaDeEscrever({
  ficha,
  aoEnviar,
}: {
  ficha: ChamadoCompleto;
  aoEnviar: (mensagem: Mensagem) => void;
}) {
  const ch = ficha.chamado;
  const canais = canaisPossiveis(ficha);
  const abertas = ficha.ondeResponder.conversas.filter((c) => c.aberta);
  const [modo, setModo] = useState<"resposta" | "nota">("resposta");
  const [canal, setCanal] = useState<CanalDaResposta>(canais[0] ?? "portal");
  const [conversaId, setConversaId] = useState(abertas[0]?.id ?? "");
  const [texto, setTexto] = useState("");
  const [prontas, setProntas] = useState<RespostaProntaDoChamado[] | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  // Se a conversa escolhida deixar de estar aberta (tempo real), cai para o próximo canal possível.
  useEffect(() => {
    if (!canais.includes(canal)) setCanal(canais[0] ?? "portal");
    if (canal === "conversa" && !abertas.some((c) => c.id === conversaId))
      setConversaId(abertas[0]?.id ?? "");
  }, [canais, canal, abertas, conversaId]);

  async function abrirProntas() {
    if (prontas) return setProntas(null);
    const r = await pedir<{ respostas: RespostaProntaDoChamado[] }>(
      "GET",
      `/atendimento/chamados/${ch.id}/respostas-prontas`,
    );
    setProntas(r.dados?.respostas ?? []);
  }

  async function enviar() {
    if (!texto.trim()) return;
    setEnviando(true);
    const r = await pedir("POST", `/atendimento/chamados/${ch.id}/escrever`, {
      tipo: modo,
      texto: texto.trim(),
      ...(modo === "resposta" ? { canal } : {}),
      ...(modo === "resposta" && canal === "conversa" && conversaId ? { conversaId } : {}),
    });
    setEnviando(false);
    if (!r.ok) return setErro(r.mensagem ?? "");
    setErro(null);
    setTexto("");
    aoEnviar({
      tipo: "ok",
      texto:
        modo === "nota"
          ? "Nota salva."
          : ch.origem === "plataforma"
            ? "Resposta salva: quem pediu vê no Mago OS e recebe por e-mail."
            : ENVIADA[canal],
    });
  }

  const aba = (ativo: boolean) =>
    cn(
      "inline-flex h-8 items-center gap-1 rounded-[5px] px-2.5 text-[13px] font-medium",
      ativo ? "bg-cartao text-tinta shadow-sm" : "text-texto-2 hover:text-tinta",
    );
  return (
    <section
      aria-label="Escrever no chamado"
      className={cn(
        "grid gap-2 rounded-lg border p-3",
        modo === "nota"
          ? "border-dashed border-amber-400 bg-amber-50/60 dark:bg-amber-950/20"
          : "border-linha bg-cartao",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-md bg-suave p-0.5" role="tablist" aria-label="O que escrever">
          <button
            type="button"
            role="tab"
            aria-selected={modo === "resposta"}
            className={aba(modo === "resposta")}
            onClick={() => setModo("resposta")}
          >
            Responder ao cliente
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={modo === "nota"}
            className={aba(modo === "nota")}
            onClick={() => setModo("nota")}
          >
            Nota interna
          </button>
        </div>
        {modo === "resposta" && (
          <Button
            size="pequeno"
            variant="fantasma"
            onClick={() => void abrirProntas()}
            aria-expanded={!!prontas}
          >
            Respostas prontas
          </Button>
        )}
      </div>

      {modo === "resposta" && prontas && (
        <ul className="grid max-h-56 gap-1 overflow-y-auto rounded-md border border-linha bg-cartao p-1">
          {prontas.length === 0 && (
            <li className="px-2 py-1 text-sm text-texto-2">Nenhuma resposta pronta ainda.</li>
          )}
          {prontas.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="w-full rounded-sm px-2 py-1 text-left text-sm hover:bg-suave"
                onClick={() => {
                  setTexto(p.texto);
                  setProntas(null);
                }}
              >
                <span className="font-medium">/{p.nome}</span>
                {p.categoria ? <span className="text-texto-3"> · {p.categoria.nome}</span> : null}{" "}
                <span className="text-texto-2">{p.texto.slice(0, 80)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <label className="sr-only" htmlFor="chamado-texto">
        {modo === "nota" ? "Nota interna (só a equipe vê)" : "Resposta para o cliente"}
      </label>
      <textarea
        id="chamado-texto"
        rows={3}
        maxLength={10000}
        className={cn(
          "min-h-20 w-full rounded-md border bg-cartao px-3 py-2 text-base",
          modo === "nota" ? "border-dashed border-amber-400" : "border-linha",
        )}
        placeholder={modo === "nota" ? "Só a equipe vê esta nota" : "Escreva a resposta para o cliente"}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void enviar();
          }
        }}
      />

      <div className="flex flex-wrap items-end gap-2">
        {modo === "resposta" && (
          <>
            <div className="grid gap-1">
              <label htmlFor="chamado-canal" className="text-xs font-medium text-texto-2">
                Por onde
              </label>
              <select
                id="chamado-canal"
                className="h-9 rounded-md border border-linha bg-cartao px-2 text-sm"
                value={canal}
                onChange={(e) => setCanal(e.target.value as CanalDaResposta)}
              >
                {canais.map((c) => (
                  <option key={c} value={c}>
                    {c === "email"
                      ? `Por e-mail (${ficha.ondeResponder.email})`
                      : ch.origem === "plataforma" && c === "portal"
                        ? "Pelo Mago OS"
                        : NOMES_DOS_CANAIS[c]}
                  </option>
                ))}
              </select>
            </div>
            {canal === "conversa" && abertas.length > 1 && (
              <div className="grid gap-1">
                <label htmlFor="chamado-conversa" className="text-xs font-medium text-texto-2">
                  Qual conversa
                </label>
                <select
                  id="chamado-conversa"
                  className="h-9 rounded-md border border-linha bg-cartao px-2 text-sm"
                  value={conversaId}
                  onChange={(e) => setConversaId(e.target.value)}
                >
                  {abertas.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.canal}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {canal === "conversa" && abertas.length === 1 && (
              <span className="pb-2 text-xs text-texto-2">{abertas[0]?.canal}</span>
            )}
          </>
        )}
        <Button className="ml-auto" disabled={enviando || !texto.trim()} onClick={() => void enviar()}>
          {modo === "nota" ? "Salvar nota" : "Enviar resposta"}
        </Button>
      </div>
      {modo === "resposta" && canal === "portal" && (
        <p className="text-xs text-texto-2">
          {ch.origem === "plataforma"
            ? "Quem pediu vê a resposta no Mago OS e recebe um e-mail com o link."
            : "A resposta fica no chamado: o cliente vê no portal."}
        </p>
      )}
      {modo === "resposta" && ch.origem !== "plataforma" && ficha.ondeResponder.email === null && (
        <p className="text-xs text-texto-2">
          O contato não tem e-mail.{" "}
          <a href={`/contatos/${ch.contato.id}`} className="underline underline-offset-2">
            Cadastre na ficha do contato
          </a>{" "}
          para responder por e-mail.
        </p>
      )}
      {erro && <Aviso tipo="erro" texto={erro} />}
    </section>
  );
}

function LinhaDoTempo({
  ficha,
  pessoas,
  categorias,
  filas,
}: {
  ficha: ChamadoCompleto;
  pessoas: PessoaDaEmpresa[];
  categorias: CategoriaDeChamado[];
  filas: Fila[];
}) {
  const nomes = useMemo(() => {
    const mapa = new Map<string, string>();
    for (const p of pessoas) mapa.set(`responsavelPessoaId:${p.id}`, p.nome);
    for (const c of categorias) mapa.set(`categoriaId:${c.id}`, c.caminho);
    for (const f of filas) mapa.set(`filaId:${f.id}`, f.nome);
    return (campo: string, valor: unknown) => mapa.get(`${campo}:${String(valor)}`) ?? null;
  }, [pessoas, categorias, filas]);
  // O mais novo em cima: a caixa de escrever fica no alto e a ficha começa pelo que aconteceu por último.
  const itens = [...ficha.acontecimentos].reverse();
  return (
    <section className="grid gap-2" aria-label="Linha do tempo">
      <h2 className="text-lg font-semibold">Linha do tempo</h2>
      <ol className="grid gap-2">
        {itens.map((a) => {
          const comTexto = a.texto !== null && a.texto !== "";
          const entrega = a.tipo === "resposta" ? entregaDaResposta(a.detalhes) : null;
          return (
            <li
              key={a.id}
              className={cn(
                "grid gap-1 text-sm",
                comTexto && "rounded-lg border p-3",
                a.tipo === "nota" &&
                  "border-dashed border-amber-400 bg-amber-50 text-amber-950 dark:bg-amber-950/30 dark:text-amber-100",
                a.tipo === "resposta" && "border-linha bg-cartao",
                a.tipo === "mensagem_do_cliente" && "border-linha bg-suave",
              )}
            >
              <p className={cn(!comTexto && "text-texto-2")}>
                <span className="font-medium text-tinta">{nomeDoAutor(a)}</span>{" "}
                {textoDoAcontecimento(a, nomes)}
                {a.tipo === "nota" && <span className="sr-only"> (só a equipe vê)</span>}
                <span className="text-texto-3"> · {quando(a.em)}</span>
              </p>
              {comTexto && <p className="whitespace-pre-wrap wrap-anywhere">{a.texto}</p>}
              {entrega && (
                <p className={cn("text-xs", entrega.falhou ? "text-perigo" : "text-texto-2")}>
                  {entrega.texto}
                </p>
              )}
              {a.tipo === "criou_tarefa" && typeof a.detalhes.tarefaId === "string" && (
                <a className="text-xs underline" href={`/tarefas/${a.detalhes.tarefaId}`}>
                  Abrir a tarefa
                </a>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function arquivoEmBase64(arquivo: File): Promise<string> {
  return new Promise((pronto, falhou) => {
    const leitor = new FileReader();
    leitor.onload = () => pronto(String(leitor.result).split(",")[1] ?? "");
    leitor.onerror = () => falhou(leitor.error);
    leitor.readAsDataURL(arquivo);
  });
}

const TIPOS_ACEITOS = "image/png,image/jpeg,image/webp,image/gif,application/pdf";

function LadoDoChamado({
  ficha,
  podeAnexar,
  podeApagarDe,
  aoAnexar,
}: {
  ficha: ChamadoCompleto;
  podeAnexar: boolean;
  podeApagarDe: (a: AnexoDoChamado) => boolean;
  aoAnexar: () => void;
}) {
  const ch = ficha.chamado;
  const v = ch.vinculos;
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function anexar(arquivo: File) {
    setEnviando(true);
    const r = await pedir<{ anexo: AnexoDoChamado }>("POST", `/atendimento/chamados/${ch.id}/anexos`, {
      nome: arquivo.name.slice(0, 200),
      tipo: arquivo.type,
      arquivo: await arquivoEmBase64(arquivo),
    });
    setEnviando(false);
    setErro(r.ok ? null : (r.mensagem ?? null));
    if (r.ok) aoAnexar();
  }

  async function apagar(a: AnexoDoChamado) {
    if (!window.confirm(`Apagar "${a.nome}"? O arquivo sai do chamado e não volta.`)) return;
    const r = await pedir("DELETE", `/atendimento/chamados/${ch.id}/anexos/${a.id}`);
    setErro(r.ok ? null : (r.mensagem ?? null));
    if (r.ok) aoAnexar();
  }

  const vinculos = [
    v.negocioId && { rotulo: "Negócio ligado", href: `/vendas/${v.negocioId}` },
    v.projetoId && { rotulo: "Projeto ligado", href: `/projetos/${v.projetoId}` },
    v.contratoId && { rotulo: "Contrato ligado", href: `/financeiro/contratos/${v.contratoId}` },
    v.lancamentoId && { rotulo: "Conta a receber ligada", href: `/financeiro/a-receber/${v.lancamentoId}` },
  ].filter((x): x is { rotulo: string; href: string } => !!x);

  return (
    <aside
      className="order-4 grid min-w-0 gap-4 lg:order-none lg:col-start-3 lg:row-span-2 lg:row-start-1"
      aria-label="Contato e vínculos"
    >
      <Card className="gap-2">
        <CardTitulo>Contato</CardTitulo>
        <a href={`/contatos/${ch.contato.id}`} className="font-medium underline-offset-2 hover:underline">
          {ch.contato.nome}
        </a>
        {ch.organizacao && (
          <a href={`/contatos/${ch.organizacao.id}`} className="text-sm text-texto-2 hover:underline">
            {ch.organizacao.nome}
          </a>
        )}
        {ficha.ondeResponder.email && <CardDescricao>E-mail: {ficha.ondeResponder.email}</CardDescricao>}
      </Card>

      <Card className="gap-2">
        <CardTitulo>Vínculos</CardTitulo>
        {ficha.ondeResponder.conversas.length === 0 && vinculos.length === 0 && (
          <CardDescricao>Nenhuma conversa nem item ligado.</CardDescricao>
        )}
        <ul className="grid gap-1 text-sm">
          {ficha.ondeResponder.conversas.map((c) => (
            <li key={c.id}>
              <a className="underline-offset-2 hover:underline" href={`/conversas/${c.id}`}>
                Conversa no {c.canal}
              </a>
              <span className="text-texto-2"> · {c.aberta ? "aberta" : "resolvida"}</span>
            </li>
          ))}
          {vinculos.map((x) => (
            <li key={x.href}>
              <a className="underline-offset-2 hover:underline" href={x.href}>
                {x.rotulo}
              </a>
            </li>
          ))}
        </ul>
      </Card>

      <Card className="gap-2">
        <CardTitulo>Tarefas</CardTitulo>
        {ficha.tarefas.length === 0 ? (
          <CardDescricao>Nenhuma tarefa criada a partir do chamado.</CardDescricao>
        ) : (
          <ul className="grid gap-1 text-sm">
            {ficha.tarefas.map((t) => (
              <li key={t.id}>
                <a className="underline-offset-2 hover:underline" href={`/tarefas/${t.id}`}>
                  {t.titulo}
                </a>
                {t.responsavel && <span className="text-texto-2"> · {t.responsavel.nome}</span>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="gap-2">
        <CardTitulo>Anexos{ficha.anexos.length > 0 && ` (${ficha.anexos.length})`}</CardTitulo>
        {ficha.anexos.length === 0 && <CardDescricao>Nenhum arquivo.</CardDescricao>}
        {ficha.anexos.length > 0 && (
          <CardDescricao>Clique no nome para abrir o arquivo numa aba nova.</CardDescricao>
        )}
        <ul className="grid gap-1.5 text-sm" aria-label="Arquivos anexados">
          {ficha.anexos.map((a) => (
            <li key={a.id} className="flex min-w-0 items-start gap-2">
              {a.tipo.startsWith("image/") ? (
                <ImageIcon className="mt-0.5 size-4 shrink-0 text-texto-2" aria-label="Imagem" />
              ) : (
                <FileText className="mt-0.5 size-4 shrink-0 text-texto-2" aria-label="Arquivo" />
              )}
              <span className="grid min-w-0">
                <a
                  className="truncate underline-offset-2 hover:underline"
                  href={`/api/atendimento/chamados/${ch.id}/anexos/${a.id}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {a.nome}
                </a>
                <span className="text-xs text-texto-2">
                  {a.enviadoPor
                    ? `${a.enviadoPor.nome}${a.enviadoPor.lado === "contato" ? " (cliente)" : a.enviadoPor.lado === "agente" ? " (agente)" : ""}`
                    : "Quem anexou não está mais no sistema"}{" "}
                  · {quandoAnexou(a.enviadoEm)} · {tamanhoDoArquivo(a.tamanho)}
                </span>
              </span>
              {podeApagarDe(a) && (
                <Button
                  variant="fantasma"
                  size="icone"
                  className="ml-auto size-7 shrink-0"
                  aria-label={`Apagar ${a.nome}`}
                  title="Apagar"
                  onClick={() => void apagar(a)}
                >
                  <Trash2 className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
        {podeAnexar && (
          <label className="inline-flex cursor-pointer items-center gap-1 text-sm underline-offset-2 hover:underline">
            <Paperclip className="size-4" aria-hidden />
            {enviando ? "Enviando..." : "Anexar arquivo (imagem ou PDF)"}
            <input
              type="file"
              className="sr-only"
              accept={TIPOS_ACEITOS}
              disabled={enviando}
              onChange={(e) => {
                const arquivo = e.target.files?.[0];
                e.target.value = "";
                if (arquivo) void anexar(arquivo);
              }}
            />
          </label>
        )}
        {erro && <Aviso tipo="erro" texto={erro} />}
      </Card>

      <HistoricoDoContato contatoId={ch.contato.id} />
    </aside>
  );
}

function JuntarChamados({
  ficha,
  aoFechar,
  aoJuntar,
}: {
  ficha: ChamadoCompleto;
  aoFechar: () => void;
  aoJuntar: (texto: string) => void;
}) {
  const ch = ficha.chamado;
  const [outros, setOutros] = useState<ResumoDoChamado[] | null>(null);
  const [escolhidos, setEscolhidos] = useState<string[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  // Os que ainda não fecharam (em andamento e resolvidos), menos este.
  useEffect(() => {
    void Promise.all(
      ["em_andamento", "resolvido"].map((s) =>
        pedir<{ chamados: ResumoDoChamado[] }>(
          "GET",
          `/atendimento/chamados?contatoId=${ch.contato.id}&situacao=${s}`,
        ),
      ),
    ).then((rs) => setOutros(rs.flatMap((r) => r.dados?.chamados ?? []).filter((x) => x.id !== ch.id)));
  }, [ch.contato.id, ch.id]);

  async function juntar() {
    const r = await pedir("POST", `/atendimento/chamados/${ch.id}/juntar`, { chamadoIds: escolhidos });
    if (!r.ok) return setErro(r.mensagem ?? "");
    aoJuntar(
      escolhidos.length === 1 ? "Chamado juntado a este." : `${escolhidos.length} chamados juntados a este.`,
    );
  }

  return (
    <Card className="gap-3" role="group" aria-label="Juntar chamados">
      <CardTitulo>Juntar chamados</CardTitulo>
      <CardDescricao>
        Os chamados escolhidos fecham e as conversas deles vêm para este. Só chamados de {ch.contato.nome}.
      </CardDescricao>
      {outros === null ? null : outros.length === 0 ? (
        <p className="text-sm text-texto-2">{ch.contato.nome} não tem outro chamado aberto.</p>
      ) : (
        <ul className="grid gap-1">
          {outros.map((o) => (
            <li key={o.id}>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={escolhidos.includes(o.id)}
                  onChange={(e) =>
                    setEscolhidos((l) => (e.target.checked ? [...l, o.id] : l.filter((x) => x !== o.id)))
                  }
                />
                Nº {o.numero} {o.titulo}
              </label>
            </li>
          ))}
        </ul>
      )}
      {erro && <Aviso tipo="erro" texto={erro} />}
      <div className="flex flex-wrap gap-2">
        <Button disabled={escolhidos.length === 0} onClick={() => void juntar()}>
          Juntar a este
        </Button>
        <Button variant="contorno" onClick={aoFechar}>
          Cancelar
        </Button>
      </div>
    </Card>
  );
}

function DividirChamado({
  ficha,
  categorias,
  aoFechar,
  aoDividir,
}: {
  ficha: ChamadoCompleto;
  categorias: CategoriaDeChamado[];
  aoFechar: () => void;
  aoDividir: (texto: string) => void;
}) {
  const ch = ficha.chamado;
  const [erro, setErro] = useState<string | null>(null);
  async function dividir(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const descricao = String(f.get("descricao")).trim();
    const categoriaId = String(f.get("categoria"));
    const r = await pedir<{ novo: { id: string; numero: number } }>(
      "POST",
      `/atendimento/chamados/${ch.id}/dividir`,
      {
        titulo: String(f.get("titulo")).trim(),
        ...(descricao ? { descricao } : {}),
        ...(categoriaId ? { categoriaId } : {}),
      },
    );
    if (!r.ok || !r.dados) return setErro(r.mensagem ?? "");
    aoDividir(`Chamado Nº ${r.dados.novo.numero} criado a partir deste.`);
  }
  return (
    <Card className="gap-3" role="group" aria-label="Dividir em dois">
      <CardTitulo>Dividir em dois</CardTitulo>
      <CardDescricao>
        Nasce um chamado novo de {ch.contato.nome}, com os mesmos itens ligados. A fila distribui.
      </CardDescricao>
      <form className="grid gap-3" onSubmit={(e) => void dividir(e)}>
        <Campo
          id="dividir-titulo"
          name="titulo"
          rotulo="Do que trata o novo chamado"
          required
          maxLength={200}
        />
        <div className="grid gap-1.5">
          <label htmlFor="dividir-descricao" className="text-sm font-medium">
            Descrição (opcional)
          </label>
          <textarea
            id="dividir-descricao"
            name="descricao"
            rows={2}
            maxLength={10000}
            className="rounded-md border border-linha bg-cartao px-3 py-2 text-base"
          />
        </div>
        <div className="grid gap-1.5">
          <label htmlFor="dividir-categoria" className="text-sm font-medium">
            Categoria
          </label>
          <select
            id="dividir-categoria"
            name="categoria"
            className={seletor}
            defaultValue={ch.categoria?.id ?? ""}
          >
            <option value="">Sem categoria</option>
            <OpcoesDeCategoria categorias={categorias} />
          </select>
        </div>
        {erro && <Aviso tipo="erro" texto={erro} />}
        <div className="flex flex-wrap gap-2">
          <Button type="submit">Criar o novo chamado</Button>
          <Button type="button" variant="contorno" onClick={aoFechar}>
            Cancelar
          </Button>
        </div>
      </form>
    </Card>
  );
}

function TarefaDoChamadoNova({
  ficha,
  pessoas,
  aoFechar,
  aoCriar,
}: {
  ficha: ChamadoCompleto;
  pessoas: PessoaDaEmpresa[];
  aoFechar: () => void;
  aoCriar: (texto: string) => void;
}) {
  const ch = ficha.chamado;
  const [erro, setErro] = useState<string | null>(null);
  async function criar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const prazo = String(f.get("prazo"));
    const responsavel = String(f.get("responsavel"));
    const r = await pedir("POST", `/atendimento/chamados/${ch.id}/tarefas`, {
      titulo: String(f.get("titulo")).trim(),
      ...(responsavel ? { responsavelPessoaId: responsavel } : {}),
      ...(prazo ? { prazo } : {}),
    });
    if (!r.ok) return setErro(r.mensagem ?? "");
    aoCriar("Tarefa criada e ligada ao chamado.");
  }
  return (
    <Card className="gap-3" role="group" aria-label="Criar tarefa">
      <CardTitulo>Criar tarefa</CardTitulo>
      <form className="grid gap-3" onSubmit={(e) => void criar(e)}>
        <Campo id="tarefa-titulo" name="titulo" rotulo="O que fazer" required maxLength={200} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <label htmlFor="tarefa-responsavel" className="text-sm font-medium">
              Responsável
            </label>
            <select
              id="tarefa-responsavel"
              name="responsavel"
              className={seletor}
              defaultValue={ch.responsavel.id}
            >
              {!pessoas.some((p) => p.id === ch.responsavel.id) && (
                <option value={ch.responsavel.id}>{ch.responsavel.nome}</option>
              )}
              {pessoas.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
          </div>
          <Campo id="tarefa-prazo" name="prazo" rotulo="Prazo (opcional)" type="date" />
        </div>
        {erro && <Aviso tipo="erro" texto={erro} />}
        <div className="flex flex-wrap gap-2">
          <Button type="submit">Criar tarefa</Button>
          <Button type="button" variant="contorno" onClick={aoFechar}>
            Cancelar
          </Button>
        </div>
      </form>
    </Card>
  );
}

// ─── Nas outras fichas ──────────────────────────────────────────────────────────────────────────────────────────

type FiltroLigado =
  | { contatoId: string }
  | { organizacaoId: string }
  | { negocioId: string }
  | { projetoId: string };

/**
 * Os chamados ligados a um contato, uma organização, um negócio ou um projeto (M11-03). Na organização, os dela e os
 * das pessoas dela (dois filtros, juntados sem repetir). Some para quem não vê o atendimento (a rota recusa).
 */
export function ChamadosLigados({ filtros }: { filtros: FiltroLigado[] }) {
  const [chamados, setChamados] = useState<ResumoDoChamado[] | null>(null);
  const consultas = filtros.map((f) => new URLSearchParams(f as Record<string, string>).toString()).join("|");
  const carregar = useCallback(async () => {
    const rs = await Promise.all(
      consultas
        .split("|")
        .map((q) => pedir<{ chamados: ResumoDoChamado[] }>("GET", `/atendimento/chamados?${q}`)),
    );
    if (rs.some((r) => !r.ok)) return setChamados(null);
    const vistos = new Map<string, ResumoDoChamado>();
    for (const c of rs.flatMap((r) => r.dados?.chamados ?? [])) vistos.set(c.id, c);
    setChamados([...vistos.values()].sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm)));
  }, [consultas]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  if (chamados === null) return null;
  return (
    <section className="grid gap-2" aria-label="Chamados ligados">
      <h2 className="text-lg font-semibold">Chamados</h2>
      {chamados.length === 0 ? (
        <p className="text-sm text-texto-2">Nenhum chamado ligado.</p>
      ) : (
        <ul className="grid gap-2">
          {chamados.slice(0, 20).map((c) => (
            <li key={c.id}>
              <LinhaDaLista chamado={c} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
