/**
 * A voz de um agente interno nas respostas em áudio (M12-14, decisão 0132): a grátis do servidor ou, com uma conta da
 * empresa que fala, uma voz paga; a velocidade; e "Ouvir amostra". A resposta só sai em áudio nos canais de WhatsApp
 * que respondem em áudio, quando o cliente mandou áudio.
 */
import type { VozDoAgente as Voz } from "@mago-os/contratos";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

interface Situacao {
  voz: Voz | null;
  gratis: { ligada: boolean };
  paga: { modelo: string; vozes: string[] } | null;
}

const VELOCIDADES = [0.75, 0.9, 1, 1.1, 1.25, 1.5];

export function VozDoAgente({ agenteId }: { agenteId: string }) {
  const [situacao, setSituacao] = useState<Situacao | null>(null);
  const [paga, setPaga] = useState(false);
  const [nome, setNome] = useState("");
  const [velocidade, setVelocidade] = useState(1);
  const [idioma, setIdioma] = useState<"pt" | "en">("pt");
  const [ouvindo, setOuvindo] = useState(false);
  const [mensagem, setMensagem] = useState<{ tipo: "erro" | "ok"; texto: string } | null>(null);
  const [audio, setAudio] = useState<string | null>(null);
  const tocador = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    void (async () => {
      const r = await pedir<Situacao>("GET", `/agentes/${encodeURIComponent(agenteId)}/voz`);
      if (!r.ok || !r.dados) return;
      setSituacao(r.dados);
      setPaga(r.dados.voz?.paga ?? false);
      setNome(r.dados.voz?.nome ?? r.dados.paga?.vozes[0] ?? "");
      setVelocidade(r.dados.voz?.velocidade ?? 1);
    })();
  }, [agenteId]);

  useEffect(() => {
    if (audio) void tocador.current?.play().catch(() => {});
  }, [audio]);

  const voz = (): Voz => ({ paga, nome: paga ? nome : null, velocidade });

  async function salvar() {
    const r = await pedir("POST", `/agentes/${encodeURIComponent(agenteId)}/voz`, { voz: voz() });
    setMensagem(r.ok ? { tipo: "ok", texto: "Voz salva." } : { tipo: "erro", texto: r.mensagem ?? "" });
  }

  async function ouvir() {
    setOuvindo(true);
    setMensagem(null);
    const r = await pedir<{ mime: string; base64: string }>(
      "POST",
      `/agentes/${encodeURIComponent(agenteId)}/voz/amostra`,
      { voz: voz(), idioma },
    );
    setOuvindo(false);
    if (r.ok && r.dados) setAudio(`data:${r.dados.mime};base64,${r.dados.base64}`);
    else setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
  }

  if (!situacao) return null;
  const semVoz = !situacao.gratis.ligada && !situacao.paga;
  return (
    <Card className="gap-3">
      <CardTitulo>Voz nas respostas em áudio</CardTitulo>
      <CardDescricao>
        Quando o cliente manda áudio pelo WhatsApp, o agente responde em áudio com esta voz. Links, valores,
        listas e códigos vão também por escrito.
      </CardDescricao>
      {semVoz && (
        <Aviso
          tipo="erro"
          texto="A voz grátis não está ligada neste servidor e não há conta paga que fala. As respostas saem por escrito."
        />
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1.5 text-sm font-medium">
          Voz
          <select
            value={paga ? `paga:${nome}` : "gratis"}
            onChange={(e) => {
              const v = e.target.value;
              setPaga(v.startsWith("paga:"));
              if (v.startsWith("paga:")) setNome(v.slice(5));
            }}
            className="h-11 w-full min-w-0 rounded-md border border-linha bg-cartao px-3 text-base font-normal"
          >
            <option value="gratis">Grátis do servidor (sem custo)</option>
            {situacao.paga?.vozes.map((v) => (
              <option key={v} value={`paga:${v}`}>
                {v} ({situacao.paga?.modelo}, paga)
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          Velocidade
          <select
            value={String(velocidade)}
            onChange={(e) => setVelocidade(Number(e.target.value))}
            className="h-11 w-full min-w-0 rounded-md border border-linha bg-cartao px-3 text-base font-normal"
          >
            {VELOCIDADES.map((v) => (
              <option key={v} value={String(v)}>
                {String(v).replace(".", ",")}x
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          Idioma da amostra
          <select
            value={idioma}
            onChange={(e) => setIdioma(e.target.value as "pt" | "en")}
            className="h-11 w-full min-w-0 rounded-md border border-linha bg-cartao px-3 text-base font-normal"
          >
            <option value="pt">Português</option>
            <option value="en">Inglês</option>
          </select>
        </label>
      </div>
      {!situacao.paga && (
        <p className="text-xs text-texto-2">
          Para vozes pagas, escolha em Agentes › Contas de IA a conta que fala as respostas.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="pequeno" onClick={() => void salvar()}>
          Salvar voz
        </Button>
        <Button size="pequeno" variant="fantasma" disabled={ouvindo} onClick={() => void ouvir()}>
          {ouvindo ? "Gerando..." : "Ouvir amostra"}
        </Button>
      </div>
      {audio && (
        // biome-ignore lint/a11y/useMediaCaption: a amostra é uma frase fixa, escrita no próprio cartão.
        <audio ref={tocador} controls src={audio} className="w-full" aria-label="Amostra da voz" />
      )}
      {paga && <p className="text-xs text-texto-2">A amostra paga conta no teto do coordenador.</p>}
      {mensagem && <Aviso {...mensagem} />}
    </Card>
  );
}
