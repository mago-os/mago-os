/**
 * WhatsApp em Meu perfil (M8-09, decisão 0059; M8-13, decisão 0062): gerar o código de vínculo (vale 10 minutos, uma
 * vez só), abrir o WhatsApp pelo link que já leva o código para o número da equipe da empresa ativa (ou, na Nolask, o
 * do Mago OS), ver o número vinculado e desvincular.
 */
import type { CodigoDoWhatsapp, SituacaoDoWhatsapp } from "@mago-os/contratos";
import { MessageCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

type Mensagem = { texto: string; tipo: "erro" | "ok" } | null;

export function WhatsappDaEquipe() {
  const [situacao, setSituacao] = useState<SituacaoDoWhatsapp | null>(null);
  const [codigo, setCodigo] = useState<CodigoDoWhatsapp | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    const r = await pedir<SituacaoDoWhatsapp>("GET", "/conta/whatsapp");
    if (r.ok && r.dados) setSituacao(r.dados);
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  // Enquanto o código está na tela, confere de tempos em tempos se a mensagem já chegou.
  useEffect(() => {
    if (!codigo) return;
    const relogio = setInterval(async () => {
      const r = await pedir<SituacaoDoWhatsapp>("GET", "/conta/whatsapp");
      if (r.ok && r.dados?.vinculo) {
        setSituacao(r.dados);
        setCodigo(null);
        setMensagem({ tipo: "ok", texto: "WhatsApp vinculado." });
      }
      if (new Date(codigo.venceEm).getTime() < Date.now()) setCodigo(null);
    }, 3000);
    return () => clearInterval(relogio);
  }, [codigo]);

  async function gerar() {
    setOcupado(true);
    setMensagem(null);
    const r = await pedir<CodigoDoWhatsapp>("POST", "/conta/whatsapp/codigo");
    setOcupado(false);
    if (r.ok && r.dados) setCodigo(r.dados);
    else setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
  }

  async function desvincular() {
    setOcupado(true);
    const r = await pedir<{ ok: true }>("DELETE", "/conta/whatsapp");
    setOcupado(false);
    setMensagem(
      r.ok ? { tipo: "ok", texto: "WhatsApp desvinculado." } : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    void carregar();
  }

  if (!situacao) return null;
  const v = situacao.vinculo;
  return (
    <Card className="gap-3">
      <CardTitulo className="flex items-center gap-2">
        <MessageCircle className="size-4" aria-hidden /> Avisos pelo WhatsApp
      </CardTitulo>
      <CardDescricao>
        Receba os avisos urgentes, aprove pedidos e fale com o coordenador pelo seu WhatsApp, através do
        número da equipe da empresa. O seu número fica ligado só a você, e o Mago OS nunca pede senha por lá.
      </CardDescricao>
      {situacao.numeroDaEquipe && (
        <p className="text-sm text-texto-2">
          Número da equipe: <strong>+{situacao.numeroDaEquipe}</strong>
          {situacao.deQuem === "mago_os" ? " (o número do Mago OS)" : ""}.
        </p>
      )}
      {!situacao.ligado && !v ? (
        <p className="text-sm text-texto-2">
          {situacao.numeroDaEquipe
            ? "O número da equipe está desconectado. Peça ao administrador para ler o QR code de novo em Canais."
            : "A empresa ainda não tem um número de WhatsApp para a equipe. Os avisos chegam pelo app, pelo push e pelo Telegram."}
        </p>
      ) : v ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <p>
            {v.finalDoNumero === "----" ? (
              "Vinculado ao seu WhatsApp"
            ) : (
              <>
                Vinculado ao número terminado em <strong>{v.finalDoNumero}</strong>
              </>
            )}
            , na <strong>{v.empresa.nome}</strong>.
          </p>
          <Button variant="contorno" size="pequeno" disabled={ocupado} onClick={() => void desvincular()}>
            Desvincular
          </Button>
        </div>
      ) : codigo ? (
        <div className="grid gap-2 text-sm">
          <p>Abra o WhatsApp pelo botão abaixo e mande a mensagem que já vai escrita com o código:</p>
          <p className="font-mono text-2xl tracking-widest">{codigo.codigo}</p>
          <p className="text-texto-2">
            Vale até{" "}
            {new Date(codigo.venceEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} e
            funciona uma vez só.
          </p>
          <div>
            <Button asChild size="pequeno">
              <a href={codigo.link} target="_blank" rel="noreferrer">
                Abrir o WhatsApp
              </a>
            </Button>
          </div>
        </div>
      ) : (
        <div>
          <Button size="pequeno" disabled={ocupado} onClick={() => void gerar()}>
            Vincular o WhatsApp
          </Button>
        </div>
      )}
      {mensagem && <Aviso {...mensagem} />}
    </Card>
  );
}
