/**
 * Qualificação por critérios (M9-12, decisão 0079): os critérios do funil com os pontos (somando 100), a sugestão da IA
 * e a regra do lead frio, no editor do funil; a conta da nota na ficha do negócio, onde uma pessoa marca sim, não ou
 * ainda não sei; e a nota de lead quente da empresa, usada no selo do Kanban.
 */
import {
  type Funil,
  MAXIMO_DE_CRITERIOS,
  type MarcaDoCriterio,
  type Negocio,
  NOTA_DE_LEAD_QUENTE,
  type PerfilDeClienteIdeal,
  PONTOS_DOS_CRITERIOS,
  type QualificacaoDoFunil,
  type QualificacaoDoNegocio,
  type RegraDoLeadFrio,
} from "@mago-os/contratos";
import { ArrowDown, ArrowUp, Plus, Sparkles, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { cn } from "@/lib/utils";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { useCadencias } from "./Cadencias";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;
const seletor = "h-11 rounded-md border border-linha bg-cartao px-3 text-base";

// A nota de lead quente da empresa, buscada uma vez por página (o selo aparece em muitos cartões).
let notaQuente: Promise<number> | null = null;
export function useNotaDeLeadQuente(): number {
  const [nota, setNota] = useState(NOTA_DE_LEAD_QUENTE);
  useEffect(() => {
    notaQuente ??= pedir<{ perfil: PerfilDeClienteIdeal }>("GET", "/vendas/perfil").then(
      (r) => r.dados?.perfil.notaDeLeadQuente ?? NOTA_DE_LEAD_QUENTE,
    );
    let vivo = true;
    void notaQuente.then((n) => vivo && setNota(n));
    return () => {
      vivo = false;
    };
  }, []);
  return nota;
}
/** Depois de mudar o perfil, a próxima tela busca a nota de novo. */
export function esquecerNotaDeLeadQuente() {
  notaQuente = null;
}

type CriterioEditado = { id?: string; nome: string; pergunta: string; pontos: number };

const NOMES_DAS_REGRAS: Record<RegraDoLeadFrio, string> = {
  nutrir: "Nutrir (etapa e cadência de nutrição)",
  perder: "Fechar como perdido (fora do perfil)",
  deixar: "Deixar para uma pessoa decidir",
};

/** Os critérios e a regra do lead frio de um funil que já existe (no editor do funil). */
export function CriteriosDoFunil({ funil }: { funil: Funil }) {
  const { cadencias } = useCadencias(true);
  const [criterios, setCriterios] = useState<CriterioEditado[] | null>(null);
  const [leadFrio, setLeadFrio] = useState<QualificacaoDoFunil["leadFrio"] | null>(null);
  const [objetivo, setObjetivo] = useState("");
  const [sugerindo, setSugerindo] = useState(false);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  useEffect(() => {
    void pedir<{ qualificacao: QualificacaoDoFunil }>("GET", `/vendas/funis/${funil.id}/qualificacao`).then(
      (r) => {
        setCriterios(r.dados?.qualificacao.criterios ?? []);
        setLeadFrio(r.dados?.qualificacao.leadFrio ?? null);
      },
    );
  }, [funil.id]);
  if (!criterios || !leadFrio) return null;
  const soma = criterios.reduce((s, k) => s + (Number.isFinite(k.pontos) ? k.pontos : 0), 0);
  const abertas = funil.etapas.filter((e) => e.tipo === "aberta");
  const mudar = (i: number, m: Partial<CriterioEditado>) =>
    setCriterios((l) => (l ? l.map((k, j) => (j === i ? { ...k, ...m } : k)) : l));
  const trocar = (i: number, j: number) =>
    setCriterios((l) => {
      if (!l) return l;
      const c = [...l];
      [c[i], c[j]] = [c[j] as CriterioEditado, c[i] as CriterioEditado];
      return c;
    });

  async function sugerir() {
    setSugerindo(true);
    const r = await pedir<{ criterios: CriterioEditado[] }>(
      "POST",
      `/vendas/funis/${funil.id}/qualificacao/sugerir`,
      {
        ...(objetivo.trim() ? { objetivo: objetivo.trim() } : {}),
      },
    );
    setSugerindo(false);
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    setCriterios(r.dados.criterios);
    setMensagem({ tipo: "ok", texto: "Sugestão da IA na lista: revise, mude o que quiser e salve." });
  }
  async function salvar() {
    if (!leadFrio || !criterios) return;
    const r = await pedir<{ qualificacao: QualificacaoDoFunil }>(
      "POST",
      `/vendas/funis/${funil.id}/qualificacao`,
      {
        criterios: criterios.map((k) => ({
          ...(k.id ? { id: k.id } : {}),
          nome: k.nome.trim(),
          pergunta: k.pergunta.trim(),
          pontos: k.pontos,
        })),
        leadFrio,
      },
    );
    if (r.ok && r.dados) {
      setCriterios(r.dados.qualificacao.criterios);
      setLeadFrio(r.dados.qualificacao.leadFrio);
    }
    setMensagem(
      r.ok
        ? { tipo: "ok", texto: "Qualificação do funil salva." }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
  }

  return (
    <section className="grid gap-3 border-t border-linha pt-3" aria-label="Qualificação do funil">
      <div className="grid gap-1">
        <h3 className="font-semibold">Qualificação dos leads</h3>
        <p className="text-sm text-texto-2">
          O agente SDR marca sim, não ou ainda não sei em cada critério, e a nota é a soma dos pontos dos
          "sim". Os pontos somam {PONTOS_DOS_CRITERIOS}.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="grid min-w-0 flex-1 gap-1.5">
          <label htmlFor={`objetivo-${funil.id}`} className="text-xs text-texto-2">
            O que importa neste funil (opcional, para a sugestão)
          </label>
          <input
            id={`objetivo-${funil.id}`}
            className="h-11 rounded-md border border-linha bg-cartao px-3 text-base"
            maxLength={500}
            placeholder="Ex.: sites para clínicas, ticket a partir de R$ 3.000"
            value={objetivo}
            onChange={(e) => setObjetivo(e.target.value)}
          />
        </div>
        <Button variant="contorno" disabled={sugerindo} onClick={() => void sugerir()}>
          <Sparkles />
          {sugerindo ? "Pedindo..." : "Sugerir critérios"}
        </Button>
      </div>
      <ol className="grid gap-2">
        {criterios.map((k, i) => (
          <li key={k.id ?? `novo-${i}`} className="grid gap-2 rounded-md border border-linha bg-cartao p-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                aria-label={`Nome do critério ${i + 1}`}
                className="h-10 min-w-0 flex-1 rounded-md border border-linha bg-cartao px-3 text-base"
                maxLength={80}
                value={k.nome}
                onChange={(e) => mudar(i, { nome: e.target.value })}
              />
              <input
                aria-label={`Pontos do critério ${i + 1}`}
                type="number"
                min={1}
                max={100}
                className="h-10 w-20 rounded-md border border-linha bg-cartao px-3 text-base"
                value={k.pontos}
                onChange={(e) =>
                  mudar(i, { pontos: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })
                }
              />
              <span className="text-xs text-texto-2">pontos</span>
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
                disabled={i === criterios.length - 1}
                onClick={() => trocar(i, i + 1)}
              >
                <ArrowDown />
              </Button>
              <Button
                size="icone"
                variant="fantasma"
                aria-label={`Tirar o critério ${k.nome}`}
                disabled={criterios.length === 1}
                onClick={() => setCriterios((l) => (l ? l.filter((_, j) => j !== i) : l))}
              >
                <Trash2 />
              </Button>
            </div>
            <input
              aria-label={`Pergunta do critério ${i + 1}`}
              className="h-10 rounded-md border border-linha bg-cartao px-3 text-sm"
              maxLength={300}
              placeholder="O que o agente precisa descobrir (sim ou não)"
              value={k.pergunta}
              onChange={(e) => mudar(i, { pergunta: e.target.value })}
            />
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          size="pequeno"
          variant="contorno"
          disabled={criterios.length >= MAXIMO_DE_CRITERIOS}
          onClick={() => setCriterios((l) => (l ? [...l, { nome: "", pergunta: "", pontos: 10 }] : l))}
        >
          <Plus />
          Critério
        </Button>
        <span
          className={cn("text-sm font-medium", soma === PONTOS_DOS_CRITERIOS ? "text-ok" : "text-perigo")}
        >
          Soma: {soma} de {PONTOS_DOS_CRITERIOS}
        </span>
      </div>
      <div className="grid gap-2">
        <label htmlFor={`lead-frio-${funil.id}`} className="text-sm font-medium">
          Lead abaixo da nota de lead quente, com todos os critérios respondidos
        </label>
        <select
          id={`lead-frio-${funil.id}`}
          className={seletor}
          value={leadFrio.regra}
          onChange={(e) => setLeadFrio({ ...leadFrio, regra: e.target.value as RegraDoLeadFrio })}
        >
          {(Object.keys(NOMES_DAS_REGRAS) as RegraDoLeadFrio[]).map((r) => (
            <option key={r} value={r}>
              {NOMES_DAS_REGRAS[r]}
            </option>
          ))}
        </select>
        {leadFrio.regra === "nutrir" && (
          <div className="grid gap-2 sm:grid-cols-2">
            <select
              aria-label="Etapa de nutrição"
              className={seletor}
              value={leadFrio.etapaDeNutricaoId ?? ""}
              onChange={(e) => setLeadFrio({ ...leadFrio, etapaDeNutricaoId: e.target.value || null })}
            >
              <option value="">Escolha a etapa de nutrição</option>
              {abertas.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nome}
                </option>
              ))}
            </select>
            <select
              aria-label="Cadência de nutrição"
              className={seletor}
              value={leadFrio.cadenciaDeNutricaoId ?? ""}
              onChange={(e) => setLeadFrio({ ...leadFrio, cadenciaDeNutricaoId: e.target.value || null })}
            >
              <option value="">Escolha a cadência de nutrição</option>
              {(cadencias ?? []).map((k) => (
                <option key={k.id} value={k.id}>
                  {k.nome}
                </option>
              ))}
            </select>
            <label className="flex min-h-11 items-center gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                checked={leadFrio.perderSemResposta}
                onChange={(e) => setLeadFrio({ ...leadFrio, perderSemResposta: e.target.checked })}
              />
              Sem resposta até o fim da cadência, fechar como perdido ("Parou de responder")
            </label>
            {(!leadFrio.etapaDeNutricaoId || !leadFrio.cadenciaDeNutricaoId) && (
              <p className="text-sm text-texto-2 sm:col-span-2">
                Para nutrir, escolha a etapa e a cadência. Dica: crie antes uma etapa "Nutrição" e uma
                cadência com esperas longas.
              </p>
            )}
          </div>
        )}
      </div>
      {mensagem && <Aviso {...mensagem} />}
      <Button className="justify-self-start" onClick={() => void salvar()}>
        Salvar a qualificação
      </Button>
    </section>
  );
}

const NOMES_DAS_MARCAS: Record<MarcaDoCriterio, string> = {
  sim: "Sim",
  nao: "Não",
  nao_sei: "Ainda não sei",
};

/** A conta da nota na ficha do negócio: cada critério, a marca, os pontos e quem marcou; uma pessoa também marca. */
export function QualificacaoNaFicha({
  n,
  podeEditar,
  aoSalvar,
}: {
  n: Negocio;
  podeEditar: boolean;
  aoSalvar: (m: Mensagem) => void;
}) {
  const [q, setQ] = useState<QualificacaoDoNegocio | null>(null);
  const [marcas, setMarcas] = useState<Record<string, MarcaDoCriterio>>({});
  const carregar = useCallback(async () => {
    const r = await pedir<{ qualificacao: QualificacaoDoNegocio }>(
      "GET",
      `/vendas/negocios/${n.id}/qualificacao`,
    );
    const dados = r.dados?.qualificacao ?? null;
    setQ(dados);
    setMarcas(Object.fromEntries((dados?.criterios ?? []).map((k) => [k.criterioId, k.marca])));
  }, [n.id]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  const limite = useNotaDeLeadQuente();
  if (!q) return null;
  const mudou = q.criterios.filter((k) => marcas[k.criterioId] !== k.marca);
  const editavel = podeEditar && n.situacao === "aberto";

  async function salvar() {
    const r = await pedir<{ leadFrio: string | null }>("POST", `/vendas/negocios/${n.id}/qualificacao`, {
      marcas: mudou.map((k) => ({ criterioId: k.criterioId, marca: marcas[k.criterioId] })),
    });
    aoSalvar(
      r.ok
        ? {
            tipo: "ok",
            texto: r.dados?.leadFrio ? `Marcas salvas (${r.dados.leadFrio}).` : "Marcas salvas.",
          }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    void carregar();
  }

  return (
    <Card className="gap-2" role="region" aria-label="Qualificação do lead">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitulo>Qualificação do lead</CardTitulo>
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-sm font-medium",
            q.nota >= limite ? "bg-perigo/10 text-perigo" : "bg-suave text-texto-2",
          )}
        >
          Nota {q.nota} de {PONTOS_DOS_CRITERIOS}
          {q.nota >= limite ? " · lead quente" : ""}
        </span>
      </div>
      <CardDescricao>
        A nota é a soma dos pontos dos critérios marcados como "sim". Lead quente a partir de {limite}.
        {n.nota?.motivo ? ` Resumo: ${n.nota.motivo}` : ""}
      </CardDescricao>
      <ul className="grid gap-2">
        {q.criterios.map((k) => (
          <li key={k.criterioId} className="grid gap-1 border-t border-linha pt-2 text-sm first:border-t-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 font-medium">
                {k.nome} <span className="font-normal text-texto-2">({k.pontos} pontos)</span>
              </span>
              {editavel ? (
                <select
                  aria-label={`Marca de ${k.nome}`}
                  className="h-9 rounded-md border border-linha bg-cartao px-2 text-sm"
                  value={marcas[k.criterioId] ?? "nao_sei"}
                  onChange={(e) =>
                    setMarcas((m) => ({ ...m, [k.criterioId]: e.target.value as MarcaDoCriterio }))
                  }
                >
                  {(Object.keys(NOMES_DAS_MARCAS) as MarcaDoCriterio[]).map((m) => (
                    <option key={m} value={m}>
                      {NOMES_DAS_MARCAS[m]}
                    </option>
                  ))}
                </select>
              ) : (
                <span>{NOMES_DAS_MARCAS[k.marca]}</span>
              )}
            </div>
            <span className="text-xs text-texto-2">{k.pergunta}</span>
            {(k.trecho || k.por) && (
              <span className="text-xs text-texto-2">
                {[
                  k.trecho ? `"${k.trecho}"` : null,
                  k.por
                    ? `por ${k.por.nome}${k.em ? ` em ${new Date(k.em).toLocaleString("pt-BR")}` : ""}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            )}
          </li>
        ))}
      </ul>
      {editavel && mudou.length > 0 && (
        <Button size="pequeno" className="justify-self-start" onClick={() => void salvar()}>
          Salvar as marcas
        </Button>
      )}
    </Card>
  );
}

/** O campo da nota de lead quente no perfil de cliente ideal. */
export function CampoDaNotaQuente({ valor }: { valor: number }) {
  return (
    <Campo
      id="perfil-nota-quente"
      name="notaQuente"
      type="number"
      min={50}
      max={95}
      rotulo="Nota para lead quente (de 50 a 95)"
      defaultValue={valor}
    />
  );
}
