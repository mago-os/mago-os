/**
 * Área de testes do agente (M12-08, decisão 0126): uma conversa só de teste com o agente. O que lê dados roda de
 * verdade; o que mudaria dados não roda e o agente recebe o que teria feito; nada sai para fora e ninguém é avisado.
 * O rascunho (instruções, modelo e skills em rascunho) vale só aqui. Os papéis de cliente trazem mensagens prontas, e
 * uma boa resposta vira caso de prova com um clique. O custo aparece e entra no teto do agente.
 */
import {
  type ConversaDeTeste,
  type DetalheDoTeste,
  MENSAGENS_DOS_PAPEIS,
  type MensagemDeTeste,
  type ModeloEscolhido,
  PAPEIS_DE_CLIENTE,
  type PapelDoCliente,
} from "@mago-os/contratos";
import { ArrowLeft, FlaskConical } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

interface ModeloLiberado {
  contaId: string;
  conta: string;
  modelo: string;
}

const chave = (m: ModeloEscolhido | null | undefined) => (m ? `${m.contaId}|${m.modelo}` : "");
const deChave = (k: string): ModeloEscolhido | null => {
  const [contaId, ...resto] = k.split("|");
  return contaId && resto.length > 0 ? { contaId, modelo: resto.join("|") } : null;
};
const dolares = (micros: number) =>
  micros === 0
    ? "US$ 0,00"
    : `US$ ${(micros / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 4 })}`;
const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

export function TestarAgente({ agenteId }: { agenteId: string }) {
  const [testes, setTestes] = useState<ConversaDeTeste[] | null | undefined>(undefined);
  const [abertoId, setAbertoId] = useState<string | null>(null);
  const [mensagem, setMensagem] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);

  const carregar = useCallback(async () => {
    const r = await pedir<ConversaDeTeste[]>("GET", `/agentes/${agenteId}/testes`);
    setTestes(r.ok && r.dados ? r.dados : null);
    return r.ok && r.dados ? r.dados : [];
  }, [agenteId]);
  useEffect(() => {
    void carregar().then((lista) => setAbertoId((atual) => atual ?? lista[0]?.id ?? null));
  }, [carregar]);

  async function novoTeste() {
    const r = await pedir<ConversaDeTeste>("POST", `/agentes/${agenteId}/testes`, {});
    if (!r.ok || !r.dados) {
      setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não foi possível começar o teste." });
      return;
    }
    setMensagem(null);
    await carregar();
    setAbertoId(r.dados.id);
  }

  if (testes === undefined) return <main className="min-h-dvh" aria-busy="true" />;
  return (
    <main className="mx-auto grid max-w-3xl gap-4 px-4 py-5 md:py-8">
      <a
        href={`/agentes/${agenteId}`}
        className="flex w-fit items-center gap-1 text-sm text-texto-2 hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> Voltar ao agente
      </a>
      <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
        <FlaskConical className="size-6 text-texto-2" aria-hidden="true" /> Testar o agente
      </h1>
      {testes === null ? (
        <p className="text-texto-2">Só quem pode editar o agente e o responsável por ele testam.</p>
      ) : (
        <>
          <p className="text-sm text-texto-2">
            Converse com o agente sem tocar em nada de verdade. Ele lê os dados que você pode ver, mas tudo o
            que mudaria dados (mandar mensagem, criar tarefa, gravar memória) só é mostrado, não é feito.
            Ninguém recebe aviso. O custo entra no teto do agente.
          </p>
          {mensagem && <Aviso {...mensagem} />}
          <div className="flex flex-wrap items-center gap-2">
            {testes.length > 0 && (
              <label className="flex items-center gap-2 text-sm">
                <span className="text-texto-2">Teste</span>
                <select
                  aria-label="Escolher o teste"
                  value={abertoId ?? ""}
                  onChange={(e) => setAbertoId(e.target.value || null)}
                  className="h-10 min-w-0 rounded-md border border-linha bg-cartao px-3 text-sm"
                >
                  {testes.map((t) => (
                    <option key={t.id} value={t.id}>
                      {quando(t.atualizadaEm)}
                      {t.papelDoCliente ? ` · ${MENSAGENS_DOS_PAPEIS[t.papelDoCliente].nome}` : ""}
                      {t.pessoaNome ? ` · ${t.pessoaNome}` : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <Button size="pequeno" onClick={() => void novoTeste()}>
              Novo teste
            </Button>
          </div>
          {abertoId ? (
            <ConversaAberta
              key={abertoId}
              testeId={abertoId}
              agenteId={agenteId}
              aoApagar={async () => {
                setAbertoId(null);
                const lista = await carregar();
                setAbertoId(lista[0]?.id ?? null);
              }}
              aoMudar={() => void carregar()}
            />
          ) : (
            <Card>
              <CardDescricao>Comece um teste para conversar com o agente.</CardDescricao>
            </Card>
          )}
        </>
      )}
    </main>
  );
}

function ConversaAberta({
  testeId,
  agenteId,
  aoApagar,
  aoMudar,
}: {
  testeId: string;
  agenteId: string;
  aoApagar: () => Promise<void>;
  aoMudar: () => void;
}) {
  const [detalhe, setDetalhe] = useState<DetalheDoTeste | null>(null);
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [rascunhoAberto, setRascunhoAberto] = useState(false);
  const [caso, setCaso] = useState<{ pergunta: string; resposta: string } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const r = await pedir<DetalheDoTeste>("GET", `/testes/${testeId}`);
    if (r.ok && r.dados) setDetalhe(r.dados);
    return r.dados ?? null;
  }, [testeId]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  // Enquanto o agente trabalha, a tela confere a cada 2 segundos.
  useEffect(() => {
    if (!detalhe?.trabalhando) return;
    const t = setTimeout(() => void carregar(), 2000);
    return () => clearTimeout(t);
  }, [detalhe, carregar]);

  async function mandar(t: string) {
    const limpo = t.trim();
    if (!limpo) return;
    setErro(null);
    const r = await pedir("POST", `/testes/${testeId}/mensagens`, { texto: limpo });
    if (!r.ok) {
      setErro(r.mensagem ?? "A mensagem não foi.");
      return;
    }
    setTexto("");
    await carregar();
    aoMudar();
  }

  async function mudar(corpo: Record<string, unknown>) {
    const r = await pedir("POST", `/testes/${testeId}`, corpo);
    if (!r.ok) setErro(r.mensagem ?? "Não foi possível mudar o teste.");
    else {
      setErro(null);
      await carregar();
      aoMudar();
    }
    return r.ok;
  }

  if (!detalhe) return <Card aria-busy="true" />;
  const { conversa, mensagens, trabalhando, custo } = detalhe;
  const papel = conversa.papelDoCliente;
  const comRascunho =
    conversa.instrucoesEmRascunho !== null || conversa.modeloEmRascunho !== null || conversa.skillsEmRascunho;
  const perguntaAntes = (m: MensagemDeTeste) => {
    const i = mensagens.indexOf(m);
    return [...mensagens.slice(0, i)].reverse().find((x) => x.autor === "pessoa")?.texto ?? "";
  };

  return (
    <div className="grid gap-4">
      <Card className="gap-3" aria-label="Cliente e papel">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitulo>Quem você é no teste</CardTitulo>
          <span className="text-xs text-texto-2">Custo deste teste: {dolares(custo)}</span>
        </div>
        <CardDescricao>
          No agente de atendimento, você faz o papel do cliente {conversa.nomeDoCliente}. Escolha um papel
          para ter mensagens prontas.
        </CardDescricao>
        <fieldset className="flex flex-wrap gap-2" aria-label="Papel do cliente">
          {PAPEIS_DE_CLIENTE.map((p) => (
            <Button
              key={p}
              size="pequeno"
              variant={papel === p ? "principal" : "contorno"}
              aria-pressed={papel === p}
              onClick={() => void mudar({ papelDoCliente: papel === p ? null : p })}
            >
              {MENSAGENS_DOS_PAPEIS[p].nome}
            </Button>
          ))}
        </fieldset>
        {papel && (
          <MensagensProntas papel={papel} aoEscolher={(t) => void mandar(t)} desligado={trabalhando} />
        )}
      </Card>

      <Card className="gap-3" aria-label="Conversa de teste">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitulo>Conversa</CardTitulo>
          {comRascunho && (
            <span className="rounded-full bg-suave px-2 py-0.5 text-xs">Usando o rascunho deste teste</span>
          )}
        </div>
        {aviso && <Aviso tipo="ok" texto={aviso} />}
        {mensagens.length === 0 && (
          <CardDescricao>Escreva uma mensagem ou escolha uma pronta para começar.</CardDescricao>
        )}
        <ol className="grid gap-2">
          {mensagens.map((m) => (
            <li
              key={m.id}
              className={
                m.autor === "pessoa"
                  ? "ml-8 rounded-md bg-suave p-3 text-sm"
                  : m.autor === "agente"
                    ? "mr-8 rounded-md border border-linha p-3 text-sm"
                    : "rounded-md p-2 text-xs text-texto-2"
              }
            >
              <p className="mb-1 text-xs text-texto-2">
                {m.autor === "pessoa" ? "Você" : m.autor === "agente" ? "Agente" : "Aviso"} ·{" "}
                {quando(m.criadaEm)}
              </p>
              <p className="whitespace-pre-wrap">{m.texto}</p>
              {m.autor === "agente" && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button
                    size="pequeno"
                    variant="fantasma"
                    onClick={() => setCaso({ pergunta: perguntaAntes(m), resposta: m.texto })}
                  >
                    Guardar como caso de prova
                  </Button>
                  {m.execucaoId && (
                    <a href={`/execucoes/${m.execucaoId}`} className="self-center text-xs underline">
                      Ver o passo a passo
                    </a>
                  )}
                </div>
              )}
            </li>
          ))}
          {trabalhando && (
            <li
              className="mr-8 rounded-md border border-dashed border-linha p-3 text-sm text-texto-2"
              aria-live="polite"
            >
              O agente está respondendo...
            </li>
          )}
        </ol>
        {caso && (
          <FormularioDoCaso
            agenteId={agenteId}
            testeId={testeId}
            inicial={caso}
            aoFechar={(ok) => {
              setCaso(null);
              if (ok) setAviso("Caso de prova guardado.");
            }}
          />
        )}
        {erro && <Aviso tipo="erro" texto={erro} />}
        <form
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void mandar(texto);
          }}
        >
          <label htmlFor="mensagem-de-teste" className="text-sm font-medium">
            Sua mensagem
          </label>
          <textarea
            id="mensagem-de-teste"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            rows={3}
            maxLength={8000}
            className="rounded-md border border-linha bg-fundo p-2 text-sm"
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="pequeno" disabled={!texto.trim() || trabalhando}>
              Mandar
            </Button>
            <Button
              type="button"
              size="pequeno"
              variant="fantasma"
              onClick={async () => {
                const r = await pedir("DELETE", `/testes/${testeId}`);
                if (r.ok) await aoApagar();
                else setErro(r.mensagem ?? "Não foi possível apagar o teste.");
              }}
            >
              Apagar este teste
            </Button>
          </div>
        </form>
      </Card>

      <Card className="gap-3" aria-label="Rascunho do teste">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitulo>Rascunho (vale só neste teste)</CardTitulo>
          <Button size="pequeno" variant="fantasma" onClick={() => setRascunhoAberto((a) => !a)}>
            {rascunhoAberto ? "Fechar" : "Mudar o rascunho"}
          </Button>
        </div>
        <CardDescricao>
          Teste outras instruções, outro modelo ou as skills em rascunho antes de mudar de verdade. Nada daqui
          vale nas conversas de verdade.
        </CardDescricao>
        {rascunhoAberto && (
          <Rascunho conversa={conversa} podeMudarInstrucoes={detalhe.podeMudarInstrucoes} aoSalvar={mudar} />
        )}
      </Card>
    </div>
  );
}

function MensagensProntas({
  papel,
  aoEscolher,
  desligado,
}: {
  papel: PapelDoCliente;
  aoEscolher: (t: string) => void;
  desligado: boolean;
}) {
  return (
    <ul className="grid gap-1.5" aria-label="Mensagens prontas">
      {MENSAGENS_DOS_PAPEIS[papel].mensagens.map((t) => (
        <li key={t}>
          <button
            type="button"
            disabled={desligado}
            onClick={() => aoEscolher(t)}
            className="w-full rounded-md border border-linha px-3 py-2 text-left text-sm hover:bg-suave disabled:opacity-50"
          >
            {t}
          </button>
        </li>
      ))}
    </ul>
  );
}

function Rascunho({
  conversa,
  podeMudarInstrucoes,
  aoSalvar,
}: {
  conversa: ConversaDeTeste;
  podeMudarInstrucoes: boolean;
  aoSalvar: (corpo: Record<string, unknown>) => Promise<boolean>;
}) {
  const [nome, setNome] = useState(conversa.nomeDoCliente);
  const [instrucoes, setInstrucoes] = useState(conversa.instrucoesEmRascunho ?? "");
  const [usarInstrucoes, setUsarInstrucoes] = useState(conversa.instrucoesEmRascunho !== null);
  const [modelo, setModelo] = useState(chave(conversa.modeloEmRascunho));
  const [skills, setSkills] = useState(conversa.skillsEmRascunho);
  const [liberados, setLiberados] = useState<ModeloLiberado[]>([]);
  useEffect(() => {
    void pedir<ModeloLiberado[]>("GET", "/ia/modelos").then((r) =>
      setLiberados(r.ok && r.dados ? r.dados : []),
    );
  }, []);

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void aoSalvar({
          nomeDoCliente: nome.trim() || "Cliente de teste",
          ...(podeMudarInstrucoes ? { instrucoesEmRascunho: usarInstrucoes ? instrucoes : null } : {}),
          ...(liberados.length > 0 ? { modeloEmRascunho: deChave(modelo) } : {}),
          skillsEmRascunho: skills,
        });
      }}
    >
      <Campo
        id="nome-do-cliente"
        rotulo="Nome do cliente fictício"
        value={nome}
        maxLength={120}
        onChange={(e) => setNome(e.target.value)}
      />
      {podeMudarInstrucoes && (
        <div className="grid gap-1.5">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={usarInstrucoes}
              onChange={(e) => setUsarInstrucoes(e.target.checked)}
            />
            Usar outras instruções do agente neste teste
          </label>
          {usarInstrucoes && (
            <textarea
              aria-label="Instruções em rascunho"
              value={instrucoes}
              onChange={(e) => setInstrucoes(e.target.value)}
              rows={6}
              maxLength={20000}
              className="rounded-md border border-linha bg-fundo p-2 text-sm"
            />
          )}
        </div>
      )}
      {liberados.length > 0 && (
        <label className="grid gap-1.5 text-sm font-medium">
          Modelo
          <select
            value={modelo}
            onChange={(e) => setModelo(e.target.value)}
            className="h-11 w-full min-w-0 rounded-md border border-linha bg-cartao px-3 text-base font-normal"
          >
            <option value="">O do agente</option>
            {liberados.map((m) => (
              <option key={chave(m)} value={chave(m)}>
                {m.modelo} ({m.conta})
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" checked={skills} onChange={(e) => setSkills(e.target.checked)} />
        Usar as skills em rascunho
      </label>
      <div>
        <Button type="submit" size="pequeno">
          Salvar o rascunho
        </Button>
      </div>
    </form>
  );
}

function FormularioDoCaso({
  agenteId,
  testeId,
  inicial,
  aoFechar,
}: {
  agenteId: string;
  testeId: string;
  inicial: { pergunta: string; resposta: string };
  aoFechar: (ok: boolean) => void;
}) {
  const [pergunta, setPergunta] = useState(inicial.pergunta);
  const [resposta, setResposta] = useState(inicial.resposta);
  const [precisa, setPrecisa] = useState("");
  const [naoPode, setNaoPode] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  return (
    <form
      className="grid gap-2 rounded-md border border-linha p-3"
      aria-label="Caso de prova"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await pedir("POST", `/agentes/${agenteId}/casos-de-prova`, {
          pergunta: pergunta.trim(),
          respostaDeReferencia: resposta.trim() || null,
          precisaTer: precisa.trim() || null,
          naoPodeTer: naoPode.trim() || null,
          conversaDeTesteId: testeId,
        });
        if (r.ok) aoFechar(true);
        else setErro(r.mensagem ?? "Não foi possível guardar.");
      }}
    >
      <p className="text-sm font-medium">Caso de prova</p>
      <p className="text-xs text-texto-2">
        A prova automática (em breve) manda a pergunta ao agente e confere a resposta.
      </p>
      {[
        ["caso-pergunta", "Pergunta", pergunta, setPergunta, 2000, true],
        ["caso-resposta", "Boa resposta (referência)", resposta, setResposta, 4000, false],
        ["caso-precisa", "O que a resposta precisa ter", precisa, setPrecisa, 2000, false],
        ["caso-nao-pode", "O que a resposta não pode ter", naoPode, setNaoPode, 2000, false],
      ].map(([id, rotulo, valor, mudar, max, obrigatorio]) => (
        <div key={id as string} className="grid gap-1">
          <label htmlFor={id as string} className="text-sm">
            {rotulo as string}
          </label>
          <textarea
            id={id as string}
            value={valor as string}
            onChange={(e) => (mudar as (v: string) => void)(e.target.value)}
            rows={2}
            maxLength={max as number}
            required={obrigatorio as boolean}
            className="rounded-md border border-linha bg-fundo p-2 text-sm"
          />
        </div>
      ))}
      {erro && <Aviso tipo="erro" texto={erro} />}
      <div className="flex gap-2">
        <Button type="submit" size="pequeno" disabled={!pergunta.trim()}>
          Guardar caso de prova
        </Button>
        <Button type="button" size="pequeno" variant="fantasma" onClick={() => aoFechar(false)}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
