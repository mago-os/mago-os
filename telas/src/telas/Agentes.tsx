/**
 * Central de agentes (M2-03): a lista com situação, responsável, último sinal de vida e tarefas abertas, e a página
 * do agente. Todo mundo vê; só o administrador cadastra, edita, pausa, retoma e desliga (a API confere de novo).
 */

import {
  type ChaveDeAgente,
  MINUTOS_SEM_SINAL_PADRAO,
  type NumerosDasAvaliacoes,
  type SituacaoAgente,
} from "@mago-os/contratos";
import {
  ArrowLeft,
  AudioLines,
  BookOpen,
  Bot,
  Brain,
  CircleDollarSign,
  Import,
  KeyRound,
  Library,
  Plus,
  ScrollText,
  Search,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { listarPessoas, type PessoaDaEmpresa } from "@/acesso";
import {
  type AgenteNaLista,
  acaoNoAgente,
  cadastrarAgente,
  criarChave,
  editarAgente,
  listarAgentes,
  listarChaves,
  revogarChave,
  tipoDoAgente,
  verAgente,
} from "@/agentes";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { BotaoDeCopiar } from "@/componentes/ui/copiar";
import { cn } from "@/lib/utils";
import { irPara } from "@/navegacao";
import { pedir } from "@/tarefas";
import { useTempoReal } from "@/tempo-real";
import { Aviso } from "./Acesso";
import { useAoVoltar } from "./Administrador";
import { AvisoDoAgente } from "./AvisoDoAgente";
import { ConhecimentoNoAgente } from "./BaseDeConhecimento";
import { ExecucoesDoAgente } from "./Execucoes";
import { LimiteDeLeitura } from "./LimiteDeLeitura";
import { LimitesDoAgente } from "./LimitesDoAgente";
import { ModeloDoAgente } from "./ModeloDoAgente";
import { PararTodosOsAgentes } from "./Parada";
import { PersonalizarAgente } from "./PersonalizarAgente";
import { RegrasDoAgente } from "./RegrasDoAgente";
import { VozDoAgente } from "./VozDoAgente";

type Mensagem = { texto: string; tipo: "erro" | "ok" } | null;

const NOME_DA_SITUACAO: Record<SituacaoAgente, string> = {
  ativo: "Ativo",
  pausado: "Pausado",
  desligado: "Desligado",
};

const COR_DA_SITUACAO: Record<SituacaoAgente, string> = {
  ativo: "bg-ok/10 text-ok",
  pausado: "bg-alerta/10 text-alerta",
  desligado: "bg-suave text-texto-2",
};

const NOME_DOS_CANAIS = { os_dois: "MCP e API pública", mcp: "Só MCP", api: "Só API pública" } as const;

const EXPLICACAO_DA_LISTA =
  "Só as essenciais: o agente vê as tarefas, as instruções, a memória e as aprovações, e acha o resto com descobrir_acoes. Todas: vê todas as ferramentas de uma vez. Nas duas, qualquer ferramenta liberada funciona pelo nome.";

function Situacao({ situacao }: { situacao: SituacaoAgente }) {
  return (
    <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", COR_DA_SITUACAO[situacao])}>
      {NOME_DA_SITUACAO[situacao]}
    </span>
  );
}

export function ultimoSinal(iso: string | null): string {
  if (!iso) return "Nunca deu sinal";
  const minutos = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (minutos < 1) return "Sinal agora há pouco";
  if (minutos < 60) return `Sinal há ${minutos} min`;
  return `Último sinal em ${new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}`;
}

function usePessoasAtivas() {
  const [pessoas, setPessoas] = useState<PessoaDaEmpresa[]>([]);
  useEffect(() => {
    void listarPessoas().then((l) => setPessoas((l ?? []).filter((p) => p.situacao === "ativo")));
  }, []);
  return pessoas;
}

export function Agentes({
  podeCadastrar,
  podeContasDeIa = false,
  podeBase = false,
  podeParar = false,
  euId,
}: {
  podeCadastrar: boolean;
  podeContasDeIa?: boolean;
  /** Base de conhecimento (M9-14): o link para a biblioteca. */
  podeBase?: boolean;
  /** Parar todos os agentes (M4-09): quem pode desligar agentes. */
  podeParar?: boolean;
  euId: string;
}) {
  const [agentes, setAgentes] = useState<AgenteNaLista[] | null>(null);
  const [cadastrando, setCadastrando] = useState(false);
  const [busca, setBusca] = useState("");
  const [verDesligados, setVerDesligados] = useState(false);
  const [filtroSituacao, setFiltroSituacao] = useState<"todas" | "ativo" | "pausado">("todas");
  const [filtroTipo, setFiltroTipo] = useState<TipoNoFiltro | "todos">("todos");
  const [soMeus, setSoMeus] = useState(false);
  const carregar = useCallback(async () => {
    const r = await listarAgentes();
    setAgentes(r.dados ?? []);
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  useAoVoltar(carregar);
  // A lista mostra situação e tarefas abertas: qualquer mudança de agente ou tarefa pode alterá-la.
  useTempoReal(() => void carregar());

  // A busca olha o nome, o tipo e o responsável, sem diferença de acento nem de maiúscula.
  // Os desligados ficam escondidos até a pessoa pedir (pedido do Sandro em 29/12/2026).
  const termo = semAcento(busca.trim());
  const desligados = (agentes ?? []).filter((a) => a.situacao === "desligado").length;
  // Os botões de tipo mostram só os tipos que existem nesta empresa, com quantos há (sem contar os desligados).
  const vivos = (agentes ?? []).filter((a) => a.situacao !== "desligado");
  const tiposPresentes = TIPOS_NO_FILTRO.filter(([t]) => vivos.some((a) => tipoNoFiltro(a) === t));
  const quantos = (t: TipoNoFiltro) => vivos.filter((a) => tipoNoFiltro(a) === t).length;
  const filtrando = !!termo || filtroSituacao !== "todas" || filtroTipo !== "todos" || soMeus;
  const visiveis = (agentes ?? []).filter(
    (a) =>
      (verDesligados || a.situacao !== "desligado") &&
      (filtroSituacao === "todas" || a.situacao === filtroSituacao || a.situacao === "desligado") &&
      (filtroTipo === "todos" || tipoNoFiltro(a) === filtroTipo) &&
      (!soMeus || a.responsavelId === euId) &&
      (!termo ||
        semAcento(
          `${a.nome} ${tipoDoAgente(a, agentes?.find((b) => b.id === a.respondeAId)?.nome)} ${a.responsavelNome}`,
        ).includes(termo)),
  );

  const botaoDosDesligados =
    desligados > 0 ? (
      <Button variant="contorno" className="w-fit" onClick={() => setVerDesligados((v) => !v)}>
        {verDesligados
          ? "Esconder desligados"
          : desligados === 1
            ? "Mostrar 1 desligado"
            : `Mostrar ${desligados} desligados`}
      </Button>
    ) : null;

  return (
    <main className="mx-auto grid max-w-3xl gap-4 px-4 py-5 md:py-8">
      <div className="flex items-center justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="text-2xl font-bold tracking-tight">Agentes</h1>
          <p className="text-sm text-texto-2">Os agentes de IA que trabalham nesta empresa.</p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {podeCadastrar && (
            <a
              href="/agentes/importar"
              className="inline-flex h-10 items-center gap-1.5 rounded-md border border-linha px-3 text-sm font-medium hover:bg-suave"
            >
              <Import className="size-4" /> Importar agente
            </a>
          )}
          <a
            href="/agentes/instrucoes"
            className="inline-flex h-10 items-center gap-1.5 rounded-md border border-linha px-3 text-sm font-medium hover:bg-suave"
          >
            <ScrollText className="size-4" /> Instruções
          </a>
          <a
            href="/agentes/skills"
            className="inline-flex h-10 items-center gap-1.5 rounded-md border border-linha px-3 text-sm font-medium hover:bg-suave"
          >
            <BookOpen className="size-4" /> Skills
          </a>
          <a
            href="/agentes/memoria"
            className="inline-flex h-10 items-center gap-1.5 rounded-md border border-linha px-3 text-sm font-medium hover:bg-suave"
          >
            <Brain className="size-4" /> Memória
          </a>
          {podeBase && (
            <a
              href="/agentes/conhecimento"
              className="inline-flex h-10 items-center gap-1.5 rounded-md border border-linha px-3 text-sm font-medium hover:bg-suave"
            >
              <Library className="size-4" /> Base de conhecimento
            </a>
          )}
          {podeContasDeIa && (
            <a
              href="/agentes/custos"
              className="inline-flex h-10 items-center gap-1.5 rounded-md border border-linha px-3 text-sm font-medium hover:bg-suave"
            >
              <CircleDollarSign className="size-4" /> Custos
            </a>
          )}
          {podeContasDeIa && (
            <a
              href="/agentes/voz"
              className="inline-flex h-10 items-center gap-1.5 rounded-md border border-linha px-3 text-sm font-medium hover:bg-suave"
            >
              <AudioLines className="size-4" /> Voz
            </a>
          )}
          {podeContasDeIa && (
            <a
              href="/agentes/contas-de-ia"
              className="inline-flex h-10 items-center gap-1.5 rounded-md border border-linha px-3 text-sm font-medium hover:bg-suave"
            >
              <KeyRound className="size-4" /> Contas de IA
            </a>
          )}
          {podeCadastrar && !cadastrando && (
            <Button onClick={() => setCadastrando(true)}>
              <Plus /> Cadastrar
            </Button>
          )}
        </div>
      </div>
      {cadastrando && (
        <FormularioDoAgente
          euId={euId}
          aoCancelar={() => setCadastrando(false)}
          aoSalvar={(id) => irPara(`/agentes/${id}`)}
        />
      )}
      {agentes && agentes.length === 0 && <p className="text-sm text-texto-2">Nenhum agente cadastrado.</p>}
      {agentes && agentes.length > 0 && (
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-texto-3" />
          <input
            type="search"
            aria-label="Buscar agente"
            placeholder="Buscar pelo nome, tipo ou responsável"
            className="h-10 w-full rounded-md border border-linha bg-cartao pr-3 pl-9 text-base sm:text-sm"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
      )}
      {agentes && agentes.length > 0 && (
        <div className="grid gap-2">
          <fieldset className="flex flex-wrap items-center gap-1.5">
            <legend className="sr-only">Situação</legend>
            {(
              [
                ["todas", "Todas as situações"],
                ["ativo", "Ativos"],
                ["pausado", "Pausados"],
              ] as const
            ).map(([valor, rotulo]) => (
              <Chip key={valor} ligado={filtroSituacao === valor} aoClicar={() => setFiltroSituacao(valor)}>
                {rotulo}
              </Chip>
            ))}
            <span className="mx-1 h-4 w-px bg-linha" aria-hidden="true" />
            <Chip ligado={soMeus} aoClicar={() => setSoMeus((v) => !v)}>
              Sou o responsável
            </Chip>
          </fieldset>
          {tiposPresentes.length > 1 && (
            <fieldset className="flex flex-wrap gap-1.5">
              <legend className="sr-only">Tipo</legend>
              <Chip ligado={filtroTipo === "todos"} aoClicar={() => setFiltroTipo("todos")}>
                Todos os tipos
              </Chip>
              {tiposPresentes.map(([valor, rotulo]) => (
                <Chip key={valor} ligado={filtroTipo === valor} aoClicar={() => setFiltroTipo(valor)}>
                  {rotulo} ({quantos(valor)})
                </Chip>
              ))}
            </fieldset>
          )}
          {filtrando && (
            <button
              type="button"
              className="w-fit text-xs text-texto-2 underline"
              onClick={() => {
                setBusca("");
                setFiltroSituacao("todas");
                setFiltroTipo("todos");
                setSoMeus(false);
              }}
            >
              Limpar a busca e os filtros
            </button>
          )}
        </div>
      )}
      {agentes && agentes.length > 0 && visiveis.length === 0 && (
        <p className="text-sm text-texto-2">
          {filtrando
            ? termo
              ? `Nenhum agente encontrado com "${busca.trim()}" e esses filtros.`
              : "Nenhum agente com esses filtros."
            : "Todos os agentes estão desligados."}
        </p>
      )}
      <ul className="grid gap-2">
        {visiveis.map((a) => (
          <li key={a.id}>
            <a
              href={`/agentes/${a.id}`}
              className="grid gap-1.5 rounded-lg border border-linha bg-cartao p-3 transition-colors hover:bg-suave"
            >
              <span className="flex items-center gap-2 font-medium">
                <Bot className="size-4 text-texto-2" /> {a.nome}
              </span>
              <span className="flex flex-wrap items-center gap-2 text-xs text-texto-2">
                <Situacao situacao={a.situacao} />
                <span className="rounded-full border border-linha px-2 py-0.5 font-medium">
                  {tipoDoAgente(a, agentes?.find((b) => b.id === a.respondeAId)?.nome)}
                </span>
                <span>Responsável: {a.responsavelNome}</span>
                <span>
                  {a.tarefasAbertas === 1 ? "1 tarefa aberta" : `${a.tarefasAbertas} tarefas abertas`}
                </span>
                <span className="ml-auto">{ultimoSinal(a.ultimoSinalEm)}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
      {podeParar && agentes && agentes.length > 0 ? (
        <PararTodosOsAgentes aoLado={botaoDosDesligados} />
      ) : (
        botaoDosDesligados
      )}
    </main>
  );
}

function FormularioDoAgente({
  euId,
  atual,
  aoCancelar,
  aoSalvar,
}: {
  euId: string;
  atual?: AgenteNaLista;
  aoCancelar: () => void;
  aoSalvar: (id: string) => void;
}) {
  const pessoas = usePessoasAtivas();
  const [mensagem, setMensagem] = useState<Mensagem>(null);

  async function aoEnviar(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const f = new FormData(evento.currentTarget);
    const dados = {
      nome: String(f.get("nome")).trim(),
      descricao: String(f.get("descricao")).trim() || null,
      ondeRoda: String(f.get("ondeRoda")).trim() || null,
      responsavelId: String(f.get("responsavelId")),
      minutosSemSinal: Number(f.get("minutosSemSinal")),
      ...(atual && atual.tipo === "externo" && f.get("canais")
        ? { canais: String(f.get("canais")) as "mcp" | "api" | "os_dois" }
        : {}),
      ...(atual && atual.tipo === "externo" && f.get("listaDeFerramentas")
        ? { listaDeFerramentas: String(f.get("listaDeFerramentas")) as "essenciais" | "todas" }
        : {}),
    };
    const r = atual ? await editarAgente(atual.id, dados) : await cadastrarAgente(dados);
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    aoSalvar(r.dados.id);
  }

  return (
    <Card className="gap-4">
      <div className="grid gap-1">
        <CardTitulo>{atual ? "Editar agente" : "Cadastrar agente"}</CardTitulo>
        {!atual && (
          <CardDescricao>
            O agente roda fora do Mago OS e entra pelo MCP com uma chave própria (a chave vem na próxima
            etapa).
          </CardDescricao>
        )}
      </div>
      <form className="grid gap-3" onSubmit={(e) => void aoEnviar(e)}>
        <Campo id="nome" name="nome" rotulo="Nome" required maxLength={80} defaultValue={atual?.nome} />
        <Campo
          id="ondeRoda"
          name="ondeRoda"
          rotulo="Onde roda (opcional)"
          maxLength={100}
          placeholder="Ex.: Mac do Sandro, VPS01"
          defaultValue={atual?.ondeRoda ?? ""}
        />
        <div className="grid gap-1.5">
          <label htmlFor="descricao" className="text-sm font-medium">
            Para que serve (opcional)
          </label>
          <textarea
            id="descricao"
            name="descricao"
            rows={2}
            maxLength={1000}
            defaultValue={atual?.descricao ?? ""}
            className="rounded-md border border-linha bg-cartao px-3 py-2 text-base"
          />
        </div>
        <div className="grid gap-1.5">
          <label htmlFor="responsavelId" className="text-sm font-medium">
            Pessoa responsável
          </label>
          <select
            id="responsavelId"
            name="responsavelId"
            required
            defaultValue={atual?.responsavelId ?? euId}
            key={pessoas.length}
            className="h-11 rounded-md border border-linha bg-cartao px-3 text-base"
          >
            {/* Quem é responsável hoje aparece mesmo que já não esteja ativo: salvar não troca sem querer. */}
            {atual && !pessoas.some((p) => p.id === atual.responsavelId) && (
              <option value={atual.responsavelId}>{atual.responsavelNome}</option>
            )}
            {pessoas.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
          </select>
        </div>
        <Campo
          id="minutosSemSinal"
          name="minutosSemSinal"
          type="number"
          min={2}
          max={1440}
          required
          rotulo="Minutos sem sinal até a tarefa voltar para a fila"
          defaultValue={atual?.minutosSemSinal ?? MINUTOS_SEM_SINAL_PADRAO}
        />
        {atual?.tipo === "externo" && (
          <div className="grid gap-1.5">
            <label htmlFor="canais" className="text-sm font-medium">
              Por onde a chave do agente entra
            </label>
            <select
              id="canais"
              name="canais"
              defaultValue={atual.canais}
              className="h-11 rounded-md border border-linha bg-cartao px-2"
            >
              <option value="os_dois">MCP e API pública</option>
              <option value="mcp">Só MCP</option>
              <option value="api">Só API pública</option>
            </select>
          </div>
        )}
        {atual?.tipo === "externo" && (
          <div className="grid gap-1.5">
            <label htmlFor="listaDeFerramentas" className="text-sm font-medium">
              Ferramentas na lista
            </label>
            <select
              id="listaDeFerramentas"
              name="listaDeFerramentas"
              defaultValue={atual.listaDeFerramentas}
              className="h-11 rounded-md border border-linha bg-cartao px-2"
            >
              <option value="essenciais">Só as essenciais</option>
              <option value="todas">Todas</option>
            </select>
            <p className="text-xs text-texto-2">{EXPLICACAO_DA_LISTA}</p>
          </div>
        )}
        {mensagem && <Aviso {...mensagem} />}
        <div className="flex gap-2">
          <Button type="submit">{atual ? "Salvar" : "Cadastrar agente"}</Button>
          <Button type="button" variant="fantasma" onClick={aoCancelar}>
            Cancelar
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function PaginaDoAgente({
  id,
  podeEditar,
  podeDesligar,
  personalizar = { duplicar: false, voltar: false, duplicarSkill: false },
  podeBase = false,
  euId,
}: {
  id: string;
  podeEditar: boolean;
  podeDesligar: boolean;
  /** M9-14: o cartão da base de conhecimento (quem vê a base). */
  podeBase?: boolean;
  /** M9-13: o que a pessoa pode no quadro "Personalizar" (cada botão tem a própria permissão na API). */
  personalizar?: { duplicar: boolean; voltar: boolean; duplicarSkill: boolean };
  euId: string;
}) {
  const [agente, setAgente] = useState<AgenteNaLista | null | undefined>(undefined);
  const [editando, setEditando] = useState(false);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [aba, setAba] = useState<AbaDoAgente>(abaDoEndereco);
  function trocarDeAba(nova: AbaDoAgente) {
    setAba(nova);
    const url = new URL(window.location.href);
    if (nova === "visao") url.searchParams.delete("aba");
    else url.searchParams.set("aba", nova);
    window.history.replaceState(window.history.state, "", url);
  }
  const carregar = useCallback(async () => {
    const r = await verAgente(id);
    setAgente(r.ok && r.dados ? r.dados : null);
  }, [id]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  useAoVoltar(carregar);
  useTempoReal((aviso) => {
    if (aviso.tipo === "reconectou" || aviso.id === id || aviso.tipo === "tarefa") void carregar();
  });

  if (agente === undefined) return <main className="min-h-dvh" aria-busy="true" />;
  if (agente === null) {
    return (
      <main className="mx-auto grid max-w-3xl gap-4 px-4 py-5 md:py-8">
        <Voltar />
        <p className="text-texto-2">Agente não encontrado.</p>
      </main>
    );
  }

  async function acao(qual: "pausar" | "retomar" | "desligar") {
    if (
      qual === "desligar" &&
      !window.confirm(
        "Desligar este agente? Ele para na hora, as chaves deixam de valer e as tarefas dele voltam para a fila. Não tem volta.",
      )
    )
      return;
    const r = await acaoNoAgente(id, qual);
    setMensagem(
      r.ok
        ? {
            tipo: "ok",
            texto: { pausar: "Agente pausado.", retomar: "Agente retomado.", desligar: "Agente desligado." }[
              qual
            ],
          }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    void carregar();
  }

  const desligado = agente.situacao === "desligado";
  const interno = agente.tipo === "interno";
  const podeTestar = interno && !desligado && (podeEditar || agente.responsavelId === euId);

  const visao = (
    <>
      <Card className="gap-2 text-sm">
        <Linha rotulo="Responsável" valor={agente.responsavelNome} />
        {agente.tipo === "externo" ? (
          <>
            <Linha rotulo="Onde roda" valor={agente.ondeRoda ?? "Não informado"} />
            <Linha rotulo="Tipo" valor="Externo (entra pelo MCP)" />
            {/* M12-11: a forma de conexão e a lista de ferramentas aparecem na página, com a explicação. */}
            <Linha rotulo="Forma de conexão" valor={NOME_DOS_CANAIS[agente.canais]} />
            <p className="text-xs text-texto-2">
              Por onde a chave do agente entra: pelo servidor MCP, pela API pública ou pelos dois.
            </p>
            <Linha
              rotulo="Ferramentas na lista"
              valor={agente.listaDeFerramentas === "todas" ? "Todas" : "Só as essenciais"}
            />
            <p className="text-xs text-texto-2">{EXPLICACAO_DA_LISTA}</p>
          </>
        ) : (
          <Linha
            rotulo="Tipo"
            valor={
              agente.papel === "coordenador"
                ? "Interno: coordenador"
                : agente.papel === "atendimento"
                  ? "Interno: atendimento dos clientes"
                  : "Interno: Gerente de projetos"
            }
          />
        )}
        <Linha
          rotulo="Tarefas abertas"
          valor={agente.tarefasAbertas === 1 ? "1" : String(agente.tarefasAbertas)}
        />
        {agente.tipo === "externo" && (
          <Linha rotulo="Sem sinal por" valor={`${agente.minutosSemSinal} min, a tarefa volta para a fila`} />
        )}
        {agente.desligadoEm && (
          <Linha rotulo="Desligado em" valor={new Date(agente.desligadoEm).toLocaleString("pt-BR")} />
        )}
      </Card>
      {/* M12-08: a área de testes e a prova, para quem pode editar o agente e o responsável. */}
      {podeTestar && (
        <Card className="gap-2">
          <CardTitulo>Testar o agente</CardTitulo>
          <CardDescricao>
            Converse com o agente sem tocar em nada de verdade, com papéis de cliente prontos e um rascunho
            que vale só no teste.
          </CardDescricao>
          <a href={`/agentes/${agente.id}/testar`} className="w-fit text-sm underline">
            Abrir a área de testes
          </a>
        </Card>
      )}
      {podeTestar && (
        <Card className="gap-2">
          <CardTitulo>Prova do agente</CardTitulo>
          <CardDescricao>
            A nota de 0 a 10 dos casos de prova e a bateria de golpe. Uma mudança nas instruções, no modelo ou
            numa skill só entra no ar se o agente passar.
          </CardDescricao>
          <a href={`/agentes/${agente.id}/prova`} className="w-fit text-sm underline">
            Ver a prova
          </a>
        </Card>
      )}
      {interno && (
        <AvaliacoesDoAgente
          agenteId={agente.id}
          podeVerExemplos={agente.responsavelId === euId || podeEditar}
        />
      )}
    </>
  );

  const configuracao =
    interno && !desligado ? (
      <>
        {podeEditar && (
          <ModeloDoAgente
            agenteId={agente.id}
            pausado={agente.situacao === "pausado"}
            aoMudar={() => void carregar()}
          />
        )}
        {/* M12-14: a voz nas respostas em áudio. */}
        {podeEditar && <VozDoAgente agenteId={agente.id} />}
        {podeBase && <ConhecimentoNoAgente agenteId={agente.id} podeEditar={podeEditar} />}
        {/* M9-13: criar outro SDR, voltar ao original e duplicar as skills prontas (agentes de atendimento). */}
        {agente.papel === "atendimento" &&
          (personalizar.duplicar || personalizar.voltar || personalizar.duplicarSkill) && (
            <PersonalizarAgente agenteId={agente.id} nome={agente.nome} pode={personalizar} />
          )}
      </>
    ) : null;
  const temConfiguracao =
    interno &&
    !desligado &&
    (podeEditar ||
      podeBase ||
      (agente.papel === "atendimento" &&
        (personalizar.duplicar || personalizar.voltar || personalizar.duplicarSkill)));

  const acesso =
    agente.tipo === "externo" ? (
      <>
        {podeEditar && <ChavesDoAgente agenteId={agente.id} desligado={desligado} />}
        {podeEditar && !desligado && <AvisoDoAgente agenteId={agente.id} />}
        {/* M12-12: o limite de leitura do agente externo e o quadro da pausa por passar do limite. */}
        {!desligado && (
          <LimiteDeLeitura agenteId={agente.id} podeEditar={podeEditar} aoMudar={() => void carregar()} />
        )}
      </>
    ) : null;
  const temAcesso = agente.tipo === "externo" && (podeEditar || !desligado);

  const abas: { id: AbaDoAgente; nome: string; conteudo: React.ReactNode }[] = [
    { id: "visao", nome: "Visão geral", conteudo: visao },
    ...(temConfiguracao
      ? [{ id: "configuracao" as const, nome: "Configuração", conteudo: configuracao }]
      : []),
    ...(temAcesso ? [{ id: "acesso" as const, nome: "Acesso", conteudo: acesso }] : []),
    ...(!desligado
      ? [
          {
            id: "regras" as const,
            nome: "Regras",
            conteudo: <RegrasDoAgente agenteId={agente.id} externo={agente.tipo === "externo"} />,
          },
        ]
      : []),
    ...(interno && !desligado
      ? [
          {
            id: "limites" as const,
            nome: "Limites",
            conteudo: <LimitesDoAgente agenteId={agente.id} podeEditar={podeEditar} />,
          },
        ]
      : []),
    ...(interno
      ? [
          {
            id: "execucoes" as const,
            nome: "Execuções",
            conteudo: <ExecucoesDoAgente agenteId={agente.id} />,
          },
        ]
      : []),
  ];
  const abaAtual = abas.find((a) => a.id === aba) ?? (abas[0] as (typeof abas)[number]);

  return (
    <main className="mx-auto grid max-w-3xl gap-4 px-4 py-5 md:py-8">
      <Voltar />
      <div className="grid gap-2">
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <Bot className="size-6 text-texto-2" /> {agente.nome}
        </h1>
        <div className="flex flex-wrap items-center gap-2 text-sm text-texto-2">
          <Situacao situacao={agente.situacao} />
          <span>{ultimoSinal(agente.ultimoSinalEm)}</span>
        </div>
        {/* Os botões do agente ficam no topo, perto do nome, e não no fim da página. */}
        {!desligado && !editando && (podeEditar || podeDesligar) && (
          <div className="flex flex-wrap gap-2 pt-1">
            {podeEditar && (
              <Button variant="contorno" onClick={() => setEditando(true)}>
                Editar
              </Button>
            )}
            {podeEditar && agente.situacao === "ativo" && (
              <Button variant="contorno" onClick={() => void acao("pausar")}>
                Pausar
              </Button>
            )}
            {podeEditar && agente.situacao === "pausado" && (
              <Button variant="contorno" onClick={() => void acao("retomar")}>
                Retomar
              </Button>
            )}
            {podeDesligar && (
              <Button variant="perigo" onClick={() => void acao("desligar")}>
                Desligar
              </Button>
            )}
          </div>
        )}
      </div>
      {agente.descricao && <p className="whitespace-pre-wrap text-pretty">{agente.descricao}</p>}
      {mensagem && <Aviso {...mensagem} />}
      {editando ? (
        <FormularioDoAgente
          euId={euId}
          atual={agente}
          aoCancelar={() => setEditando(false)}
          aoSalvar={() => {
            setEditando(false);
            setMensagem({ tipo: "ok", texto: "Agente atualizado." });
            void carregar();
          }}
        />
      ) : (
        <>
          {abas.length > 1 && (
            <div
              className="-mx-4 flex gap-1 overflow-x-auto border-b border-linha px-4"
              role="tablist"
              aria-label="Partes do agente"
            >
              {abas.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  role="tab"
                  id={`aba-${a.id}`}
                  aria-selected={abaAtual.id === a.id}
                  aria-controls="painel-do-agente"
                  onClick={() => trocarDeAba(a.id)}
                  className={cn(
                    "-mb-px shrink-0 border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap",
                    abaAtual.id === a.id
                      ? "border-tinta text-tinta"
                      : "border-transparent text-texto-2 hover:text-tinta",
                  )}
                >
                  {a.nome}
                </button>
              ))}
            </div>
          )}
          {abas.length > 1 ? (
            <div
              className="grid gap-4"
              id="painel-do-agente"
              role="tabpanel"
              aria-labelledby={`aba-${abaAtual.id}`}
            >
              {abaAtual.conteudo}
            </div>
          ) : (
            <div className="grid gap-4">{abaAtual.conteudo}</div>
          )}
        </>
      )}
    </main>
  );
}

/** As abas da página do agente; a escolhida fica no endereço (?aba=regras), para recarregar e mandar o link. */
type AbaDoAgente = "visao" | "configuracao" | "acesso" | "regras" | "limites" | "execucoes";
const ABAS_DO_AGENTE: readonly AbaDoAgente[] = [
  "visao",
  "configuracao",
  "acesso",
  "regras",
  "limites",
  "execucoes",
];
function abaDoEndereco(): AbaDoAgente {
  const a = new URLSearchParams(window.location.search).get("aba");
  return ABAS_DO_AGENTE.includes(a as AbaDoAgente) ? (a as AbaDoAgente) : "visao";
}

/** Os tipos dos botões de filtro da lista de agentes. */
type TipoNoFiltro = "coordenador" | "especialista" | "atendimento" | "externo";
const TIPOS_NO_FILTRO: readonly (readonly [TipoNoFiltro, string])[] = [
  ["coordenador", "Coordenador"],
  ["especialista", "Especialistas"],
  ["atendimento", "Atendimento"],
  ["externo", "Externos"],
];
function tipoNoFiltro(a: AgenteNaLista): TipoNoFiltro {
  if (a.tipo === "externo") return "externo";
  if (a.papel === "coordenador") return "coordenador";
  if (a.papel === "atendimento") return "atendimento";
  return "especialista";
}

/** Um botão de filtro que liga e desliga. */
function Chip({
  ligado,
  aoClicar,
  children,
}: {
  ligado: boolean;
  aoClicar: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={ligado}
      onClick={aoClicar}
      className={cn(
        "h-7 cursor-pointer rounded-full border px-3 text-xs transition-colors",
        ligado
          ? "border-tinta bg-tinta text-sobre-tinta"
          : "border-linha bg-cartao text-texto-2 hover:bg-suave",
      )}
    >
      {children}
    </button>
  );
}

const semAcento = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const dataCurta = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

/**
 * Chaves do agente (M2-04): a lista (só o começo de cada uma), criar (a chave inteira aparece uma vez, para copiar)
 * e revogar. Revogar vale no pedido seguinte do agente.
 */
function ChavesDoAgente({ agenteId, desligado }: { agenteId: string; desligado: boolean }) {
  const [chaves, setChaves] = useState<ChaveDeAgente[]>([]);
  const [criando, setCriando] = useState(false);
  const [nova, setNova] = useState<string | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const carregar = useCallback(async () => {
    const r = await listarChaves(agenteId);
    if (r.ok && r.dados) setChaves(r.dados);
  }, [agenteId]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function aoCriar(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const f = new FormData(evento.currentTarget);
    const validade = String(f.get("validaAte") ?? "");
    const r = await criarChave(agenteId, {
      nome: String(f.get("nome")).trim(),
      validaAte: validade ? new Date(`${validade}T23:59:59`).toISOString() : null,
    });
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    setCriando(false);
    setNova(r.dados.segredo);
    setMensagem(null);
    void carregar();
  }

  async function aoRevogar(chave: ChaveDeAgente) {
    if (
      !window.confirm(
        `Revogar a chave "${chave.nome}"? O agente que usa esta chave para de entrar no próximo pedido.`,
      )
    )
      return;
    const r = await revogarChave(agenteId, chave.id);
    setMensagem(r.ok ? { tipo: "ok", texto: "Chave revogada." } : { tipo: "erro", texto: r.mensagem ?? "" });
    void carregar();
  }

  return (
    <Card className="gap-3">
      <div className="flex items-center justify-between gap-2">
        <CardTitulo>Chaves</CardTitulo>
        {!desligado && !criando && !nova && (
          <Button size="pequeno" variant="contorno" onClick={() => setCriando(true)}>
            <Plus /> Criar chave
          </Button>
        )}
      </div>
      <CardDescricao>
        O agente entra no Mago OS com uma destas chaves. Para trocar sem parar: crie a nova, troque no agente
        e revogue a antiga.
      </CardDescricao>
      {nova && (
        <div className="grid gap-2 rounded-md border border-alerta/40 bg-suave p-3" role="status">
          <p className="text-sm font-medium">
            Copie a chave agora. Ela não aparece de novo: o Mago OS guarda só um resumo dela.
          </p>
          <code className="break-all rounded bg-cartao px-2 py-1.5 font-mono text-xs" data-chave-nova>
            {nova}
          </code>
          <div className="flex gap-2">
            <BotaoDeCopiar
              texto={nova}
              variant="principal"
              aoCopiar={(copiou) =>
                !copiou &&
                setMensagem({
                  tipo: "erro",
                  texto: "Não deu para copiar sozinho. Selecione a chave e copie.",
                })
              }
            />
            <Button size="pequeno" variant="fantasma" onClick={() => setNova(null)}>
              Já guardei
            </Button>
          </div>
        </div>
      )}
      {criando && (
        <form className="grid gap-3" onSubmit={(e) => void aoCriar(e)}>
          <Campo
            id="nome-da-chave"
            name="nome"
            rotulo="Nome da chave"
            required
            maxLength={80}
            placeholder="Ex.: Mac do Sandro"
          />
          <Campo id="validade-da-chave" name="validaAte" type="date" rotulo="Válida até (opcional)" />
          <div className="flex gap-2">
            <Button type="submit" size="pequeno">
              Criar
            </Button>
            <Button type="button" size="pequeno" variant="fantasma" onClick={() => setCriando(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
      {mensagem && <Aviso {...mensagem} />}
      {chaves.length === 0 && <p className="text-sm text-texto-2">Nenhuma chave ainda.</p>}
      <ul className="grid gap-2">
        {chaves.map((k) => (
          <li key={k.id} className="grid gap-1 rounded-md border border-linha p-2.5 text-sm">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{k.nome}</span>
              <code className="font-mono text-xs text-texto-2">{k.prefixo}_…</code>
              {k.revogadaEm && (
                <span className="rounded-full bg-suave px-2 py-0.5 text-xs text-texto-2">Revogada</span>
              )}
            </span>
            <span className="flex flex-wrap items-center gap-x-3 text-xs text-texto-2">
              <span>Criada em {dataCurta(k.criadaEm)}</span>
              <span>{k.ultimoUsoEm ? `Último uso ${dataCurta(k.ultimoUsoEm)}` : "Nunca usada"}</span>
              {k.validaAte && <span>Vale até {dataCurta(k.validaAte)}</span>}
              {!k.revogadaEm && (
                <Button
                  size="pequeno"
                  variant="fantasma"
                  className="ml-auto text-perigo"
                  onClick={() => void aoRevogar(k)}
                >
                  Revogar
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Linha({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <p className="flex flex-wrap justify-between gap-2">
      <span className="text-texto-2">{rotulo}</span>
      <span className="text-right">{valor}</span>
    </p>
  );
}

function Voltar() {
  return (
    <a href="/agentes" className="inline-flex items-center gap-1 text-sm text-texto-2 hover:text-tinta">
      <ArrowLeft className="size-4" /> Agentes
    </a>
  );
}

/** M12-07: os 👍, 👎 e correções do mês, com o caminho para os exemplos e correções. */
function AvaliacoesDoAgente({ agenteId, podeVerExemplos }: { agenteId: string; podeVerExemplos: boolean }) {
  const [numeros, setNumeros] = useState<NumerosDasAvaliacoes | null>(null);
  useEffect(() => {
    void pedir<{ numeros: NumerosDasAvaliacoes }>("GET", `/agentes/${agenteId}/avaliacoes`).then((r) => {
      if (r.ok && r.dados) setNumeros(r.dados.numeros);
    });
  }, [agenteId]);
  if (!numeros) return null;
  return (
    <Card className="gap-2 text-sm" aria-label="Avaliações das respostas">
      <CardTitulo>Avaliações das respostas neste mês</CardTitulo>
      <Linha rotulo="Boas (👍)" valor={String(numeros.boas)} />
      <Linha rotulo="Ruins (👎)" valor={String(numeros.ruins)} />
      <Linha rotulo="Com correção" valor={String(numeros.correcoes)} />
      <Linha rotulo="Exemplos em uso" valor={String(numeros.exemplosAtivos)} />
      {podeVerExemplos && (
        <a href={`/agentes/${agenteId}/exemplos`} className="w-fit underline">
          Ver exemplos e correções
        </a>
      )}
    </Card>
  );
}
