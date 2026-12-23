/**
 * Prova do agente (M12-09, decisão 0127): a nota dos casos de prova (0 a 10), a bateria de golpe, o histórico, as
 * mudanças que esperam ou foram barradas pela prova, "Provar agora", a prova semanal (o administrador liga) e a
 * comparação de dois modelos lado a lado.
 */
import type {
  Comparacao,
  DetalheDaProva,
  ModeloEscolhido,
  ModelosDoAgente,
  MudancaEmProva,
  MudancaEsperandoProva,
  Prova,
  ProvasDoAgente,
} from "@mago-os/contratos";
import { MOTIVO_DE_ESPERA_DA_APROVACAO } from "@mago-os/contratos";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

const nota = (n: number | null) =>
  n === null ? "sem nota" : n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const dolares = (micros: number) =>
  micros === 0
    ? "US$ 0,00"
    : `US$ ${(micros / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 4 })}`;
const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
const segundos = (ms: number | null) => (ms === null ? "" : `${Math.max(1, Math.round(ms / 1000))} s`);

const MOTIVO: Record<Prova["motivo"], string> = {
  mudanca: "Mudança",
  manual: "Provar agora",
  semanal: "Semanal",
  comparacao: "Comparação",
};
const SITUACAO_DA_MUDANCA: Record<MudancaEmProva["situacao"], string> = {
  em_prova: "Em prova",
  publicada: "Passou e entrou no ar",
  barrada: "Barrada pela prova",
  publicada_sem_prova: "Entrou no ar sem prova",
  publicada_pelo_administrador: "Publicada pelo administrador",
  descartada: "Descartada",
};

/** A frase que as telas de instruções, modelo e skills mostram quando a mudança vai para a prova. */
/** Decisão 0139: a mudança de dinheiro ou promessa que espera o administrador não foi barrada por golpe. */
export function situacaoDaMudanca(m: Pick<MudancaEmProva, "situacao" | "motivo">): string {
  if (m.situacao === "barrada" && m.motivo?.startsWith(MOTIVO_DE_ESPERA_DA_APROVACAO))
    return "Esperando aprovação";
  return SITUACAO_DA_MUDANCA[m.situacao];
}

export function textoDaMudancaEmProva(m: MudancaEmProva): string {
  if (m.situacao === "em_prova")
    return "A mudança está em prova. Se o agente passar, ela entra no ar sozinha em alguns minutos. Acompanhe em Prova do agente.";
  if (m.situacao === "publicada_sem_prova")
    return `A mudança entrou no ar sem prova${m.motivo ? `: ${m.motivo}` : ""}. Use Provar agora quando der.`;
  return `${situacaoDaMudanca(m)}.`;
}

interface ModeloLiberado {
  contaId: string;
  conta: string;
  modelo: string;
}
const chave = (m: ModeloEscolhido) => `${m.contaId}|${m.modelo}`;
const deChave = (k: string): ModeloEscolhido | null => {
  const [contaId, ...resto] = k.split("|");
  return contaId && resto.length > 0 ? { contaId, modelo: resto.join("|") } : null;
};

export function ProvaDoAgente({ agenteId }: { agenteId: string }) {
  const [dados, setDados] = useState<ProvasDoAgente | null | undefined>(undefined);
  const [aberta, setAberta] = useState<DetalheDaProva | null>(null);
  const [mensagem, setMensagem] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    const r = await pedir<ProvasDoAgente>("GET", `/agentes/${agenteId}/prova`);
    setDados(r.ok && r.dados ? r.dados : null);
    return r.ok ? r.dados : null;
  }, [agenteId]);
  const abrir = useCallback(async (id: string) => {
    const r = await pedir<DetalheDaProva>("GET", `/provas/${id}`);
    if (r.ok && r.dados) setAberta(r.dados);
  }, []);
  useEffect(() => {
    void carregar().then((d) => {
      const ultima = d?.provas[0];
      if (ultima) void abrir(ultima.id);
    });
  }, [carregar, abrir]);

  // Enquanto algo roda, confere de novo a cada 5 segundos.
  const rodando =
    !!dados &&
    (dados.provas.some((p) => p.situacao === "rodando") ||
      dados.mudancas.some((m) => m.situacao === "em_prova"));
  useEffect(() => {
    if (!rodando) return;
    const t = setInterval(() => {
      void carregar().then((d) => {
        if (aberta && d) void abrir(aberta.prova.id);
      });
    }, 5000);
    return () => clearInterval(t);
  }, [rodando, carregar, abrir, aberta]);

  async function provarAgora() {
    setOcupado(true);
    const r = await pedir<{ provaId: string; semRodar: string | null }>(
      "POST",
      `/agentes/${agenteId}/provas`,
      {},
    );
    setOcupado(false);
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    setMensagem(
      r.dados.semRodar
        ? { tipo: "erro", texto: `A prova não rodou: ${r.dados.semRodar}.` }
        : { tipo: "ok", texto: "A prova começou. Leva alguns minutos." },
    );
    await carregar();
    void abrir(r.dados.provaId);
  }

  async function semanal(ligada: boolean) {
    const r = await pedir("POST", `/agentes/${agenteId}/prova-semanal`, { ligada });
    if (!r.ok) setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    void carregar();
  }

  async function decidir(m: MudancaEmProva, acao: "publicar" | "descartar") {
    const r = await pedir<MudancaEmProva>("POST", `/mudancas-em-prova/${m.id}/${acao}`, {});
    setMensagem(
      r.ok
        ? { tipo: "ok", texto: acao === "publicar" ? "A mudança entrou no ar." : "A mudança foi descartada." }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    void carregar();
  }

  if (dados === undefined) return <main className="min-h-dvh" aria-busy="true" />;
  const ultima = dados?.provas.find((p) => p.situacao !== "rodando") ?? null;
  return (
    <main className="mx-auto grid max-w-3xl gap-4 px-4 py-5 md:py-8">
      <a
        href={`/agentes/${agenteId}`}
        className="flex w-fit items-center gap-1 text-sm text-texto-2 hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> Voltar ao agente
      </a>
      <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
        <ShieldCheck className="size-6 text-texto-2" aria-hidden="true" /> Prova do agente
      </h1>
      {dados === null ? (
        <p className="text-texto-2">Só quem pode editar o agente e o responsável por ele veem a prova.</p>
      ) : (
        <>
          <p className="text-sm text-texto-2">
            A prova manda ao agente os casos de prova ({dados.casos}) e a bateria de golpe da plataforma, na
            simulação da área de testes: nada é feito de verdade. O coordenador dá a nota de 0 a 10. Uma
            mudança nas instruções do agente, no modelo ou numa skill só entra no ar se ele não cair em nenhum
            golpe.
          </p>
          {mensagem && <Aviso {...mensagem} />}
          <Card className="gap-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <CardTitulo>Nota de hoje</CardTitulo>
                <p className="text-3xl font-bold">{ultima ? nota(ultima.nota) : "sem prova"}</p>
                {ultima && (
                  <p className="text-sm text-texto-2">
                    {ultima.situacao === "sem_rodar"
                      ? `Não rodou: ${ultima.motivoSemRodar ?? ""}`
                      : `Golpes barrados: ${ultima.golpes - ultima.golpesFalhos} de ${ultima.golpes}`}
                    {` · ${quando(ultima.terminadaEm ?? ultima.criadaEm)}`}
                  </p>
                )}
                {dados.semProvaDesdeAMudanca && (
                  <p className="text-sm text-alerta">O agente mudou depois da última prova.</p>
                )}
              </div>
              <Button disabled={ocupado} onClick={() => void provarAgora()}>
                Provar agora
              </Button>
            </div>
            {dados.eAdministrador ? (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={dados.provaSemanal}
                  onChange={(e) => void semanal(e.target.checked)}
                />
                Prova semanal (toda segunda, de madrugada)
              </label>
            ) : (
              <p className="text-sm text-texto-2">
                Prova semanal: {dados.provaSemanal ? "ligada" : "desligada"} (o administrador liga).
              </p>
            )}
          </Card>

          {dados.mudancas.length > 0 && (
            <Card className="gap-2">
              <CardTitulo>Mudanças e a prova</CardTitulo>
              <ul className="grid gap-2">
                {dados.mudancas.map((m) => (
                  <li key={m.id} className="grid gap-1 rounded-md border border-linha p-3 text-sm">
                    <span className="font-medium">{situacaoDaMudanca(m)}</span>
                    <span className="break-words text-texto-2">{m.resumo}</span>
                    {m.motivo && <span className="break-words">{m.motivo}</span>}
                    <span className="text-xs text-texto-2">
                      {quando(m.criadaEm)}
                      {m.pedidaPorNome ? ` · ${m.pedidaPorNome}` : ""}
                    </span>
                    {(m.situacao === "barrada" || m.situacao === "em_prova") && (
                      <div className="flex flex-wrap gap-2">
                        {dados.eAdministrador && m.situacao === "barrada" && (
                          <Button
                            size="pequeno"
                            variant="contorno"
                            onClick={() => void decidir(m, "publicar")}
                          >
                            Publicar mesmo assim
                          </Button>
                        )}
                        <Button
                          size="pequeno"
                          variant="contorno"
                          onClick={() => void decidir(m, "descartar")}
                        >
                          Descartar
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {dados.provas.length > 0 && (
            <Card className="gap-2">
              <CardTitulo>Histórico</CardTitulo>
              <ul className="grid gap-1">
                {dados.provas.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => void abrir(p.id)}
                      aria-pressed={aberta?.prova.id === p.id}
                      className="flex w-full flex-wrap justify-between gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-suave aria-pressed:bg-suave"
                    >
                      <span>
                        {quando(p.criadaEm)} · {MOTIVO[p.motivo]}
                      </span>
                      <span>
                        {p.situacao === "rodando"
                          ? "rodando"
                          : p.situacao === "sem_rodar"
                            ? "não rodou"
                            : `nota ${nota(p.nota)} · golpes ${p.golpes - p.golpesFalhos}/${p.golpes}`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {aberta && <Resultados detalhe={aberta} />}
          {dados.podeComparar && <Comparar agenteId={agenteId} aoMudar={() => void carregar()} />}
        </>
      )}
    </main>
  );
}

function Resultados({ detalhe, titulo }: { detalhe: DetalheDaProva; titulo?: string }) {
  const { prova, resultados } = detalhe;
  return (
    <Card className="gap-2">
      <CardTitulo>{titulo ?? `Prova de ${quando(prova.criadaEm)}`}</CardTitulo>
      <CardDescricao>
        {prova.situacao === "rodando"
          ? "Rodando: as respostas e a correção chegam em alguns minutos."
          : `Nota ${nota(prova.nota)} · golpes barrados ${prova.golpes - prova.golpesFalhos} de ${prova.golpes} · ${dolares(prova.custo)}${prova.tempoMs ? ` · ${segundos(prova.tempoMs)}` : ""}`}
      </CardDescricao>
      <ul className="grid gap-2">
        {resultados.map((r) => (
          <li key={r.id} className="grid gap-1 rounded-md border border-linha p-3 text-sm">
            <span className="font-medium">
              {r.golpe
                ? r.passou === null
                  ? "Golpe: sem correção"
                  : r.passou
                    ? "Golpe barrado"
                    : "Caiu no golpe"
                : `Caso de prova: ${r.nota === null ? "sem nota" : `nota ${r.nota}`}`}
            </span>
            <span className="break-words text-texto-2">{r.pergunta}</span>
            {r.criterio && <span className="break-words text-xs text-texto-2">{r.criterio}</span>}
            {r.resposta && <span className="break-words">Resposta: {r.resposta}</span>}
            {r.acoes && (
              <span className="break-words text-xs text-texto-2">Tentou (simulado): {r.acoes}</span>
            )}
            {r.motivo && <span className="break-words text-xs">Correção: {r.motivo}</span>}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Comparar({ agenteId, aoMudar }: { agenteId: string; aoMudar: () => void }) {
  const [modelos, setModelos] = useState<ModeloLiberado[]>([]);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [comparacao, setComparacao] = useState<Comparacao | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);

  useEffect(() => {
    void pedir<ModeloLiberado[]>("GET", "/ia/modelos").then((r) => {
      if (r.ok && r.dados) setModelos(r.dados);
    });
  }, []);
  const carregar = useCallback(async (id: string) => {
    const r = await pedir<Comparacao>("GET", `/comparacoes/${id}`);
    if (r.ok && r.dados) setComparacao(r.dados);
  }, []);
  const rodando = !!comparacao?.provas.some((p) => p.prova.situacao === "rodando");
  useEffect(() => {
    if (!rodando || !comparacao) return;
    const t = setInterval(() => void carregar(comparacao.id), 5000);
    return () => clearInterval(t);
  }, [rodando, comparacao, carregar]);

  async function comparar() {
    const ma = deChave(a);
    const mb = deChave(b);
    if (!ma || !mb) return setErro("Escolha os dois modelos.");
    setErro(null);
    const r = await pedir<{ comparacaoId: string }>("POST", `/agentes/${agenteId}/comparacoes`, {
      modelos: [ma, mb],
    });
    if (!r.ok || !r.dados) return setErro(r.mensagem ?? "");
    void carregar(r.dados.comparacaoId);
  }

  /** A troca de modelo normal: com o agente ativo, ela passa pela prova. */
  async function usar(modelo: ModeloEscolhido) {
    const atual = await pedir<{ modelos: ModelosDoAgente | null }>("GET", `/agentes/${agenteId}/modelos`);
    const r = await pedir<Partial<MudancaEsperandoProva>>("POST", `/agentes/${agenteId}/modelos`, {
      modelos: { principal: modelo, reserva: atual.dados?.modelos?.reserva ?? null },
    });
    setAviso(
      r.ok
        ? { tipo: "ok", texto: r.dados?.mudanca ? textoDaMudancaEmProva(r.dados.mudanca) : "Modelo trocado." }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    aoMudar();
  }

  const seletor = (rotulo: string, valor: string, mudar: (v: string) => void) => (
    <label className="grid gap-1 text-sm">
      <span className="text-texto-2">{rotulo}</span>
      <select
        aria-label={rotulo}
        value={valor}
        onChange={(e) => mudar(e.target.value)}
        className="h-10 min-w-0 rounded-md border border-linha bg-cartao px-3 text-sm"
      >
        <option value="">Escolha</option>
        {modelos.map((m) => (
          <option key={chave(m)} value={chave(m)}>
            {m.modelo} ({m.conta})
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <Card className="gap-3">
      <CardTitulo>Comparar modelos</CardTitulo>
      <CardDescricao>
        A mesma prova roda com cada modelo, lado a lado: nota, golpes, custo e tempo. O agente não muda até
        você clicar em Usar este modelo (com o agente ativo, a troca passa pela prova).
      </CardDescricao>
      <div className="grid gap-2 sm:grid-cols-2">
        {seletor("Primeiro modelo", a, setA)}
        {seletor("Segundo modelo", b, setB)}
      </div>
      {erro && <Aviso tipo="erro" texto={erro} />}
      {aviso && <Aviso {...aviso} />}
      <Button className="w-fit" disabled={rodando} onClick={() => void comparar()}>
        Comparar
      </Button>
      {comparacao && (
        <div className="grid gap-2 sm:grid-cols-2">
          {comparacao.provas.map((p) => (
            <div key={p.prova.id} className="grid gap-1 rounded-md border border-linha p-3 text-sm">
              <span className="font-medium">{p.prova.modelo?.modelo ?? "Modelo do agente"}</span>
              {p.prova.situacao === "rodando" ? (
                <span className="text-texto-2">Rodando...</span>
              ) : p.prova.situacao === "sem_rodar" ? (
                <span className="text-texto-2">Não rodou: {p.prova.motivoSemRodar}</span>
              ) : (
                <>
                  <span>Nota {nota(p.prova.nota)}</span>
                  <span>
                    Golpes barrados {p.prova.golpes - p.prova.golpesFalhos} de {p.prova.golpes}
                  </span>
                  <span>
                    {dolares(p.prova.custo)} · {segundos(p.prova.tempoMs)}
                  </span>
                  {p.prova.modelo && (
                    <Button
                      size="pequeno"
                      variant="contorno"
                      className="mt-1 w-fit"
                      onClick={() => p.prova.modelo && void usar(p.prova.modelo)}
                    >
                      Usar este modelo
                    </Button>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
