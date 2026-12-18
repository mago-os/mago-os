/**
 * Agentes › Memória (M12-01, decisão 0120): o que os agentes lembram, com busca e filtros; as que esperam aprovação no
 * alto (aprovar, corrigir e aprovar, recusar); gravar uma memória nova; corrigir, apagar e desfazer (30 dias). Cada
 * pessoa vê sempre as memórias sobre ela e as dos agentes de que é responsável; o gestor, as das áreas dele; o
 * administrador, todas. O alcance vem da API.
 */
import {
  CARACTERES_MAXIMOS_DA_MEMORIA,
  type EscopoDaMemoria,
  type Memoria,
  type SituacaoDaMemoria,
} from "@mago-os/contratos";
import { ArrowLeft } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { listarAgentes } from "@/agentes";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { cn } from "@/lib/utils";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { AchadosDaMemoria } from "./AchadosDaMemoria";
import { usePessoas } from "./Tarefas";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

const NOMES_DOS_ESCOPOS: Record<EscopoDaMemoria, string> = {
  empresa: "Empresa",
  area: "Área",
  pessoa: "Pessoa",
  agente: "Agente",
  contato: "Contato",
};

const NOMES_DAS_SITUACOES: Record<SituacaoDaMemoria, string> = {
  conferindo: "Conferindo",
  ativa: "Ativa",
  aguardando_aprovacao: "Esperando aprovação",
  recusada: "Recusada",
  apagada: "Apagada",
};

const MOTIVOS: Record<string, string> = {
  dinheiro_ou_promessa: "fala de dinheiro ou de promessa ao cliente",
  contradicao: "contradiz uma regra da empresa",
  aprendizado: "foi tirada dos negócios",
  importacao: "veio da importação de um agente",
};

const dataCurta = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

/** Os nomes de pessoas e agentes, para mostrar de quem é cada memória. */
function useNomes() {
  const pessoas = usePessoas();
  const [agentes, setAgentes] = useState<{ id: string; nome: string }[]>([]);
  useEffect(() => {
    void listarAgentes().then((r) => setAgentes(r.dados ?? []));
  }, []);
  return { pessoas, agentes };
}

function DeQuem({ m, nomes }: { m: Memoria; nomes: ReturnType<typeof useNomes> }) {
  let dono = "";
  if (m.escopo === "area") dono = m.area ?? "";
  if (m.escopo === "pessoa") dono = nomes.pessoas.find((p) => p.id === m.pessoaId)?.nome ?? "";
  if (m.escopo === "agente") dono = nomes.agentes.find((a) => a.id === m.agenteId)?.nome ?? "";
  return (
    <span className="rounded-full border border-linha px-2 py-0.5 text-xs">
      {NOMES_DOS_ESCOPOS[m.escopo]}
      {dono ? `: ${dono}` : ""}
      {m.escopo === "contato" && m.contatoId && (
        <>
          {": "}
          <a className="underline" href={`/contatos/${m.contatoId}`}>
            ver contato
          </a>
        </>
      )}
    </span>
  );
}

function Marcas({ m }: { m: Memoria }) {
  const marcas: { texto: string; alerta?: boolean }[] = [];
  if (m.situacao !== "ativa") marcas.push({ texto: NOMES_DAS_SITUACOES[m.situacao], alerta: true });
  if (m.naoVerificada) marcas.push({ texto: "Disse o cliente (não verificado)" });
  if (m.naoConferida) marcas.push({ texto: "Ainda não conferida" });
  if (m.vencida) marcas.push({ texto: "Vencida", alerta: true });
  if (m.revisar) marcas.push({ texto: "Revisar (mais de 12 meses)", alerta: true });
  if (m.validaAte && !m.vencida)
    marcas.push({ texto: `Vale até ${new Date(`${m.validaAte}T12:00`).toLocaleDateString("pt-BR")}` });
  return (
    <>
      {marcas.map((x) => (
        <span
          key={x.texto}
          className={cn(
            "rounded-full px-2 py-0.5 text-xs",
            x.alerta ? "bg-alerta/10 text-alerta-texto" : "bg-suave text-texto-2",
          )}
        >
          {x.texto}
        </span>
      ))}
    </>
  );
}

/** Agentes › Memória. `aberta`: a memória que o aviso mandou abrir. */
export function MemoriaDosAgentes({
  euId,
  aberta,
  ehAdministrador = false,
}: {
  euId: string;
  aberta?: string;
  ehAdministrador?: boolean;
}) {
  const nomes = useNomes();
  const [memorias, setMemorias] = useState<Memoria[] | null>(null);
  const [pendentes, setPendentes] = useState<Memoria[]>([]);
  const [destaque, setDestaque] = useState<Memoria | null>(null);
  const [texto, setTexto] = useState("");
  const [escopo, setEscopo] = useState<EscopoDaMemoria | "">("");
  const [situacao, setSituacao] = useState<SituacaoDaMemoria | "">("");
  const [soDoCliente, setSoDoCliente] = useState(false);
  const [revisar, setRevisar] = useState(false);
  const [nova, setNova] = useState(false);
  const [mensagem, setMensagem] = useState<Mensagem>(null);

  const carregar = useCallback(async () => {
    const q = new URLSearchParams();
    if (texto.trim()) q.set("texto", texto.trim());
    if (escopo) q.set("escopo", escopo);
    if (situacao) q.set("situacao", situacao);
    if (soDoCliente) q.set("naoVerificadas", "1");
    if (revisar) q.set("revisar", "1");
    const [lista, espera] = await Promise.all([
      pedir<{ memorias: Memoria[] }>("GET", `/memorias?${q}`),
      pedir<{ memorias: Memoria[] }>("GET", "/memorias?situacao=aguardando_aprovacao"),
    ]);
    setMemorias(
      (lista.dados?.memorias ?? []).filter((m) => m.situacao !== "aguardando_aprovacao" || !!situacao),
    );
    setPendentes(espera.dados?.memorias ?? []);
  }, [texto, escopo, situacao, soDoCliente, revisar]);
  useEffect(() => {
    const t = setTimeout(() => void carregar(), 250);
    return () => clearTimeout(t);
  }, [carregar]);
  useEffect(() => {
    if (!aberta) return;
    void pedir<{ memoria: Memoria }>("GET", `/memorias/${aberta}`).then((r) =>
      setDestaque(r.dados?.memoria ?? null),
    );
  }, [aberta]);

  const depois = (m: Mensagem) => {
    setMensagem(m);
    void carregar();
    if (aberta)
      void pedir<{ memoria: Memoria }>("GET", `/memorias/${aberta}`).then((r) =>
        setDestaque(r.dados?.memoria ?? null),
      );
  };

  return (
    <main className="mx-auto grid max-w-3xl gap-4 px-4 py-5 md:py-8">
      <a href="/agentes" className="flex items-center gap-1 text-sm text-texto-2 hover:underline">
        <ArrowLeft className="size-4" /> Agentes
      </a>
      <header className="grid gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Memória dos agentes</h1>
        <p className="text-texto-2">
          O que os agentes lembram de uma tarefa para a outra: preferências da equipe, regras da empresa e de
          cada área, e o que os clientes contaram. CPF, cartão e senha nunca ficam guardados. Você vê sempre o
          que os agentes lembram sobre você, e pode corrigir ou apagar.
        </p>
      </header>
      {mensagem && <Aviso {...mensagem} />}

      {destaque && (
        <section aria-label="Memória aberta" className="grid gap-2">
          <h2 className="text-lg font-semibold">Memória aberta</h2>
          <CartaoDaMemoria m={destaque} nomes={nomes} euId={euId} aoMudar={depois} aberto />
        </section>
      )}

      {pendentes.length > 0 && (
        <section aria-label="Esperando aprovação" className="grid gap-2">
          <h2 className="text-lg font-semibold">Esperando aprovação ({pendentes.length})</h2>
          <p className="text-sm text-texto-2">
            Até alguém decidir, os agentes seguem sem estas memórias. O pedido não vence.
          </p>
          <ul className="grid gap-2">
            {pendentes.map((m) => (
              <li key={m.id}>
                <CartaoDaMemoria m={m} nomes={nomes} euId={euId} aoMudar={depois} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <AchadosDaMemoria ehAdministrador={ehAdministrador} />

      {!nova && (
        <div>
          <Button onClick={() => setNova(true)}>Nova memória</Button>
        </div>
      )}
      {nova && (
        <NovaMemoria
          euId={euId}
          agentes={nomes.agentes}
          aoTerminar={(m) => {
            setNova(false);
            if (m) depois(m);
          }}
        />
      )}

      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-48 flex-1">
          <Campo
            id="memoria-busca"
            rotulo="Procurar"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
        </div>
        <label className="grid gap-1.5 text-sm font-medium">
          De quem
          <select
            value={escopo}
            onChange={(e) => setEscopo(e.target.value as EscopoDaMemoria | "")}
            className="h-10 rounded-md border border-linha bg-cartao px-2 font-normal"
          >
            <option value="">Todas</option>
            {(Object.keys(NOMES_DOS_ESCOPOS) as EscopoDaMemoria[]).map((e) => (
              <option key={e} value={e}>
                {NOMES_DOS_ESCOPOS[e]}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          Situação
          <select
            value={situacao}
            onChange={(e) => setSituacao(e.target.value as SituacaoDaMemoria | "")}
            className="h-10 rounded-md border border-linha bg-cartao px-2 font-normal"
          >
            <option value="">Valendo e conferindo</option>
            <option value="ativa">Ativas</option>
            <option value="conferindo">Conferindo</option>
            <option value="recusada">Recusadas</option>
            <option value="apagada">Apagadas (dá para desfazer em 30 dias)</option>
          </select>
        </label>
      </div>
      <div className="flex flex-wrap gap-x-5">
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={soDoCliente} onChange={(e) => setSoDoCliente(e.target.checked)} />
          Só o que os clientes contaram
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={revisar} onChange={(e) => setRevisar(e.target.checked)} />
          Só as para revisar
        </label>
      </div>

      {memorias && memorias.length === 0 && (
        <Card>
          <p className="text-sm text-texto-2">Nenhuma memória por aqui.</p>
        </Card>
      )}
      <ul className="grid gap-2">
        {(memorias ?? []).map((m) => (
          <li key={m.id}>
            <CartaoDaMemoria m={m} nomes={nomes} euId={euId} aoMudar={depois} />
          </li>
        ))}
      </ul>
    </main>
  );
}

function CartaoDaMemoria({
  m,
  nomes,
  euId,
  aoMudar,
  aberto = false,
}: {
  m: Memoria;
  nomes: ReturnType<typeof useNomes>;
  euId: string;
  aoMudar: (m: Mensagem) => void;
  aberto?: boolean;
}) {
  const [editando, setEditando] = useState(false);
  const [aprovando, setAprovando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [versoes, setVersoes] = useState<{ texto: string; mudadaEm: string }[] | null>(null);
  const autor = m.autor.agenteId
    ? nomes.agentes.find((a) => a.id === m.autor.agenteId)?.nome
    : nomes.pessoas.find((p) => p.id === m.autor.pessoaId)?.nome;
  const pediu =
    m.autor.agenteId && m.autor.pedidaPor
      ? nomes.pessoas.find((p) => p.id === m.autor.pedidaPor)?.nome
      : null;

  useEffect(() => {
    if (!aberto) return;
    void pedir<{ versoes: { texto: string; mudadaEm: string }[] }>("GET", `/memorias/${m.id}`).then((r) =>
      setVersoes(r.dados?.versoes ?? []),
    );
  }, [aberto, m.id]);

  async function fazer(metodo: "POST" | "DELETE", caminho: string, corpo: unknown, ok: string) {
    setErro(null);
    const r = await pedir(metodo, caminho, corpo);
    if (!r.ok) return setErro(r.mensagem ?? "Não deu certo. Tente de novo.");
    setEditando(false);
    setAprovando(false);
    aoMudar({ tipo: "ok", texto: ok });
  }

  function guardar(e: React.FormEvent<HTMLFormElement>, aprovar: boolean) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const texto = String(f.get("texto")).trim();
    if (aprovar)
      return void fazer(
        "POST",
        `/memorias/${m.id}/decisao`,
        { decisao: "aprovar", texto },
        "Memória aprovada.",
      );
    const validaAte = String(f.get("validaAte") ?? "");
    void fazer(
      "POST",
      `/memorias/${m.id}`,
      { texto, validaAte: validaAte || null },
      "Memória corrigida. Ela passa de novo pela conferência.",
    );
  }

  const pendente = m.situacao === "aguardando_aprovacao";
  const apagada = m.situacao === "apagada";
  return (
    <Card className="gap-2">
      <p className="whitespace-pre-wrap break-words">{m.texto}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <DeQuem m={m} nomes={nomes} />
        <Marcas m={m} />
      </div>
      <p className="text-xs text-texto-2">
        {autor ? `Gravada por ${autor}` : "Gravada"}
        {pediu ? ` a pedido de ${pediu}` : ""}
        {m.autor.pessoaId === euId && !m.autor.agenteId ? " (você)" : ""} em {dataCurta(m.criadaEm)}
        {m.atualizadaEm !== m.criadaEm ? ` · mudou em ${dataCurta(m.atualizadaEm)}` : ""}
      </p>
      {pendente && m.motivoDaAprovacao && (
        <p className="text-sm">
          Precisa de aprovação porque {MOTIVOS[m.motivoDaAprovacao] ?? "pede conferência"}.
        </p>
      )}
      {m.situacao === "recusada" && m.motivoDaRecusa && (
        <p className="text-sm text-texto-2">Recusada: {m.motivoDaRecusa}.</p>
      )}
      {erro && <Aviso tipo="erro" texto={erro} />}
      {(editando || aprovando) && (
        <form className="grid gap-2" onSubmit={(e) => guardar(e, aprovando)}>
          <label htmlFor={`memoria-texto-${m.id}`} className="text-sm font-medium">
            Texto
          </label>
          <textarea
            id={`memoria-texto-${m.id}`}
            name="texto"
            defaultValue={m.texto}
            required
            maxLength={CARACTERES_MAXIMOS_DA_MEMORIA}
            rows={3}
            className="rounded-md border border-linha bg-cartao p-2 text-sm"
          />
          {editando && (
            <Campo
              id={`memoria-validade-${m.id}`}
              name="validaAte"
              type="date"
              rotulo="Vale até (opcional)"
              defaultValue={m.validaAte ?? ""}
            />
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="pequeno">
              {aprovando ? "Aprovar com este texto" : "Guardar"}
            </Button>
            <Button
              type="button"
              size="pequeno"
              variant="fantasma"
              onClick={() => {
                setEditando(false);
                setAprovando(false);
              }}
            >
              Cancelar
            </Button>
          </div>
        </form>
      )}
      {!editando && !aprovando && (
        <div className="flex flex-wrap gap-2">
          {pendente && (
            <>
              <Button
                size="pequeno"
                onClick={() =>
                  void fazer("POST", `/memorias/${m.id}/decisao`, { decisao: "aprovar" }, "Memória aprovada.")
                }
              >
                Aprovar
              </Button>
              <Button size="pequeno" variant="contorno" onClick={() => setAprovando(true)}>
                Corrigir e aprovar
              </Button>
              <Button
                size="pequeno"
                variant="contorno"
                onClick={() =>
                  void fazer("POST", `/memorias/${m.id}/decisao`, { decisao: "recusar" }, "Memória recusada.")
                }
              >
                Recusar
              </Button>
            </>
          )}
          {!pendente && !apagada && m.situacao !== "recusada" && (
            <Button size="pequeno" variant="contorno" onClick={() => setEditando(true)}>
              Corrigir
            </Button>
          )}
          {!apagada && (
            <Button
              size="pequeno"
              variant="fantasma"
              onClick={() =>
                void fazer(
                  "DELETE",
                  `/memorias/${m.id}`,
                  undefined,
                  "Memória apagada. Ela sai das próximas tarefas na hora; dá para desfazer em até 30 dias.",
                )
              }
            >
              Apagar
            </Button>
          )}
          {(apagada || (versoes && versoes.length > 0)) && (
            <Button
              size="pequeno"
              variant="fantasma"
              onClick={() =>
                void fazer(
                  "POST",
                  `/memorias/${m.id}/desfazer`,
                  undefined,
                  apagada
                    ? "Memória de volta. Ela passa de novo pela conferência."
                    : "Voltou o texto anterior.",
                )
              }
            >
              {apagada ? "Desfazer o apagar" : "Voltar o texto anterior"}
            </Button>
          )}
        </div>
      )}
      {versoes && versoes.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-texto-2">Textos anteriores ({versoes.length})</summary>
          <ul className="mt-1 grid gap-1">
            {versoes.map((v) => (
              <li key={v.mudadaEm} className="text-texto-2">
                {dataCurta(v.mudadaEm)}: {v.texto}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  );
}

function NovaMemoria({
  euId,
  agentes,
  aoTerminar,
}: {
  euId: string;
  agentes: { id: string; nome: string }[];
  aoTerminar: (m: Mensagem) => void;
}) {
  const [escopo, setEscopo] = useState<"pessoa" | "empresa" | "area" | "agente">("pessoa");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function guardar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const validaAte = String(f.get("validaAte") ?? "");
    const corpo: Record<string, unknown> = {
      texto: String(f.get("texto")).trim(),
      escopo,
      ...(validaAte ? { validaAte } : {}),
      ...(escopo === "pessoa" ? { pessoaId: euId } : {}),
      ...(escopo === "area" ? { area: String(f.get("area")).trim().toLowerCase() } : {}),
      ...(escopo === "agente" ? { agenteId: String(f.get("agente")) } : {}),
    };
    setEnviando(true);
    const r = await pedir<{ memoria: Memoria; removidos: string[] }>("POST", "/memorias", corpo);
    setEnviando(false);
    if (!r.ok) return setErro(r.mensagem ?? "Confira os campos e tente de novo.");
    const espera = r.dados?.memoria.situacao === "aguardando_aprovacao";
    const tirou = (r.dados?.removidos.length ?? 0) > 0;
    aoTerminar({
      tipo: "ok",
      texto: espera
        ? "Guardada. Ela só vale depois que o gestor da área ou um administrador aprovar."
        : tirou
          ? "Guardada, sem os dados sensíveis (eles nunca ficam na memória)."
          : "Guardada. Os agentes já usam nas próximas tarefas.",
    });
  }

  return (
    <Card className="gap-3">
      <CardTitulo>Nova memória</CardTitulo>
      <CardDescricao>
        Uma frase por memória, como "Prefiro receber os relatórios às sextas" ou "Reunião com cliente é sempre
        por vídeo". O que fala de dinheiro ou de promessa ao cliente espera a aprovação do gestor da área ou
        de um administrador.
      </CardDescricao>
      {erro && <Aviso tipo="erro" texto={erro} />}
      <form className="grid gap-3" onSubmit={(e) => void guardar(e)}>
        <label className="grid gap-1.5 text-sm font-medium">
          Vale para
          <select
            value={escopo}
            onChange={(e) => setEscopo(e.target.value as typeof escopo)}
            className="h-10 rounded-md border border-linha bg-cartao px-2 font-normal"
          >
            <option value="pessoa">Só para mim (minha preferência)</option>
            <option value="empresa">A empresa toda</option>
            <option value="area">Uma área</option>
            <option value="agente">Um agente</option>
          </select>
        </label>
        {escopo === "area" && (
          <Campo id="memoria-area" name="area" rotulo="Área (ex.: comercial)" required maxLength={40} />
        )}
        {escopo === "agente" && (
          <label className="grid gap-1.5 text-sm font-medium">
            Agente
            <select
              name="agente"
              required
              className="h-10 rounded-md border border-linha bg-cartao px-2 font-normal"
            >
              {agentes.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nome}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="grid gap-1.5">
          <label htmlFor="memoria-nova-texto" className="text-sm font-medium">
            O que lembrar
          </label>
          <textarea
            id="memoria-nova-texto"
            name="texto"
            required
            maxLength={CARACTERES_MAXIMOS_DA_MEMORIA}
            rows={3}
            className="rounded-md border border-linha bg-cartao p-2 text-sm"
          />
        </div>
        <Campo id="memoria-nova-validade" name="validaAte" type="date" rotulo="Vale até (opcional)" />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={enviando}>
            Guardar
          </Button>
          <Button type="button" variant="fantasma" onClick={() => aoTerminar(null)}>
            Cancelar
          </Button>
        </div>
      </form>
    </Card>
  );
}
