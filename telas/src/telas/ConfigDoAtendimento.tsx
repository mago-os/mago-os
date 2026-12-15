/**
 * Atendimento › Configurações (M11-02, decisão 0103): a disponibilidade de cada pessoa, o agente de suporte (M11-05), as filas, as categorias, os
 * prazos e o horário de atendimento com os feriados; as respostas prontas por categoria (M11-03); a pesquisa de satisfação (M11-11); e o portal do cliente (M11-07). Quem vê chamados vê tudo; mudar é de quem configura o atendimento
 * (o administrador e o gestor da área atendimento). A API confere de novo.
 */
import {
  CAMPOS_DA_RESPOSTA_PRONTA,
  type CategoriaDeChamado,
  type ConfiguracaoDoPortal,
  type DistribuicaoDaFila,
  type Feriado,
  type Fila,
  type HorarioDeAtendimento,
  type HorarioDoAtendimento,
  NOMES_DAS_PRIORIDADES_DO_CHAMADO,
  NOMES_DOS_CAMPOS_DA_RESPOSTA_PRONTA,
  PRAZOS_PADRAO,
  PRIORIDADES_DO_CHAMADO,
  type PrioridadeDoChamado,
  type RegraDePrazo,
  type RespostaProntaDoChamado,
} from "@mago-os/contratos";
import { ArrowLeft, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { type AgenteNaLista, listarAgentes } from "@/agentes";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { minutosDoTexto, textoDosMinutos } from "@/horas-do-prazo";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { ConfigDaPesquisa } from "./PesquisaDeSatisfacao";
import { usePessoas } from "./Tarefas";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;
const seletor = "h-11 min-w-0 max-w-full rounded-md border border-linha bg-cartao px-3 text-base";
const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const NOMES_DA_DISTRIBUICAO: Record<DistribuicaoDaFila, string> = {
  manual: "Manual (quem pegar primeiro)",
  rodizio: "Rodízio entre as pessoas disponíveis",
};

function useCarregar<T>(caminho: string) {
  const [dados, setDados] = useState<T | null>(null);
  const carregar = useCallback(async () => {
    const r = await pedir<T>("GET", caminho);
    setDados(r.dados ?? null);
  }, [caminho]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  return { dados, carregar };
}

export function ConfigDoAtendimento({ podeConfigurar }: { podeConfigurar: boolean }) {
  const filas = useCarregar<{ filas: Fila[] }>("/atendimento/filas");
  const categorias = useCarregar<{ categorias: CategoriaDeChamado[] }>("/atendimento/categorias");
  return (
    <main className="mx-auto grid max-w-3xl gap-4 px-4 py-5 md:py-8">
      <a
        href="/atendimento/chamados"
        className="flex items-center gap-1 text-sm text-texto-2 hover:underline"
      >
        <ArrowLeft className="size-4" /> Chamados
      </a>
      <h1 className="text-2xl font-bold tracking-tight">Configurar o atendimento</h1>
      <MinhaDisponibilidade />
      <AgenteDeSuporte podeConfigurar={podeConfigurar} />
      <Filas
        filas={filas.dados?.filas ?? null}
        podeConfigurar={podeConfigurar}
        aoMudar={() => {
          void filas.carregar();
          void categorias.carregar();
        }}
      />
      <Categorias
        categorias={categorias.dados?.categorias ?? null}
        filas={filas.dados?.filas ?? []}
        podeConfigurar={podeConfigurar}
        aoMudar={() => void categorias.carregar()}
      />
      <RespostasProntas categorias={categorias.dados?.categorias ?? []} />
      <Prazos categorias={categorias.dados?.categorias ?? []} podeConfigurar={podeConfigurar} />
      <Horario podeConfigurar={podeConfigurar} />
      <ConfigDaPesquisa podeConfigurar={podeConfigurar} />
      <PortalDoCliente podeConfigurar={podeConfigurar} />
    </main>
  );
}

/** A própria disponibilidade: "fora" e férias tiram a pessoa do rodízio de todas as filas dela. */
function MinhaDisponibilidade() {
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const r = await pedir<{ filas: number }>("POST", "/atendimento/disponibilidade", {
      disponivel: f.get("disponivel") === "on",
      ausenteAte: String(f.get("ferias")) || null,
    });
    setMensagem(
      r.ok
        ? {
            tipo: "ok",
            texto: r.dados?.filas
              ? "Disponibilidade salva nas suas filas."
              : "Você ainda não está em nenhuma fila.",
          }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
  }
  return (
    <Card className="gap-3">
      <CardTitulo>Minha disponibilidade</CardTitulo>
      <CardDescricao>
        Quem está fora ou de férias não recebe chamados pelo rodízio nem o aviso de chamado novo na fila.
      </CardDescricao>
      {mensagem && <Aviso {...mensagem} />}
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => void salvar(e)}>
        <label className="inline-flex h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="disponivel" defaultChecked />
          Disponível para receber chamados
        </label>
        <Campo id="minhas-ferias" name="ferias" type="date" rotulo="De férias até (opcional)" />
        <Button type="submit">Salvar disponibilidade</Button>
      </form>
    </Card>
  );
}

/**
 * O agente de suporte (M11-05, decisão 0107): um agente de atendimento que faz a triagem do chamado novo sem categoria
 * (sugere a categoria, a prioridade e o tom). Usa o modelo do agente; o custo entra no gasto dele.
 */
function AgenteDeSuporte({ podeConfigurar }: { podeConfigurar: boolean }) {
  const configuracao = useCarregar<{ configuracao: { agenteDeSuporteId?: string | null } }>(
    "/atendimento/configuracao",
  );
  const [agentes, setAgentes] = useState<AgenteNaLista[] | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  useEffect(() => {
    void listarAgentes().then((r) =>
      setAgentes((r.dados ?? []).filter((a) => a.papel === "atendimento" && a.situacao === "ativo")),
    );
  }, []);
  const atual = configuracao.dados?.configuracao.agenteDeSuporteId ?? "";
  async function salvar(agenteDeSuporteId: string) {
    const r = await pedir("POST", "/atendimento/configuracao", {
      agenteDeSuporteId: agenteDeSuporteId || null,
    });
    setMensagem(
      r.ok
        ? {
            tipo: "ok",
            texto: agenteDeSuporteId ? "Agente de suporte salvo." : "A triagem pelo agente foi desligada.",
          }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    void configuracao.carregar();
  }
  return (
    <Card className="gap-3">
      <CardTitulo>Agente de suporte</CardTitulo>
      <CardDescricao>
        Faz a triagem de cada chamado novo sem categoria: sugere a categoria, a prioridade e o tom do cliente,
        que ficam numa nota do chamado. Cliente irritado sobe a prioridade um nível. Use um modelo pequeno:
        cada chamado custa uma chamada curta, no gasto do agente.
      </CardDescricao>
      {mensagem && <Aviso {...mensagem} />}
      {configuracao.dados && agentes && (
        <label className="grid gap-1 text-sm" htmlFor="agente-de-suporte">
          Agente que faz a triagem
          <select
            id="agente-de-suporte"
            className={seletor}
            value={atual}
            disabled={!podeConfigurar}
            onChange={(e) => void salvar(e.target.value)}
          >
            <option value="">Nenhum (sem triagem)</option>
            {agentes.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome}
              </option>
            ))}
            {atual && !agentes.some((a) => a.id === atual) && <option value={atual}>Agente atual</option>}
          </select>
        </label>
      )}
      {agentes && agentes.length === 0 && (
        <CardDescricao>
          Nenhum agente de atendimento ativo. Crie um em Agentes para ligar a triagem.
        </CardDescricao>
      )}
    </Card>
  );
}

function Filas({
  filas,
  podeConfigurar,
  aoMudar,
}: {
  filas: Fila[] | null;
  podeConfigurar: boolean;
  aoMudar: () => void;
}) {
  const [editando, setEditando] = useState<Fila | "nova" | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const disponibilidade = async (pessoaId: string, disponivel: boolean) => {
    const r = await pedir("POST", `/atendimento/disponibilidade/${pessoaId}`, {
      disponivel,
      ausenteAte: null,
    });
    setMensagem(r.ok ? null : { tipo: "erro", texto: r.mensagem ?? "" });
    aoMudar();
  };
  return (
    <Card className="gap-3">
      <div className="flex items-center justify-between gap-2">
        <CardTitulo>Filas</CardTitulo>
        {podeConfigurar && (
          <Button size="pequeno" variant="contorno" onClick={() => setEditando("nova")}>
            <Plus />
            Nova fila
          </Button>
        )}
      </div>
      <CardDescricao>
        Cada fila atende um tipo de chamado. No rodízio, o chamado vai para a pessoa disponível que recebeu há
        mais tempo; no manual, ou sem ninguém disponível, fica na fila com o gestor até alguém pegar.
      </CardDescricao>
      {mensagem && <Aviso {...mensagem} />}
      {editando && (
        <EditorDeFila
          fila={editando === "nova" ? null : editando}
          aoSalvar={(t) => {
            setEditando(null);
            setMensagem({ tipo: "ok", texto: t });
            aoMudar();
          }}
          aoFechar={() => setEditando(null)}
        />
      )}
      <ul className="grid gap-2">
        {(filas ?? []).map((f) => (
          <li key={f.id} className="grid gap-1 border-t border-linha pt-2 text-sm first:border-t-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{f.nome}</span>
                {f.padrao ? " (padrão)" : ""}
                <span className="block text-xs text-texto-2">
                  {NOMES_DA_DISTRIBUICAO[f.distribuicao]}
                  {f.gestor ? ` · gestor: ${f.gestor.nome}` : " · sem gestor"}
                </span>
              </span>
              {podeConfigurar && (
                <Button size="pequeno" variant="fantasma" onClick={() => setEditando(f)}>
                  Editar
                </Button>
              )}
              {podeConfigurar && !f.padrao && (
                <Button
                  size="pequeno"
                  variant="fantasma"
                  onClick={async () => {
                    if (!window.confirm(`Apagar a fila ${f.nome}? Os chamados dela vão para a fila padrão.`))
                      return;
                    const r = await pedir("DELETE", `/atendimento/filas/${f.id}`);
                    setMensagem(
                      r.ok
                        ? { tipo: "ok", texto: "Fila apagada." }
                        : { tipo: "erro", texto: r.mensagem ?? "" },
                    );
                    aoMudar();
                  }}
                >
                  Apagar
                </Button>
              )}
            </div>
            <ul className="flex flex-wrap gap-1.5">
              {f.membros.map((m) => {
                const nome = m.pessoa?.nome ?? m.agente?.nome ?? "";
                const fora = m.pessoa && (!m.disponivel || (m.ausenteAte && m.ausenteAte >= hoje()));
                return (
                  <li
                    key={m.pessoa?.id ?? m.agente?.id}
                    className="inline-flex items-center gap-1 rounded-full border border-linha px-2 py-0.5 text-xs"
                  >
                    {nome}
                    {m.agente ? " (agente)" : ""}
                    {fora
                      ? m.ausenteAte && m.ausenteAte >= hoje()
                        ? ` (férias até ${dataCurta(m.ausenteAte)})`
                        : " (fora)"
                      : ""}
                    {podeConfigurar && m.pessoa && (
                      <button
                        type="button"
                        className="text-texto-2 underline"
                        onClick={() => void disponibilidade(m.pessoa?.id ?? "", Boolean(fora))}
                      >
                        {fora ? "voltar" : "marcar fora"}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
    </Card>
  );
}

const hoje = () => new Date().toLocaleDateString("sv-SE");
const dataCurta = (dia: string) => dia.split("-").reverse().join("/");

function EditorDeFila({
  fila,
  aoSalvar,
  aoFechar,
}: {
  fila: Fila | null;
  aoSalvar: (texto: string) => void;
  aoFechar: () => void;
}) {
  const pessoas = usePessoas();
  const [agentes, setAgentes] = useState<AgenteNaLista[]>([]);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  useEffect(() => {
    void listarAgentes().then((r) => setAgentes((r.dados ?? []).filter((a) => a.situacao !== "desligado")));
  }, []);
  const naFila = new Set(fila?.membros.map((m) => m.pessoa?.id ?? m.agente?.id) ?? []);

  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const pessoaIds = pessoas.filter((p) => f.get(`pessoa-${p.id}`) === "on").map((p) => p.id);
    if (pessoaIds.length === 0)
      return setMensagem({ tipo: "erro", texto: "Escolha ao menos uma pessoa para a fila." });
    const corpo = {
      nome: String(f.get("nome")).trim(),
      gestorPessoaId: String(f.get("gestor")) || null,
      distribuicao: String(f.get("distribuicao")) as DistribuicaoDaFila,
      ...(f.get("padrao") === "on" && !fila?.padrao ? { padrao: true as const } : {}),
      pessoaIds,
      agenteIds: agentes.filter((a) => f.get(`agente-${a.id}`) === "on").map((a) => a.id),
    };
    const r = await pedir("POST", fila ? `/atendimento/filas/${fila.id}` : "/atendimento/filas", corpo);
    if (r.ok) aoSalvar(fila ? "Fila salva." : "Fila criada.");
    else setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
  }

  return (
    <form className="grid gap-3 rounded-md border border-linha p-3" onSubmit={(e) => void salvar(e)}>
      {mensagem && <Aviso {...mensagem} />}
      <Campo
        id="fila-nome"
        name="nome"
        rotulo="Nome"
        required
        maxLength={80}
        defaultValue={fila?.nome ?? ""}
      />
      <label className="grid min-w-0 gap-1.5 text-sm">
        <span className="font-medium">Gestor (fica com o chamado enquanto ninguém pega)</span>
        <select name="gestor" className={seletor} defaultValue={fila?.gestor?.id ?? ""}>
          <option value="">Sem gestor (quem cuida do atendimento)</option>
          {pessoas.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nome}
            </option>
          ))}
        </select>
      </label>
      <label className="grid min-w-0 gap-1.5 text-sm">
        <span className="font-medium">Distribuição</span>
        <select name="distribuicao" className={seletor} defaultValue={fila?.distribuicao ?? "manual"}>
          {(Object.keys(NOMES_DA_DISTRIBUICAO) as DistribuicaoDaFila[]).map((d) => (
            <option key={d} value={d}>
              {NOMES_DA_DISTRIBUICAO[d]}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="grid min-w-0 gap-1.5 text-sm">
        <legend className="font-medium">Pessoas</legend>
        <div className="flex flex-wrap gap-3">
          {pessoas.map((p) => (
            <label key={p.id} className="inline-flex items-center gap-1.5">
              <input type="checkbox" name={`pessoa-${p.id}`} defaultChecked={naFila.has(p.id)} />
              {p.nome}
            </label>
          ))}
        </div>
      </fieldset>
      {agentes.length > 0 && (
        <fieldset className="grid min-w-0 gap-1.5 text-sm">
          <legend className="font-medium">Agentes (não entram no rodízio)</legend>
          <div className="flex flex-wrap gap-3">
            {agentes.map((a) => (
              <label key={a.id} className="inline-flex items-center gap-1.5">
                <input type="checkbox" name={`agente-${a.id}`} defaultChecked={naFila.has(a.id)} />
                {a.nome}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {!fila?.padrao && (
        <label className="inline-flex items-center gap-2 text-sm">
          <input type="checkbox" name="padrao" />
          Fila padrão (recebe os chamados sem fila)
        </label>
      )}
      <div className="flex gap-2">
        <Button type="submit">Salvar</Button>
        <Button type="button" variant="fantasma" onClick={aoFechar}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

function Categorias({
  categorias,
  filas,
  podeConfigurar,
  aoMudar,
}: {
  categorias: CategoriaDeChamado[] | null;
  filas: Fila[];
  podeConfigurar: boolean;
  aoMudar: () => void;
}) {
  const [editando, setEditando] = useState<CategoriaDeChamado | "nova" | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const raizes = (categorias ?? []).filter((g) => !g.paiId);

  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const atual = editando === "nova" ? null : editando;
    const corpo = {
      nome: String(f.get("nome")).trim(),
      paiId: String(f.get("pai")) || null,
      filaId: String(f.get("fila")) || null,
      prioridadePadrao: (String(f.get("prioridade")) || null) as PrioridadeDoChamado | null,
      ativa: f.get("ativa") === "on",
    };
    const r = await pedir(
      "POST",
      atual ? `/atendimento/categorias/${atual.id}` : "/atendimento/categorias",
      corpo,
    );
    if (r.ok) {
      setEditando(null);
      setMensagem({ tipo: "ok", texto: atual ? "Categoria salva." : "Categoria criada." });
      aoMudar();
    } else setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
  }

  const atual = editando && editando !== "nova" ? editando : null;
  return (
    <Card className="gap-3">
      <div className="flex items-center justify-between gap-2">
        <CardTitulo>Categorias</CardTitulo>
        {podeConfigurar && (
          <Button size="pequeno" variant="contorno" onClick={() => setEditando("nova")}>
            <Plus />
            Nova categoria
          </Button>
        )}
      </div>
      <CardDescricao>
        Em até dois níveis (ex.: Financeiro › Segunda via). A categoria leva o chamado para a fila dela e dá a
        prioridade de início; a de baixo usa as da de cima quando não tem as suas.
      </CardDescricao>
      {mensagem && <Aviso {...mensagem} />}
      {editando && (
        <form
          key={atual?.id ?? "nova"}
          className="grid gap-3 rounded-md border border-linha p-3"
          onSubmit={(e) => void salvar(e)}
        >
          <Campo
            id="categoria-nome"
            name="nome"
            rotulo="Nome"
            required
            maxLength={80}
            defaultValue={atual?.nome ?? ""}
          />
          <label className="grid min-w-0 gap-1.5 text-sm">
            <span className="font-medium">Dentro de</span>
            <select name="pai" className={seletor} defaultValue={atual?.paiId ?? ""}>
              <option value="">Nenhuma (primeiro nível)</option>
              {raizes
                .filter((g) => g.id !== atual?.id)
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.nome}
                  </option>
                ))}
            </select>
          </label>
          <label className="grid min-w-0 gap-1.5 text-sm">
            <span className="font-medium">Fila</span>
            <select name="fila" className={seletor} defaultValue={atual?.fila?.id ?? ""}>
              <option value="">A da categoria de cima (ou a padrão)</option>
              {filas.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nome}
                </option>
              ))}
            </select>
          </label>
          <label className="grid min-w-0 gap-1.5 text-sm">
            <span className="font-medium">Prioridade de início</span>
            <select name="prioridade" className={seletor} defaultValue={atual?.prioridadePadrao ?? ""}>
              <option value="">A da categoria de cima (ou normal)</option>
              {PRIORIDADES_DO_CHAMADO.map((p) => (
                <option key={p} value={p}>
                  {NOMES_DAS_PRIORIDADES_DO_CHAMADO[p]}
                </option>
              ))}
            </select>
          </label>
          <label className="inline-flex items-center gap-2 text-sm">
            <input type="checkbox" name="ativa" defaultChecked={atual?.ativa ?? true} />
            Ativa (aparece para escolher)
          </label>
          <div className="flex gap-2">
            <Button type="submit">Salvar</Button>
            <Button type="button" variant="fantasma" onClick={() => setEditando(null)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
      <ul className="grid gap-1 text-sm">
        {(categorias ?? []).map((g) => (
          <li key={g.id} className={`flex flex-wrap items-center gap-2 ${g.paiId ? "pl-5" : ""}`}>
            <span className="min-w-0 flex-1">
              <span className={g.paiId ? "" : "font-medium"}>{g.nome}</span>
              {g.ativa ? "" : " (arquivada)"}
              <span className="block text-xs text-texto-2">
                {g.fila ? `Fila ${g.fila.nome}` : "Fila de cima"}
                {g.prioridadePadrao ? ` · ${NOMES_DAS_PRIORIDADES_DO_CHAMADO[g.prioridadePadrao]}` : ""}
              </span>
            </span>
            {podeConfigurar && (
              <Button size="pequeno" variant="fantasma" onClick={() => setEditando(g)}>
                Editar
              </Button>
            )}
          </li>
        ))}
        {categorias?.length === 0 && <li className="text-texto-2">Nenhuma categoria ainda.</li>}
      </ul>
    </Card>
  );
}

function Prazos({
  categorias,
  podeConfigurar,
}: {
  categorias: CategoriaDeChamado[];
  podeConfigurar: boolean;
}) {
  const { dados, carregar } = useCarregar<{ regras: RegraDePrazo[] }>("/atendimento/prazos");
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const regras = dados?.regras ?? [];
  const geral = (p: PrioridadeDoChamado) =>
    regras.find((r) => r.prioridade === p && !r.categoria && !r.contrato);
  const especificas = regras.filter((r) => r.categoria || r.contrato);

  /** Grava uma regra; com o texto de ok, já avisa e recarrega (sem ele, quem chamou avisa no fim). */
  async function gravar(corpo: Record<string, unknown>, ok?: string) {
    const r = await pedir("POST", "/atendimento/prazos", corpo);
    if (!r.ok) setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    else if (ok) setMensagem({ tipo: "ok", texto: ok });
    if (!r.ok || ok) void carregar();
    return r.ok;
  }
  const lerHoras = (f: FormData, nome: string) => minutosDoTexto(String(f.get(nome)));

  async function salvarGerais(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    for (const p of PRIORIDADES_DO_CHAMADO) {
      const responder = lerHoras(f, `responder-${p}`);
      const resolver = lerHoras(f, `resolver-${p}`);
      if (responder === undefined || resolver === undefined)
        return setMensagem({
          tipo: "erro",
          texto: "Escreva os prazos em horas, por exemplo 4, 1,5 ou 1h30.",
        });
      const atual = geral(p);
      if (atual?.minutosParaResponder === responder && atual?.minutosParaResolver === resolver) continue;
      if (!(await gravar({ prioridade: p, minutosParaResponder: responder, minutosParaResolver: resolver })))
        return;
    }
    await carregar();
    setMensagem({ tipo: "ok", texto: "Prazos salvos." });
  }

  async function salvarEspecifica(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const responder = lerHoras(f, "responder");
    const resolver = lerHoras(f, "resolver");
    if (responder === undefined || resolver === undefined)
      return setMensagem({ tipo: "erro", texto: "Escreva os prazos em horas, por exemplo 4, 1,5 ou 1h30." });
    const ok = await gravar(
      {
        prioridade: String(f.get("prioridade")),
        categoriaId: String(f.get("categoria")),
        minutosParaResponder: responder,
        minutosParaResolver: resolver,
      },
      "Prazo da categoria salvo.",
    );
    if (ok) form.reset();
  }

  return (
    <Card className="gap-3">
      <CardTitulo>Prazos</CardTitulo>
      <CardDescricao>
        Em horas do horário de atendimento. O relógio para enquanto o chamado espera o cliente ou terceiros.
        Deixe em branco para não ter prazo; sem nada salvo, vale o padrão que aparece apagado.
      </CardDescricao>
      {mensagem && <Aviso {...mensagem} />}
      <form className="grid gap-2" onSubmit={(e) => void salvarGerais(e)}>
        <div className="grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem] items-end gap-2 text-xs font-medium text-texto-2">
          <span>Prioridade</span>
          <span>Responder</span>
          <span>Resolver</span>
        </div>
        {PRIORIDADES_DO_CHAMADO.map((p) => {
          const r = geral(p);
          const horas = (m: number | null | undefined) =>
            m === undefined ? "" : m === null ? "" : String(m / 60).replace(".", ",");
          return (
            <div
              key={`${p}-${r?.id ?? "padrao"}`}
              className="grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem] items-center gap-2 text-sm"
            >
              <span>{NOMES_DAS_PRIORIDADES_DO_CHAMADO[p]}</span>
              <input
                aria-label={`Horas para responder, prioridade ${NOMES_DAS_PRIORIDADES_DO_CHAMADO[p]}`}
                name={`responder-${p}`}
                className={`${seletor} w-full min-w-0`}
                disabled={!podeConfigurar}
                placeholder={horas(PRAZOS_PADRAO[p].minutosParaResponder)}
                defaultValue={
                  r ? horas(r.minutosParaResponder) : horas(PRAZOS_PADRAO[p].minutosParaResponder)
                }
              />
              <input
                aria-label={`Horas para resolver, prioridade ${NOMES_DAS_PRIORIDADES_DO_CHAMADO[p]}`}
                name={`resolver-${p}`}
                className={`${seletor} w-full min-w-0`}
                disabled={!podeConfigurar}
                placeholder={horas(PRAZOS_PADRAO[p].minutosParaResolver)}
                defaultValue={r ? horas(r.minutosParaResolver) : horas(PRAZOS_PADRAO[p].minutosParaResolver)}
              />
            </div>
          );
        })}
        {podeConfigurar && (
          <div>
            <Button type="submit">Salvar prazos</Button>
          </div>
        )}
      </form>

      <h3 className="mt-2 text-sm font-semibold">Prazos por categoria ou contrato</h3>
      <ul className="grid gap-1 text-sm">
        {especificas.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1">
              {r.categoria ? `Categoria ${r.categoria.nome}` : `Contrato ${r.contrato?.nome ?? ""}`} ·{" "}
              {NOMES_DAS_PRIORIDADES_DO_CHAMADO[r.prioridade]}: responder em{" "}
              {textoDosMinutos(r.minutosParaResponder)}, resolver em {textoDosMinutos(r.minutosParaResolver)}
            </span>
            {podeConfigurar && (
              <Button
                size="pequeno"
                variant="fantasma"
                onClick={async () => {
                  await pedir("DELETE", `/atendimento/prazos/${r.id}`);
                  void carregar();
                }}
              >
                Tirar
              </Button>
            )}
          </li>
        ))}
        {especificas.length === 0 && <li className="text-texto-2">Nenhum prazo específico.</li>}
      </ul>
      {podeConfigurar && categorias.length > 0 && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => void salvarEspecifica(e)}>
          <label className="grid min-w-0 gap-1.5 text-sm">
            <span className="font-medium">Categoria</span>
            <select name="categoria" className={seletor} required>
              {categorias.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.caminho}
                </option>
              ))}
            </select>
          </label>
          <label className="grid min-w-0 gap-1.5 text-sm">
            <span className="font-medium">Prioridade</span>
            <select name="prioridade" className={seletor} defaultValue="normal">
              {PRIORIDADES_DO_CHAMADO.map((p) => (
                <option key={p} value={p}>
                  {NOMES_DAS_PRIORIDADES_DO_CHAMADO[p]}
                </option>
              ))}
            </select>
          </label>
          <Campo id="prazo-responder" name="responder" rotulo="Responder (h)" className="w-24" />
          <Campo id="prazo-resolver" name="resolver" rotulo="Resolver (h)" className="w-24" />
          <Button type="submit" variant="contorno">
            Acrescentar
          </Button>
        </form>
      )}
    </Card>
  );
}

function Horario({ podeConfigurar }: { podeConfigurar: boolean }) {
  const { dados, carregar } = useCarregar<{ horario: HorarioDoAtendimento; feriados: Feriado[] }>(
    "/atendimento/horario",
  );
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [ano, setAno] = useState(new Date().getFullYear());
  if (!dados) return null;
  const { horario, feriados } = dados;

  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const novo: HorarioDeAtendimento = {};
    DIAS.forEach((_, i) => {
      if (f.get(`dia-${i}`) !== "on") return;
      const intervalos: [string, string][] = [[String(f.get(`inicio-${i}`)), String(f.get(`fim-${i}`))]];
      const pausaInicio = String(f.get(`pausa-inicio-${i}`));
      const pausaFim = String(f.get(`pausa-fim-${i}`));
      // A pausa (o almoço) divide o dia em dois intervalos.
      if (pausaInicio && pausaFim) {
        const [inicio, fim] = intervalos[0] as [string, string];
        intervalos.splice(0, 1, [inicio, pausaInicio], [pausaFim, fim]);
      }
      novo[String(i)] = intervalos;
    });
    const r = await pedir("POST", "/atendimento/horario", {
      horario: novo,
      percentualDoAviso: Number(f.get("percentual")) || 80,
    });
    setMensagem(r.ok ? { tipo: "ok", texto: "Horário salvo." } : { tipo: "erro", texto: r.mensagem ?? "" });
    void carregar();
  }

  async function feriado(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const r = await pedir("POST", "/atendimento/feriados", {
      dia: String(f.get("dia")),
      nome: String(f.get("nome")).trim(),
    });
    setMensagem(r.ok ? null : { tipo: "erro", texto: r.mensagem ?? "" });
    if (r.ok) form.reset();
    void carregar();
  }

  return (
    <Card className="gap-3">
      <CardTitulo>Horário de atendimento</CardTitulo>
      <CardDescricao>
        Os prazos só contam nestes horários, no fuso da empresa, e não contam nos feriados.
      </CardDescricao>
      {mensagem && <Aviso {...mensagem} />}
      <form className="grid gap-2" onSubmit={(e) => void salvar(e)}>
        {DIAS.map((nome, i) => {
          const intervalos = horario.horario[String(i)] ?? [];
          const primeiro = intervalos[0];
          const ultimo = intervalos[intervalos.length - 1];
          return (
            <div key={nome} className="flex flex-wrap items-center gap-2 text-sm">
              <label className="inline-flex w-24 items-center gap-1.5">
                <input
                  type="checkbox"
                  name={`dia-${i}`}
                  defaultChecked={intervalos.length > 0}
                  disabled={!podeConfigurar}
                />
                {nome}
              </label>
              <input
                aria-label={`Início, ${nome}`}
                type="time"
                name={`inicio-${i}`}
                className="h-9 rounded-md border border-linha bg-cartao px-2"
                defaultValue={primeiro?.[0] ?? "08:00"}
                disabled={!podeConfigurar}
              />
              <span>às</span>
              <input
                aria-label={`Fim, ${nome}`}
                type="time"
                name={`fim-${i}`}
                className="h-9 rounded-md border border-linha bg-cartao px-2"
                defaultValue={ultimo?.[1] === "24:00" ? "23:59" : (ultimo?.[1] ?? "18:00")}
                disabled={!podeConfigurar}
              />
              <span className="text-texto-2">pausa</span>
              <input
                aria-label={`Começo da pausa, ${nome}`}
                type="time"
                name={`pausa-inicio-${i}`}
                className="h-9 rounded-md border border-linha bg-cartao px-2"
                defaultValue={intervalos.length > 1 ? primeiro?.[1] : ""}
                disabled={!podeConfigurar}
              />
              <input
                aria-label={`Fim da pausa, ${nome}`}
                type="time"
                name={`pausa-fim-${i}`}
                className="h-9 rounded-md border border-linha bg-cartao px-2"
                defaultValue={intervalos.length > 1 ? ultimo?.[0] : ""}
                disabled={!podeConfigurar}
              />
            </div>
          );
        })}
        <Campo
          id="percentual-do-aviso"
          name="percentual"
          type="number"
          min={50}
          max={95}
          rotulo="Avisar quando passar de quantos % do prazo"
          defaultValue={horario.percentualDoAviso}
          className="w-28"
          disabled={!podeConfigurar}
        />
        {podeConfigurar && (
          <div>
            <Button type="submit">Salvar horário</Button>
          </div>
        )}
      </form>

      <h3 className="mt-2 text-sm font-semibold">Feriados</h3>
      <ul className="grid gap-1 text-sm">
        {feriados.map((f) => (
          <li key={f.id} className="flex items-center gap-2">
            <span className="flex-1">
              {dataCurta(f.dia)} · {f.nome}
            </span>
            {podeConfigurar && (
              <Button
                size="pequeno"
                variant="fantasma"
                onClick={async () => {
                  await pedir("DELETE", `/atendimento/feriados/${f.id}`);
                  void carregar();
                }}
              >
                Tirar
              </Button>
            )}
          </li>
        ))}
        {feriados.length === 0 && <li className="text-texto-2">Nenhum feriado cadastrado.</li>}
      </ul>
      {podeConfigurar && (
        <>
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => void feriado(e)}>
            <Campo id="feriado-dia" name="dia" type="date" rotulo="Dia" required />
            <Campo id="feriado-nome" name="nome" rotulo="Nome" required maxLength={80} />
            <Button type="submit" variant="contorno">
              Acrescentar
            </Button>
          </form>
          <div className="flex flex-wrap items-end gap-2">
            <Campo
              id="feriados-ano"
              type="number"
              rotulo="Ano dos feriados nacionais"
              min={2020}
              max={2100}
              value={ano}
              onChange={(e) => setAno(Number(e.target.value))}
              className="w-28"
            />
            <Button
              type="button"
              variant="contorno"
              onClick={async () => {
                const r = await pedir<{ entraram: number }>("POST", "/atendimento/feriados/nacionais", {
                  ano,
                });
                setMensagem(
                  r.ok
                    ? {
                        tipo: "ok",
                        texto: `${r.dados?.entraram ?? 0} feriados nacionais de ${ano} acrescentados.`,
                      }
                    : { tipo: "erro", texto: r.mensagem ?? "" },
                );
                void carregar();
              }}
            >
              Trazer os feriados nacionais
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}

/**
 * As respostas prontas (M11-03): as mesmas da caixa de conversas, agora com a categoria do chamado (sem categoria,
 * valem para todas). Os campos entre chaves trocam pelos dados do chamado na hora de escrever. Cuidar delas é de quem
 * configura o atendimento; a API confere.
 */
function RespostasProntas({ categorias }: { categorias: CategoriaDeChamado[] }) {
  const lista = useCarregar<{ respostas: RespostaProntaDoChamado[]; podeCuidar: boolean }>(
    "/atendimento/respostas-prontas",
  );
  const [editando, setEditando] = useState<RespostaProntaDoChamado | "nova" | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const podeCuidar = lista.dados?.podeCuidar ?? false;
  const atual = editando && editando !== "nova" ? editando : null;

  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const categoriaId = String(f.get("categoria"));
    const r = await pedir(
      "POST",
      atual ? `/atendimento/respostas-prontas/${atual.id}` : "/atendimento/respostas-prontas",
      {
        nome: String(f.get("nome")).trim().toLowerCase(),
        texto: String(f.get("texto")).trim(),
        categoriaId: categoriaId || null,
      },
    );
    if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    setEditando(null);
    setMensagem({ tipo: "ok", texto: atual ? "Resposta pronta salva." : "Resposta pronta criada." });
    void lista.carregar();
  }

  async function apagar(resposta: RespostaProntaDoChamado) {
    const r = await pedir("DELETE", `/atendimento/respostas-prontas/${resposta.id}`);
    setMensagem(
      r.ok ? { tipo: "ok", texto: `/${resposta.nome} apagada.` } : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    setEditando(null);
    void lista.carregar();
  }

  return (
    <Card className="gap-3">
      <div className="flex items-center justify-between gap-2">
        <CardTitulo>Respostas prontas</CardTitulo>
        {podeCuidar && (
          <Button size="pequeno" variant="contorno" onClick={() => setEditando("nova")}>
            <Plus />
            Nova resposta pronta
          </Button>
        )}
      </div>
      <CardDescricao>
        As mesmas da caixa de conversas. No chamado, aparecem primeiro as da categoria dele. Campos que trocam
        sozinhos:{" "}
        {CAMPOS_DA_RESPOSTA_PRONTA.map(
          (c) => `{${c}} (${NOMES_DOS_CAMPOS_DA_RESPOSTA_PRONTA[c].toLowerCase()})`,
        ).join(", ")}
        .
      </CardDescricao>
      {mensagem && <Aviso {...mensagem} />}
      {editando && (
        <form
          key={atual?.id ?? "nova"}
          className="grid gap-3 rounded-md border border-linha p-3"
          onSubmit={(e) => void salvar(e)}
        >
          <Campo
            id="pronta-nome"
            name="nome"
            rotulo="Atalho (letras, números, - e _)"
            required
            maxLength={40}
            pattern="[a-z0-9][a-z0-9_\-]{0,39}"
            defaultValue={atual?.nome ?? ""}
          />
          <div className="grid gap-1.5">
            <label htmlFor="pronta-texto" className="text-sm font-medium">
              Texto
            </label>
            <textarea
              id="pronta-texto"
              name="texto"
              rows={4}
              required
              maxLength={4096}
              defaultValue={atual?.texto ?? ""}
              className="rounded-md border border-linha bg-cartao px-3 py-2 text-base"
            />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="pronta-categoria" className="text-sm font-medium">
              Categoria
            </label>
            <select
              id="pronta-categoria"
              name="categoria"
              className={seletor}
              defaultValue={atual?.categoria?.id ?? ""}
            >
              <option value="">Todas as categorias</option>
              {categorias
                .filter((c) => c.ativa)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.caminho}
                  </option>
                ))}
            </select>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit">Salvar</Button>
            <Button type="button" variant="contorno" onClick={() => setEditando(null)}>
              Cancelar
            </Button>
            {atual && (
              <Button type="button" variant="perigo" className="ml-auto" onClick={() => void apagar(atual)}>
                Apagar
              </Button>
            )}
          </div>
        </form>
      )}
      {lista.dados && lista.dados.respostas.length === 0 && (
        <p className="text-sm text-texto-2">Nenhuma resposta pronta ainda.</p>
      )}
      <ul className="grid gap-1">
        {(lista.dados?.respostas ?? []).map((p) => (
          <li key={p.id} className="flex min-w-0 items-center justify-between gap-2 text-sm">
            <span className="min-w-0 truncate">
              <span className="font-medium">/{p.nome}</span>
              <span className="text-texto-2"> · {p.categoria ? p.categoria.nome : "todas"}</span>
            </span>
            {podeCuidar && (
              <Button
                size="pequeno"
                variant="fantasma"
                onClick={() => setEditando(p)}
                aria-label={`Editar /${p.nome}`}
              >
                Editar
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/**
 * O portal do cliente (M11-07, decisão 0110): no ar, a entrada pelo código no WhatsApp e o acesso automático (o contato
 * do chamado novo ou do projeto ganha o acesso). O endereço é o da central de ajuda. As abas do financeiro (M11-10,
 * decisão 0113) nascem desligadas.
 */
function PortalDoCliente({ podeConfigurar }: { podeConfigurar: boolean }) {
  const { dados, carregar } = useCarregar<{ portal: ConfiguracaoDoPortal }>("/atendimento/portal");
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const portal = dados?.portal;
  async function salvar(
    campo:
      | "ligado"
      | "entradaPorWhatsapp"
      | "acessoAutomatico"
      | "mostraFaturas"
      | "mostraPropostas"
      | "mostraContratos",
    valor: boolean,
  ) {
    const r = await pedir("POST", "/atendimento/portal", { [campo]: valor });
    setMensagem(r.ok ? { tipo: "ok", texto: "Portal salvo." } : { tipo: "erro", texto: r.mensagem ?? "" });
    void carregar();
  }
  const opcoes = [
    {
      campo: "ligado",
      rotulo: "Portal no ar",
      dica: "Os contatos convidados entram e acompanham o que é deles.",
    },
    {
      campo: "entradaPorWhatsapp",
      rotulo: "Entrada pelo código no WhatsApp",
      dica: "Além do link por e-mail, o cliente pode receber um código pela conversa do WhatsApp da empresa.",
    },
    {
      campo: "acessoAutomatico",
      rotulo: "Acesso automático",
      dica: "O contato do chamado novo ou do projeto ganha o acesso sozinho, sem e-mail. Quem teve o acesso tirado não volta.",
    },
    {
      campo: "mostraFaturas",
      rotulo: "Mostrar as faturas",
      dica: "As contas a receber com cobrança: pagar, boleto, pedir segunda via (vira um chamado) e o recibo da paga.",
    },
    {
      campo: "mostraPropostas",
      rotulo: "Mostrar as propostas",
      dica: "As propostas enviadas ao cliente, que ele abre e aceita com o código, como pelo link do envio.",
    },
    {
      campo: "mostraContratos",
      rotulo: "Mostrar os contratos",
      dica: "Os contratos recorrentes, com o valor do período, a vigência e os itens.",
    },
  ] as const;
  return (
    <Card className="gap-3">
      <CardTitulo>Portal do cliente</CardTitulo>
      <CardDescricao>
        O cliente entra sem senha, por um link no e-mail, e acompanha o que é dele. Convide cada contato pela
        ficha dele.
      </CardDescricao>
      {mensagem && <Aviso {...mensagem} />}
      {portal && (
        <>
          {portal.endereco ? (
            <p className="text-sm break-all">
              Endereço:{" "}
              <a className="underline" href={`/portal/${portal.endereco}`} target="_blank" rel="noreferrer">
                {location.host}/portal/{portal.endereco}
              </a>
            </p>
          ) : (
            <CardDescricao>
              O portal usa o endereço da central de ajuda.{" "}
              <a className="underline" href="/atendimento/central">
                Defina o endereço da central
              </a>{" "}
              para ligar o portal.
            </CardDescricao>
          )}
          <div className="grid gap-3">
            {opcoes.map((o) => (
              <label key={o.campo} className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={portal[o.campo]}
                  disabled={!podeConfigurar || (o.campo === "ligado" && !portal.endereco && !portal.ligado)}
                  onChange={(e) => void salvar(o.campo, e.target.checked)}
                />
                <span>
                  {o.rotulo}
                  <span className="block text-texto-2">{o.dica}</span>
                </span>
              </label>
            ))}
          </div>
        </>
      )}
    </Card>
  );
}
