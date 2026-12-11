/**
 * Financeiro > Fluxo de caixa (M10-03, decisão 0086): o saldo de hoje de cada conta e o consolidado por moeda, o
 * fluxo realizado e previsto (gráfico e tabela, por dia, semana ou mês, com filtro por conta e centro de custo e a
 * exportação em CSV) e as transferências entre contas. Só para quem vê os dados sensíveis do financeiro; registrar e
 * estornar transferência pede "editar" e o segundo fator (o servidor confere).
 */
import {
  AGRUPAMENTOS_DO_FLUXO,
  type AgrupamentoDoFluxo,
  type CentroDeCusto,
  type ContaFinanceira,
  dinheiroParaMostrar,
  type FluxoDeCaixa as Fluxo,
  type FluxoDaMoeda,
  fluxoEmCsv,
  NOMES_DOS_AGRUPAMENTOS,
  type PeriodoDoFluxo,
  type Transferencia,
} from "@mago-os/contratos";
import { ArrowRightLeft, Download } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { cn } from "@/lib/utils";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { centavosDoTexto } from "./Catalogo";
import { Cabecalho, MenuDoFinanceiro, Seletor } from "./Lancamentos";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;
type Moeda = FluxoDaMoeda["moeda"];

const dinheiro = (c: number, m: Moeda) => dinheiroParaMostrar(c, m);
const dia = (iso: string) => iso.split("-").reverse().join("/");
const diaCurto = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const hojeLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function nomeDoPeriodo(p: { inicio: string; fim: string }, agrupar: AgrupamentoDoFluxo): string {
  if (agrupar === "dia") return diaCurto(p.inicio);
  if (agrupar === "mes") return `${MESES[Number(p.inicio.slice(5, 7)) - 1]}/${p.inicio.slice(0, 4)}`;
  return p.inicio === p.fim ? diaCurto(p.inicio) : `${diaCurto(p.inicio)} a ${diaCurto(p.fim)}`;
}

interface Filtro {
  de: string;
  ate: string;
  agrupar: AgrupamentoDoFluxo;
  contaId: string;
  centroDeCustoId: string;
}

function consulta(f: Record<string, string | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** O gráfico de uma moeda: entradas para cima, saídas para baixo (o previsto mais claro) e a linha do saldo. */
function Grafico({
  fluxo,
  agrupar,
  hoje,
  comSaldo,
}: {
  fluxo: FluxoDaMoeda;
  agrupar: AgrupamentoDoFluxo;
  hoje: string;
  comSaldo: boolean;
}) {
  const n = fluxo.periodos.length;
  if (n === 0) return null;
  const largura = Math.max(640, n * 28);
  const altura = 240;
  const meio = altura / 2;
  const passo = largura / n;
  const barra = Math.max(4, Math.min(24, passo * 0.6));
  const maior = Math.max(
    1,
    ...fluxo.periodos.map((p) =>
      Math.max(
        p.entradasRealizadasCentavos + p.entradasPrevistasCentavos,
        p.saidasRealizadasCentavos + p.saidasPrevistasCentavos,
        Math.abs(p.saldoFinalCentavos),
      ),
    ),
  );
  const escala = (c: number) => (c / maior) * (meio - 12);
  const pontos = fluxo.periodos
    .map((p, i) => `${(i + 0.5) * passo},${meio - escala(p.saldoFinalCentavos)}`)
    .join(" ");
  const negativos = fluxo.periodos.filter((p) => p.negativo).length;
  return (
    <div className="overflow-x-auto">
      <svg
        viewBox={`0 0 ${largura} ${altura}`}
        className="h-60 w-full min-w-[640px]"
        role="img"
        aria-label={`Gráfico do fluxo de caixa em ${fluxo.moeda}, ${n} períodos${negativos ? `, ${negativos} com saldo negativo` : ""}.`}
        preserveAspectRatio="none"
      >
        {fluxo.periodos.map((p, i) =>
          p.negativo ? (
            <rect
              key={`n${p.inicio}`}
              x={i * passo}
              y={0}
              width={passo}
              height={altura}
              className="fill-perigo/10"
            />
          ) : null,
        )}
        {fluxo.periodos.map((p, i) => {
          const x = (i + 0.5) * passo - barra / 2;
          const er = escala(p.entradasRealizadasCentavos);
          const ep = escala(p.entradasPrevistasCentavos);
          const sr = escala(p.saidasRealizadasCentavos);
          const sp = escala(p.saidasPrevistasCentavos);
          return (
            <g key={p.inicio}>
              <title>
                {`${nomeDoPeriodo(p, agrupar)}: entradas ${dinheiro(p.entradasRealizadasCentavos + p.entradasPrevistasCentavos, fluxo.moeda)}, saídas ${dinheiro(p.saidasRealizadasCentavos + p.saidasPrevistasCentavos, fluxo.moeda)}${comSaldo ? `, saldo ${dinheiro(p.saldoFinalCentavos, fluxo.moeda)}` : ""}`}
              </title>
              <rect x={x} y={meio - er} width={barra} height={er} className="fill-ok" />
              <rect x={x} y={meio - er - ep} width={barra} height={ep} className="fill-ok/40" />
              <rect x={x} y={meio} width={barra} height={sr} className="fill-perigo" />
              <rect x={x} y={meio + sr} width={barra} height={sp} className="fill-perigo/40" />
              {p.inicio <= hoje && hoje <= p.fim && (
                <line
                  x1={(i + 0.5) * passo}
                  x2={(i + 0.5) * passo}
                  y1={0}
                  y2={altura}
                  className="stroke-texto-3"
                  strokeDasharray="4 4"
                />
              )}
            </g>
          );
        })}
        <line x1={0} x2={largura} y1={meio} y2={meio} className="stroke-linha" />
        <polyline points={pontos} fill="none" className="stroke-tinta" strokeWidth={2} />
      </svg>
      <div className="mt-2 flex flex-wrap gap-4 text-xs text-texto-2">
        <span className="flex items-center gap-1">
          <span className="h-3 w-3 rounded-sm bg-ok" /> Entradas
        </span>
        <span className="flex items-center gap-1">
          <span className="h-3 w-3 rounded-sm bg-perigo" /> Saídas
        </span>
        <span className="flex items-center gap-1">
          <span className="h-3 w-3 rounded-sm bg-ok/40" /> Previsto (mais claro)
        </span>
        <span className="flex items-center gap-1">
          <span className="h-0.5 w-4 bg-tinta" /> {comSaldo ? "Saldo no fim" : "Resultado acumulado"}
        </span>
        {negativos > 0 && (
          <span className="flex items-center gap-1">
            <span className="h-3 w-3 rounded-sm bg-perigo/10" /> Saldo negativo
          </span>
        )}
      </div>
    </div>
  );
}

function Valor({ realizado, previsto, moeda }: { realizado: number; previsto: number; moeda: Moeda }) {
  return (
    <div className="text-right">
      <div>{dinheiro(realizado + previsto, moeda)}</div>
      {previsto > 0 && <div className="text-xs text-texto-2">previsto {dinheiro(previsto, moeda)}</div>}
    </div>
  );
}

function Tabela({
  fluxo,
  agrupar,
  comSaldo,
}: {
  fluxo: FluxoDaMoeda;
  agrupar: AgrupamentoDoFluxo;
  comSaldo: boolean;
}) {
  const comTransferencias = comSaldo && fluxo.periodos.some((p) => p.transferenciasCentavos !== 0);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-linha text-left text-texto-2">
            <th className="py-2 pr-3 font-medium">Período</th>
            <th className="py-2 pr-3 text-right font-medium">Entradas</th>
            <th className="py-2 pr-3 text-right font-medium">Saídas</th>
            {comTransferencias && <th className="py-2 pr-3 text-right font-medium">Transferências</th>}
            <th className="py-2 text-right font-medium">
              {comSaldo ? "Saldo no fim" : "Resultado acumulado"}
            </th>
          </tr>
        </thead>
        <tbody>
          {fluxo.periodos.map((p: PeriodoDoFluxo) => (
            <tr key={p.inicio} className={cn("border-b border-linha/60", p.negativo && "bg-perigo/5")}>
              <td className="py-2 pr-3">{nomeDoPeriodo(p, agrupar)}</td>
              <td className="py-2 pr-3">
                <Valor
                  realizado={p.entradasRealizadasCentavos}
                  previsto={p.entradasPrevistasCentavos}
                  moeda={fluxo.moeda}
                />
              </td>
              <td className="py-2 pr-3">
                <Valor
                  realizado={p.saidasRealizadasCentavos}
                  previsto={p.saidasPrevistasCentavos}
                  moeda={fluxo.moeda}
                />
              </td>
              {comTransferencias && (
                <td className="py-2 pr-3 text-right">{dinheiro(p.transferenciasCentavos, fluxo.moeda)}</td>
              )}
              <td className={cn("py-2 text-right font-medium", p.negativo && "text-perigo")}>
                {dinheiro(p.saldoFinalCentavos, fluxo.moeda)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NovaTransferencia({
  contas,
  hoje,
  aoFechar,
  aoTransferir,
}: {
  contas: ContaFinanceira[];
  /** O dia de hoje no fuso da empresa (o saldo de hoje não conta o que vem depois). */
  hoje: string;
  aoFechar: () => void;
  aoTransferir: () => void;
}) {
  const ativas = contas.filter((c) => c.situacao === "ativa");
  const [saida, setSaida] = useState(ativas[0]?.id ?? "");
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [enviando, setEnviando] = useState(false);
  const moeda = ativas.find((c) => c.id === saida)?.moeda;
  const destinos = ativas.filter((c) => c.id !== saida && c.moeda === moeda);

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const valor = centavosDoTexto(String(f.get("valor") ?? ""));
    if (!valor) {
      setMensagem({ tipo: "erro", texto: "Escreva o valor, por exemplo 1.500,00." });
      return;
    }
    const corpo: Record<string, unknown> = {
      contaDeSaidaId: saida,
      contaDeEntradaId: String(f.get("entrada") ?? ""),
      valorCentavos: valor,
      feitaEm: String(f.get("feitaEm") ?? ""),
    };
    const descricao = String(f.get("descricao") ?? "").trim();
    if (descricao) corpo.descricao = descricao;
    setEnviando(true);
    const r = await pedir("POST", "/financeiro/transferencias", corpo);
    setEnviando(false);
    if (!r.ok) {
      setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." });
      return;
    }
    aoTransferir();
  }

  return (
    <Card className="grid gap-3">
      <Cabecalho titulo="Nova transferência" aoFechar={aoFechar} />
      <CardDescricao>
        Dinheiro que sai de uma conta e entra em outra da mesma moeda, como pagar a fatura do cartão ou levar
        o caixa ao banco. Não conta como receita nem como despesa.
      </CardDescricao>
      {mensagem && <Aviso {...mensagem} />}
      {destinos.length === 0 && ativas.length < 2 ? (
        <p className="text-sm text-texto-2">Cadastre ao menos duas contas da mesma moeda em Configurações.</p>
      ) : (
        <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => void enviar(e)}>
          <Seletor
            id="transf-saida"
            rotulo="Sai da conta"
            value={saida}
            onChange={(e) => setSaida(e.target.value)}
          >
            {ativas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome} ({c.moeda})
              </option>
            ))}
          </Seletor>
          <Seletor id="transf-entrada" name="entrada" rotulo="Entra na conta" required key={saida}>
            {destinos.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </Seletor>
          <Campo
            id="transf-valor"
            name="valor"
            rotulo="Valor"
            inputMode="decimal"
            placeholder="0,00"
            required
          />
          <Campo id="transf-dia" name="feitaEm" rotulo="Dia" type="date" defaultValue={hoje} required />
          <div className="md:col-span-2">
            <Campo id="transf-descricao" name="descricao" rotulo="Descrição (opcional)" maxLength={300} />
          </div>
          <div className="md:col-span-2">
            <Button type="submit" disabled={enviando || destinos.length === 0}>
              Transferir
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

export function FluxoDeCaixa({
  podeEditar,
  podeAprovar = false,
}: {
  podeEditar: boolean;
  podeAprovar?: boolean;
}) {
  const [filtro, setFiltro] = useState<Partial<Filtro>>({});
  const [fluxo, setFluxo] = useState<Fluxo | null>(null);
  const [transferencias, setTransferencias] = useState<Transferencia[]>([]);
  const [contas, setContas] = useState<ContaFinanceira[]>([]);
  const [centros, setCentros] = useState<CentroDeCusto[]>([]);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [nova, setNova] = useState(false);

  const carregar = useCallback(async (f: Partial<Filtro>) => {
    const r = await pedir<Fluxo>("GET", `/financeiro/fluxo-de-caixa${consulta(f)}`);
    if (!r.ok || !r.dados) {
      setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não consegui calcular o fluxo de caixa." });
      return;
    }
    setFluxo(r.dados);
    const t = await pedir<{ transferencias: Transferencia[] }>(
      "GET",
      `/financeiro/transferencias${consulta({ de: r.dados.de, ate: r.dados.ate, contaId: f.contaId })}`,
    );
    if (t.ok && t.dados) setTransferencias(t.dados.transferencias);
  }, []);

  useEffect(() => {
    void carregar({});
    void pedir<{ contas: ContaFinanceira[] }>("GET", "/financeiro/contas?situacao=todas").then((r) => {
      if (r.ok && r.dados) setContas(r.dados.contas);
    });
    void pedir<{ centros: CentroDeCusto[] }>("GET", "/financeiro/centros-de-custo").then((r) => {
      if (r.ok && r.dados) setCentros(r.dados.centros);
    });
  }, [carregar]);

  function filtrar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const novo: Partial<Filtro> = {
      de: String(f.get("de") ?? ""),
      ate: String(f.get("ate") ?? ""),
      agrupar: String(f.get("agrupar") ?? "semana") as AgrupamentoDoFluxo,
      contaId: String(f.get("contaId") ?? ""),
      centroDeCustoId: String(f.get("centroDeCustoId") ?? ""),
    };
    setMensagem(null);
    setFiltro(novo);
    void carregar(novo);
  }

  function exportar() {
    if (!fluxo) return;
    const arquivo = new Blob([`﻿${fluxoEmCsv(fluxo)}`], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(arquivo);
    link.download = `fluxo-de-caixa_${fluxo.de}_${fluxo.ate}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  async function estornar(t: Transferencia) {
    const motivo = window.prompt("Por que estornar esta transferência?");
    if (!motivo?.trim()) return;
    const r = await pedir("POST", `/financeiro/transferencias/${t.id}/estornar`, { motivo });
    if (!r.ok) {
      setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." });
      return;
    }
    setMensagem({ tipo: "ok", texto: "Transferência estornada." });
    void carregar(filtro);
  }

  const nomeDaConta = (id: string) => contas.find((c) => c.id === id)?.nome ?? "Conta";

  return (
    <main className="mx-auto grid max-w-5xl gap-4 px-4 py-5 md:py-8">
      <header className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-bold tracking-tight">Fluxo de caixa</h1>
          <div className="flex flex-wrap gap-2">
            <Button variant="contorno" onClick={exportar} disabled={!fluxo}>
              <Download /> Exportar CSV
            </Button>
            {podeEditar && (
              <Button onClick={() => setNova(true)}>
                <ArrowRightLeft /> Nova transferência
              </Button>
            )}
          </div>
        </div>
        <MenuDoFinanceiro atual="fluxo-de-caixa" podeAprovar={podeAprovar} verSaldos />
      </header>
      {mensagem && <Aviso {...mensagem} />}
      {nova && (
        <NovaTransferencia
          contas={contas}
          hoje={fluxo?.hoje ?? hojeLocal()}
          aoFechar={() => setNova(false)}
          aoTransferir={() => {
            setNova(false);
            setMensagem({ tipo: "ok", texto: "Transferência registrada." });
            void carregar(filtro);
          }}
        />
      )}

      {fluxo && (
        <Card className="grid gap-3">
          <CardTitulo>Saldo de hoje</CardTitulo>
          <div className="flex flex-wrap gap-6">
            {fluxo.consolidado.length === 0 && (
              <p className="text-sm text-texto-2">Nenhuma conta cadastrada.</p>
            )}
            {fluxo.consolidado.map((s) => (
              <div key={s.moeda}>
                <div className="text-xs text-texto-2">Consolidado {s.moeda}</div>
                <div className={cn("text-2xl font-semibold", s.saldoCentavos < 0 && "text-perigo")}>
                  {dinheiro(s.saldoCentavos, s.moeda)}
                </div>
              </div>
            ))}
          </div>
          <ul className="grid gap-1 text-sm md:grid-cols-2">
            {fluxo.saldos.map((s) => (
              <li key={s.contaId} className="flex justify-between gap-2 border-b border-linha/60 py-1">
                <span>{s.nome}</span>
                <span className={cn(s.saldoCentavos < 0 && "text-perigo")}>
                  {dinheiro(s.saldoCentavos, s.moeda)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <form
          className="grid items-end gap-3 md:grid-cols-6"
          onSubmit={filtrar}
          aria-label="Filtros do fluxo"
        >
          <Campo
            id="fluxo-de"
            name="de"
            rotulo="De"
            type="date"
            defaultValue={fluxo?.de}
            key={`de${fluxo?.de}`}
          />
          <Campo
            id="fluxo-ate"
            name="ate"
            rotulo="Até"
            type="date"
            defaultValue={fluxo?.ate}
            key={`ate${fluxo?.ate}`}
          />
          <Seletor
            id="fluxo-agrupar"
            name="agrupar"
            rotulo="Agrupar"
            defaultValue={filtro.agrupar ?? "semana"}
          >
            {AGRUPAMENTOS_DO_FLUXO.map((a) => (
              <option key={a} value={a}>
                {NOMES_DOS_AGRUPAMENTOS[a]}
              </option>
            ))}
          </Seletor>
          <Seletor id="fluxo-conta" name="contaId" rotulo="Conta" defaultValue={filtro.contaId ?? ""}>
            <option value="">Todas</option>
            {contas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </Seletor>
          <Seletor
            id="fluxo-centro"
            name="centroDeCustoId"
            rotulo="Centro de custo"
            defaultValue={filtro.centroDeCustoId ?? ""}
          >
            <option value="">Todos</option>
            {centros.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </Seletor>
          <Button type="submit">Ver</Button>
        </form>
      </Card>

      {fluxo && !fluxo.comSaldo && (
        <Aviso
          tipo="ok"
          texto="Por centro de custo, o fluxo mostra só as entradas e saídas do centro, sem o saldo das contas."
        />
      )}
      {fluxo?.moedas.length === 0 && (
        <p className="text-sm text-texto-2">
          Nada no período: sem pagamentos, recebimentos nem contas em aberto.
        </p>
      )}
      {fluxo?.moedas.map((m) => (
        <Card key={m.moeda} className="grid gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <CardTitulo>{m.moeda}</CardTitulo>
            {fluxo.comSaldo && (
              <span className="text-sm text-texto-2">
                Saldo em {dia(fluxo.de)}: {dinheiro(m.saldoInicialCentavos, m.moeda)}
              </span>
            )}
          </div>
          {m.primeiroNegativo && (
            <Aviso tipo="erro" texto={`O saldo fica negativo a partir de ${dia(m.primeiroNegativo)}.`} />
          )}
          <Grafico fluxo={m} agrupar={fluxo.agrupar} hoje={fluxo.hoje} comSaldo={fluxo.comSaldo} />
          <Tabela fluxo={m} agrupar={fluxo.agrupar} comSaldo={fluxo.comSaldo} />
        </Card>
      ))}

      <Card className="grid gap-2">
        <CardTitulo>Transferências no período</CardTitulo>
        {transferencias.length === 0 && (
          <p className="text-sm text-texto-2">Nenhuma transferência no período.</p>
        )}
        <ul className="grid gap-1 text-sm">
          {transferencias.map((t) => (
            <li
              key={t.id}
              className={cn(
                "flex flex-wrap items-center justify-between gap-2 border-b border-linha/60 py-2",
                t.estornadaEm && "text-texto-3",
              )}
            >
              <span>
                {dia(t.feitaEm)} · {nomeDaConta(t.contaDeSaidaId)} para {nomeDaConta(t.contaDeEntradaId)}
                {t.descricao ? ` · ${t.descricao}` : ""}
                {t.estornadaEm ? ` · estornada: ${t.motivoDoEstorno ?? ""}` : ""}
              </span>
              <span className="flex items-center gap-2">
                <span className={cn(t.estornadaEm && "line-through")}>
                  {dinheiro(t.valorCentavos, t.moeda)}
                </span>
                {podeEditar && !t.estornadaEm && (
                  <Button variant="fantasma" size="pequeno" onClick={() => void estornar(t)}>
                    Estornar
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </main>
  );
}
