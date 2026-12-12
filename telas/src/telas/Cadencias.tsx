/**
 * Cadências de follow-up (M9-09, decisão 0077): Vendas > Cadências (a lista com os números e o editor dos passos, só o
 * administrador muda), as regras da empresa em Vendas > Configurações e o cartão da cadência na ficha do negócio
 * (em que passo está, o que saiu, quando sai o próximo, Parar e Colocar numa cadência). M9-15 (decisão 0082): a espera
 * em dias, horas e minutos, "Criar cadência com IA", onde cada cadência é usada e o filtro por funil.
 */
import {
  type Cadencia,
  ESPERA_MAXIMA_DO_PASSO,
  ESPERA_MINIMA_ENTRE_PASSOS,
  type Funil,
  type InscricaoNaCadencia,
  MAXIMO_DE_PASSOS,
  type Negocio,
  type PassoDaCadencia,
  partesDaEspera,
  type RegrasDeCadencia,
  type SugestaoDeCadencia,
  type UsoDaCadencia,
} from "@mago-os/contratos";
import { ArrowDown, ArrowLeft, ArrowUp, Plus, Sparkles, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { cn } from "@/lib/utils";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;
const seletor = "h-11 rounded-md border border-linha bg-cartao px-3 text-base";

/** As cadências da empresa (só as ligadas, para escolher; com o funil, só as usadas nele). */
export function useCadencias(soAtivas = false, funilId = "") {
  const [cadencias, setCadencias] = useState<Cadencia[] | null>(null);
  const carregar = useCallback(async () => {
    const filtro = new URLSearchParams({
      ...(soAtivas ? { ativas: "1" } : {}),
      ...(funilId ? { funilId } : {}),
    });
    const consulta = filtro.toString();
    const r = await pedir<{ cadencias: Cadencia[] }>(
      "GET",
      `/vendas/cadencias${consulta ? `?${consulta}` : ""}`,
    );
    setCadencias(r.dados?.cadencias ?? []);
  }, [soAtivas, funilId]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  return { cadencias, carregar };
}

/** A espera por extenso: "2 dias e 3 horas", "1 hora e 30 minutos", "15 minutos". */
export function esperaPorExtenso(minutos: number): string {
  const { dias, horas, minutos: m } = partesDaEspera(minutos);
  const partes = [
    dias ? `${dias} dia${dias === 1 ? "" : "s"}` : "",
    horas ? `${horas} hora${horas === 1 ? "" : "s"}` : "",
    m ? `${m} minuto${m === 1 ? "" : "s"}` : "",
  ].filter(Boolean);
  return partes.length > 1 ? `${partes.slice(0, -1).join(", ")} e ${partes.at(-1)}` : (partes[0] ?? "");
}

const quandoDoPasso = (p: PassoDaCadencia, i: number) =>
  p.esperaEmMinutos === 0
    ? "Na hora"
    : `${esperaPorExtenso(p.esperaEmMinutos)} depois${i === 0 ? " de entrar" : ""}`;

const DIA_EM_MINUTOS = 1440;

const usoPorExtenso = (u: UsoDaCadencia) =>
  u.tipo === "padrao"
    ? `Padrão do funil ${u.funil}`
    : u.tipo === "etapa"
      ? `Etapa ${u.etapa} (${u.funil})`
      : `Nutrição do lead frio (${u.funil})`;

const NOMES_DOS_MODOS: Record<PassoDaCadencia["modo"], string> = {
  texto: "Texto pronto",
  agente: "O agente escreve",
};

export function Cadencias({ podeConfigurar }: { podeConfigurar: boolean }) {
  const [funilId, setFunilId] = useState("");
  const { cadencias, carregar } = useCadencias(false, funilId);
  const [funis, setFunis] = useState<Funil[]>([]);
  useEffect(() => {
    void pedir<{ funis: Funil[] }>("GET", "/vendas/funis").then((r) => setFunis(r.dados?.funis ?? []));
  }, []);
  const [editando, setEditando] = useState<Cadencia | "nova" | null>(null);
  // M9-15: a proposta da IA abre no editor de uma cadência nova (a versão troca o editor quando chega outra).
  const [sugestao, setSugestao] = useState<{ versao: number; cadencia: SugestaoDeCadencia } | null>(null);
  const [comIa, setComIa] = useState(false);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  if (cadencias === null) return null;
  return (
    <main className="mx-auto grid max-w-3xl gap-4 px-4 py-5 md:py-8">
      <a href="/vendas" className="flex items-center gap-1 text-sm text-texto-2 hover:underline">
        <ArrowLeft className="size-4" /> Vendas
      </a>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="text-2xl font-bold tracking-tight">Cadências de follow-up</h1>
          <p className="text-texto-2">
            Mensagens que saem sozinhas pela conversa do contato quando ele para de responder. Param quando
            ele responde ou pede para sair.
          </p>
        </div>
        {podeConfigurar && !editando && !comIa && (
          <div className="flex flex-wrap gap-2">
            <Button variant="contorno" onClick={() => setComIa(true)}>
              <Sparkles />
              Criar cadência com IA
            </Button>
            <Button
              onClick={() => {
                setSugestao(null);
                setEditando("nova");
              }}
            >
              <Plus />
              Nova cadência
            </Button>
          </div>
        )}
      </header>
      {mensagem && <Aviso {...mensagem} />}
      {comIa && (
        <CriarComIa
          funis={funis}
          aoReceber={(cadencia) => {
            setComIa(false);
            setSugestao((s) => ({ versao: (s?.versao ?? 0) + 1, cadencia }));
            setEditando("nova");
            setMensagem({
              tipo: "ok",
              texto: "Sugestão da IA no editor: revise, mude o que quiser e salve. Nada foi salvo ainda.",
            });
          }}
          aoFechar={() => setComIa(false)}
        />
      )}
      {editando && (
        <EditorDeCadencia
          key={editando === "nova" ? `nova-${sugestao?.versao ?? 0}` : editando.id}
          cadencia={editando === "nova" ? null : editando}
          sugestao={editando === "nova" ? (sugestao?.cadencia ?? null) : null}
          aoSalvar={(t) => {
            // A cadência nova ainda não está em nenhum funil: o filtro a esconderia.
            if (editando === "nova" && funilId) setFunilId("");
            else void carregar();
            setEditando(null);
            setSugestao(null);
            setMensagem({ tipo: "ok", texto: t });
          }}
          aoFechar={() => {
            setEditando(null);
            setSugestao(null);
          }}
        />
      )}
      {funis.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="cadencias-funil" className="text-sm text-texto-2">
            Funil
          </label>
          <select
            id="cadencias-funil"
            className={seletor}
            value={funilId}
            onChange={(e) => setFunilId(e.target.value)}
          >
            <option value="">Todos os funis</option>
            {funis.map((f) => (
              <option key={f.id} value={f.id}>
                {f.nome}
              </option>
            ))}
          </select>
        </div>
      )}
      {cadencias.length === 0 && !editando && (
        <Card className="gap-1">
          <CardTitulo>{funilId ? "Nenhuma cadência neste funil" : "Nenhuma cadência ainda"}</CardTitulo>
          <CardDescricao>
            {funilId
              ? "Escolha a cadência padrão do funil ou a cadência de cada etapa no editor do funil, em Vendas."
              : podeConfigurar
                ? "Crie a primeira: por exemplo, uma mensagem no dia 1, outra no dia 3 e a última no dia 7."
                : "O administrador cria as cadências aqui."}
          </CardDescricao>
        </Card>
      )}
      <ul className="grid gap-3">
        {cadencias.map((k) => (
          <li key={k.id}>
            <Card className="gap-2" role="region" aria-label={k.nome}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitulo>
                  {k.nome}
                  {!k.ativa && <span className="ml-2 text-sm font-normal text-texto-2">(desligada)</span>}
                </CardTitulo>
                {podeConfigurar && !editando && (
                  <Button size="pequeno" variant="fantasma" onClick={() => setEditando(k)}>
                    Editar
                  </Button>
                )}
              </div>
              <p className="text-sm text-texto-2">
                {k.usos.length > 0
                  ? `Usada em: ${k.usos.map(usoPorExtenso).join(" · ")}`
                  : "Não está em nenhum funil (entra à mão ou pelo agente)."}
              </p>
              <ol className="grid gap-1 text-sm">
                {k.passos.map((p, i) => (
                  <li key={`${k.id}-${i}`} className="flex gap-2">
                    <span className="w-6 shrink-0 text-texto-2">{i + 1}.</span>
                    <span className="min-w-0 flex-1">
                      <span className="text-texto-2">
                        {quandoDoPasso(p, i)} · {NOMES_DOS_MODOS[p.modo]}:{" "}
                      </span>
                      <span className="break-words">{p.texto}</span>
                    </span>
                  </li>
                ))}
              </ol>
              <dl className="grid grid-cols-3 gap-2 border-t border-linha pt-2 text-center text-sm sm:grid-cols-5">
                {(
                  [
                    ["Entraram", k.numeros.entraram],
                    ["Ativos", k.numeros.ativas],
                    ["Responderam", k.numeros.responderam],
                    ["Saíram", k.numeros.sairam],
                    ["Concluíram", k.numeros.concluidas],
                  ] as const
                ).map(([rotulo, n]) => (
                  <div key={rotulo} className="grid">
                    <dt className="text-xs text-texto-2">{rotulo}</dt>
                    <dd className="text-lg font-semibold tabular-nums">{n}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          </li>
        ))}
      </ul>
    </main>
  );
}

/** "Criar cadência com IA": o objetivo e, se quiser, o funil; a proposta abre no editor para revisar. */
function CriarComIa({
  funis,
  aoReceber,
  aoFechar,
}: {
  funis: Funil[];
  aoReceber: (sugestao: SugestaoDeCadencia) => void;
  aoFechar: () => void;
}) {
  const [objetivo, setObjetivo] = useState("");
  const [funilId, setFunilId] = useState("");
  const [pedindo, setPedindo] = useState(false);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  async function pedirSugestao() {
    setPedindo(true);
    const r = await pedir<{ sugestao: SugestaoDeCadencia }>("POST", "/vendas/cadencias/sugerir", {
      objetivo: objetivo.trim(),
      ...(funilId ? { funilId } : {}),
    });
    setPedindo(false);
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    aoReceber(r.dados.sugestao);
  }
  return (
    <Card className="gap-3 bg-suave/40" role="region" aria-label="Criar cadência com IA">
      <div className="grid gap-1">
        <CardTitulo>Criar cadência com IA</CardTitulo>
        <CardDescricao>
          A IA do coordenador propõe a cadência inteira (quantos passos, quanto esperar e o que dizer) a
          partir do funil, do perfil de cliente ideal e do catálogo. Você revisa antes de salvar.
        </CardDescricao>
      </div>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Objetivo da cadência</span>
        <textarea
          className="rounded-md border border-linha bg-cartao p-2 text-base"
          rows={2}
          maxLength={500}
          placeholder="Ex.: lead que pediu orçamento de site e sumiu"
          value={objetivo}
          onChange={(e) => setObjetivo(e.target.value)}
        />
      </label>
      {funis.length > 0 && (
        <div className="grid gap-1.5">
          <label htmlFor="sugestao-funil" className="text-sm font-medium">
            Funil (opcional)
          </label>
          <select
            id="sugestao-funil"
            className={seletor}
            value={funilId}
            onChange={(e) => setFunilId(e.target.value)}
          >
            <option value="">Nenhum funil</option>
            {funis.map((f) => (
              <option key={f.id} value={f.id}>
                {f.nome}
              </option>
            ))}
          </select>
        </div>
      )}
      {mensagem && <Aviso {...mensagem} />}
      <div className="flex gap-2">
        <Button disabled={pedindo || !objetivo.trim()} onClick={() => void pedirSugestao()}>
          <Sparkles />
          {pedindo ? "Pedindo..." : "Pedir sugestão"}
        </Button>
        <Button variant="fantasma" onClick={aoFechar}>
          Cancelar
        </Button>
      </div>
    </Card>
  );
}

/** A espera de um passo em dias, horas e minutos (guardada em minutos). */
function EsperaDoPasso({
  i,
  minutos,
  aoMudar,
}: {
  i: number;
  minutos: number;
  aoMudar: (minutos: number) => void;
}) {
  const partes = partesDaEspera(minutos);
  const campos = [
    { chave: "dias", rotulo: "Dias", max: 60, vezes: DIA_EM_MINUTOS },
    { chave: "horas", rotulo: "Horas", max: 23, vezes: 60 },
    { chave: "minutos", rotulo: "Minutos", max: 59, vezes: 1 },
  ] as const;
  const mudar = (chave: (typeof campos)[number]["chave"], valor: number) => {
    const novas = { ...partes, [chave]: valor };
    aoMudar(Math.min(ESPERA_MAXIMA_DO_PASSO, novas.dias * DIA_EM_MINUTOS + novas.horas * 60 + novas.minutos));
  };
  const curta = i > 0 && minutos < ESPERA_MINIMA_ENTRE_PASSOS;
  return (
    <fieldset className="grid gap-1.5">
      <legend className="text-xs text-texto-2">{i === 0 ? "Depois de entrar" : "Depois do anterior"}</legend>
      <div className="flex gap-1">
        {campos.map((c) => (
          <label key={c.chave} className="grid gap-0.5 text-xs text-texto-2">
            <input
              aria-label={`${c.rotulo} do passo ${i + 1}`}
              type="number"
              min={0}
              max={c.max}
              className={cn(
                "h-11 w-16 rounded-md border bg-cartao px-2 text-base",
                curta ? "border-perigo" : "border-linha",
              )}
              value={partes[c.chave]}
              onChange={(e) =>
                mudar(c.chave, Math.max(0, Math.min(c.max, Math.trunc(Number(e.target.value)) || 0)))
              }
            />
            {c.rotulo.toLowerCase()}
          </label>
        ))}
      </div>
      {curta && (
        <span className="text-xs text-perigo">
          Pelo menos {ESPERA_MINIMA_ENTRE_PASSOS} minutos depois do anterior.
        </span>
      )}
    </fieldset>
  );
}

function EditorDeCadencia({
  cadencia,
  sugestao,
  aoSalvar,
  aoFechar,
}: {
  cadencia: Cadencia | null;
  sugestao: SugestaoDeCadencia | null;
  aoSalvar: (texto: string) => void;
  aoFechar: () => void;
}) {
  const [nome, setNome] = useState(cadencia?.nome ?? sugestao?.nome ?? "");
  const [ativa, setAtiva] = useState(cadencia?.ativa ?? true);
  const [passos, setPassos] = useState<PassoDaCadencia[]>(
    cadencia?.passos ??
      sugestao?.passos ?? [
        { esperaEmMinutos: DIA_EM_MINUTOS, modo: "texto", texto: "" },
        { esperaEmMinutos: 2 * DIA_EM_MINUTOS, modo: "texto", texto: "" },
        { esperaEmMinutos: 4 * DIA_EM_MINUTOS, modo: "agente", texto: "" },
      ],
  );
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const mudar = (i: number, m: Partial<PassoDaCadencia>) =>
    setPassos((l) => l.map((p, j) => (j === i ? { ...p, ...m } : p)));
  const trocar = (i: number, j: number) =>
    setPassos((l) => {
      const c = [...l];
      [c[i], c[j]] = [c[j] as PassoDaCadencia, c[i] as PassoDaCadencia];
      return c;
    });
  async function salvar() {
    const r = await pedir("POST", cadencia ? `/vendas/cadencias/${cadencia.id}` : "/vendas/cadencias", {
      nome: nome.trim(),
      ativa,
      passos: passos.map((p) => ({ ...p, texto: p.texto.trim() })),
    });
    if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    aoSalvar(
      cadencia
        ? ativa || !cadencia.ativa
          ? "Cadência salva."
          : "Cadência desligada: as inscrições dela pararam."
        : "Cadência criada.",
    );
  }
  return (
    <Card className="gap-3 bg-suave/40">
      <Campo
        id="cadencia-nome"
        rotulo="Nome da cadência"
        value={nome}
        maxLength={80}
        placeholder="Ex.: Lead que sumiu"
        onChange={(e) => setNome(e.target.value)}
      />
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={ativa} onChange={(e) => setAtiva(e.target.checked)} />
        Ligada (desligar para as inscrições desta cadência)
      </label>
      <ol className="grid gap-3">
        {passos.map((p, i) => (
          <li key={`passo-${i}`} className="grid gap-2 rounded-md border border-linha bg-cartao p-3">
            <div className="flex flex-wrap items-end gap-2">
              <span className="pb-3 text-sm font-medium">Passo {i + 1}</span>
              <EsperaDoPasso
                i={i}
                minutos={p.esperaEmMinutos}
                aoMudar={(m) => mudar(i, { esperaEmMinutos: m })}
              />
              <div className="grid gap-1.5">
                <label htmlFor={`passo-${i}-modo`} className="text-xs text-texto-2">
                  Como sai
                </label>
                <select
                  id={`passo-${i}-modo`}
                  className={seletor}
                  value={p.modo}
                  onChange={(e) => mudar(i, { modo: e.target.value as PassoDaCadencia["modo"] })}
                >
                  <option value="texto">Texto pronto</option>
                  <option value="agente">O agente escreve</option>
                </select>
              </div>
              <span className="flex-1" />
              <Button
                size="icone"
                variant="fantasma"
                aria-label={`Subir o passo ${i + 1}`}
                disabled={i === 0}
                onClick={() => trocar(i, i - 1)}
              >
                <ArrowUp />
              </Button>
              <Button
                size="icone"
                variant="fantasma"
                aria-label={`Descer o passo ${i + 1}`}
                disabled={i === passos.length - 1}
                onClick={() => trocar(i, i + 1)}
              >
                <ArrowDown />
              </Button>
              <Button
                size="icone"
                variant="fantasma"
                aria-label={`Tirar o passo ${i + 1}`}
                disabled={passos.length === 1}
                onClick={() => setPassos((l) => l.filter((_, j) => j !== i))}
              >
                <Trash2 />
              </Button>
            </div>
            <label className="grid gap-1.5 text-sm">
              <span className="text-xs text-texto-2">
                {p.modo === "texto"
                  ? "A mensagem (sai exatamente assim)"
                  : "A orientação para o agente (ele escreve com o contexto da conversa)"}
              </span>
              <textarea
                aria-label={`Texto do passo ${i + 1}`}
                className="rounded-md border border-linha bg-cartao p-2 text-base"
                rows={3}
                maxLength={2000}
                placeholder={
                  p.modo === "texto"
                    ? "Oi! Passando para saber se ficou alguma dúvida sobre a proposta."
                    : "Lembre com educação da proposta e pergunte se pode ajudar a decidir."
                }
                value={p.texto}
                onChange={(e) => mudar(i, { texto: e.target.value })}
              />
            </label>
          </li>
        ))}
      </ol>
      <Button
        size="pequeno"
        variant="contorno"
        className="justify-self-start"
        disabled={passos.length >= MAXIMO_DE_PASSOS}
        onClick={() =>
          setPassos((l) => [...l, { esperaEmMinutos: 2 * DIA_EM_MINUTOS, modo: "texto", texto: "" }])
        }
      >
        <Plus />
        Passo
      </Button>
      {mensagem && <Aviso {...mensagem} />}
      <div className="flex gap-2">
        <Button onClick={() => void salvar()}>Salvar cadência</Button>
        <Button variant="fantasma" onClick={aoFechar}>
          Cancelar
        </Button>
      </div>
    </Card>
  );
}

/** As regras da empresa para todas as cadências (Vendas > Configurações). */
export function RegrasDasCadencias() {
  const [regras, setRegras] = useState<RegrasDeCadencia | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  useEffect(() => {
    void pedir<{ regras: RegrasDeCadencia }>("GET", "/vendas/regras-das-cadencias").then((r) =>
      setRegras(r.dados?.regras ?? null),
    );
  }, []);
  if (!regras) return null;
  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const r = await pedir<{ regras: RegrasDeCadencia }>("POST", "/vendas/regras-das-cadencias", {
      silencioInicio: String(f.get("inicio")),
      silencioFim: String(f.get("fim")),
      limitePorSemana: Number(f.get("limite")),
    });
    if (r.ok && r.dados) setRegras(r.dados.regras);
    setMensagem(
      r.ok
        ? { tipo: "ok", texto: "Regras das cadências salvas." }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
  }
  return (
    <Card className="gap-3" role="region" aria-label="Regras das cadências">
      <CardTitulo>Regras das cadências</CardTitulo>
      <CardDescricao>
        Valem para todas as cadências de vendas. No horário de silêncio nada sai (o passo espera o fim dele);
        acima do limite por semana, o passo espera o dia seguinte. Quem pede para sair não recebe mais nenhuma
        mensagem automática. A régua de cobrança tem regras próprias, em Financeiro &gt; Configurações.
      </CardDescricao>
      {mensagem && <Aviso {...mensagem} />}
      <form className="grid gap-3" onSubmit={(e) => void salvar(e)}>
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo
            id="regras-inicio"
            name="inicio"
            type="time"
            rotulo="Silêncio a partir de"
            defaultValue={regras.silencioInicio}
          />
          <Campo
            id="regras-fim"
            name="fim"
            type="time"
            rotulo="Silêncio até"
            defaultValue={regras.silencioFim}
          />
          <Campo
            id="regras-limite"
            name="limite"
            type="number"
            min={1}
            max={14}
            rotulo="Mensagens por contato por semana"
            defaultValue={regras.limitePorSemana}
          />
        </div>
        <Button type="submit" className="justify-self-start">
          Salvar as regras
        </Button>
      </form>
    </Card>
  );
}

const NOMES_DAS_SITUACOES: Record<InscricaoNaCadencia["situacao"], string> = {
  ativa: "Ativa",
  respondeu: "O cliente respondeu",
  saiu: "O cliente pediu para sair",
  concluida: "Concluída",
  parada: "Parada",
};

const NOMES_DAS_ORIGENS: Record<InscricaoNaCadencia["origem"], string> = {
  manual: "por uma pessoa",
  agente: "por um agente",
  etapa: "pela etapa do funil",
};

const quando = (d: string) =>
  new Date(d).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

/** O cartão da cadência na ficha do negócio. */
export function CadenciaDoNegocio({
  n,
  podeEditar,
  aoMudar,
}: {
  n: Negocio;
  podeEditar: boolean;
  aoMudar: (m: Mensagem) => void;
}) {
  const [inscricoes, setInscricoes] = useState<InscricaoNaCadencia[] | null>(null);
  const { cadencias } = useCadencias(true);
  const [escolhida, setEscolhida] = useState("");
  const carregar = useCallback(async () => {
    const r = await pedir<{ inscricoes: InscricaoNaCadencia[] }>("GET", `/vendas/negocios/${n.id}/cadencias`);
    setInscricoes(r.dados?.inscricoes ?? []);
  }, [n.id]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  if (inscricoes === null) return null;
  const ativa = inscricoes.find((i) => i.situacao === "ativa");
  const anteriores = inscricoes.filter((i) => i.situacao !== "ativa").slice(0, 5);

  async function colocar() {
    const cadenciaId = escolhida || cadencias?.[0]?.id;
    if (!cadenciaId) return;
    const r = await pedir("POST", `/vendas/negocios/${n.id}/cadencias`, { cadenciaId });
    aoMudar(
      r.ok
        ? { tipo: "ok", texto: "O negócio entrou na cadência." }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    void carregar();
  }
  async function parar() {
    const r = await pedir("POST", `/vendas/negocios/${n.id}/cadencias/parar`, {});
    aoMudar(r.ok ? { tipo: "ok", texto: "Cadência parada." } : { tipo: "erro", texto: r.mensagem ?? "" });
    void carregar();
  }

  return (
    <Card className="gap-2" role="region" aria-label="Cadência de follow-up">
      <CardTitulo>Cadência de follow-up</CardTitulo>
      {ativa ? (
        <div className="grid gap-2 text-sm">
          <p>
            <span className="font-medium">{ativa.cadencia.nome}</span>
            <span className="text-texto-2">
              {" "}
              · passo {ativa.proximoPasso ?? ativa.totalDePassos} de {ativa.totalDePassos} · entrou{" "}
              {NOMES_DAS_ORIGENS[ativa.origem]} em {quando(ativa.entrouEm)}
            </span>
          </p>
          {ativa.proximoEm && <p>O próximo passo sai em {quando(ativa.proximoEm)}.</p>}
          {ativa.enviados.length > 0 && (
            <ul className="grid gap-0.5 text-texto-2">
              {ativa.enviados.map((e) => (
                <li key={`${e.passo}-${e.em}`}>
                  Passo {e.passo} saiu em {quando(e.em)}
                  {e.mensagemId ? "" : " (o agente está escrevendo ou não mandou)"}
                </li>
              ))}
            </ul>
          )}
          {podeEditar && (
            <Button
              size="pequeno"
              variant="contorno"
              className="justify-self-start"
              onClick={() => void parar()}
            >
              Parar a cadência
            </Button>
          )}
        </div>
      ) : (
        <div className="grid gap-2 text-sm">
          <p className="text-texto-2">
            {n.situacao !== "aberto"
              ? "O negócio está fechado: nenhuma cadência."
              : "O negócio não está em nenhuma cadência."}
          </p>
          {podeEditar &&
            n.situacao === "aberto" &&
            (cadencias && cadencias.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Cadência"
                  className={cn(seletor, "min-w-0 flex-1")}
                  value={escolhida || cadencias[0]?.id}
                  onChange={(e) => setEscolhida(e.target.value)}
                >
                  {cadencias.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.nome} ({k.passos.length} passo{k.passos.length === 1 ? "" : "s"})
                    </option>
                  ))}
                </select>
                <Button size="pequeno" onClick={() => void colocar()}>
                  Colocar na cadência
                </Button>
              </div>
            ) : (
              <p className="text-texto-2">
                Nenhuma cadência ligada. O administrador cria em Vendas › Cadências.
              </p>
            ))}
        </div>
      )}
      {anteriores.length > 0 && (
        <ul className="grid gap-0.5 border-t border-linha pt-2 text-xs text-texto-2">
          {anteriores.map((i) => (
            <li key={i.id}>
              {i.cadencia.nome}: {NOMES_DAS_SITUACOES[i.situacao]}
              {i.terminouEm ? ` em ${quando(i.terminouEm)}` : ""} ({i.enviados.length} de {i.totalDePassos}{" "}
              passo{i.totalDePassos === 1 ? "" : "s"} saíram)
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
