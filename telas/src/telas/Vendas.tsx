/**
 * Vendas (M9-04, decisão 0072): o funil em Kanban (arrastar muda a etapa; soltar em Perdido pergunta o motivo) e em
 * lista, com o total por etapa; a ficha do negócio (dados, itens do catálogo, etapa, ganho ou perdido e a linha do
 * tempo); os negócios na ficha do contato e na caixa de conversas; e as configurações (funis e motivos de perda).
 * M9-06: a nota do lead (no cartão, na lista e na ficha, onde uma pessoa também dá a nota) e o perfil de cliente ideal.
 * M9-09: as cadências de follow-up (a página fica em Cadencias.tsx; aqui, o botão, a etapa e o cartão na ficha).
 */
import {
  type CamposDoFormulario,
  FORMAS_DE_PAGAMENTO,
  type FormaDePagamento,
  type Funil,
  type Midia,
  type MotivoDePerda,
  type Negocio,
  NOMES_DOS_PORTES,
  NOTA_DE_LEAD_QUENTE,
  type PerfilDeClienteIdeal,
  PORTES_DE_EMPRESA,
  type PorteDeEmpresa,
  type Proposta,
  precoParaMostrar,
  type ResumoDaConversa,
  type ResumoDoCatalogo,
  type ResumoDoContato,
  type ResumoDoNegocio,
  TAMANHO_MAXIMO_DA_MIDIA,
  TIPOS_DE_MIDIA,
  type TipoDeEtapa,
  textoDoPagamento,
} from "@mago-os/contratos";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Flame,
  Images,
  Plus,
  Repeat,
  Settings,
  Trash2,
  Trophy,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PessoaDaEmpresa } from "@/acesso";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { BotaoDeCopiar } from "@/componentes/ui/copiar";
import { cn } from "@/lib/utils";
import { irPara } from "@/navegacao";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { linkParaMarcarReuniao } from "./Agenda";
import { LinkDeReuniao } from "./Agendamento";
import { CadenciaDoNegocio, RegrasDasCadencias, useCadencias } from "./Cadencias";
import { SeletorDeCanais } from "./CanaisDaCobranca";
import { centavosDoTexto } from "./Catalogo";
import { ChamadosLigados } from "./Chamados";
import { NOMES_DAS_FORMAS } from "./Cobrancas";
import { LancamentosLigados } from "./Lancamentos";
import {
  CampoDaNotaQuente,
  CriteriosDoFunil,
  esquecerNotaDeLeadQuente,
  QualificacaoNaFicha,
  useNotaDeLeadQuente,
} from "./Qualificacao";
import { AVISO_DO_RASCUNHO_VENCIDO, AvisoDoRascunho, useContatoSugerido, useRascunho } from "./Rascunho";
import { usePessoas } from "./Tarefas";
import { TimeDoFunil } from "./TimeDeVendas";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;
const seletor = "h-11 rounded-md border border-linha bg-cartao px-3 text-base";

const valor = (n: { valorCentavos: number | null; moeda: Negocio["moeda"] }) =>
  n.valorCentavos === null ? "Sem valor" : precoParaMostrar(n.valorCentavos, n.moeda, "avulso");

const dia = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR") : "");

function useFunis(todos = false) {
  const [funis, setFunis] = useState<Funil[] | null>(null);
  const carregar = useCallback(async () => {
    const r = await pedir<{ funis: Funil[] }>("GET", `/vendas/funis${todos ? "?arquivados=1" : ""}`);
    setFunis(r.dados?.funis ?? []);
  }, [todos]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  return { funis, carregar };
}

function useMotivos() {
  const [motivos, setMotivos] = useState<MotivoDePerda[]>([]);
  useEffect(() => {
    void pedir<{ motivos: MotivoDePerda[] }>("GET", "/vendas/motivos").then((r) =>
      setMotivos(r.dados?.motivos ?? []),
    );
  }, []);
  return motivos;
}

const nomeDoResponsavel = (r: Negocio["responsavel"], pessoas: PessoaDaEmpresa[]) =>
  !r
    ? "Sem responsável"
    : r.tipo === "pessoa"
      ? (pessoas.find((p) => p.id === r.pessoaId)?.nome ?? "Pessoa")
      : "Agente";

/** A nota do lead (M9-06): a partir da nota de lead quente da empresa (M9-12), lead quente. */
function SeloDaNota({ nota }: { nota: number | null }) {
  const limite = useNotaDeLeadQuente();
  if (nota === null) return null;
  const quente = nota >= limite;
  return (
    <span
      title={quente ? "Lead quente" : "Nota do lead"}
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
        quente ? "bg-perigo/10 text-perigo" : "bg-suave text-texto-2",
      )}
    >
      {quente && <Flame className="size-3" aria-hidden />}
      Nota {nota}
    </span>
  );
}

/** Pergunta o motivo da perda antes de mover para a etapa de perdido. */
function MotivoDaPerda({
  titulo,
  motivos,
  aoConfirmar,
  aoCancelar,
}: {
  titulo: string;
  motivos: MotivoDePerda[];
  aoConfirmar: (motivoId: string, observacao: string) => void;
  aoCancelar: () => void;
}) {
  const [motivo, setMotivo] = useState(motivos[0]?.id ?? "");
  const [obs, setObs] = useState("");
  return (
    <Card className="gap-3 border-alerta/40" role="dialog" aria-label="Motivo da perda">
      <CardTitulo>Por que “{titulo}” foi perdido?</CardTitulo>
      <div className="grid gap-1.5">
        <label htmlFor="motivo-da-perda" className="text-sm font-medium">
          Motivo
        </label>
        <select
          id="motivo-da-perda"
          className={seletor}
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
        >
          {motivos.map((m) => (
            <option key={m.id} value={m.id}>
              {m.nome}
            </option>
          ))}
        </select>
      </div>
      <Campo
        id="observacao-da-perda"
        rotulo="Observação (opcional)"
        maxLength={1000}
        value={obs}
        onChange={(e) => setObs(e.target.value)}
      />
      <div className="flex gap-2">
        <Button onClick={() => aoConfirmar(motivo, obs)} disabled={!motivo}>
          Marcar como perdido
        </Button>
        <Button variant="fantasma" onClick={aoCancelar}>
          Cancelar
        </Button>
      </div>
    </Card>
  );
}

/** Procura um contato pelo nome, e-mail ou telefone. */
function EscolherContato({ aoEscolher }: { aoEscolher: (c: ResumoDoContato) => void }) {
  const [texto, setTexto] = useState("");
  const [achados, setAchados] = useState<ResumoDoContato[]>([]);
  useEffect(() => {
    if (texto.trim().length < 2) return setAchados([]);
    const t = setTimeout(async () => {
      const r = await pedir<{ contatos: ResumoDoContato[] }>(
        "GET",
        `/contatos?texto=${encodeURIComponent(texto.trim())}`,
      );
      setAchados((r.dados?.contatos ?? []).slice(0, 8));
    }, 250);
    return () => clearTimeout(t);
  }, [texto]);
  return (
    <div className="grid gap-1.5">
      <Campo
        id="negocio-contato"
        rotulo="Contato"
        placeholder="Procure pelo nome, e-mail ou telefone"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
      />
      {achados.length > 0 && (
        <ul className="grid rounded-md border border-linha">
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

function NovoNegocio({
  contato: contatoFixo,
  aoCriar,
  aoFechar,
  inicial,
}: {
  contato?: { id: string; nome: string };
  aoCriar: (n: Negocio) => void;
  aoFechar: () => void;
  /** M12-17: os campos que o coordenador sugeriu. */
  inicial?: CamposDoFormulario;
}) {
  const [contato, setContato] = useState<{ id: string; nome: string } | null>(contatoFixo ?? null);
  const sugerido = useContatoSugerido(contatoFixo ? undefined : inicial?.contatoId);
  useEffect(() => {
    if (sugerido) setContato(sugerido);
  }, [sugerido]);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  async function criar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!contato) return setMensagem({ tipo: "erro", texto: "Escolha o contato." });
    const f = new FormData(e.currentTarget);
    const r = await pedir<{ negocio: Negocio }>("POST", "/vendas/negocios", {
      titulo: String(f.get("titulo")).trim(),
      contatoId: contato.id,
    });
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    aoCriar(r.dados.negocio);
  }
  return (
    <Card className="gap-3">
      <div className="flex items-start justify-between gap-2">
        <CardTitulo>Novo negócio</CardTitulo>
        <Button variant="fantasma" size="icone" aria-label="Fechar" onClick={aoFechar}>
          <X />
        </Button>
      </div>
      {inicial && <AvisoDoRascunho />}
      <form className="grid gap-3" onSubmit={(e) => void criar(e)}>
        <Campo
          id="negocio-titulo"
          name="titulo"
          rotulo="O que está sendo vendido"
          required
          maxLength={200}
          defaultValue={inicial?.titulo ?? ""}
        />
        {contatoFixo ? (
          <p className="text-sm text-texto-2">Contato: {contatoFixo.nome}</p>
        ) : (
          <>
            {contato && <p className="text-sm text-texto-2">Contato: {contato.nome}</p>}
            <EscolherContato aoEscolher={setContato} />
          </>
        )}
        {mensagem && <Aviso {...mensagem} />}
        <Button type="submit" className="justify-self-start">
          Criar negócio
        </Button>
      </form>
    </Card>
  );
}

function Cartao({
  n,
  funil,
  pessoas,
  podeEditar,
  aoMover,
}: {
  n: ResumoDoNegocio;
  funil: Funil;
  pessoas: PessoaDaEmpresa[];
  podeEditar: boolean;
  aoMover: (n: ResumoDoNegocio, etapaId: string) => void;
}) {
  return (
    <li
      draggable={podeEditar}
      onDragStart={(e) => e.dataTransfer.setData("text/negocio", n.id)}
      className="grid gap-1 rounded-md border border-linha bg-cartao p-3 text-sm shadow-xs"
    >
      <div className="flex items-start justify-between gap-2">
        <a href={`/vendas/${n.id}`} className="font-medium hover:underline">
          {n.titulo}
        </a>
        <SeloDaNota nota={n.nota} />
      </div>
      <span className="text-texto-2">{n.contato.nome}</span>
      <span>{valor(n)}</span>
      <span className="text-xs text-texto-2">
        {nomeDoResponsavel(n.responsavel, pessoas)}
        {n.previsaoDeFechamento ? ` · fecha em ${dia(n.previsaoDeFechamento)}` : ""}
      </span>
      {podeEditar && (
        <select
          aria-label={`Mover ${n.titulo}`}
          className="mt-1 h-9 rounded-md border border-linha bg-cartao px-2 text-sm"
          value={n.etapaId}
          onChange={(e) => aoMover(n, e.target.value)}
        >
          {funil.etapas.map((e) => (
            <option key={e.id} value={e.id}>
              {e.nome}
            </option>
          ))}
        </select>
      )}
    </li>
  );
}

export function Vendas({
  podeCriar,
  podeEditar,
  podeConfigurar,
}: {
  podeCriar: boolean;
  podeEditar: boolean;
  podeConfigurar: boolean;
}) {
  const { funis } = useFunis();
  const motivos = useMotivos();
  const pessoas = usePessoas();
  const [funilId, setFunilId] = useState("");
  const [visao, setVisao] = useState<"kanban" | "lista">("kanban");
  const [texto, setTexto] = useState("");
  const [negocios, setNegocios] = useState<ResumoDoNegocio[] | null>(null);
  const [fechados, setFechados] = useState<ResumoDoNegocio[]>([]);
  const [criando, setCriando] = useState(false);
  const [perdendo, setPerdendo] = useState<{ n: ResumoDoNegocio; etapaId: string } | null>(null);
  // M12-17: o formulário preenchido pelo coordenador (?rascunho=); nada salva sem o toque em "Criar negócio".
  const rascunho = useRascunho("negocio");
  const inicialDoRascunho = rascunho.tipo === "pronto" ? rascunho.campos : undefined;
  useEffect(() => {
    if (inicialDoRascunho && podeCriar) setCriando(true);
  }, [inicialDoRascunho, podeCriar]);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const funil = funis?.find((f) => f.id === funilId) ?? funis?.[0];

  const carregar = useCallback(async () => {
    if (!funil) return;
    const q = (situacao: string) =>
      `/vendas/negocios?funilId=${funil.id}&situacao=${situacao}${texto.trim() ? `&texto=${encodeURIComponent(texto.trim())}` : ""}`;
    const [abertos, ganhos, perdidos] = await Promise.all([
      pedir<{ negocios: ResumoDoNegocio[] }>("GET", q("aberto")),
      pedir<{ negocios: ResumoDoNegocio[] }>("GET", q("ganho")),
      pedir<{ negocios: ResumoDoNegocio[] }>("GET", q("perdido")),
    ]);
    setNegocios(abertos.dados?.negocios ?? []);
    setFechados([...(ganhos.dados?.negocios ?? []), ...(perdidos.dados?.negocios ?? [])]);
  }, [funil, texto]);
  useEffect(() => {
    const t = setTimeout(() => void carregar(), 200);
    return () => clearTimeout(t);
  }, [carregar]);

  async function mover(n: ResumoDoNegocio, etapaId: string, motivoDaPerdaId?: string, observacao?: string) {
    const etapa = funil?.etapas.find((e) => e.id === etapaId);
    if (!etapa || etapaId === n.etapaId) return;
    if (etapa.tipo === "perdido" && !motivoDaPerdaId) return setPerdendo({ n, etapaId });
    const r = await pedir("POST", `/vendas/negocios/${n.id}/mover`, {
      etapaId,
      ...(motivoDaPerdaId ? { motivoDaPerdaId } : {}),
      ...(observacao?.trim() ? { observacao: observacao.trim() } : {}),
    });
    setPerdendo(null);
    setMensagem(
      r.ok
        ? { tipo: "ok", texto: `${n.titulo}: ${etapa.tipo === "ganho" ? "ganho!" : etapa.nome}.` }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    void carregar();
  }

  const todos = useMemo(() => [...(negocios ?? []), ...fechados], [negocios, fechados]);
  const daEtapa = (etapaId: string) => todos.filter((n) => n.etapaId === etapaId);
  const total = (lista: ResumoDoNegocio[]) => {
    const moeda = lista[0]?.moeda ?? "BRL";
    const soma = lista.filter((n) => n.moeda === moeda).reduce((s, n) => s + (n.valorCentavos ?? 0), 0);
    return lista.some((n) => n.valorCentavos !== null) ? precoParaMostrar(soma, moeda, "avulso") : "";
  };

  if (funis === null) return null;
  return (
    <main className="grid gap-4 px-4 py-5 md:py-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="text-2xl font-bold tracking-tight">Vendas</h1>
          <p className="text-texto-2">Os negócios de cada contato, etapa por etapa do funil.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {podeCriar && (
            <Button onClick={() => setCriando(true)}>
              <Plus />
              Novo negócio
            </Button>
          )}
          <Button variant="contorno" onClick={() => irPara("/vendas/midias")}>
            <Images />
            Mídias
          </Button>
          <Button variant="contorno" onClick={() => irPara("/vendas/cadencias")}>
            <Repeat />
            Cadências
          </Button>
          {podeConfigurar && (
            <Button variant="contorno" onClick={() => irPara("/vendas/configuracoes")}>
              <Settings />
              Configurações
            </Button>
          )}
        </div>
      </header>
      {mensagem && <Aviso {...mensagem} />}
      {rascunho.tipo === "vencido" && <Aviso tipo="erro" texto={AVISO_DO_RASCUNHO_VENCIDO} />}
      {criando && (
        <NovoNegocio
          {...(inicialDoRascunho ? { inicial: inicialDoRascunho } : {})}
          aoFechar={() => setCriando(false)}
          aoCriar={(n) => {
            setCriando(false);
            setMensagem({ tipo: "ok", texto: `Negócio “${n.titulo}” criado.` });
            void carregar();
          }}
        />
      )}
      {perdendo && (
        <MotivoDaPerda
          titulo={perdendo.n.titulo}
          motivos={motivos}
          aoCancelar={() => setPerdendo(null)}
          aoConfirmar={(m, o) => void mover(perdendo.n, perdendo.etapaId, m, o)}
        />
      )}
      <div className="flex flex-wrap gap-2">
        {funis.length > 1 && (
          <select
            aria-label="Funil"
            className={seletor}
            value={funil?.id ?? ""}
            onChange={(e) => setFunilId(e.target.value)}
          >
            {funis.map((f) => (
              <option key={f.id} value={f.id}>
                {f.nome}
              </option>
            ))}
          </select>
        )}
        <input
          aria-label="Procurar negócios"
          placeholder="Procurar pelo título ou pelo contato"
          className="h-11 min-w-0 flex-1 rounded-md border border-linha bg-cartao px-3 text-base"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
        />
        <fieldset className="flex rounded-md border border-linha" aria-label="Visão">
          {(["kanban", "lista"] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={visao === v}
              onClick={() => setVisao(v)}
              className={cn("min-h-11 px-3 text-sm", visao === v ? "bg-tinta text-sobre-tinta" : "")}
            >
              {v === "kanban" ? "Kanban" : "Lista"}
            </button>
          ))}
        </fieldset>
      </div>

      {funil && visao === "kanban" && (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {funil.etapas.map((e) => {
            const lista = daEtapa(e.id);
            return (
              <section
                key={e.id}
                aria-label={e.nome}
                onDragOver={(ev) => podeEditar && ev.preventDefault()}
                onDrop={(ev) => {
                  const id = ev.dataTransfer.getData("text/negocio");
                  const n = todos.find((x) => x.id === id);
                  if (n) void mover(n, e.id);
                }}
                className={cn(
                  "grid w-72 shrink-0 content-start gap-2 rounded-lg border border-linha p-2",
                  e.tipo === "ganho" ? "bg-ok/5" : e.tipo === "perdido" ? "bg-perigo/5" : "bg-suave/50",
                )}
              >
                <header className="flex items-baseline justify-between gap-2 px-1">
                  <h2 className="text-sm font-semibold">
                    {e.nome} <span className="font-normal text-texto-2">({lista.length})</span>
                  </h2>
                  <span className="text-xs text-texto-2">{total(lista)}</span>
                </header>
                <ul className="grid gap-2">
                  {lista.map((n) => (
                    <Cartao
                      key={n.id}
                      n={n}
                      funil={funil}
                      pessoas={pessoas}
                      podeEditar={podeEditar}
                      aoMover={(x, etapaId) => void mover(x, etapaId)}
                    />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      {funil && visao === "lista" && (
        <Card className="gap-0 p-0">
          {todos.length === 0 ? (
            <p className="p-4 text-sm text-texto-2">Nenhum negócio neste funil.</p>
          ) : (
            <ul>
              {todos.map((n) => (
                <li
                  key={n.id}
                  className="flex flex-wrap items-center gap-3 border-t border-linha px-4 py-3 first:border-t-0"
                >
                  <a href={`/vendas/${n.id}`} className="grid min-w-0 flex-1 gap-0.5">
                    <span className="truncate font-medium hover:underline">{n.titulo}</span>
                    <span className="text-xs text-texto-2">
                      {n.contato.nome} · {funil.etapas.find((e) => e.id === n.etapaId)?.nome}
                    </span>
                  </a>
                  <SeloDaNota nota={n.nota} />
                  <span className="text-sm">{valor(n)}</span>
                  <span className="text-xs text-texto-2">{nomeDoResponsavel(n.responsavel, pessoas)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </main>
  );
}

interface FichaDoNegocio {
  negocio: Negocio;
  acontecimentos: {
    tipo: string;
    pessoaId: string | null;
    agenteId: string | null;
    deEtapaId: string | null;
    paraEtapaId: string | null;
    detalhes?: {
      nota?: number;
      eventoId?: string;
      dia?: string;
      hora?: string;
      titulo?: string;
      prazo?: { dia?: string; hora?: string } | null;
    };
    criadoEm: string;
  }[];
}

const NOMES_DOS_ACONTECIMENTOS: Record<string, string> = {
  criou: "Criou o negócio",
  mudou: "Mudou os dados",
  moveu: "Moveu",
  ganhou: "Marcou como ganho",
  perdeu: "Marcou como perdido",
  reabriu: "Reabriu",
  avaliou: "Deu a nota",
  marcou_reuniao: "Marcou a reunião",
  criou_tarefa: "Criou a tarefa para a equipe",
};

/** O complemento de cada acontecimento na linha do tempo (a etapa, a nota, o dia da reunião). */
function detalheDoAcontecimento(
  a: FichaDoNegocio["acontecimentos"][number],
  funil: Funil | undefined,
): string {
  if (a.tipo === "moveu" && a.paraEtapaId)
    return ` para ${funil?.etapas.find((e) => e.id === a.paraEtapaId)?.nome ?? "outra etapa"}`;
  if (a.tipo === "avaliou" && a.detalhes?.nota !== undefined) return ` ${a.detalhes.nota}`;
  if (a.tipo === "marcou_reuniao" && a.detalhes?.dia)
    return ` para ${dia(a.detalhes.dia)} às ${a.detalhes.hora ?? ""}`;
  if (a.tipo === "criou_tarefa" && a.detalhes?.titulo) {
    const prazo = a.detalhes.prazo;
    return ` “${a.detalhes.titulo}”${prazo?.dia ? ` para ${dia(prazo.dia)}${prazo.hora ? ` às ${prazo.hora}` : ""}` : ""}`;
  }
  return "";
}

export function PaginaDoNegocio({ id, podeEditar, euId }: { id: string; podeEditar: boolean; euId: string }) {
  const [ficha, setFicha] = useState<FichaDoNegocio | null | undefined>(undefined);
  const { funis } = useFunis(true);
  const motivos = useMotivos();
  const pessoas = usePessoas();
  const [catalogo, setCatalogo] = useState<ResumoDoCatalogo[]>([]);
  const [perdendo, setPerdendo] = useState<string | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);

  const carregar = useCallback(async () => {
    const r = await pedir<FichaDoNegocio>("GET", `/vendas/negocios/${id}`);
    setFicha(r.ok ? (r.dados ?? null) : null);
  }, [id]);
  useEffect(() => {
    void carregar();
    void pedir<{ itens: ResumoDoCatalogo[] }>("GET", "/catalogo").then((r) =>
      setCatalogo((r.dados?.itens ?? []).filter((i) => i.tipo !== "pacote")),
    );
  }, [carregar]);

  if (ficha === undefined) return null;
  if (ficha === null)
    return (
      <main className="px-4 py-8 text-sm text-texto-2">Negócio não encontrado entre os que você vê.</main>
    );
  const n = ficha.negocio;
  const funil = funis?.find((f) => f.id === n.funilId);
  const etapa = funil?.etapas.find((e) => e.id === n.etapaId);

  async function mover(etapaId: string, motivoDaPerdaId?: string, observacao?: string) {
    const destino = funil?.etapas.find((e) => e.id === etapaId);
    if (destino?.tipo === "perdido" && !motivoDaPerdaId) return setPerdendo(etapaId);
    const r = await pedir("POST", `/vendas/negocios/${id}/mover`, {
      etapaId,
      ...(motivoDaPerdaId ? { motivoDaPerdaId } : {}),
      ...(observacao?.trim() ? { observacao: observacao.trim() } : {}),
    });
    setPerdendo(null);
    setMensagem(r.ok ? { tipo: "ok", texto: "Etapa mudada." } : { tipo: "erro", texto: r.mensagem ?? "" });
    void carregar();
  }

  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const resp = String(f.get("responsavel"));
    const valorTexto = String(f.get("valor")).trim();
    const centavos = valorTexto ? centavosDoTexto(valorTexto) : null;
    if (valorTexto && centavos === null)
      return setMensagem({ tipo: "erro", texto: "Escreva o valor, por exemplo 1.500,00." });
    const atual = n.responsavel?.tipo === "pessoa" ? n.responsavel.pessoaId : "";
    // O responsável só vai se mudou (assim um agente responsável não some ao salvar outro campo).
    const r = await pedir("POST", `/vendas/negocios/${id}`, {
      titulo: String(f.get("titulo")).trim(),
      valorCentavos: centavos,
      previsaoDeFechamento: String(f.get("previsao")) || null,
      ...(resp !== atual ? { responsavel: resp ? { tipo: "pessoa", pessoaId: resp } : null } : {}),
    });
    setMensagem(r.ok ? { tipo: "ok", texto: "Negócio salvo." } : { tipo: "erro", texto: r.mensagem ?? "" });
    void carregar();
  }

  async function mudarItens(itens: { itemId: string; quantidade: number; descontoPorcento: number }[]) {
    const r = await pedir("POST", `/vendas/negocios/${id}`, { itens });
    setMensagem(
      r.ok
        ? { tipo: "ok", texto: "Itens salvos; o valor é a soma." }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    void carregar();
  }

  const fechada = n.situacao !== "aberto";
  const etapaDe = (tipo: TipoDeEtapa) => funil?.etapas.find((e) => e.tipo === tipo)?.id;
  return (
    <main className="mx-auto grid max-w-3xl gap-4 px-4 py-5 md:py-8">
      <a href="/vendas" className="flex items-center gap-1 text-sm text-texto-2 hover:underline">
        <ArrowLeft className="size-4" /> Vendas
      </a>
      <header className="grid gap-1">
        <h1 className="text-2xl font-bold tracking-tight">{n.titulo}</h1>
        <p className="text-texto-2">
          <a href={`/contatos/${n.contato.id}`} className="underline-offset-2 hover:underline">
            {n.contato.nome}
          </a>
          {n.organizacao ? ` · ${n.organizacao.nome}` : ""} · {valor(n)} ·{" "}
          <span
            className={cn(n.situacao === "ganho" && "text-ok", n.situacao === "perdido" && "text-perigo")}
          >
            {n.situacao === "aberto" ? etapa?.nome : n.situacao === "ganho" ? "Ganho" : "Perdido"}
          </span>
          {" · "}
          <a
            className="text-tinta underline-offset-2 hover:underline"
            href={linkParaMarcarReuniao({
              contato: n.contato,
              negocioId: n.id,
              titulo: `Reunião: ${n.titulo}`,
            })}
          >
            Marcar reunião
          </a>
        </p>
        {n.situacao === "aberto" && (
          <LinkDeReuniao euId={euId} titulo={`Reunião: ${n.titulo}`.slice(0, 200)} negocioId={n.id} />
        )}
        {n.motivoDaPerda && (
          <p className="text-sm text-texto-2">
            Motivo: {n.motivoDaPerda.nome}
            {n.observacaoDaPerda ? `. ${n.observacaoDaPerda}` : ""}
          </p>
        )}
      </header>
      {mensagem && <Aviso {...mensagem} />}
      {perdendo && (
        <MotivoDaPerda
          titulo={n.titulo}
          motivos={motivos}
          aoCancelar={() => setPerdendo(null)}
          aoConfirmar={(m, o) => void mover(perdendo, m, o)}
        />
      )}
      {podeEditar && funil && (
        <Card className="gap-3">
          <CardTitulo>Etapa</CardTitulo>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Etapa do negócio"
              className={seletor}
              value={n.etapaId}
              onChange={(e) => void mover(e.target.value)}
            >
              {funil.etapas.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nome}
                </option>
              ))}
            </select>
            {!fechada && etapaDe("ganho") && (
              <Button variant="contorno" onClick={() => void mover(etapaDe("ganho") as string)}>
                <Trophy />
                Ganho
              </Button>
            )}
            {!fechada && etapaDe("perdido") && (
              <Button variant="contorno" onClick={() => setPerdendo(etapaDe("perdido") as string)}>
                Perdido
              </Button>
            )}
          </div>
        </Card>
      )}
      <Card className="gap-3">
        <CardTitulo>Dados</CardTitulo>
        <form key={n.atualizadoEm} className="grid gap-3" onSubmit={(e) => void salvar(e)}>
          <fieldset disabled={!podeEditar} className="grid gap-3">
            <Campo
              id="negocio-titulo-ficha"
              name="titulo"
              rotulo="Título"
              required
              maxLength={200}
              defaultValue={n.titulo}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo
                id="negocio-valor"
                name="valor"
                rotulo={`Valor (${n.moeda})`}
                inputMode="decimal"
                defaultValue={
                  n.valorCentavos === null
                    ? ""
                    : (n.valorCentavos / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 })
                }
              />
              <Campo
                id="negocio-previsao"
                name="previsao"
                type="date"
                rotulo="Previsão de fechamento"
                defaultValue={n.previsaoDeFechamento ?? ""}
              />
            </div>
            <div className="grid gap-1.5">
              <label htmlFor="negocio-responsavel" className="text-sm font-medium">
                Responsável
              </label>
              <select
                id="negocio-responsavel"
                name="responsavel"
                className={seletor}
                defaultValue={n.responsavel?.tipo === "pessoa" ? n.responsavel.pessoaId : ""}
              >
                <option value="">{n.responsavel?.tipo === "agente" ? "Um agente" : "Sem responsável"}</option>
                {pessoas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome}
                  </option>
                ))}
              </select>
            </div>
          </fieldset>
          {podeEditar && (
            <Button type="submit" className="justify-self-start">
              Salvar
            </Button>
          )}
        </form>
      </Card>
      <QualificacaoNaFicha
        key={n.nota?.em ?? "sem-nota"}
        n={n}
        podeEditar={podeEditar}
        aoSalvar={(m) => {
          setMensagem(m);
          void carregar();
        }}
      />
      <ItensDoNegocio n={n} catalogo={catalogo} podeEditar={podeEditar} aoMudar={(l) => void mudarItens(l)} />
      <PropostasDoNegocio
        n={n}
        podeEditar={podeEditar}
        aoMudar={(m) => {
          setMensagem(m);
          void carregar();
        }}
      />
      <CadenciaDoNegocio key={`${n.id}-${n.situacao}`} n={n} podeEditar={podeEditar} aoMudar={setMensagem} />
      <LancamentosLigados negocioId={n.id} />
      <Card className="gap-2">
        <CardTitulo>Linha do tempo</CardTitulo>
        <ul className="grid gap-1 text-sm">
          {ficha.acontecimentos.map((a) => (
            <li
              key={`${a.criadoEm}-${a.tipo}`}
              className="flex flex-wrap gap-2 border-t border-linha pt-1 first:border-t-0"
            >
              <span className="text-texto-2">{new Date(a.criadoEm).toLocaleString("pt-BR")}</span>
              <span>
                {NOMES_DOS_ACONTECIMENTOS[a.tipo] ?? a.tipo}
                {detalheDoAcontecimento(a, funil)}
              </span>
              <span className="text-texto-2">
                {a.agenteId
                  ? "por um agente"
                  : a.pessoaId
                    ? `por ${pessoas.find((p) => p.id === a.pessoaId)?.nome ?? "alguém"}`
                    : a.tipo === "ganhou"
                      ? "pelo aceite da proposta"
                      : "pelo canal"}
              </span>
            </li>
          ))}
        </ul>
      </Card>
      <ChamadosLigados filtros={[{ negocioId: id }]} />
    </main>
  );
}

const NOMES_DAS_SITUACOES_DA_PROPOSTA: Record<Proposta["situacao"], string> = {
  rascunho: "Rascunho",
  enviada: "Enviada",
  vista: "Vista pelo cliente",
  aceita: "Aceita",
  recusada: "Recusada",
  vencida: "Vencida",
  substituida: "Substituída por uma versão nova",
};

/**
 * As propostas do negócio (M9-08, decisão 0076): o rascunho a partir dos itens, mudar (a enviada vira versão nova),
 * enviar pela conversa ou gerar o link, o PDF e, depois do aceite, quem aceitou e o comprovante.
 */
function PropostasDoNegocio({
  n,
  podeEditar,
  aoMudar,
}: {
  n: Negocio;
  podeEditar: boolean;
  aoMudar: (m: Mensagem) => void;
}) {
  const [propostas, setPropostas] = useState<Proposta[]>([]);
  const [conversas, setConversas] = useState<ResumoDaConversa[]>([]);
  const [editando, setEditando] = useState<string | null>(null);
  const [link, setLink] = useState<{ id: string; link: string } | null>(null);
  // Um pedido por vez (ajuste da M9-08): o clique a mais enquanto o pedido anda não cria outro rascunho nem manda de
  // novo. A ref trava na hora; o estado desliga os botões na tela.
  const [ocupado, setOcupado] = useState(false);
  const andando = useRef(false);
  const umPorVez = async (trabalho: () => Promise<void>) => {
    if (andando.current) return;
    andando.current = true;
    setOcupado(true);
    try {
      await trabalho();
    } finally {
      andando.current = false;
      setOcupado(false);
    }
  };
  const carregar = useCallback(async () => {
    const r = await pedir<{ propostas: Proposta[] }>("GET", `/vendas/negocios/${n.id}/propostas`);
    setPropostas(r.dados?.propostas ?? []);
  }, [n.id]);
  useEffect(() => {
    void carregar();
    void pedir<{ conversas: ResumoDaConversa[] }>(
      "GET",
      `/conversas-com-contatos?contato=${n.contato.id}`,
    ).then((r) =>
      setConversas((r.dados?.conversas ?? []).filter((c) => c.conversa.situacao !== "resolvida")),
    );
  }, [carregar, n.contato.id]);

  const nova = () =>
    umPorVez(async () => {
      const r = await pedir<{ proposta: Proposta }>("POST", "/vendas/propostas", { negocioId: n.id });
      aoMudar(
        r.ok
          ? { tipo: "ok", texto: `Rascunho da proposta Nº ${r.dados?.proposta.numero} criado.` }
          : { tipo: "erro", texto: r.mensagem ?? "" },
      );
      await carregar();
    });
  const apagar = (p: Proposta) => {
    if (!confirm(`Apagar o rascunho da proposta Nº ${p.numero}? Não dá para desfazer.`)) return;
    return umPorVez(async () => {
      const r = await pedir<{ ok: true }>("DELETE", `/vendas/propostas/${p.id}`);
      if (r.ok && editando === p.id) setEditando(null);
      aoMudar(
        r.ok
          ? { tipo: "ok", texto: `Rascunho da proposta Nº ${p.numero} apagado.` }
          : { tipo: "erro", texto: r.mensagem ?? "" },
      );
      await carregar();
    });
  };
  async function salvar(p: Proposta, e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const r = await pedir<{ proposta: Proposta }>("POST", `/vendas/propostas/${p.id}`, {
      titulo: String(f.get("titulo")).trim(),
      condicoes: String(f.get("condicoes")),
      pagamento: {
        parcelas: Number(f.get("parcelas")),
        forma: String(f.get("forma")) as FormaDePagamento,
        diasParaPagar: Number(f.get("diasParaPagar")),
      },
      validaAte: String(f.get("validaAte")),
    });
    if (r.ok) setEditando(null);
    aoMudar(
      r.ok
        ? {
            tipo: "ok",
            texto:
              r.dados?.proposta.versao !== p.versao
                ? `Versão ${r.dados?.proposta.versao} criada; a anterior foi substituída.`
                : "Proposta salva.",
          }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    void carregar();
  }
  const enviar = (p: Proposta, conversaId: string | null) =>
    umPorVez(async () => {
      const r = await pedir<{ link: string }>(
        "POST",
        `/vendas/propostas/${p.id}/enviar`,
        conversaId ? { meio: "conversa", conversaId } : { meio: "link" },
      );
      if (r.ok && r.dados) setLink({ id: p.id, link: r.dados.link });
      aoMudar(
        r.ok
          ? {
              tipo: "ok",
              texto: conversaId ? "Proposta enviada pela conversa." : "Link da proposta pronto para copiar.",
            }
          : { tipo: "erro", texto: r.mensagem ?? "" },
      );
      await carregar();
    });

  const aberto = n.situacao === "aberto";
  return (
    <Card className="gap-3" role="region" aria-label="Propostas">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitulo>Propostas</CardTitulo>
        {podeEditar && aberto && (
          <Button size="pequeno" variant="contorno" disabled={ocupado} onClick={() => void nova()}>
            <Plus />
            Nova proposta
          </Button>
        )}
      </div>
      {propostas.length === 0 && (
        <p className="text-sm text-texto-2">
          Nenhuma proposta. A proposta usa os itens do catálogo do negócio.
        </p>
      )}
      <ul className="grid gap-3">
        {propostas.map((p) => (
          <li
            key={p.id}
            className="grid gap-2 border-t border-linha pt-3 text-sm first:border-t-0 first:pt-0"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">
                Proposta Nº {p.numero}
                {p.versao > 1 ? ` · versão ${p.versao}` : ""}
              </span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-xs",
                  p.situacao === "aceita" ? "bg-ok/10 text-ok-texto" : "bg-suave text-texto-2",
                  p.situacao === "recusada" && "bg-perigo/10 text-perigo",
                )}
              >
                {NOMES_DAS_SITUACOES_DA_PROPOSTA[p.situacao]}
              </span>
              <span className="ml-auto">{precoParaMostrar(p.valorCentavos, p.moeda, "avulso")}</span>
            </div>
            <span className="text-xs text-texto-2">
              {textoDoPagamento(p.pagamento, p.valorCentavos, p.moeda)}
            </span>
            <span className="text-xs text-texto-2">
              {p.titulo} · válida até {dia(p.validaAte)}
              {p.vistaEm ? ` · vista em ${new Date(p.vistaEm).toLocaleString("pt-BR")}` : ""}
            </span>
            {p.aceite && (
              <p className="text-ok-texto">
                Aceita por {p.aceite.nome} em {new Date(p.aceite.em).toLocaleString("pt-BR")}, com o código
                pelo {p.aceite.meio === "whatsapp" ? "WhatsApp" : "chat do site"}.
              </p>
            )}
            {p.motivoDaRecusa && <p className="text-texto-2">Motivo da recusa: {p.motivoDaRecusa}</p>}
            <div className="flex flex-wrap items-center gap-2">
              {p.pdfSha256 && (
                <a
                  className="text-sm underline-offset-2 hover:underline"
                  href={`/api/vendas/propostas/${p.id}/pdf`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Baixar o PDF
                </a>
              )}
              {p.lancamentoId && (
                <a
                  className="text-sm underline-offset-2 hover:underline"
                  href={`/financeiro/a-receber?id=${p.lancamentoId}`}
                >
                  Ver a conta a receber
                </a>
              )}
              {p.aceite && (
                <a
                  className="text-sm underline-offset-2 hover:underline"
                  href={`/api/vendas/propostas/${p.id}/comprovante`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Baixar o comprovante
                </a>
              )}
              {(p.link ?? (link?.id === p.id ? link.link : null)) &&
                (p.situacao === "enviada" || p.situacao === "vista") && (
                  <BotaoDeCopiar texto={(p.link ?? link?.link) as string} rotulo="Copiar o link" />
                )}
              {podeEditar &&
                aberto &&
                (p.situacao === "rascunho" || p.situacao === "enviada" || p.situacao === "vista") && (
                  <Button
                    size="pequeno"
                    variant="fantasma"
                    onClick={() => setEditando(editando === p.id ? null : p.id)}
                  >
                    {p.situacao === "rascunho" ? "Editar" : "Fazer versão nova"}
                  </Button>
                )}
              {podeEditar && p.situacao === "rascunho" && p.versao === 1 && (
                <Button
                  size="pequeno"
                  variant="fantasma"
                  className="text-perigo"
                  disabled={ocupado}
                  aria-label={`Apagar o rascunho da proposta Nº ${p.numero}`}
                  onClick={() => void apagar(p)}
                >
                  Apagar
                </Button>
              )}
            </div>
            {podeEditar && aberto && p.situacao === "rascunho" && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={`Enviar a proposta Nº ${p.numero} pela conversa`}
                  className="h-9 rounded-md border border-linha bg-cartao px-2 text-sm"
                  disabled={ocupado}
                  value=""
                  onChange={(e) => e.target.value && void enviar(p, e.target.value)}
                >
                  <option value="">Enviar pela conversa...</option>
                  {conversas.map((c) => (
                    <option key={c.conversa.id} value={c.conversa.id}>
                      {c.conversa.canal.nome} ({c.conversa.identificador})
                    </option>
                  ))}
                </select>
                <Button
                  size="pequeno"
                  variant="contorno"
                  disabled={ocupado}
                  onClick={() => void enviar(p, null)}
                >
                  Gerar o link para copiar
                </Button>
              </div>
            )}
            {editando === p.id && (
              <form key={p.id} className="grid gap-2" onSubmit={(e) => void salvar(p, e)}>
                <Campo
                  id={`proposta-titulo-${p.id}`}
                  name="titulo"
                  rotulo="Título"
                  required
                  defaultValue={p.titulo}
                />
                <label className="grid gap-1.5 text-sm">
                  <span className="font-medium">Condições (prazo, pagamento, garantia)</span>
                  <textarea
                    name="condicoes"
                    className="rounded-md border border-linha bg-cartao p-2 text-base"
                    rows={3}
                    maxLength={5000}
                    defaultValue={p.condicoes}
                  />
                </label>
                <fieldset className="grid gap-2 sm:grid-cols-3">
                  <legend className="mb-1 text-sm font-medium">Pagamento</legend>
                  <label className="grid gap-1.5 text-sm" htmlFor={`proposta-parcelas-${p.id}`}>
                    Parcelas
                    <select
                      id={`proposta-parcelas-${p.id}`}
                      name="parcelas"
                      className={seletor}
                      defaultValue={p.pagamento.parcelas}
                    >
                      {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                        <option key={n} value={n}>
                          {n === 1 ? "À vista" : `${n} parcelas mensais`}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="grid gap-1.5 text-sm" htmlFor={`proposta-forma-${p.id}`}>
                    Forma
                    <select
                      id={`proposta-forma-${p.id}`}
                      name="forma"
                      className={seletor}
                      defaultValue={p.pagamento.forma}
                    >
                      {FORMAS_DE_PAGAMENTO.map((x) => (
                        <option key={x} value={x}>
                          {NOMES_DAS_FORMAS[x]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Campo
                    id={`proposta-dias-${p.id}`}
                    name="diasParaPagar"
                    type="number"
                    min={0}
                    max={90}
                    rotulo="Dias até o 1º vencimento"
                    required
                    defaultValue={p.pagamento.diasParaPagar}
                  />
                </fieldset>
                <Campo
                  id={`proposta-validade-${p.id}`}
                  name="validaAte"
                  type="date"
                  rotulo="Válida até"
                  required
                  defaultValue={p.validaAte}
                />
                <div className="flex gap-2">
                  <Button type="submit">
                    {p.situacao === "rascunho" ? "Salvar" : "Criar a versão nova"}
                  </Button>
                  <Button type="button" variant="fantasma" onClick={() => setEditando(null)}>
                    Cancelar
                  </Button>
                </div>
              </form>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ItensDoNegocio({
  n,
  catalogo,
  podeEditar,
  aoMudar,
}: {
  n: Negocio;
  catalogo: ResumoDoCatalogo[];
  podeEditar: boolean;
  aoMudar: (itens: { itemId: string; quantidade: number; descontoPorcento: number }[]) => void;
}) {
  const [novo, setNovo] = useState("");
  const atuais = n.itens.map((i) => ({
    itemId: i.itemId,
    quantidade: i.quantidade,
    descontoPorcento: i.descontoPorcento,
  }));
  const daMoeda = catalogo.filter((i) => i.moeda === n.moeda && !n.itens.some((x) => x.itemId === i.id));
  return (
    <Card className="gap-3">
      <div className="grid gap-1">
        <CardTitulo>Itens do catálogo</CardTitulo>
        <CardDescricao>
          Com itens, o valor do negócio é a soma deles (com o desconto de cada um).
        </CardDescricao>
      </div>
      {n.itens.length === 0 && <p className="text-sm text-texto-2">Nenhum item.</p>}
      <ul className="grid gap-2">
        {n.itens.map((i) => (
          <li key={i.itemId} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-0 flex-1">
              {String(i.quantidade).replace(".", ",")} × {i.nome} (
              {precoParaMostrar(i.precoCentavos, n.moeda, "avulso")})
              {i.descontoPorcento ? ` com ${String(i.descontoPorcento).replace(".", ",")}% de desconto` : ""}
            </span>
            {podeEditar && (
              <Button
                variant="fantasma"
                size="icone"
                aria-label={`Tirar ${i.nome}`}
                onClick={() => aoMudar(atuais.filter((x) => x.itemId !== i.itemId))}
              >
                <Trash2 />
              </Button>
            )}
          </li>
        ))}
      </ul>
      {podeEditar && daMoeda.length > 0 && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const q = Number(String(f.get("quantidade")).replace(",", "."));
            const d = Number(String(f.get("desconto") || "0").replace(",", "."));
            if (!novo || !(q > 0)) return;
            aoMudar([
              ...atuais,
              { itemId: novo, quantidade: q, descontoPorcento: d >= 0 && d <= 100 ? d : 0 },
            ]);
            setNovo("");
          }}
        >
          <select
            aria-label="Item do catálogo"
            className={seletor}
            value={novo}
            onChange={(e) => setNovo(e.target.value)}
          >
            <option value="">Escolha um item</option>
            {daMoeda.map((i) => (
              <option key={i.id} value={i.id}>
                {i.nome}
              </option>
            ))}
          </select>
          <input
            aria-label="Quantidade"
            name="quantidade"
            defaultValue="1"
            inputMode="decimal"
            className="h-11 w-20 rounded-md border border-linha bg-cartao px-2 text-base"
          />
          <input
            aria-label="Desconto em %"
            name="desconto"
            placeholder="Desconto %"
            inputMode="decimal"
            className="h-11 w-28 rounded-md border border-linha bg-cartao px-2 text-base"
          />
          <Button type="submit" variant="contorno">
            Pôr no negócio
          </Button>
        </form>
      )}
    </Card>
  );
}

/** Os negócios de um contato (ficha do contato e caixa de conversas), com "Criar negócio". */
export function NegociosDoContato({ contato }: { contato: { id: string; nome: string } }) {
  const [negocios, setNegocios] = useState<ResumoDoNegocio[] | null>(null);
  const [criando, setCriando] = useState(false);
  const carregar = useCallback(async () => {
    const lista = await Promise.all(
      ["aberto", "ganho", "perdido"].map((s) =>
        pedir<{ negocios: ResumoDoNegocio[] }>(
          "GET",
          `/vendas/negocios?contatoId=${contato.id}&situacao=${s}`,
        ),
      ),
    );
    if (lista.every((r) => !r.ok)) return setNegocios(null);
    setNegocios(lista.flatMap((r) => r.dados?.negocios ?? []));
  }, [contato.id]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  if (negocios === null) return null;
  return (
    <section className="grid gap-2" aria-label="Negócios do contato">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Negócios</h2>
        <Button size="pequeno" variant="contorno" onClick={() => setCriando(true)}>
          <Plus />
          Criar negócio
        </Button>
      </div>
      {criando && (
        <NovoNegocio
          contato={contato}
          aoFechar={() => setCriando(false)}
          aoCriar={() => {
            setCriando(false);
            void carregar();
          }}
        />
      )}
      {negocios.length === 0 ? (
        <p className="text-sm text-texto-2">Nenhum negócio ainda.</p>
      ) : (
        <ul className="grid gap-1 text-sm">
          {negocios.map((n) => (
            <li key={n.id}>
              <a href={`/vendas/${n.id}`} className="underline-offset-2 hover:underline">
                {n.titulo}
              </a>{" "}
              <span className="text-texto-2">
                · {valor(n)} · {n.situacao === "aberto" ? "aberto" : n.situacao}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Vendas > Configurações (quem tem "aprovar"): os funis com as etapas e os motivos de perda. */
export function ConfigDeVendas() {
  const { funis, carregar } = useFunis(true);
  const [editando, setEditando] = useState<Funil | "novo" | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  return (
    <main className="mx-auto grid max-w-3xl gap-4 px-4 py-5 md:py-8">
      <a href="/vendas" className="flex items-center gap-1 text-sm text-texto-2 hover:underline">
        <ArrowLeft className="size-4" /> Vendas
      </a>
      <h1 className="text-2xl font-bold tracking-tight">Configurar vendas</h1>
      {mensagem && <Aviso {...mensagem} />}
      <Card className="gap-3">
        <div className="flex items-center justify-between gap-2">
          <CardTitulo>Funis</CardTitulo>
          <Button size="pequeno" variant="contorno" onClick={() => setEditando("novo")}>
            <Plus />
            Novo funil
          </Button>
        </div>
        {editando && (
          <EditorDeFunil
            funil={editando === "novo" ? null : editando}
            aoSalvar={(t) => {
              setEditando(null);
              setMensagem({ tipo: "ok", texto: t });
              void carregar();
            }}
            aoFechar={() => setEditando(null)}
          />
        )}
        <ul className="grid gap-2">
          {(funis ?? []).map((f) => (
            <li
              key={f.id}
              className="flex flex-wrap items-center gap-2 border-t border-linha pt-2 text-sm first:border-t-0"
            >
              <span className="min-w-0 flex-1">
                <span className="font-medium">{f.nome}</span>
                {f.padrao ? " (padrão)" : ""}
                {f.arquivado ? " (arquivado)" : ""}
                <span className="block text-xs text-texto-2">{f.etapas.map((e) => e.nome).join(" → ")}</span>
              </span>
              <Button size="pequeno" variant="fantasma" onClick={() => setEditando(f)}>
                Editar
              </Button>
              {!f.padrao && (
                <Button
                  size="pequeno"
                  variant="fantasma"
                  onClick={async () => {
                    const r = await pedir("POST", `/vendas/funis/${f.id}`, { arquivado: !f.arquivado });
                    setMensagem(r.ok ? null : { tipo: "erro", texto: r.mensagem ?? "" });
                    void carregar();
                  }}
                >
                  {f.arquivado ? "Desarquivar" : "Arquivar"}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Card>
      <EditorDeMotivos />
      <PerfilDoClienteIdeal />
      <RegrasDasCadencias />
    </main>
  );
}

const listaDoTexto = (t: string) => [
  ...new Set(
    t
      .split(",")
      .map((x) => x.trim().slice(0, 60))
      .filter((x) => x.length > 0),
  ),
];

/** O perfil de cliente ideal (M9-06): o que o agente SDR lê para dar a nota, o vendedor padrão e a reunião. */
function PerfilDoClienteIdeal() {
  const pessoas = usePessoas();
  const [perfil, setPerfil] = useState<PerfilDeClienteIdeal | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  useEffect(() => {
    void pedir<{ perfil: PerfilDeClienteIdeal }>("GET", "/vendas/perfil").then((r) =>
      setPerfil(r.dados?.perfil ?? null),
    );
  }, []);
  if (!perfil) return null;

  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const orcamento = String(f.get("orcamento")).trim();
    const centavos = orcamento ? centavosDoTexto(orcamento) : null;
    if (orcamento && centavos === null)
      return setMensagem({ tipo: "erro", texto: "Escreva o orçamento, por exemplo 3.000,00." });
    const novo: PerfilDeClienteIdeal = {
      texto: String(f.get("texto")).trim(),
      segmentos: listaDoTexto(String(f.get("segmentos"))).slice(0, 20),
      portes: PORTES_DE_EMPRESA.filter((p) => f.get(`porte-${p}`) === "on"),
      regioes: listaDoTexto(String(f.get("regioes"))).slice(0, 30),
      orcamentoMinimoCentavos: centavos,
      vendedorPadraoId: String(f.get("vendedor")) || null,
      duracaoDaReuniao: Number(f.get("duracao")) as PerfilDeClienteIdeal["duracaoDaReuniao"],
      notaDeLeadQuente: Math.max(50, Math.min(95, Number(f.get("notaQuente")) || NOTA_DE_LEAD_QUENTE)),
    };
    const r = await pedir<{ perfil: PerfilDeClienteIdeal }>("POST", "/vendas/perfil", novo);
    if (r.ok && r.dados) setPerfil(r.dados.perfil);
    esquecerNotaDeLeadQuente();
    setMensagem(
      r.ok
        ? { tipo: "ok", texto: "Perfil de cliente ideal salvo." }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
  }

  return (
    <Card className="gap-3">
      <CardTitulo>Perfil de cliente ideal</CardTitulo>
      <CardDescricao>
        O agente SDR lê este perfil para qualificar cada lead pelos critérios do funil. O vendedor padrão
        recebe os leads quentes e as reuniões quando o negócio ainda não tem responsável.
      </CardDescricao>
      {mensagem && <Aviso {...mensagem} />}
      <form className="grid gap-3" onSubmit={(e) => void salvar(e)}>
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Quem é o seu cliente ideal</span>
          <textarea
            name="texto"
            className="rounded-md border border-linha bg-cartao p-2 text-base"
            rows={4}
            maxLength={4000}
            placeholder="Ex.: clínicas odontológicas pequenas que querem mais pacientes pela internet."
            defaultValue={perfil.texto}
          />
        </label>
        <Campo
          id="perfil-segmentos"
          name="segmentos"
          rotulo="Segmentos (separados por vírgula)"
          placeholder="clínicas, consultórios"
          defaultValue={perfil.segmentos.join(", ")}
        />
        <fieldset className="grid gap-1.5 text-sm">
          <legend className="font-medium">Porte</legend>
          <div className="flex flex-wrap gap-3">
            {PORTES_DE_EMPRESA.map((p: PorteDeEmpresa) => (
              <label key={p} className="inline-flex items-center gap-1.5">
                <input type="checkbox" name={`porte-${p}`} defaultChecked={perfil.portes.includes(p)} />
                {NOMES_DOS_PORTES[p]}
              </label>
            ))}
          </div>
        </fieldset>
        <Campo
          id="perfil-regioes"
          name="regioes"
          rotulo="Cidades ou estados (separados por vírgula)"
          placeholder="São Paulo, Campinas"
          defaultValue={perfil.regioes.join(", ")}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo
            id="perfil-orcamento"
            name="orcamento"
            rotulo="Orçamento mínimo (BRL)"
            inputMode="decimal"
            defaultValue={
              perfil.orcamentoMinimoCentavos === null
                ? ""
                : (perfil.orcamentoMinimoCentavos / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 })
            }
          />
          <div className="grid gap-1.5">
            <label htmlFor="perfil-duracao" className="text-sm font-medium">
              Duração da reunião
            </label>
            <select
              id="perfil-duracao"
              name="duracao"
              className={seletor}
              defaultValue={perfil.duracaoDaReuniao}
            >
              {[30, 45, 60].map((d) => (
                <option key={d} value={d}>
                  {d} minutos
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="grid gap-1.5">
          <label htmlFor="perfil-vendedor" className="text-sm font-medium">
            Vendedor padrão
          </label>
          <select
            id="perfil-vendedor"
            name="vendedor"
            className={seletor}
            defaultValue={perfil.vendedorPadraoId ?? ""}
          >
            <option value="">Ninguém (o SDR não marca reunião)</option>
            {pessoas.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
          </select>
        </div>
        <CampoDaNotaQuente valor={perfil.notaDeLeadQuente ?? NOTA_DE_LEAD_QUENTE} />
        <Button type="submit" className="justify-self-start">
          Salvar o perfil
        </Button>
      </form>
    </Card>
  );
}

const NOMES_DOS_TIPOS: Record<TipoDeEtapa, string> = { aberta: "Aberta", ganho: "Ganho", perdido: "Perdido" };
/** No seletor da cadência da etapa, a opção "Padrão do funil" (M9-15). */
const PADRAO_DO_FUNIL = "padrao-do-funil";

function EditorDeFunil({
  funil,
  aoSalvar,
  aoFechar,
}: {
  funil: Funil | null;
  aoSalvar: (texto: string) => void;
  aoFechar: () => void;
}) {
  const [nome, setNome] = useState(funil?.nome ?? "");
  const [padrao, setPadrao] = useState(funil?.padrao ?? false);
  // M9-08: o espaço onde nasce o projeto quando uma proposta deste funil é aceita.
  const [espaco, setEspaco] = useState(funil?.espacoParaProjetoId ?? "");
  const [espacos, setEspacos] = useState<{ id: string; nome: string }[]>([]);
  // M10-06: gerar a cobrança ao aceitar e a categoria de receita das contas a receber do aceite.
  const [gerarCobranca, setGerarCobranca] = useState(funil?.gerarCobrancaAoAceitar ?? false);
  const [categoria, setCategoria] = useState(funil?.categoriaDaReceitaId ?? "");
  const [categorias, setCategorias] = useState<{ id: string; nome: string }[]>([]);
  // M10-14: os canais da cobrança das vendas deste funil (nulo: os da empresa).
  const [canais, setCanais] = useState(funil?.canaisDaCobranca ?? null);
  useEffect(() => {
    void pedir<{ espacos: { id: string; nome: string }[] }>("GET", "/espacos").then((r) =>
      setEspacos(r.dados?.espacos ?? []),
    );
    void pedir<{ categorias: { id: string; nome: string; tipo: string; situacao: string }[] }>(
      "GET",
      "/financeiro/categorias?tipo=receita",
    ).then((r) =>
      setCategorias(
        (r.dados?.categorias ?? []).filter((c) => c.tipo === "receita" && c.situacao === "ativa"),
      ),
    );
  }, []);
  // M9-09: a cadência em que o negócio entra ao chegar à etapa aberta. M9-15: a cadência padrão do funil, usada nas
  // etapas abertas sem cadência própria marcadas com "Padrão do funil".
  const { cadencias } = useCadencias(true);
  const [cadenciaPadrao, setCadenciaPadrao] = useState(funil?.cadenciaPadraoId ?? "");
  const [etapas, setEtapas] = useState<
    {
      id?: string;
      nome: string;
      tipo: TipoDeEtapa;
      cadenciaId?: string | null;
      usaCadenciaPadrao?: boolean;
    }[]
  >(
    funil?.etapas.map((e) => ({
      id: e.id,
      nome: e.nome,
      tipo: e.tipo,
      cadenciaId: e.cadenciaId ?? null,
      usaCadenciaPadrao: e.usaCadenciaPadrao ?? false,
    })) ?? [
      { nome: "Novo lead", tipo: "aberta", usaCadenciaPadrao: false },
      { nome: "Ganho", tipo: "ganho" },
      { nome: "Perdido", tipo: "perdido" },
    ],
  );
  const nomeDaPadrao = cadencias?.find((k) => k.id === cadenciaPadrao)?.nome;
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const trocar = (i: number, j: number) =>
    setEtapas((l) => {
      const c = [...l];
      [c[i], c[j]] = [c[j] as (typeof l)[number], c[i] as (typeof l)[number]];
      return c;
    });
  async function salvar() {
    const r = await pedir("POST", funil ? `/vendas/funis/${funil.id}` : "/vendas/funis", {
      nome: nome.trim(),
      padrao,
      espacoParaProjetoId: espaco || null,
      cadenciaPadraoId: cadenciaPadrao || null,
      gerarCobrancaAoAceitar: gerarCobranca,
      canaisDaCobranca: canais,
      ...(categorias.length || categoria ? { categoriaDaReceitaId: categoria || null } : {}),
      etapas: etapas.map((e) => ({
        ...(e.id ? { id: e.id } : {}),
        nome: e.nome.trim(),
        tipo: e.tipo,
        ...(e.tipo === "aberta"
          ? { cadenciaId: e.cadenciaId ?? null, usaCadenciaPadrao: e.usaCadenciaPadrao ?? false }
          : {}),
      })),
    });
    if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    aoSalvar(funil ? "Funil salvo." : "Funil criado.");
  }
  return (
    <Card className="gap-3 bg-suave/40">
      <Campo
        id="funil-nome"
        rotulo="Nome do funil"
        value={nome}
        maxLength={80}
        onChange={(e) => setNome(e.target.value)}
      />
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={padrao}
          disabled={funil?.padrao === true}
          onChange={(e) => setPadrao(e.target.checked)}
        />
        {funil?.padrao
          ? "Funil padrão (para trocar, marque outro funil como padrão)"
          : "Funil padrão (usado quando ninguém escolhe outro)"}
      </label>
      <div className="grid gap-1.5">
        <label htmlFor="funil-espaco" className="text-sm font-medium">
          Ao aceitar uma proposta, criar o projeto no espaço
        </label>
        <select
          id="funil-espaco"
          className={seletor}
          value={espaco}
          onChange={(e) => setEspaco(e.target.value)}
        >
          <option value="">Não criar projeto</option>
          {espacos.map((x) => (
            <option key={x.id} value={x.id}>
              {x.nome}
            </option>
          ))}
        </select>
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={gerarCobranca} onChange={(e) => setGerarCobranca(e.target.checked)} />
        Gerar cobrança ao aceitar (com o Asaas ligado, a cobrança vai sozinha pelos canais da cobrança)
      </label>
      <SeletorDeCanais
        id="funil-canais"
        rotulo="Canais da cobrança das vendas deste funil"
        herdar="Os da empresa (Financeiro > Configurações)"
        canais={canais}
        aoMudar={setCanais}
      />
      {(categorias.length > 0 || categoria) && (
        <div className="grid gap-1.5">
          <label htmlFor="funil-categoria" className="text-sm font-medium">
            Categoria da receita das propostas aceitas
          </label>
          <select
            id="funil-categoria"
            className={seletor}
            value={categoria}
            onChange={(e) => setCategoria(e.target.value)}
          >
            <option value="">Sem categoria</option>
            {categoria && !categorias.some((k) => k.id === categoria) && (
              <option value={categoria}>Categoria arquivada</option>
            )}
            {categorias.map((k) => (
              <option key={k.id} value={k.id}>
                {k.nome}
              </option>
            ))}
          </select>
        </div>
      )}
      {cadencias && (cadencias.length > 0 || cadenciaPadrao) && (
        <div className="grid gap-1.5">
          <label htmlFor="funil-cadencia-padrao" className="text-sm font-medium">
            Cadência padrão do funil
          </label>
          <select
            id="funil-cadencia-padrao"
            className={seletor}
            value={cadenciaPadrao}
            onChange={(e) => setCadenciaPadrao(e.target.value)}
          >
            <option value="">Nenhuma</option>
            {cadenciaPadrao && !cadencias.some((k) => k.id === cadenciaPadrao) && (
              <option value={cadenciaPadrao}>Cadência desligada</option>
            )}
            {cadencias.map((k) => (
              <option key={k.id} value={k.id}>
                {k.nome}
              </option>
            ))}
          </select>
          <p className="text-xs text-texto-2">
            Vale nas etapas abertas marcadas com "Padrão do funil". Uma etapa com cadência própria usa a dela.
          </p>
        </div>
      )}
      <ol className="grid gap-2">
        {etapas.map((e, i) => (
          <li key={e.id ?? `nova-${i}`} className="flex flex-wrap items-center gap-2">
            <input
              aria-label={`Nome da etapa ${i + 1}`}
              className="h-11 min-w-0 flex-1 rounded-md border border-linha bg-cartao px-3 text-base"
              value={e.nome}
              maxLength={60}
              onChange={(ev) =>
                setEtapas((l) => l.map((x, j) => (j === i ? { ...x, nome: ev.target.value } : x)))
              }
            />
            <span className="w-16 text-xs text-texto-2">{NOMES_DOS_TIPOS[e.tipo]}</span>
            {e.tipo === "aberta" && cadencias && (cadencias.length > 0 || e.cadenciaId || cadenciaPadrao) && (
              <select
                aria-label={`Cadência da etapa ${i + 1}`}
                className="h-11 max-w-52 rounded-md border border-linha bg-cartao px-2 text-sm"
                value={e.cadenciaId ?? (e.usaCadenciaPadrao ? PADRAO_DO_FUNIL : "")}
                onChange={(ev) =>
                  setEtapas((l) =>
                    l.map((x, j) =>
                      j === i
                        ? {
                            ...x,
                            cadenciaId:
                              ev.target.value && ev.target.value !== PADRAO_DO_FUNIL ? ev.target.value : null,
                            usaCadenciaPadrao: ev.target.value === PADRAO_DO_FUNIL,
                          }
                        : x,
                    ),
                  )
                }
              >
                <option value={PADRAO_DO_FUNIL}>
                  {nomeDaPadrao ? `Padrão do funil (${nomeDaPadrao})` : "Padrão do funil"}
                </option>
                <option value="">Nenhuma</option>
                {e.cadenciaId && !cadencias.some((k) => k.id === e.cadenciaId) && (
                  <option value={e.cadenciaId}>Cadência desligada</option>
                )}
                {cadencias.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.nome}
                  </option>
                ))}
              </select>
            )}
            <Button
              size="icone"
              variant="fantasma"
              aria-label="Subir"
              disabled={i === 0}
              onClick={() => trocar(i, i - 1)}
            >
              <ArrowUp />
            </Button>
            <Button
              size="icone"
              variant="fantasma"
              aria-label="Descer"
              disabled={i === etapas.length - 1}
              onClick={() => trocar(i, i + 1)}
            >
              <ArrowDown />
            </Button>
            {e.tipo === "aberta" && (
              <Button
                size="icone"
                variant="fantasma"
                aria-label={`Tirar a etapa ${e.nome}`}
                onClick={() => setEtapas((l) => l.filter((_, j) => j !== i))}
              >
                <Trash2 />
              </Button>
            )}
          </li>
        ))}
      </ol>
      <Button
        size="pequeno"
        variant="contorno"
        className="justify-self-start"
        onClick={() => {
          const primeiraFechada = etapas.findIndex((e) => e.tipo !== "aberta");
          const nova = { nome: "Nova etapa", tipo: "aberta" as const, usaCadenciaPadrao: true };
          setEtapas((l) =>
            primeiraFechada < 0
              ? [...l, nova]
              : [...l.slice(0, primeiraFechada), nova, ...l.slice(primeiraFechada)],
          );
        }}
      >
        <Plus />
        Etapa
      </Button>
      {mensagem && <Aviso {...mensagem} />}
      <div className="flex gap-2">
        <Button onClick={() => void salvar()}>Salvar funil</Button>
        <Button variant="fantasma" onClick={aoFechar}>
          Cancelar
        </Button>
      </div>
      {/* M9-12: os critérios de qualificação e a regra do lead frio (só de um funil que já existe). */}
      {funil ? (
        <>
          {/* M9-13: o time de vendas do funil (o agente geral e os especialistas). */}
          <TimeDoFunil funil={funil} />
          <CriteriosDoFunil funil={funil} />
        </>
      ) : (
        <p className="text-sm text-texto-2">
          Depois de criar o funil, o time de vendas e os critérios de qualificação aparecem aqui (ele nasce
          com os critérios padrão).
        </p>
      )}
    </Card>
  );
}

function EditorDeMotivos() {
  const [motivos, setMotivos] = useState<{ id?: string; nome: string; arquivado: boolean }[] | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const carregar = useCallback(async () => {
    const r = await pedir<{ motivos: MotivoDePerda[] }>("GET", "/vendas/motivos?arquivados=1");
    setMotivos(r.dados?.motivos ?? []);
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  if (!motivos) return null;
  async function salvar() {
    const r = await pedir("POST", "/vendas/motivos", {
      motivos: (motivos ?? [])
        .filter((m) => m.nome.trim())
        .map((m) => ({ ...(m.id ? { id: m.id } : {}), nome: m.nome.trim(), arquivado: m.arquivado })),
    });
    setMensagem(r.ok ? { tipo: "ok", texto: "Motivos salvos." } : { tipo: "erro", texto: r.mensagem ?? "" });
    void carregar();
  }
  return (
    <Card className="gap-3">
      <CardTitulo>Motivos de perda</CardTitulo>
      <ul className="grid gap-2">
        {motivos.map((m, i) => (
          <li key={m.id ?? `novo-${i}`} className="flex items-center gap-2">
            <input
              aria-label={`Motivo ${i + 1}`}
              className="h-11 min-w-0 flex-1 rounded-md border border-linha bg-cartao px-3 text-base"
              value={m.nome}
              maxLength={80}
              onChange={(e) =>
                setMotivos((l) => (l ?? []).map((x, j) => (j === i ? { ...x, nome: e.target.value } : x)))
              }
            />
            <label className="flex items-center gap-1 text-xs">
              <input
                type="checkbox"
                checked={m.arquivado}
                onChange={(e) =>
                  setMotivos((l) =>
                    (l ?? []).map((x, j) => (j === i ? { ...x, arquivado: e.target.checked } : x)),
                  )
                }
              />
              Arquivado
            </label>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Button
          size="pequeno"
          variant="contorno"
          onClick={() => setMotivos((l) => [...(l ?? []), { nome: "", arquivado: false }])}
        >
          <Plus />
          Motivo
        </Button>
        <Button size="pequeno" onClick={() => void salvar()}>
          Salvar motivos
        </Button>
      </div>
      {mensagem && <Aviso {...mensagem} />}
    </Card>
  );
}

/** A opção do canal (Configurações > Canais): criar negócio para contato novo, com o funil. */
export function NegocioDoCanal({ canalId }: { canalId: string }) {
  const [opcao, setOpcao] = useState<{ criarParaContatoNovo: boolean; funilId: string | null } | null>(null);
  const { funis } = useFunis();
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  useEffect(() => {
    void pedir<{ criarParaContatoNovo: boolean; funilId: string | null }>(
      "GET",
      `/canais/${canalId}/negocio`,
    ).then((r) => setOpcao(r.dados ?? null));
  }, [canalId]);
  if (!opcao || !funis) return null;
  async function salvar(nova: typeof opcao) {
    setOpcao(nova);
    const r = await pedir("POST", `/canais/${canalId}/negocio`, nova);
    setMensagem(
      r.ok ? { tipo: "ok", texto: "Opção de vendas salva." } : { tipo: "erro", texto: r.mensagem ?? "" },
    );
  }
  return (
    <div className="grid gap-2 border-t border-linha pt-3">
      {/* M9-13: o funil por que o canal vende; o time de vendas dele atende o canal, mesmo sem criar negócio. */}
      <label className="grid gap-1 text-sm">
        <span>Vende pelo funil</span>
        <select
          aria-label="Funil por que o canal vende"
          className={cn(seletor, "w-full min-w-0")}
          value={opcao.funilId ?? ""}
          onChange={(e) => void salvar({ ...opcao, funilId: e.target.value || null })}
        >
          <option value="">Nenhum (o canal atende com o agente dele)</option>
          {funis.map((f) => (
            <option key={f.id} value={f.id}>
              {f.padrao ? `${f.nome} (padrão)` : f.nome}
            </option>
          ))}
        </select>
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={opcao.criarParaContatoNovo}
          onChange={(e) => void salvar({ ...opcao, criarParaContatoNovo: e.target.checked })}
        />
        {opcao.funilId
          ? "Criar negócio para contato novo neste funil"
          : "Criar negócio para contato novo (no funil padrão)"}
      </label>
      {mensagem && <Aviso {...mensagem} />}
    </div>
  );
}

const NOMES_DOS_TIPOS_DE_MIDIA: Record<string, string> = {
  "image/jpeg": "Foto",
  "image/png": "Foto",
  "image/webp": "Foto",
  "application/pdf": "PDF",
  "video/mp4": "Vídeo",
  "audio/mpeg": "Áudio",
  "audio/ogg": "Áudio",
};

const tamanhoParaLer = (b: number) =>
  b >= 1_048_576
    ? `${(b / 1_048_576).toFixed(1).replace(".", ",")} MB`
    : `${Math.max(1, Math.round(b / 1024))} KB`;

/** Lê um arquivo como base64 (sem o começo "data:..."). */
function arquivoEmBase64(arquivo: File): Promise<string> {
  return new Promise((resolver, rejeitar) => {
    const leitor = new FileReader();
    leitor.onload = () => resolver(String(leitor.result).replace(/^data:[^,]*,/, ""));
    leitor.onerror = () => rejeitar(leitor.error);
    leitor.readAsDataURL(arquivo);
  });
}

/**
 * Vendas > Mídias (M9-05, decisão 0073): a biblioteca que o agente usa nas conversas. Quem tem "aprovar" (o
 * administrador) envia, muda a descrição e a validade, e arquiva; os outros só veem.
 */
export function Midias({ podeEnviar }: { podeEnviar: boolean }) {
  const [midias, setMidias] = useState<Midia[] | null>(null);
  const [todas, setTodas] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [editando, setEditando] = useState<string | null>(null);
  // M12-10: a imagem escolhida (para o "Sugerir descrição") e a descrição do campo.
  const [escolhida, setEscolhida] = useState<File | null>(null);
  const [descricao, setDescricao] = useState("");
  const [sugerindo, setSugerindo] = useState(false);
  const podeSugerir =
    escolhida !== null &&
    ["image/jpeg", "image/png", "image/webp"].includes(escolhida.type) &&
    escolhida.size <= 5 * 1024 * 1024;

  async function sugerir() {
    if (!escolhida || !podeSugerir) return;
    setSugerindo(true);
    try {
      const r = await pedir<{ descricao: string }>("POST", "/vendas/midias/sugerir-descricao", {
        tipo: escolhida.type,
        nome: escolhida.name.slice(0, 200),
        arquivo: await arquivoEmBase64(escolhida),
      });
      if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
      setDescricao(r.dados.descricao);
      setMensagem({ tipo: "ok", texto: "Descrição sugerida pela IA. Revise antes de guardar." });
    } catch {
      setMensagem({ tipo: "erro", texto: "Não deu para ler a imagem. Escolha de novo." });
    } finally {
      setSugerindo(false);
    }
  }

  const carregar = useCallback(async () => {
    const r = await pedir<{ midias: Midia[] }>("GET", `/vendas/midias${todas ? "?todas=1" : ""}`);
    setMidias(r.dados?.midias ?? []);
  }, [todas]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const arquivo = f.get("arquivo");
    if (!(arquivo instanceof File) || arquivo.size === 0)
      return setMensagem({ tipo: "erro", texto: "Escolha o arquivo." });
    if (!(TIPOS_DE_MIDIA as readonly string[]).includes(arquivo.type))
      return setMensagem({
        tipo: "erro",
        texto: "Use foto (JPG, PNG, WebP), PDF, vídeo MP4 ou áudio MP3 ou OGG.",
      });
    if (arquivo.size > TAMANHO_MAXIMO_DA_MIDIA)
      return setMensagem({ tipo: "erro", texto: "O arquivo pode ter até 25 MB." });
    setEnviando(true);
    const form = e.currentTarget;
    try {
      const r = await pedir("POST", "/vendas/midias", {
        nome: arquivo.name.slice(0, 200),
        tipo: arquivo.type,
        arquivo: await arquivoEmBase64(arquivo),
        descricao: String(f.get("descricao")).trim(),
        validaAte: String(f.get("validade")) || null,
      });
      if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
      setMensagem({ tipo: "ok", texto: "Mídia guardada." });
      form.reset();
      setEscolhida(null);
      setDescricao("");
      void carregar();
    } catch {
      setMensagem({ tipo: "erro", texto: "Não deu para ler o arquivo. Escolha de novo." });
    } finally {
      setEnviando(false);
    }
  }

  async function mudar(id: string, corpo: Record<string, unknown>, texto: string) {
    const r = await pedir("POST", `/vendas/midias/${id}`, corpo);
    setMensagem(r.ok ? { tipo: "ok", texto } : { tipo: "erro", texto: r.mensagem ?? "" });
    setEditando(null);
    void carregar();
  }

  return (
    <main className="mx-auto grid max-w-3xl gap-4 px-4 py-5 md:py-8">
      <a href="/vendas" className="flex items-center gap-1 text-sm text-texto-2 hover:underline">
        <ArrowLeft className="size-4" /> Vendas
      </a>
      <header className="grid gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Mídias</h1>
        <p className="text-texto-2">
          Fotos, catálogos, tabelas de preço, vídeos e áudios que o agente manda nas conversas, cada um com a
          descrição de quando mandar.
        </p>
      </header>
      {mensagem && <Aviso {...mensagem} />}
      {podeEnviar && (
        <Card className="gap-3">
          <CardTitulo>Enviar mídia</CardTitulo>
          <form className="grid gap-3" onSubmit={(e) => void enviar(e)}>
            <div className="grid gap-1.5">
              <label htmlFor="midia-arquivo" className="text-sm font-medium">
                Arquivo (até 25 MB)
              </label>
              <input
                id="midia-arquivo"
                name="arquivo"
                type="file"
                accept={TIPOS_DE_MIDIA.join(",")}
                required
                onChange={(e) => setEscolhida(e.target.files?.[0] ?? null)}
              />
            </div>
            <div className="grid gap-1.5">
              <label htmlFor="midia-descricao" className="text-sm font-medium">
                Para o agente: o que é e quando mandar
              </label>
              <textarea
                id="midia-descricao"
                name="descricao"
                required
                rows={podeSugerir ? 4 : 2}
                maxLength={1000}
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
                placeholder="Ex.: catálogo 2027 em PDF; mandar quando pedirem o catálogo ou a lista de produtos"
                className="rounded-md border border-linha bg-cartao p-3 text-base"
              />
              {podeSugerir && (
                <Button
                  type="button"
                  size="pequeno"
                  variant="contorno"
                  className="justify-self-start"
                  disabled={sugerindo}
                  onClick={() => void sugerir()}
                >
                  {sugerindo ? "A IA está olhando a imagem..." : "Sugerir descrição"}
                </Button>
              )}
            </div>
            <Campo id="midia-validade" name="validade" type="date" rotulo="Vale até (opcional)" />
            <Button type="submit" className="justify-self-start" disabled={enviando}>
              {enviando ? "Conferindo..." : "Guardar mídia"}
            </Button>
          </form>
        </Card>
      )}
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={todas} onChange={(e) => setTodas(e.target.checked)} />
        Mostrar também as arquivadas e as vencidas
      </label>
      {midias && midias.length === 0 && (
        <Card>
          <p className="text-sm text-texto-2">Nenhuma mídia por aqui.</p>
        </Card>
      )}
      <ul className="grid gap-2">
        {(midias ?? []).map((m) => (
          <li key={m.id}>
            <Card className="gap-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <a
                  href={`/api/vendas/midias/${m.id}/arquivo`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium underline-offset-2 hover:underline"
                >
                  {m.nome}
                </a>
                <span className="text-xs text-texto-2">
                  {NOMES_DOS_TIPOS_DE_MIDIA[m.tipo] ?? m.tipo} · {tamanhoParaLer(m.tamanho)}
                  {m.validaAte ? ` · vale até ${dia(m.validaAte)}` : ""}
                  {m.vencida ? " · vencida" : ""}
                  {m.arquivada ? " · arquivada" : ""}
                </span>
              </div>
              {editando === m.id ? (
                <form
                  className="grid gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    void mudar(
                      m.id,
                      {
                        descricao: String(f.get("descricao")).trim(),
                        validaAte: String(f.get("validade")) || null,
                      },
                      "Mídia salva.",
                    );
                  }}
                >
                  <textarea
                    aria-label={`Descrição de ${m.nome}`}
                    name="descricao"
                    required
                    rows={2}
                    maxLength={1000}
                    defaultValue={m.descricao}
                    className="rounded-md border border-linha bg-cartao p-3 text-base"
                  />
                  <Campo
                    id={`validade-${m.id}`}
                    name="validade"
                    type="date"
                    rotulo="Vale até"
                    defaultValue={m.validaAte ?? ""}
                  />
                  <div className="flex gap-2">
                    <Button size="pequeno" type="submit">
                      Salvar
                    </Button>
                    <Button size="pequeno" variant="fantasma" type="button" onClick={() => setEditando(null)}>
                      Cancelar
                    </Button>
                  </div>
                </form>
              ) : (
                <p className="text-sm text-texto-2">{m.descricao}</p>
              )}
              {podeEnviar && editando !== m.id && (
                <div className="flex gap-2">
                  <Button size="pequeno" variant="fantasma" onClick={() => setEditando(m.id)}>
                    Editar
                  </Button>
                  <Button
                    size="pequeno"
                    variant="fantasma"
                    onClick={() =>
                      void mudar(
                        m.id,
                        { arquivada: !m.arquivada },
                        m.arquivada ? "Mídia de volta." : "Mídia arquivada.",
                      )
                    }
                  >
                    {m.arquivada ? "Desarquivar" : "Arquivar"}
                  </Button>
                </div>
              )}
            </Card>
          </li>
        ))}
      </ul>
    </main>
  );
}
