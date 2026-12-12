/**
 * Financeiro > Configurações (M10-01, decisão 0084): o plano de contas (começa vazio, com modelos para usar, trocar ou
 * acrescentar), os centros de custo e as contas. Quem configura (aprovar no financeiro: administrador e gestor da
 * área) cadastra, muda e arquiva; os outros da área só veem. Agência, número e saldo inicial só aparecem para quem
 * pode ver os dados sensíveis do financeiro (o servidor nem manda para os outros).
 */
import {
  type CategoriaFinanceira,
  type CentroDeCusto,
  type ContaFinanceira,
  dinheiroParaMostrar,
  MAXIMO_DE_NIVEIS_DO_PLANO,
  MODELOS_DO_PLANO_DE_CONTAS,
  MOEDAS,
  type ModeloDoPlanoDeContas,
  NOMES_DOS_MODELOS,
  NOMES_DOS_TIPOS_DE_CONTA,
  TIPOS_DE_CONTA_FINANCEIRA,
} from "@mago-os/contratos";
import { Archive, ArchiveRestore, Plus, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { cn } from "@/lib/utils";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { AgentesNoFinanceiro } from "./AgentesNoFinanceiro";
import { RegrasDaCobrancaCard } from "./CanaisDaCobranca";
import { centavosDoTexto } from "./Catalogo";
import { MenuDoFinanceiro } from "./Lancamentos";
import { Pagamentos } from "./Pagamentos";
import { ReguasDeCobranca } from "./Reguas";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;
type Aba = "plano" | "centros" | "contas" | "pagamentos" | "regua" | "agentes";
type Nome = { id: string; nome: string };

const seletor = "h-11 rounded-md border border-linha bg-cartao px-3 text-base";
const textoDosCentavos = (c: number) =>
  (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function Seletor({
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

function Cabecalho({ titulo, aoFechar }: { titulo: string; aoFechar: () => void }) {
  return (
    <div className="flex items-start justify-between gap-2">
      <CardTitulo>{titulo}</CardTitulo>
      <Button variant="fantasma" size="icone" aria-label="Fechar" onClick={aoFechar}>
        <X />
      </Button>
    </div>
  );
}

/** Usar um modelo: trocar (arquiva o plano de agora) ou acrescentar (traz só as categorias que faltam). */
function EscolherModelo({
  temPlano,
  temLancamentos,
  aoUsar,
  aoFechar,
}: {
  temPlano: boolean;
  temLancamentos: boolean;
  aoUsar: (texto: string) => void;
  aoFechar: () => void;
}) {
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [modelo, setModelo] = useState<ModeloDoPlanoDeContas>("servicos");
  const podeTrocar = !temLancamentos;

  async function usar(modo: "trocar" | "acrescentar") {
    const r = await pedir<{ criadas: number; arquivadas: number }>("POST", "/financeiro/categorias/modelo", {
      modelo,
      modo,
    });
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    const { criadas, arquivadas } = r.dados;
    aoUsar(
      `${criadas === 1 ? "1 categoria criada" : `${criadas} categorias criadas`}${
        arquivadas > 0 ? `, ${arquivadas === 1 ? "1 arquivada" : `${arquivadas} arquivadas`}` : ""
      }.`,
    );
  }

  return (
    <Card className="gap-3">
      <Cabecalho titulo={temPlano ? "Trocar ou completar o plano" : "Usar um modelo"} aoFechar={aoFechar} />
      {mensagem && <Aviso {...mensagem} />}
      <Seletor
        id="modelo-do-plano"
        rotulo="Modelo"
        value={modelo}
        onChange={(e) => setModelo(e.target.value as ModeloDoPlanoDeContas)}
      >
        {MODELOS_DO_PLANO_DE_CONTAS.map((m) => (
          <option key={m} value={m}>
            {NOMES_DOS_MODELOS[m]}
          </option>
        ))}
      </Seletor>
      {temPlano ? (
        <>
          <CardDescricao>
            Trazer as categorias de outro modelo acrescenta só as que faltam e mantém as suas. Trocar de
            modelo arquiva o plano de agora (nada se apaga) e cria o do modelo.
            {!podeTrocar && " Como já há lançamentos, só é possível trazer categorias."}
          </CardDescricao>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void usar("acrescentar")}>Trazer categorias deste modelo</Button>
            {podeTrocar && (
              <Button variant="contorno" onClick={() => void usar("trocar")}>
                Trocar de modelo
              </Button>
            )}
          </div>
        </>
      ) : (
        <div>
          <Button onClick={() => void usar("trocar")}>Usar este modelo</Button>
        </div>
      )}
    </Card>
  );
}

function FichaDaCategoria({
  categoria,
  todas,
  aoSalvar,
  aoFechar,
}: {
  categoria: CategoriaFinanceira | null;
  todas: CategoriaFinanceira[];
  aoSalvar: (texto: string) => void;
  aoFechar: () => void;
}) {
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [tipo, setTipo] = useState(categoria?.tipo ?? "despesa");
  // A de cima: do mesmo tipo, ativa, sem passar de 3 níveis, e nunca a própria categoria.
  const maes = todas.filter(
    (c) =>
      c.tipo === tipo &&
      c.situacao === "ativa" &&
      c.nivel < MAXIMO_DE_NIVEIS_DO_PLANO &&
      c.id !== categoria?.id,
  );

  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const corpo = {
      ...(categoria ? {} : { tipo }),
      nome: String(f.get("nome")).trim(),
      codigo: String(f.get("codigo")).trim() || null,
      categoriaPaiId: String(f.get("mae")) || null,
    };
    const r = await pedir(
      "POST",
      categoria ? `/financeiro/categorias/${categoria.id}` : "/financeiro/categorias",
      corpo,
    );
    if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    aoSalvar(categoria ? "Categoria salva." : "Categoria criada.");
  }

  return (
    <Card className="gap-3">
      <Cabecalho titulo={categoria ? `Editar ${categoria.nome}` : "Nova categoria"} aoFechar={aoFechar} />
      {mensagem && <Aviso {...mensagem} />}
      <form className="grid gap-3" onSubmit={(e) => void salvar(e)}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Seletor
            id="categoria-tipo"
            rotulo="Tipo"
            value={tipo}
            disabled={categoria !== null}
            onChange={(e) => setTipo(e.target.value as "receita" | "despesa")}
          >
            <option value="receita">Receita</option>
            <option value="despesa">Despesa</option>
          </Seletor>
          <Seletor
            id="categoria-mae"
            name="mae"
            rotulo="Dentro de"
            defaultValue={categoria?.categoriaPaiId ?? ""}
          >
            <option value="">Nenhuma (primeiro nível)</option>
            {maes.map((c) => (
              <option key={c.id} value={c.id}>
                {"  ".repeat(c.nivel - 1)}
                {c.nome}
              </option>
            ))}
          </Seletor>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo
            id="categoria-nome"
            name="nome"
            rotulo="Nome"
            required
            maxLength={120}
            defaultValue={categoria?.nome ?? ""}
          />
          <Campo
            id="categoria-codigo"
            name="codigo"
            rotulo="Código (opcional, como o do contador)"
            maxLength={30}
            defaultValue={categoria?.codigo ?? ""}
          />
        </div>
        <div>
          <Button type="submit">Salvar</Button>
        </div>
      </form>
    </Card>
  );
}

function PlanoDeContas({
  podeConfigurar,
  avisar,
}: {
  podeConfigurar: boolean;
  avisar: (m: Mensagem) => void;
}) {
  const [categorias, setCategorias] = useState<CategoriaFinanceira[] | null>(null);
  const [temLancamentos, setTemLancamentos] = useState(false);
  const [arquivadas, setArquivadas] = useState(false);
  const [aberto, setAberto] = useState<"modelo" | "nova" | CategoriaFinanceira | null>(null);

  const carregar = useCallback(async () => {
    const r = await pedir<{ categorias: CategoriaFinanceira[]; temLancamentos: boolean }>(
      "GET",
      `/financeiro/categorias${arquivadas ? "?situacao=todas" : ""}`,
    );
    setCategorias(r.dados?.categorias ?? []);
    setTemLancamentos(r.dados?.temLancamentos ?? false);
  }, [arquivadas]);
  useEffect(() => void carregar(), [carregar]);

  const feito = (texto: string) => {
    setAberto(null);
    avisar({ tipo: "ok", texto });
    void carregar();
  };

  async function mudarSituacao(c: CategoriaFinanceira) {
    const nova = c.situacao === "ativa" ? "arquivada" : "ativa";
    const r = await pedir("POST", `/financeiro/categorias/${c.id}`, { situacao: nova });
    avisar(
      r.ok
        ? {
            tipo: "ok",
            texto:
              nova === "arquivada"
                ? `${c.nome} arquivada, com as categorias de dentro.`
                : `${c.nome} de volta.`,
          }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    void carregar();
  }

  if (categorias === null) return null;
  const ativas = categorias.filter((c) => c.situacao === "ativa");
  const vazio = ativas.length === 0;

  return (
    <div className="grid gap-3">
      {podeConfigurar && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setAberto("nova")}>
            <Plus />
            Nova categoria
          </Button>
          <Button variant="contorno" onClick={() => setAberto("modelo")}>
            {vazio ? "Usar um modelo" : "Trocar ou completar com um modelo"}
          </Button>
        </div>
      )}
      {aberto === "modelo" && (
        <EscolherModelo
          temPlano={!vazio}
          temLancamentos={temLancamentos}
          aoUsar={feito}
          aoFechar={() => setAberto(null)}
        />
      )}
      {aberto === "nova" && (
        <FichaDaCategoria categoria={null} todas={ativas} aoSalvar={feito} aoFechar={() => setAberto(null)} />
      )}
      {aberto && typeof aberto === "object" && (
        <FichaDaCategoria
          key={aberto.id}
          categoria={aberto}
          todas={ativas}
          aoSalvar={feito}
          aoFechar={() => setAberto(null)}
        />
      )}
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={arquivadas} onChange={(e) => setArquivadas(e.target.checked)} />
        Mostrar as arquivadas
      </label>
      {categorias.length === 0 ? (
        <Card className="gap-2">
          <CardTitulo>O plano de contas está vazio</CardTitulo>
          <CardDescricao>
            {podeConfigurar
              ? "Comece por um modelo (serviços, comércio ou autônomo) e ajuste depois, ou crie as categorias do zero."
              : "Quem configura o financeiro ainda não montou o plano de contas."}
          </CardDescricao>
        </Card>
      ) : (
        (["receita", "despesa"] as const).map((tipo) => {
          const doTipo = categorias.filter((c) => c.tipo === tipo);
          if (doTipo.length === 0) return null;
          return (
            <Card key={tipo} className="gap-0 p-0">
              <h2 className="px-4 pt-3 pb-1 text-sm font-semibold text-texto-2">
                {tipo === "receita" ? "Receitas" : "Despesas"}
              </h2>
              <ul>
                {doTipo.map((c) => (
                  <li
                    key={c.id}
                    className="flex items-center gap-3 border-t border-linha px-4 py-2"
                    style={{ paddingLeft: `${1 + (c.nivel - 1) * 1.5}rem` }}
                  >
                    <button
                      type="button"
                      disabled={!podeConfigurar}
                      onClick={() => setAberto(c)}
                      className={cn(
                        "min-w-0 flex-1 truncate text-left",
                        c.nivel === 1 && "font-medium",
                        c.situacao === "arquivada" && "text-texto-2 line-through",
                      )}
                    >
                      {c.codigo ? `${c.codigo} · ` : ""}
                      {c.nome}
                    </button>
                    {podeConfigurar && (
                      <Button
                        variant="fantasma"
                        size="icone"
                        aria-label={c.situacao === "ativa" ? `Arquivar ${c.nome}` : `Desarquivar ${c.nome}`}
                        title={c.situacao === "ativa" ? "Arquivar" : "Desarquivar"}
                        onClick={() => void mudarSituacao(c)}
                      >
                        {c.situacao === "ativa" ? <Archive /> : <ArchiveRestore />}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          );
        })
      )}
    </div>
  );
}

function FichaDoCentro({
  centro,
  projetos,
  contatos,
  aoSalvar,
  aoFechar,
}: {
  centro: CentroDeCusto | null;
  projetos: Nome[];
  contatos: Nome[];
  aoSalvar: (texto: string) => void;
  aoFechar: () => void;
}) {
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const vinculoInicial = centro?.projetoId
    ? `p:${centro.projetoId}`
    : centro?.contatoId
      ? `c:${centro.contatoId}`
      : "";

  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const vinculo = String(f.get("vinculo"));
    const corpo = {
      nome: String(f.get("nome")).trim(),
      codigo: String(f.get("codigo")).trim() || null,
      projetoId: vinculo.startsWith("p:") ? vinculo.slice(2) : null,
      contatoId: vinculo.startsWith("c:") ? vinculo.slice(2) : null,
    };
    const r = await pedir(
      "POST",
      centro ? `/financeiro/centros-de-custo/${centro.id}` : "/financeiro/centros-de-custo",
      corpo,
    );
    if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    aoSalvar(centro ? "Centro de custo salvo." : "Centro de custo criado.");
  }

  return (
    <Card className="gap-3">
      <Cabecalho titulo={centro ? `Editar ${centro.nome}` : "Novo centro de custo"} aoFechar={aoFechar} />
      {mensagem && <Aviso {...mensagem} />}
      <form className="grid gap-3" onSubmit={(e) => void salvar(e)}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo
            id="centro-nome"
            name="nome"
            rotulo="Nome"
            required
            maxLength={120}
            defaultValue={centro?.nome ?? ""}
          />
          <Campo
            id="centro-codigo"
            name="codigo"
            rotulo="Código (opcional)"
            maxLength={30}
            defaultValue={centro?.codigo ?? ""}
          />
        </div>
        <Seletor
          id="centro-vinculo"
          name="vinculo"
          rotulo="Ligado a (opcional)"
          defaultValue={vinculoInicial}
        >
          <option value="">Nada</option>
          {projetos.length > 0 && (
            <optgroup label="Projetos">
              {projetos.map((p) => (
                <option key={p.id} value={`p:${p.id}`}>
                  {p.nome}
                </option>
              ))}
            </optgroup>
          )}
          {contatos.length > 0 && (
            <optgroup label="Clientes">
              {contatos.map((c) => (
                <option key={c.id} value={`c:${c.id}`}>
                  {c.nome}
                </option>
              ))}
            </optgroup>
          )}
        </Seletor>
        <div>
          <Button type="submit">Salvar</Button>
        </div>
      </form>
    </Card>
  );
}

function CentrosDeCusto({
  podeConfigurar,
  avisar,
}: {
  podeConfigurar: boolean;
  avisar: (m: Mensagem) => void;
}) {
  const [centros, setCentros] = useState<CentroDeCusto[] | null>(null);
  const [projetos, setProjetos] = useState<Nome[]>([]);
  const [contatos, setContatos] = useState<Nome[]>([]);
  const [aberto, setAberto] = useState<"novo" | CentroDeCusto | null>(null);

  const carregar = useCallback(async () => {
    const r = await pedir<{ centros: CentroDeCusto[] }>("GET", "/financeiro/centros-de-custo?situacao=todas");
    setCentros(r.dados?.centros ?? []);
  }, []);
  useEffect(() => {
    void carregar();
    if (!podeConfigurar) return;
    void pedir<{ projetos: Nome[] }>("GET", "/projetos").then((r) => setProjetos(r.dados?.projetos ?? []));
    void pedir<{ contatos: Nome[] }>("GET", "/contatos?papeis=cliente").then((r) =>
      setContatos(r.dados?.contatos ?? []),
    );
  }, [carregar, podeConfigurar]);

  const feito = (texto: string) => {
    setAberto(null);
    avisar({ tipo: "ok", texto });
    void carregar();
  };
  const nomeDoVinculo = (c: CentroDeCusto) =>
    projetos.find((p) => p.id === c.projetoId)?.nome ??
    contatos.find((x) => x.id === c.contatoId)?.nome ??
    null;

  async function mudarSituacao(c: CentroDeCusto) {
    const nova = c.situacao === "ativo" ? "arquivado" : "ativo";
    const r = await pedir("POST", `/financeiro/centros-de-custo/${c.id}`, { situacao: nova });
    avisar(
      r.ok
        ? { tipo: "ok", texto: nova === "arquivado" ? `${c.nome} arquivado.` : `${c.nome} de volta.` }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    void carregar();
  }

  if (centros === null) return null;
  return (
    <div className="grid gap-3">
      <CardDescricao>
        Centros de custo mostram para onde vai o dinheiro: um cliente, um projeto, um departamento. São
        opcionais.
      </CardDescricao>
      {podeConfigurar && (
        <div>
          <Button onClick={() => setAberto("novo")}>
            <Plus />
            Novo centro de custo
          </Button>
        </div>
      )}
      {aberto === "novo" && (
        <FichaDoCentro
          centro={null}
          projetos={projetos}
          contatos={contatos}
          aoSalvar={feito}
          aoFechar={() => setAberto(null)}
        />
      )}
      {aberto && typeof aberto === "object" && (
        <FichaDoCentro
          key={aberto.id}
          centro={aberto}
          projetos={projetos}
          contatos={contatos}
          aoSalvar={feito}
          aoFechar={() => setAberto(null)}
        />
      )}
      {centros.length === 0 ? (
        <Card>
          <p className="text-sm text-texto-2">Nenhum centro de custo ainda.</p>
        </Card>
      ) : (
        <Card className="gap-0 p-0">
          <ul>
            {centros.map((c) => (
              <li
                key={c.id}
                className="flex items-center gap-3 border-t border-linha px-4 py-3 first:border-t-0"
              >
                <button
                  type="button"
                  disabled={!podeConfigurar}
                  onClick={() => setAberto(c)}
                  className="grid min-w-0 flex-1 gap-0.5 text-left"
                >
                  <span
                    className={cn(
                      "truncate font-medium",
                      c.situacao === "arquivado" && "text-texto-2 line-through",
                    )}
                  >
                    {c.codigo ? `${c.codigo} · ` : ""}
                    {c.nome}
                  </span>
                  {nomeDoVinculo(c) && <span className="text-xs text-texto-2">{nomeDoVinculo(c)}</span>}
                </button>
                {podeConfigurar && (
                  <Button
                    variant="fantasma"
                    size="icone"
                    aria-label={c.situacao === "ativo" ? `Arquivar ${c.nome}` : `Desarquivar ${c.nome}`}
                    title={c.situacao === "ativo" ? "Arquivar" : "Desarquivar"}
                    onClick={() => void mudarSituacao(c)}
                  >
                    {c.situacao === "ativo" ? <Archive /> : <ArchiveRestore />}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function FichaDaConta({
  conta,
  verSensiveis,
  aoSalvar,
  aoFechar,
}: {
  conta: ContaFinanceira | null;
  verSensiveis: boolean;
  aoSalvar: (texto: string) => void;
  aoFechar: () => void;
}) {
  const [mensagem, setMensagem] = useState<Mensagem>(null);

  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const corpo: Record<string, unknown> = {
      nome: String(f.get("nome")).trim(),
      tipo: String(f.get("tipo")),
      banco: String(f.get("banco")).trim() || null,
      codigoDoBanco: String(f.get("codigoDoBanco")).trim() || null,
      padraoParaReceber: f.get("padrao") === "sim",
    };
    if (!conta) corpo.moeda = String(f.get("moeda"));
    if (verSensiveis) {
      corpo.agencia = String(f.get("agencia")).trim() || null;
      corpo.numero = String(f.get("numero")).trim() || null;
      const saldo = String(f.get("saldo")).trim();
      if (saldo) {
        const negativo = saldo.startsWith("-");
        const c = centavosDoTexto(negativo ? saldo.slice(1) : saldo);
        if (c === null) return setMensagem({ tipo: "erro", texto: "Escreva o saldo, por exemplo 1.500,00." });
        corpo.saldoInicialCentavos = negativo ? -c : c;
      }
      const dia = String(f.get("saldoEm"));
      if (dia) corpo.saldoInicialEm = dia;
    }
    const r = await pedir("POST", conta ? `/financeiro/contas/${conta.id}` : "/financeiro/contas", corpo);
    if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    aoSalvar(conta ? "Conta salva." : "Conta criada.");
  }

  return (
    <Card className="gap-3">
      <Cabecalho titulo={conta ? `Editar ${conta.nome}` : "Nova conta"} aoFechar={aoFechar} />
      {mensagem && <Aviso {...mensagem} />}
      <form className="grid gap-3" onSubmit={(e) => void salvar(e)}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo
            id="conta-nome"
            name="nome"
            rotulo="Nome"
            required
            maxLength={120}
            defaultValue={conta?.nome ?? ""}
          />
          <Seletor id="conta-tipo" name="tipo" rotulo="Tipo" defaultValue={conta?.tipo ?? "conta_corrente"}>
            {TIPOS_DE_CONTA_FINANCEIRA.map((t) => (
              <option key={t} value={t}>
                {NOMES_DOS_TIPOS_DE_CONTA[t]}
              </option>
            ))}
          </Seletor>
          <Campo
            id="conta-banco"
            name="banco"
            rotulo="Banco (opcional)"
            maxLength={120}
            defaultValue={conta?.banco ?? ""}
          />
          <Campo
            id="conta-codigo-do-banco"
            name="codigoDoBanco"
            rotulo="Código do banco (opcional, 3 dígitos)"
            inputMode="numeric"
            maxLength={3}
            defaultValue={conta?.codigoDoBanco ?? ""}
          />
          <Seletor
            id="conta-moeda"
            name="moeda"
            rotulo="Moeda"
            defaultValue={conta?.moeda ?? "BRL"}
            disabled={conta !== null}
          >
            {MOEDAS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </Seletor>
          <Seletor
            id="conta-padrao"
            name="padrao"
            rotulo="Conta padrão para receber nesta moeda"
            defaultValue={conta?.padraoParaReceber ? "sim" : "nao"}
          >
            <option value="nao">Não</option>
            <option value="sim">Sim</option>
          </Seletor>
        </div>
        {verSensiveis && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo
              id="conta-agencia"
              name="agencia"
              rotulo="Agência (opcional)"
              maxLength={20}
              defaultValue={conta?.agencia ?? ""}
            />
            <Campo
              id="conta-numero"
              name="numero"
              rotulo="Número da conta (opcional)"
              maxLength={30}
              defaultValue={conta?.numero ?? ""}
            />
            <Campo
              id="conta-saldo"
              name="saldo"
              rotulo="Saldo inicial"
              inputMode="decimal"
              placeholder="0,00"
              defaultValue={
                conta?.saldoInicialCentavos !== undefined ? textoDosCentavos(conta.saldoInicialCentavos) : ""
              }
            />
            <Campo
              id="conta-saldo-em"
              name="saldoEm"
              type="date"
              rotulo="Saldo no dia"
              defaultValue={conta?.saldoInicialEm ?? ""}
            />
          </div>
        )}
        <div>
          <Button type="submit">Salvar</Button>
        </div>
      </form>
    </Card>
  );
}

function Contas({
  podeConfigurar,
  verSensiveis,
  avisar,
}: {
  podeConfigurar: boolean;
  verSensiveis: boolean;
  avisar: (m: Mensagem) => void;
}) {
  const [contas, setContas] = useState<ContaFinanceira[] | null>(null);
  const [aberto, setAberto] = useState<"nova" | ContaFinanceira | null>(null);

  const carregar = useCallback(async () => {
    const r = await pedir<{ contas: ContaFinanceira[] }>("GET", "/financeiro/contas?situacao=todas");
    setContas(r.dados?.contas ?? []);
  }, []);
  useEffect(() => void carregar(), [carregar]);

  const feito = (texto: string) => {
    setAberto(null);
    avisar({ tipo: "ok", texto });
    void carregar();
  };

  async function mudarSituacao(c: ContaFinanceira) {
    const nova = c.situacao === "ativa" ? "arquivada" : "ativa";
    const r = await pedir("POST", `/financeiro/contas/${c.id}`, { situacao: nova });
    avisar(
      r.ok
        ? { tipo: "ok", texto: nova === "arquivada" ? `${c.nome} arquivada.` : `${c.nome} de volta.` }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    void carregar();
  }

  if (contas === null) return null;
  return (
    <div className="grid gap-3">
      {podeConfigurar && (
        <div>
          <Button onClick={() => setAberto("nova")}>
            <Plus />
            Nova conta
          </Button>
        </div>
      )}
      {aberto === "nova" && (
        <FichaDaConta
          conta={null}
          verSensiveis={verSensiveis}
          aoSalvar={feito}
          aoFechar={() => setAberto(null)}
        />
      )}
      {aberto && typeof aberto === "object" && (
        <FichaDaConta
          key={aberto.id}
          conta={aberto}
          verSensiveis={verSensiveis}
          aoSalvar={feito}
          aoFechar={() => setAberto(null)}
        />
      )}
      {contas.length === 0 ? (
        <Card>
          <p className="text-sm text-texto-2">
            Nenhuma conta ainda. Cadastre as contas do banco, o caixa e os cartões.
          </p>
        </Card>
      ) : (
        <Card className="gap-0 p-0">
          <ul>
            {contas.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center gap-3 border-t border-linha px-4 py-3 first:border-t-0"
              >
                <button
                  type="button"
                  disabled={!podeConfigurar}
                  onClick={() => setAberto(c)}
                  className="grid min-w-0 flex-1 gap-0.5 text-left"
                >
                  <span
                    className={cn(
                      "truncate font-medium",
                      c.situacao === "arquivada" && "text-texto-2 line-through",
                    )}
                  >
                    {c.nome}
                    {c.padraoParaReceber ? " (padrão para receber)" : ""}
                  </span>
                  <span className="text-xs text-texto-2">
                    {NOMES_DOS_TIPOS_DE_CONTA[c.tipo]} · {c.moeda}
                    {c.banco ? ` · ${c.banco}` : ""}
                    {c.sensiveis && c.agencia ? ` · ag. ${c.agencia}` : ""}
                    {c.sensiveis && c.numero ? ` · conta ${c.numero}` : ""}
                  </span>
                </button>
                {c.sensiveis && c.saldoInicialCentavos !== undefined && (
                  <span className="text-sm" title="Saldo inicial">
                    {dinheiroParaMostrar(c.saldoInicialCentavos, c.moeda)}
                  </span>
                )}
                {podeConfigurar && (
                  <Button
                    variant="fantasma"
                    size="icone"
                    aria-label={c.situacao === "ativa" ? `Arquivar ${c.nome}` : `Desarquivar ${c.nome}`}
                    title={c.situacao === "ativa" ? "Arquivar" : "Desarquivar"}
                    onClick={() => void mudarSituacao(c)}
                  >
                    {c.situacao === "ativa" ? <Archive /> : <ArchiveRestore />}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

const ABAS: { id: Aba; nome: string }[] = [
  { id: "plano", nome: "Plano de contas" },
  { id: "centros", nome: "Centros de custo" },
  { id: "contas", nome: "Contas" },
  { id: "pagamentos", nome: "Pagamentos" },
  { id: "regua", nome: "Régua de cobrança" },
  { id: "agentes", nome: "Agentes" },
];

export function ConfigDoFinanceiro({
  podeConfigurar,
  verSensiveis,
  administrador,
}: {
  podeConfigurar: boolean;
  verSensiveis: boolean;
  /** O teto dos agentes (M10-12): só o administrador muda. */
  administrador: boolean;
}) {
  const [aba, setAba] = useState<Aba>("plano");
  const [mensagem, setMensagem] = useState<Mensagem>(null);

  return (
    <main className="mx-auto grid max-w-4xl gap-4 px-4 py-5 md:py-8">
      <header className="grid gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Financeiro: configurações</h1>
        <p className="text-texto-2">
          O plano de contas, os centros de custo, as contas e os pagamentos que a equipe e os agentes usam nos
          lançamentos.
        </p>
        <MenuDoFinanceiro atual="configuracoes" podeAprovar={podeConfigurar} verSaldos={verSensiveis} />
      </header>
      <div role="tablist" aria-label="Configurações do financeiro" className="flex flex-wrap gap-2">
        {ABAS.filter((a) => a.id !== "pagamentos" || verSensiveis).map((a) => (
          <Button
            key={a.id}
            role="tab"
            aria-selected={aba === a.id}
            variant={aba === a.id ? "principal" : "contorno"}
            onClick={() => {
              setAba(a.id);
              setMensagem(null);
            }}
          >
            {a.nome}
          </Button>
        ))}
      </div>
      {mensagem && <Aviso {...mensagem} />}
      {aba === "plano" && <PlanoDeContas podeConfigurar={podeConfigurar} avisar={setMensagem} />}
      {aba === "centros" && <CentrosDeCusto podeConfigurar={podeConfigurar} avisar={setMensagem} />}
      {aba === "contas" && (
        <Contas podeConfigurar={podeConfigurar} verSensiveis={verSensiveis} avisar={setMensagem} />
      )}
      {aba === "pagamentos" && verSensiveis && (
        <Pagamentos podeConfigurar={podeConfigurar} avisar={setMensagem} />
      )}
      {aba === "regua" && (
        <>
          <RegrasDaCobrancaCard podeConfigurar={podeConfigurar} avisar={setMensagem} />
          <ReguasDeCobranca podeConfigurar={podeConfigurar} avisar={setMensagem} />
        </>
      )}
      {aba === "agentes" && <AgentesNoFinanceiro administrador={administrador} avisar={setMensagem} />}
    </main>
  );
}
