/**
 * Atendimento › Painel (M11-12, decisão 0115): os chamados em andamento por situação e por fila, os perto do prazo e
 * os estourados, o tempo médio da primeira resposta e da solução (horário de atendimento, sem as pausas), os chamados
 * por categoria e a satisfação, no geral e por pessoa e agente, no período escolhido. A exportação em CSV leva o que
 * a pessoa vê (a API aplica o alcance dela). Só leitura.
 */
import {
  type Fila,
  NOMES_DAS_SITUACOES_DO_CHAMADO,
  type PainelDoAtendimento as Painel,
  painelEmCsv,
  tempoParaMostrar,
} from "@mago-os/contratos";
import { ArrowLeft, Download } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { cn } from "@/lib/utils";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { usePessoas } from "./Tarefas";

const seletor = "h-11 min-w-0 max-w-full rounded-md border border-linha bg-cartao px-3 text-base";
const PERIODOS = [7, 30, 90, 365] as const;
const media = (m: number | null) => (m === null ? "sem notas" : `${m.toLocaleString("pt-BR")} de 5`);

function Numero({ rotulo, valor, destaque }: { rotulo: string; valor: string | number; destaque?: boolean }) {
  return (
    <div className="grid gap-0.5 rounded-md border border-linha bg-cartao p-3">
      <span className="text-sm text-texto-2">{rotulo}</span>
      <strong
        className={cn("text-2xl font-semibold tabular-nums", destaque && "text-red-700 dark:text-red-400")}
      >
        {valor}
      </strong>
    </div>
  );
}

function Barras({ titulo, linhas }: { titulo: string; linhas: { nome: string; quantidade: number }[] }) {
  const maior = Math.max(1, ...linhas.map((l) => l.quantidade));
  return (
    <Card className="gap-3">
      <CardTitulo>{titulo}</CardTitulo>
      {linhas.length === 0 ? (
        <CardDescricao>Nenhum chamado.</CardDescricao>
      ) : (
        <ul className="grid gap-2" aria-label={titulo}>
          {linhas.map((l) => (
            <li key={l.nome} className="grid gap-1 text-sm">
              <span className="flex justify-between gap-2">
                <span className="min-w-0 truncate">{l.nome}</span>
                <span className="tabular-nums">{l.quantidade}</span>
              </span>
              <span className="h-2 rounded-full bg-linha" aria-hidden>
                <span
                  className="block h-2 rounded-full bg-tinta"
                  style={{ width: `${(l.quantidade / maior) * 100}%` }}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function PainelDoAtendimento() {
  const [dias, setDias] = useState<number>(30);
  const [filaId, setFilaId] = useState("");
  const [pessoaId, setPessoaId] = useState("");
  const [filas, setFilas] = useState<Fila[]>([]);
  const [painel, setPainel] = useState<Painel | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const pessoas = usePessoas();

  useEffect(() => {
    void pedir<{ filas: Fila[] }>("GET", "/atendimento/filas").then((r) => setFilas(r.dados?.filas ?? []));
  }, []);
  const carregar = useCallback(async () => {
    const q = new URLSearchParams({ dias: String(dias) });
    if (filaId) q.set("filaId", filaId);
    if (pessoaId) q.set("pessoaId", pessoaId);
    const r = await pedir<{ painel: Painel }>("GET", `/atendimento/painel?${q}`);
    setErro(r.ok ? null : (r.mensagem ?? "Não deu para carregar o painel."));
    setPainel(r.dados?.painel ?? null);
  }, [dias, filaId, pessoaId]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  function exportar() {
    if (!painel) return;
    const arquivo = new Blob([`﻿${painelEmCsv(painel)}`], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(arquivo);
    link.download = `painel-do-atendimento_${painel.dias}-dias.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  const emAndamento = painel?.emAndamentoPorSituacao.reduce((s, x) => s + x.quantidade, 0) ?? 0;

  return (
    <main className="mx-auto grid max-w-5xl grid-cols-[minmax(0,1fr)] gap-4 px-4 py-5 md:py-8">
      <a
        href="/atendimento/chamados"
        className="flex items-center gap-1 text-sm text-texto-2 hover:underline"
      >
        <ArrowLeft className="size-4" /> Chamados
      </a>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">Painel do atendimento</h1>
        <Button variant="contorno" onClick={exportar} disabled={!painel}>
          <Download /> Exportar CSV
        </Button>
      </div>
      <div className="flex flex-wrap gap-3">
        <label className="grid gap-1 text-sm" htmlFor="painel-periodo">
          Período
          <select
            id="painel-periodo"
            className={seletor}
            value={dias}
            onChange={(e) => setDias(Number(e.target.value))}
          >
            {PERIODOS.map((d) => (
              <option key={d} value={d}>
                Últimos {d} dias
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm" htmlFor="painel-fila">
          Fila
          <select
            id="painel-fila"
            className={seletor}
            value={filaId}
            onChange={(e) => setFilaId(e.target.value)}
          >
            <option value="">Todas</option>
            {filas.map((f) => (
              <option key={f.id} value={f.id}>
                {f.nome}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm" htmlFor="painel-pessoa">
          Pessoa
          <select
            id="painel-pessoa"
            className={seletor}
            value={pessoaId}
            onChange={(e) => setPessoaId(e.target.value)}
          >
            <option value="">Todas</option>
            {pessoas.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
          </select>
        </label>
      </div>
      {erro && <Aviso tipo="erro" texto={erro} />}
      {painel && (
        <>
          <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Agora">
            <Numero rotulo="Em andamento" valor={emAndamento} />
            <Numero rotulo="Perto do prazo" valor={painel.vencendo} />
            <Numero rotulo="Prazo estourado" valor={painel.estourados} destaque={painel.estourados > 0} />
            <Numero rotulo="Satisfação média" valor={media(painel.satisfacao.media)} />
          </section>
          <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="No período">
            <Numero rotulo="Abertos no período" valor={painel.abertos} />
            <Numero rotulo="Resolvidos no período" valor={painel.resolvidos} />
            <Numero rotulo="Primeira resposta" valor={tempoParaMostrar(painel.minutosAtePrimeiraResposta)} />
            <Numero rotulo="Solução" valor={tempoParaMostrar(painel.minutosAteSolucao)} />
          </section>
          <p className="text-sm text-texto-2">
            Os tempos são médias em horário de atendimento. A solução não conta o tempo esperando o cliente ou
            terceiros.
          </p>
          <div className="grid gap-4 md:grid-cols-3">
            <Barras
              titulo="Em andamento por situação"
              linhas={painel.emAndamentoPorSituacao.map((s) => ({
                nome: NOMES_DAS_SITUACOES_DO_CHAMADO[s.situacao],
                quantidade: s.quantidade,
              }))}
            />
            <Barras
              titulo="Em andamento por fila"
              linhas={painel.emAndamentoPorFila.map((f) => ({
                nome: f.fila?.nome ?? "Sem fila",
                quantidade: f.quantidade,
              }))}
            />
            <Barras
              titulo="Abertos por categoria"
              linhas={painel.porCategoria.map((c) => ({
                nome: c.categoria?.nome ?? "Sem categoria",
                quantidade: c.quantidade,
              }))}
            />
          </div>
          <Card className="min-w-0 gap-3">
            <CardTitulo>Por pessoa e agente</CardTitulo>
            {painel.porQuem.length === 0 ? (
              <CardDescricao>Nenhum chamado no período.</CardDescricao>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[40rem] text-left text-sm">
                  <thead className="text-texto-2">
                    <tr>
                      <th className="py-1 pr-3 font-medium">Quem</th>
                      <th className="py-1 pr-3 font-medium">Em andamento</th>
                      <th className="py-1 pr-3 font-medium">Resolvidos</th>
                      <th className="py-1 pr-3 font-medium">Primeira resposta</th>
                      <th className="py-1 pr-3 font-medium">Solução</th>
                      <th className="py-1 font-medium">Satisfação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {painel.porQuem.map((q) => (
                      <tr key={q.agente?.id ?? q.pessoa?.id} className="border-t border-linha">
                        <td className="py-2 pr-3">{q.agente ? `Agente ${q.agente.nome}` : q.pessoa?.nome}</td>
                        <td className="py-2 pr-3 tabular-nums">{q.emAndamento}</td>
                        <td className="py-2 pr-3 tabular-nums">{q.resolvidos}</td>
                        <td className="py-2 pr-3">{tempoParaMostrar(q.minutosAtePrimeiraResposta)}</td>
                        <td className="py-2 pr-3">{tempoParaMostrar(q.minutosAteSolucao)}</td>
                        <td className="py-2">
                          {media(q.media)}
                          {q.respondidas > 0 && <span className="text-texto-2"> ({q.respondidas})</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </main>
  );
}
