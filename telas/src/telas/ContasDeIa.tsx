/**
 * Agentes › Contas de IA (M4-01): conectar, testar, trocar a chave, liberar modelos e apagar. Só o administrador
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
      {/* M12-14: sem conta de transcrição, o agente não entende os áudios dos clientes. */}
      {lista?.ligado && !lista.contas.some((c) => c.transcricao) && (
        <Aviso
          tipo="erro"
          texto="Cadastre uma conta de transcrição para os agentes entenderem os áudios. Sem ela, o áudio do cliente vai para uma pessoa da equipe."
        />
      )}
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

/** Como a conta é usada numa voz (decisão 0141): principal, reserva ou não usada. */
function papelDaVoz(uso: { reserva?: boolean } | null | undefined): "Principal" | "Reserva" | "Não usada" {
  if (!uso) return "Não usada";
  return uso.reserva ? "Reserva" : "Principal";
}

function EtiquetaDoPapel({ papel }: { papel: ReturnType<typeof papelDaVoz> }) {
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-xs font-medium",
        papel === "Principal"
          ? "bg-ok/10 text-ok"
          : papel === "Reserva"
            ? "bg-alerta/10 text-alerta-texto"
            : "bg-suave text-texto-2",
      )}
    >
      {papel}
    </span>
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
      {conta.provedor === "compativel_openai" && conta.credencial === "chave_de_api" && (
        <>
          <Transcricao conta={conta} podeEditar={podeEditar} aoMudar={aoMudar} />
          <VozDaConta conta={conta} podeEditar={podeEditar} aoMudar={aoMudar} />
        </>
      )}
      {conta.provedor === "elevenlabs" && (
        <VozDaConta conta={conta} podeEditar={podeEditar} aoMudar={aoMudar} />
      )}
      {PROVEDORES_DE_TEMPO_REAL.includes(conta.provedor) && conta.credencial === "chave_de_api" && (
        <TempoRealDaConta conta={conta} podeEditar={podeEditar} aoMudar={aoMudar} />
      )}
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

/**
 * Transcrever os áudios das conversas (M8-08, decisão 0058): uma conta compatível com OpenAI por empresa, com o modelo
 * de transcrição (ex.: gpt-4o-mini-transcribe, whisper-1 ou whisper-large-v3). O custo é por minuto de áudio e entra
 * no gasto do mês.
 */
function Transcricao({
  conta,
  podeEditar,
  aoMudar,
}: {
  conta: ContaDeIa;
  podeEditar: boolean;
  aoMudar: () => void;
}) {
  const [modelo, setModelo] = useState(conta.transcricao?.modelo ?? "");
  const [preco, setPreco] = useState(
    conta.transcricao?.precoPorMinuto != null ? String(conta.transcricao.precoPorMinuto / 1_000_000) : "",
  );
  const [mensagem, setMensagem] = useState<{ tipo: "erro" | "ok"; texto: string } | null>(null);
  async function salvar(usar: boolean) {
    const valor = Number(preco.replace(",", "."));
    const r = await pedir("POST", `/ia/contas/${conta.id}/transcricao`, {
      modelo: usar ? modelo.trim() : null,
      ...(usar && preco.trim() && Number.isFinite(valor)
        ? { precoPorMinuto: Math.round(valor * 1_000_000) }
        : {}),
    });
    setMensagem(
      r.ok
        ? {
            tipo: "ok",
            texto: usar
              ? "Esta conta transcreve os áudios das conversas."
              : "Esta conta não transcreve mais.",
          }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    if (r.ok) aoMudar();
  }
  return (
    <div className="grid gap-2 rounded-md border border-linha p-3 text-sm">
      <p className="font-medium">Transcrever áudio das conversas</p>
      <p className="text-texto-2">
        {conta.transcricao
          ? `Esta conta transcreve os áudios dos clientes com ${conta.transcricao.modelo}.`
          : "Os áudios dos clientes só são transcritos pela conta escolhida aqui (uma por empresa). Sem ela, a conversa com áudio vai para uma pessoa."}{" "}
        O custo é por minuto de áudio e entra no gasto do mês.
      </p>
      {mensagem && <Aviso {...mensagem} />}
      {podeEditar && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void salvar(true);
          }}
        >
          <label className="grid gap-1">
            <span className="text-xs">Modelo de transcrição</span>
            <input
              className="h-9 rounded-md border border-linha bg-cartao px-2"
              placeholder="gpt-4o-mini-transcribe"
              value={modelo}
              onChange={(e) => setModelo(e.target.value)}
              required
              maxLength={120}
            />
          </label>
          <label className="grid gap-1">
            <span className="text-xs">US$ por minuto (vazio: o de referência)</span>
            <input
              className="h-9 w-32 rounded-md border border-linha bg-cartao px-2"
              inputMode="decimal"
              placeholder="0,003"
              value={preco}
              onChange={(e) => setPreco(e.target.value)}
            />
          </label>
          <Button type="submit" size="pequeno">
            Usar para transcrever
          </Button>
          {conta.transcricao && (
            <Button type="button" size="pequeno" variant="fantasma" onClick={() => void salvar(false)}>
              Parar de transcrever
            </Button>
          )}
        </form>
      )}
    </div>
  );
}

/**
 * Falar as respostas dos agentes em áudio com a voz paga (M12-14, decisão 0132): uma conta por empresa, compatível com
 * OpenAI (ex.: gpt-4o-mini-tts) ou da ElevenLabs (ex.: eleven_flash_v2_5). O custo é por minuto falado e entra no teto do agente. Sem ela,
 * os agentes respondem por escrito.
 */
function VozDaConta({
  conta,
  podeEditar,
  aoMudar,
}: {
  conta: ContaDeIa;
  podeEditar: boolean;
  aoMudar: () => void;
}) {
  const [modelo, setModelo] = useState(conta.voz?.modelo ?? MODELO_DE_VOZ_SUGERIDO[conta.provedor] ?? "");
  const [preco, setPreco] = useState(
    conta.voz?.precoPorMinuto != null ? String(conta.voz.precoPorMinuto / 1_000_000) : "",
  );
  const [mensagem, setMensagem] = useState<{ tipo: "erro" | "ok"; texto: string } | null>(null);
  async function salvar(usar: boolean, reserva = false) {
    const valor = Number(preco.replace(",", "."));
    const r = await pedir("POST", `/ia/contas/${conta.id}/voz`, {
      modelo: usar ? modelo.trim() : null,
      ...(usar ? { reserva } : {}),
      ...(usar && preco.trim() && Number.isFinite(valor)
        ? { precoPorMinuto: Math.round(valor * 1_000_000) }
        : {}),
    });
    setMensagem(
      r.ok
        ? {
            tipo: "ok",
            texto: !usar
              ? "Esta conta não fala mais."
              : reserva
                ? "Esta conta é a reserva: fala quando a principal falhar."
                : "Esta conta fala as respostas dos agentes.",
          }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    if (r.ok) aoMudar();
  }
  return (
    <div className="grid gap-2 rounded-md border border-linha p-3 text-sm">
      <p className="flex items-center gap-2 font-medium">
        Voz nas respostas em áudio <EtiquetaDoPapel papel={papelDaVoz(conta.voz)} />
      </p>
      <p className="text-texto-2">
        {conta.voz?.reserva
          ? `Esta conta é a reserva da voz das respostas, com ${conta.voz.modelo}: fala só quando a principal falhar.`
          : conta.voz
            ? `Esta conta fala as respostas dos agentes com ${conta.voz.modelo}. Cada agente escolhe a voz na página dele.`
            : "Sem uma conta que fala, os agentes respondem por escrito. Uma segunda conta pode ser a reserva, para quando a principal falhar."}{" "}
        O custo é por minuto falado e entra no teto do agente.
      </p>
      {mensagem && <Aviso {...mensagem} />}
      {podeEditar && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void salvar(true);
          }}
        >
          <label className="grid gap-1">
            <span className="text-xs">Modelo de voz</span>
            <input
              className="h-9 rounded-md border border-linha bg-cartao px-2"
              placeholder={MODELO_DE_VOZ_SUGERIDO[conta.provedor] ?? "gpt-4o-mini-tts"}
              value={modelo}
              onChange={(e) => setModelo(e.target.value)}
              required
              maxLength={120}
            />
          </label>
          <label className="grid gap-1">
            <span className="text-xs">US$ por minuto (vazio: o de referência)</span>
            <input
              className="h-9 w-32 rounded-md border border-linha bg-cartao px-2"
              inputMode="decimal"
              placeholder={conta.provedor === "elevenlabs" ? "0,042" : "0,015"}
              value={preco}
              onChange={(e) => setPreco(e.target.value)}
            />
          </label>
          <div className="grid w-full gap-2">
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="pequeno">
                Usar para falar
              </Button>
              {conta.voz && (
                <Button type="button" size="pequeno" variant="fantasma" onClick={() => void salvar(false)}>
                  Parar de falar
                </Button>
              )}
            </div>
            <div>
              <Button type="button" size="pequeno" variant="contorno" onClick={() => void salvar(true, true)}>
                Usar como reserva para falar
              </Button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}

/**
 * A conta da voz em tempo real com o coordenador (M12-16, decisão 0134): uma principal e uma reserva (decisão 0141), por chave de API da OpenAI
 * (ex.: gpt-realtime-2.1-mini), da ElevenLabs (ex.: eleven_flash_v2_5) ou do Google (ex.: gemini-live-1). O custo é
 * por minuto de sessão aberta. Quem pode usar e o limite ficam em Agentes › Voz.
 */
function TempoRealDaConta({
  conta,
  podeEditar,
  aoMudar,
}: {
  conta: ContaDeIa;
  podeEditar: boolean;
  aoMudar: () => void;
}) {
  const sugerido = MODELO_DE_TEMPO_REAL_SUGERIDO[conta.provedor] ?? "";
  const [modelo, setModelo] = useState(conta.tempoReal?.modelo ?? sugerido);
  const [preco, setPreco] = useState(
    conta.tempoReal?.precoPorMinuto != null ? String(conta.tempoReal.precoPorMinuto / 1_000_000) : "",
  );
  const [mensagem, setMensagem] = useState<{ tipo: "erro" | "ok"; texto: string } | null>(null);
  async function salvar(usar: boolean, reserva = false) {
    const valor = Number(preco.replace(",", "."));
    const r = await pedir("POST", `/ia/contas/${conta.id}/tempo-real`, {
      modelo: usar ? modelo.trim() : null,
      ...(usar ? { reserva } : {}),
      ...(usar && preco.trim() && Number.isFinite(valor)
        ? { precoPorMinuto: Math.round(valor * 1_000_000) }
        : {}),
    });
    setMensagem(
      r.ok
        ? {
            tipo: "ok",
            texto: !usar
              ? "Esta conta não faz mais a voz em tempo real."
              : reserva
                ? "Esta conta é a reserva: abre quando a principal falhar."
                : "Esta conta faz a voz em tempo real. Escolha quem pode usar em Agentes › Voz.",
          }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    if (r.ok) aoMudar();
  }
  return (
    <div className="grid gap-2 rounded-md border border-linha p-3 text-sm">
      <p className="flex items-center gap-2 font-medium">
        Voz em tempo real com o coordenador <EtiquetaDoPapel papel={papelDaVoz(conta.tempoReal)} />
      </p>
      <p className="text-texto-2">
        {conta.tempoReal?.reserva
          ? `Esta conta é a reserva da voz em tempo real, com ${conta.tempoReal.modelo}: abre só quando a principal falhar.`
          : conta.tempoReal
            ? `Esta conta faz a voz em tempo real com ${conta.tempoReal.modelo}.`
            : "Uma conta faz a voz em tempo real, e uma segunda pode ser a reserva, para quando a principal falhar. Sem nenhuma, a conversa com o coordenador é por escrito."}{" "}
        O custo é por minuto de conversa e entra no gasto da empresa. Quem pode usar e o limite ficam em{" "}
        <a href="/agentes/voz" className="underline underline-offset-2">
          Agentes › Voz
        </a>
        .
      </p>
      {mensagem && <Aviso {...mensagem} />}
      {podeEditar && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void salvar(true);
          }}
        >
          <label className="grid gap-1">
            <span className="text-xs">Modelo em tempo real</span>
            <input
              className="h-9 rounded-md border border-linha bg-cartao px-2"
              placeholder={sugerido}
              value={modelo}
              onChange={(e) => setModelo(e.target.value)}
              required
              maxLength={120}
            />
          </label>
          <label className="grid gap-1">
            <span className="text-xs">US$ por minuto (vazio: o de referência)</span>
            <input
              className="h-9 w-32 rounded-md border border-linha bg-cartao px-2"
              inputMode="decimal"
              placeholder={
                conta.provedor === "google" ? "0,03" : conta.provedor === "elevenlabs" ? "0,10" : "0,05"
              }
              value={preco}
              onChange={(e) => setPreco(e.target.value)}
            />
          </label>
          <div className="grid w-full gap-2">
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="pequeno">
                Usar para a voz em tempo real
              </Button>
              {conta.tempoReal && (
                <Button type="button" size="pequeno" variant="fantasma" onClick={() => void salvar(false)}>
                  Parar
                </Button>
              )}
            </div>
            <div>
              <Button type="button" size="pequeno" variant="contorno" onClick={() => void salvar(true, true)}>
                Usar como reserva da voz em tempo real
              </Button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
