/**
 * A voz de um agente interno nas respostas em áudio (M12-14, decisão 0132): a voz da conta da empresa que fala (só voz
 * paga), a velocidade e "Ouvir amostra". A resposta só sai em áudio nos canais de WhatsApp que respondem em áudio,
 * quando o cliente mandou áudio. Sem conta que fala, as respostas saem por escrito.
 */
import type { VozDoAgente as Voz } from "@mago-os/contratos";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

interface Situacao {
  voz: Voz | null;
  conta: {
    provedor: "compativel_openai" | "elevenlabs";
    modelo: string;
    vozes: { id: string; nome: string }[];
    padrao: string | null;
    erro: string | null;
  } | null;
}

const VELOCIDADES = [0.75, 0.9, 1, 1.1, 1.25, 1.5];

export function VozDoAgente({ agenteId }: { agenteId: string }) {
  const [situacao, setSituacao] = useState<Situacao | null>(null);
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
      setNome(r.dados.voz?.nome ?? r.dados.conta?.padrao ?? "");
      setVelocidade(r.dados.voz?.velocidade ?? 1);
    })();
  }, [agenteId]);

  useEffect(() => {
    if (!audio) return;
    void tocador.current?.play().catch(() => {});
    // O endereço do blob ocupa memória até ser solto: solta o da amostra anterior.
    return () => URL.revokeObjectURL(audio);
  }, [audio]);

  const voz = (): Voz => ({ nome: nome || null, velocidade });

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
    // Pelo blob: a regra de segurança do site (media-src) não deixa tocar áudio de um endereço "data:".
    if (r.ok && r.dados) {
      const bytes = Uint8Array.from(atob(r.dados.base64), (c) => c.charCodeAt(0));
      setAudio(URL.createObjectURL(new Blob([bytes], { type: r.dados.mime })));
    } else setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
  }

  if (!situacao) return null;
  return (
    <Card className="gap-3">
      <CardTitulo>Voz nas respostas em áudio</CardTitulo>
      <CardDescricao>
        Quando o cliente manda áudio pelo WhatsApp, o agente responde em áudio com esta voz. Links, valores,
        listas e códigos vão também por escrito.
      </CardDescricao>
      {!situacao.conta ? (
        <Aviso
          tipo="erro"
          texto="Nenhuma conta fala as respostas: o agente responde por escrito. Escolha a conta que fala em Agentes › Contas de IA."
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1.5 text-sm font-medium">
              Voz
              <select
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                className="h-11 w-full min-w-0 rounded-md border border-linha bg-cartao px-3 text-base font-normal"
              >
                {situacao.conta.vozes.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.nome}
                    {v.id === situacao.conta?.padrao ? " (padrão)" : ""}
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
          <div className="flex flex-wrap gap-2">
            <Button size="pequeno" onClick={() => void salvar()}>
              Salvar voz
            </Button>
            <Button size="pequeno" variant="fantasma" disabled={ouvindo} onClick={() => void ouvir()}>
              {ouvindo ? "Gerando..." : "Ouvir amostra"}
            </Button>
          </div>
          {situacao.conta.erro && <Aviso tipo="erro" texto={situacao.conta.erro} />}
          <p className="text-xs text-texto-2">
            Pela conta que fala ({situacao.conta.provedor === "elevenlabs" ? "ElevenLabs, " : ""}
            {situacao.conta.modelo}). A amostra conta no teto do coordenador.
            {situacao.conta.provedor === "elevenlabs" ? " Na ElevenLabs, a velocidade vai até 1,2x." : ""}
          </p>
        </>
      )}
      {audio && (
        // biome-ignore lint/a11y/useMediaCaption: a amostra é uma frase fixa, escrita no próprio cartão.
        <audio ref={tocador} controls src={audio} className="w-full" aria-label="Amostra da voz" />
      )}
      {mensagem && <Aviso {...mensagem} />}
    </Card>
  );
}
