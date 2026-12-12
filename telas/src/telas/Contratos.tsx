/**
 * Contratos recorrentes (M10-07, decisão 0090): Financeiro > Contratos e o quadro na ficha do contato. Cada período
 * vira uma conta a receber com a antecedência do contrato; a vigência renova sozinha ou encerra no fim.
 */
import {
  type CategoriaFinanceira,
  type Contrato,
  dinheiroParaMostrar,
  FORMAS_DE_PAGAMENTO,
  type FormaDePagamento,
  type Lancamento,
  MESES_DE_VIGENCIA_PADRAO,
  NOMES_DAS_PERIODICIDADES,
  NOMES_DAS_SITUACOES_DO_CONTRATO,
  PERIODICIDADES,
  type Periodicidade,
  type Regua,
  type ResumoDoCatalogo,
  type ResumoDoContato,
  type SituacaoDoContrato,
  somarMeses,
  type TipoDeReajuste,
  textoDaRecorrencia,
} from "@mago-os/contratos";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { canaisDoValor, SeletorDeCanais } from "./CanaisDaCobranca";
import { centavosDoTexto } from "./Catalogo";
import { NOMES_DAS_FORMAS } from "./Cobrancas";
import { MenuDoFinanceiro, Seletor, Situacao } from "./Lancamentos";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

const dia = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");
const MESES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

function textoDaVigencia(k: Contrato): string {
  if (!k.fimDaVigencia) return "Sem prazo";
  return `Até ${dia(k.fimDaVigencia)}${k.renovacaoAutomatica ? `, renova sozinho por ${k.mesesDeVigencia} meses` : ", sem renovar"}`;
}

function textoDoReajuste(k: Contrato): string {
  if (k.reajuste === "nenhum" || !k.mesDoReajuste) return "Sem reajuste";
  const mes = MESES[k.mesDoReajuste - 1];
  return k.reajuste === "percentual"
    ? `Reajuste de ${k.reajustePercentual?.toLocaleString("pt-BR")}% em ${mes}`
    : `Reajuste pelo ${k.indiceDoReajuste} em ${mes}`;
}

interface LinhaDeItem {
  itemId: string;
  nome: string;
  quantidade: string;
  preco: string;
}

const linhaVazia = (): LinhaDeItem => ({ itemId: "", nome: "", quantidade: "1", preco: "" });

export function Contratos({
  podeCriar,
  podeEditar,
  podeAprovar,
  verSaldos,
}: {
  podeCriar: boolean;
  podeEditar: boolean;
  podeAprovar: boolean;
  verSaldos: boolean;
}) {
  const busca = new URLSearchParams(window.location.search);
  const [situacao, setSituacao] = useState<SituacaoDoContrato | "">("ativo");
  const [contratos, setContratos] = useState<Contrato[] | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [criando, setCriando] = useState(busca.has("contatoId") && podeCriar);
  // Vindo do aviso (/financeiro/contratos/<id>) ou da ficha do contato (?id=), o contrato já abre.
  const [aberto, setAberto] = useState<string | null>(
    busca.get("id") ?? window.location.pathname.split("/financeiro/contratos/")[1] ?? null,
  );

  const carregar = useCallback(async () => {
    const r = await pedir<{ contratos: Contrato[] }>(
      "GET",
      `/financeiro/contratos${situacao ? `?situacao=${situacao}` : ""}`,
    );
    setContratos(r.ok && r.dados ? r.dados.contratos : []);
  }, [situacao]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  return (
    <main className="mx-auto grid max-w-4xl gap-4 px-4 py-5 md:py-8">
      <header className="grid gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Contratos</h1>
        <p className="text-texto-2">
          Mensalidades e contratos com os clientes. Cada período vira uma conta a receber alguns dias antes do
          vencimento.
        </p>
        <MenuDoFinanceiro atual="contratos" podeAprovar={podeAprovar} verSaldos={verSaldos} />
      </header>
      {mensagem && <Aviso {...mensagem} />}
      <div className="flex flex-wrap items-end gap-2">
        <Seletor
          id="contratos-situacao"
          rotulo="Situação"
          value={situacao}
          onChange={(e) => setSituacao(e.target.value as SituacaoDoContrato | "")}
        >
          <option value="ativo">Ativos</option>
          <option value="pausado">Pausados</option>
          <option value="encerrado">Encerrados</option>
          <option value="">Todos</option>
        </Seletor>
        {podeCriar && !criando && <Button onClick={() => setCriando(true)}>Novo contrato</Button>}
      </div>
      {criando && (
        <FormularioDoContrato
          contrato={null}
          contatoId={busca.get("contatoId")}
          aoFechar={() => setCriando(false)}
          aoSalvar={(k, texto) => {
            setCriando(false);
            setMensagem({ tipo: "ok", texto });
            setAberto(k.id);
            void carregar();
          }}
          aoErrar={(texto) => setMensagem({ tipo: "erro", texto })}
        />
      )}
      {contratos && contratos.length === 0 && <p className="text-sm text-texto-2">Nenhum contrato aqui.</p>}
      {contratos && contratos.length > 0 && (
        <ul className="grid gap-2" aria-label="Contratos">
          {contratos.map((k) => (
            <li key={k.id} className="grid gap-2 rounded-md border border-linha p-3 text-sm">
              <button
                type="button"
                className="flex flex-wrap items-center gap-x-3 gap-y-1 text-left"
                aria-expanded={aberto === k.id}
                onClick={() => setAberto(aberto === k.id ? null : k.id)}
              >
                <span className="grid min-w-0 flex-1">
                  <span className="font-medium">
                    {k.titulo} · {k.contatoNome}
                  </span>
                  <span className="text-xs text-texto-2">
                    {textoDaRecorrencia(k)}
                    {k.situacao === "ativo" ? ` · próximo vencimento ${dia(k.proximoVencimento)}` : ""}
                  </span>
                </span>
                <span className="font-medium">{dinheiroParaMostrar(k.valorCentavos, k.moeda)}</span>
                <span className="rounded-full bg-suave px-2 py-0.5 text-xs font-medium">
                  {NOMES_DAS_SITUACOES_DO_CONTRATO[k.situacao]}
                </span>
              </button>
              {aberto === k.id && (
                <DetalheDoContrato
                  id={k.id}
                  podeEditar={podeEditar}
                  aoMudar={(texto, tipo = "ok") => {
                    setMensagem({ tipo, texto });
                    void carregar();
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

function DetalheDoContrato({
  id,
  podeEditar,
  aoMudar,
}: {
  id: string;
  podeEditar: boolean;
  aoMudar: (texto: string, tipo?: "ok" | "erro") => void;
}) {
  const [visto, setVisto] = useState<{ contrato: Contrato; lancamentos: Lancamento[] } | null>(null);
  const [editando, setEditando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const carregar = useCallback(async () => {
    const r = await pedir<{ contrato: Contrato; lancamentos: Lancamento[] }>(
      "GET",
      `/financeiro/contratos/${id}`,
    );
    setVisto(r.ok && r.dados ? r.dados : null);
  }, [id]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  if (!visto) return null;
  const k = visto.contrato;

  async function postar(caminho: string, corpo: unknown, sucesso: string) {
    setOcupado(true);
    const r = await pedir("POST", caminho, corpo);
    setOcupado(false);
    if (!r.ok) return aoMudar(r.mensagem ?? "Não deu certo. Tente de novo.", "erro");
    aoMudar(sucesso);
    await carregar();
  }

  if (editando)
    return (
      <FormularioDoContrato
        contrato={k}
        contatoId={k.contatoId}
        aoFechar={() => setEditando(false)}
        aoSalvar={(_, texto) => {
          setEditando(false);
          aoMudar(texto);
          void carregar();
        }}
        aoErrar={(texto) => aoMudar(texto, "erro")}
      />
    );

  return (
    <div className="grid gap-2 border-t border-linha pt-2">
      <ul className="grid gap-0.5">
        {k.itens.map((i, n) => (
          <li key={n}>
            {i.quantidade.toLocaleString("pt-BR")} × {i.nome} ·{" "}
            {dinheiroParaMostrar(i.precoCentavos, k.moeda)}
          </li>
        ))}
      </ul>
      <p className="text-texto-2">
        Desde {dia(k.inicio)} · {textoDaVigencia(k)} · {textoDoReajuste(k)} · lança {k.diasDeAntecedencia}{" "}
        {k.diasDeAntecedencia === 1 ? "dia" : "dias"} antes do vencimento
        {k.responsavelNome ? ` · responsável: ${k.responsavelNome}` : ""}
      </p>
      {k.ultimoReajusteEm && <p className="text-texto-2">Último reajuste em {dia(k.ultimoReajusteEm)}.</p>}
      {k.motivoDoEncerramento && <p className="text-texto-2">Encerrado: {k.motivoDoEncerramento}</p>}
      {k.reajustePendente && (
        <ReajusteParaConfirmar
          contrato={k}
          podeEditar={podeEditar}
          ocupado={ocupado}
          decidir={(corpo, sucesso) => void postar(`/financeiro/contratos/${k.id}/reajuste`, corpo, sucesso)}
        />
      )}
      {visto.lancamentos.length > 0 && (
        <ul className="grid gap-1" aria-label={`Períodos de ${k.titulo}`}>
          {visto.lancamentos.map((l) => (
            <li key={l.id}>
              <a
                href={`/financeiro/a-receber?id=${l.id}`}
                className="flex flex-wrap items-center gap-x-3 rounded-md border-t border-linha py-1.5 first:border-t-0 hover:bg-suave"
              >
                <span className="flex-1">vence em {dia(l.vencimento)}</span>
                <span>{dinheiroParaMostrar(l.valorCentavos, l.moeda)}</span>
                <Situacao s={l.situacao} />
              </a>
            </li>
          ))}
        </ul>
      )}
      {podeEditar && k.situacao !== "encerrado" && (
        <div className="flex flex-wrap gap-2">
          <Button variant="contorno" onClick={() => setEditando(true)}>
            Editar
          </Button>
          <Button
            variant="contorno"
            disabled={ocupado}
            onClick={() =>
              void postar(
                `/financeiro/contratos/${k.id}/${k.situacao === "ativo" ? "pausar" : "retomar"}`,
                {},
                k.situacao === "ativo" ? "Contrato pausado." : "Contrato retomado.",
              )
            }
          >
            {k.situacao === "ativo" ? "Pausar" : "Retomar"}
          </Button>
          <Button
            variant="contorno"
            disabled={ocupado}
            onClick={() => {
              const motivo = window.prompt("Por que o contrato está sendo encerrado?");
              if (!motivo?.trim()) return;
              const cancelar = window.confirm(
                "Cancelar também os períodos já lançados e ainda sem pagamento? (OK cancela, Cancelar mantém)",
              );
              void postar(
                `/financeiro/contratos/${k.id}/encerrar`,
                { motivo: motivo.trim(), cancelarEmAberto: cancelar },
                "Contrato encerrado.",
              );
            }}
          >
            Encerrar
          </Button>
        </div>
      )}
    </div>
  );
}

/** O valor de cada período com o percentual, arredondando cada item como o servidor. */
function valorReajustado(k: Contrato, percentual: number): number {
  const fator = 1 + percentual / 100;
  return Math.round(k.itens.reduce((t, i) => t + i.quantidade * Math.round(i.precoCentavos * fator), 0));
}

function ReajusteParaConfirmar({
  contrato: k,
  podeEditar,
  ocupado,
  decidir,
}: {
  contrato: Contrato;
  podeEditar: boolean;
  ocupado: boolean;
  decidir: (corpo: { aplicar: boolean; percentual?: number }, sucesso: string) => void;
}) {
  const [texto, setTexto] = useState(k.reajustePendentePercentual?.toLocaleString("pt-BR") ?? "");
  const percentual = Number(texto.replace(",", "."));
  const valido = percentual >= 0.01 && percentual <= 100;
  return (
    <section aria-label="Reajuste para confirmar" className="grid gap-2 rounded-md bg-suave p-3">
      <p className="font-medium">Reajuste para confirmar</p>
      <p className="text-texto-2">
        {k.reajuste === "indice"
          ? `Informe o percentual do ${k.indiceDoReajuste} acumulado em 12 meses.`
          : `Reajuste de ${k.reajustePendentePercentual?.toLocaleString("pt-BR")}% previsto no contrato.`}{" "}
        Sem confirmação até o período do mês do reajuste ser lançado, segue o valor atual.
      </p>
      {k.reajuste === "indice" && (
        <Campo
          id={`reajuste-${k.id}`}
          rotulo="Percentual (%)"
          inputMode="decimal"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
        />
      )}
      {valido && (
        <p>
          Valor de cada período: {dinheiroParaMostrar(k.valorCentavos, k.moeda)} passa a{" "}
          <span className="font-medium">{dinheiroParaMostrar(valorReajustado(k, percentual), k.moeda)}</span>
        </p>
      )}
      {podeEditar && (
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={ocupado || !valido}
            onClick={() => decidir({ aplicar: true, percentual }, "Reajuste aplicado.")}
          >
            Aplicar reajuste
          </Button>
          <Button
            variant="contorno"
            disabled={ocupado}
            onClick={() => decidir({ aplicar: false }, "O valor foi mantido.")}
          >
            Manter o valor
          </Button>
        </div>
      )}
    </section>
  );
}

function FormularioDoContrato({
  contrato,
  contatoId,
  aoFechar,
  aoSalvar,
  aoErrar,
}: {
  contrato: Contrato | null;
  contatoId: string | null;
  aoFechar: () => void;
  aoSalvar: (k: Contrato, texto: string) => void;
  aoErrar: (texto: string) => void;
}) {
  const k = contrato;
  const [catalogo, setCatalogo] = useState<ResumoDoCatalogo[]>([]);
  const [categorias, setCategorias] = useState<CategoriaFinanceira[]>([]);
  const [contatos, setContatos] = useState<ResumoDoContato[]>([]);
  const [textoDoContato, setTextoDoContato] = useState("");
  const [contato, setContato] = useState(contatoId ?? "");
  const [itens, setItens] = useState<LinhaDeItem[]>(
    k
      ? k.itens.map((i) => ({
          itemId: i.itemId ?? "",
          nome: i.nome,
          quantidade: String(i.quantidade),
          preco: (i.precoCentavos / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 }),
        }))
      : [linhaVazia()],
  );
  const [reajuste, setReajuste] = useState<TipoDeReajuste>(k?.reajuste ?? "nenhum");
  const [semPrazo, setSemPrazo] = useState(k ? !k.fimDaVigencia : false);
  const [ocupado, setOcupado] = useState(false);
  const [reguas, setReguas] = useState<Regua[]>([]);

  useEffect(() => {
    void pedir<{ reguas: Regua[] }>("GET", "/financeiro/reguas").then((r) =>
      setReguas(r.dados?.reguas ?? []),
    );
    void pedir<{ itens: ResumoDoCatalogo[] }>("GET", "/catalogo").then((r) =>
      setCatalogo((r.dados?.itens ?? []).filter((i) => i.tipo !== "pacote" && i.situacao === "ativo")),
    );
    void pedir<{ categorias: CategoriaFinanceira[] }>("GET", "/financeiro/categorias").then((r) =>
      setCategorias(
        (r.dados?.categorias ?? []).filter((c) => c.tipo === "receita" && c.situacao === "ativa"),
      ),
    );
  }, []);
  useEffect(() => {
    if (k) return;
    const q = textoDoContato.trim().length >= 2 ? `?texto=${encodeURIComponent(textoDoContato.trim())}` : "";
    const t = setTimeout(() => {
      void pedir<{ contatos: ResumoDoContato[] }>("GET", `/contatos${q}`).then((r) => {
        const lista = r.dados?.contatos ?? [];
        setContatos(lista);
        if (!contato && lista[0] && q) setContato(lista[0].id);
      });
    }, 250);
    return () => clearTimeout(t);
  }, [textoDoContato, k, contato]);

  const mudarItem = (n: number, campo: keyof LinhaDeItem, valor: string) =>
    setItens((l) =>
      l.map((x, i) => {
        if (i !== n) return x;
        const novo = { ...x, [campo]: valor };
        if (campo === "itemId") {
          const doCatalogo = catalogo.find((c) => c.id === valor);
          if (doCatalogo) {
            novo.nome = doCatalogo.nome;
            novo.preco = (doCatalogo.precoCentavos / 100).toLocaleString("pt-BR", {
              minimumFractionDigits: 2,
            });
          }
        }
        return novo;
      }),
    );

  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const linhas = [];
    for (const i of itens) {
      const preco = centavosDoTexto(i.preco);
      const quantidade = Number(i.quantidade.replace(",", "."));
      if (!i.nome.trim() || preco === null || !(quantidade > 0))
        return aoErrar("Confira os itens: cada um precisa de nome, quantidade e preço.");
      linhas.push({
        ...(i.itemId ? { itemId: i.itemId } : {}),
        nome: i.nome.trim(),
        quantidade,
        precoCentavos: preco,
      });
    }
    const corpo: Record<string, unknown> = {
      titulo: String(f.get("titulo")).trim(),
      itens: linhas,
      diaDoVencimento: Number(f.get("dia")),
      diasDeAntecedencia: Number(f.get("antecedencia")),
      mandarCobranca: f.get("mandarCobranca") === "on",
      formaDePagamento: String(f.get("forma")) as FormaDePagamento,
      reguaId: String(f.get("regua") ?? "") || null,
      canaisDaCobranca: canaisDoValor(String(f.get("canais") ?? "")),
      categoriaId: String(f.get("categoria") ?? "") || null,
      reajuste,
      reajustePercentual:
        reajuste === "percentual" ? Number(String(f.get("percentual")).replace(",", ".")) : null,
      indiceDoReajuste: reajuste === "indice" ? String(f.get("indice")).trim() : null,
      mesDoReajuste: reajuste === "nenhum" ? null : Number(f.get("mesDoReajuste")),
      observacoes: String(f.get("observacoes") ?? "").trim() || null,
    };
    if (semPrazo) corpo.fimDaVigencia = null;
    else {
      const meses = Number(f.get("meses"));
      corpo.mesesDeVigencia = meses;
      corpo.renovacaoAutomatica = f.get("renova") === "on";
      if (k && !k.fimDaVigencia) {
        // Passou a ter prazo: os meses contados do início, menos um dia.
        const fim = new Date(`${somarMeses(k.inicio, meses)}T00:00:00Z`);
        fim.setUTCDate(fim.getUTCDate() - 1);
        corpo.fimDaVigencia = fim.toISOString().slice(0, 10);
      }
    }
    if (!k) {
      if (!contato) return aoErrar("Escolha o cliente.");
      corpo.contatoId = contato;
      corpo.periodicidade = String(f.get("periodicidade")) as Periodicidade;
      corpo.inicio = String(f.get("inicio"));
    }
    setOcupado(true);
    const r = await pedir<{ contrato: Contrato }>(
      "POST",
      k ? `/financeiro/contratos/${k.id}` : "/financeiro/contratos",
      corpo,
    );
    setOcupado(false);
    if (!r.ok || !r.dados) return aoErrar(r.mensagem ?? "Não deu certo. Tente de novo.");
    aoSalvar(r.dados.contrato, k ? "Contrato salvo." : "Contrato criado.");
  }

  const hoje = new Date().toISOString().slice(0, 10);
  return (
    <form
      className="grid gap-3 rounded-md border border-linha p-3 md:grid-cols-2"
      onSubmit={(e) => void salvar(e)}
    >
      <Campo
        id="contrato-titulo"
        name="titulo"
        rotulo="Título"
        maxLength={200}
        required
        defaultValue={k?.titulo ?? ""}
      />
      {k ? (
        <p className="self-end text-sm">Cliente: {k.contatoNome}</p>
      ) : (
        <div className="grid gap-1.5">
          <Campo
            id="contrato-busca-contato"
            rotulo="Procurar o cliente"
            value={textoDoContato}
            onChange={(e) => setTextoDoContato(e.target.value)}
          />
          <select
            aria-label="Cliente"
            className="h-11 rounded-md border border-linha bg-cartao px-3 text-base"
            value={contato}
            onChange={(e) => setContato(e.target.value)}
          >
            <option value="">Escolha o cliente</option>
            {contatoId && !contatos.some((c) => c.id === contatoId) && (
              <option value={contatoId}>O contato de onde você veio</option>
            )}
            {contatos.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </select>
        </div>
      )}
      <fieldset className="grid gap-2 md:col-span-2">
        <legend className="mb-1 text-sm font-medium">Itens de cada período</legend>
        {itens.map((i, n) => (
          <div key={n} className="grid gap-2 sm:grid-cols-[2fr_2fr_1fr_1fr_auto] sm:items-end">
            <Seletor
              id={`contrato-item-${n}`}
              rotulo="Do catálogo"
              value={i.itemId}
              onChange={(e) => mudarItem(n, "itemId", e.target.value)}
            >
              <option value="">Escrever à mão</option>
              {catalogo.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </Seletor>
            <Campo
              id={`contrato-item-nome-${n}`}
              rotulo="Nome"
              value={i.nome}
              maxLength={200}
              onChange={(e) => mudarItem(n, "nome", e.target.value)}
            />
            <Campo
              id={`contrato-item-quantidade-${n}`}
              rotulo="Quantidade"
              inputMode="decimal"
              value={i.quantidade}
              onChange={(e) => mudarItem(n, "quantidade", e.target.value)}
            />
            <Campo
              id={`contrato-item-preco-${n}`}
              rotulo="Preço (R$)"
              inputMode="decimal"
              value={i.preco}
              onChange={(e) => mudarItem(n, "preco", e.target.value)}
            />
            <Button
              type="button"
              variant="fantasma"
              disabled={itens.length === 1}
              onClick={() => setItens((l) => l.filter((_, x) => x !== n))}
            >
              Tirar
            </Button>
          </div>
        ))}
        <div>
          <Button type="button" variant="contorno" onClick={() => setItens((l) => [...l, linhaVazia()])}>
            Mais um item
          </Button>
        </div>
      </fieldset>
      {!k && (
        <>
          <Seletor
            id="contrato-periodicidade"
            name="periodicidade"
            rotulo="Periodicidade"
            defaultValue="mensal"
          >
            {PERIODICIDADES.map((p) => (
              <option key={p} value={p}>
                {NOMES_DAS_PERIODICIDADES[p]}
              </option>
            ))}
          </Seletor>
          <Campo
            id="contrato-inicio"
            name="inicio"
            type="date"
            rotulo="Início"
            required
            defaultValue={hoje}
          />
        </>
      )}
      <Campo
        id="contrato-dia"
        name="dia"
        type="number"
        min={1}
        max={31}
        rotulo="Dia do vencimento"
        required
        defaultValue={k?.diaDoVencimento ?? 10}
      />
      <Campo
        id="contrato-antecedencia"
        name="antecedencia"
        type="number"
        min={0}
        max={60}
        rotulo="Lançar quantos dias antes"
        required
        defaultValue={k?.diasDeAntecedencia ?? 10}
      />
      <fieldset className="grid gap-2 md:col-span-2">
        <legend className="mb-1 text-sm font-medium">Vigência</legend>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={semPrazo} onChange={(e) => setSemPrazo(e.target.checked)} />
          Sem prazo (vale até ser encerrado)
        </label>
        {!semPrazo && (
          <div className="grid gap-2 sm:grid-cols-2">
            <Campo
              id="contrato-meses"
              name="meses"
              type="number"
              min={1}
              max={120}
              rotulo="Meses de vigência"
              required
              defaultValue={k?.mesesDeVigencia ?? MESES_DE_VIGENCIA_PADRAO}
            />
            <label className="flex min-h-11 items-center gap-2 self-end text-sm">
              <input type="checkbox" name="renova" defaultChecked={k?.renovacaoAutomatica ?? true} />
              Renovar sozinho no fim
            </label>
          </div>
        )}
      </fieldset>
      <fieldset className="grid gap-2 md:col-span-2 sm:grid-cols-3">
        <legend className="mb-1 text-sm font-medium">Reajuste anual</legend>
        <Seletor
          id="contrato-reajuste"
          rotulo="Reajuste"
          value={reajuste}
          onChange={(e) => setReajuste(e.target.value as TipoDeReajuste)}
        >
          <option value="nenhum">Sem reajuste</option>
          <option value="percentual">Percentual fixo</option>
          <option value="indice">Por índice (IPCA, IGP-M...)</option>
        </Seletor>
        {reajuste === "percentual" && (
          <Campo
            id="contrato-percentual"
            name="percentual"
            rotulo="Percentual (%)"
            inputMode="decimal"
            required
            defaultValue={k?.reajustePercentual?.toLocaleString("pt-BR") ?? ""}
          />
        )}
        {reajuste === "indice" && (
          <Campo
            id="contrato-indice"
            name="indice"
            rotulo="Índice"
            maxLength={40}
            required
            defaultValue={k?.indiceDoReajuste ?? "IPCA"}
          />
        )}
        {reajuste !== "nenhum" && (
          <Seletor
            id="contrato-mes-do-reajuste"
            name="mesDoReajuste"
            rotulo="Mês do reajuste"
            defaultValue={k?.mesDoReajuste ?? new Date().getMonth() + 1}
          >
            {MESES.map((m, n) => (
              <option key={m} value={n + 1}>
                {m}
              </option>
            ))}
          </Seletor>
        )}
      </fieldset>
      <Seletor
        id="contrato-categoria"
        name="categoria"
        rotulo="Categoria da receita"
        defaultValue={k?.categoriaId ?? ""}
      >
        <option value="">Sem categoria</option>
        {categorias.map((c) => (
          <option key={c.id} value={c.id}>
            {c.nome}
          </option>
        ))}
      </Seletor>
      <label className="flex min-h-11 items-center gap-2 self-end text-sm">
        <input type="checkbox" name="mandarCobranca" defaultChecked={k?.mandarCobranca ?? true} />
        Com o Asaas ligado, gerar a cobrança e mandar pela conversa
      </label>
      <Seletor
        id="contrato-forma"
        name="forma"
        rotulo="Forma da cobrança"
        defaultValue={k?.formaDePagamento ?? "o_cliente_escolhe"}
      >
        {FORMAS_DE_PAGAMENTO.map((x) => (
          <option key={x} value={x}>
            {NOMES_DAS_FORMAS[x]}
          </option>
        ))}
      </Seletor>
      <Seletor id="contrato-regua" name="regua" rotulo="Régua de cobrança" defaultValue={k?.reguaId ?? ""}>
        <option value="">A padrão da empresa</option>
        {reguas
          .filter((r) => !r.padrao || r.id === k?.reguaId)
          .map((r) => (
            <option key={r.id} value={r.id}>
              {r.nome}
              {r.ativa ? "" : " (desligada)"}
            </option>
          ))}
      </Seletor>
      <SeletorDeCanais
        id="contrato-canais"
        name="canais"
        rotulo="Canais da cobrança"
        herdar="Os do funil ou da empresa"
        canais={k?.canaisDaCobranca ?? null}
      />
      <Campo
        id="contrato-observacoes"
        name="observacoes"
        rotulo="Observações (opcional)"
        maxLength={2000}
        defaultValue={k?.observacoes ?? ""}
      />
      <div className="flex justify-end gap-2 md:col-span-2">
        <Button type="button" variant="contorno" onClick={aoFechar}>
          Voltar
        </Button>
        <Button type="submit" disabled={ocupado}>
          {k ? "Salvar" : "Criar contrato"}
        </Button>
      </div>
    </form>
  );
}

/** Os contratos do contato, na ficha dele (só para quem vê o financeiro). */
export function ContratosDoContato({
  contatoId,
  podeCriar = true,
}: {
  contatoId: string;
  podeCriar?: boolean;
}) {
  const [lista, setLista] = useState<Contrato[] | null>(null);
  useEffect(() => {
    void pedir<{ contratos: Contrato[] }>("GET", `/financeiro/contratos?contatoId=${contatoId}`).then((r) =>
      setLista(r.ok && r.dados ? r.dados.contratos : null),
    );
  }, [contatoId]);
  if (lista === null) return null;
  return (
    <Card className="gap-2">
      <CardTitulo>Contratos</CardTitulo>
      {lista.length === 0 ? (
        <CardDescricao>Nenhum contrato recorrente com este contato.</CardDescricao>
      ) : (
        <ul className="grid gap-1 text-sm">
          {lista.map((k) => (
            <li key={k.id}>
              <a
                href={`/financeiro/contratos?id=${k.id}`}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border-t border-linha py-2 first:border-t-0 hover:bg-suave"
              >
                <span className="grid min-w-0 flex-1">
                  <span className="truncate">{k.titulo}</span>
                  <span className="text-xs text-texto-2">
                    {textoDaRecorrencia(k)} · {NOMES_DAS_SITUACOES_DO_CONTRATO[k.situacao]}
                  </span>
                </span>
                <span className="font-medium">{dinheiroParaMostrar(k.valorCentavos, k.moeda)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {podeCriar && (
        <a
          className="text-sm underline-offset-2 hover:underline"
          href={`/financeiro/contratos?contatoId=${contatoId}`}
        >
          Novo contrato com este contato
        </a>
      )}
    </Card>
  );
}
