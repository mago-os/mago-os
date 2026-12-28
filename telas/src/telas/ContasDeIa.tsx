/**
 * Agentes › Contas de IA (M4-01): conectar, testar, trocar a chave, liberar modelos e apagar. No topo, para que serve
 * cada conta (decisão 0142). Só o administrador
 * (a API confere de novo). A chave só entra: a tela nunca recebe a chave de volta, só os 4 últimos caracteres.
 */
import {
  AVISO_DA_ASSINATURA,
  type ContaDeIa,
  type ContaDeIaNaLista,
  CREDENCIAIS_DO_PROVEDOR,
  MODELO_DE_TEMPO_REAL_SUGERIDO,
  MODELO_DE_VOZ_SUGERIDO,
  type ModeloDaConta,
  PROVEDORES_DE_TEMPO_REAL,
  PROVEDORES_QUE_FALAM,
  PROVEDORES_SO_DE_VOZ,
  type ProvedorDeIa,
  type TipoDeCredencial,
} from "@mago-os/contratos";
import { ArrowLeft, KeyRound, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { cn } from "@/lib/utils";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { ConfirmarSegundoFator } from "./DoisFatores";

type Mensagem = { texto: string; tipo: "erro" | "ok" } | null;

type ContaNaLista = ContaDeIaNaLista;

const NOME_DO_PROVEDOR: Record<ProvedorDeIa, string> = {
  anthropic: "Anthropic",
  compativel_openai: "Compatível com OpenAI",
  chatgpt: "ChatGPT (assinatura)",
  elevenlabs: "ElevenLabs (só voz)",
  google: "Google (Gemini, voz em tempo real)",
};

const dolares = (centavos: number) =>
  (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "USD" });

/** Teto em dólares digitado na tela (vazio: sem teto) para centavos. */
function tetoEmCentavos(texto: string): number | null {
  const limpo = texto.trim().replace(",", ".");
  if (limpo === "") return null;
  const valor = Number(limpo);
  return Number.isFinite(valor) && valor >= 0 ? Math.round(valor * 100) : Number.NaN;
}

export function ContasDeIa({
  podeCriar,
  podeEditar,
  podeExcluir,
}: {
  podeCriar: boolean;
  podeEditar: boolean;
  podeExcluir: boolean;
}) {
  const [lista, setLista] = useState<{ ligado: boolean; contas: ContaNaLista[] } | null>(null);
  const [conectando, setConectando] = useState(false);
  const [aberta, setAberta] = useState<string | null>(null);
  const carregar = useCallback(async () => {
    const r = await pedir<{ ligado: boolean; contas: ContaNaLista[] }>("GET", "/ia/contas");
    setLista(r.ok && r.dados ? r.dados : { ligado: false, contas: [] });
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  return (
    <main className="mx-auto grid max-w-3xl gap-4 px-4 py-5 md:py-8">
      <a href="/agentes" className="inline-flex items-center gap-1 text-sm text-texto-2 hover:text-tinta">
        <ArrowLeft className="size-4" /> Agentes
      </a>
      <div className="flex items-center justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="text-2xl font-bold tracking-tight">Contas de IA</h1>
          <p className="text-sm text-texto-2">
            As chaves dos provedores de IA que os agentes internos usam. A chave fica guardada cifrada e
            ninguém consegue ler de volta, nem o administrador.
          </p>
        </div>
        {podeCriar && lista?.ligado && !conectando && (
          <Button onClick={() => setConectando(true)}>
            <Plus /> Conectar
          </Button>
        )}
      </div>
      {lista && !lista.ligado && (
        <Aviso tipo="erro" texto="As contas de IA ainda não foram ligadas neste servidor." />
      )}
      {conectando && (
        <FormularioDeConexao
          aoCancelar={() => setConectando(false)}
          aoSalvar={(id) => {
            setConectando(false);
            setAberta(id);
            void carregar();
          }}
        />
      )}
      {lista && lista.contas.length === 0 && lista.ligado && (
        <p className="text-sm text-texto-2">Nenhuma conta de IA conectada.</p>
      )}
      {lista?.ligado && (
        <ParaQueServeCadaConta
          contas={lista.contas}
          podeEditar={podeEditar}
          aoMudar={() => void carregar()}
        />
      )}
      {lista?.ligado && <h2 className="mt-2 text-lg font-semibold">Conexões</h2>}
      <ul className="grid gap-2">
        {lista?.contas.map((c) => (
          <li key={c.id}>
            {aberta === c.id ? (
              <DetalheDaConta
                conta={c}
                podeEditar={podeEditar}
                podeExcluir={podeExcluir}
                aoFechar={() => setAberta(null)}
                aoMudar={() => void carregar()}
              />
            ) : (
              <button
                type="button"
                onClick={() => setAberta(c.id)}
                className="grid w-full gap-1.5 rounded-lg border border-linha bg-cartao p-3 text-left transition-colors hover:bg-suave"
              >
                <span className="flex items-center gap-2 font-medium">
                  <KeyRound className="size-4 text-texto-2" /> {c.nome}
                </span>
                <span className="flex flex-wrap items-center gap-2 text-xs text-texto-2">
                  <SituacaoDaConta conta={c} />
                  <span>{NOME_DO_PROVEDOR[c.provedor]}</span>
                  <span>{c.credencial === "assinatura" ? "Assinatura" : "Chave de API"}</span>
                  <span className="font-mono">…{c.finalDaChave}</span>
                  <span>
                    {c.liberados} de {c.modelos} modelos liberados
                  </span>
                  {c.tetoMensal !== null && <span>Teto {dolares(c.tetoMensal)} por mês</span>}
                  {c.transcricao && <span>Transcrição: {papelDaVoz(c.transcricao).toLowerCase()}</span>}
                  {c.voz && <span>Respostas em áudio: {papelDaVoz(c.voz).toLowerCase()}</span>}
                  {c.tempoReal && <span>Voz em tempo real: {papelDaVoz(c.tempoReal).toLowerCase()}</span>}
                </span>
              </button>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}

/** Como a conta é usada numa funcionalidade (decisões 0141 e 0142): principal, reserva ou não usada. */
function papelDaVoz(uso: { reserva?: boolean } | null | undefined): "Principal" | "Reserva" | "Não usada" {
  if (!uso) return "Não usada";
  return uso.reserva ? "Reserva" : "Principal";
}

type Uso = { modelo: string; precoPorMinuto: number | null; reserva?: boolean } | null | undefined;

/** As funcionalidades que usam uma conta de IA fora dos agentes (decisão 0142): cada uma com principal e reserva. */
const FUNCIONALIDADES: {
  chave: "transcricao" | "voz" | "tempoReal";
  nome: string;
  rota: string;
  semPrincipal: string;
  serve: (c: ContaDeIa) => boolean;
  uso: (c: ContaDeIa) => Uso;
  sugerido: (c: ContaDeIa) => string;
  preco: (c: ContaDeIa) => string;
}[] = [
  {
    chave: "transcricao",
    nome: "Transcrição de áudio",
    rota: "transcricao",
    semPrincipal: "Sem a principal, o áudio do cliente vai para uma pessoa da equipe.",
    serve: (c) => c.provedor === "compativel_openai" && c.credencial === "chave_de_api",
    uso: (c) => c.transcricao,
    sugerido: () => "gpt-4o-mini-transcribe",
    preco: () => "0,003",
  },
  {
    chave: "voz",
    nome: "Voz nas respostas em áudio",
    rota: "voz",
    semPrincipal: "Sem a principal, os agentes respondem por escrito.",
    serve: (c) => PROVEDORES_QUE_FALAM.includes(c.provedor) && c.credencial === "chave_de_api",
    uso: (c) => c.voz,
    sugerido: (c) => MODELO_DE_VOZ_SUGERIDO[c.provedor] ?? "",
    preco: (c) => (c.provedor === "elevenlabs" ? "0,042" : "0,015"),
  },
  {
    chave: "tempoReal",
    nome: "Voz em tempo real com o coordenador",
    rota: "tempo-real",
    semPrincipal: "Sem a principal, a conversa com o coordenador é por escrito.",
    serve: (c) => PROVEDORES_DE_TEMPO_REAL.includes(c.provedor) && c.credencial === "chave_de_api",
    uso: (c) => c.tempoReal,
    sugerido: (c) => MODELO_DE_TEMPO_REAL_SUGERIDO[c.provedor] ?? "",
    preco: (c) => (c.provedor === "google" ? "0,03" : c.provedor === "elevenlabs" ? "0,10" : "0,05"),
  },
];

const ID_DO_QUADRO = "para-que-serve-cada-conta";

/** Dentro da conta: onde ela é usada (decisão 0142). A escolha fica no quadro do topo. */
function UsadaEm({ conta }: { conta: ContaDeIa }) {
  const usos = FUNCIONALIDADES.flatMap((f) => {
    const u = f.uso(conta);
    return u ? [`${f.nome} (${u.reserva ? "reserva" : "principal"})`] : [];
  });
  return (
    <p className="text-sm">
      <span className="font-medium">Usada em: </span>
      <span className="text-texto-2">
        {usos.length > 0 ? `${usos.join(", ")}.` : "nenhuma funcionalidade ainda."}{" "}
        <button
          type="button"
          className="underline underline-offset-2"
          onClick={() => document.getElementById(ID_DO_QUADRO)?.scrollIntoView({ behavior: "smooth" })}
        >
          Mudar em Para que serve cada conta
        </button>
      </span>
    </p>
  );
}

/**
 * O quadro do topo (decisão 0142): uma linha por funcionalidade, com a conta principal e a reserva. A reserva só entra
 * quando a principal falha. As rotas são as de cada conta (`/ia/contas/:id/transcricao`, `/voz` e `/tempo-real`).
 */
function ParaQueServeCadaConta({
  contas,
  podeEditar,
  aoMudar,
}: {
  contas: ContaNaLista[];
  podeEditar: boolean;
  aoMudar: () => void;
}) {
  return (
    <section id={ID_DO_QUADRO} className="grid gap-2 scroll-mt-4">
      <h2 className="text-lg font-semibold">Para que serve cada conta</h2>
      <p className="text-sm text-texto-2">
        Cada funcionalidade usa uma conta principal e, se você quiser, uma reserva, que só entra quando a
        principal falha. Os modelos dos agentes ficam na página de cada agente.
      </p>
      <ul className="grid gap-2">
        {FUNCIONALIDADES.map((f) => (
          <li key={f.chave} className="grid gap-2 rounded-lg border border-linha bg-cartao p-3 text-sm">
            <p className="font-medium">{f.nome}</p>
            {!contas.some((c) => f.uso(c) && !f.uso(c)?.reserva) && (
              <p className="text-xs text-perigo">{f.semPrincipal}</p>
            )}
            <div className="grid gap-2 md:grid-cols-2">
              <LugarDaFuncao
                funcao={f}
                reserva={false}
                contas={contas}
                podeEditar={podeEditar}
                aoMudar={aoMudar}
              />
              <LugarDaFuncao funcao={f} reserva contas={contas} podeEditar={podeEditar} aoMudar={aoMudar} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function LugarDaFuncao({
  funcao,
  reserva,
  contas,
  podeEditar,
  aoMudar,
}: {
  funcao: (typeof FUNCIONALIDADES)[number];
  reserva: boolean;
  contas: ContaNaLista[];
  podeEditar: boolean;
  aoMudar: () => void;
}) {
  const papel = reserva ? "Reserva" : "Principal";
  const atual = contas.find((c) => {
    const u = funcao.uso(c);
    return u && Boolean(u.reserva) === reserva;
  });
  const usoAtual = atual ? funcao.uso(atual) : null;
  // A conta que já está no outro lugar não aparece aqui (trocar de lugar deixaria o outro vazio sem aviso).
  const opcoes = contas.filter((c) => {
    if (!funcao.serve(c)) return false;
    const u = funcao.uso(c);
    return !u || Boolean(u.reserva) === reserva;
  });
  const [escolhendo, setEscolhendo] = useState(false);
  const [contaId, setContaId] = useState(atual?.id ?? opcoes[0]?.id ?? "");
  const escolhida = contas.find((c) => c.id === contaId);
  const [modelo, setModelo] = useState(usoAtual?.modelo ?? (escolhida ? funcao.sugerido(escolhida) : ""));
  const [preco, setPreco] = useState(
    usoAtual?.precoPorMinuto != null ? String(usoAtual.precoPorMinuto / 1_000_000) : "",
  );
  const [mensagem, setMensagem] = useState<{ tipo: "erro" | "ok"; texto: string } | null>(null);
  const rotulo = `${papel} da ${funcao.nome.toLowerCase()}`;

  async function salvar() {
    const valor = Number(preco.replace(",", "."));
    const r = await pedir("POST", `/ia/contas/${contaId}/${funcao.rota}`, {
      modelo: modelo.trim(),
      reserva,
      ...(preco.trim() && Number.isFinite(valor) ? { precoPorMinuto: Math.round(valor * 1_000_000) } : {}),
    });
    setMensagem(r.ok ? null : { tipo: "erro", texto: r.mensagem ?? "" });
    if (r.ok) {
      setEscolhendo(false);
      aoMudar();
    }
  }
  async function tirar() {
    if (!atual) return;
    const r = await pedir("POST", `/ia/contas/${atual.id}/${funcao.rota}`, { modelo: null });
    setMensagem(r.ok ? null : { tipo: "erro", texto: r.mensagem ?? "" });
    if (r.ok) aoMudar();
  }

  return (
    <section className="grid content-start gap-1.5 rounded-md border border-linha p-2.5" aria-label={rotulo}>
      <p className="text-xs font-medium text-texto-2">{papel}</p>
      <p>{atual && usoAtual ? `${atual.nome}, ${usoAtual.modelo}` : "Nenhuma"}</p>
      {mensagem && <Aviso {...mensagem} />}
      {podeEditar && !escolhendo && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="pequeno"
            variant="contorno"
            aria-label={`Escolher a ${rotulo}`}
            onClick={() => {
              const id = atual?.id ?? opcoes[0]?.id ?? "";
              const c = contas.find((x) => x.id === id);
              setContaId(id);
              setModelo(usoAtual?.modelo ?? (c ? funcao.sugerido(c) : ""));
              setEscolhendo(true);
            }}
          >
            Escolher
          </Button>
          {atual && (
            <Button
              type="button"
              size="pequeno"
              variant="fantasma"
              aria-label={`Tirar a ${rotulo}`}
              onClick={() => void tirar()}
            >
              Tirar
            </Button>
          )}
        </div>
      )}
      {escolhendo &&
        (opcoes.length === 0 ? (
          <div className="grid gap-2">
            <p className="text-xs text-texto-2">Nenhuma conta conectada serve para isso.</p>
            <Button type="button" size="pequeno" variant="fantasma" onClick={() => setEscolhendo(false)}>
              Cancelar
            </Button>
          </div>
        ) : (
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void salvar();
            }}
          >
            <label className="grid gap-1">
              <span className="text-xs">Conta</span>
              <select
                className="h-9 rounded-md border border-linha bg-cartao px-2"
                value={contaId}
                onChange={(e) => {
                  setContaId(e.target.value);
                  const c = contas.find((x) => x.id === e.target.value);
                  const u = c ? funcao.uso(c) : null;
                  setModelo(u?.modelo ?? (c ? funcao.sugerido(c) : ""));
                }}
              >
                {opcoes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome} ({NOME_DO_PROVEDOR[c.provedor]})
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              <span className="text-xs">Modelo</span>
              <input
                className="h-9 rounded-md border border-linha bg-cartao px-2"
                value={modelo}
                onChange={(e) => setModelo(e.target.value)}
                required
                maxLength={120}
              />
            </label>
            <label className="grid gap-1">
              <span className="text-xs">US$ por minuto (vazio: o de referência)</span>
              <input
                className="h-9 rounded-md border border-linha bg-cartao px-2"
                inputMode="decimal"
                placeholder={escolhida ? funcao.preco(escolhida) : ""}
                value={preco}
                onChange={(e) => setPreco(e.target.value)}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="pequeno">
                Salvar
              </Button>
              <Button type="button" size="pequeno" variant="fantasma" onClick={() => setEscolhendo(false)}>
                Cancelar
              </Button>
            </div>
          </form>
        ))}
    </section>
  );
}

function SituacaoDaConta({ conta }: { conta: ContaDeIa }) {
  return (
    <span
      className={cn(
        "rounded-full px-2.5 py-0.5 text-xs font-medium",
        conta.situacao === "ativa" ? "bg-ok/10 text-ok" : "bg-perigo/10 text-perigo",
      )}
    >
      {conta.situacao === "ativa" ? "Funcionando" : "Com erro"}
    </span>
  );
}

function CampoDaCredencial({
  id,
  provedor,
  credencial,
  rotuloDaChave,
}: {
  id: string;
  provedor: ProvedorDeIa;
  credencial: TipoDeCredencial;
  rotuloDaChave: string;
}) {
  if (provedor === "chatgpt")
    return (
      <div className="grid gap-1.5">
        <label htmlFor={id} className="text-sm font-medium">
          Login do Codex (conteúdo do arquivo ~/.codex/auth.json)
        </label>
        <textarea
          id={id}
          name="chave"
          required
          rows={5}
          maxLength={20000}
          spellCheck={false}
          autoComplete="off"
          className="rounded-md border border-linha bg-cartao px-3 py-2 font-mono text-xs"
          placeholder="Rode codex login no seu computador e cole aqui o conteúdo do auth.json"
        />
        <p className="text-xs text-texto-2">
          O Mago OS renova este login ao testar. Depois disso, o Codex do seu computador pede para entrar de
          novo.
        </p>
      </div>
    );
  return (
    <Campo
      id={id}
      name="chave"
      type="password"
      rotulo={credencial === "assinatura" ? "Token do plano (gerado por claude setup-token)" : rotuloDaChave}
      required
      minLength={8}
      maxLength={credencial === "assinatura" ? 2000 : 400}
      autoComplete="off"
      spellCheck={false}
    />
  );
}

function FormularioDeConexao({
  aoCancelar,
  aoSalvar,
}: {
  aoCancelar: () => void;
  aoSalvar: (id: string) => void;
}) {
  const [provedor, setProvedor] = useState<ProvedorDeIa>("anthropic");
  const [escolhida, setEscolhida] = useState<TipoDeCredencial>("chave_de_api");
  const [aceito, setAceito] = useState(false);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  // O provedor diz quais tipos aceita (ChatGPT só assinatura, compatível com OpenAI só chave).
  const tipos = CREDENCIAIS_DO_PROVEDOR[provedor];
  const credencial: TipoDeCredencial = tipos.includes(escolhida) ? escolhida : (tipos[0] as TipoDeCredencial);
  const assinatura = credencial === "assinatura";
  const [enviando, setEnviando] = useState(false);
  const [confirmar, setConfirmar] = useState<Record<string, unknown> | null>(null);

  async function enviar(corpo: Record<string, unknown>) {
    setEnviando(true);
    setMensagem(null);
    const r = await pedir<ContaDeIa>("POST", "/ia/contas", corpo);
    setEnviando(false);
    if (r.ok && r.dados) return aoSalvar(r.dados.id);
    if (r.codigo === "CONFIRMACAO_NECESSARIA") return setConfirmar(corpo);
    setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não foi possível conectar." });
  }

  function aoEnviar(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const f = new FormData(evento.currentTarget);
    const teto = assinatura ? null : tetoEmCentavos(String(f.get("teto") ?? ""));
    if (Number.isNaN(teto))
      return setMensagem({ tipo: "erro", texto: "Escreva o teto em dólares, ex.: 50." });
    if (assinatura && !aceito)
      return setMensagem({ tipo: "erro", texto: "Para conectar uma assinatura, marque o aviso dos termos." });
    void enviar({
      nome: String(f.get("nome")).trim(),
      provedor,
      credencial,
      ...(provedor === "compativel_openai" ? { endereco: String(f.get("endereco")).trim() } : {}),
      chave: String(f.get("chave")).trim(),
      tetoMensal: teto,
      ...(assinatura ? { aceitoOsTermos: true } : {}),
    });
  }

  if (confirmar)
    return (
      <ConfirmarSegundoFator
        aoConfirmar={() => {
          const corpo = confirmar;
          setConfirmar(null);
          void enviar(corpo);
        }}
      />
    );

  return (
    <Card className="gap-3">
      <CardTitulo>Conectar conta de IA</CardTitulo>
      <CardDescricao>
        O Mago OS testa a chave antes de guardar e lista os modelos. Os modelos chegam desligados: você
        escolhe quais os agentes podem usar.
      </CardDescricao>
      <form className="grid gap-3" onSubmit={aoEnviar} autoComplete="off">
        <Campo
          id="nome-da-conta"
          name="nome"
          rotulo="Nome"
          required
          maxLength={80}
          placeholder="Ex.: Anthropic da Nolask"
        />
        <div className="grid gap-1.5">
          <label htmlFor="provedor" className="text-sm font-medium">
            Provedor
          </label>
          <select
            id="provedor"
            value={provedor}
            onChange={(e) => setProvedor(e.target.value as ProvedorDeIa)}
            className="h-11 w-full min-w-0 rounded-md border border-linha bg-cartao px-3 text-base"
          >
            <option value="anthropic">Anthropic</option>
            <option value="compativel_openai">Compatível com OpenAI (OpenRouter, DeepSeek...)</option>
            <option value="chatgpt">ChatGPT (plano de assinatura)</option>
            <option value="elevenlabs">ElevenLabs (só voz)</option>
            <option value="google">Google Gemini (só a voz em tempo real)</option>
          </select>
        </div>
        {provedor === "elevenlabs" && (
          <p className="text-xs text-texto-2">
            A conta da ElevenLabs só fala: as respostas dos agentes em áudio e a voz em tempo real com o
            coordenador. Não tem modelos para conversar. Depois de conectar, escolha o uso nela.
          </p>
        )}
        {provedor === "google" && (
          <p className="text-xs text-texto-2">
            A chave vem do Google AI Studio (aistudio.google.com), com a cobrança ligada; os planos de
            assinatura do Google não servem para outros sistemas. Por enquanto, a conta serve só para a voz em
            tempo real com o coordenador. Depois de conectar, escolha "Usar para a voz em tempo real" nela.
          </p>
        )}
        {tipos.length > 1 && (
          <fieldset className="grid gap-1.5">
            <legend className="text-sm font-medium">Como entra</legend>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="credencial"
                checked={credencial === "chave_de_api"}
                onChange={() => setEscolhida("chave_de_api")}
              />
              Chave de API (cobrada por uso)
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="credencial"
                checked={credencial === "assinatura"}
                onChange={() => setEscolhida("assinatura")}
              />
              Plano de assinatura (Claude Pro ou Max)
            </label>
          </fieldset>
        )}
        {provedor === "compativel_openai" && (
          <Campo
            id="endereco"
            name="endereco"
            rotulo="Endereço da API"
            required
            maxLength={300}
            placeholder="Ex.: https://openrouter.ai/api/v1"
          />
        )}
        <CampoDaCredencial id="chave" provedor={provedor} credencial={credencial} rotuloDaChave="Chave" />
        {!assinatura && (
          <Campo
            id="teto"
            name="teto"
            inputMode="decimal"
            rotulo="Teto por mês em dólares (opcional)"
            placeholder="Ex.: 50"
          />
        )}
        {assinatura && (
          <div className="grid gap-2 rounded-md border border-alerta/40 bg-suave p-3">
            <p className="text-sm">{AVISO_DA_ASSINATURA.texto}</p>
            <label className="flex items-start gap-2 text-sm font-medium">
              <input
                type="checkbox"
                className="mt-1"
                checked={aceito}
                onChange={(e) => setAceito(e.target.checked)}
              />
              Li os termos do provedor e assumo a responsabilidade
            </label>
          </div>
        )}
        {mensagem && <Aviso {...mensagem} />}
        <div className="flex gap-2">
          <Button type="submit" disabled={enviando}>
            {enviando ? "Testando..." : "Testar e conectar"}
          </Button>
          <Button type="button" variant="fantasma" onClick={aoCancelar}>
            Cancelar
          </Button>
        </div>
      </form>
    </Card>
  );
}

function DetalheDaConta({
  conta,
  podeEditar,
  podeExcluir,
  aoFechar,
  aoMudar,
}: {
  conta: ContaNaLista;
  podeEditar: boolean;
  podeExcluir: boolean;
  aoFechar: () => void;
  aoMudar: () => void;
}) {
  const [modelos, setModelos] = useState<ModeloDaConta[]>([]);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [trocando, setTrocando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const base = `/ia/contas/${encodeURIComponent(conta.id)}`;
  const carregar = useCallback(async () => {
    const r = await pedir<ModeloDaConta[]>("GET", `${base}/modelos`);
    if (r.ok && r.dados) setModelos(r.dados);
  }, [base]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function testar() {
    setOcupado(true);
    const r = await pedir<ContaDeIa & { modelosNovos: number }>("POST", `${base}/testar`, {});
    setOcupado(false);
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    setMensagem(
      r.dados.situacao === "ativa"
        ? {
            tipo: "ok",
            texto:
              r.dados.modelosNovos > 0
                ? `Funcionando. ${r.dados.modelosNovos} modelo(s) novo(s), desligado(s).`
                : "Funcionando.",
          }
        : { tipo: "erro", texto: r.dados.ultimoErro ?? "A chave não funcionou." },
    );
    aoMudar();
    void carregar();
  }

  async function liberar(m: ModeloDaConta, liberado: boolean) {
    // Mostra a mudança na hora; se a API recusar, a lista volta ao que está gravado.
    setModelos((lista) => lista.map((x) => (x.modelo === m.modelo ? { ...x, liberado } : x)));
    const r = await pedir<ModeloDaConta[]>("POST", `${base}/modelos`, {
      modelos: [{ modelo: m.modelo, liberado }],
    });
    if (!r.ok || !r.dados) {
      void carregar();
      return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    }
    setModelos(r.dados);
    setMensagem(null);
    aoMudar();
  }

  /** M12-10: o administrador marca se o modelo lê imagens (vale sobre o nome). */
  async function marcarImagens(m: ModeloDaConta, leImagens: boolean) {
    // Mostra a mudança na hora; se a API recusar, a lista volta ao que está gravado.
    setModelos((lista) =>
      lista.map((x) => (x.modelo === m.modelo ? { ...x, leImagens, leImagensMarcado: leImagens } : x)),
    );
    const r = await pedir<ModeloDaConta[]>("POST", `${base}/modelos/le-imagens`, {
      modelo: m.modelo,
      leImagens,
    });
    if (!r.ok || !r.dados) {
      void carregar();
      return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    }
    setModelos(r.dados);
    setMensagem(null);
  }

  async function trocar(chave: string) {
    setOcupado(true);
    const r = await pedir<ContaDeIa>("POST", base, { chave });
    setOcupado(false);
    if (r.codigo === "CONFIRMACAO_NECESSARIA") return setConfirmar(chave);
    if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    setTrocando(false);
    setMensagem({ tipo: "ok", texto: "Chave trocada." });
    aoMudar();
    void carregar();
  }

  async function apagar() {
    if (
      !window.confirm(
        `Apagar a conta "${conta.nome}"? A chave é apagada do cofre e os agentes que usam esta conta ficam sem modelo.`,
      )
    )
      return;
    const r = await pedir<null>("DELETE", base);
    if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    aoFechar();
    aoMudar();
  }

  if (confirmar)
    return (
      <ConfirmarSegundoFator
        aoConfirmar={() => {
          const chave = confirmar;
          setConfirmar(null);
          void trocar(chave);
        }}
      />
    );

  return (
    <Card className="gap-3">
      <div className="flex items-center justify-between gap-2">
        <CardTitulo>{conta.nome}</CardTitulo>
        <Button size="pequeno" variant="fantasma" onClick={aoFechar}>
          Fechar
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm text-texto-2">
        <SituacaoDaConta conta={conta} />
        <span>{NOME_DO_PROVEDOR[conta.provedor]}</span>
        <span>{conta.credencial === "assinatura" ? "Assinatura" : "Chave de API"}</span>
        {conta.endereco && <span className="break-all">{conta.endereco}</span>}
        <span className="font-mono">Chave …{conta.finalDaChave}</span>
        {conta.tetoMensal !== null && <span>Teto {dolares(conta.tetoMensal)} por mês</span>}
      </div>
      {conta.situacao === "com_erro" && conta.ultimoErro && <Aviso tipo="erro" texto={conta.ultimoErro} />}
      {conta.limiteDoPlanoAte && Date.parse(conta.limiteDoPlanoAte) > Date.now() && (
        <Aviso
          tipo="erro"
          texto={`O limite do plano acabou. Volta em ${new Date(conta.limiteDoPlanoAte).toLocaleString("pt-BR")}; até lá, os agentes usam o modelo reserva.`}
        />
      )}
      {conta.credencial === "assinatura" && conta.termosAceitosEm && (
        <p className="text-xs text-texto-2">
          Termos do provedor aceitos em {new Date(conta.termosAceitosEm).toLocaleString("pt-BR")}.
        </p>
      )}
      {mensagem && <Aviso {...mensagem} />}
      {(podeEditar || podeExcluir) && (
        <div className="flex flex-wrap gap-2">
          {podeEditar && (
            <Button size="pequeno" variant="contorno" disabled={ocupado} onClick={() => void testar()}>
              Testar de novo
            </Button>
          )}
          {podeEditar && !trocando && (
            <Button size="pequeno" variant="contorno" onClick={() => setTrocando(true)}>
              Trocar a chave
            </Button>
          )}
          {podeExcluir && (
            <Button size="pequeno" variant="fantasma" className="text-perigo" onClick={() => void apagar()}>
              Apagar
            </Button>
          )}
        </div>
      )}
      {trocando && (
        <form
          className="grid gap-3"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            void trocar(String(new FormData(e.currentTarget).get("chave")).trim());
          }}
        >
          <CampoDaCredencial
            id="chave-nova"
            provedor={conta.provedor}
            credencial={conta.credencial}
            rotuloDaChave="Chave nova"
          />
          <div className="flex gap-2">
            <Button type="submit" size="pequeno" disabled={ocupado}>
              {ocupado ? "Testando..." : "Testar e trocar"}
            </Button>
            <Button type="button" size="pequeno" variant="fantasma" onClick={() => setTrocando(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
      {FUNCIONALIDADES.some((f) => f.serve(conta)) && <UsadaEm conta={conta} />}
      {!PROVEDORES_SO_DE_VOZ.includes(conta.provedor) && (
        <div className="grid gap-1.5">
          <p className="text-sm font-medium">Modelos</p>
          {modelos.length === 0 && <p className="text-sm text-texto-2">O provedor não listou modelos.</p>}
          <ul className="grid gap-1.5">
            {modelos.map((m) => (
              <li
                key={m.modelo}
                className="flex items-center gap-2 rounded-md border border-linha p-2 text-sm"
              >
                <span className="font-mono text-xs">{m.modelo}</span>
                {m.sumiu && (
                  <span className="rounded-full bg-suave px-2 py-0.5 text-xs text-texto-2">
                    Saiu do provedor
                  </span>
                )}
                {podeEditar ? (
                  <label
                    className="ml-auto flex items-center gap-2 text-xs"
                    title={
                      m.leImagensMarcado === null
                        ? "Pelo nome do modelo. Marque ou desmarque se o provedor disser outra coisa."
                        : "Marcado por um administrador."
                    }
                  >
                    <input
                      type="checkbox"
                      checked={m.leImagens}
                      onChange={(e) => void marcarImagens(m, e.target.checked)}
                      aria-label={`${m.modelo} lê imagens`}
                    />
                    Lê imagens{m.leImagensMarcado === null ? " (pelo nome)" : ""}
                  </label>
                ) : (
                  m.leImagens && <span className="ml-auto text-xs text-texto-2">Lê imagens</span>
                )}
                {podeEditar ? (
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={m.liberado}
                      disabled={m.sumiu && !m.liberado}
                      onChange={(e) => void liberar(m, e.target.checked)}
                      aria-label={`Liberar ${m.modelo}`}
                    />
                    Liberado
                  </label>
                ) : (
                  <span className={`${m.leImagens ? "" : "ml-auto "}text-xs text-texto-2`}>
                    {m.liberado ? "Liberado" : "Desligado"}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
