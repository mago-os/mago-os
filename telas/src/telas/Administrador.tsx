/**
 * Telas do administrador (M1-10, parte 2): Pessoas (com os ajustes de permissão), Segurança e Auditoria.
 * O que cada pessoa vê aqui depende das permissões dela: a API confere tudo de novo, a tela só não mostra o resto.
 */
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  type AcaoNoModulo,
  type Alcance,
  type AreaDaPessoa,
  ajustarPermissao,
  cancelarConvite,
  convidar,
  desligarPessoa,
  type EventoDaAuditoria,
  lerEmpresaDoSuporte,
  lerRegrasDaPlataforma,
  lerSeguranca,
  listarAuditoria,
  listarPessoas,
  type ModuloComPermissao,
  type PessoaDaEmpresa,
  permissoesDaPessoa,
  reenviarConvite,
  salvarEmpresaDoSuporte,
  salvarRegrasDaPlataforma,
  salvarSeguranca,
  trocarPerfilEAreas,
} from "@/acesso";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import {
  ALCANCES,
  acoesQueBatem,
  ajustesDoModulo,
  explicacaoDoAlcance,
  type FiltroDaSituacao,
  type FiltrosDasPermissoes,
  filtrarModulos,
  NOME_DA_ACAO,
  NOME_DO_ALCANCE,
  resumoDoModulo,
  textoDaAcao,
} from "@/permissoes-da-pessoa";
import { Aviso } from "./Acesso";

const NOME_DO_PERFIL = {
  administrador: "Administrador",
  gestor_area: "Gestor de área",
  funcionario: "Funcionário",
} as const;
const NOME_DA_SITUACAO = { convidado: "Convidado", ativo: "Ativo", desligado: "Desligado" } as const;
type Mensagem = { texto: string; tipo: "erro" | "ok" } | null;

/**
 * Carrega de novo quando a pessoa volta para o app (outra aba, outro app no celular): assim a lista mostra, por
 * exemplo, quem acabou de aceitar um convite sem precisar recarregar a página.
 */
export function useAoVoltar(carregar: () => unknown) {
  useEffect(() => {
    const aoMudar = () => {
      if (document.visibilityState === "visible") void carregar();
    };
    document.addEventListener("visibilitychange", aoMudar);
    window.addEventListener("focus", aoMudar);
    return () => {
      document.removeEventListener("visibilitychange", aoMudar);
      window.removeEventListener("focus", aoMudar);
    };
  }, [carregar]);
}

function Pagina({
  titulo,
  descricao,
  children,
}: {
  titulo: string;
  descricao: string;
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto grid max-w-4xl gap-4 px-4 py-5 md:py-8">
      <div className="grid gap-1">
        <h1 className="text-2xl font-bold tracking-tight">{titulo}</h1>
        <p className="text-sm text-texto-2">{descricao}</p>
      </div>
      {children}
    </main>
  );
}

interface PoderesEmPessoas {
  podeAjustar: boolean;
  podeConvidar: boolean;
  podeDesligar: boolean;
  /** Trocar o perfil e a área (só o administrador, decisão 0067). */
  podeTrocarPerfil: boolean;
  euId: string;
}

export function Pessoas(poderes: PoderesEmPessoas) {
  const [pessoas, setPessoas] = useState<PessoaDaEmpresa[] | null>(null);
  const [aberta, setAberta] = useState<PessoaDaEmpresa | null>(null);
  const [convidando, setConvidando] = useState(false);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const carregar = useCallback(async () => setPessoas(await listarPessoas()), []);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  useAoVoltar(carregar);

  if (aberta)
    return (
      <PermissoesDaPessoa
        pessoa={aberta}
        areas={[...new Set((pessoas ?? []).flatMap((p) => p.areas.map((a) => a.area)))]}
        {...poderes}
        aoVoltar={(texto) => {
          setAberta(null);
          setMensagem(texto ? { tipo: "ok", texto } : null);
          void carregar();
        }}
      />
    );

  // Quem foi desligado ou teve o convite cancelado sai da lista (continua na auditoria).
  const lista = pessoas?.filter((p) => p.situacao !== "desligado");
  return (
    <Pagina titulo="Pessoas" descricao="Quem está nesta empresa, com o perfil e a situação de cada um.">
      {poderes.podeConvidar && !convidando && (
        <Button className="justify-self-start" onClick={() => setConvidando(true)}>
          Convidar pessoa
        </Button>
      )}
      {convidando && (
        <FormularioDeConvite
          aoFechar={(texto) => {
            setConvidando(false);
            if (texto) {
              setMensagem({ tipo: "ok", texto });
              void carregar();
            }
          }}
        />
      )}
      {mensagem && <Aviso {...mensagem} />}
      <Card className="gap-0 p-0">
        {pessoas === null && <p className="p-5 text-sm text-texto-2">Carregando...</p>}
        <ul>
          {lista?.map((p) => (
            <li key={p.vinculoId} className="border-t border-linha first:border-t-0">
              <button
                type="button"
                onClick={() => setAberta(p)}
                className="flex w-full cursor-pointer items-center gap-3 px-5 py-3 text-left hover:bg-suave"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-suave text-xs font-semibold">
                  {p.nome
                    .split(/\s+/)
                    .map((x) => x[0])
                    .slice(0, 2)
                    .join("")
                    .toUpperCase()}
                </span>
                <span className="grid min-w-0 flex-1">
                  <span className="truncate text-sm font-medium">{p.nome}</span>
                  <span className="truncate text-xs text-texto-2">
                    {p.email ?? "E-mail oculto (dado pessoal)"}
                  </span>
                </span>
                <span className="hidden text-right text-xs sm:grid">
                  <span className="font-medium">
                    {NOME_DO_PERFIL[p.perfil]}
                    {p.areas.length > 0 ? ` · ${p.areas.map((a) => a.area).join(", ")}` : ""}
                  </span>
                  <span className={p.situacao === "ativo" ? "text-ok" : "text-texto-2"}>
                    {NOME_DA_SITUACAO[p.situacao]}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Card>
    </Pagina>
  );
}

function PermissoesDaPessoa({
  pessoa: inicial,
  areas,
  podeAjustar,
  podeConvidar,
  podeDesligar,
  podeTrocarPerfil,
  euId,
  aoVoltar,
}: PoderesEmPessoas & {
  pessoa: PessoaDaEmpresa;
  areas: string[];
  aoVoltar: (mensagem?: string) => void;
}) {
  const [pessoa, setPessoa] = useState(inicial);
  const [modulos, setModulos] = useState<ModuloComPermissao[] | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [filtros, setFiltros] = useState<FiltrosDasPermissoes>({
    texto: "",
    situacao: "todos",
    alcance: null,
  });
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const carregar = useCallback(async () => {
    const r = await permissoesDaPessoa(inicial.vinculoId);
    setModulos(r?.modulos ?? []);
    if (r)
      setPessoa((p) => ({
        ...p,
        perfil: r.pessoa.perfil as PessoaDaEmpresa["perfil"],
        area: r.pessoa.area,
        areas: r.pessoa.areas,
      }));
  }, [inicial.vinculoId]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function mudar(modulo: string, acao: AcaoNoModulo | "ver_sensiveis", alcance: Alcance) {
    const r = await ajustarPermissao({ vinculoId: pessoa.vinculoId, modulo, acao, alcance });
    setMensagem(
      r.ok ? { tipo: "ok", texto: "Permissão ajustada." } : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    void carregar();
  }

  const administrador = pessoa.perfil === "administrador";
  const totalDeAjustes = modulos?.reduce((soma, m) => soma + ajustesDoModulo(m), 0) ?? 0;
  const visiveis = modulos ? filtrarModulos(modulos, filtros) : [];
  // Com pesquisa ou filtro, os módulos que sobram já vêm abertos.
  const filtrando = filtros.texto.trim() !== "" || filtros.situacao !== "todos" || filtros.alcance !== null;
  const alternar = (id: string) =>
    setAbertos((a) => {
      const novo = new Set(a);
      if (novo.has(id)) novo.delete(id);
      else novo.add(id);
      return novo;
    });

  const SITUACOES: [FiltroDaSituacao, string][] = [
    ["todos", `Todos (${modulos?.length ?? 0})`],
    ["ajustados", `Só ajustados (${modulos?.filter((m) => ajustesDoModulo(m) > 0).length ?? 0})`],
    ["pode", "Pode alguma coisa"],
    ["nada", "Não pode nada"],
  ];

  return (
    <Pagina
      titulo={pessoa.nome}
      descricao={`${administrador ? "Administrador" : `Por área: ${descreverAreas(pessoa.areas)}`}. ${
        administrador
          ? "O administrador pode tudo na empresa; não há o que ajustar."
          : `O perfil é o ponto de partida; aqui você ajusta módulo por módulo. ${
              totalDeAjustes === 0
                ? "Nenhum ajuste por enquanto."
                : totalDeAjustes === 1
                  ? "1 ajuste em relação ao perfil."
                  : `${totalDeAjustes} ajustes em relação ao perfil.`
            }`
      }`}
    >
      <Button variant="fantasma" size="pequeno" className="justify-self-start" onClick={() => aoVoltar()}>
        <ChevronLeft />
        Pessoas
      </Button>
      {mensagem && <Aviso {...mensagem} />}
      {pessoa.situacao === "convidado" && podeConvidar && (
        <AcoesDoConvite
          pessoa={pessoa}
          aoMudar={aoVoltar}
          aoErro={(texto) => setMensagem({ tipo: "erro", texto })}
        />
      )}
      {podeTrocarPerfil && pessoa.id !== euId && pessoa.situacao !== "desligado" && (
        <EquipeEPerfil
          pessoa={pessoa}
          areas={areas}
          aoTrocar={(texto) => {
            setMensagem({ tipo: "ok", texto });
            void carregar();
          }}
        />
      )}
      {!administrador && modulos && (
        <Card className="gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-texto-3" />
            <input
              type="search"
              aria-label="Pesquisar módulo ou ação"
              placeholder="Pesquisar (ex.: responder, apagar)"
              className="h-10 w-full rounded-md border border-linha bg-cartao pr-3 pl-9 text-base sm:text-sm"
              value={filtros.texto}
              onChange={(e) => setFiltros((f) => ({ ...f, texto: e.target.value }))}
            />
          </div>
          <fieldset className="flex flex-wrap gap-1.5">
            <legend className="sr-only">Mostrar</legend>
            {SITUACOES.map(([valor, rotulo]) => (
              <Chip
                key={valor}
                ligado={filtros.situacao === valor}
                aoClicar={() => setFiltros((f) => ({ ...f, situacao: valor }))}
              >
                {rotulo}
              </Chip>
            ))}
          </fieldset>
          <fieldset className="flex flex-wrap items-center gap-1.5">
            <legend className="sr-only">Alcance</legend>
            <span aria-hidden="true" className="mr-1 text-xs text-texto-2">
              Alcance:
            </span>
            <Chip
              ligado={filtros.alcance === null}
              aoClicar={() => setFiltros((f) => ({ ...f, alcance: null }))}
            >
              Qualquer
            </Chip>
            {ALCANCES.filter((a) => a !== "nada").map((a) => (
              <Chip
                key={a}
                ligado={filtros.alcance === a}
                aoClicar={() => setFiltros((f) => ({ ...f, alcance: a }))}
              >
                {NOME_DO_ALCANCE[a]}
              </Chip>
            ))}
          </fieldset>
        </Card>
      )}
      {modulos === null && <p className="text-sm text-texto-2">Carregando...</p>}
      {!administrador && modulos && visiveis.length === 0 && (
        <p className="text-sm text-texto-2">Nenhum módulo com essa pesquisa ou filtro.</p>
      )}
      {!administrador && visiveis.length > 0 && (
        <Card className="gap-0 p-0">
          <ul>
            {visiveis.map((m) => {
              const aberto = filtrando || abertos.has(m.id);
              const ajustes = ajustesDoModulo(m);
              return (
                <li key={m.id} className="border-t border-linha first:border-t-0">
                  <button
                    type="button"
                    aria-expanded={aberto}
                    onClick={() => alternar(m.id)}
                    className="flex w-full cursor-pointer items-start gap-2 px-4 py-3 text-left hover:bg-suave sm:px-5"
                  >
                    <ChevronRight
                      className={`mt-0.5 size-4 shrink-0 text-texto-2 transition-transform ${aberto ? "rotate-90" : ""}`}
                    />
                    <span className="grid min-w-0 flex-1 gap-0.5">
                      <span className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
                        {m.nome}
                        {ajustes > 0 && (
                          <span className="text-xs font-normal text-secundaria">
                            {ajustes === 1 ? "1 ajustado" : `${ajustes} ajustados`}
                          </span>
                        )}
                      </span>
                      {!aberto && <span className="text-xs text-texto-2">{resumoDoModulo(m)}</span>}
                    </span>
                  </button>
                  {aberto && (
                    <div className="grid gap-1 px-4 pb-4 sm:px-5 sm:pl-11">
                      {acoesQueBatem(m, filtros.texto).map((acao) => (
                        <AcaoDoModulo
                          key={acao}
                          modulo={m}
                          acao={acao}
                          desligado={!podeAjustar}
                          aoMudar={(alcance) => void mudar(m.id, acao, alcance)}
                        />
                      ))}
                      {m.temDadosSensiveis && (
                        <label className="flex items-center gap-2 border-t border-linha pt-3 text-sm">
                          <input
                            type="checkbox"
                            className="size-4 accent-tinta"
                            checked={m.permissao.verSensiveis}
                            disabled={!podeAjustar}
                            onChange={(e) =>
                              void mudar(m.id, "ver_sensiveis", e.target.checked ? "tudo" : "nada")
                            }
                          />
                          Pode ver os dados sensíveis deste módulo
                          {m.ajustes.ver_sensiveis ? (
                            <span className="text-xs text-secundaria">(ajustado)</span>
                          ) : null}
                        </label>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {pessoa.situacao === "ativo" && podeDesligar && pessoa.id !== euId && (
        <Desligar
          pessoa={pessoa}
          aoDesligar={aoVoltar}
          aoErro={(texto) => setMensagem({ tipo: "erro", texto })}
        />
      )}
    </Pagina>
  );
}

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
      className={`h-7 cursor-pointer rounded-full border px-3 text-xs transition-colors ${
        ligado
          ? "border-tinta bg-tinta text-sobre-tinta"
          : "border-linha bg-cartao text-texto-2 hover:bg-suave"
      }`}
    >
      {children}
    </button>
  );
}

/** Uma ação do módulo: o que ela faz, o alcance em botões lado a lado e o que o alcance quer dizer ali. */
function AcaoDoModulo({
  modulo,
  acao,
  desligado,
  aoMudar,
}: {
  modulo: ModuloComPermissao;
  acao: AcaoNoModulo;
  desligado: boolean;
  aoMudar: (alcance: Alcance) => void;
}) {
  const atual = modulo.permissao.acoes[acao];
  const texto = textoDaAcao(modulo.id, acao);
  const explicacao = explicacaoDoAlcance(modulo.id, atual, modulo.permissao.areasDaEquipe?.[acao]);
  return (
    <div className="grid gap-1.5 border-t border-linha py-2.5 first:border-t-0 sm:grid-cols-[1fr_auto] sm:items-center sm:gap-x-4">
      <div className="grid gap-0.5">
        <span className="text-sm">
          {texto}
          {texto !== NOME_DA_ACAO[acao] && (
            <span className="ml-1 text-xs text-texto-3">({NOME_DA_ACAO[acao]})</span>
          )}
          {modulo.ajustes[acao] ? <span className="ml-1 text-xs text-secundaria">ajustado</span> : null}
        </span>
        {explicacao && (
          <span className="text-xs text-texto-2">{`"${NOME_DO_ALCANCE[atual]}": ${explicacao}`}</span>
        )}
      </div>
      <fieldset className="flex flex-wrap gap-1" disabled={desligado}>
        <legend className="sr-only">{`${modulo.nome}: ${NOME_DA_ACAO[acao]}`}</legend>
        {ALCANCES.map((a) => (
          <label
            key={a}
            className={`grid h-8 cursor-pointer place-items-center rounded-md border px-2.5 text-xs transition-colors has-[:disabled]:cursor-default has-[:disabled]:opacity-60 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-tinta ${
              atual === a
                ? "border-tinta bg-tinta font-medium text-sobre-tinta"
                : "border-linha bg-cartao text-texto-2 hover:bg-suave"
            }`}
          >
            <input
              type="radio"
              className="sr-only"
              name={`${modulo.id}-${acao}`}
              value={a}
              checked={atual === a}
              onChange={() => aoMudar(a)}
            />
            {NOME_DO_ALCANCE[a]}
          </label>
        ))}
      </fieldset>
    </div>
  );
}

const NOVA_AREA = "__nova__";
const NOME_DO_PAPEL: Record<AreaDaPessoa["papel"], string> = { gestor: "Gestor", membro: "Membro" };

/** "Gestor do comercial, membro do financeiro", ou "sem área". */
function descreverAreas(areas: AreaDaPessoa[]): string {
  if (areas.length === 0) return "sem área";
  return areas.map((a) => `${a.papel === "gestor" ? "gestor" : "membro"} de ${a.area}`).join(", ");
}

/**
 * Trocar o perfil e as áreas de quem já está na empresa (só o administrador, decisões 0067 e 0068): administrador,
 * ou as áreas, sem limite, com o papel em cada uma.
 */
function EquipeEPerfil({
  pessoa,
  areas,
  aoTrocar,
}: {
  pessoa: PessoaDaEmpresa;
  areas: string[];
  aoTrocar: (mensagem: string) => void;
}) {
  const [editando, setEditando] = useState(false);
  const [administrador, setAdministrador] = useState(pessoa.perfil === "administrador");
  const [lista, setLista] = useState<AreaDaPessoa[]>(pessoa.areas);
  const [escolha, setEscolha] = useState("");
  const [nova, setNova] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const jaTem = new Set(lista.map((a) => a.area));
  const opcoes = [...new Set([...areas, ...pessoa.areas.map((a) => a.area)])]
    .filter((a) => !jaTem.has(a))
    .sort();

  function abrir() {
    setAdministrador(pessoa.perfil === "administrador");
    setLista(pessoa.areas);
    setEscolha("");
    setNova("");
    setErro(null);
    setEditando(true);
  }

  function adicionar(area: string) {
    const limpa = area.trim().toLowerCase();
    if (!AREA.test(limpa)) return setErro("A área vai em letras minúsculas e sem espaço (ex.: comercial).");
    if (jaTem.has(limpa)) return setErro("A pessoa já está nessa área.");
    setErro(null);
    setLista((l) => [...l, { area: limpa, papel: "membro" }]);
    setEscolha("");
    setNova("");
  }

  async function salvar() {
    setSalvando(true);
    setErro(null);
    const r = await trocarPerfilEAreas(pessoa.vinculoId, {
      administrador,
      areas: administrador ? [] : lista,
    });
    setSalvando(false);
    if (!r.ok) return setErro(r.mensagem ?? "Não foi possível trocar o perfil.");
    setEditando(false);
    aoTrocar("Perfil e áreas salvos.");
  }

  if (!editando)
    return (
      <Card className="gap-2 sm:flex sm:flex-row sm:items-center sm:justify-between">
        <div className="grid gap-0.5">
          <CardTitulo>Equipe e perfil</CardTitulo>
          <CardDescricao>
            {pessoa.perfil === "administrador"
              ? "Administrador, sem área"
              : `Por área: ${descreverAreas(pessoa.areas)}`}
          </CardDescricao>
        </div>
        <Button variant="contorno" size="pequeno" className="justify-self-start" onClick={abrir}>
          Trocar perfil ou áreas
        </Button>
      </Card>
    );

  return (
    <Card className="gap-4">
      <CardTitulo>Equipe e perfil</CardTitulo>
      <fieldset className="grid gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">Perfil</legend>
        <div className="flex flex-wrap gap-1">
          {[
            [true, "Administrador"],
            [false, "Por área"],
          ].map(([valor, rotulo]) => (
            <label
              key={String(valor)}
              className={`grid h-9 cursor-pointer place-items-center rounded-md border px-3 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-tinta ${
                administrador === valor
                  ? "border-tinta bg-tinta font-medium text-sobre-tinta"
                  : "border-linha bg-cartao text-texto-2 hover:bg-suave"
              }`}
            >
              <input
                type="radio"
                className="sr-only"
                name="troca-perfil"
                checked={administrador === valor}
                onChange={() => setAdministrador(valor as boolean)}
              />
              {rotulo as string}
            </label>
          ))}
        </div>
      </fieldset>
      {!administrador && (
        <div className="grid gap-2">
          <p className="text-sm font-medium">Áreas (equipes) e o papel em cada uma</p>
          {lista.length === 0 && <p className="text-sm text-texto-2">Sem área: funcionário sem equipe.</p>}
          <ul className="grid">
            {lista.map((a) => (
              <li
                key={a.area}
                className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-linha py-2 first:border-t-0"
              >
                <span className="min-w-28 flex-1 text-sm">{a.area}</span>
                <fieldset className="flex gap-1">
                  <legend className="sr-only">{`Papel em ${a.area}`}</legend>
                  {(["gestor", "membro"] as const).map((papel) => (
                    <label
                      key={papel}
                      className={`grid h-8 cursor-pointer place-items-center rounded-md border px-2.5 text-xs transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-tinta ${
                        a.papel === papel
                          ? "border-tinta bg-tinta font-medium text-sobre-tinta"
                          : "border-linha bg-cartao text-texto-2 hover:bg-suave"
                      }`}
                    >
                      <input
                        type="radio"
                        className="sr-only"
                        name={`papel-${a.area}`}
                        checked={a.papel === papel}
                        onChange={() =>
                          setLista((l) => l.map((x) => (x.area === a.area ? { ...x, papel } : x)))
                        }
                      />
                      {NOME_DO_PAPEL[papel]}
                    </label>
                  ))}
                </fieldset>
                <Button
                  variant="fantasma"
                  size="pequeno"
                  aria-label={`Tirar da área ${a.area}`}
                  onClick={() => setLista((l) => l.filter((x) => x.area !== a.area))}
                >
                  Remover
                </Button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-end gap-2">
            <div className="grid min-w-48 flex-1 gap-1.5">
              <label htmlFor="troca-area" className="text-sm">
                Adicionar área
              </label>
              <select
                id="troca-area"
                className="h-11 rounded-md border border-linha bg-cartao px-3 text-base"
                value={escolha}
                onChange={(e) => {
                  setEscolha(e.target.value);
                  if (e.target.value && e.target.value !== NOVA_AREA) adicionar(e.target.value);
                }}
              >
                <option value="">Escolha uma área...</option>
                {opcoes.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
                <option value={NOVA_AREA}>Nova área...</option>
              </select>
            </div>
            {escolha === NOVA_AREA && (
              <>
                <div className="min-w-48 flex-1">
                  <Campo
                    id="troca-nova-area"
                    rotulo="Nome da nova área"
                    placeholder="atendimento"
                    value={nova}
                    onChange={(e) => setNova(e.target.value)}
                  />
                </div>
                <Button variant="contorno" onClick={() => adicionar(nova)}>
                  Adicionar
                </Button>
              </>
            )}
          </div>
        </div>
      )}
      <p className="text-xs text-texto-2">
        {administrador
          ? "O administrador pode tudo na empresa, não tem área e precisa entrar com passkey."
          : "Onde é gestora, a pessoa vê e age sobre a equipe toda daquela área; onde é membro, como funcionária. Os ajustes feitos abaixo continuam valendo."}{" "}
        A troca fica registrada na auditoria.
      </p>
      {erro && <Aviso texto={erro} tipo="erro" />}
      <div className="flex gap-2">
        <Button onClick={() => void salvar()} disabled={salvando}>
          {salvando ? "Salvando..." : "Salvar"}
        </Button>
        <Button variant="fantasma" onClick={() => setEditando(false)}>
          Cancelar
        </Button>
      </div>
    </Card>
  );
}

const AREA = /^[a-z][a-z0-9_]{1,39}$/;

function FormularioDeConvite({ aoFechar }: { aoFechar: (mensagem?: string) => void }) {
  const [perfil, setPerfil] = useState<PessoaDaEmpresa["perfil"]>("funcionario");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function aoEnviar(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const dados = new FormData(evento.currentTarget);
    const area = String(dados.get("area") ?? "")
      .trim()
      .toLowerCase();
    if (perfil === "gestor_area" && !AREA.test(area))
      return setErro("Informe a área do gestor, em letras minúsculas e sem espaço (ex.: comercial).");
    if (area && !AREA.test(area))
      return setErro("A área vai em letras minúsculas e sem espaço (ex.: comercial).");
    setEnviando(true);
    setErro(null);
    const email = String(dados.get("email")).trim();
    const r = await convidar({
      email,
      nome: String(dados.get("nome")).trim(),
      perfil,
      area: perfil === "administrador" || !area ? null : area,
    });
    setEnviando(false);
    if (r.ok) aoFechar(`Convite enviado para ${email}. O link vale 7 dias.`);
    else setErro(r.mensagem ?? null);
  }

  return (
    <Card className="gap-4">
      <div className="grid gap-1">
        <CardTitulo>Convidar pessoa</CardTitulo>
        <CardDescricao>
          A pessoa recebe um e-mail com o link para entrar. O link vale 7 dias e funciona uma vez só.
        </CardDescricao>
      </div>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => void aoEnviar(e)}>
        <Campo id="convite-nome" name="nome" rotulo="Nome" autoComplete="off" required maxLength={200} />
        <Campo id="convite-email" name="email" type="email" rotulo="E-mail" autoComplete="off" required />
        <div className="grid gap-1.5">
          <label htmlFor="convite-perfil" className="text-sm font-medium">
            Perfil
          </label>
          <select
            id="convite-perfil"
            className="h-11 rounded-md border border-linha bg-cartao px-3 text-base"
            value={perfil}
            onChange={(e) => setPerfil(e.target.value as PessoaDaEmpresa["perfil"])}
          >
            {(Object.keys(NOME_DO_PERFIL) as PessoaDaEmpresa["perfil"][]).map((p) => (
              <option key={p} value={p}>
                {NOME_DO_PERFIL[p]}
              </option>
            ))}
          </select>
        </div>
        {perfil !== "administrador" && (
          <Campo
            id="convite-area"
            name="area"
            rotulo={perfil === "gestor_area" ? "Área" : "Área (opcional)"}
            placeholder="comercial"
            required={perfil === "gestor_area"}
          />
        )}
        {erro && (
          <div className="sm:col-span-2">
            <Aviso texto={erro} tipo="erro" />
          </div>
        )}
        <div className="flex gap-2 sm:col-span-2">
          <Button type="submit" disabled={enviando}>
            {enviando ? "Enviando..." : "Enviar convite"}
          </Button>
          <Button type="button" variant="fantasma" onClick={() => aoFechar()}>
            Cancelar
          </Button>
        </div>
      </form>
    </Card>
  );
}

function AcoesDoConvite({
  pessoa,
  aoMudar,
  aoErro,
}: {
  pessoa: PessoaDaEmpresa;
  aoMudar: (mensagem: string) => void;
  aoErro: (mensagem: string) => void;
}) {
  const [enviando, setEnviando] = useState(false);
  async function fazer(acao: "reenviar" | "cancelar") {
    setEnviando(true);
    const r =
      acao === "reenviar" ? await reenviarConvite(pessoa.vinculoId) : await cancelarConvite(pessoa.vinculoId);
    setEnviando(false);
    if (!r.ok) return aoErro(r.mensagem ?? "");
    aoMudar(
      acao === "reenviar"
        ? `Convite reenviado para ${pessoa.nome}. O link anterior parou de valer.`
        : `Convite de ${pessoa.nome} cancelado.`,
    );
  }
  return (
    <Card className="gap-3">
      <CardTitulo>Convite pendente</CardTitulo>
      <CardDescricao>
        {pessoa.nome} ainda não aceitou o convite. Você pode mandar um link novo (o anterior para de valer) ou
        cancelar.
      </CardDescricao>
      <div className="flex flex-wrap gap-2">
        <Button variant="contorno" disabled={enviando} onClick={() => void fazer("reenviar")}>
          Reenviar o convite
        </Button>
        <Button variant="fantasma" disabled={enviando} onClick={() => void fazer("cancelar")}>
          Cancelar o convite
        </Button>
      </div>
    </Card>
  );
}

function Desligar({
  pessoa,
  aoDesligar,
  aoErro,
}: {
  pessoa: PessoaDaEmpresa;
  aoDesligar: (mensagem: string) => void;
  aoErro: (mensagem: string) => void;
}) {
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  async function desligar() {
    setEnviando(true);
    const r = await desligarPessoa(pessoa.vinculoId);
    setEnviando(false);
    if (r.ok) aoDesligar(`${pessoa.nome} foi desligado da empresa.`);
    else {
      setConfirmando(false);
      aoErro(r.mensagem ?? "");
    }
  }
  return (
    <Card className="gap-3 border-perigo/40">
      <CardTitulo>Desligar da empresa</CardTitulo>
      <CardDescricao>
        O acesso de {pessoa.nome} a esta empresa cai na hora, em todos os aparelhos. O histórico continua na
        auditoria. Para voltar, é preciso um convite novo.
      </CardDescricao>
      {confirmando ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">Tem certeza?</span>
          <Button variant="perigo" disabled={enviando} onClick={() => void desligar()}>
            Sim, desligar {pessoa.nome.split(" ")[0]}
          </Button>
          <Button variant="fantasma" disabled={enviando} onClick={() => setConfirmando(false)}>
            Não
          </Button>
        </div>
      ) : (
        <Button variant="contorno" className="justify-self-start" onClick={() => setConfirmando(true)}>
          Desligar
        </Button>
      )}
    </Card>
  );
}

export function Seguranca({ podeEditar }: { podeEditar: boolean }) {
  const [empresa, setEmpresa] = useState<{ exigirDoisFatores: boolean; exigirPasskey: boolean } | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);

  const carregar = useCallback(async () => setEmpresa(await lerSeguranca()), []);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function mudarEmpresa(dados: { exigirDoisFatores: boolean; exigirPasskey: boolean }) {
    setEmpresa(dados);
    const r = await salvarSeguranca(dados);
    setMensagem(
      r.ok ? { tipo: "ok", texto: "Regras da empresa salvas." } : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    void carregar();
  }

  return (
    <Pagina
      titulo="Segurança"
      descricao="A autenticação em 2 fatores já é obrigatória para administradores. Aqui você pode apertar as regras, nunca afrouxar."
    >
      {mensagem && <Aviso {...mensagem} />}
      {empresa && (
        <Card className="gap-3">
          <CardTitulo>Nesta empresa</CardTitulo>
          <Interruptor
            rotulo="Exigir 2FA de todas as pessoas"
            descricao="Quem ainda não tem vai precisar ativar no próximo acesso."
            ligado={empresa.exigirDoisFatores}
            desligado={!podeEditar}
            aoMudar={(v) => void mudarEmpresa({ ...empresa, exigirDoisFatores: v })}
          />
          <Interruptor
            rotulo="Exigir passkey de todas as pessoas"
            descricao="O código do app deixa de valer sozinho. Fecha a porta para o golpe do site falso."
            ligado={empresa.exigirPasskey}
            desligado={!podeEditar}
            aoMudar={(v) => void mudarEmpresa({ ...empresa, exigirPasskey: v })}
          />
        </Card>
      )}
    </Pagina>
  );
}

/** Mago Plataforma > Regras (M9-01): as regras que valem para todas as empresas, só do Dono da plataforma. */
export function RegrasDaPlataforma() {
  const [plataforma, setPlataforma] = useState<{ exigirPasskeyAdministradores: boolean } | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);

  const [suporte, setSuporte] = useState<Awaited<ReturnType<typeof lerEmpresaDoSuporte>>>(null);

  const carregar = useCallback(async () => {
    setPlataforma(await lerRegrasDaPlataforma());
    setSuporte(await lerEmpresaDoSuporte());
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function mudarPlataforma(valor: boolean) {
    setPlataforma({ exigirPasskeyAdministradores: valor });
    const r = await salvarRegrasDaPlataforma(valor);
    setMensagem(
      r.ok ? { tipo: "ok", texto: "Regra da plataforma salva." } : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    void carregar();
  }

  async function mudarSuporte(empresaId: string) {
    const r = await salvarEmpresaDoSuporte(empresaId || null);
    setMensagem(
      r.ok
        ? {
            tipo: "ok",
            texto: empresaId
              ? "Pronto: os pedidos de ajuda viram chamados nessa empresa."
              : "O botão Falar com o suporte saiu do ar.",
          }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    void carregar();
  }

  return (
    <Pagina
      titulo="Regras da plataforma"
      descricao="Valem para todas as empresas. Só o Dono da plataforma vê isto."
    >
      {mensagem && <Aviso {...mensagem} />}
      {plataforma && (
        <Card className="gap-3">
          <div className="grid gap-1">
            <CardTitulo>Plataforma inteira</CardTitulo>
            <CardDescricao>Vale para todas as empresas.</CardDescricao>
          </div>
          <Interruptor
            rotulo="Administradores e Dono só com passkey"
            descricao="Em todas as empresas, administradores confirmam só com passkey."
            ligado={plataforma.exigirPasskeyAdministradores}
            aoMudar={(v) => void mudarPlataforma(v)}
          />
        </Card>
      )}
      {suporte && (
        <Card className="gap-3">
          <div className="grid gap-1">
            <CardTitulo>Suporte da plataforma</CardTitulo>
            <CardDescricao>
              O botão Falar com o suporte abre um chamado nesta empresa, com a tela, o erro e os últimos
              passos de quem pediu. Vocês atendem pela tela de Chamados dela, com fila, prazo e painel.
            </CardDescricao>
          </div>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Empresa que atende</span>
            <select
              className="h-11 rounded-md border border-linha bg-cartao px-3 text-base"
              value={suporte.empresa?.id ?? ""}
              onChange={(e) => void mudarSuporte(e.target.value)}
            >
              <option value="">Nenhuma (botão fora do ar)</option>
              {suporte.opcoes.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.nome}
                </option>
              ))}
            </select>
          </label>
        </Card>
      )}
    </Pagina>
  );
}

function Interruptor(props: {
  rotulo: string;
  descricao: string;
  ligado: boolean;
  desligado?: boolean;
  aoMudar: (v: boolean) => void;
}) {
  return (
    <label className="flex items-start justify-between gap-4 border-t border-linha pt-3 first:border-t-0 first:pt-0">
      <span className="grid gap-0.5">
        <span className="text-sm font-medium">{props.rotulo}</span>
        <span className="text-xs text-texto-2">{props.descricao}</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-checked={props.ligado}
        className="mt-1 size-5 shrink-0 accent-tinta"
        checked={props.ligado}
        disabled={props.desligado}
        onChange={(e) => props.aoMudar(e.target.checked)}
      />
    </label>
  );
}

const GRUPOS_DE_ACAO = [
  ["", "Tudo"],
  ["acesso", "Entradas e saídas"],
  ["dois_fatores", "2FA"],
  ["sessao", "Aparelhos"],
  ["permissao", "Permissões"],
  ["empresa", "Empresa"],
  ["pessoa", "Pessoas"],
] as const;

function descreverAcao(e: EventoDaAuditoria): string {
  const nomes: Record<string, string> = {
    "acesso.entrou": "Entrou",
    "acesso.saiu": "Saiu",
    "acesso.falhou": "Senha errada",
    "acesso.travou": "Login travado",
    "dois_fatores.verificou": "Confirmou o 2FA",
    "dois_fatores.ativou": "Ativou o 2FA",
    "sessao.encerrou": "Aparelho desconectado",
    "sessao.aparelho_novo": "Acesso por aparelho novo",
    "permissao.alterou": "Mudou uma permissão",
    "empresa.alterou": "Mudou os dados ou a segurança da empresa",
    "empresa.trocou_ativa": "Trocou de empresa",
    "pessoa.alterou": "Mudou o perfil",
    "vinculo.mudou_perfil": "Trocou o perfil ou as áreas de uma pessoa",
    "senha.trocou": "Trocou a senha",
  };
  return nomes[e.acao] ?? e.acao;
}

export function Auditoria({ nomes }: { nomes: Map<string, string> }) {
  const [eventos, setEventos] = useState<EventoDaAuditoria[] | null>(null);
  const [acao, setAcao] = useState("");
  const [desde, setDesde] = useState("");

  useEffect(() => {
    setEventos(null);
    void listarAuditoria({ acao, desde: desde ? new Date(desde).toISOString() : "" }).then((r) =>
      setEventos(r ?? []),
    );
  }, [acao, desde]);

  return (
    <Pagina
      titulo="Auditoria"
      descricao="Quem fez o quê, quando e de onde. Os registros não podem ser alterados nem apagados."
    >
      <div className="flex flex-wrap gap-3">
        <select
          aria-label="Tipo de evento"
          className="h-10 rounded-md border border-linha bg-cartao px-2 text-sm"
          value={acao}
          onChange={(e) => setAcao(e.target.value)}
        >
          {GRUPOS_DE_ACAO.map(([v, n]) => (
            <option key={v} value={v}>
              {n}
            </option>
          ))}
        </select>
        <input
          type="date"
          aria-label="Desde"
          className="h-10 rounded-md border border-linha bg-cartao px-2 text-sm"
          value={desde}
          onChange={(e) => setDesde(e.target.value)}
        />
      </div>
      <Card className="gap-0 p-0">
        {eventos === null && <p className="p-5 text-sm text-texto-2">Carregando...</p>}
        {eventos?.length === 0 && (
          <p className="p-5 text-sm text-texto-2">Nenhum evento com esses filtros.</p>
        )}
        <ul>
          {eventos?.map((e) => (
            <li key={e.sequencia} className="grid gap-0.5 border-t border-linha px-5 py-3 first:border-t-0">
              <span className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm font-medium">{descreverAcao(e)}</span>
                <span className="text-xs text-texto-2">
                  {new Date(e.ocorrido_em).toLocaleString("pt-BR", {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </span>
              </span>
              <span className="text-xs text-texto-2">
                {e.ator.pessoaId
                  ? (nomes.get(e.ator.pessoaId) ?? "Pessoa")
                  : e.ator.tipo === "agente"
                    ? e.nome_do_agente
                      ? `${e.nome_do_agente} (agente)`
                      : "Agente"
                    : "Sistema"}
                {e.origem.aparelho ? ` · ${e.origem.aparelho}` : ""}
                {e.origem.ip ? ` · IP ${e.origem.ip}` : ""}
                {` · nº ${e.sequencia}`}
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </Pagina>
  );
}
