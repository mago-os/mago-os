/**
 * Canais (M8-02, decisão 0052): o administrador conecta um número de WhatsApp pela Evolution API lendo o QR code no
 * celular, vê a situação de cada canal (em vermelho quando caiu), muda o nome e a equipe que atende, desconecta e
 * apaga o canal sem conversas. O aviso de risco e o de uso da Evolution (condição da licença) ficam no topo.
 */
import {
  ASSINATURA_NO_WHATSAPP_PADRAO,
  type AssinaturaNoWhatsapp,
  AVISO_DE_RISCO_DA_EVOLUTION,
  AVISO_DE_USO_DA_EVOLUTION,
  type Canal,
  type EspecialistaDoCanal,
  FINALIDADES_DO_CANAL,
  type FinalidadeDoCanal,
  type Funil,
  MAXIMO_DE_ESPECIALISTAS,
  type ModoDoCanal,
  NOMES_NO_BALAO_PADRAO,
  type NomesNoBalao,
  type QrDoCanal,
  type SituacaoDeCanal,
} from "@mago-os/contratos";
import { Globe, MessageCircle, Plus, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { type AgenteNaLista, listarAgentes } from "@/agentes";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { BotaoDeCopiar } from "@/componentes/ui/copiar";
import { cn } from "@/lib/utils";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import {
  CamposDoEspecialista,
  type EspecialistaEmEdicao,
  lerEspecialistas,
  paraEdicao,
} from "./Especialistas";
import { usePessoas } from "./Tarefas";
import { NegocioDoCanal } from "./Vendas";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

const NOMES_DAS_SITUACOES: Record<SituacaoDeCanal, string> = {
  esperando_conexao: "Esperando ler o QR code",
  conectado: "Conectado",
  desconectado: "Desconectado",
  pausado: "Pausado",
};

/** De quanto em quanto tempo a tela pergunta pelo QR novo e pela conexão (o QR do WhatsApp troca a cada ~20 s). */
const SEGUNDOS_DO_QR = 4;

/** +5511987654321 → +55 11 98765-4321 (os de fora do Brasil ficam como estão). */
const NOMES_DAS_FINALIDADES: Record<FinalidadeDoCanal, string> = {
  clientes: "Clientes (atendimento na caixa)",
  equipe: "Equipe (avisos e coordenador)",
  clientes_e_equipe: "Clientes e equipe",
};

function numeroParaLer(n: string | null): string {
  if (!n) return "";
  const br = /^\+55(\d{2})(\d{4,5})(\d{4})$/.exec(n);
  return br ? `+55 ${br[1]} ${br[2]}-${br[3]}` : n;
}

/** As equipes (áreas) que existem na empresa, para escolher quem atende o canal. */
function useEquipes(): string[] {
  const pessoas = usePessoas();
  return [...new Set(pessoas.flatMap((p) => (p.area ? [p.area] : [])))].sort();
}

function EscolherEquipe({
  id,
  valor,
  aoMudar,
  equipes,
}: {
  id: string;
  valor: string | null;
  aoMudar: (v: string | null) => void;
  equipes: string[];
}) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        Equipe que atende
      </label>
      <select
        id={id}
        className="h-10 rounded-md border border-linha bg-cartao px-3 text-sm"
        value={valor ?? ""}
        onChange={(e) => aoMudar(e.target.value || null)}
      >
        <option value="">Todos os funcionários</option>
        {equipes.map((a) => (
          <option key={a} value={a}>
            {a}
          </option>
        ))}
      </select>
    </div>
  );
}

/** O QR code, que se atualiza sozinho até o celular ler. */
function LerQr({ canal, aoConectar }: { canal: Canal; aoConectar: () => void }) {
  const [qr, setQr] = useState<QrDoCanal | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    async function perguntar() {
      const r = await pedir<QrDoCanal>("GET", `/canais/${canal.id}/qr`);
      if (!vivo) return;
      if (!r.ok) return setErro(r.mensagem ?? "Não deu para mostrar o QR code agora.");
      setErro(null);
      setQr(r.dados ?? null);
      if (r.dados?.situacao === "conectado") aoConectar();
    }
    void perguntar();
    const relogio = setInterval(() => void perguntar(), SEGUNDOS_DO_QR * 1000);
    return () => {
      vivo = false;
      clearInterval(relogio);
    };
  }, [canal.id, aoConectar]);
  if (erro) return <Aviso tipo="erro" texto={erro} />;
  if (!qr) return <p className="text-sm text-texto-2">Preparando o QR code...</p>;
  if (!qr.qr) return <p className="text-sm text-texto-2">Esperando o QR code...</p>;
  return (
    <div className="grid justify-items-center gap-2">
      <img src={qr.qr} alt="QR code para conectar o WhatsApp" className="size-64 rounded bg-white p-2" />
      <ol className="list-decimal pl-5 text-sm text-texto-2">
        <li>No celular do número, abra o WhatsApp.</li>
        <li>Toque em Aparelhos conectados e depois em Conectar um aparelho.</li>
        <li>Aponte a câmera para este QR code. Ele se atualiza sozinho.</li>
      </ol>
    </div>
  );
}

const NOMES_DOS_MODOS: Record<ModoDoCanal, string> = {
  so_pessoas: "Só pessoas (o agente não responde)",
  sugere: "O agente sugere e a pessoa envia",
  sozinho: "O agente responde sozinho",
};
const NOMES_DOS_DIAS = ["", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

/** O agente de atendimento do canal (M8-05): o modo, o horário, a mensagem de fora do horário e as instruções. */
function AgenteDoCanal({ canal, aoMudar }: { canal: Canal; aoMudar: (m?: Mensagem) => void }) {
  const [aberto, setAberto] = useState(false);
  const [modo, setModo] = useState<ModoDoCanal>(canal.modo ?? "sugere");
  const [dias, setDias] = useState<number[]>(canal.horario?.dias ?? [1, 2, 3, 4, 5]);
  const [inicio, setInicio] = useState(canal.horario?.inicio ?? "09:00");
  const [fim, setFim] = useState(canal.horario?.fim ?? "18:00");
  const [fora, setFora] = useState(canal.mensagemForaDoHorario ?? "");
  const [instrucoes, setInstrucoes] = useState(canal.instrucoes ?? "");
  const [limite, setLimite] = useState(canal.limiteDeAutonomia ?? 20);
  // A passagem para uma pessoa (M8-06).
  const [assuntos, setAssuntos] = useState((canal.assuntosParaPessoas ?? []).join(", "));
  const [prazo, setPrazo] = useState(canal.prazoParaAssumir ?? 10);
  const [passagem, setPassagem] = useState(canal.mensagemDePassagem ?? "");
  const [sugerir, setSugerir] = useState(canal.sugerirComPessoa ?? true);

  // O nome do agente do canal (Atendimento, SDR ou outro de atendimento).
  const [nomeDoAgente, setNomeDoAgente] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    setNomeDoAgente(null);
    if (canal.agenteId)
      void pedir<{ nome: string }>("GET", `/agentes/${canal.agenteId}`).then((r) => {
        if (vivo && r.ok && r.dados) setNomeDoAgente(r.dados.nome);
      });
    return () => {
      vivo = false;
    };
  }, [canal.agenteId]);

  // "Atendimento" (M8-05) ou "SDR" (M9-06): reaproveita o da empresa ou cria um, pausado.
  async function usarAgente(qual: "atendente" | "sdr") {
    const r = await pedir("POST", `/canais/${canal.id}/${qual}`);
    const nome = qual === "sdr" ? "SDR" : "Atendimento";
    aoMudar(
      r.ok
        ? {
            tipo: "ok",
            texto: `Agente ${nome} ligado ao canal. Escolha o modelo de IA e ligue o agente em Agentes.`,
          }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
  }
  async function salvar() {
    const r = await pedir("POST", `/canais/${canal.id}`, {
      modo,
      horario: { dias: [...dias].sort(), inicio, fim },
      ...(fora.trim() ? { mensagemForaDoHorario: fora.trim() } : {}),
      instrucoes: instrucoes.trim() || null,
      limiteDeAutonomia: limite,
      assuntosParaPessoas: [
        ...new Set(
          assuntos
            .split(",")
            .map((a) => a.trim().slice(0, 60))
            .filter((a) => a.length > 0),
        ),
      ].slice(0, 20),
      prazoParaAssumir: prazo,
      ...(passagem.trim() ? { mensagemDePassagem: passagem.trim() } : {}),
      sugerirComPessoa: sugerir,
    });
    aoMudar(
      r.ok ? { tipo: "ok", texto: "Agente do canal salvo." } : { tipo: "erro", texto: r.mensagem ?? "" },
    );
  }

  if (!canal.agenteId)
    return (
      <div className="flex flex-wrap items-center gap-2 border-t border-linha pt-3 text-sm">
        <span className="text-texto-2">Sem agente: só pessoas respondem.</span>
        <Button size="pequeno" variant="contorno" onClick={() => void usarAgente("atendente")}>
          Usar o agente Atendimento
        </Button>
        <Button size="pequeno" variant="contorno" onClick={() => void usarAgente("sdr")}>
          Usar o agente SDR
        </Button>
      </div>
    );
  return (
    <div className="grid gap-3 border-t border-linha pt-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          Agente:{" "}
          <a className="underline" href={`/agentes/${canal.agenteId}`}>
            {nomeDoAgente ?? "Atendimento"}
          </a>{" "}
          · {NOMES_DOS_MODOS[canal.modo ?? "sugere"]}
          {canal.modo === "sugere"
            ? ` · ${canal.sugestoesSemEdicao ?? 0} de ${canal.limiteDeAutonomia ?? 20} enviadas sem mudar`
            : ""}
        </span>
        <div className="flex flex-wrap gap-2">
          <Button size="pequeno" variant="fantasma" onClick={() => void usarAgente("atendente")}>
            Usar o Atendimento
          </Button>
          <Button size="pequeno" variant="fantasma" onClick={() => void usarAgente("sdr")}>
            Usar o SDR
          </Button>
          <Button size="pequeno" variant="fantasma" onClick={() => setAberto(!aberto)}>
            {aberto ? "Fechar" : "Configurar o agente"}
          </Button>
        </div>
      </div>
      {aberto && (
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void salvar();
          }}
        >
          <label className="grid gap-1.5">
            <span className="font-medium">Modo</span>
            <select
              className="h-10 rounded-md border border-linha bg-cartao px-3"
              value={modo}
              onChange={(e) => setModo(e.target.value as ModoDoCanal)}
            >
              {(Object.keys(NOMES_DOS_MODOS) as ModoDoCanal[]).map((m) => (
                <option key={m} value={m}>
                  {NOMES_DOS_MODOS[m]}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="grid gap-1.5">
            <legend className="font-medium">Horário de atendimento</legend>
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                <label key={d} className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={dias.includes(d)}
                    onChange={(e) =>
                      setDias((l) => (e.target.checked ? [...l, d] : l.filter((x) => x !== d)))
                    }
                  />
                  {NOMES_DOS_DIAS[d]}
                </label>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1">
                Das{" "}
                <input
                  type="time"
                  className="h-9 rounded-md border border-linha bg-cartao px-2"
                  value={inicio}
                  onChange={(e) => setInicio(e.target.value)}
                />
              </label>
              <label className="inline-flex items-center gap-1">
                às{" "}
                <input
                  type="time"
                  className="h-9 rounded-md border border-linha bg-cartao px-2"
                  value={fim}
                  onChange={(e) => setFim(e.target.value)}
                />
              </label>
            </div>
          </fieldset>
          <label className="grid gap-1.5">
            <span className="font-medium">Mensagem de fora do horário</span>
            <textarea
              className="rounded-md border border-linha bg-cartao p-2"
              rows={2}
              maxLength={1000}
              value={fora}
              onChange={(e) => setFora(e.target.value)}
            />
          </label>
          <label className="grid gap-1.5">
            <span className="font-medium">Instruções deste canal (produtos, tom, o que não prometer)</span>
            <textarea
              className="rounded-md border border-linha bg-cartao p-2"
              rows={4}
              maxLength={8000}
              value={instrucoes}
              onChange={(e) => setInstrucoes(e.target.value)}
            />
          </label>
          <label className="grid gap-1.5">
            <span className="font-medium">
              Avisar quando o agente tiver quantas sugestões enviadas sem mudar
            </span>
            <input
              type="number"
              min={1}
              max={1000}
              className="h-10 w-32 rounded-md border border-linha bg-cartao px-3"
              value={limite}
              onChange={(e) => setLimite(Number(e.target.value) || 20)}
            />
          </label>
          <fieldset className="grid gap-3 rounded-md border border-linha p-3">
            <legend className="px-1 font-medium">Passar para uma pessoa</legend>
            <p className="text-texto-2">
              O agente passa a conversa quando o cliente pede uma pessoa, está irritado, repete a pergunta, a
              conversa não anda ou ele não sabe responder.
            </p>
            <label className="grid gap-1.5">
              <span>Assuntos que sempre vão para uma pessoa (separados por vírgula)</span>
              <input
                className="h-10 rounded-md border border-linha bg-cartao px-3"
                placeholder="desconto, reclamação, jurídico"
                value={assuntos}
                onChange={(e) => setAssuntos(e.target.value)}
              />
            </label>
            <label className="grid gap-1.5">
              <span>Mensagem ao cliente quando o agente passa a conversa</span>
              <textarea
                className="rounded-md border border-linha bg-cartao p-2"
                rows={2}
                maxLength={1000}
                value={passagem}
                onChange={(e) => setPassagem(e.target.value)}
              />
            </label>
            <label className="grid gap-1.5">
              <span>Minutos para alguém assumir antes de avisar o gestor</span>
              <input
                type="number"
                min={1}
                max={240}
                className="h-10 w-32 rounded-md border border-linha bg-cartao px-3"
                value={prazo}
                onChange={(e) => setPrazo(Math.min(240, Math.max(1, Number(e.target.value) || 10)))}
              />
            </label>
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={sugerir} onChange={(e) => setSugerir(e.target.checked)} />
              Sugerir respostas sozinho quando uma pessoa atende (usa a conta de IA a cada mensagem)
            </label>
            <p className="text-xs text-texto-2">
              Desligado, a conversa ganha o botão "Sugerir resposta", e o agente só sugere quando alguém
              pedir.
            </p>
          </fieldset>
          <div>
            <Button type="submit" size="pequeno">
              Salvar o agente do canal
            </Button>
          </div>
        </form>
      )}
      {aberto && <TimeOuEspecialistas canal={canal} aoMudar={aoMudar} />}
    </div>
  );
}

/** O time de vendas que atende o canal, como o núcleo responde (M9-13). */
interface TimeDoCanal {
  funilId: string | null;
  atendidoPorTime: boolean;
  funilDoTimeId: string | null;
  timeProprio: boolean;
  agenteGeralId: string | null;
}

/**
 * O canal que vende por um funil é atendido pelo time dele (M9-13, decisão 0080): mostra o time e onde mudar. O canal
 * sem funil, ou com o time próprio que ficou da migração, edita os especialistas aqui, como antes.
 */
function TimeOuEspecialistas({ canal, aoMudar }: { canal: Canal; aoMudar: (m?: Mensagem) => void }) {
  const [time, setTime] = useState<TimeDoCanal | null>(null);
  const [funis, setFunis] = useState<Funil[]>([]);
  const [agentes, setAgentes] = useState<AgenteNaLista[]>([]);
  const [especialistas, setEspecialistas] = useState(0);
  const carregar = useCallback(async () => {
    const [t, f, a] = await Promise.all([
      pedir<{ time: TimeDoCanal }>("GET", `/canais/${canal.id}/time`),
      pedir<{ funis: Funil[] }>("GET", "/vendas/funis"),
      listarAgentes(),
    ]);
    const doCanal = t.dados?.time ?? null;
    setTime(doCanal);
    setFunis(f.dados?.funis ?? []);
    setAgentes(a.dados ?? []);
    if (doCanal?.funilDoTimeId) {
      const doFunil = await pedir<{ time: { especialistas: unknown[] } }>(
        "GET",
        `/vendas/funis/${doCanal.funilDoTimeId}/time`,
      );
      setEspecialistas(doFunil.dados?.time.especialistas.length ?? 0);
    }
  }, [canal.id]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  if (!time) return null;
  const nomeDoFunil = (id: string | null) => funis.find((f) => f.id === id)?.nome ?? "do funil";
  const nomeDoAgente = (id: string | null) => agentes.find((a) => a.id === id)?.nome ?? "o agente";

  if (time.atendidoPorTime)
    return (
      <section className="grid gap-2 rounded-md border border-linha p-3" aria-label="Time de vendas do canal">
        <h3 className="font-medium">Atendido pelo time do funil {nomeDoFunil(time.funilDoTimeId)}</h3>
        <p className="text-texto-2">
          {nomeDoAgente(time.agenteGeralId)} atende as conversas
          {especialistas > 0
            ? ` e passa ${especialistas === 1 ? "ao especialista" : `aos ${especialistas} especialistas`} do time.`
            : "."}{" "}
          {time.funilDoTimeId !== time.funilId &&
            `O funil ${nomeDoFunil(time.funilId)} ainda não tem time e usa o do funil padrão. `}
          Para mudar o agente geral ou os especialistas, abra o funil em Vendas › Configurações.
        </p>
      </section>
    );

  async function usarODoFunil() {
    const r = await pedir<{ time: TimeDoCanal }>("POST", `/canais/${canal.id}/time/usar-do-funil`);
    aoMudar(
      r.ok
        ? { tipo: "ok", texto: "O canal passou a usar o time do funil." }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    if (r.ok) void carregar();
  }

  return (
    <>
      {time.timeProprio && (
        <section className="grid gap-2 rounded-md border border-linha p-3" aria-label="Time próprio do canal">
          <p className="text-texto-2">
            Este canal vende pelo funil {nomeDoFunil(time.funilId)}, mas ficou com o próprio agente e os
            próprios especialistas porque outro canal do mesmo funil já tinha um time diferente.
          </p>
          <Button
            type="button"
            size="pequeno"
            variant="contorno"
            className="justify-self-start"
            onClick={() => void usarODoFunil()}
          >
            Usar o time do funil
          </Button>
        </section>
      )}
      <EspecialistasDoCanal canal={canal} aoMudar={aoMudar} />
    </>
  );
}

/**
 * Os agentes especialistas do canal (M9-07, decisão 0075): os assuntos, as etapas do funil em que entram e os limites
 * de negociação; o agente Negociação pronto e o especialista em branco.
 */
function EspecialistasDoCanal({ canal, aoMudar }: { canal: Canal; aoMudar: (m?: Mensagem) => void }) {
  const [lista, setLista] = useState<EspecialistaEmEdicao[] | null>(null);
  const [agentes, setAgentes] = useState<AgenteNaLista[]>([]);
  const [funis, setFunis] = useState<Funil[]>([]);
  const [nomeNovo, setNomeNovo] = useState("");
  // Mudanças na lista que ainda não foram salvas: criar um agente recarrega a lista do servidor.
  const [mudou, setMudou] = useState(false);
  const carregar = useCallback(async () => {
    const [e, a, f] = await Promise.all([
      pedir<{ especialistas: EspecialistaDoCanal[] }>("GET", `/canais/${canal.id}/especialistas`),
      listarAgentes(),
      pedir<{ funis: Funil[] }>("GET", "/vendas/funis"),
    ]);
    setLista((e.dados?.especialistas ?? []).map(paraEdicao));
    setAgentes((a.dados ?? []).filter((x) => x.papel === "atendimento" && x.situacao !== "desligado"));
    setFunis(f.dados?.funis ?? []);
    setMudou(false);
  }, [canal.id]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  if (!lista) return null;

  const nomeDo = (id: string) => agentes.find((a) => a.id === id)?.nome ?? "Agente";
  const livres = agentes.filter((a) => a.id !== canal.agenteId && !lista.some((e) => e.agenteId === a.id));
  const mudar = (i: number, m: Partial<EspecialistaEmEdicao>) => {
    setMudou(true);
    setLista((l) => (l ? l.map((e, j) => (j === i ? { ...e, ...m } : e)) : l));
  };

  async function salvar() {
    if (!lista) return;
    const lidos = lerEspecialistas(lista, nomeDo);
    if ("erro" in lidos) return aoMudar({ tipo: "erro", texto: lidos.erro });
    const r = await pedir("POST", `/canais/${canal.id}/especialistas`, {
      especialistas: lidos.especialistas,
    });
    aoMudar(
      r.ok
        ? { tipo: "ok", texto: "Especialistas do canal salvos." }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    if (r.ok) void carregar();
  }

  async function criar(modelo: "negociacao" | "em_branco") {
    if (mudou) return aoMudar({ tipo: "erro", texto: "Salve antes as mudanças dos especialistas." });
    const r = await pedir("POST", `/canais/${canal.id}/especialistas/novo`, {
      modelo,
      ...(modelo === "em_branco" ? { nome: nomeNovo.trim() } : {}),
    });
    aoMudar(
      r.ok
        ? {
            tipo: "ok",
            texto:
              modelo === "negociacao"
                ? "Agente Negociação no canal. Escolha o modelo de IA e ligue o agente em Agentes."
                : "Especialista criado. Escreva as instruções dele, escolha o modelo de IA e ligue em Agentes.",
          }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    if (r.ok) {
      setNomeNovo("");
      void carregar();
    }
  }

  return (
    <section className="grid gap-3 rounded-md border border-linha p-3" aria-label="Agentes especialistas">
      <div className="grid gap-1">
        <h3 className="font-medium">Agentes especialistas</h3>
        <p className="text-texto-2">
          O agente geral passa a conversa ao especialista quando o assunto é dele ou o negócio do cliente
          chega a uma etapa dele. Sem desconto máximo, todo desconto pede aprovação a uma pessoa.
        </p>
      </div>
      {!canal.agenteId && <p className="text-texto-2">Escolha antes o agente geral do canal.</p>}
      {lista.length === 0 && canal.agenteId && (
        <p className="text-texto-2">Nenhum especialista neste canal.</p>
      )}
      {lista.map((e, i) => (
        <CamposDoEspecialista
          key={e.agenteId}
          e={e}
          nome={nomeDo(e.agenteId)}
          funis={funis}
          mudar={(m) => mudar(i, m)}
          tirar={() => {
            setMudou(true);
            setLista((l) => (l ? l.filter((_, j) => j !== i) : l));
          }}
          rotuloDeTirar="Tirar do canal"
        />
      ))}
      {canal.agenteId && lista.length < MAXIMO_DE_ESPECIALISTAS && (
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="pequeno" variant="contorno" onClick={() => void criar("negociacao")}>
              Adicionar o agente Negociação
            </Button>
            {livres.length > 0 && (
              <select
                aria-label="Adicionar um agente que já existe"
                className="h-9 rounded-md border border-linha bg-cartao px-2"
                value=""
                onChange={(ev) => {
                  const agenteId = ev.target.value;
                  if (!agenteId) return;
                  setMudou(true);
                  setLista((l) =>
                    l ? [...l, { agenteId, assuntos: "", etapas: [], desconto: "", minimo: "" }] : l,
                  );
                }}
              >
                <option value="">Adicionar um agente que já existe...</option>
                {livres.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nome}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-label="Nome do novo especialista"
              className="h-9 min-w-0 flex-1 rounded-md border border-linha bg-cartao px-3"
              placeholder="Novo especialista, ex.: Suporte técnico"
              maxLength={80}
              value={nomeNovo}
              onChange={(ev) => setNomeNovo(ev.target.value)}
            />
            <Button
              type="button"
              size="pequeno"
              variant="contorno"
              disabled={!nomeNovo.trim()}
              onClick={() => void criar("em_branco")}
            >
              <Plus />
              Criar especialista
            </Button>
          </div>
        </div>
      )}
      {mudou && <p className="text-alerta-texto">Há mudanças não salvas nos especialistas.</p>}
      <Button type="button" className="justify-self-start" onClick={() => void salvar()}>
        Salvar especialistas
      </Button>
    </section>
  );
}

/** Os domínios escritos um por linha (ou por vírgula), como o balão guarda: https e sem barra no fim. */
function lerDominios(texto: string): string[] {
  return [
    ...new Set(
      texto
        .split(/[\s,]+/)
        .map((d) => d.trim().toLowerCase().replace(/\/+$/, ""))
        .filter((d) => d.length > 0)
        .map((d) => (d.startsWith("http") ? d : `https://${d}`)),
    ),
  ].slice(0, 10);
}

/**
 * O balão do site (M8-07, decisão 0057): a linha de código para colar no site, os domínios onde ele abre, a
 * aparência, o link da política de privacidade e o WhatsApp para continuar.
 */
function BalaoDoSite({
  canal,
  whatsapps,
  aoMudar,
}: {
  canal: Canal;
  whatsapps: Canal[];
  aoMudar: (m?: Mensagem) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [dominios, setDominios] = useState((canal.dominios ?? []).join("\n"));
  const [cor, setCor] = useState(canal.cor ?? "#4f46e5");
  const [posicao, setPosicao] = useState<"direita" | "esquerda">(canal.posicao ?? "direita");
  const [boasVindas, setBoasVindas] = useState(canal.boasVindas ?? "");
  const [politica, setPolitica] = useState(canal.politicaUrl ?? "");
  const [whatsapp, setWhatsapp] = useState(canal.whatsappCanalId ?? "");
  const [mostrarCentral, setMostrarCentral] = useState(canal.mostrarCentral ?? false);
  const nomes = canal.nomesNoBalao ?? NOMES_NO_BALAO_PADRAO;
  const [titulo, setTitulo] = useState(nomes.titulo ?? "");
  const [nomeDoAgente, setNomeDoAgente] = useState(nomes.agente ?? "");
  const [equipe, setEquipe] = useState<NomesNoBalao["equipe"]>(nomes.equipe);
  const [equipeFixo, setEquipeFixo] = useState(nomes.equipeFixo ?? "");
  const [automaticas, setAutomaticas] = useState(nomes.automaticas ?? "");
  const [marcaDeIa, setMarcaDeIa] = useState(nomes.marcaDeIa);
  const [textoDaMarca, setTextoDaMarca] = useState(nomes.textoDaMarca);
  const linha = `<script src="${window.location.origin}/balao.js" data-canal="${canal.chavePublica ?? ""}" async></script>`;

  async function salvar() {
    const r = await pedir("POST", `/canais/${canal.id}`, {
      dominios: lerDominios(dominios),
      cor,
      posicao,
      ...(boasVindas.trim() ? { boasVindas: boasVindas.trim() } : {}),
      ...(politica.trim() ? { politicaUrl: politica.trim() } : {}),
      whatsappCanalId: whatsapp || null,
      mostrarCentral,
      nomesNoBalao: {
        agente: nomeDoAgente.trim() || null,
        equipe,
        equipeFixo: equipe === "fixo" ? equipeFixo.trim() || null : null,
        automaticas: automaticas.trim() || null,
        marcaDeIa,
        textoDaMarca: textoDaMarca.trim() || NOMES_NO_BALAO_PADRAO.textoDaMarca,
        titulo: titulo.trim() || null,
      },
    });
    aoMudar(r.ok ? { tipo: "ok", texto: "Balão salvo." } : { tipo: "erro", texto: r.mensagem ?? "" });
  }
  async function trocarChave() {
    if (
      !confirm("Trocar a chave? A linha de código que está no site para de funcionar até você colar a nova.")
    )
      return;
    const r = await pedir("POST", `/canais/${canal.id}/chave`);
    aoMudar(
      r.ok
        ? { tipo: "ok", texto: "Chave trocada. Cole a linha nova no site." }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
  }

  return (
    <div className="grid gap-3 border-t border-linha pt-3 text-sm">
      <div className="grid gap-1.5">
        <span className="font-medium">Linha de código para colar no site, antes do fim do body</span>
        <code className="block overflow-x-auto rounded-md bg-fundo p-2 text-xs" data-linha-do-balao="">
          {canal.chavePublica
            ? linha
            : "Este balão ainda não tem chave: toque em Trocar a chave para gerar a linha."}
        </code>
        <div className="flex flex-wrap gap-2">
          <BotaoDeCopiar texto={linha} disabled={!canal.chavePublica} />
          <Button size="pequeno" variant="fantasma" onClick={() => void trocarChave()}>
            Trocar a chave
          </Button>
          <Button size="pequeno" variant="fantasma" onClick={() => setAberto(!aberto)}>
            {aberto ? "Fechar" : "Configurar o balão"}
          </Button>
        </div>
      </div>
      {aberto && (
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void salvar();
          }}
        >
          <label className="grid gap-1.5">
            <span className="font-medium">Sites onde o balão pode abrir (um por linha, até 10)</span>
            <textarea
              className="rounded-md border border-linha bg-cartao p-2"
              rows={3}
              placeholder="https://www.minhaloja.com.br"
              value={dominios}
              onChange={(e) => setDominios(e.target.value)}
            />
            <span className="text-xs text-texto-2">
              Escreva o endereço exato, com o subdomínio (www é diferente de sem www). Em outro site, o balão
              não abre.
            </span>
          </label>
          <Campo
            rotulo="Link da política de privacidade da empresa (obrigatório)"
            id={`politica-${canal.id}`}
            type="url"
            placeholder="https://www.minhaloja.com.br/privacidade"
            value={politica}
            onChange={(e) => setPolitica(e.target.value)}
          />
          <label className="grid gap-1.5">
            <span className="font-medium">Mensagem de boas-vindas</span>
            <textarea
              className="rounded-md border border-linha bg-cartao p-2"
              rows={2}
              maxLength={500}
              value={boasVindas}
              onChange={(e) => setBoasVindas(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap items-end gap-4">
            <label className="grid gap-1.5">
              <span className="font-medium">Cor</span>
              <input
                type="color"
                className="h-10 w-16 rounded-md border border-linha bg-cartao"
                value={cor}
                onChange={(e) => setCor(e.target.value)}
              />
            </label>
            <label className="grid gap-1.5">
              <span className="font-medium">Posição</span>
              <select
                className="h-10 rounded-md border border-linha bg-cartao px-3"
                value={posicao}
                onChange={(e) => setPosicao(e.target.value as "direita" | "esquerda")}
              >
                <option value="direita">Direita</option>
                <option value="esquerda">Esquerda</option>
              </select>
            </label>
          </div>
          <label className="grid gap-1.5">
            <span className="font-medium">Continuar no WhatsApp</span>
            <select
              className="h-10 rounded-md border border-linha bg-cartao px-3"
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
            >
              <option value="">Não mostrar</option>
              {whatsapps.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.nome}
                  {w.identificador ? ` (${numeroParaLer(w.identificador)})` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={mostrarCentral}
              onChange={(e) => setMostrarCentral(e.target.checked)}
            />
            <span>
              <span className="font-medium">Mostrar a busca da central de ajuda antes da conversa</span>
              <span className="block text-xs text-texto-2">
                Só aparece com a central no ar (Atendimento › Central de ajuda). Os artigos abrem numa aba
                nova.
              </span>
            </span>
          </label>
          <fieldset className="grid gap-3 rounded-md border border-linha p-3">
            <legend className="px-1 font-medium">Nomes que o visitante vê</legend>
            <Campo
              rotulo="Título do balão (vazio: o nome do canal)"
              id={`titulo-${canal.id}`}
              maxLength={60}
              placeholder="Fale com a loja"
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
            />
            <Campo
              rotulo="Nome do agente (vazio: o nome do agente)"
              id={`nome-do-agente-${canal.id}`}
              maxLength={60}
              value={nomeDoAgente}
              onChange={(e) => setNomeDoAgente(e.target.value)}
            />
            <label className="grid gap-1.5">
              <span className="font-medium">Mensagens da equipe</span>
              <select
                className="h-10 rounded-md border border-linha bg-cartao px-3"
                value={equipe}
                onChange={(e) => setEquipe(e.target.value as NomesNoBalao["equipe"])}
              >
                <option value="primeiro_nome">Primeiro nome de quem respondeu</option>
                <option value="primeiro_nome_e_empresa">Primeiro nome e a empresa</option>
                <option value="fixo">Um nome fixo</option>
              </select>
            </label>
            {equipe === "fixo" && (
              <Campo
                rotulo="Nome fixo da equipe"
                id={`equipe-fixo-${canal.id}`}
                maxLength={60}
                placeholder="Equipe da loja"
                value={equipeFixo}
                onChange={(e) => setEquipeFixo(e.target.value)}
              />
            )}
            <Campo
              rotulo="Nome das mensagens automáticas (vazio: o nome do canal)"
              id={`automaticas-${canal.id}`}
              maxLength={60}
              value={automaticas}
              onChange={(e) => setAutomaticas(e.target.value)}
            />
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={marcaDeIa} onChange={(e) => setMarcaDeIa(e.target.checked)} />
              <span className="font-medium">Mostrar marca de IA nas mensagens do agente</span>
            </label>
            {marcaDeIa && (
              <Campo
                rotulo="Texto da marca de IA"
                id={`marca-${canal.id}`}
                maxLength={40}
                value={textoDaMarca}
                onChange={(e) => setTextoDaMarca(e.target.value)}
              />
            )}
            <span className="text-xs text-texto-2">
              Em alguns países, a lei exige avisar o visitante de que ele fala com uma IA. Desligar a marca é
              responsabilidade do administrador.
            </span>
          </fieldset>
          <div>
            <Button type="submit" size="pequeno">
              Salvar o balão
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

/**
 * A assinatura das mensagens no WhatsApp (decisão 0065): o WhatsApp não mostra quem escreveu cada mensagem, então a
 * empresa pode pôr o nome em negrito no começo do texto. Sem nada escolhido, as mensagens saem como antes.
 */
/** M12-14: como o agente responde (áudio quando o cliente mandar áudio, ou sempre texto) e o idioma padrão. */
function RespostasEmAudio({ canal, aoMudar }: { canal: Canal; aoMudar: (m?: Mensagem) => void }) {
  const [respostas, setRespostas] = useState(canal.respostasDoAgente ?? "audio_quando_o_cliente_mandar");
  const [idioma, setIdioma] = useState(canal.idiomaPadrao ?? "pt");
  const [naLingua, setNaLingua] = useState(canal.responderNoIdiomaDoCliente ?? true);

  async function salvar() {
    const r = await pedir("POST", `/canais/${canal.id}`, {
      ...(canal.provedor === "evolution" ? { respostasDoAgente: respostas } : {}),
      idiomaPadrao: idioma,
      responderNoIdiomaDoCliente: naLingua,
    });
    aoMudar(
      r.ok ? { tipo: "ok", texto: "Respostas do agente salvas." } : { tipo: "erro", texto: r.mensagem ?? "" },
    );
  }

  return (
    <form
      className="grid gap-3 border-t border-linha pt-3 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        void salvar();
      }}
    >
      <span className="font-medium">Respostas do agente</span>
      {canal.provedor === "evolution" && (
        <label className="grid gap-1.5">
          <span>Quando responder em áudio</span>
          <select
            className="h-10 rounded-md border border-linha bg-cartao px-3"
            value={respostas}
            onChange={(e) => setRespostas(e.target.value as typeof respostas)}
          >
            <option value="audio_quando_o_cliente_mandar">Em áudio quando o cliente mandar áudio</option>
            <option value="sempre_texto">Sempre por escrito</option>
          </select>
          <span className="text-xs text-texto-2">
            Respostas longas, e links, valores, listas e códigos, vão também por escrito.
          </span>
        </label>
      )}
      <label className="grid gap-1.5">
        <span>Idioma padrão</span>
        <select
          className="h-10 rounded-md border border-linha bg-cartao px-3"
          value={idioma}
          onChange={(e) => setIdioma(e.target.value as typeof idioma)}
        >
          <option value="pt">Português</option>
          <option value="en">Inglês</option>
        </select>
        <span className="text-xs text-texto-2">
          Vale quando não dá para saber o idioma do cliente pelas mensagens dele.
        </span>
      </label>
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          className="mt-1"
          checked={naLingua}
          onChange={(e) => setNaLingua(e.target.checked)}
        />
        <span className="grid gap-0.5">
          <span>Responder no idioma do cliente</span>
          <span className="text-xs text-texto-2">
            O agente responde na língua em que o cliente escreveu, e a equipe vê a tradução em português.
            Desligado, as respostas saem sempre em português.
          </span>
        </span>
      </label>
      <div>
        <Button type="submit" size="pequeno">
          Salvar as respostas
        </Button>
      </div>
    </form>
  );
}

function AssinaturaDoWhatsapp({ canal, aoMudar }: { canal: Canal; aoMudar: (m?: Mensagem) => void }) {
  const inicial = canal.assinaturaNoWhatsapp ?? ASSINATURA_NO_WHATSAPP_PADRAO;
  const [aberto, setAberto] = useState(false);
  const [nomeDoAgente, setNomeDoAgente] = useState(inicial.nomeDoAgente ?? "");
  const [assinarAgente, setAssinarAgente] = useState(inicial.assinarAgente);
  const [marcaDeIa, setMarcaDeIa] = useState(inicial.marcaDeIa);
  const [textoDaMarca, setTextoDaMarca] = useState(inicial.textoDaMarca);
  const [equipe, setEquipe] = useState<AssinaturaNoWhatsapp["equipe"]>(inicial.equipe);
  const [equipeFixo, setEquipeFixo] = useState(inicial.equipeFixo ?? "");
  const [automaticas, setAutomaticas] = useState(inicial.automaticas ?? "");
  const [emojiDoAgente, setEmojiDoAgente] = useState(inicial.emojiDoAgente ?? "");
  const [emojiDaEquipe, setEmojiDaEquipe] = useState(inicial.emojiDaEquipe ?? "");
  const [emojiDasAutomaticas, setEmojiDasAutomaticas] = useState(inicial.emojiDasAutomaticas ?? "");

  async function salvar() {
    const r = await pedir("POST", `/canais/${canal.id}`, {
      assinaturaNoWhatsapp: {
        nomeDoAgente: nomeDoAgente.trim() || null,
        assinarAgente,
        marcaDeIa,
        textoDaMarca: textoDaMarca.trim() || ASSINATURA_NO_WHATSAPP_PADRAO.textoDaMarca,
        equipe,
        equipeFixo: equipe === "fixo" ? equipeFixo.trim() || null : null,
        automaticas: automaticas.trim() || null,
        emojiDoAgente: emojiDoAgente.trim() || null,
        emojiDaEquipe: emojiDaEquipe.trim() || null,
        emojiDasAutomaticas: emojiDasAutomaticas.trim() || null,
      },
    });
    aoMudar(r.ok ? { tipo: "ok", texto: "Assinatura salva." } : { tipo: "erro", texto: r.mensagem ?? "" });
  }

  return (
    <div className="grid gap-3 border-t border-linha pt-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">Assinatura nas mensagens</span>
        <Button size="pequeno" variant="fantasma" onClick={() => setAberto(!aberto)}>
          {aberto ? "Fechar" : "Configurar a assinatura"}
        </Button>
      </div>
      {aberto && (
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void salvar();
          }}
        >
          <span className="text-xs text-texto-2">
            O WhatsApp não mostra quem escreveu cada mensagem: todas saem deste número. A assinatura põe o
            nome em negrito no começo do texto, só nas conversas com clientes. Sem assinatura, as mensagens
            saem como foram escritas.
          </span>
          <Campo
            rotulo="Nome do agente (vazio: o nome do agente)"
            id={`assinatura-agente-${canal.id}`}
            maxLength={60}
            value={nomeDoAgente}
            onChange={(e) => setNomeDoAgente(e.target.value)}
          />
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={assinarAgente}
              onChange={(e) => setAssinarAgente(e.target.checked)}
            />
            <span className="font-medium">Assinar as mensagens do agente</span>
          </label>
          {assinarAgente && (
            <>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={marcaDeIa} onChange={(e) => setMarcaDeIa(e.target.checked)} />
                <span className="font-medium">Mostrar marca de IA na assinatura do agente</span>
              </label>
              {marcaDeIa && (
                <Campo
                  rotulo="Texto da marca de IA"
                  id={`assinatura-marca-${canal.id}`}
                  maxLength={40}
                  value={textoDaMarca}
                  onChange={(e) => setTextoDaMarca(e.target.value)}
                />
              )}
              <span className="text-xs text-texto-2">
                Em alguns países, a lei exige avisar o cliente de que ele fala com uma IA. Desligar a marca é
                responsabilidade do administrador.
              </span>
            </>
          )}
          <label className="grid gap-1.5">
            <span className="font-medium">Assinatura da equipe</span>
            <select
              className="h-10 rounded-md border border-linha bg-cartao px-3"
              value={equipe}
              onChange={(e) => setEquipe(e.target.value as AssinaturaNoWhatsapp["equipe"])}
            >
              <option value="nenhuma">Sem assinatura</option>
              <option value="primeiro_nome">Primeiro nome de quem respondeu</option>
              <option value="primeiro_nome_e_empresa">Primeiro nome e a empresa</option>
              <option value="fixo">Um nome fixo</option>
            </select>
          </label>
          {equipe === "fixo" && (
            <Campo
              rotulo="Nome fixo da equipe"
              id={`assinatura-fixo-${canal.id}`}
              maxLength={60}
              value={equipeFixo}
              onChange={(e) => setEquipeFixo(e.target.value)}
            />
          )}
          <Campo
            rotulo="Nome nas mensagens automáticas (vazio: sem assinatura)"
            id={`assinatura-automaticas-${canal.id}`}
            maxLength={60}
            value={automaticas}
            onChange={(e) => setAutomaticas(e.target.value)}
          />
          <div className="grid gap-2">
            <span className="font-medium">Emoji antes do nome (opcional)</span>
            <span className="text-xs text-texto-2">
              O WhatsApp não aceita cor no texto. Um emoji antes do nome ajuda a ver quem escreveu, por
              exemplo 🤖 para o agente e 👤 para a equipe. Vazio: sem emoji.
            </span>
            <div className="flex flex-wrap gap-3">
              <Campo
                rotulo="Agente"
                id={`emoji-agente-${canal.id}`}
                className="w-20"
                maxLength={8}
                placeholder="🤖"
                value={emojiDoAgente}
                onChange={(e) => setEmojiDoAgente(e.target.value)}
              />
              <Campo
                rotulo="Equipe"
                id={`emoji-equipe-${canal.id}`}
                className="w-20"
                maxLength={8}
                placeholder="👤"
                value={emojiDaEquipe}
                onChange={(e) => setEmojiDaEquipe(e.target.value)}
              />
              <Campo
                rotulo="Automáticas"
                id={`emoji-automaticas-${canal.id}`}
                className="w-20"
                maxLength={8}
                placeholder="🔔"
                value={emojiDasAutomaticas}
                onChange={(e) => setEmojiDasAutomaticas(e.target.value)}
              />
            </div>
          </div>
          <div>
            <Button type="submit" size="pequeno">
              Salvar a assinatura
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

/**
 * Venda sem humano (M9-11, decisão 0083): com ela ligada, o agente do canal envia a proposta, dá desconto até o limite
 * dele e marca o negócio como perdido, sem uma pessoa a cada passo, até o valor máximo por negócio.
 */
/**
 * O canal de suporte (M11-04): toda conversa do canal vira chamado, com a categoria e a fila escolhidas. A conversa
 * atendida pelo agente só vira chamado quando o agente passa para uma pessoa, já com o resumo dele.
 */
function SuporteDoCanal({ canal, aoMudar }: { canal: Canal; aoMudar: (m?: Mensagem) => void }) {
  const atual = canal.chamados ?? null;
  const [aberto, setAberto] = useState(false);
  const [ligado, setLigado] = useState(atual !== null);
  const [categoriaId, setCategoriaId] = useState(atual?.categoriaId ?? "");
  const [filaId, setFilaId] = useState(atual?.filaId ?? "");
  const [categorias, setCategorias] = useState<{ id: string; nome: string; paiId: string | null }[]>([]);
  const [filas, setFilas] = useState<{ id: string; nome: string }[]>([]);

  useEffect(() => {
    if (!aberto) return;
    void pedir<{ categorias: { id: string; nome: string; paiId: string | null }[] }>(
      "GET",
      "/atendimento/categorias?ativas=true",
    ).then((r) => setCategorias(r.dados?.categorias ?? []));
    void pedir<{ filas: { id: string; nome: string }[] }>("GET", "/atendimento/filas").then((r) =>
      setFilas(r.dados?.filas ?? []),
    );
  }, [aberto]);
  const nomeDaCategoria = (c: { nome: string; paiId: string | null }) => {
    const pai = c.paiId ? categorias.find((x) => x.id === c.paiId) : null;
    return pai ? `${pai.nome} > ${c.nome}` : c.nome;
  };

  async function salvar() {
    const r = await pedir("POST", `/canais/${canal.id}`, {
      chamados: ligado ? { categoriaId: categoriaId || null, filaId: filaId || null } : null,
    });
    aoMudar(
      r.ok
        ? { tipo: "ok", texto: ligado ? "Canal de suporte salvo." : "O canal deixou de abrir chamados." }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
  }

  return (
    <div className="grid gap-3 border-t border-linha pt-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <span className="font-medium">Canal de suporte</span>
          <span className="text-texto-2">{atual ? " · toda conversa vira chamado" : " · desligado"}</span>
        </span>
        <Button size="pequeno" variant="fantasma" onClick={() => setAberto(!aberto)}>
          {aberto ? "Fechar" : "Configurar o suporte"}
        </Button>
      </div>
      {aberto && (
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void salvar();
          }}
        >
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={ligado}
              onChange={(e) => setLigado(e.target.checked)}
            />
            <span>
              Toda conversa nova vira chamado
              <span className="block text-xs text-texto-2">
                A conversa atendida por pessoas vira chamado na primeira mensagem do cliente. Com o agente
                atendendo, o chamado nasce quando ele passa a conversa para uma pessoa, com o resumo dele. O
                que o cliente e a equipe escrevem na conversa entra no chamado.
              </span>
            </span>
          </label>
          {ligado && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1">
                <label htmlFor={`suporte-categoria-${canal.id}`} className="font-medium">
                  Categoria dos chamados
                </label>
                <select
                  id={`suporte-categoria-${canal.id}`}
                  className="h-9 rounded-md border border-linha bg-fundo px-2"
                  value={categoriaId}
                  onChange={(e) => setCategoriaId(e.target.value)}
                >
                  <option value="">Sem categoria</option>
                  {categorias.map((c) => (
                    <option key={c.id} value={c.id}>
                      {nomeDaCategoria(c)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-1">
                <label htmlFor={`suporte-fila-${canal.id}`} className="font-medium">
                  Fila dos chamados
                </label>
                <select
                  id={`suporte-fila-${canal.id}`}
                  className="h-9 rounded-md border border-linha bg-fundo px-2"
                  value={filaId}
                  onChange={(e) => setFilaId(e.target.value)}
                >
                  <option value="">A da categoria (ou a padrão)</option>
                  {filas.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.nome}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
          <div>
            <Button type="submit" size="pequeno">
              Salvar
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

function VendaSemHumanoDoCanal({ canal, aoMudar }: { canal: Canal; aoMudar: (m?: Mensagem) => void }) {
  const atual = canal.vendaSemHumano ?? null;
  const pessoas = usePessoas();
  const [aberto, setAberto] = useState(false);
  const [ligada, setLigada] = useState(atual !== null);
  const [valor, setValor] = useState(atual ? String(atual.valorMaximoCentavos / 100).replace(".", ",") : "");
  const [condicoes, setCondicoes] = useState(atual?.condicoes ?? "");
  const [para, setPara] = useState<string[]>(atual?.quemRecebeOResumo ?? []);
  const sozinho = canal.modo === "sozinho";

  async function salvar() {
    // Em reais, como se escreve no Brasil: "6.000", "1.500,50" ou "1500,5" (o ponto só separa milhares).
    const reais = Number(
      valor
        .trim()
        .replace(/\.(?=\d{3}(\D|$))/g, "")
        .replace(",", "."),
    );
    if (ligada && !(reais >= 1))
      return aoMudar({ tipo: "erro", texto: "Informe o valor máximo por negócio, em reais." });
    const r = await pedir("POST", `/canais/${canal.id}`, {
      vendaSemHumano: ligada
        ? {
            valorMaximoCentavos: Math.round(reais * 100),
            condicoes: condicoes.trim(),
            quemRecebeOResumo: para,
          }
        : null,
    });
    aoMudar(
      r.ok
        ? { tipo: "ok", texto: ligada ? "Venda sem humano ligada." : "Venda sem humano desligada." }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
  }

  return (
    <div className="grid gap-3 border-t border-linha pt-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <span className="font-medium">Venda sem humano</span>
          {" · "}
          {atual
            ? `ligada, até ${(atual.valorMaximoCentavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} por negócio`
            : "desligada"}
        </span>
        <Button size="pequeno" variant="fantasma" onClick={() => setAberto(!aberto)}>
          {aberto ? "Fechar" : "Configurar a venda sem humano"}
        </Button>
      </div>
      {aberto && (
        <form
          className="grid gap-3"
          aria-label="Venda sem humano"
          onSubmit={(e) => {
            e.preventDefault();
            void salvar();
          }}
        >
          <span className="text-xs text-texto-2">
            Com ela ligada, o agente manda a proposta pela conversa, dá desconto até o limite dele e marca o
            negócio como perdido, sem uma pessoa conferir antes. Acima do valor máximo, a venda volta para uma
            pessoa. O cliente sempre pode pedir para falar com alguém. O pagamento continua com a equipe.
          </span>
          {!sozinho && (
            <p className="flex items-center gap-2 text-perigo">
              <TriangleAlert className="size-4 shrink-0" />
              Para ligar, o agente do canal precisa estar respondendo sozinho (em Configurar o agente).
            </p>
          )}
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={ligada}
              disabled={!sozinho && !atual}
              onChange={(e) => setLigada(e.target.checked)}
            />
            Ligar a venda sem humano neste canal
          </label>
          {ligada && (
            <>
              <Campo
                rotulo="Valor máximo por negócio (R$)"
                id={`vsh-valor-${canal.id}`}
                inputMode="decimal"
                value={valor}
                onChange={(e) => setValor(e.target.value)}
              />
              <div className="grid gap-1">
                <label htmlFor={`vsh-condicoes-${canal.id}`} className="font-medium">
                  Condições que vão em toda proposta do agente (opcional)
                </label>
                <textarea
                  id={`vsh-condicoes-${canal.id}`}
                  className="min-h-16 rounded-md border border-linha bg-fundo p-2"
                  maxLength={2000}
                  placeholder="Ex.: Pagamento por Pix em até 3 dias após o aceite."
                  value={condicoes}
                  onChange={(e) => setCondicoes(e.target.value)}
                />
                <span className="text-xs text-texto-2">
                  O agente não escreve condições: o que não está aqui nem no catálogo vai para uma pessoa.
                </span>
              </div>
              <fieldset className="grid gap-1">
                <legend className="font-medium">Quem recebe o resumo diário (até 5)</legend>
                <span className="text-xs text-texto-2">
                  Às 8h, um aviso com os negócios ganhos e perdidos, as propostas e os descontos do dia
                  anterior. Sem ninguém marcado, vai para o responsável pelo agente do canal.
                </span>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {pessoas.map((p) => (
                    <label key={p.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={para.includes(p.id)}
                        disabled={!para.includes(p.id) && para.length >= 5}
                        onChange={(e) =>
                          setPara(e.target.checked ? [...para, p.id] : para.filter((x) => x !== p.id))
                        }
                      />
                      {p.nome}
                    </label>
                  ))}
                </div>
              </fieldset>
            </>
          )}
          <div>
            <Button type="submit" size="pequeno">
              Salvar a venda sem humano
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

function CartaoDoCanal({
  canal,
  equipes,
  whatsapps,
  aoMudar,
}: {
  canal: Canal;
  equipes: string[];
  whatsapps: Canal[];
  aoMudar: (m?: Mensagem) => void;
}) {
  const [lendo, setLendo] = useState(canal.situacao === "esperando_conexao");
  const [editando, setEditando] = useState(false);
  const [nome, setNome] = useState(canal.nome);
  const [area, setArea] = useState<string | null>(canal.area);
  const [finalidade, setFinalidade] = useState<FinalidadeDoCanal>(canal.finalidade ?? "clientes");
  const conectou = useCallback(() => {
    setLendo(false);
    aoMudar({ tipo: "ok", texto: `"${canal.nome}" conectado.` });
  }, [aoMudar, canal.nome]);
  const caiu = canal.situacao === "desconectado";

  async function salvar() {
    if (
      canal.finalidade !== "clientes" &&
      finalidade === "clientes" &&
      !confirm(
        "Deixar de usar este número para a equipe? Quem vinculou o WhatsApp nele precisa vincular de novo.",
      )
    )
      return;
    const r = await pedir("POST", `/canais/${canal.id}`, {
      nome,
      area,
      ...(canal.provedor === "evolution" ? { finalidade } : {}),
    });
    if (!r.ok) return aoMudar({ tipo: "erro", texto: r.mensagem ?? "" });
    setEditando(false);
    aoMudar({ tipo: "ok", texto: "Canal salvo." });
  }
  async function desconectar() {
    if (
      !confirm(`Desconectar o número do canal "${canal.nome}"? As mensagens dos clientes deixam de chegar.`)
    )
      return;
    const r = await pedir("POST", `/canais/${canal.id}/desconectar`);
    aoMudar(r.ok ? { tipo: "ok", texto: "Número desconectado." } : { tipo: "erro", texto: r.mensagem ?? "" });
  }
  async function apagar() {
    if (!confirm(`Apagar o canal "${canal.nome}"?`)) return;
    const r = await pedir("DELETE", `/canais/${canal.id}`);
    aoMudar(r.ok ? { tipo: "ok", texto: "Canal apagado." } : { tipo: "erro", texto: r.mensagem ?? "" });
  }

  return (
    <Card className={cn("gap-3", caiu && "border-perigo/50")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="grid gap-1">
          <CardTitulo className="flex items-center gap-2">
            {canal.provedor === "site" ? <Globe className="size-4" /> : <MessageCircle className="size-4" />}
            {canal.nome}
          </CardTitulo>
          <CardDescricao>
            <span
              className={cn(caiu && "font-medium text-perigo", canal.situacao === "conectado" && "text-ok")}
            >
              {NOMES_DAS_SITUACOES[canal.situacao]}
            </span>
            {canal.identificador ? ` · ${numeroParaLer(canal.identificador)}` : ""}
            {` · ${canal.area ? `equipe ${canal.area}` : "todos os funcionários"}`}
            {canal.finalidade && canal.finalidade !== "clientes"
              ? ` · ${NOMES_DAS_FINALIDADES[canal.finalidade]}`
              : ""}
          </CardDescricao>
        </div>
        <div className="flex flex-wrap gap-2">
          {canal.provedor === "evolution" && canal.situacao !== "conectado" && !lendo && (
            <Button size="pequeno" onClick={() => setLendo(true)}>
              Ler o QR code
            </Button>
          )}
          <Button size="pequeno" variant="contorno" onClick={() => setEditando(!editando)}>
            Editar
          </Button>
          {canal.provedor === "evolution" && canal.situacao === "conectado" && (
            <Button size="pequeno" variant="fantasma" onClick={() => void desconectar()}>
              Desconectar
            </Button>
          )}
          <Button size="pequeno" variant="fantasma" onClick={() => void apagar()}>
            Apagar
          </Button>
        </div>
      </div>
      {caiu && (
        <p className="flex items-center gap-2 text-sm text-perigo">
          <TriangleAlert className="size-4 shrink-0" />
          As mensagens dos clientes não estão chegando. Leia o QR code de novo.
        </p>
      )}
      {editando && (
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void salvar();
          }}
        >
          <Campo
            rotulo="Nome do canal"
            id={`nome-${canal.id}`}
            value={nome}
            onChange={(e) => setNome(e.target.value)}
          />
          <EscolherEquipe id={`equipe-${canal.id}`} valor={area} aoMudar={setArea} equipes={equipes} />
          {canal.provedor === "evolution" && (
            <div className="grid gap-1 text-sm">
              <label htmlFor={`finalidade-${canal.id}`} className="font-medium">
                Para que serve este número
              </label>
              <select
                id={`finalidade-${canal.id}`}
                className="h-9 rounded-md border border-linha bg-fundo px-2"
                value={finalidade}
                onChange={(e) => setFinalidade(e.target.value as FinalidadeDoCanal)}
              >
                {FINALIDADES_DO_CANAL.map((f) => (
                  <option key={f} value={f}>
                    {NOMES_DAS_FINALIDADES[f]}
                  </option>
                ))}
              </select>
              <span className="text-xs text-texto-2">
                Equipe: os funcionários vinculam o próprio WhatsApp em Meu perfil e recebem por aqui os
                avisos, as aprovações e a conversa com o coordenador. Só um número da empresa pode ser da
                equipe. Para não misturar, prefira um número só para a equipe.
              </span>
            </div>
          )}
          <div>
            <Button type="submit" size="pequeno">
              Salvar
            </Button>
          </div>
        </form>
      )}
      {lendo && canal.provedor === "evolution" && <LerQr canal={canal} aoConectar={conectou} />}
      {canal.provedor === "site" && <BalaoDoSite canal={canal} whatsapps={whatsapps} aoMudar={aoMudar} />}
      {canal.provedor === "evolution" && <AssinaturaDoWhatsapp canal={canal} aoMudar={aoMudar} />}
      {canal.provedor === "evolution" && canal.finalidade !== "equipe" && (
        <RespostasEmAudio
          key={`respostas-${canal.respostasDoAgente}-${canal.idiomaPadrao}-${canal.responderNoIdiomaDoCliente}`}
          canal={canal}
          aoMudar={aoMudar}
        />
      )}
      <AgenteDoCanal canal={canal} aoMudar={aoMudar} />
      {/* As chaves levam o nome do bloco: com as duas configurações desligadas, as duas seriam "null", e a chave repetida
          fazia o React repetir o bloco do suporte a cada vez que a tela recarregava. */}
      {canal.finalidade !== "equipe" && (
        <SuporteDoCanal
          key={`suporte-${JSON.stringify(canal.chamados ?? null)}`}
          canal={canal}
          aoMudar={aoMudar}
        />
      )}
      {canal.agenteId && canal.finalidade !== "equipe" && (
        <VendaSemHumanoDoCanal
          key={`venda-${JSON.stringify(canal.vendaSemHumano ?? null)}`}
          canal={canal}
          aoMudar={aoMudar}
        />
      )}
      <NegocioDoCanal canalId={canal.id} />
    </Card>
  );
}

export function Canais({ podeCriar }: { podeCriar: boolean }) {
  const [dados, setDados] = useState<{ canais: Canal[]; whatsappLigado: boolean } | null>(null);
  const [novo, setNovo] = useState(false);
  const [nome, setNome] = useState("");
  const [area, setArea] = useState<string | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [enviando, setEnviando] = useState(false);
  const [novoBalao, setNovoBalao] = useState(false);
  const [dominiosNovos, setDominiosNovos] = useState("");
  const [politicaNova, setPoliticaNova] = useState("");
  const equipes = useEquipes();

  const carregar = useCallback(async () => {
    const r = await pedir<{ canais: Canal[]; whatsappLigado: boolean }>("GET", "/canais");
    setDados(r.dados ?? { canais: [], whatsappLigado: false });
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  const aoMudar = useCallback(
    (m?: Mensagem) => {
      if (m !== undefined) setMensagem(m);
      void carregar();
    },
    [carregar],
  );

  async function conectar() {
    setEnviando(true);
    const r = await pedir("POST", "/canais", { nome: nome.trim(), area });
    setEnviando(false);
    if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    setNovo(false);
    setNome("");
    setArea(null);
    setMensagem({ tipo: "ok", texto: "Canal criado. Leia o QR code com o celular do número." });
    void carregar();
  }

  async function criarBalao() {
    setEnviando(true);
    const r = await pedir("POST", "/canais/site", {
      nome: nome.trim(),
      area,
      dominios: lerDominios(dominiosNovos),
      politicaUrl: politicaNova.trim(),
    });
    setEnviando(false);
    if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    setNovoBalao(false);
    setNome("");
    setArea(null);
    setDominiosNovos("");
    setPoliticaNova("");
    setMensagem({ tipo: "ok", texto: "Balão criado. Copie a linha de código e cole no site." });
    void carregar();
  }

  if (!dados) return null;
  return (
    <main className="mx-auto grid w-full max-w-3xl gap-4 px-4 py-5 md:py-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">Canais</h1>
        <div className="flex flex-wrap gap-2">
          {podeCriar && !novo && !novoBalao && (
            <Button variant="contorno" onClick={() => setNovoBalao(true)}>
              <Globe /> Chat no site
            </Button>
          )}
          {podeCriar && dados.whatsappLigado && !novo && !novoBalao && (
            <Button onClick={() => setNovo(true)}>
              <Plus /> Conectar WhatsApp
            </Button>
          )}
        </div>
      </div>
      <Card className="gap-2 border-alerta/40">
        <p className="flex gap-2 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-alerta" />
          {AVISO_DE_RISCO_DA_EVOLUTION}
        </p>
        <p className="text-xs text-texto-2">{AVISO_DE_USO_DA_EVOLUTION}</p>
      </Card>
      {!dados.whatsappLigado && (
        <Aviso tipo="erro" texto="A conexão de WhatsApp ainda não está ligada neste ambiente." />
      )}
      {mensagem && <Aviso tipo={mensagem.tipo} texto={mensagem.texto} />}
      {novo && (
        <Card className="gap-3">
          <CardTitulo>Conectar WhatsApp</CardTitulo>
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void conectar();
            }}
          >
            <Campo
              rotulo="Nome do canal"
              id="nome-do-canal"
              placeholder="WhatsApp comercial"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              required
              maxLength={80}
            />
            <EscolherEquipe id="equipe-do-canal" valor={area} aoMudar={setArea} equipes={equipes} />
            <div className="flex gap-2">
              <Button type="submit" disabled={enviando || !nome.trim()}>
                Criar e mostrar o QR code
              </Button>
              <Button type="button" variant="fantasma" onClick={() => setNovo(false)}>
                Cancelar
              </Button>
            </div>
          </form>
        </Card>
      )}
      {novoBalao && (
        <Card className="gap-3">
          <CardTitulo>Chat no site</CardTitulo>
          <CardDescricao>
            Um balão de conversa no site da empresa. O agente e a equipe respondem pela caixa de conversas.
          </CardDescricao>
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void criarBalao();
            }}
          >
            <Campo
              rotulo="Nome do canal"
              id="nome-do-balao"
              placeholder="Chat do site"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              required
              maxLength={80}
            />
            <EscolherEquipe id="equipe-do-balao" valor={area} aoMudar={setArea} equipes={equipes} />
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium">Sites onde o balão pode abrir (um por linha)</span>
              <textarea
                className="rounded-md border border-linha bg-cartao p-2"
                rows={2}
                placeholder="https://www.minhaloja.com.br"
                value={dominiosNovos}
                onChange={(e) => setDominiosNovos(e.target.value)}
                required
              />
            </label>
            <Campo
              rotulo="Link da política de privacidade da empresa"
              id="politica-do-balao"
              type="url"
              placeholder="https://www.minhaloja.com.br/privacidade"
              value={politicaNova}
              onChange={(e) => setPoliticaNova(e.target.value)}
              required
            />
            <div className="flex gap-2">
              <Button
                type="submit"
                disabled={enviando || !nome.trim() || !dominiosNovos.trim() || !politicaNova.trim()}
              >
                Criar o balão
              </Button>
              <Button type="button" variant="fantasma" onClick={() => setNovoBalao(false)}>
                Cancelar
              </Button>
            </div>
          </form>
        </Card>
      )}
      {dados.canais.length === 0 && !novo && <p className="text-sm text-texto-2">Nenhum canal ainda.</p>}
      {dados.canais.map((c) => (
        <CartaoDoCanal
          key={`${c.id}-${c.situacao}-${c.chavePublica ?? ""}`}
          canal={c}
          equipes={equipes}
          whatsapps={dados.canais.filter((w) => w.provedor === "evolution")}
          aoMudar={aoMudar}
        />
      ))}
    </main>
  );
}
