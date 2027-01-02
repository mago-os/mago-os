/**
 * Regras por ação de um agente (M4-03): o que ele faz sozinho, o que pede aprovação e o que fica bloqueado. O
 * administrador muda tudo; o responsável pelo agente só deixa mais restrito; os outros só veem. As ações aparecem
 * agrupadas por área, com busca pelo nome e filtros por área, por modo e pelas que foram mudadas (cartão #366).
 */
import {
  APROVACOES_PARA_SUGERIR_LIBERAR,
  AREAS_DAS_ACOES,
  type AreaDaAcao,
  MODOS_DE_ACAO,
  type ModoDeAcao,
  NOMES_DAS_AREAS_DAS_ACOES,
  type RegraDeAgente,
  sempreComAprovacao,
} from "@mago-os/contratos";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

const NOME_DO_MODO: Record<ModoDeAcao, string> = {
  executa: "Executa sozinho",
  executa_nas_dele: "Sozinho só nas tarefas dele",
  pede_aprovacao: "Pede aprovação",
  bloqueado: "Bloqueado",
};

/** Para a busca: sem acento e sem diferença de maiúsculas. */
function paraBuscar(texto: string): string {
  return texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/**
 * Os modos que a regra aceita: a que só lê fica em executa ou bloqueado, e a que sempre pede aprovação (M13-06: o
 * e-mail a um destinatário novo) fica em pede aprovação ou bloqueado, como o núcleo confere.
 */
function aceitaModo(r: RegraDeAgente, m: ModoDeAcao): boolean {
  if (sempreComAprovacao(r.acao)) return m === "pede_aprovacao" || m === "bloqueado";
  return r.mudaDados || m === "executa" || m === "bloqueado";
}

export function RegrasDoAgente({ agenteId, externo = false }: { agenteId: string; externo?: boolean }) {
  const [dados, setDados] = useState<{
    regras: RegraDeAgente[];
    podeMudar: "tudo" | "restringir" | "nada";
  } | null>(null);
  const [mensagem, setMensagem] = useState<{ tipo: "erro" | "ok"; texto: string } | null>(null);
  const base = `/agentes/${encodeURIComponent(agenteId)}/regras`;
  const carregar = useCallback(async () => {
    const r = await pedir<{ regras: RegraDeAgente[]; podeMudar: "tudo" | "restringir" | "nada" }>(
      "GET",
      base,
    );
    if (r.ok && r.dados) setDados(r.dados);
  }, [base]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function mudar(acao: string, modo: ModoDeAcao | null) {
    const r = await pedir<RegraDeAgente[]>("POST", base, { regras: [{ acao, modo }] });
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    setDados((d) => (d ? { ...d, regras: r.dados as RegraDeAgente[] } : d));
    setMensagem({ tipo: "ok", texto: "Regra salva." });
  }

  const [paraTodas, setParaTodas] = useState<ModoDeAcao>("pede_aprovacao");
  const [busca, setBusca] = useState("");
  const [area, setArea] = useState<AreaDaAcao | "">("");
  const [modo, setModo] = useState<ModoDeAcao | "">("");
  const [soMudadas, setSoMudadas] = useState(false);
  const filtrando = busca.trim() !== "" || area !== "" || modo !== "" || soMudadas;

  /** As regras que passam pela busca e pelos filtros, na ordem do catálogo. */
  const visiveis = useMemo(() => {
    const termo = paraBuscar(busca.trim());
    return (dados?.regras ?? []).filter(
      (r) =>
        (termo === "" || paraBuscar(r.nome).includes(termo) || r.acao.includes(termo)) &&
        (area === "" || r.area === area) &&
        (modo === "" || r.modo === modo) &&
        (!soMudadas || r.ajustada),
    );
  }, [dados, busca, area, modo, soMudadas]);

  /**
   * Muda as regras da lista (todas, sem filtro) de uma vez para o mesmo modo, onde ele cabe: as que só leem ficam
   * em executa ou bloqueado, e o responsável só deixa mais restrito. As que não cabem continuam como estão.
   */
  async function mudarTodas() {
    if (!dados) return;
    const ix = (m: ModoDeAcao) => MODOS_DE_ACAO.indexOf(m);
    const cabe = (r: RegraDeAgente) =>
      r.modo !== paraTodas &&
      aceitaModo(r, paraTodas) &&
      (dados.podeMudar === "tudo" || ix(paraTodas) >= ix(r.modo));
    const mudancas = visiveis
      .filter(cabe)
      .map((r) => ({ acao: r.acao, modo: paraTodas === r.padrao ? null : paraTodas }));
    if (mudancas.length === 0) return setMensagem({ tipo: "ok", texto: "Nada a mudar." });
    const r = await pedir<RegraDeAgente[]>("POST", base, { regras: mudancas });
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    setDados((d) => (d ? { ...d, regras: r.dados as RegraDeAgente[] } : d));
    const ficaram = visiveis.length - mudancas.length;
    setMensagem({
      tipo: "ok",
      texto: `${mudancas.length} ${mudancas.length === 1 ? "regra mudou" : "regras mudaram"}.${
        ficaram > 0 ? ` ${ficaram} ficaram como estavam (já estavam assim ou não aceitam esse modo).` : ""
      }`,
    });
  }

  if (!dados) return null;
  const indice = (m: ModoDeAcao) => MODOS_DE_ACAO.indexOf(m);
  const grupos = AREAS_DAS_ACOES.map((a) => ({
    area: a,
    regras: visiveis.filter((r) => r.area === a),
  })).filter((g) => g.regras.length > 0);
  const campo = "h-9 min-w-0 rounded-md border border-linha bg-cartao px-2 text-sm";
  return (
    <Card className="gap-3">
      <CardTitulo>{externo ? "Regras e ações liberadas" : "Regras"}</CardTitulo>
      <CardDescricao>
        O que o agente faz sozinho e o que pede aprovação. Os pedidos de aprovação em aberto aparecem na
        central de prioridades e no sino, e vencem em 24 horas sem resposta. Todos os pedidos também aparecem
        na tela{" "}
        <a href="/aprovacoes" className="underline">
          Aprovações
        </a>
        .
        {externo &&
          " Uma ação desligada fica bloqueada: some do que o agente descobre e é recusada se ele chamar pelo nome."}
      </CardDescricao>
      {mensagem && <Aviso {...mensagem} />}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
        <input
          type="search"
          aria-label="Buscar ação"
          placeholder="Buscar ação pelo nome"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          className={`${campo} sm:col-span-2 lg:col-span-1`}
        />
        <select
          aria-label="Filtrar por área"
          value={area}
          onChange={(e) => setArea(e.target.value as AreaDaAcao | "")}
          className={campo}
        >
          <option value="">Todas as áreas</option>
          {AREAS_DAS_ACOES.map((a) => (
            <option key={a} value={a}>
              {NOMES_DAS_AREAS_DAS_ACOES[a]}
            </option>
          ))}
        </select>
        <select
          aria-label="Filtrar por modo"
          value={modo}
          onChange={(e) => setModo(e.target.value as ModoDeAcao | "")}
          className={campo}
        >
          <option value="">Todos os modos</option>
          {MODOS_DE_ACAO.map((m) => (
            <option key={m} value={m}>
              {NOME_DO_MODO[m]}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 whitespace-nowrap text-sm">
          <input type="checkbox" checked={soMudadas} onChange={(e) => setSoMudadas(e.target.checked)} />
          Só as que foram mudadas
        </label>
      </div>
      <p className="text-xs text-texto-2" aria-live="polite">
        {filtrando
          ? `${visiveis.length} de ${dados.regras.length} ${dados.regras.length === 1 ? "ação" : "ações"}.`
          : `${dados.regras.length} ${dados.regras.length === 1 ? "ação" : "ações"}.`}
      </p>
      {dados.podeMudar !== "nada" && visiveis.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md bg-suave p-2 text-sm">
          <span>{filtrando ? `Mudar as ${visiveis.length} da lista para` : "Mudar todas para"}</span>
          <select
            aria-label="Modo para todas as regras"
            value={paraTodas}
            onChange={(e) => setParaTodas(e.target.value as ModoDeAcao)}
            className="h-9 min-w-0 rounded-md border border-linha bg-cartao px-2 text-sm"
          >
            {MODOS_DE_ACAO.map((m) => (
              <option key={m} value={m}>
                {NOME_DO_MODO[m]}
              </option>
            ))}
          </select>
          <Button size="pequeno" variant="contorno" onClick={() => void mudarTodas()}>
            {filtrando ? "Aplicar às da lista" : "Aplicar a todas"}
          </Button>
        </div>
      )}
      {visiveis.length === 0 && (
        <p className="text-sm text-texto-2">Nenhuma ação com essa busca e esses filtros.</p>
      )}
      {grupos.map((g) => (
        <section key={g.area} className="grid gap-1.5" aria-label={NOMES_DAS_AREAS_DAS_ACOES[g.area]}>
          <h3 className="mt-1 text-sm font-medium">
            {NOMES_DAS_AREAS_DAS_ACOES[g.area]}{" "}
            <span className="text-xs font-normal text-texto-2">({g.regras.length})</span>
          </h3>
          <ul className="grid gap-1.5">
            {g.regras.map((r) => {
              // O que só lê fica em executa ou bloqueado; o responsável só vai para os modos mais restritos.
              const modos = MODOS_DE_ACAO.filter(
                (m) => aceitaModo(r, m) && (dados.podeMudar === "tudo" || indice(m) >= indice(r.modo)),
              );
              const sugerir =
                r.modo === "pede_aprovacao" && r.aprovadasSemEdicao >= APROVACOES_PARA_SUGERIR_LIBERAR;
              return (
                <li
                  key={r.acao}
                  className="grid gap-1 rounded-md border border-linha p-2 text-sm sm:grid-cols-[1fr_auto] sm:items-center"
                >
                  <span className="min-w-0">
                    {r.nome}
                    {r.ajustada && (
                      <span className="ml-2 text-xs text-texto-2">
                        (ajustada; padrão: {NOME_DO_MODO[r.padrao]})
                      </span>
                    )}
                    {sugerir && (
                      <span className="mt-1 block text-xs text-ok">
                        {r.aprovadasSemEdicao} aprovações seguidas sem edição: que tal deixar executar
                        sozinho?
                      </span>
                    )}
                  </span>
                  {dados.podeMudar === "nada" ? (
                    <span className="text-xs text-texto-2">{NOME_DO_MODO[r.modo]}</span>
                  ) : (
                    <span className="flex flex-wrap items-center gap-2">
                      {/* M12-11: desligar põe em Bloqueado (o responsável também pode); ligar volta ao padrão
                          (só o administrador). */}
                      {externo && r.modo !== "bloqueado" && (
                        <Button
                          size="pequeno"
                          variant="contorno"
                          aria-label={`Desligar ${r.nome}`}
                          onClick={() => void mudar(r.acao, r.padrao === "bloqueado" ? null : "bloqueado")}
                        >
                          Desligar
                        </Button>
                      )}
                      {externo &&
                        r.modo === "bloqueado" &&
                        r.padrao !== "bloqueado" &&
                        dados.podeMudar === "tudo" && (
                          <Button
                            size="pequeno"
                            variant="contorno"
                            aria-label={`Ligar ${r.nome}`}
                            onClick={() => void mudar(r.acao, null)}
                          >
                            Ligar
                          </Button>
                        )}
                      <select
                        aria-label={`Regra de ${r.nome}`}
                        value={r.modo}
                        onChange={(e) => {
                          const m = e.target.value as ModoDeAcao;
                          void mudar(r.acao, m === r.padrao ? null : m);
                        }}
                        className="h-9 w-full min-w-0 rounded-md border border-linha bg-cartao px-2 text-sm sm:w-56"
                      >
                        {modos.map((m) => (
                          <option key={m} value={m}>
                            {NOME_DO_MODO[m]}
                          </option>
                        ))}
                      </select>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </Card>
  );
}
