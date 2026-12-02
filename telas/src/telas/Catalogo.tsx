/**
 * Catálogo (M9-03, decisão 0071): a lista de produtos, serviços e pacotes com busca e filtros, e, para quem pode
 * editar, cadastrar, mudar e arquivar (nada se apaga de vez). O preço é digitado em reais e guardado em centavos.
 */
import {
  type Etiqueta,
  type ItemDoCatalogo,
  MOEDAS,
  type Moeda,
  NOMES_DAS_UNIDADES,
  type PacoteDoCatalogo,
  precoParaMostrar,
  RECORRENCIAS_DO_CATALOGO,
  type RecorrenciaDoCatalogo,
  type ResumoDoCatalogo,
  UNIDADES_DO_CATALOGO,
} from "@mago-os/contratos";
import { Archive, ArchiveRestore, Package, Plus, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { cn } from "@/lib/utils";
import { listarEtiquetas, pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;
type Tipo = ResumoDoCatalogo["tipo"];

const NOMES_DOS_TIPOS: Record<Tipo, string> = { produto: "Produto", servico: "Serviço", pacote: "Pacote" };
const NOMES_DAS_RECORRENCIAS: Record<RecorrenciaDoCatalogo, string> = {
  avulso: "Avulso (uma vez)",
  mensal: "Mensal",
  anual: "Anual",
};
const seletor = "h-11 rounded-md border border-linha bg-cartao px-3 text-base";

/** "1.500,50" ou "1500.5" em centavos; nulo se não for um valor. */
export function centavosDoTexto(texto: string): number | null {
  const limpo = texto.trim().replace(/[R$\s]/g, "");
  if (!limpo) return null;
  // "1.500" e "10.000" (ponto de milhar, sem centavos) também valem.
  const normal = limpo.includes(",")
    ? limpo.replace(/\./g, "").replace(",", ".")
    : /^\d{1,3}(\.\d{3})+$/.test(limpo)
      ? limpo.replace(/\./g, "")
      : limpo;
  if (!/^\d+(\.\d{1,2})?$/.test(normal)) return null;
  return Math.round(Number(normal) * 100);
}

const textoDosCentavos = (c: number) =>
  (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Ficha de edição de um item (novo ou existente). */
function FichaDoItem({
  item,
  etiquetas,
  aoSalvar,
  aoFechar,
}: {
  item: ItemDoCatalogo | null;
  etiquetas: Etiqueta[];
  aoSalvar: (texto: string) => void;
  aoFechar: () => void;
}) {
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [escolhidas, setEscolhidas] = useState<string[]>(item?.etiquetas ?? []);

  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const preco = centavosDoTexto(String(f.get("preco")));
    if (preco === null) return setMensagem({ tipo: "erro", texto: "Escreva o preço, por exemplo 1.500,00." });
    const corpo = {
      tipo: String(f.get("tipo")),
      nome: String(f.get("nome")).trim(),
      descricao: String(f.get("descricao")).trim() || null,
      codigo: String(f.get("codigo")).trim() || null,
      unidade: String(f.get("unidade")),
      precoCentavos: preco,
      moeda: String(f.get("moeda")),
      recorrencia: String(f.get("recorrencia")),
      etiquetas: escolhidas,
    };
    const r = await pedir<{ item: ItemDoCatalogo }>(
      "POST",
      item ? `/catalogo/itens/${item.id}` : "/catalogo/itens",
      corpo,
    );
    if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    aoSalvar(item ? "Item salvo." : "Item cadastrado.");
  }

  return (
    <Card className="gap-3">
      <div className="flex items-start justify-between gap-2">
        <CardTitulo>{item ? `Editar ${item.nome}` : "Novo item"}</CardTitulo>
        <Button variant="fantasma" size="icone" aria-label="Fechar" onClick={aoFechar}>
          <X />
        </Button>
      </div>
      <form className="grid gap-3" onSubmit={(e) => void salvar(e)}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <label htmlFor="item-tipo" className="text-sm font-medium">
              Tipo
            </label>
            <select id="item-tipo" name="tipo" className={seletor} defaultValue={item?.tipo ?? "servico"}>
              <option value="servico">Serviço</option>
              <option value="produto">Produto</option>
            </select>
          </div>
          <Campo
            id="item-codigo"
            name="codigo"
            rotulo="Código (opcional)"
            defaultValue={item?.codigo ?? ""}
            maxLength={60}
          />
        </div>
        <Campo
          id="item-nome"
          name="nome"
          rotulo="Nome"
          required
          maxLength={200}
          defaultValue={item?.nome ?? ""}
        />
        <div className="grid gap-1.5">
          <label htmlFor="item-descricao" className="text-sm font-medium">
            Descrição (a equipe e os agentes leem)
          </label>
          <textarea
            id="item-descricao"
            name="descricao"
            rows={3}
            maxLength={5000}
            defaultValue={item?.descricao ?? ""}
            className="rounded-md border border-linha bg-cartao p-3 text-base"
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo
            id="item-preco"
            name="preco"
            rotulo="Preço"
            inputMode="decimal"
            required
            placeholder="1.500,00"
            defaultValue={item ? textoDosCentavos(item.precoCentavos) : ""}
          />
          <div className="grid gap-1.5">
            <label htmlFor="item-moeda" className="text-sm font-medium">
              Moeda
            </label>
            <select id="item-moeda" name="moeda" className={seletor} defaultValue={item?.moeda ?? "BRL"}>
              {MOEDAS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="item-unidade" className="text-sm font-medium">
              Unidade
            </label>
            <select
              id="item-unidade"
              name="unidade"
              className={seletor}
              defaultValue={item?.unidade ?? "unidade"}
            >
              {UNIDADES_DO_CATALOGO.map((u) => (
                <option key={u} value={u}>
                  {NOMES_DAS_UNIDADES[u]}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="item-recorrencia" className="text-sm font-medium">
              Cobrança
            </label>
            <select
              id="item-recorrencia"
              name="recorrencia"
              className={seletor}
              defaultValue={item?.recorrencia ?? "avulso"}
            >
              {RECORRENCIAS_DO_CATALOGO.map((r) => (
                <option key={r} value={r}>
                  {NOMES_DAS_RECORRENCIAS[r]}
                </option>
              ))}
            </select>
          </div>
        </div>
        {etiquetas.length > 0 && (
          <fieldset className="grid gap-1.5">
            <legend className="text-sm font-medium">Etiquetas</legend>
            <div className="flex flex-wrap gap-2">
              {etiquetas.map((et) => (
                <label
                  key={et.id}
                  className="flex min-h-11 items-center gap-2 rounded-md border border-linha px-3 text-sm"
                >
                  <input
                    type="checkbox"
                    checked={escolhidas.includes(et.id)}
                    onChange={(e) =>
                      setEscolhidas((l) => (e.target.checked ? [...l, et.id] : l.filter((x) => x !== et.id)))
                    }
                  />
                  {et.nome}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {mensagem && <Aviso {...mensagem} />}
        <Button type="submit" className="justify-self-start">
          {item ? "Salvar" : "Cadastrar"}
        </Button>
      </form>
    </Card>
  );
}

/** Ficha de edição de um pacote: nome, preço e os itens com a quantidade. */
function FichaDoPacote({
  pacote,
  itens,
  aoSalvar,
  aoFechar,
}: {
  pacote: PacoteDoCatalogo | null;
  itens: ResumoDoCatalogo[];
  aoSalvar: (texto: string) => void;
  aoFechar: () => void;
}) {
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [moeda, setMoeda] = useState<Moeda>(pacote?.moeda ?? "BRL");
  const [quantidades, setQuantidades] = useState<Record<string, string>>(
    Object.fromEntries((pacote?.itens ?? []).map((i) => [i.itemId, String(i.quantidade).replace(".", ",")])),
  );
  // Os itens ativos da moeda, mais os que já estão no pacote e não vieram na lista (para salvar não tirar nenhum).
  const ativosDaMoeda = itens.filter((i) => i.tipo !== "pacote" && i.moeda === moeda);
  const daMoeda: Pick<
    ResumoDoCatalogo,
    "id" | "nome" | "precoCentavos" | "moeda" | "recorrencia" | "unidade"
  >[] = [
    ...ativosDaMoeda,
    ...(pacote && moeda === pacote.moeda
      ? pacote.itens
          .filter((i) => !ativosDaMoeda.some((a) => a.id === i.itemId))
          .map((i) => ({
            id: i.itemId,
            nome: i.nome,
            precoCentavos: i.precoCentavos,
            moeda: pacote.moeda,
            recorrencia: "avulso" as const,
            unidade: null,
          }))
      : []),
  ];
  const soma = daMoeda.reduce((s, i) => {
    const q = Number((quantidades[i.id] ?? "").replace(",", "."));
    return s + (q > 0 ? i.precoCentavos * q : 0);
  }, 0);

  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const preco = centavosDoTexto(String(f.get("preco")));
    if (preco === null) return setMensagem({ tipo: "erro", texto: "Escreva o preço, por exemplo 3.000,00." });
    const escolhidos = daMoeda
      .map((i) => ({ itemId: i.id, quantidade: Number((quantidades[i.id] ?? "").replace(",", ".")) }))
      .filter((i) => i.quantidade > 0);
    if (escolhidos.length === 0)
      return setMensagem({ tipo: "erro", texto: "Ponha pelo menos um item no pacote." });
    const corpo = {
      nome: String(f.get("nome")).trim(),
      descricao: String(f.get("descricao")).trim() || null,
      codigo: String(f.get("codigo")).trim() || null,
      precoCentavos: preco,
      moeda,
      recorrencia: String(f.get("recorrencia")),
      itens: escolhidos,
    };
    const r = await pedir("POST", pacote ? `/catalogo/pacotes/${pacote.id}` : "/catalogo/pacotes", corpo);
    if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    aoSalvar(pacote ? "Pacote salvo." : "Pacote cadastrado.");
  }

  return (
    <Card className="gap-3">
      <div className="flex items-start justify-between gap-2">
        <CardTitulo>{pacote ? `Editar ${pacote.nome}` : "Novo pacote"}</CardTitulo>
        <Button variant="fantasma" size="icone" aria-label="Fechar" onClick={aoFechar}>
          <X />
        </Button>
      </div>
      <form className="grid gap-3" onSubmit={(e) => void salvar(e)}>
        <Campo
          id="pacote-nome"
          name="nome"
          rotulo="Nome do pacote"
          required
          maxLength={200}
          defaultValue={pacote?.nome ?? ""}
        />
        <div className="grid gap-1.5">
          <label htmlFor="pacote-descricao" className="text-sm font-medium">
            Descrição
          </label>
          <textarea
            id="pacote-descricao"
            name="descricao"
            rows={2}
            maxLength={5000}
            defaultValue={pacote?.descricao ?? ""}
            className="rounded-md border border-linha bg-cartao p-3 text-base"
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo
            id="pacote-codigo"
            name="codigo"
            rotulo="Código (opcional)"
            maxLength={60}
            defaultValue={pacote?.codigo ?? ""}
          />
          <div className="grid gap-1.5">
            <label htmlFor="pacote-moeda" className="text-sm font-medium">
              Moeda
            </label>
            <select
              id="pacote-moeda"
              className={seletor}
              value={moeda}
              onChange={(e) => setMoeda(e.target.value as Moeda)}
            >
              {MOEDAS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>
        <fieldset className="grid gap-1.5">
          <legend className="text-sm font-medium">Itens do pacote (quantidade; vazio fica de fora)</legend>
          {daMoeda.length === 0 && <p className="text-sm text-texto-2">Nenhum item ativo nesta moeda.</p>}
          {daMoeda.map((i) => (
            <label key={i.id} className="flex items-center gap-3 text-sm">
              <input
                aria-label={`Quantidade de ${i.nome}`}
                inputMode="decimal"
                className="h-11 w-20 rounded-md border border-linha bg-cartao px-2 text-base"
                value={quantidades[i.id] ?? ""}
                onChange={(e) => setQuantidades((q) => ({ ...q, [i.id]: e.target.value }))}
              />
              <span className="flex-1">{i.nome}</span>
              <span className="text-texto-2">
                {precoParaMostrar(i.precoCentavos, i.moeda, i.recorrencia, i.unidade)}
              </span>
            </label>
          ))}
          <p className="text-sm text-texto-2">
            Soma dos itens: {precoParaMostrar(Math.round(soma), moeda, "avulso")}
          </p>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo
            id="pacote-preco"
            name="preco"
            rotulo="Preço do pacote"
            inputMode="decimal"
            required
            placeholder="3.000,00"
            defaultValue={pacote ? textoDosCentavos(pacote.precoCentavos) : ""}
          />
          <div className="grid gap-1.5">
            <label htmlFor="pacote-recorrencia" className="text-sm font-medium">
              Cobrança
            </label>
            <select
              id="pacote-recorrencia"
              name="recorrencia"
              className={seletor}
              defaultValue={pacote?.recorrencia ?? "avulso"}
            >
              {RECORRENCIAS_DO_CATALOGO.map((r) => (
                <option key={r} value={r}>
                  {NOMES_DAS_RECORRENCIAS[r]}
                </option>
              ))}
            </select>
          </div>
        </div>
        {mensagem && <Aviso {...mensagem} />}
        <Button type="submit" className="justify-self-start">
          {pacote ? "Salvar" : "Cadastrar pacote"}
        </Button>
      </form>
    </Card>
  );
}

type Aberto =
  | { tipo: "novo_item" }
  | { tipo: "novo_pacote" }
  | { tipo: "item"; item: ItemDoCatalogo }
  | { tipo: "pacote"; pacote: PacoteDoCatalogo }
  | null;

export function Catalogo({ podeEditar }: { podeEditar: boolean }) {
  const [texto, setTexto] = useState("");
  const [tipo, setTipo] = useState<Tipo | "">("");
  const [arquivados, setArquivados] = useState(false);
  const [lista, setLista] = useState<ResumoDoCatalogo[] | null>(null);
  const [ativos, setAtivos] = useState<ResumoDoCatalogo[]>([]);
  const [aberto, setAberto] = useState<Aberto>(null);
  const [etiquetas, setEtiquetas] = useState<Etiqueta[]>([]);
  const [mensagem, setMensagem] = useState<Mensagem>(null);

  useEffect(() => {
    void listarEtiquetas().then((r) => setEtiquetas(r.dados?.etiquetas ?? []));
  }, []);

  const carregar = useCallback(async () => {
    const q = new URLSearchParams();
    if (texto.trim()) q.set("texto", texto.trim());
    if (tipo) q.set("tipo", tipo);
    if (arquivados) q.set("situacao", "arquivado");
    const r = await pedir<{ itens: ResumoDoCatalogo[] }>("GET", `/catalogo${q.size ? `?${q}` : ""}`);
    setLista(r.dados?.itens ?? []);
    const todos = await pedir<{ itens: ResumoDoCatalogo[] }>("GET", "/catalogo");
    setAtivos(todos.dados?.itens ?? []);
  }, [texto, tipo, arquivados]);
  useEffect(() => {
    const t = setTimeout(() => void carregar(), 200);
    return () => clearTimeout(t);
  }, [carregar]);

  // Vindo da busca (/catalogo#item-<id> ou #pacote-<id>), abre aquele.
  useEffect(() => {
    const m = /^#(item|pacote)-([0-9a-f-]{36})$/i.exec(window.location.hash);
    if (m)
      void abrir({ id: m[2] as string, tipo: m[1] === "pacote" ? "pacote" : "servico" } as ResumoDoCatalogo);
  }, []);

  async function abrir(r: ResumoDoCatalogo) {
    if (r.tipo === "pacote") {
      const p = await pedir<{ pacote: PacoteDoCatalogo }>("GET", `/catalogo/pacotes/${r.id}`);
      if (p.dados) setAberto({ tipo: "pacote", pacote: p.dados.pacote });
    } else {
      const i = await pedir<{ item: ItemDoCatalogo }>("GET", `/catalogo/itens/${r.id}`);
      if (i.dados) setAberto({ tipo: "item", item: i.dados.item });
    }
  }

  async function mudarSituacao(r: ResumoDoCatalogo) {
    const nova = r.situacao === "ativo" ? "arquivado" : "ativo";
    const caminho = r.tipo === "pacote" ? `/catalogo/pacotes/${r.id}` : `/catalogo/itens/${r.id}`;
    const res = await pedir("POST", caminho, { situacao: nova });
    setMensagem(
      res.ok
        ? {
            tipo: "ok",
            texto: nova === "arquivado" ? `${r.nome} arquivado.` : `${r.nome} de volta ao catálogo.`,
          }
        : { tipo: "erro", texto: res.mensagem ?? "" },
    );
    void carregar();
  }

  const salvo = (t: string) => {
    setAberto(null);
    setMensagem({ tipo: "ok", texto: t });
    void carregar();
  };

  return (
    <main className="mx-auto grid max-w-4xl gap-4 px-4 py-5 md:py-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="text-2xl font-bold tracking-tight">Catálogo</h1>
          <p className="text-texto-2">
            Produtos, serviços e pacotes da empresa, com o preço que a equipe e os agentes usam.
          </p>
        </div>
        {podeEditar && (
          <div className="flex gap-2">
            <Button onClick={() => setAberto({ tipo: "novo_item" })}>
              <Plus />
              Novo item
            </Button>
            <Button variant="contorno" onClick={() => setAberto({ tipo: "novo_pacote" })}>
              <Package />
              Novo pacote
            </Button>
          </div>
        )}
      </header>

      {mensagem && <Aviso {...mensagem} />}
      {aberto?.tipo === "novo_item" && (
        <FichaDoItem item={null} etiquetas={etiquetas} aoSalvar={salvo} aoFechar={() => setAberto(null)} />
      )}
      {aberto?.tipo === "item" && podeEditar && (
        <FichaDoItem
          key={aberto.item.id}
          item={aberto.item}
          etiquetas={etiquetas}
          aoSalvar={salvo}
          aoFechar={() => setAberto(null)}
        />
      )}
      {aberto?.tipo === "novo_pacote" && (
        <FichaDoPacote pacote={null} itens={ativos} aoSalvar={salvo} aoFechar={() => setAberto(null)} />
      )}
      {aberto?.tipo === "pacote" && podeEditar && (
        <FichaDoPacote
          key={aberto.pacote.id}
          pacote={aberto.pacote}
          itens={ativos}
          aoSalvar={salvo}
          aoFechar={() => setAberto(null)}
        />
      )}
      {aberto && !podeEditar && aberto.tipo !== "novo_item" && aberto.tipo !== "novo_pacote" && (
        <Card className="gap-2">
          <div className="flex items-start justify-between gap-2">
            <CardTitulo>{aberto.tipo === "item" ? aberto.item.nome : aberto.pacote.nome}</CardTitulo>
            <Button variant="fantasma" size="icone" aria-label="Fechar" onClick={() => setAberto(null)}>
              <X />
            </Button>
          </div>
          <CardDescricao>
            {aberto.tipo === "item" ? aberto.item.descricao : aberto.pacote.descricao}
          </CardDescricao>
          {aberto.tipo === "pacote" && (
            <ul className="text-sm">
              {aberto.pacote.itens.map((i) => (
                <li key={i.itemId}>
                  {String(i.quantidade).replace(".", ",")} × {i.nome}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <div className="flex flex-wrap gap-2">
        <input
          aria-label="Procurar no catálogo"
          placeholder="Procurar por nome, código ou descrição"
          className="h-11 min-w-0 flex-1 rounded-md border border-linha bg-cartao px-3 text-base"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
        />
        <select
          aria-label="Tipo"
          className={seletor}
          value={tipo}
          onChange={(e) => setTipo(e.target.value as Tipo | "")}
        >
          <option value="">Todos</option>
          <option value="servico">Serviços</option>
          <option value="produto">Produtos</option>
          <option value="pacote">Pacotes</option>
        </select>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={arquivados} onChange={(e) => setArquivados(e.target.checked)} />
          Arquivados
        </label>
      </div>

      {lista === null ? null : lista.length === 0 ? (
        <Card>
          <p className="text-sm text-texto-2">
            {arquivados ? "Nenhum item arquivado." : "Nada no catálogo ainda."}
          </p>
        </Card>
      ) : (
        <Card className="gap-0 p-0">
          <ul>
            {lista.map((r) => (
              <li
                key={r.id}
                id={`${r.tipo === "pacote" ? "pacote" : "item"}-${r.id}`}
                className="flex flex-wrap items-center gap-3 border-t border-linha px-4 py-3 first:border-t-0"
              >
                <button
                  type="button"
                  onClick={() => void abrir(r)}
                  className="grid min-w-0 flex-1 gap-0.5 text-left"
                >
                  <span className="truncate font-medium">{r.nome}</span>
                  <span className="text-xs text-texto-2">
                    {NOMES_DOS_TIPOS[r.tipo]}
                    {r.codigo ? ` · ${r.codigo}` : ""}
                  </span>
                </button>
                <span className={cn("text-sm", r.situacao === "arquivado" && "text-texto-2")}>
                  {precoParaMostrar(r.precoCentavos, r.moeda, r.recorrencia, r.unidade)}
                </span>
                {podeEditar && (
                  <Button
                    variant="fantasma"
                    size="icone"
                    aria-label={r.situacao === "ativo" ? `Arquivar ${r.nome}` : `Desarquivar ${r.nome}`}
                    title={r.situacao === "ativo" ? "Arquivar" : "Desarquivar"}
                    onClick={() => void mudarSituacao(r)}
                  >
                    {r.situacao === "ativo" ? <Archive /> : <ArchiveRestore />}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </main>
  );
}
