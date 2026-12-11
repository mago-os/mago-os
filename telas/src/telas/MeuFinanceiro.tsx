/**
 * Meu financeiro (M10-02, decisão 0085), para toda pessoa da empresa: pedir reembolso com o comprovante, acompanhar
 * cada pedido e guardar os dados para receber. E Financeiro > Reembolsos, para quem aprova: os pedidos, o
 * comprovante, os dados para receber (só com os dados sensíveis) e aprovar (vira conta a pagar) ou recusar.
 */
import {
  type CategoriaFinanceira,
  type ContaFinanceira,
  type DadosParaReceber,
  DIAS_PADRAO_PARA_PAGAR_O_REEMBOLSO,
  dinheiroParaMostrar,
  NOMES_DAS_SITUACOES_DO_REEMBOLSO,
  NOMES_DOS_TIPOS_DE_CHAVE_PIX,
  type Reembolso,
  type SituacaoDoReembolso,
  TAMANHO_MAXIMO_DO_COMPROVANTE,
  TIPOS_DE_CHAVE_PIX,
  TIPOS_DE_COMPROVANTE,
  type TipoDeComprovante,
} from "@mago-os/contratos";
import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { cn } from "@/lib/utils";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { centavosDoTexto } from "./Catalogo";
import { Cabecalho, lerArquivo, MenuDoFinanceiro, Seletor } from "./Lancamentos";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

const hoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const daquiA = (dias: number) => {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const dia = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");

const COR: Record<SituacaoDoReembolso, string> = {
  enviado: "bg-suave text-texto-2",
  aprovado: "bg-suave text-tinta",
  recusado: "bg-perigo/10 text-perigo",
  pago: "bg-ok/10 text-ok-texto",
};

function Situacao({ s }: { s: SituacaoDoReembolso }) {
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", COR[s])}>
      {NOMES_DAS_SITUACOES_DO_REEMBOLSO[s]}
    </span>
  );
}

/** O que acontece com o pedido, numa linha. */
function andamento(r: Reembolso): string {
  if (r.situacao === "enviado") return "Esperando a decisão do financeiro.";
  if (r.situacao === "aprovado") return `Aprovado. Pagamento previsto até ${dia(r.pagarAte)}.`;
  if (r.situacao === "pago") return `Pago em ${dia(r.pagoEm)}.`;
  return `Recusado: ${r.motivoDaRecusa ?? ""}`;
}

function PedirReembolso({ aoPedir, aoFechar }: { aoPedir: () => void; aoFechar: () => void }) {
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const valor = centavosDoTexto(String(f.get("valor") ?? ""));
    if (!valor) {
      setMensagem({ tipo: "erro", texto: "Escreva o valor, por exemplo 45,90." });
      return;
    }
    const arquivo = f.get("comprovante");
    if (!(arquivo instanceof File) || arquivo.size === 0) {
      setMensagem({ tipo: "erro", texto: "Anexe a foto ou o PDF do comprovante." });
      return;
    }
    if (!(TIPOS_DE_COMPROVANTE as readonly string[]).includes(arquivo.type)) {
      setMensagem({
        tipo: "erro",
        texto: "O comprovante precisa ser uma foto (JPG, PNG ou WebP) ou um PDF.",
      });
      return;
    }
    if (arquivo.size > TAMANHO_MAXIMO_DO_COMPROVANTE) {
      setMensagem({ tipo: "erro", texto: "O comprovante precisa ter até 25 MB." });
      return;
    }
    setEnviando(true);
    const r = await pedir<Reembolso>("POST", "/meu-financeiro/reembolsos", {
      descricao: String(f.get("descricao") ?? ""),
      valorCentavos: valor,
      gastoEm: String(f.get("gastoEm") ?? ""),
      comprovante: {
        nome: arquivo.name,
        tipo: arquivo.type as TipoDeComprovante,
        arquivo: await lerArquivo(arquivo),
      },
    });
    setEnviando(false);
    if (!r.ok) {
      setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." });
      return;
    }
    aoPedir();
  }

  return (
    <Card className="grid gap-3">
      <Cabecalho titulo="Pedir reembolso" aoFechar={aoFechar} />
      {mensagem && <Aviso {...mensagem} />}
      <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => void enviar(e)}>
        <div className="md:col-span-2">
          <Campo
            id="reembolso-descricao"
            name="descricao"
            rotulo="O que você pagou"
            placeholder="Ex.: Uber para a reunião com o cliente"
            required
            maxLength={300}
          />
        </div>
        <Campo
          id="reembolso-valor"
          name="valor"
          rotulo="Valor"
          inputMode="decimal"
          placeholder="0,00"
          required
        />
        <Campo
          id="reembolso-data"
          name="gastoEm"
          rotulo="Dia do gasto"
          type="date"
          defaultValue={hoje()}
          max={hoje()}
          required
        />
        <div className="grid gap-1.5 md:col-span-2">
          <label htmlFor="reembolso-comprovante" className="text-sm font-medium">
            Comprovante (foto ou PDF)
          </label>
          <input
            id="reembolso-comprovante"
            name="comprovante"
            type="file"
            accept={TIPOS_DE_COMPROVANTE.join(",")}
            required
            className="text-sm"
          />
        </div>
        <div className="flex justify-end gap-2 md:col-span-2">
          <Button type="button" variant="contorno" onClick={aoFechar}>
            Cancelar
          </Button>
          <Button type="submit" disabled={enviando}>
            {enviando ? "Enviando..." : "Pedir reembolso"}
          </Button>
        </div>
      </form>
    </Card>
  );
}

const SEM_DADOS: DadosParaReceber = {
  tipoDaChavePix: null,
  chavePix: null,
  banco: null,
  agencia: null,
  conta: null,
  titular: null,
};

function DadosParaReceberForm({ dados, aoSalvar }: { dados: DadosParaReceber | null; aoSalvar: () => void }) {
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const d = dados ?? SEM_DADOS;

  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (k: string) => String(f.get(k) ?? "").trim() || null;
    const r = await pedir("POST", "/meu-financeiro/dados-para-receber", {
      tipoDaChavePix: v("tipoDaChavePix"),
      chavePix: v("chavePix"),
      banco: v("banco"),
      agencia: v("agencia"),
      conta: v("conta"),
      titular: v("titular"),
    });
    setMensagem(
      r.ok ? { tipo: "ok", texto: "Dados salvos." } : { tipo: "erro", texto: r.mensagem ?? "Não deu certo." },
    );
    if (r.ok) aoSalvar();
  }

  async function apagar() {
    const r = await pedir("DELETE", "/meu-financeiro/dados-para-receber");
    setMensagem(
      r.ok
        ? { tipo: "ok", texto: "Dados apagados." }
        : { tipo: "erro", texto: r.mensagem ?? "Não deu certo." },
    );
    if (r.ok) aoSalvar();
  }

  return (
    <Card className="grid gap-3">
      <CardTitulo>Como receber</CardTitulo>
      <CardDescricao>
        A sua chave Pix ou a sua conta, para o financeiro pagar os reembolsos. Só você e quem cuida do
        financeiro veem.
      </CardDescricao>
      {mensagem && <Aviso {...mensagem} />}
      <form key={JSON.stringify(d)} className="grid gap-3 md:grid-cols-2" onSubmit={(e) => void salvar(e)}>
        <Seletor
          id="pix-tipo"
          name="tipoDaChavePix"
          rotulo="Tipo da chave Pix"
          defaultValue={d.tipoDaChavePix ?? ""}
        >
          <option value="">Sem chave Pix</option>
          {TIPOS_DE_CHAVE_PIX.map((t) => (
            <option key={t} value={t}>
              {NOMES_DOS_TIPOS_DE_CHAVE_PIX[t]}
            </option>
          ))}
        </Seletor>
        <Campo
          id="pix-chave"
          name="chavePix"
          rotulo="Chave Pix"
          defaultValue={d.chavePix ?? ""}
          maxLength={140}
        />
        <Campo id="conta-banco" name="banco" rotulo="Banco" defaultValue={d.banco ?? ""} maxLength={100} />
        <Campo
          id="conta-agencia"
          name="agencia"
          rotulo="Agência"
          defaultValue={d.agencia ?? ""}
          maxLength={20}
        />
        <Campo id="conta-numero" name="conta" rotulo="Conta" defaultValue={d.conta ?? ""} maxLength={30} />
        <Campo
          id="conta-titular"
          name="titular"
          rotulo="Titular (se não for você)"
          defaultValue={d.titular ?? ""}
          maxLength={200}
        />
        <div className="flex justify-end gap-2 md:col-span-2">
          {dados && (
            <Button type="button" variant="contorno" onClick={() => void apagar()}>
              Apagar
            </Button>
          )}
          <Button type="submit">Salvar</Button>
        </div>
      </form>
    </Card>
  );
}

export function MeuFinanceiro() {
  const [reembolsos, setReembolsos] = useState<Reembolso[] | null>(null);
  const [dados, setDados] = useState<DadosParaReceber | null>(null);
  const [novo, setNovo] = useState(false);
  const [mensagem, setMensagem] = useState<Mensagem>(null);

  const carregar = useCallback(async () => {
    const r = await pedir<{ reembolsos: Reembolso[]; dadosParaReceber: DadosParaReceber | null }>(
      "GET",
      "/meu-financeiro",
    );
    if (r.ok && r.dados) {
      setReembolsos(r.dados.reembolsos);
      setDados(r.dados.dadosParaReceber);
    } else setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." });
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  return (
    <main className="mx-auto grid max-w-3xl gap-4 px-4 py-5 md:py-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="text-2xl font-bold tracking-tight">Meu financeiro</h1>
          <p className="text-texto-2">
            Peça o reembolso do que você pagou pela empresa e acompanhe cada pedido.
          </p>
        </div>
        <Button onClick={() => setNovo(true)}>
          <Plus /> Pedir reembolso
        </Button>
      </header>
      {mensagem && <Aviso {...mensagem} />}
      {novo && (
        <PedirReembolso
          aoFechar={() => setNovo(false)}
          aoPedir={() => {
            setNovo(false);
            setMensagem({ tipo: "ok", texto: "Pedido enviado. O financeiro foi avisado." });
            void carregar();
          }}
        />
      )}
      <section className="grid gap-2">
        <h2 className="text-lg font-semibold">Meus pedidos</h2>
        {reembolsos === null ? (
          <p className="text-texto-2">Carregando...</p>
        ) : reembolsos.length === 0 ? (
          <Card>
            <CardDescricao>Você ainda não pediu nenhum reembolso.</CardDescricao>
          </Card>
        ) : (
          <Card className="p-0">
            <ul className="divide-y divide-linha">
              {reembolsos.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="truncate font-medium">{r.descricao}</span>
                    <span className="text-xs text-texto-2">
                      Gasto em {dia(r.gastoEm)} · {andamento(r)}
                    </span>
                    <a
                      className="text-xs text-texto-2 underline underline-offset-2"
                      href={`/api/meu-financeiro/reembolsos/${r.id}/comprovante`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Ver comprovante
                    </a>
                  </span>
                  <span className="font-medium">{dinheiroParaMostrar(r.valorCentavos, r.moeda)}</span>
                  <Situacao s={r.situacao} />
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>
      <DadosParaReceberForm dados={dados} aoSalvar={() => void carregar()} />
    </main>
  );
}

const VISOES = [
  { id: "enviado", nome: "Esperando decisão" },
  { id: "aprovado", nome: "Aprovados (a pagar)" },
  { id: "pago", nome: "Pagos" },
  { id: "recusado", nome: "Recusados" },
  { id: "", nome: "Todos" },
] as const;

interface Detalhe {
  reembolso: Reembolso;
  dadosParaReceber: DadosParaReceber | null;
  podeVerDadosParaReceber: boolean;
}

function DetalheDoReembolso({
  id,
  aoMudar,
  aoFechar,
}: {
  id: string;
  aoMudar: () => void;
  aoFechar: () => void;
}) {
  const [detalhe, setDetalhe] = useState<Detalhe | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [contas, setContas] = useState<ContaFinanceira[]>([]);
  const [categorias, setCategorias] = useState<CategoriaFinanceira[]>([]);
  const [recusando, setRecusando] = useState(false);

  const carregar = useCallback(async () => {
    const r = await pedir<Detalhe>("GET", `/financeiro/reembolsos/${id}`);
    if (r.ok && r.dados) setDetalhe(r.dados);
    else setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." });
  }, [id]);
  useEffect(() => {
    void carregar();
    void pedir<{ contas: ContaFinanceira[] }>("GET", "/financeiro/contas").then((r) => {
      if (r.ok && r.dados) setContas(r.dados.contas.filter((c) => c.situacao === "ativa"));
    });
    void pedir<{ categorias: CategoriaFinanceira[] }>("GET", "/financeiro/categorias").then((r) => {
      if (r.ok && r.dados)
        setCategorias(r.dados.categorias.filter((c) => c.tipo === "despesa" && c.situacao === "ativa"));
    });
  }, [carregar]);

  async function decidir(corpo: Record<string, unknown>) {
    const r = await pedir<Reembolso>("POST", `/financeiro/reembolsos/${id}/decidir`, corpo);
    if (!r.ok) {
      setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." });
      return;
    }
    setMensagem({
      tipo: "ok",
      texto:
        corpo.decisao === "aprovar"
          ? "Aprovado. A conta a pagar foi lançada com você como responsável."
          : "Recusado. A pessoa foi avisada.",
    });
    setRecusando(false);
    aoMudar();
    await carregar();
  }

  if (!detalhe)
    return (
      <Card className="grid gap-3">
        <Cabecalho titulo="Pedido de reembolso" aoFechar={aoFechar} />
        {mensagem ? <Aviso {...mensagem} /> : <p className="text-texto-2">Carregando...</p>}
      </Card>
    );
  const { reembolso: r, dadosParaReceber: d } = detalhe;
  const moedaDaConta = contas.filter((c) => c.moeda === r.moeda);

  return (
    <Card className="grid gap-4">
      <Cabecalho titulo={r.descricao} aoFechar={aoFechar} />
      {mensagem && <Aviso {...mensagem} />}
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xl font-bold">{dinheiroParaMostrar(r.valorCentavos, r.moeda)}</span>
        <Situacao s={r.situacao} />
        <span className="text-sm text-texto-2">
          {r.pessoaNome} · gasto em {dia(r.gastoEm)}
        </span>
      </div>
      <p className="text-sm">{andamento(r)}</p>
      <a
        className="text-sm underline underline-offset-2"
        href={`/api/financeiro/reembolsos/${r.id}/comprovante`}
        target="_blank"
        rel="noreferrer"
      >
        Ver comprovante ({r.comprovante.nome})
      </a>
      <div className="rounded-md border border-linha p-3 text-sm">
        <p className="font-medium">Como receber</p>
        {!detalhe.podeVerDadosParaReceber ? (
          <p className="text-texto-2">
            Só quem vê os dados sensíveis do financeiro vê os dados para receber.
          </p>
        ) : !d ? (
          <p className="text-texto-2">
            A pessoa ainda não preencheu os dados para receber em Meu financeiro.
          </p>
        ) : (
          <ul className="text-texto-2">
            {d.chavePix && (
              <li>
                Pix ({d.tipoDaChavePix ? NOMES_DOS_TIPOS_DE_CHAVE_PIX[d.tipoDaChavePix] : ""}): {d.chavePix}
              </li>
            )}
            {d.conta && (
              <li>
                {d.banco ?? "Banco"} · agência {d.agencia ?? "?"} · conta {d.conta}
              </li>
            )}
            {d.titular && <li>Titular: {d.titular}</li>}
          </ul>
        )}
      </div>
      {r.situacao === "enviado" && !recusando && (
        <form
          className="grid gap-3 rounded-md border border-linha p-3 md:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const corpo: Record<string, unknown> = {
              decisao: "aprovar",
              pagarAte: String(f.get("pagarAte") ?? ""),
            };
            const conta = String(f.get("contaId") ?? "");
            if (conta) corpo.contaId = conta;
            const categoria = String(f.get("categoriaId") ?? "");
            if (categoria) corpo.categoriaId = categoria;
            void decidir(corpo);
          }}
        >
          <Campo
            id="reembolso-pagar-ate"
            name="pagarAte"
            rotulo="Pagar até"
            type="date"
            min={hoje()}
            defaultValue={daquiA(DIAS_PADRAO_PARA_PAGAR_O_REEMBOLSO)}
            required
          />
          <Seletor id="reembolso-conta" name="contaId" rotulo="Conta" defaultValue="">
            <option value="">Escolher no pagamento</option>
            {moedaDaConta.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </Seletor>
          <Seletor
            id="reembolso-categoria"
            name="categoriaId"
            rotulo="Categoria"
            defaultValue={r.categoriaId ?? ""}
          >
            <option value="">Sem categoria</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {"  ".repeat(c.nivel - 1)}
                {c.nome}
              </option>
            ))}
          </Seletor>
          <div className="flex justify-end gap-2 md:col-span-3">
            <Button type="button" variant="contorno" onClick={() => setRecusando(true)}>
              Recusar
            </Button>
            <Button type="submit">Aprovar</Button>
          </div>
        </form>
      )}
      {r.situacao === "enviado" && recusando && (
        <form
          className="grid gap-3 rounded-md border border-linha p-3"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void decidir({ decisao: "recusar", motivo: String(f.get("motivo") ?? "") });
          }}
        >
          <Campo id="reembolso-motivo" name="motivo" rotulo="Por que recusar" required maxLength={500} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="contorno" onClick={() => setRecusando(false)}>
              Voltar
            </Button>
            <Button type="submit" variant="perigo">
              Recusar pedido
            </Button>
          </div>
        </form>
      )}
      {r.lancamentoId && (
        <a className="text-sm underline underline-offset-2" href="/financeiro/a-pagar">
          Ver em A pagar
        </a>
      )}
    </Card>
  );
}

export function Reembolsos({ verSaldos = false }: { verSaldos?: boolean }) {
  const [visao, setVisao] = useState<(typeof VISOES)[number]["id"]>("enviado");
  const [lista, setLista] = useState<Reembolso[] | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);

  const carregar = useCallback(async () => {
    const r = await pedir<{ reembolsos: Reembolso[] }>(
      "GET",
      `/financeiro/reembolsos${visao ? `?situacoes=${visao}` : ""}`,
    );
    if (r.ok && r.dados) setLista(r.dados.reembolsos);
    else setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." });
  }, [visao]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  return (
    <main className="mx-auto grid max-w-4xl gap-4 px-4 py-5 md:py-8">
      <header className="grid gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Reembolsos</h1>
        <p className="text-texto-2">
          Os pedidos da equipe. Aprovado vira uma conta a pagar com você como responsável.
        </p>
        <MenuDoFinanceiro atual="reembolsos" podeAprovar verSaldos={verSaldos} />
      </header>
      {mensagem && <Aviso {...mensagem} />}
      {aberto && (
        <DetalheDoReembolso
          key={aberto}
          id={aberto}
          aoMudar={() => void carregar()}
          aoFechar={() => setAberto(null)}
        />
      )}
      <div className="max-w-xs">
        <Seletor
          id="reembolsos-situacao"
          rotulo="Situação"
          value={visao}
          onChange={(e) => setVisao(e.target.value as typeof visao)}
        >
          {VISOES.map((v) => (
            <option key={v.id} value={v.id}>
              {v.nome}
            </option>
          ))}
        </Seletor>
      </div>
      {lista === null ? (
        <p className="text-texto-2">Carregando...</p>
      ) : lista.length === 0 ? (
        <Card>
          <CardDescricao>Nenhum pedido por aqui.</CardDescricao>
        </Card>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-linha">
            {lista.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left hover:bg-fundo"
                  onClick={() => {
                    setAberto(r.id);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                >
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="truncate font-medium">{r.descricao}</span>
                    <span className="text-xs text-texto-2">
                      {r.pessoaNome} · gasto em {dia(r.gastoEm)}
                    </span>
                  </span>
                  <span className="font-medium">{dinheiroParaMostrar(r.valorCentavos, r.moeda)}</span>
                  <Situacao s={r.situacao} />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </main>
  );
}
