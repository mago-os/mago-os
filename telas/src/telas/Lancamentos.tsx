/**
 * Financeiro > A pagar e A receber (M10-02, decisão 0085): a lista com filtros e os totais por moeda, lançar (uma vez
 * ou parcelado, ou repetindo todo mês) e o lançamento aberto, com as parcelas, as baixas (dar baixa e estornar), os comprovantes, mudar e
 * cancelar. O servidor decide o que a pessoa vê (o membro da área, só os seus) e pede o segundo fator para pagamentos.
 */
import {
  type Baixa,
  type CamposDoFormulario,
  type CategoriaFinanceira,
  type Comprovante,
  type ContaFinanceira,
  dinheiroParaMostrar,
  filtrosDoEndereco,
  type Lancamento,
  type LancamentoCompleto,
  MAXIMO_DE_COMPROVANTES,
  NOMES_DAS_SITUACOES_DO_LANCAMENTO,
  type SituacaoDoLancamento,
  TAMANHO_MAXIMO_DO_COMPROVANTE,
  TIPOS_DE_COMPROVANTE,
  type TipoDeComprovante,
  type TotalDaMoeda,
} from "@mago-os/contratos";
import { Paperclip, Plus, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { listarPessoas, type PessoaDaEmpresa } from "@/acesso";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { cn } from "@/lib/utils";
import { irPara } from "@/navegacao";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { centavosDoTexto } from "./Catalogo";
import { CobrancaDoLancamento, EmailsDoLancamento } from "./Cobrancas";
import { EscolherContato } from "./Contatos";
import { AVISO_DO_RASCUNHO_VENCIDO, AvisoDoRascunho, useContatoSugerido, useRascunho } from "./Rascunho";
import { ReguaDaConta } from "./Reguas";

type Tipo = "despesa" | "receita";
type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;
type Moeda = Lancamento["moeda"];

const seletor = "h-11 rounded-md border border-linha bg-cartao px-3 text-base";
const hoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const dia = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");
const dinheiro = (c: number, m: Moeda) => dinheiroParaMostrar(c, m);

const VISOES = [
  { id: "abertos", nome: "Em aberto e atrasados", situacoes: "em_aberto,atrasado" },
  { id: "atrasados", nome: "Atrasados", situacoes: "atrasado" },
  { id: "pagos", nome: "Pagos", situacoes: "pago" },
  { id: "cancelados", nome: "Cancelados", situacoes: "cancelado" },
  { id: "todos", nome: "Todos (menos cancelados)", situacoes: "" },
] as const;

const COR_DA_SITUACAO: Record<SituacaoDoLancamento, string> = {
  em_aberto: "bg-suave text-texto-2",
  atrasado: "bg-perigo/10 text-perigo",
  pago: "bg-ok/10 text-ok-texto",
  cancelado: "bg-suave text-texto-2 line-through",
};

export function Situacao({ s }: { s: SituacaoDoLancamento }) {
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", COR_DA_SITUACAO[s])}>
      {NOMES_DAS_SITUACOES_DO_LANCAMENTO[s]}
    </span>
  );
}

export function Seletor({
  id,
  rotulo,
  children,
  ...props
}: React.ComponentProps<"select"> & { id: string; rotulo: string }) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {rotulo}
      </label>
      <select id={id} className={seletor} {...props}>
        {children}
      </select>
    </div>
  );
}

export function Cabecalho({ titulo, aoFechar }: { titulo: string; aoFechar: () => void }) {
  return (
    <div className="flex items-start justify-between gap-2">
      <CardTitulo>{titulo}</CardTitulo>
      <Button variant="fantasma" size="icone" aria-label="Fechar" onClick={aoFechar}>
        <X />
      </Button>
    </div>
  );
}

/** Os cadastros que os formulários usam (categorias do tipo, contas ativas e pessoas ativas). */
function useCadastros(tipo: Tipo) {
  const [categorias, setCategorias] = useState<CategoriaFinanceira[]>([]);
  const [contas, setContas] = useState<ContaFinanceira[]>([]);
  const [pessoas, setPessoas] = useState<PessoaDaEmpresa[]>([]);
  useEffect(() => {
    void pedir<{ categorias: CategoriaFinanceira[] }>("GET", `/financeiro/categorias?tipo=${tipo}`).then(
      (r) => {
        if (r.ok && r.dados) setCategorias(r.dados.categorias);
      },
    );
    void pedir<{ contas: ContaFinanceira[] }>("GET", "/financeiro/contas").then((r) => {
      if (r.ok && r.dados) setContas(r.dados.contas);
    });
    void listarPessoas().then((p) => setPessoas((p ?? []).filter((x) => x.situacao === "ativo")));
  }, [tipo]);
  return { categorias, contas, pessoas };
}

function NovoLancamento({
  tipo,
  aoLancar,
  aoFechar,
  inicial,
}: {
  tipo: Tipo;
  aoLancar: (texto: string) => void;
  aoFechar: () => void;
  /** M12-17: os campos que o coordenador sugeriu. */
  inicial?: CamposDoFormulario;
}) {
  const { categorias, contas, pessoas } = useCadastros(tipo);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [enviando, setEnviando] = useState(false);
  const [moeda, setMoeda] = useState<Moeda>("BRL");
  const [repetir, setRepetir] = useState(false);
  // O cliente (receita) ou o fornecedor (despesa): é por ele que a cobrança, os e-mails e o portal chegam à pessoa.
  const [contato, setContato] = useState<{ id: string; nome: string } | null>(null);
  const sugerido = useContatoSugerido(inicial?.contatoId);
  useEffect(() => {
    if (sugerido) setContato(sugerido);
  }, [sugerido]);
  const moedas = [...new Set<Moeda>(["BRL", ...contas.map((c) => c.moeda)])];

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const valor = centavosDoTexto(String(f.get("valor") ?? ""));
    if (!valor) {
      setMensagem({ tipo: "erro", texto: "Escreva o valor, por exemplo 1.500,00." });
      return;
    }
    const parcelas = Number(f.get("parcelas") || 1);
    const corpo: Record<string, unknown> = {
      tipo,
      descricao: String(f.get("descricao") ?? ""),
      valorCentavos: valor,
      moeda,
      vencimento: String(f.get("vencimento") ?? ""),
    };
    for (const k of ["categoriaId", "contaId", "responsavelId", "observacoes"]) {
      const v = String(f.get(k) ?? "").trim();
      if (v) corpo[k] = v;
    }
    if (contato) corpo.contatoId = contato.id;
    if (repetir) corpo.repetirTodoMes = true;
    else if (parcelas > 1) corpo.parcelas = parcelas;
    setEnviando(true);
    const r = await pedir<{ ids: string[] }>("POST", "/financeiro/lancamentos", corpo);
    setEnviando(false);
    if (!r.ok || !r.dados) {
      setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." });
      return;
    }
    aoLancar(
      repetir
        ? `Lançado e repetindo todo mês (${r.dados.ids.length} ${r.dados.ids.length > 1 ? "meses lançados" : "mês lançado"} por enquanto).`
        : r.dados.ids.length > 1
          ? `Lançado em ${r.dados.ids.length} parcelas.`
          : "Lançado.",
    );
  }

  return (
    <Card className="grid gap-3">
      <Cabecalho
        titulo={tipo === "despesa" ? "Nova conta a pagar" : "Nova conta a receber"}
        aoFechar={aoFechar}
      />
      {inicial && <AvisoDoRascunho />}
      {mensagem && <Aviso {...mensagem} />}
      <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => void enviar(e)}>
        <div className="md:col-span-2">
          <Campo
            id="lanc-descricao"
            name="descricao"
            rotulo="Descrição"
            required
            maxLength={200}
            defaultValue={inicial?.descricao ?? ""}
          />
        </div>
        <div className="md:col-span-2">
          {contato ? (
            <div className="grid gap-1.5">
              <span className="text-sm font-medium">{tipo === "despesa" ? "Fornecedor" : "Cliente"}</span>
              <span className="flex items-center gap-2 text-sm">
                {contato.nome}
                <Button type="button" variant="fantasma" size="pequeno" onClick={() => setContato(null)}>
                  Trocar
                </Button>
              </span>
            </div>
          ) : (
            <EscolherContato
              rotulo={tipo === "despesa" ? "Fornecedor (opcional)" : "Cliente (opcional)"}
              aoEscolher={(k) => setContato({ id: k.id, nome: k.nome })}
            />
          )}
        </div>
        <Campo
          id="lanc-valor"
          name="valor"
          rotulo="Valor total"
          inputMode="decimal"
          placeholder="0,00"
          required
          defaultValue={
            inicial?.valorCentavos
              ? (inicial.valorCentavos / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 })
              : ""
          }
        />
        <Seletor
          id="lanc-moeda"
          rotulo="Moeda"
          value={moeda}
          onChange={(e) => setMoeda(e.target.value as Moeda)}
        >
          {moedas.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </Seletor>
        <Campo
          id="lanc-vencimento"
          name="vencimento"
          rotulo="Vencimento"
          type="date"
          defaultValue={inicial?.vencimento ?? hoje()}
          required
        />
        <Campo
          id="lanc-parcelas"
          name="parcelas"
          rotulo="Parcelas (mensais)"
          type="number"
          min={1}
          max={360}
          defaultValue={1}
          disabled={repetir}
        />
        <label className="flex items-center gap-2 text-sm md:col-span-2">
          <input
            id="lanc-repetir"
            type="checkbox"
            checked={repetir}
            onChange={(e) => setRepetir(e.target.checked)}
            className="h-5 w-5"
          />
          Repetir todo mês (aluguel, internet, assinatura): os próximos meses são lançados sozinhos, no mesmo
          dia
        </label>
        <Seletor id="lanc-categoria" name="categoriaId" rotulo="Categoria" defaultValue="">
          <option value="">Sem categoria</option>
          {categorias.map((c) => (
            <option key={c.id} value={c.id}>
              {"  ".repeat(c.nivel - 1)}
              {c.nome}
            </option>
          ))}
        </Seletor>
        <Seletor id="lanc-conta" name="contaId" rotulo="Conta" defaultValue="">
          <option value="">Escolher na baixa</option>
          {contas
            .filter((c) => c.moeda === moeda)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
        </Seletor>
        <Seletor id="lanc-responsavel" name="responsavelId" rotulo="Responsável" defaultValue="">
          <option value="">Eu</option>
          {pessoas.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nome}
            </option>
          ))}
        </Seletor>
        <Campo id="lanc-observacoes" name="observacoes" rotulo="Observações" maxLength={2000} />
        <div className="flex justify-end gap-2 md:col-span-2">
          <Button type="button" variant="contorno" onClick={aoFechar}>
            Cancelar
          </Button>
          <Button type="submit" disabled={enviando}>
            Lançar
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function lerArquivo(arquivo: File): Promise<string> {
  return new Promise((ok, falha) => {
    const leitor = new FileReader();
    leitor.onload = () => ok(String(leitor.result).split(",")[1] ?? "");
    leitor.onerror = () => falha(leitor.error);
    leitor.readAsDataURL(arquivo);
  });
}

function DarBaixa({
  l,
  contas,
  aoFeito,
  avisar,
}: {
  l: Lancamento;
  contas: ContaFinanceira[];
  aoFeito: (c: LancamentoCompleto) => void;
  avisar: (m: Mensagem) => void;
}) {
  const [enviando, setEnviando] = useState(false);
  const falta = l.valorCentavos - l.quitadoCentavos;
  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const corpo: Record<string, unknown> = { pagoEm: String(f.get("pagoEm")) };
    const conta = String(f.get("contaId") ?? "");
    if (conta) corpo.contaId = conta;
    for (const [campo, chave] of [
      ["valorPago", "valorPagoCentavos"],
      ["juros", "jurosCentavos"],
      ["multa", "multaCentavos"],
      ["desconto", "descontoCentavos"],
    ] as const) {
      const texto = String(f.get(campo) ?? "").trim();
      if (!texto) continue;
      const c = centavosDoTexto(texto);
      if (c === null) {
        avisar({ tipo: "erro", texto: "Confira os valores, por exemplo 150,00." });
        return;
      }
      corpo[chave] = c;
    }
    setEnviando(true);
    const r = await pedir<LancamentoCompleto>("POST", `/financeiro/lancamentos/${l.id}/baixas`, corpo);
    setEnviando(false);
    if (!r.ok || !r.dados) {
      avisar({ tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." });
      return;
    }
    avisar({
      tipo: "ok",
      texto: r.dados.lancamento.situacao === "pago" ? "Pago." : "Pagamento parcial registrado.",
    });
    aoFeito(r.dados);
  }
  return (
    <form
      className="grid gap-3 rounded-md border border-linha p-3 md:grid-cols-3"
      onSubmit={(e) => void enviar(e)}
    >
      <p className="text-sm text-texto-2 md:col-span-3">
        Falta {l.tipo === "despesa" ? "pagar" : "receber"} {dinheiro(falta, l.moeda)}. Deixe o valor em branco
        para quitar.
      </p>
      <Campo
        id="baixa-data"
        name="pagoEm"
        rotulo="Data do pagamento"
        type="date"
        defaultValue={hoje()}
        required
      />
      <Seletor id="baixa-conta" name="contaId" rotulo="Conta" defaultValue={l.contaId ?? ""}>
        <option value="">Escolha</option>
        {contas
          .filter((c) => c.moeda === l.moeda)
          .map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
      </Seletor>
      <Campo id="baixa-valor" name="valorPago" rotulo="Valor pago" inputMode="decimal" placeholder="Quitar" />
      <Campo id="baixa-juros" name="juros" rotulo="Juros" inputMode="decimal" placeholder="0,00" />
      <Campo id="baixa-multa" name="multa" rotulo="Multa" inputMode="decimal" placeholder="0,00" />
      <Campo id="baixa-desconto" name="desconto" rotulo="Desconto" inputMode="decimal" placeholder="0,00" />
      <div className="flex justify-end md:col-span-3">
        <Button type="submit" disabled={enviando}>
          Registrar pagamento
        </Button>
      </div>
    </form>
  );
}

function LinhaDaBaixa({
  b,
  moeda,
  contas,
  podeEditar,
  aoEstornar,
}: {
  b: Baixa;
  moeda: Moeda;
  contas: ContaFinanceira[];
  podeEditar: boolean;
  aoEstornar: (b: Baixa) => void;
}) {
  const extras = [
    b.jurosCentavos ? `juros ${dinheiro(b.jurosCentavos, moeda)}` : "",
    b.multaCentavos ? `multa ${dinheiro(b.multaCentavos, moeda)}` : "",
    b.descontoCentavos ? `desconto ${dinheiro(b.descontoCentavos, moeda)}` : "",
  ].filter(Boolean);
  return (
    <li className={cn("flex flex-wrap items-center gap-2 py-2", b.estornadaEm && "text-texto-2")}>
      <span className={cn("font-medium", b.estornadaEm && "line-through")}>
        {dinheiro(b.valorPagoCentavos, moeda)}
      </span>
      <span className="text-sm text-texto-2">
        em {dia(b.pagoEm)} · {contas.find((c) => c.id === b.contaId)?.nome ?? "conta"}
        {extras.length ? ` · ${extras.join(", ")}` : ""}
        {b.automatica ? " · baixa automática pelo Asaas" : ""}
      </span>
      {b.estornadaEm ? (
        <span className="text-sm">Estornada: {b.motivoDoEstorno}</span>
      ) : (
        podeEditar && (
          <Button variant="contorno" size="pequeno" className="ml-auto" onClick={() => aoEstornar(b)}>
            Estornar
          </Button>
        )
      )}
    </li>
  );
}

function DetalheDoLancamento({
  id,
  podeEditar,
  aoMudar,
  aoFechar,
}: {
  id: string;
  podeEditar: boolean;
  aoMudar: () => void;
  aoFechar: () => void;
}) {
  const [completo, setCompleto] = useState<LancamentoCompleto | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  // O e-mail da cobrança mandado agora entra na lista de "E-mails ao cliente" (ajuste da M10-05).
  const [emailsMudaram, setEmailsMudaram] = useState(0);
  const [acao, setAcao] = useState<"baixa" | "mudar" | "cancelar" | null>(null);
  const [contas, setContas] = useState<ContaFinanceira[]>([]);

  const carregar = useCallback(async () => {
    const r = await pedir<LancamentoCompleto>("GET", `/financeiro/lancamentos/${id}`);
    if (r.ok && r.dados) setCompleto(r.dados);
    else setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." });
  }, [id]);
  useEffect(() => {
    void carregar();
    void pedir<{ contas: ContaFinanceira[] }>("GET", "/financeiro/contas").then((r) => {
      if (r.ok && r.dados) setContas(r.dados.contas);
    });
  }, [carregar]);

  const atualizar = (c: LancamentoCompleto) => {
    setCompleto(c);
    setAcao(null);
    aoMudar();
  };

  async function estornar(b: Baixa) {
    const motivo = window.prompt("Por que estornar este pagamento?");
    if (!motivo?.trim()) return;
    const r = await pedir<LancamentoCompleto>("POST", `/financeiro/baixas/${b.id}/estornar`, { motivo });
    if (!r.ok || !r.dados) {
      setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." });
      return;
    }
    setMensagem({ tipo: "ok", texto: "Pagamento estornado." });
    atualizar(r.dados);
  }

  async function anexar(arquivo: File) {
    if (!(TIPOS_DE_COMPROVANTE as readonly string[]).includes(arquivo.type)) {
      setMensagem({ tipo: "erro", texto: "Envie uma imagem (JPEG, PNG ou WebP) ou um PDF." });
      return;
    }
    if (arquivo.size > TAMANHO_MAXIMO_DO_COMPROVANTE) {
      setMensagem({ tipo: "erro", texto: "O comprovante precisa ter até 25 MB." });
      return;
    }
    const r = await pedir<LancamentoCompleto>("POST", `/financeiro/lancamentos/${id}/comprovantes`, {
      nome: arquivo.name,
      tipo: arquivo.type as TipoDeComprovante,
      arquivo: await lerArquivo(arquivo),
    });
    if (!r.ok || !r.dados) {
      setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." });
      return;
    }
    setMensagem({ tipo: "ok", texto: "Comprovante anexado." });
    setCompleto(r.dados);
  }

  async function mudar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!completo) return;
    const f = new FormData(e.currentTarget);
    const l = completo.lancamento;
    const corpo: Record<string, unknown> = { aplicarEm: String(f.get("aplicarEm") || "esta") };
    const descricao = String(f.get("descricao") ?? "").trim();
    if (descricao && descricao !== l.descricao) corpo.descricao = descricao;
    const valor = centavosDoTexto(String(f.get("valor") ?? ""));
    if (valor && valor !== l.valorCentavos) corpo.valorCentavos = valor;
    const vencimento = String(f.get("vencimento") ?? "");
    if (vencimento && vencimento !== l.vencimento) corpo.vencimento = vencimento;
    if (Object.keys(corpo).length === 1) {
      setAcao(null);
      return;
    }
    const r = await pedir("POST", `/financeiro/lancamentos/${id}`, corpo);
    if (!r.ok || !r.dados) {
      setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." });
      return;
    }
    setMensagem({ tipo: "ok", texto: "Lançamento mudado." });
    setAcao(null);
    aoMudar();
    await carregar();
  }

  async function cancelar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const r = await pedir<{ cancelados: string[] }>("POST", `/financeiro/lancamentos/${id}/cancelar`, {
      motivo: String(f.get("motivo") ?? ""),
      aplicarEm: String(f.get("aplicarEm") || "esta"),
    });
    if (!r.ok || !r.dados) {
      setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." });
      return;
    }
    setMensagem({
      tipo: "ok",
      texto:
        r.dados.cancelados.length > 1 ? `${r.dados.cancelados.length} lançamentos cancelados.` : "Cancelado.",
    });
    setAcao(null);
    aoMudar();
    await carregar();
  }

  async function pararDeRepetir() {
    const cancelar = window.confirm(
      "Parar de repetir todo mês. Cancelar também os meses depois deste que já foram lançados e ainda estão em aberto?",
    );
    const r = await pedir<{ encerrou: boolean; cancelados: string[] }>(
      "POST",
      `/financeiro/lancamentos/${id}/parar-de-repetir`,
      { cancelarEmAberto: cancelar },
    );
    if (!r.ok || !r.dados) {
      setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." });
      return;
    }
    setMensagem({
      tipo: "ok",
      texto: r.dados.cancelados.length
        ? `Parou de repetir. ${r.dados.cancelados.length} ${r.dados.cancelados.length > 1 ? "meses cancelados" : "mês cancelado"}.`
        : "Parou de repetir. Os meses já lançados continuam.",
    });
    aoMudar();
    await carregar();
  }

  if (!completo)
    return (
      <Card className="grid gap-3">
        <Cabecalho titulo="Lançamento" aoFechar={aoFechar} />
        {mensagem ? <Aviso {...mensagem} /> : <p className="text-texto-2">Carregando...</p>}
      </Card>
    );
  const { lancamento: l, baixas, comprovantes, parcelas } = completo;
  const aberto = l.situacao === "em_aberto" || l.situacao === "atrasado";
  const temSeguintes =
    Boolean(l.repeticaoId) ||
    Boolean(l.grupoDeParcelasId && l.parcela && l.deParcelas && l.parcela < l.deParcelas);
  const AplicarEm = (
    <Seletor id="lanc-aplicar" name="aplicarEm" rotulo="Aplicar em" defaultValue="esta">
      <option value="esta">{l.repeticaoId ? "Só neste mês" : "Só nesta parcela"}</option>
      <option value="esta_e_as_seguintes">
        {l.repeticaoId ? "Neste mês e nos próximos" : "Nesta e nas seguintes em aberto"}
      </option>
    </Seletor>
  );

  return (
    <Card className="grid gap-4">
      <Cabecalho
        titulo={`${l.descricao}${l.parcela ? ` (${l.parcela}/${l.deParcelas})` : ""}`}
        aoFechar={aoFechar}
      />
      {mensagem && <Aviso {...mensagem} />}
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xl font-bold">{dinheiro(l.valorCentavos, l.moeda)}</span>
        <Situacao s={l.situacao} />
        {l.repeticaoId && (
          <span className="rounded-full bg-suave px-2 py-0.5 text-xs text-texto-2">Repete todo mês</span>
        )}
        <span className="text-sm text-texto-2">
          vence em {dia(l.vencimento)}
          {l.pagoEm ? ` · pago em ${dia(l.pagoEm)}` : ""}
          {l.quitadoCentavos > 0 && l.situacao !== "pago"
            ? ` · pago ${dinheiro(l.quitadoCentavos, l.moeda)}`
            : ""}
        </span>
      </div>
      <dl className="grid gap-x-4 gap-y-1 text-sm md:grid-cols-2">
        {l.categoriaNome && (
          <div>
            <dt className="inline text-texto-2">Categoria: </dt>
            <dd className="inline">{l.categoriaNome}</dd>
          </div>
        )}
        {l.contatoNome && (
          <div>
            <dt className="inline text-texto-2">{l.tipo === "despesa" ? "Fornecedor" : "Cliente"}: </dt>
            <dd className="inline">{l.contatoNome}</dd>
          </div>
        )}
        {l.responsavelNome && (
          <div>
            <dt className="inline text-texto-2">Responsável: </dt>
            <dd className="inline">{l.responsavelNome}</dd>
          </div>
        )}
        <div>
          <dt className="inline text-texto-2">Competência: </dt>
          <dd className="inline">{l.competencia.split("-").reverse().join("/")}</dd>
        </div>
        {l.motivoDoCancelamento && (
          <div className="md:col-span-2">
            <dt className="inline text-texto-2">Motivo do cancelamento: </dt>
            <dd className="inline">{l.motivoDoCancelamento}</dd>
          </div>
        )}
        {l.observacoes && <p className="text-texto-2 md:col-span-2">{l.observacoes}</p>}
      </dl>

      {podeEditar && aberto && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setAcao(acao === "baixa" ? null : "baixa")}>
            {l.tipo === "despesa" ? "Registrar pagamento" : "Registrar recebimento"}
          </Button>
          <Button variant="contorno" onClick={() => setAcao(acao === "mudar" ? null : "mudar")}>
            Mudar
          </Button>
          {l.quitadoCentavos === 0 && (
            <Button variant="contorno" onClick={() => setAcao(acao === "cancelar" ? null : "cancelar")}>
              Cancelar lançamento
            </Button>
          )}
        </div>
      )}
      {podeEditar && l.repeticaoId && (
        <div>
          <Button variant="contorno" onClick={() => void pararDeRepetir()}>
            Parar de repetir
          </Button>
        </div>
      )}
      {acao === "baixa" && <DarBaixa l={l} contas={contas} aoFeito={atualizar} avisar={setMensagem} />}
      {acao === "mudar" && (
        <form
          className="grid gap-3 rounded-md border border-linha p-3 md:grid-cols-2"
          onSubmit={(e) => void mudar(e)}
        >
          <div className="md:col-span-2">
            <Campo id="mudar-descricao" name="descricao" rotulo="Descrição" defaultValue={l.descricao} />
          </div>
          <Campo
            id="mudar-valor"
            name="valor"
            rotulo="Valor"
            inputMode="decimal"
            defaultValue={(l.valorCentavos / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
          />
          <Campo
            id="mudar-vencimento"
            name="vencimento"
            rotulo="Vencimento"
            type="date"
            defaultValue={l.vencimento}
          />
          {temSeguintes && AplicarEm}
          <div className="flex justify-end md:col-span-2">
            <Button type="submit">Salvar</Button>
          </div>
        </form>
      )}
      {acao === "cancelar" && (
        <form className="grid gap-3 rounded-md border border-linha p-3" onSubmit={(e) => void cancelar(e)}>
          <Campo id="cancelar-motivo" name="motivo" rotulo="Motivo" required maxLength={500} />
          {temSeguintes && AplicarEm}
          <div className="flex justify-end">
            <Button type="submit" variant="perigo">
              Cancelar lançamento
            </Button>
          </div>
        </form>
      )}

      {l.tipo === "receita" && (
        <CobrancaDoLancamento
          l={l}
          podeEditar={podeEditar}
          avisar={setMensagem}
          aoMandarEmail={() => setEmailsMudaram((n) => n + 1)}
        />
      )}
      {l.tipo === "receita" && <EmailsDoLancamento key={emailsMudaram} lancamentoId={l.id} />}
      {l.tipo === "receita" && (
        <ReguaDaConta lancamentoId={l.id} podeEditar={podeEditar} avisar={setMensagem} />
      )}

      {baixas.length > 0 && (
        <section className="grid gap-1">
          <h3 className="font-semibold">Pagamentos</h3>
          <ul className="divide-y divide-linha">
            {baixas.map((b) => (
              <LinhaDaBaixa
                key={b.id}
                b={b}
                moeda={l.moeda}
                contas={contas}
                podeEditar={podeEditar}
                aoEstornar={(x) => void estornar(x)}
              />
            ))}
          </ul>
        </section>
      )}

      <section className="grid gap-2">
        <div className="flex items-center gap-2">
          <h3 className="font-semibold">Comprovantes</h3>
          {podeEditar && comprovantes.length < MAXIMO_DE_COMPROVANTES && (
            <label className="ml-auto inline-flex cursor-pointer items-center gap-1 text-sm font-medium text-tinta">
              <Paperclip className="size-4" /> Anexar
              <input
                type="file"
                className="sr-only"
                accept={TIPOS_DE_COMPROVANTE.join(",")}
                aria-label="Anexar comprovante"
                onChange={(e) => {
                  const a = e.target.files?.[0];
                  e.target.value = "";
                  if (a) void anexar(a);
                }}
              />
            </label>
          )}
        </div>
        {comprovantes.length === 0 ? (
          <p className="text-sm text-texto-2">Nenhum comprovante.</p>
        ) : (
          <ul className="grid gap-1">
            {comprovantes.map((c: Comprovante) => (
              <li key={c.id}>
                <a
                  className="text-sm text-tinta underline"
                  href={`/api/financeiro/lancamentos/${id}/comprovantes/${c.id}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {c.nome}
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      {parcelas.length > 1 && (
        <section className="grid gap-1">
          <h3 className="font-semibold">Parcelas</h3>
          <ul className="divide-y divide-linha">
            {parcelas.map((p) => (
              <li
                key={p.id}
                className={cn("flex flex-wrap items-center gap-2 py-2", p.id === l.id && "font-semibold")}
              >
                <span>
                  {p.parcela}/{p.deParcelas}
                </span>
                <span className="text-sm text-texto-2">{dia(p.vencimento)}</span>
                <span className="ml-auto">{dinheiro(p.valorCentavos, p.moeda)}</span>
                <Situacao s={p.situacao} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </Card>
  );
}

function Totais({ tipo, totais }: { tipo: Tipo; totais: TotalDaMoeda[] }) {
  if (totais.length === 0) return null;
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {totais.map((t) => (
        <Card key={t.moeda} className="grid gap-1">
          <CardDescricao>{t.moeda}</CardDescricao>
          <p className="text-sm">
            {tipo === "despesa" ? "Falta pagar" : "Falta receber"}:{" "}
            <strong>{dinheiro(t.emAbertoCentavos, t.moeda)}</strong>
          </p>
          {t.atrasadoCentavos > 0 && (
            <p className="text-sm text-perigo">Atrasado: {dinheiro(t.atrasadoCentavos, t.moeda)}</p>
          )}
          <p className="text-sm text-texto-2">
            {tipo === "despesa" ? "Pago" : "Recebido"}: {dinheiro(t.quitadoCentavos, t.moeda)}
          </p>
        </Card>
      ))}
    </div>
  );
}

/** Os atalhos entre as telas do financeiro. */
export function MenuDoFinanceiro({
  atual,
  podeAprovar = false,
  verSaldos = false,
}: {
  atual:
    | "a-pagar"
    | "a-receber"
    | "contratos"
    | "links-de-pagamento"
    | "fluxo-de-caixa"
    | "reembolsos"
    | "configuracoes";
  podeAprovar?: boolean;
  /** Quem vê os dados sensíveis do financeiro vê o fluxo de caixa. */
  verSaldos?: boolean;
}) {
  const itens = [
    { id: "a-pagar", nome: "A pagar" },
    { id: "a-receber", nome: "A receber" },
    { id: "contratos", nome: "Contratos" },
    { id: "links-de-pagamento", nome: "Links de pagamento" },
    ...(verSaldos ? [{ id: "fluxo-de-caixa", nome: "Fluxo de caixa" }] : []),
    ...(podeAprovar ? [{ id: "reembolsos", nome: "Reembolsos" }] : []),
    { id: "configuracoes", nome: "Configurações" },
  ] as const;
  return (
    <nav aria-label="Financeiro" className="flex flex-wrap gap-2">
      {itens.map((i) => (
        <Button
          key={i.id}
          variant={atual === i.id ? "principal" : "contorno"}
          aria-current={atual === i.id ? "page" : undefined}
          onClick={() => irPara(`/financeiro/${i.id}`)}
        >
          {i.nome}
        </Button>
      ))}
    </nav>
  );
}

export function Lancamentos({
  tipo,
  podeCriar,
  podeEditar,
  podeAprovar = false,
  verSaldos = false,
}: {
  tipo: Tipo;
  podeCriar: boolean;
  podeEditar: boolean;
  podeAprovar?: boolean;
  verSaldos?: boolean;
}) {
  // M12-17: o coordenador pode abrir numa visão (?visao=atrasados) ou num lançamento (?lancamento=).
  const [visao, setVisao] = useState<(typeof VISOES)[number]["id"]>(
    () =>
      (filtrosDoEndereco(tipo === "despesa" ? "contas_a_pagar" : "contas_a_receber", window.location.search)
        .visao as (typeof VISOES)[number]["id"] | undefined) ?? "abertos",
  );
  const [texto, setTexto] = useState("");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [lista, setLista] = useState<Lancamento[] | null>(null);
  const [totais, setTotais] = useState<TotalDaMoeda[]>([]);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [novo, setNovo] = useState(false);
  // M12-17: o formulário preenchido pelo coordenador (?rascunho=); nada salva sem o toque em lançar.
  const rascunho = useRascunho(tipo === "despesa" ? "conta_a_pagar" : "conta_a_receber");
  const inicialDoRascunho = rascunho.tipo === "pronto" ? rascunho.campos : undefined;
  useEffect(() => {
    if (inicialDoRascunho && podeCriar) setNovo(true);
  }, [inicialDoRascunho, podeCriar]);
  // Vindo do contato ou do negócio (?id=), o lançamento já abre.
  // Vindo de um aviso (/financeiro/a-receber/<id>), também.
  const [aberto, setAberto] = useState<string | null>(
    () =>
      new URLSearchParams(window.location.search).get("id") ??
      new URLSearchParams(window.location.search).get("lancamento") ??
      window.location.pathname.match(/^\/financeiro\/a-(?:pagar|receber)\/([0-9a-f-]{36})$/)?.[1] ??
      null,
  );

  const carregar = useCallback(async () => {
    const q = new URLSearchParams({ tipo });
    const situacoes = VISOES.find((v) => v.id === visao)?.situacoes;
    if (situacoes) q.set("situacoes", situacoes);
    if (texto.trim()) q.set("texto", texto.trim());
    if (de) q.set("de", de);
    if (ate) q.set("ate", ate);
    const r = await pedir<{ lancamentos: Lancamento[]; totais: TotalDaMoeda[] }>(
      "GET",
      `/financeiro/lancamentos?${q.toString()}`,
    );
    if (!r.ok || !r.dados) {
      setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." });
      return;
    }
    setLista(r.dados.lancamentos);
    setTotais(r.dados.totais);
  }, [tipo, visao, texto, de, ate]);

  useEffect(() => {
    const t = setTimeout(() => void carregar(), 250);
    return () => clearTimeout(t);
  }, [carregar]);

  return (
    <main className="mx-auto grid max-w-4xl gap-4 px-4 py-5 md:py-8">
      <header className="grid gap-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="grid gap-1">
            <h1 className="text-2xl font-bold tracking-tight">
              {tipo === "despesa" ? "Contas a pagar" : "Contas a receber"}
            </h1>
            <p className="text-texto-2">
              {tipo === "despesa"
                ? "Despesas em aberto, atrasadas e pagas, com as parcelas e os comprovantes."
                : "Receitas em aberto, atrasadas e recebidas, com as parcelas e os comprovantes."}
            </p>
          </div>
          {podeCriar && (
            <Button
              onClick={() => {
                setNovo(true);
                setAberto(null);
              }}
            >
              <Plus /> {tipo === "despesa" ? "Nova conta a pagar" : "Nova conta a receber"}
            </Button>
          )}
        </div>
        <MenuDoFinanceiro
          atual={tipo === "despesa" ? "a-pagar" : "a-receber"}
          podeAprovar={podeAprovar}
          verSaldos={verSaldos}
        />
      </header>
      {mensagem && <Aviso {...mensagem} />}
      {rascunho.tipo === "vencido" && <Aviso tipo="erro" texto={AVISO_DO_RASCUNHO_VENCIDO} />}
      {novo && (
        <NovoLancamento
          {...(inicialDoRascunho ? { inicial: inicialDoRascunho } : {})}
          tipo={tipo}
          aoFechar={() => setNovo(false)}
          aoLancar={(t) => {
            setNovo(false);
            setMensagem({ tipo: "ok", texto: t });
            void carregar();
          }}
        />
      )}
      {aberto && (
        <DetalheDoLancamento
          key={aberto}
          id={aberto}
          podeEditar={podeEditar}
          aoMudar={() => void carregar()}
          aoFechar={() => setAberto(null)}
        />
      )}
      <div className="grid gap-3 md:grid-cols-4">
        <Seletor
          id="filtro-situacao"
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
        <Campo
          id="filtro-de"
          rotulo="Vence de"
          type="date"
          value={de}
          onChange={(e) => setDe(e.target.value)}
        />
        <Campo
          id="filtro-ate"
          rotulo="Até"
          type="date"
          value={ate}
          onChange={(e) => setAte(e.target.value)}
        />
        <Campo id="filtro-texto" rotulo="Procurar" value={texto} onChange={(e) => setTexto(e.target.value)} />
      </div>
      <Totais tipo={tipo} totais={totais} />
      {lista === null ? (
        <p className="text-texto-2">Carregando...</p>
      ) : lista.length === 0 ? (
        <Card>
          <CardDescricao>Nenhum lançamento por aqui.</CardDescricao>
        </Card>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-linha">
            {lista.map((l) => (
              <li key={l.id}>
                <button
                  type="button"
                  className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left hover:bg-fundo"
                  onClick={() => {
                    setAberto(l.id);
                    setNovo(false);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                >
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="truncate font-medium">
                      {l.descricao}
                      {l.parcela ? ` (${l.parcela}/${l.deParcelas})` : ""}
                    </span>
                    <span className="text-xs text-texto-2">
                      {dia(l.vencimento)}
                      {l.categoriaNome ? ` · ${l.categoriaNome}` : ""}
                      {l.contatoNome ? ` · ${l.contatoNome}` : ""}
                    </span>
                  </span>
                  <span className="font-medium">{dinheiro(l.valorCentavos, l.moeda)}</span>
                  <Situacao s={l.situacao} />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </main>
  );
}

/**
 * Os lançamentos ligados a um contato ou a um negócio (M10-02), na página dele. Só aparece para quem vê o
 * financeiro: sem a permissão, a API recusa e a seção não aparece.
 */
export function LancamentosLigados({ contatoId, negocioId }: { contatoId?: string; negocioId?: string }) {
  const [lista, setLista] = useState<Lancamento[] | null>(null);
  useEffect(() => {
    const q = contatoId ? `contatoId=${contatoId}` : `negocioId=${negocioId}`;
    void pedir<{ lancamentos: Lancamento[] }>("GET", `/financeiro/lancamentos?${q}`).then((r) => {
      setLista(r.ok && r.dados ? r.dados.lancamentos : null);
    });
  }, [contatoId, negocioId]);
  if (lista === null) return null;
  return (
    <Card className="gap-2">
      <CardTitulo>Financeiro</CardTitulo>
      {lista.length === 0 ? (
        <CardDescricao>Nenhuma conta a pagar ou a receber ligada.</CardDescricao>
      ) : (
        <ul className="grid gap-1 text-sm">
          {lista.map((l) => (
            <li key={l.id}>
              <a
                href={`/financeiro/${l.tipo === "despesa" ? "a-pagar" : "a-receber"}?id=${l.id}`}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border-t border-linha py-2 first:border-t-0 hover:bg-suave"
              >
                <span className="grid min-w-0 flex-1">
                  <span className="truncate">
                    {l.tipo === "despesa" ? "A pagar: " : "A receber: "}
                    {l.descricao}
                    {l.parcela ? ` (${l.parcela}/${l.deParcelas})` : ""}
                  </span>
                  <span className="text-xs text-texto-2">vence em {dia(l.vencimento)}</span>
                </span>
                <span className="font-medium">{dinheiro(l.valorCentavos, l.moeda)}</span>
                <Situacao s={l.situacao} />
              </a>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
