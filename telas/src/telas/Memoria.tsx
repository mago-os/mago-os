/**
 * Memória (M12-01, decisões 0120 e 0151): a memória é do sistema, e os agentes a usam. Uma aba para cada memória
 * (empresa, áreas, contatos, pessoas e agentes), com busca, gravar, corrigir, apagar e desfazer (30 dias), e a primeira,
 * "Para revisar", com o que pede uma decisão. Cada pessoa vê sempre as memórias sobre ela e as dos agentes de que é
 * responsável; o gestor, as das áreas dele; o administrador, todas. O alcance vem da API.
 */
import {
  CARACTERES_MAXIMOS_DA_MEMORIA,
  type EscopoDaMemoria,
  type Memoria as MemoriaGuardada,
  type SituacaoDaMemoria,
} from "@mago-os/contratos";
import { useCallback, useEffect, useState } from "react";
import { listarAgentes } from "@/agentes";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { cn } from "@/lib/utils";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { AchadosDaMemoria } from "./AchadosDaMemoria";
import { MemoriaDosContatos } from "./MemoriaDosContatos";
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

function DeQuem({ m, nomes }: { m: MemoriaGuardada; nomes: ReturnType<typeof useNomes> }) {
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

function Marcas({ m }: { m: MemoriaGuardada }) {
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

const ABAS = [
  { id: "revisar", nome: "Para revisar" },
  { id: "empresa", nome: "Empresa" },
  { id: "areas", nome: "Áreas" },
  { id: "contatos", nome: "Contatos" },
  { id: "pessoas", nome: "Pessoas" },
  { id: "agentes", nome: "Agentes" },
] as const;
type Aba = (typeof ABAS)[number]["id"];

/** As abas que mostram memórias, com o escopo e a explicação de cada uma. */
const DAS_ABAS: Record<Exclude<Aba, "revisar" | "contatos">, { escopo: EscopoDaMemoria; sobre: string }> = {
  empresa: { escopo: "empresa", sobre: "Regras e informações que valem para a empresa toda." },
  areas: { escopo: "area", sobre: "O que vale só para uma área, como o comercial ou o financeiro." },
  pessoas: {
    escopo: "pessoa",
    sobre:
      "As preferências de cada pessoa da equipe. Você vê sempre o que está guardado sobre você, e pode corrigir ou apagar.",
  },
  agentes: { escopo: "agente", sobre: "O que cada agente aprendeu para o trabalho dele." },
};

/** Memória (decisão 0151). `aberta`: a memória que o aviso mandou abrir. */
export function Memoria({
  euId,
  aberta,
  ehAdministrador = false,
  veContatos,
  editaContatos,
}: {
  euId: string;
  aberta?: string;
  ehAdministrador?: boolean;
  veContatos: boolean;
  editaContatos: boolean;
}) {
  const nomes = useNomes();
  const abas = ABAS.filter((a) => a.id !== "contatos" || veContatos);
  const [pedida, setAba] = useState(() => new URLSearchParams(window.location.search).get("aba"));
  // As permissões chegam depois da tela: a aba do endereço vale assim que ela existir para a pessoa.
  const aba: Aba = abas.find((a) => a.id === pedida)?.id ?? "revisar";
  const [destaque, setDestaque] = useState<MemoriaGuardada | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  // Muda a cada mudança feita: as listas da aba leem de novo.
  const [versao, setVersao] = useState(0);

  const lerAberta = useCallback(() => {
    if (!aberta) return;
    void pedir<{ memoria: MemoriaGuardada }>("GET", `/memorias/${aberta}`).then((r) =>
      setDestaque(r.dados?.memoria ?? null),
    );
  }, [aberta]);
  useEffect(lerAberta, [lerAberta]);

  function trocarDeAba(nova: Aba) {
    setAba(nova);
    setMensagem(null);
    const url = new URL(window.location.href);
    if (nova === "revisar") url.searchParams.delete("aba");
    else url.searchParams.set("aba", nova);
    window.history.replaceState(window.history.state, "", url);
  }
  const depois = (m: Mensagem) => {
    setMensagem(m);
    setVersao((v) => v + 1);
    lerAberta();
  };

  return (
    <main className="mx-auto grid max-w-3xl gap-4 px-4 py-5 md:py-8">
      <header className="grid gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Memória da empresa</h1>
        <p className="text-texto-2">
          O que o Mago OS sabe da empresa, das áreas, dos contatos, da equipe e dos agentes. Os agentes usam
          essa memória no trabalho. CPF, cartão e senha nunca ficam guardados.
        </p>
      </header>

      {destaque && (
        <section aria-label="Memória aberta" className="grid gap-2">
          <h2 className="text-lg font-semibold">Memória aberta</h2>
          <CartaoDaMemoria m={destaque} nomes={nomes} euId={euId} aoMudar={depois} aberto />
        </section>
      )}

      <div
        className="-mx-4 flex gap-1 overflow-x-auto border-b border-linha px-4"
        role="tablist"
        aria-label="As memórias"
      >
        {abas.map((a) => (
          <button
            key={a.id}
            type="button"
            role="tab"
            id={`aba-${a.id}`}
            aria-selected={aba === a.id}
            aria-controls="painel-da-memoria"
            onClick={() => trocarDeAba(a.id)}
            className={cn(
              "-mb-px shrink-0 border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap",
              aba === a.id ? "border-tinta text-tinta" : "border-transparent text-texto-2 hover:text-tinta",
            )}
          >
            {a.nome}
          </button>
        ))}
      </div>
      <div className="grid gap-4" id="painel-da-memoria" role="tabpanel" aria-labelledby={`aba-${aba}`}>
        {mensagem && <Aviso {...mensagem} />}
        {aba === "revisar" ? (
          <ParaRevisar
            versao={versao}
            nomes={nomes}
            euId={euId}
            aoMudar={depois}
            ehAdministrador={ehAdministrador}
          />
        ) : aba === "contatos" ? (
          <>
            <MemoriaDosContatos podeEditar={editaContatos} />
            <MemoriasDosContatos versao={versao} nomes={nomes} euId={euId} aoMudar={depois} />
          </>
        ) : (
          <ListaDaAba
            key={aba}
            aba={aba}
            versao={versao}
            nomes={nomes}
            euId={euId}
            ehAdministrador={ehAdministrador}
            aoMudar={depois}
          />
        )}
      </div>
    </main>
  );
}

interface DaLista {
  versao: number;
  nomes: ReturnType<typeof useNomes>;
  euId: string;
  aoMudar: (m: Mensagem) => void;
}

/** As memórias de uma consulta; leem de novo quando a consulta ou a versão muda. Nulo: ainda carregando. */
function useMemorias(consulta: string, versao: number): MemoriaGuardada[] | null {
  const [memorias, setMemorias] = useState<MemoriaGuardada[] | null>(null);
  useEffect(() => {
    let vale = true;
    const t = setTimeout(() => {
      void pedir<{ memorias: MemoriaGuardada[] }>("GET", `/memorias?${consulta}`).then((r) => {
        if (vale) setMemorias(r.dados?.memorias ?? []);
      });
    }, 250);
    return () => {
      vale = false;
      clearTimeout(t);
    };
  }, [consulta, versao]);
  return memorias;
}

function Cartoes({
  memorias,
  nomes,
  euId,
  aoMudar,
}: { memorias: MemoriaGuardada[] } & Omit<DaLista, "versao">) {
  return (
    <ul className="grid gap-2">
      {memorias.map((m) => (
        <li key={m.id}>
          <CartaoDaMemoria m={m} nomes={nomes} euId={euId} aoMudar={aoMudar} />
        </li>
      ))}
    </ul>
  );
}

/** O que pede uma decisão: as que esperam aprovação, os achados da madrugada e as antigas. */
function ParaRevisar({ versao, ehAdministrador, ...resto }: DaLista & { ehAdministrador: boolean }) {
  const pendentes = useMemorias("situacao=aguardando_aprovacao", versao);
  const antigas = useMemorias("revisar=1", versao)?.filter((m) => m.situacao !== "aguardando_aprovacao");
  return (
    <>
      {pendentes && pendentes.length > 0 && (
        <section aria-label="Esperando aprovação" className="grid gap-2">
          <h2 className="text-lg font-semibold">Esperando aprovação ({pendentes.length})</h2>
          <p className="text-sm text-texto-2">
            Até alguém decidir, os agentes seguem sem estas memórias. O pedido não vence.
          </p>
          <Cartoes memorias={pendentes} {...resto} />
        </section>
      )}
      <AchadosDaMemoria ehAdministrador={ehAdministrador} />
      {antigas && antigas.length > 0 && (
        <section aria-label="Há mais de 12 meses sem mudar" className="grid gap-2">
          <h2 className="text-lg font-semibold">Há mais de 12 meses sem mudar ({antigas.length})</h2>
          <p className="text-sm text-texto-2">Confira se ainda valem. Corrija ou apague o que mudou.</p>
          <Cartoes memorias={antigas} {...resto} />
        </section>
      )}
      {pendentes?.length === 0 && antigas?.length === 0 && (
        <p className="text-sm text-texto-2">Nenhuma memória espera a sua decisão.</p>
      )}
    </>
  );
}

/** As memórias que um agente guardou sobre um contato, fora dos fatos da ficha (aparecem só se houver). */
function MemoriasDosContatos({ versao, ...resto }: DaLista) {
  const memorias = useMemorias("escopo=contato", versao);
  if (!memorias || memorias.length === 0) return null;
  return (
    <section aria-label="Anotações dos agentes" className="grid gap-2">
      <h2 className="text-lg font-semibold">Anotações dos agentes sobre contatos</h2>
      <Cartoes memorias={memorias} {...resto} />
    </section>
  );
}

function ListaDaAba({
  aba,
  versao,
  ehAdministrador,
  ...resto
}: DaLista & { aba: keyof typeof DAS_ABAS; ehAdministrador: boolean }) {
  const { escopo, sobre } = DAS_ABAS[aba];
  const [texto, setTexto] = useState("");
  const [situacao, setSituacao] = useState<SituacaoDaMemoria | "">("");
  const [deQuem, setDeQuem] = useState("");
  const [nova, setNova] = useState(false);
  const donos = escopo === "pessoa" ? resto.nomes.pessoas : escopo === "agente" ? resto.nomes.agentes : [];
  const q = new URLSearchParams({ escopo });
  if (texto.trim()) q.set("texto", texto.trim());
  if (situacao) q.set("situacao", situacao);
  if (deQuem) q.set(escopo === "pessoa" ? "pessoaId" : "agenteId", deQuem);
  const memorias = useMemorias(q.toString(), versao);

  return (
    <>
      <p className="text-sm text-texto-2">{sobre}</p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-48 flex-1">
          <Campo
            id="memoria-busca"
            rotulo="Procurar"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
        </div>
        {donos.length > 1 && (
          <label className="grid gap-1.5 text-sm font-medium">
            De quem
            <select
              value={deQuem}
              onChange={(e) => setDeQuem(e.target.value)}
              className="h-10 max-w-48 rounded-md border border-linha bg-cartao px-2 font-normal"
            >
              <option value="">Todos</option>
              {donos.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nome}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="grid gap-1.5 text-sm font-medium">
          Situação
          <select
            value={situacao}
            onChange={(e) => setSituacao(e.target.value as SituacaoDaMemoria | "")}
            className="h-10 max-w-full rounded-md border border-linha bg-cartao px-2 font-normal"
          >
            <option value="">Em uso ou esperando aprovação</option>
            <option value="ativa">Ativas</option>
            <option value="conferindo">Conferindo</option>
            <option value="aguardando_aprovacao">Esperando aprovação</option>
            <option value="recusada">Recusadas</option>
            <option value="apagada">Apagadas (dá para desfazer em 30 dias)</option>
          </select>
        </label>
        {!nova && <Button onClick={() => setNova(true)}>Nova memória</Button>}
      </div>
      {nova && (
        <NovaMemoria
          escopo={escopo}
          euId={resto.euId}
          pessoas={ehAdministrador ? resto.nomes.pessoas : []}
          agentes={resto.nomes.agentes}
          aoTerminar={(m) => {
            setNova(false);
            if (m) resto.aoMudar(m);
          }}
        />
      )}
      {memorias?.length === 0 && (
        <Card>
          <p className="text-sm text-texto-2">
            {texto.trim() || situacao || deQuem
              ? "Nada encontrado com essa busca."
              : "Nenhuma memória por aqui."}
          </p>
        </Card>
      )}
      <Cartoes memorias={memorias ?? []} {...resto} />
    </>
  );
}

function CartaoDaMemoria({
  m,
  nomes,
  euId,
  aoMudar,
  aberto = false,
}: {
  m: MemoriaGuardada;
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
  escopo,
  euId,
  pessoas,
  agentes,
  aoTerminar,
}: {
  escopo: EscopoDaMemoria;
  euId: string;
  /** Para o administrador escolher de quem é a preferência; vazia, é a de quem grava. */
  pessoas: { id: string; nome: string }[];
  agentes: { id: string; nome: string }[];
  aoTerminar: (m: Mensagem) => void;
}) {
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
      ...(escopo === "pessoa" ? { pessoaId: String(f.get("pessoa") ?? euId) } : {}),
      ...(escopo === "area" ? { area: String(f.get("area")).trim().toLowerCase() } : {}),
      ...(escopo === "agente" ? { agenteId: String(f.get("agente")) } : {}),
    };
    setEnviando(true);
    const r = await pedir<{ memoria: MemoriaGuardada; removidos: string[] }>("POST", "/memorias", corpo);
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
        {escopo === "pessoa" && pessoas.length > 1 && (
          <label className="grid gap-1.5 text-sm font-medium">
            De quem é
            <select
              name="pessoa"
              defaultValue={euId}
              className="h-10 rounded-md border border-linha bg-cartao px-2 font-normal"
            >
              {pessoas.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id === euId ? `${p.nome} (você)` : p.nome}
                </option>
              ))}
            </select>
          </label>
        )}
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
