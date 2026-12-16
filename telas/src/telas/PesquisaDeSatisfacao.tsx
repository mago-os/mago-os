/**
 * A pesquisa de satisfação (M11-11, decisão 0114): a página pública do link (`/s/<código>`), o cartão "Avalie o
 * atendimento" no início do portal, a nota na ficha do chamado e a seção em Atendimento › Configurações, com as chaves
 * e o resumo dos últimos 30 dias. A nota é de 1 a 5, com o comentário opcional.
 */
import {
  type ConfiguracaoDoAtendimento,
  DIAS_ENTRE_PESQUISAS_PADRAO,
  MAXIMO_DE_DIAS_ENTRE_PESQUISAS,
  MAXIMO_DE_MINUTOS_ANTES_DA_PESQUISA,
  MINUTOS_ANTES_DA_PESQUISA_PADRAO,
  NOMES_DAS_ORIGENS_DA_PESQUISA,
  NOMES_DAS_SITUACOES_DA_PESQUISA,
  NOTA_BAIXA_ATE,
  type PesquisaDeSatisfacao,
  type PesquisaNoPortal,
  type PesquisaPublica as Publica,
  type SatisfacaoDoPeriodo,
  TAMANHO_DO_COMENTARIO_DA_PESQUISA,
} from "@mago-os/contratos";
import { CheckCircle2, Star } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { cn } from "@/lib/utils";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

const NOMES_DAS_NOTAS = ["", "Muito ruim", "Ruim", "Regular", "Bom", "Ótimo"];
const data = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

/** As cinco notas e o comentário. */
function EscolherNota({
  id,
  aoEnviar,
}: {
  id: string;
  aoEnviar: (nota: number, comentario: string) => Promise<void>;
}) {
  const [nota, setNota] = useState<number | null>(null);
  const [comentario, setComentario] = useState("");
  const [enviando, setEnviando] = useState(false);
  return (
    <form
      className="grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!nota) return;
        setEnviando(true);
        await aoEnviar(nota, comentario.trim());
        setEnviando(false);
      }}
    >
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Sua nota</legend>
        <div className="grid grid-cols-5 gap-2">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={nota === n}
              aria-label={`Nota ${n}: ${NOMES_DAS_NOTAS[n]}`}
              onClick={() => setNota(n)}
              className={cn(
                "grid h-14 place-items-center rounded-md border text-lg font-semibold",
                nota === n ? "border-tinta bg-tinta text-white" : "border-linha bg-cartao hover:border-tinta",
              )}
            >
              {n}
            </button>
          ))}
        </div>
        <p className="flex justify-between text-xs text-texto-2">
          <span>1: muito ruim</span>
          <span>5: ótimo</span>
        </p>
      </fieldset>
      <label className="grid gap-1 text-sm" htmlFor={`comentario-${id}`}>
        Quer contar mais? (opcional)
        <textarea
          id={`comentario-${id}`}
          className="min-h-24 rounded-md border border-linha bg-cartao px-3 py-2 text-base"
          maxLength={TAMANHO_DO_COMENTARIO_DA_PESQUISA}
          value={comentario}
          onChange={(e) => setComentario(e.target.value)}
        />
      </label>
      <Button type="submit" disabled={!nota || enviando} className="justify-self-start">
        Enviar a nota
      </Button>
    </form>
  );
}

/** A página do link da pesquisa, sem login e sem a casca. */
export function PesquisaPublica({ codigo }: { codigo: string }) {
  const base = `/publico/pesquisas/${encodeURIComponent(codigo)}`;
  const [dados, setDados] = useState<Publica | null | undefined>(undefined);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const carregar = useCallback(async () => {
    const r = await pedir<{ pesquisa: Publica }>("GET", base);
    setDados(r.ok ? (r.dados?.pesquisa ?? null) : null);
  }, [base]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  useEffect(() => {
    const anterior = document.title;
    if (dados) document.title = `Avalie o atendimento · ${dados.empresa}`;
    return () => {
      document.title = anterior;
    };
  }, [dados]);

  if (dados === undefined) return <main className="min-h-dvh" aria-busy="true" />;
  if (dados === null)
    return (
      <main className="mx-auto grid max-w-xl gap-2 px-4 py-16 text-center">
        <h1 className="text-xl font-semibold">Pesquisa não encontrada</h1>
        <p className="text-texto-2">Confira se o link está completo.</p>
      </main>
    );
  return (
    <main className="mx-auto grid max-w-xl gap-4 px-4 py-10">
      <p className="text-sm text-texto-2">{dados.empresa}</p>
      <h1 className="text-2xl font-bold tracking-tight">Como foi o atendimento?</h1>
      <p>Sua opinião sobre {dados.sobre}.</p>
      {mensagem && <Aviso {...mensagem} />}
      {dados.situacao === "aberta" ? (
        <Card className="gap-3">
          <EscolherNota
            id="publica"
            aoEnviar={async (nota, comentario) => {
              const r = await pedir("POST", base, comentario ? { nota, comentario } : { nota });
              if (r.ok) setMensagem(null);
              else setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu para enviar agora." });
              await carregar();
            }}
          />
        </Card>
      ) : dados.situacao === "respondida" ? (
        <Card className="flex items-center gap-3">
          <CheckCircle2 className="size-6 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden />
          <p>Obrigado! Recebemos a sua nota{dados.nota ? ` ${dados.nota} de 5` : ""}.</p>
        </Card>
      ) : (
        <Card>
          <p>Esta pesquisa já fechou. Obrigado pelo interesse!</p>
        </Card>
      )}
    </main>
  );
}

/** O cartão do início do portal: as pesquisas esperando a nota do cliente. */
export function PesquisasNoPortal({
  base,
  pesquisas,
  aoResponder,
}: {
  base: string;
  pesquisas: PesquisaNoPortal[];
  aoResponder: () => void;
}) {
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  if (pesquisas.length === 0 && !mensagem) return null;
  return (
    <Card className="gap-3">
      <CardTitulo>Avalie o atendimento</CardTitulo>
      {mensagem && <Aviso {...mensagem} />}
      {pesquisas.map((p) => (
        <section
          key={p.id}
          className="grid gap-2 border-t border-linha pt-3 first-of-type:border-0 first-of-type:pt-0"
        >
          <CardDescricao>
            Sobre {p.sobre} ({data(p.enviadaEm)}).
          </CardDescricao>
          <EscolherNota
            id={p.id}
            aoEnviar={async (nota, comentario) => {
              const r = await pedir(
                "POST",
                `${base}/pesquisas/${p.id}`,
                comentario ? { nota, comentario } : { nota },
              );
              setMensagem(
                r.ok
                  ? { tipo: "ok", texto: "Obrigado! Recebemos a sua nota." }
                  : { tipo: "erro", texto: r.mensagem ?? "Não deu para enviar agora." },
              );
              aoResponder();
            }}
          />
        </section>
      ))}
    </Card>
  );
}

function Nota({ nota }: { nota: number }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
        nota <= NOTA_BAIXA_ATE ? "bg-red-100 text-red-900" : "bg-emerald-100 text-emerald-900",
      )}
    >
      <Star className="size-3" aria-hidden /> {nota} de 5
    </span>
  );
}

/** A nota na ficha do chamado. */
export function SatisfacaoDoChamado({ pesquisa }: { pesquisa: PesquisaDeSatisfacao }) {
  return (
    <Card className="gap-2">
      <CardTitulo>Pesquisa de satisfação</CardTitulo>
      {pesquisa.nota ? (
        <>
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <Nota nota={pesquisa.nota} />
            {pesquisa.respondidaEm && <span className="text-texto-2">em {data(pesquisa.respondidaEm)}</span>}
          </p>
          {pesquisa.comentario && (
            <blockquote className="border-l-2 border-linha pl-3 text-sm whitespace-pre-wrap">
              {pesquisa.comentario}
            </blockquote>
          )}
        </>
      ) : (
        <CardDescricao>
          {NOMES_DAS_SITUACOES_DA_PESQUISA[pesquisa.situacao]}
          {pesquisa.motivo ? `: ${pesquisa.motivo}` : "."}
        </CardDescricao>
      )}
    </Card>
  );
}

type Configuracao = Pick<
  ConfiguracaoDoAtendimento,
  | "pesquisaDoChamado"
  | "pesquisaDaEntrega"
  | "pesquisaDaConversa"
  | "minutosAntesDaPesquisa"
  | "diasEntrePesquisas"
>;

/** A seção em Atendimento › Configurações: as chaves, a espera, os dias e o resumo dos últimos 30 dias. */
export function ConfigDaPesquisa({ podeConfigurar }: { podeConfigurar: boolean }) {
  const [config, setConfig] = useState<Configuracao | null>(null);
  const [resumo, setResumo] = useState<SatisfacaoDoPeriodo | null>(null);
  const [espera, setEspera] = useState("");
  const [dias, setDias] = useState("");
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const carregar = useCallback(async () => {
    const [c, s] = await Promise.all([
      pedir<{ configuracao: Configuracao }>("GET", "/atendimento/configuracao"),
      pedir<{ satisfacao: SatisfacaoDoPeriodo }>("GET", "/atendimento/satisfacao?dias=30"),
    ]);
    if (c.dados) {
      setConfig(c.dados.configuracao);
      setEspera(String(c.dados.configuracao.minutosAntesDaPesquisa ?? MINUTOS_ANTES_DA_PESQUISA_PADRAO));
      setDias(String(c.dados.configuracao.diasEntrePesquisas ?? DIAS_ENTRE_PESQUISAS_PADRAO));
    }
    setResumo(s.dados?.satisfacao ?? null);
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function salvar(corpo: Partial<Configuracao>) {
    const r = await pedir("POST", "/atendimento/configuracao", corpo);
    setMensagem(r.ok ? { tipo: "ok", texto: "Pesquisa salva." } : { tipo: "erro", texto: r.mensagem ?? "" });
    void carregar();
  }

  const chaves = [
    {
      campo: "pesquisaDoChamado",
      rotulo: "Depois do chamado resolvido",
      dica: "Uma vez só por chamado, mesmo que ele seja reaberto.",
    },
    {
      campo: "pesquisaDaEntrega",
      rotulo: "Depois da entrega aprovada no portal",
      dica: "Quando o cliente aprova uma entrega de projeto.",
    },
    {
      campo: "pesquisaDaConversa",
      rotulo: "Depois da conversa encerrada pelo agente",
      dica: "Só a conversa atendida pelo agente, sem pessoa da equipe e sem chamado.",
    },
  ] as const;
  const baixas = resumo?.pesquisas.filter((p) => p.nota !== null && p.nota <= NOTA_BAIXA_ATE) ?? [];

  return (
    <Card className="gap-3">
      <CardTitulo>Pesquisa de satisfação</CardTitulo>
      <CardDescricao>
        O cliente recebe um link para dar uma nota de 1 a 5, pela conversa, pelo e-mail ou no portal. Respeita
        o horário de silêncio e quem pediu para não receber mensagens automáticas. Nota 1 ou 2 avisa quem
        atendeu e o gestor do atendimento. Vale para o que terminar depois de ligar.
      </CardDescricao>
      {mensagem && <Aviso {...mensagem} />}
      {config && (
        <>
          <div className="grid gap-3">
            {chaves.map((o) => (
              <label key={o.campo} className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={config[o.campo]}
                  disabled={!podeConfigurar}
                  onChange={(e) => void salvar({ [o.campo]: e.target.checked })}
                />
                <span>
                  {o.rotulo}
                  <span className="block text-texto-2">{o.dica}</span>
                </span>
              </label>
            ))}
          </div>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void salvar({ minutosAntesDaPesquisa: Number(espera), diasEntrePesquisas: Number(dias) });
            }}
          >
            <label className="grid gap-1 text-sm" htmlFor="espera-da-pesquisa">
              Esperar (minutos)
              <input
                id="espera-da-pesquisa"
                type="number"
                min={0}
                max={MAXIMO_DE_MINUTOS_ANTES_DA_PESQUISA}
                className="h-11 w-32 rounded-md border border-linha bg-cartao px-3 text-base"
                value={espera}
                disabled={!podeConfigurar}
                onChange={(e) => setEspera(e.target.value)}
              />
            </label>
            <label className="grid gap-1 text-sm" htmlFor="dias-entre-pesquisas">
              No máximo uma a cada (dias)
              <input
                id="dias-entre-pesquisas"
                type="number"
                min={1}
                max={MAXIMO_DE_DIAS_ENTRE_PESQUISAS}
                className="h-11 w-32 rounded-md border border-linha bg-cartao px-3 text-base"
                value={dias}
                disabled={!podeConfigurar}
                onChange={(e) => setDias(e.target.value)}
              />
            </label>
            {podeConfigurar && (
              <Button type="submit" variant="contorno">
                Salvar a espera
              </Button>
            )}
          </form>
        </>
      )}
      {resumo && (
        <section className="grid gap-2 border-t border-linha pt-3" aria-label="Últimos 30 dias">
          <h3 className="text-sm font-medium">Últimos 30 dias</h3>
          <p className="text-sm text-texto-2">
            {resumo.enviadas} enviadas, {resumo.respondidas} respondidas
            {resumo.media !== null && `, média ${resumo.media.toLocaleString("pt-BR")} de 5`}
            {`, ${resumo.notasBaixas} ${resumo.notasBaixas === 1 ? "nota baixa" : "notas baixas"}`}.
          </p>
          {baixas.length > 0 && (
            <ul className="grid gap-2" aria-label="Notas baixas">
              {baixas.map((p) => (
                <li key={p.id} className="grid gap-1 rounded-md border border-linha p-2 text-sm">
                  <span className="flex flex-wrap items-center gap-2">
                    <Nota nota={p.nota as number} />
                    <span className="font-medium">{p.contato.nome}</span>
                    <span className="text-texto-2">
                      {NOMES_DAS_ORIGENS_DA_PESQUISA[p.origem]}
                      {p.agente ? ` · agente ${p.agente.nome}` : p.pessoa ? ` · ${p.pessoa.nome}` : ""}
                    </span>
                  </span>
                  <a
                    className="underline-offset-2 hover:underline"
                    href={
                      p.chamadoId
                        ? `/atendimento/chamados/${p.chamadoId}`
                        : p.tarefaId
                          ? `/tarefas/${p.tarefaId}`
                          : `/conversas/${p.conversaId}`
                    }
                  >
                    {p.sobre}
                  </a>
                  {p.comentario && <span className="text-texto-2 whitespace-pre-wrap">{p.comentario}</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </Card>
  );
}
