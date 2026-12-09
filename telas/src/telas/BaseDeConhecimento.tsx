/**
 * Base de conhecimento dos agentes (M9-14, decisão 0081): a biblioteca de documentos da empresa (escritos na tela ou
 * enviados em PDF, .txt ou .md), cada um com etiquetas. Todos veem; quem tem "criar" e "editar" (o administrador)
 * escreve, envia, troca e arquiva. Na página de cada agente interno, o cartão das etiquetas que ele consulta.
 */
import {
  CARACTERES_MAXIMOS_DO_DOCUMENTO,
  type ConhecimentoDoAgente,
  type DocumentoDaBase,
  type DocumentoDaBaseInteiro,
  type Etiqueta,
  TAMANHO_MAXIMO_DO_ARQUIVO_DA_BASE,
  TIPOS_DE_ARQUIVO_DA_BASE,
} from "@mago-os/contratos";
import { ArrowLeft } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { listarEtiquetas, pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

const NOMES_DOS_TIPOS: Record<string, string> = {
  "application/pdf": "PDF",
  "text/plain": "Texto",
  "text/markdown": "Markdown",
};

const tamanhoParaLer = (b: number) =>
  b >= 1_048_576
    ? `${(b / 1_048_576).toFixed(1).replace(".", ",")} MB`
    : `${Math.max(1, Math.round(b / 1024))} KB`;

function arquivoEmBase64(arquivo: File): Promise<string> {
  return new Promise((resolver, rejeitar) => {
    const leitor = new FileReader();
    leitor.onload = () => resolver(String(leitor.result).replace(/^data:[^,]*,/, ""));
    leitor.onerror = () => rejeitar(leitor.error);
    leitor.readAsDataURL(arquivo);
  });
}

/** O navegador às vezes não sabe o tipo do .md: vale a extensão. */
function tipoDoArquivo(arquivo: File): string {
  const nome = arquivo.name.toLowerCase();
  if (nome.endsWith(".md") || nome.endsWith(".markdown")) return "text/markdown";
  if (nome.endsWith(".txt")) return "text/plain";
  if (nome.endsWith(".pdf")) return "application/pdf";
  return arquivo.type;
}

function useEtiquetas() {
  const [etiquetas, setEtiquetas] = useState<Etiqueta[]>([]);
  useEffect(() => {
    void listarEtiquetas().then((r) => setEtiquetas(r.dados?.etiquetas ?? []));
  }, []);
  return etiquetas;
}

/** Escolha das etiquetas, uma caixa por etiqueta da empresa. */
function EscolhaDeEtiquetas({
  etiquetas,
  marcadas,
  aoMudar,
  rotulo,
}: {
  etiquetas: Etiqueta[];
  marcadas: string[];
  aoMudar: (ids: string[]) => void;
  rotulo: string;
}) {
  if (etiquetas.length === 0)
    return (
      <p className="text-sm text-texto-2">A empresa ainda não tem etiquetas. Crie em Tarefas e volte aqui.</p>
    );
  return (
    <fieldset className="grid gap-1.5">
      <legend className="mb-1 text-sm font-medium">{rotulo}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {etiquetas.map((e) => (
          <label key={e.id} className="flex min-h-9 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={marcadas.includes(e.id)}
              onChange={(ev) =>
                aoMudar(ev.target.checked ? [...marcadas, e.id] : marcadas.filter((x) => x !== e.id))
              }
            />
            <span className="inline-block size-2.5 rounded-full" style={{ background: e.cor }} />
            {e.nome}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function NomesDasEtiquetas({ ids, etiquetas }: { ids: string[]; etiquetas: Etiqueta[] }) {
  if (ids.length === 0)
    return <span className="text-xs text-alerta-texto">Sem etiqueta: nenhum agente lê</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {ids.map((id) => {
        const e = etiquetas.find((x) => x.id === id);
        return (
          <span key={id} className="rounded-full border border-linha px-2 py-0.5 text-xs">
            {e?.nome ?? "?"}
          </span>
        );
      })}
    </span>
  );
}

/** Agentes > Base de conhecimento. */
export function BaseDeConhecimento({ podeCriar, podeEditar }: { podeCriar: boolean; podeEditar: boolean }) {
  const etiquetas = useEtiquetas();
  const [documentos, setDocumentos] = useState<DocumentoDaBase[] | null>(null);
  const [texto, setTexto] = useState("");
  const [etiqueta, setEtiqueta] = useState("");
  const [todos, setTodos] = useState(false);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [novo, setNovo] = useState<"texto" | "arquivo" | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const q = new URLSearchParams();
    if (texto.trim()) q.set("texto", texto.trim());
    if (etiqueta) q.set("etiqueta", etiqueta);
    if (todos) q.set("todos", "1");
    const r = await pedir<{ documentos: DocumentoDaBase[] }>("GET", `/conhecimento?${q}`);
    setDocumentos(r.dados?.documentos ?? []);
  }, [texto, etiqueta, todos]);
  useEffect(() => {
    const t = setTimeout(() => void carregar(), 250);
    return () => clearTimeout(t);
  }, [carregar]);

  return (
    <main className="mx-auto grid max-w-3xl gap-4 px-4 py-5 md:py-8">
      <a href="/agentes" className="flex items-center gap-1 text-sm text-texto-2 hover:underline">
        <ArrowLeft className="size-4" /> Agentes
      </a>
      <header className="grid gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Base de conhecimento</h1>
        <p className="text-texto-2">
          Os documentos da empresa que os agentes consultam: política de trocas, perguntas frequentes,
          manuais, processos. Cada agente lê só os documentos com as etiquetas escolhidas na página dele, e
          cita de onde tirou a resposta.
        </p>
      </header>
      {mensagem && <Aviso {...mensagem} />}
      {podeCriar && !novo && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setNovo("texto")}>Escrever documento</Button>
          <Button variant="contorno" onClick={() => setNovo("arquivo")}>
            Enviar arquivo
          </Button>
        </div>
      )}
      {novo && (
        <NovoDocumento
          origem={novo}
          etiquetas={etiquetas}
          aoTerminar={(m) => {
            setNovo(null);
            if (m) {
              setMensagem(m);
              void carregar();
            }
          }}
        />
      )}
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-48 flex-1">
          <Campo
            id="base-busca"
            rotulo="Procurar pelo título"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
        </div>
        <label className="grid gap-1.5 text-sm font-medium">
          Etiqueta
          <select
            value={etiqueta}
            onChange={(e) => setEtiqueta(e.target.value)}
            className="h-10 rounded-md border border-linha bg-cartao px-2 font-normal"
          >
            <option value="">Todas</option>
            {etiquetas.map((e) => (
              <option key={e.id} value={e.id}>
                {e.nome}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={todos} onChange={(e) => setTodos(e.target.checked)} />
        Mostrar também os arquivados
      </label>
      {documentos && documentos.length === 0 && (
        <Card>
          <p className="text-sm text-texto-2">Nenhum documento por aqui.</p>
        </Card>
      )}
      <ul className="grid gap-2">
        {(documentos ?? []).map((d) => (
          <li key={d.id}>
            <Card className="gap-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <button
                  type="button"
                  className="text-left font-medium underline-offset-2 hover:underline"
                  onClick={() => setAberto(aberto === d.id ? null : d.id)}
                >
                  {d.titulo}
                </button>
                <span className="text-xs text-texto-2">
                  {d.arquivo
                    ? `${NOMES_DOS_TIPOS[d.arquivo.tipo] ?? d.arquivo.tipo} · ${tamanhoParaLer(d.arquivo.tamanho)}${
                        d.arquivo.paginas ? ` · ${d.arquivo.paginas} pág.` : ""
                      }`
                    : "Escrito na tela"}
                  {` · ${d.caracteres.toLocaleString("pt-BR")} caracteres`}
                  {d.arquivado ? " · arquivado" : ""}
                </span>
              </div>
              <NomesDasEtiquetas ids={d.etiquetas} etiquetas={etiquetas} />
              {aberto === d.id && (
                <Documento
                  id={d.id}
                  etiquetas={etiquetas}
                  podeEditar={podeEditar}
                  aoMudar={(m) => {
                    setMensagem(m);
                    void carregar();
                  }}
                />
              )}
            </Card>
          </li>
        ))}
      </ul>
    </main>
  );
}

function NovoDocumento({
  origem,
  etiquetas,
  aoTerminar,
}: {
  origem: "texto" | "arquivo";
  etiquetas: Etiqueta[];
  aoTerminar: (m: Mensagem) => void;
}) {
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function guardar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const titulo = String(f.get("titulo")).trim();
    let corpo: Record<string, unknown>;
    if (origem === "arquivo") {
      const arquivo = f.get("arquivo");
      if (!(arquivo instanceof File) || arquivo.size === 0) return setErro("Escolha o arquivo.");
      const tipo = tipoDoArquivo(arquivo);
      if (!(TIPOS_DE_ARQUIVO_DA_BASE as readonly string[]).includes(tipo))
        return setErro("Use PDF, texto (.txt) ou Markdown (.md).");
      if (arquivo.size > TAMANHO_MAXIMO_DO_ARQUIVO_DA_BASE) return setErro("O arquivo pode ter até 25 MB.");
      setEnviando(true);
      try {
        corpo = {
          titulo,
          etiquetas: marcadas,
          arquivo: { nome: arquivo.name.slice(0, 200), tipo, base64: await arquivoEmBase64(arquivo) },
        };
      } catch {
        setEnviando(false);
        return setErro("Não deu para ler o arquivo. Escolha de novo.");
      }
    } else {
      corpo = { titulo, etiquetas: marcadas, texto: String(f.get("texto")) };
      setEnviando(true);
    }
    const r = await pedir("POST", "/conhecimento", corpo);
    setEnviando(false);
    if (!r.ok) return setErro(r.mensagem ?? "Confira os campos e tente de novo.");
    aoTerminar({ tipo: "ok", texto: "Documento guardado. Os agentes com essas etiquetas já consultam." });
  }

  return (
    <Card className="gap-3">
      <CardTitulo>{origem === "texto" ? "Escrever documento" : "Enviar arquivo"}</CardTitulo>
      {origem === "arquivo" && (
        <CardDescricao>
          PDF com texto, .txt ou .md, até 25 MB. PDF escaneado (só imagem) não serve: o agente não consegue
          ler.
        </CardDescricao>
      )}
      {erro && <Aviso tipo="erro" texto={erro} />}
      <form className="grid gap-3" onSubmit={(e) => void guardar(e)}>
        <Campo
          id="base-titulo"
          name="titulo"
          rotulo="Título (é o nome que o agente cita)"
          required
          maxLength={200}
        />
        {origem === "arquivo" ? (
          <div className="grid gap-1.5">
            <label htmlFor="base-arquivo" className="text-sm font-medium">
              Arquivo
            </label>
            <input id="base-arquivo" name="arquivo" type="file" accept=".pdf,.txt,.md,.markdown" required />
          </div>
        ) : (
          <div className="grid gap-1.5">
            <label htmlFor="base-texto" className="text-sm font-medium">
              Texto (use # para os títulos das seções)
            </label>
            <textarea
              id="base-texto"
              name="texto"
              required
              rows={10}
              maxLength={CARACTERES_MAXIMOS_DO_DOCUMENTO}
              placeholder={"# Trocas\n\nTrocamos em até 7 dias depois da entrega..."}
              className="rounded-md border border-linha bg-cartao p-3 font-mono text-sm"
            />
          </div>
        )}
        <EscolhaDeEtiquetas
          etiquetas={etiquetas}
          marcadas={marcadas}
          aoMudar={setMarcadas}
          rotulo="Etiquetas (quem lê)"
        />
        <div className="flex gap-2">
          <Button type="submit" disabled={enviando}>
            {enviando ? (origem === "arquivo" ? "Conferindo e lendo..." : "Guardando...") : "Guardar"}
          </Button>
          <Button type="button" variant="fantasma" onClick={() => aoTerminar(null)}>
            Cancelar
          </Button>
        </div>
      </form>
    </Card>
  );
}

function Documento({
  id,
  etiquetas,
  podeEditar,
  aoMudar,
}: {
  id: string;
  etiquetas: Etiqueta[];
  podeEditar: boolean;
  aoMudar: (m: Mensagem) => void;
}) {
  const [doc, setDoc] = useState<DocumentoDaBaseInteiro | null>(null);
  const [editando, setEditando] = useState(false);
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const carregar = useCallback(async () => {
    const r = await pedir<{ documento: DocumentoDaBaseInteiro }>("GET", `/conhecimento/${id}`);
    if (r.dados) {
      setDoc(r.dados.documento);
      setMarcadas(r.dados.documento.etiquetas);
    }
  }, [id]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  if (!doc) return <p className="text-sm text-texto-2">Abrindo...</p>;

  async function mudar(corpo: Record<string, unknown>, texto: string) {
    const r = await pedir("POST", `/conhecimento/${id}`, corpo);
    if (!r.ok) return setErro(r.mensagem ?? "Não deu para salvar.");
    setErro(null);
    setEditando(false);
    await carregar();
    aoMudar({ tipo: "ok", texto });
  }

  return (
    <div className="grid gap-3 border-t border-linha pt-3">
      {erro && <Aviso tipo="erro" texto={erro} />}
      {editando ? (
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void mudar(
              {
                titulo: String(f.get("titulo")).trim(),
                etiquetas: marcadas,
                ...(doc.origem === "texto" ? { texto: String(f.get("texto")) } : {}),
              },
              "Documento salvo.",
            );
          }}
        >
          <Campo
            id={`titulo-${id}`}
            name="titulo"
            rotulo="Título"
            defaultValue={doc.titulo}
            required
            maxLength={200}
          />
          {doc.origem === "texto" && (
            <textarea
              aria-label="Texto"
              name="texto"
              required
              rows={12}
              maxLength={CARACTERES_MAXIMOS_DO_DOCUMENTO}
              defaultValue={doc.texto}
              className="rounded-md border border-linha bg-cartao p-3 font-mono text-sm"
            />
          )}
          <EscolhaDeEtiquetas
            etiquetas={etiquetas}
            marcadas={marcadas}
            aoMudar={setMarcadas}
            rotulo="Etiquetas"
          />
          <div className="flex gap-2">
            <Button size="pequeno" type="submit">
              Salvar
            </Button>
            <Button size="pequeno" variant="fantasma" type="button" onClick={() => setEditando(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      ) : (
        <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-md bg-suave p-3 text-sm">
          {doc.texto}
        </pre>
      )}
      {!editando && (
        <div className="flex flex-wrap gap-2">
          {doc.arquivo && (
            <a
              href={`/api/conhecimento/${id}/arquivo`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center rounded-md border border-linha px-3 text-sm hover:bg-suave"
            >
              Abrir {doc.arquivo.nome}
            </a>
          )}
          {podeEditar && (
            <>
              <Button size="pequeno" variant="fantasma" onClick={() => setEditando(true)}>
                Editar
              </Button>
              <Button
                size="pequeno"
                variant="fantasma"
                onClick={() =>
                  void mudar(
                    { arquivado: !doc.arquivado },
                    doc.arquivado ? "Documento de volta." : "Documento arquivado: nenhum agente lê.",
                  )
                }
              >
                {doc.arquivado ? "Desarquivar" : "Arquivar"}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Na página do agente interno: as etiquetas que ele consulta na base. */
export function ConhecimentoNoAgente({ agenteId, podeEditar }: { agenteId: string; podeEditar: boolean }) {
  const etiquetas = useEtiquetas();
  const [atual, setAtual] = useState<ConhecimentoDoAgente | null>(null);
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const caminho = `/agentes/${encodeURIComponent(agenteId)}/conhecimento`;
  useEffect(() => {
    void pedir<{ conhecimento: ConhecimentoDoAgente }>("GET", caminho).then((r) => {
      if (r.dados) {
        setAtual(r.dados.conhecimento);
        setMarcadas(r.dados.conhecimento.etiquetas);
      }
    });
  }, [caminho]);
  if (!atual) return null;

  async function salvar() {
    const r = await pedir<{ conhecimento: ConhecimentoDoAgente }>("POST", caminho, { etiquetas: marcadas });
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu para salvar." });
    setAtual(r.dados.conhecimento);
    setMensagem({ tipo: "ok", texto: "Etiquetas salvas. Vale a partir da próxima conversa." });
  }

  const mudou = [...marcadas].sort().join() !== [...atual.etiquetas].sort().join();
  return (
    <Card className="gap-3">
      <CardTitulo>Base de conhecimento</CardTitulo>
      <CardDescricao>
        {atual.etiquetas.length === 0
          ? "Este agente ainda não consulta nenhum documento. Escolha as etiquetas que ele pode ler."
          : `Consulta ${atual.documentos === 1 ? "1 documento" : `${atual.documentos} documentos`} da `}
        {atual.etiquetas.length > 0 && (
          <a href="/agentes/conhecimento" className="underline">
            base de conhecimento
          </a>
        )}
        {atual.etiquetas.length > 0 && ", só os que têm uma destas etiquetas."}
      </CardDescricao>
      {mensagem && <Aviso {...mensagem} />}
      {podeEditar ? (
        <>
          <EscolhaDeEtiquetas
            etiquetas={etiquetas}
            marcadas={marcadas}
            aoMudar={setMarcadas}
            rotulo="Etiquetas que ele lê"
          />
          <Button
            size="pequeno"
            className="justify-self-start"
            disabled={!mudou}
            onClick={() => void salvar()}
          >
            Salvar etiquetas
          </Button>
        </>
      ) : (
        <NomesDasEtiquetas ids={atual.etiquetas} etiquetas={etiquetas} />
      )}
    </Card>
  );
}
