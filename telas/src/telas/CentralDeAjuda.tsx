/**
 * Atendimento › Central de ajuda (M11-06, decisão 0109): a página pública (endereço, título, boas-vindas, cor e o
 * destino do "não achei"), as categorias, os artigos e perguntas frequentes (com os mais lidos e os com mais "não
 * ajudou") e o editor do artigo, com as imagens e a prévia. Escrever rascunho é de quem cria chamados; publicar, tirar
 * do ar, apagar e configurar é de quem configura o atendimento. A API confere de novo.
 */
import {
  type ArtigoDeAjuda,
  type ArtigoDeAjudaNaLista,
  type CategoriaDaAjuda,
  type CategoriaDeChamado,
  type ConfiguracaoDaCentral,
  type Fila,
  NOMES_DOS_TIPOS_DE_ARTIGO,
  TAMANHO_MAXIMO_DA_IMAGEM,
  type TipoDeArtigo,
} from "@mago-os/contratos";
import { ArrowLeft, ExternalLink, ImagePlus, Plus, ThumbsDown, ThumbsUp } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TextoSimples } from "@/componentes/TextoSimples";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { lerTexto } from "@/lib/texto-simples";
import { irPara } from "@/navegacao";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;
const seletor = "h-11 min-w-0 max-w-full rounded-md border border-linha bg-cartao px-3 text-base";
const areaDeTexto =
  "min-h-28 w-full rounded-md border border-linha bg-cartao px-3 py-2 text-base outline-none focus-visible:border-tinta";

const leituras = (n: number) => (n === 1 ? "1 leitura" : `${n} leituras`);

/** O endereço da imagem do artigo para a equipe (a página pública tem o dela). */
const imagemDaEquipe = (id: string) => `/api/atendimento/central/imagens/${id}`;

function useCarregar<T>(caminho: string | null) {
  const [dados, setDados] = useState<T | null>(null);
  const carregar = useCallback(async () => {
    if (!caminho) return;
    const r = await pedir<T>("GET", caminho);
    setDados(r.dados ?? null);
  }, [caminho]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  return { dados, carregar };
}

/** Lê um arquivo como base64 (sem o começo "data:..."). */
function emBase64(arquivo: File): Promise<string> {
  return new Promise((resolver, rejeitar) => {
    const leitor = new FileReader();
    leitor.onload = () => resolver(String(leitor.result).replace(/^data:[^,]*,/, ""));
    leitor.onerror = () => rejeitar(leitor.error);
    leitor.readAsDataURL(arquivo);
  });
}

interface Permissoes {
  podeCriar: boolean;
  podeEditar: boolean;
  podeConfigurar: boolean;
}

export function CentralDeAjuda(p: Permissoes) {
  const central = useCarregar<{ configuracao: ConfiguracaoDaCentral; categorias: CategoriaDaAjuda[] }>(
    "/atendimento/central",
  );
  const artigos = useCarregar<{ artigos: ArtigoDeAjudaNaLista[] }>("/atendimento/central/artigos");
  const config = central.dados?.configuracao;
  return (
    <main className="mx-auto grid max-w-4xl gap-4 px-4 py-5 md:py-8">
      <a
        href="/atendimento/chamados"
        className="flex items-center gap-1 text-sm text-texto-2 hover:underline"
      >
        <ArrowLeft className="size-4" /> Chamados
      </a>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">Central de ajuda</h1>
        {config?.ligada && config.endereco && (
          <Button variant="contorno" asChild>
            <a href={`/ajuda/${config.endereco}`} target="_blank" rel="noreferrer">
              <ExternalLink />
              Ver a página pública
            </a>
          </Button>
        )}
      </div>
      <Artigos
        artigos={artigos.dados?.artigos ?? null}
        categorias={central.dados?.categorias ?? []}
        podeCriar={p.podeCriar}
      />
      <MaisLidos artigos={artigos.dados?.artigos ?? []} />
      {config && (
        <PaginaPublica
          configuracao={config}
          podeConfigurar={p.podeConfigurar}
          aoMudar={() => void central.carregar()}
        />
      )}
      <Categorias
        categorias={central.dados?.categorias ?? null}
        podeConfigurar={p.podeConfigurar}
        aoMudar={() => {
          void central.carregar();
          void artigos.carregar();
        }}
      />
    </main>
  );
}

const NOMES_DAS_SITUACOES = { rascunho: "Rascunho", publicado: "Publicado" } as const;

function Artigos({
  artigos,
  categorias,
  podeCriar,
}: {
  artigos: ArtigoDeAjudaNaLista[] | null;
  categorias: CategoriaDaAjuda[];
  podeCriar: boolean;
}) {
  const [situacao, setSituacao] = useState<"" | "rascunho" | "publicado">("");
  const [texto, setTexto] = useState("");
  const lista = (artigos ?? []).filter(
    (a) =>
      (!situacao || a.situacao === situacao) &&
      (!texto.trim() || a.titulo.toLowerCase().includes(texto.trim().toLowerCase())),
  );
  const rascunhos = (artigos ?? []).filter((a) => a.situacao === "rascunho").length;
  return (
    <Card className="gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitulo>Artigos e perguntas frequentes</CardTitulo>
        {podeCriar && (
          <div className="flex flex-wrap gap-2">
            <Button size="pequeno" asChild>
              <a href="/atendimento/central/artigos/novo">
                <Plus />
                Novo artigo
              </a>
            </Button>
            <Button size="pequeno" variant="contorno" asChild>
              <a href="/atendimento/central/artigos/novo?tipo=pergunta">
                <Plus />
                Nova pergunta
              </a>
            </Button>
          </div>
        )}
      </div>
      <CardDescricao>
        Só o publicado aparece na página pública e na busca dos agentes. O rascunho fica só com a equipe
        {rascunhos > 0 ? ` (${rascunhos} esperando revisão)` : ""}.
      </CardDescricao>
      <div className="flex flex-wrap gap-2">
        <input
          aria-label="Procurar pelo título"
          placeholder="Procurar pelo título"
          className={`${seletor} flex-1`}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
        />
        <select
          aria-label="Situação"
          className={seletor}
          value={situacao}
          onChange={(e) => setSituacao(e.target.value as typeof situacao)}
        >
          <option value="">Todos</option>
          <option value="rascunho">Rascunhos</option>
          <option value="publicado">Publicados</option>
        </select>
      </div>
      {artigos === null ? null : lista.length === 0 ? (
        <p className="text-sm text-texto-2">
          {artigos.length === 0 ? "Nenhum artigo ainda." : "Nenhum artigo com esse filtro."}
        </p>
      ) : (
        <ul className="grid">
          {lista.map((a) => (
            <li key={a.id} className="border-t border-linha first:border-t-0">
              <a
                href={`/atendimento/central/artigos/${a.id}`}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 hover:bg-suave"
              >
                <span className="min-w-0 flex-1 font-medium">{a.titulo}</span>
                <span
                  className={
                    a.situacao === "publicado"
                      ? "rounded-full bg-ok/10 px-2 py-0.5 text-xs text-ok-texto"
                      : "rounded-full bg-suave px-2 py-0.5 text-xs text-texto-2"
                  }
                >
                  {NOMES_DAS_SITUACOES[a.situacao]}
                </span>
                <span className="w-full text-xs text-texto-2 sm:w-auto">
                  {NOMES_DOS_TIPOS_DE_ARTIGO[a.tipo]}
                  {a.categoria ? ` · ${a.categoria.nome}` : ""}
                  {a.situacao === "publicado" ? ` · ${leituras(a.leituras)}` : ""}
                  {a.escritoPor?.tipo === "agente" ? ` · sugerido por ${a.escritoPor.nome}` : ""}
                  {a.sugeridoDoChamado ? ` (chamado #${a.sugeridoDoChamado.numero})` : ""}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {categorias.length === 0 && artigos && artigos.length > 0 && (
        <CardDescricao>Crie categorias abaixo para organizar os artigos na página pública.</CardDescricao>
      )}
    </Card>
  );
}

/** Os mais lidos e os com mais "não ajudou" (só os publicados). */
function MaisLidos({ artigos }: { artigos: ArtigoDeAjudaNaLista[] }) {
  const publicados = artigos.filter((a) => a.situacao === "publicado");
  const lidos = [...publicados].sort((a, b) => b.leituras - a.leituras).slice(0, 5);
  const naoAjudou = [...publicados]
    .filter((a) => a.naoAjudou > 0)
    .sort((a, b) => b.naoAjudou - a.naoAjudou)
    .slice(0, 5);
  if (publicados.length === 0) return null;
  const linha = (a: ArtigoDeAjudaNaLista, valor: string) => (
    <li key={a.id} className="flex items-center justify-between gap-2 text-sm">
      <a className="min-w-0 truncate hover:underline" href={`/atendimento/central/artigos/${a.id}`}>
        {a.titulo}
      </a>
      <span className="shrink-0 text-texto-2">{valor}</span>
    </li>
  );
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card className="gap-2">
        <CardTitulo>Mais lidos</CardTitulo>
        <ul className="grid gap-1.5">{lidos.map((a) => linha(a, leituras(a.leituras)))}</ul>
      </Card>
      <Card className="gap-2">
        <CardTitulo>Com mais "não ajudou"</CardTitulo>
        {naoAjudou.length === 0 ? (
          <p className="text-sm text-texto-2">Nenhum voto de "não ajudou" ainda.</p>
        ) : (
          <ul className="grid gap-1.5">
            {naoAjudou.map((a) => linha(a, `${a.naoAjudou} não · ${a.ajudou} sim`))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function PaginaPublica({
  configuracao,
  podeConfigurar,
  aoMudar,
}: {
  configuracao: ConfiguracaoDaCentral;
  podeConfigurar: boolean;
  aoMudar: () => void;
}) {
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const categorias = useCarregar<{ categorias: CategoriaDeChamado[] }>("/atendimento/categorias");
  const filas = useCarregar<{ filas: Fila[] }>("/atendimento/filas");

  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const r = await pedir("POST", "/atendimento/central", {
      endereco: String(f.get("endereco")).trim().toLowerCase(),
      titulo: String(f.get("titulo")).trim(),
      boasVindas: String(f.get("boasVindas")).trim() || null,
      cor: String(f.get("cor")).toLowerCase(),
      categoriaDoChamadoId: String(f.get("categoria")) || null,
      filaDoChamadoId: String(f.get("fila")) || null,
      ligada: f.get("ligada") === "on",
    });
    setMensagem(r.ok ? { tipo: "ok", texto: "Central salva." } : { tipo: "erro", texto: r.mensagem ?? "" });
    if (r.ok) aoMudar();
  }

  return (
    <Card className="gap-3">
      <CardTitulo>Página pública</CardTitulo>
      <CardDescricao>
        A página fica em {window.location.origin}/ajuda/
        <strong>{configuracao.endereco ?? "seu-endereco"}</strong>, com o logo da empresa e a cor escolhida. O
        "não achei, falar com a equipe" abre um chamado com a categoria e a fila abaixo.
      </CardDescricao>
      {mensagem && <Aviso {...mensagem} />}
      <form className="grid gap-3" onSubmit={(e) => void salvar(e)}>
        <fieldset disabled={!podeConfigurar} className="grid gap-3 sm:grid-cols-2">
          <Campo
            id="central-endereco"
            name="endereco"
            rotulo="Endereço"
            required
            minLength={3}
            maxLength={40}
            pattern="[a-z0-9][a-z0-9\-]{1,38}[a-z0-9]"
            title="Letras minúsculas, números e hífen"
            defaultValue={configuracao.endereco ?? ""}
          />
          <Campo
            id="central-titulo"
            name="titulo"
            rotulo="Título"
            required
            maxLength={80}
            defaultValue={configuracao.titulo}
          />
          <label className="grid gap-1.5 text-sm sm:col-span-2" htmlFor="central-boas-vindas">
            <span className="font-medium">Boas-vindas</span>
            <textarea
              id="central-boas-vindas"
              name="boasVindas"
              maxLength={300}
              className={areaDeTexto}
              defaultValue={configuracao.boasVindas ?? ""}
            />
          </label>
          <label className="grid gap-1.5 text-sm" htmlFor="central-cor">
            <span className="font-medium">Cor</span>
            <input
              id="central-cor"
              name="cor"
              type="color"
              className="h-11 w-20 rounded-md border border-linha bg-cartao"
              defaultValue={configuracao.cor}
            />
          </label>
          <label className="grid min-w-0 gap-1.5 text-sm" htmlFor="central-categoria">
            <span className="font-medium">Categoria do chamado do "não achei"</span>
            <select
              id="central-categoria"
              name="categoria"
              className={seletor}
              defaultValue={configuracao.categoriaDoChamadoId ?? ""}
              key={`c-${categorias.dados ? "ok" : "..."}`}
            >
              <option value="">Sem categoria</option>
              {(categorias.dados?.categorias ?? [])
                .filter((g) => g.ativa)
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.nome}
                  </option>
                ))}
            </select>
          </label>
          <label className="grid min-w-0 gap-1.5 text-sm" htmlFor="central-fila">
            <span className="font-medium">Fila do chamado do "não achei"</span>
            <select
              id="central-fila"
              name="fila"
              className={seletor}
              defaultValue={configuracao.filaDoChamadoId ?? ""}
              key={`f-${filas.dados ? "ok" : "..."}`}
            >
              <option value="">A da categoria (ou a padrão)</option>
              {(filas.dados?.filas ?? []).map((q) => (
                <option key={q.id} value={q.id}>
                  {q.nome}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" name="ligada" defaultChecked={configuracao.ligada} className="size-4" />
            Página no ar
          </label>
        </fieldset>
        {podeConfigurar && (
          <div>
            <Button type="submit">Salvar</Button>
          </div>
        )}
      </form>
    </Card>
  );
}

function Categorias({
  categorias,
  podeConfigurar,
  aoMudar,
}: {
  categorias: CategoriaDaAjuda[] | null;
  podeConfigurar: boolean;
  aoMudar: () => void;
}) {
  const [editando, setEditando] = useState<CategoriaDaAjuda | "nova" | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const atual = editando && editando !== "nova" ? editando : null;

  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const corpo = {
      nome: String(f.get("nome")).trim(),
      descricao: String(f.get("descricao")).trim() || null,
      ordem: Number(f.get("ordem")) || 0,
    };
    const r = await pedir(
      "POST",
      atual ? `/atendimento/central/categorias/${atual.id}` : "/atendimento/central/categorias",
      corpo,
    );
    if (r.ok) {
      setEditando(null);
      setMensagem({ tipo: "ok", texto: atual ? "Categoria salva." : "Categoria criada." });
      aoMudar();
    } else setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
  }
  async function apagar(c: CategoriaDaAjuda) {
    if (!window.confirm(`Apagar a categoria "${c.nome}"? Os artigos dela ficam sem categoria.`)) return;
    const r = await pedir("DELETE", `/atendimento/central/categorias/${c.id}`);
    setMensagem(
      r.ok ? { tipo: "ok", texto: "Categoria apagada." } : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    if (r.ok) {
      setEditando(null);
      aoMudar();
    }
  }

  return (
    <Card className="gap-3">
      <div className="flex items-center justify-between gap-2">
        <CardTitulo>Categorias da central</CardTitulo>
        {podeConfigurar && (
          <Button size="pequeno" variant="contorno" onClick={() => setEditando("nova")}>
            <Plus />
            Nova categoria
          </Button>
        )}
      </div>
      <CardDescricao>
        Os assuntos da página pública (ex.: Conta, Pagamentos, Entregas). A ordem menor aparece primeiro.
      </CardDescricao>
      {mensagem && <Aviso {...mensagem} />}
      {editando && (
        <form
          key={atual?.id ?? "nova"}
          className="grid gap-3 rounded-md border border-linha p-3"
          onSubmit={(e) => void salvar(e)}
        >
          <Campo
            id="ajuda-categoria-nome"
            name="nome"
            rotulo="Nome"
            required
            maxLength={80}
            defaultValue={atual?.nome ?? ""}
          />
          <Campo
            id="ajuda-categoria-descricao"
            name="descricao"
            rotulo="Descrição (opcional)"
            maxLength={200}
            defaultValue={atual?.descricao ?? ""}
          />
          <Campo
            id="ajuda-categoria-ordem"
            name="ordem"
            rotulo="Ordem"
            type="number"
            min={0}
            max={9999}
            defaultValue={atual?.ordem ?? 0}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit">{atual ? "Salvar" : "Criar"}</Button>
            <Button type="button" variant="contorno" onClick={() => setEditando(null)}>
              Cancelar
            </Button>
            {atual && (
              <Button type="button" variant="perigo" onClick={() => void apagar(atual)}>
                Apagar
              </Button>
            )}
          </div>
        </form>
      )}
      {categorias && categorias.length === 0 && (
        <p className="text-sm text-texto-2">Nenhuma categoria ainda.</p>
      )}
      <ul className="grid">
        {(categorias ?? []).map((c) => (
          <li key={c.id} className="flex items-center gap-2 border-t border-linha py-2 first:border-t-0">
            <span className="min-w-0 flex-1">
              <span className="font-medium">{c.nome}</span>
              {c.descricao && <span className="block text-xs text-texto-2">{c.descricao}</span>}
            </span>
            {podeConfigurar && (
              <Button size="pequeno" variant="fantasma" onClick={() => setEditando(c)}>
                Editar
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** O editor do artigo: o texto em Markdown simples, as imagens, a prévia e os botões de publicar. */
export function EditorDoArtigo({ id, ...p }: Permissoes & { id: string | null }) {
  const artigo = useCarregar<{ artigo: ArtigoDeAjuda }>(id ? `/atendimento/central/artigos/${id}` : null);
  const categorias = useCarregar<{ configuracao: ConfiguracaoDaCentral; categorias: CategoriaDaAjuda[] }>(
    "/atendimento/central",
  );
  const tipoInicial: TipoDeArtigo =
    new URLSearchParams(window.location.search).get("tipo") === "pergunta" ? "pergunta" : "artigo";
  const a = artigo.dados?.artigo ?? null;
  if (id && !a) return <main className="min-h-dvh" aria-busy="true" />;
  return (
    <Editor
      key={a?.id ?? "novo"}
      artigo={a}
      tipoInicial={tipoInicial}
      categorias={categorias.dados?.categorias ?? []}
      endereco={categorias.dados?.configuracao.ligada ? categorias.dados.configuracao.endereco : null}
      aoMudar={() => void artigo.carregar()}
      {...p}
    />
  );
}

function Editor({
  artigo,
  tipoInicial,
  categorias,
  endereco,
  aoMudar,
  podeCriar,
  podeEditar,
  podeConfigurar,
}: Permissoes & {
  artigo: ArtigoDeAjuda | null;
  tipoInicial: TipoDeArtigo;
  categorias: CategoriaDaAjuda[];
  endereco: string | null;
  aoMudar: () => void;
}) {
  const [titulo, setTitulo] = useState(artigo?.titulo ?? "");
  const [texto, setTexto] = useState(artigo?.texto ?? "");
  const [tipo, setTipo] = useState<TipoDeArtigo>(artigo?.tipo ?? tipoInicial);
  const [categoriaId, setCategoriaId] = useState(artigo?.categoria?.id ?? "");
  const [ordem, setOrdem] = useState(artigo?.ordem ?? 0);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [enviando, setEnviando] = useState(false);
  const campoDoTexto = useRef<HTMLTextAreaElement>(null);
  const blocos = useMemo(() => lerTexto(texto), [texto]);
  const publicado = artigo?.situacao === "publicado";
  // No ar, só quem publica muda (a API confere de novo).
  const podeMudar = artigo ? (publicado ? podeConfigurar : podeEditar) : podeCriar;

  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const corpo = {
      titulo: titulo.trim(),
      texto: texto.trim(),
      tipo,
      categoriaId: categoriaId || null,
      ordem,
    };
    const r = await pedir<{ artigo: ArtigoDeAjuda }>(
      "POST",
      artigo ? `/atendimento/central/artigos/${artigo.id}` : "/atendimento/central/artigos",
      corpo,
    );
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    if (!artigo) {
      irPara(`/atendimento/central/artigos/${r.dados.artigo.id}`);
      return;
    }
    setMensagem({ tipo: "ok", texto: "Artigo salvo." });
    aoMudar();
  }

  async function porImagem(arquivo: File | undefined) {
    if (!arquivo || !artigo) return;
    if (arquivo.size > TAMANHO_MAXIMO_DA_IMAGEM)
      return setMensagem({ tipo: "erro", texto: "A imagem precisa ter até 5 MB." });
    setEnviando(true);
    const r = await pedir<{ imagem: { id: string; nome: string } }>(
      "POST",
      `/atendimento/central/artigos/${artigo.id}/imagens`,
      { nome: arquivo.name.slice(0, 200), arquivo: await emBase64(arquivo) },
    );
    setEnviando(false);
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    const linha = `![${r.dados.imagem.nome.replace(/[[\]]/g, "")}](imagem:${r.dados.imagem.id})`;
    // A imagem entra numa linha sozinha, onde está o cursor.
    const campo = campoDoTexto.current;
    const pos = campo?.selectionStart ?? texto.length;
    const antes = texto.slice(0, pos).replace(/\n*$/, "");
    const depois = texto.slice(pos).replace(/^\n*/, "");
    setTexto(`${antes}${antes ? "\n\n" : ""}${linha}\n\n${depois}`);
    setMensagem({ tipo: "ok", texto: "Imagem enviada. Salve o artigo para ela entrar no texto." });
  }

  async function acao(caminho: "publicar" | "despublicar") {
    if (!artigo) return;
    const r = await pedir("POST", `/atendimento/central/artigos/${artigo.id}/${caminho}`);
    setMensagem(
      r.ok
        ? {
            tipo: "ok",
            texto: caminho === "publicar" ? "Artigo publicado." : "O artigo voltou para rascunho.",
          }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    if (r.ok) aoMudar();
  }
  async function apagar() {
    if (!artigo || !window.confirm(`Apagar "${artigo.titulo}"? Não dá para desfazer.`)) return;
    const r = await pedir("DELETE", `/atendimento/central/artigos/${artigo.id}`);
    if (r.ok) irPara("/atendimento/central");
    else setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
  }

  return (
    <main className="mx-auto grid max-w-4xl gap-4 px-4 py-5 md:py-8">
      <a href="/atendimento/central" className="flex items-center gap-1 text-sm text-texto-2 hover:underline">
        <ArrowLeft className="size-4" /> Central de ajuda
      </a>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">
          {artigo ? (publicado ? "Artigo publicado" : "Rascunho") : "Novo artigo"}
        </h1>
        <div className="flex flex-wrap gap-2">
          {artigo && podeConfigurar && !publicado && (
            <Button onClick={() => void acao("publicar")}>Publicar</Button>
          )}
          {artigo && podeConfigurar && publicado && (
            <Button variant="contorno" onClick={() => void acao("despublicar")}>
              Voltar para rascunho
            </Button>
          )}
          {artigo && publicado && endereco && (
            <Button variant="contorno" asChild>
              <a href={`/ajuda/${endereco}/${artigo.id}`} target="_blank" rel="noreferrer">
                <ExternalLink />
                Ver na página
              </a>
            </Button>
          )}
        </div>
      </div>
      {artigo && (
        <p className="text-sm text-texto-2">
          {artigo.escritoPor
            ? `${artigo.escritoPor.tipo === "agente" ? "Sugerido pelo agente" : "Escrito por"} ${artigo.escritoPor.nome}`
            : "Escrito por quem saiu da empresa"}
          {artigo.sugeridoDoChamado && (
            <>
              {" a partir do "}
              <a className="underline" href={`/atendimento/chamados/${artigo.sugeridoDoChamado.id}`}>
                chamado #{artigo.sugeridoDoChamado.numero}
              </a>
            </>
          )}
          {publicado && (
            <span className="ml-2 inline-flex items-center gap-2">
              · {leituras(artigo.leituras)} · <ThumbsUp className="size-3.5" /> {artigo.ajudou}{" "}
              <ThumbsDown className="size-3.5" /> {artigo.naoAjudou}
            </span>
          )}
        </p>
      )}
      {publicado && !podeConfigurar && (
        <Aviso
          tipo="ok"
          texto="O artigo está no ar: só quem publica pode mudar. Peça para voltar para rascunho."
        />
      )}
      {mensagem && <Aviso {...mensagem} />}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="gap-3">
          <form className="grid gap-3" onSubmit={(e) => void salvar(e)}>
            <fieldset disabled={!podeMudar} className="grid gap-3">
              <Campo
                id="artigo-titulo"
                rotulo={tipo === "pergunta" ? "Pergunta" : "Título"}
                required
                maxLength={200}
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
              />
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="grid min-w-0 gap-1.5 text-sm" htmlFor="artigo-tipo">
                  <span className="font-medium">Tipo</span>
                  <select
                    id="artigo-tipo"
                    className={seletor}
                    value={tipo}
                    onChange={(e) => setTipo(e.target.value as TipoDeArtigo)}
                  >
                    <option value="artigo">{NOMES_DOS_TIPOS_DE_ARTIGO.artigo}</option>
                    <option value="pergunta">{NOMES_DOS_TIPOS_DE_ARTIGO.pergunta}</option>
                  </select>
                </label>
                <label className="grid min-w-0 gap-1.5 text-sm" htmlFor="artigo-categoria">
                  <span className="font-medium">Categoria</span>
                  <select
                    id="artigo-categoria"
                    className={seletor}
                    value={categoriaId}
                    onChange={(e) => setCategoriaId(e.target.value)}
                  >
                    <option value="">Sem categoria</option>
                    {categorias.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nome}
                      </option>
                    ))}
                  </select>
                </label>
                <Campo
                  id="artigo-ordem"
                  rotulo="Ordem"
                  type="number"
                  min={0}
                  max={9999}
                  value={ordem}
                  onChange={(e) => setOrdem(Number(e.target.value) || 0)}
                />
              </div>
              <label className="grid gap-1.5 text-sm" htmlFor="artigo-texto">
                <span className="font-medium">{tipo === "pergunta" ? "Resposta" : "Texto"}</span>
                <textarea
                  id="artigo-texto"
                  ref={campoDoTexto}
                  required
                  rows={14}
                  maxLength={100000}
                  className={`${areaDeTexto} font-mono text-sm`}
                  value={texto}
                  onChange={(e) => setTexto(e.target.value)}
                />
                <span className="text-xs text-texto-2">
                  ## para seção, - para lista, **negrito** e [link](https://...).
                </span>
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit">{artigo ? "Salvar" : "Criar rascunho"}</Button>
                {artigo && (
                  <label
                    className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border border-linha bg-cartao px-4 text-sm font-medium text-tinta hover:bg-suave has-[:disabled]:opacity-50"
                    htmlFor="artigo-imagem"
                  >
                    <ImagePlus className="size-4" />
                    {enviando ? "Enviando..." : "Pôr imagem"}
                    <input
                      id="artigo-imagem"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      disabled={enviando}
                      onChange={(e) => {
                        void porImagem(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                )}
                {artigo && podeConfigurar && (
                  <Button type="button" variant="perigo" onClick={() => void apagar()}>
                    Apagar
                  </Button>
                )}
              </div>
              {!artigo && (
                <p className="text-xs text-texto-2">Depois de criar o rascunho, dá para pôr imagens.</p>
              )}
            </fieldset>
          </form>
        </Card>
        <Card className="min-w-0 gap-3">
          <CardTitulo>Prévia</CardTitulo>
          <h2 className="text-xl font-semibold tracking-tight">{titulo || "Sem título"}</h2>
          <TextoSimples blocos={blocos} imagem={imagemDaEquipe} />
        </Card>
      </div>
    </main>
  );
}
