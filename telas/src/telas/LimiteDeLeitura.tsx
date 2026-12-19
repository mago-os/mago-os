/**
 * Limite de leitura do agente externo e a pausa por passar do limite (M12-12, decisão 0130). Quem edita o agente muda o
 * limite fixo e o por um tempo (até 7 dias); quem edita o agente e a pessoa responsável por ele Liberam (retoma e zera a
 * contagem da hora) e Revogam a chave que estava em uso.
 */
import {
  DIAS_DO_LIMITE_TEMPORARIO,
  LEITURAS_POR_HORA_MAXIMO,
  LEITURAS_POR_HORA_MINIMO,
  type LimiteDeLeitura as Limite,
} from "@mago-os/contratos";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

const dataEHora = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

/** "AAAA-MM-DDTHH:MM" no fuso do aparelho, para o campo de data e hora. */
function paraCampo(d: Date): string {
  const z = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
}

export function LimiteDeLeitura({
  agenteId,
  podeEditar,
  aoMudar,
}: {
  agenteId: string;
  podeEditar: boolean;
  /** A situação do agente mudou (liberado): a página recarrega. */
  aoMudar: () => void;
}) {
  const [limite, setLimite] = useState<Limite | null>(null);
  const [fixo, setFixo] = useState("");
  const [temporario, setTemporario] = useState("");
  const [ate, setAte] = useState("");
  const [mensagem, setMensagem] = useState<{ tipo: "erro" | "ok"; texto: string } | null>(null);
  const caminho = `/agentes/${encodeURIComponent(agenteId)}`;
  const mostrar = useCallback((l: Limite) => {
    setLimite(l);
    setFixo(String(l.fixo ?? l.padrao));
    setTemporario(l.temporario ? String(l.temporario.valor) : "");
    setAte(l.temporario ? paraCampo(new Date(l.temporario.ate)) : "");
  }, []);
  const carregar = useCallback(async () => {
    const r = await pedir<Limite>("GET", `${caminho}/limite-de-leitura`);
    if (r.ok && r.dados) mostrar(r.dados);
  }, [caminho, mostrar]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function salvar(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!limite) return;
    const comTemporario = temporario.trim() !== "";
    if (comTemporario && !ate)
      return setMensagem({ tipo: "erro", texto: "Escolha até quando vale o limite por um tempo." });
    const r = await pedir<Limite>("POST", `${caminho}/limite-de-leitura`, {
      // O valor igual ao padrão fica como padrão (se o padrão mudar um dia, o agente acompanha).
      fixo: Number(fixo) === limite.padrao ? null : Number(fixo),
      temporario: comTemporario ? { valor: Number(temporario), ate: new Date(ate).toISOString() } : null,
    });
    if (!r.ok || !r.dados)
      return setMensagem({ tipo: "erro", texto: r.mensagem || "Confira os números e tente de novo." });
    mostrar(r.dados);
    setMensagem({ tipo: "ok", texto: "Limite salvo." });
  }

  async function liberar() {
    const r = await pedir<Limite>("POST", `${caminho}/liberar`);
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem || "Não deu para liberar." });
    mostrar(r.dados);
    setMensagem({ tipo: "ok", texto: "Agente liberado. A contagem da hora começou do zero." });
    aoMudar();
  }

  async function revogar() {
    if (
      !window.confirm(
        "Revogar a chave que o agente estava usando? Ele para de entrar com ela e continua pausado até alguém liberar.",
      )
    )
      return;
    const r = await pedir<Limite>("POST", `${caminho}/revogar-chave-da-pausa`);
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem || "Não deu para revogar." });
    mostrar(r.dados);
    setMensagem({ tipo: "ok", texto: "Chave revogada. Crie uma nova em Chaves antes de liberar o agente." });
    aoMudar();
  }

  if (!limite) return null;
  const pausa = limite.pausa;
  const agora = new Date();
  const maximo = new Date(agora.getTime() + DIAS_DO_LIMITE_TEMPORARIO * 24 * 60 * 60 * 1000);
  return (
    <>
      {pausa && (
        <Card className="gap-3 border-alerta/50" role="region" aria-label="Pausado por passar do limite">
          <CardTitulo>Pausado por passar do limite</CardTitulo>
          <CardDescricao>
            {pausa.motivo === "leituras"
              ? `Em ${dataEHora(pausa.em)}, o agente passou do limite de ${limite.valendo} leituras por hora e foi pausado.`
              : `Em ${dataEHora(pausa.em)}, o agente passou do limite de pedidos por minuto e foi pausado.`}{" "}
            Se foi um trabalho grande esperado, libere. Se ele não deveria estar lendo tanto, revogue a chave.
          </CardDescricao>
          {pausa.chave && (
            <p className="text-sm">
              Chave em uso: <span className="font-medium">{pausa.chave.nome}</span>{" "}
              <code className="font-mono text-xs text-texto-2">{pausa.chave.prefixo}</code>
              {pausa.chave.revogada && " (revogada)"}
            </p>
          )}
          {limite.podeLiberar && (
            <div className="flex flex-wrap gap-2">
              <Button size="pequeno" onClick={() => void liberar()}>
                Liberar
              </Button>
              {pausa.chave && !pausa.chave.revogada && (
                <Button size="pequeno" variant="perigo" onClick={() => void revogar()}>
                  Revogar a chave
                </Button>
              )}
            </div>
          )}
        </Card>
      )}
      <Card className="gap-3">
        <CardTitulo>Limite de leitura</CardTitulo>
        <CardDescricao>
          Quantos registros o agente lê por hora (tarefas, comentários, contatos, conversas). Passou, ele é
          pausado e a pessoa responsável e os administradores recebem o aviso na hora. Padrão: {limite.padrao}{" "}
          por hora.
        </CardDescricao>
        <p className="text-sm">
          Vale agora: <span className="font-medium">{limite.valendo} por hora</span>
          {limite.temporario && ` (por um tempo, até ${dataEHora(limite.temporario.ate)})`}. Nesta hora:{" "}
          {limite.lidasNaHora} lidos.
        </p>
        {mensagem && <Aviso {...mensagem} />}
        {podeEditar && (
          <form className="grid gap-3 text-sm" onSubmit={(e) => void salvar(e)}>
            <label className="grid w-fit gap-1">
              Limite fixo (por hora)
              <input
                type="number"
                required
                min={LEITURAS_POR_HORA_MINIMO}
                max={LEITURAS_POR_HORA_MAXIMO}
                value={fixo}
                onChange={(e) => setFixo(e.target.value)}
                className="h-9 w-32 rounded-md border border-linha bg-cartao px-2"
              />
            </label>
            <div className="flex flex-wrap items-end gap-3">
              <label className="grid gap-1">
                Por um tempo (opcional)
                <input
                  type="number"
                  min={LEITURAS_POR_HORA_MINIMO}
                  max={LEITURAS_POR_HORA_MAXIMO}
                  value={temporario}
                  onChange={(e) => setTemporario(e.target.value)}
                  placeholder="Ex.: 5000"
                  className="h-9 w-32 rounded-md border border-linha bg-cartao px-2"
                />
              </label>
              <label className="grid gap-1">
                Até
                <input
                  type="datetime-local"
                  value={ate}
                  min={paraCampo(agora)}
                  max={paraCampo(maximo)}
                  onChange={(e) => setAte(e.target.value)}
                  className="h-9 rounded-md border border-linha bg-cartao px-2"
                />
              </label>
              {limite.temporario && (
                <Button
                  type="button"
                  size="pequeno"
                  variant="fantasma"
                  onClick={() => {
                    setTemporario("");
                    setAte("");
                  }}
                >
                  Tirar o limite por um tempo
                </Button>
              )}
            </div>
            <p className="text-xs text-texto-2">
              O limite por um tempo vale até {DIAS_DO_LIMITE_TEMPORARIO} dias e depois volta sozinho ao fixo.
            </p>
            <div>
              <Button type="submit" size="pequeno">
                Salvar o limite
              </Button>
            </div>
          </form>
        )}
      </Card>
    </>
  );
}
