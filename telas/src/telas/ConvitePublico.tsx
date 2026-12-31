/**
 * A página do convite ao contato (M13-04, decisão 0155): pelo link do e-mail ou do WhatsApp (`/convite/<código>`), sem
 * login e sem a casca. Mostra a reunião no fuso do contato e os botões Confirmar, Remarcar e Cancelar; remarcar e
 * cancelar pedem um recado opcional. O botão do e-mail já chega com a escolha (`?r=vou`), que só é gravada com o clique.
 */
import {
  type ConviteAoContato,
  type HorarioLivre,
  type HorariosLivres,
  NOMES_DAS_RESPOSTAS_DO_CONTATO,
  type PedidoDeRespostaAoConvite,
} from "@mago-os/contratos";
import { CalendarCheck, CalendarClock, CalendarX2, MapPin, Video } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Card } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { EscolherHorario } from "./Agendamento";

type Escolha = PedidoDeRespostaAoConvite["resposta"];

const FRASES: Record<Escolha, string> = {
  vou: "Presença confirmada. Até lá!",
  remarcar: "Pedido de remarcar enviado. A empresa vai falar com você para combinar outro horário.",
  nao_vou: "Reunião cancelada. A empresa já foi avisada.",
};

export function ConvitePublico({ codigo }: { codigo: string }) {
  const base = `/publico/convites/${encodeURIComponent(codigo)}`;
  const [dados, setDados] = useState<ConviteAoContato | null | undefined>(undefined);
  const inicial = new URLSearchParams(window.location.search).get("r");
  const [escolha, setEscolha] = useState<Escolha | null>(
    inicial === "remarcar" || inicial === "nao_vou" ? inicial : null,
  );
  const [recado, setRecado] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [mensagem, setMensagem] = useState<{ tipo: "erro" | "ok"; texto: string } | null>(
    new URLSearchParams(window.location.search).get("marcado")
      ? {
          tipo: "ok",
          texto: "Reunião marcada. O convite chegou no seu e-mail, com o arquivo para a sua agenda.",
        }
      : null,
  );
  // M13-05: remarcar mostra os horários livres (nulo: esta reunião só aceita o pedido com recado).
  const [podeEscolher, setPodeEscolher] = useState(true);
  const [versao, setVersao] = useState(0);

  const carregar = useCallback(async () => {
    const r = await pedir<{ convite: ConviteAoContato }>("GET", base);
    setDados(r.ok ? (r.dados?.convite ?? null) : null);
  }, [base]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  useEffect(() => {
    const anterior = document.title;
    if (dados) document.title = `${dados.titulo} · ${dados.empresa}`;
    return () => {
      document.title = anterior;
    };
  }, [dados]);

  async function responder(resposta: Escolha) {
    setEnviando(true);
    const corpo: PedidoDeRespostaAoConvite =
      resposta === "vou" ? { resposta } : { resposta, ...(recado.trim() ? { recado: recado.trim() } : {}) };
    const r = await pedir<{ convite: ConviteAoContato }>("POST", `${base}/resposta`, corpo);
    setEnviando(false);
    if (r.ok && r.dados) {
      setDados(r.dados.convite);
      setEscolha(null);
      setRecado("");
      setMensagem({ tipo: "ok", texto: FRASES[resposta] });
    } else setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu para enviar agora. Tente de novo." });
  }

  const buscar = useCallback(
    async (de: string | null, fuso: string) => {
      const q = new URLSearchParams({ fuso, ...(de ? { de } : {}) });
      const r = await pedir<{ horarios: HorariosLivres | null }>("GET", `${base}/horarios?${q}`);
      if (r.ok && r.dados && r.dados.horarios === null) setPodeEscolher(false);
      return r.ok ? (r.dados?.horarios ?? null) : null;
    },
    // biome-ignore lint/correctness/useExhaustiveDependencies: versao recarrega de propósito
    [base, versao],
  );

  async function remarcarPara(h: HorarioLivre, fuso: string) {
    if (
      !confirm(
        `Remarcar para ${new Date(h.inicioEm).toLocaleString("pt-BR", { timeZone: fuso, dateStyle: "full", timeStyle: "short" })}?`,
      )
    )
      return;
    setEnviando(true);
    const r = await pedir<{ quando: string }>("POST", `${base}/remarcar`, { inicioEm: h.inicioEm, fuso });
    setEnviando(false);
    if (r.ok && r.dados) {
      setEscolha(null);
      setMensagem({
        tipo: "ok",
        texto: `Reunião remarcada para ${r.dados.quando}. O convite novo chegou no seu e-mail.`,
      });
      void carregar();
      return;
    }
    if (r.codigo === "HORARIO_PEGO") setVersao((v) => v + 1);
    setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu para remarcar agora. Tente de novo." });
  }

  if (dados === undefined) return <main className="min-h-dvh" aria-busy="true" />;
  if (dados === null)
    return (
      <main className="mx-auto grid max-w-xl gap-2 px-4 py-16 text-center">
        <h1 className="text-xl font-semibold">Convite não encontrado</h1>
        <p className="text-texto-2">
          O link pode estar incompleto, a reunião já passou ou você não está mais no convite. Fale com a
          empresa.
        </p>
      </main>
    );

  const aberto = dados.situacao === "marcado";
  return (
    <main className="mx-auto grid max-w-xl gap-4 px-4 py-10">
      <div className="flex items-center gap-3">
        {dados.temLogo && (
          <img
            src={`${base}/logo`}
            alt=""
            className="size-10 rounded-md object-cover"
            width={40}
            height={40}
          />
        )}
        <p className="text-sm text-texto-2">{dados.empresa}</p>
      </div>
      <h1 className="text-2xl font-bold tracking-tight">{dados.titulo}</h1>
      <Card className="gap-2">
        <p className="flex items-start gap-2">
          <CalendarClock className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{dados.quando}</span>
        </p>
        {dados.local && (
          <p className="flex items-start gap-2">
            <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{dados.local}</span>
          </p>
        )}
        {dados.link && (
          <p className="flex items-start gap-2">
            <Video className="mt-0.5 size-4 shrink-0" aria-hidden />
            <a href={dados.link} className="break-all underline" rel="noreferrer noopener" target="_blank">
              {dados.link}
            </a>
          </p>
        )}
        {dados.resposta !== "pendente" && (
          <p className="text-sm text-texto-2">
            Sua resposta: <strong>{NOMES_DAS_RESPOSTAS_DO_CONTATO[dados.resposta]}</strong>
            {dados.recado ? ` ("${dados.recado}")` : ""}
          </p>
        )}
      </Card>
      {mensagem && <Aviso {...mensagem} />}
      {dados.situacao === "cancelado" && (
        <Aviso tipo="erro" texto="Esta reunião foi cancelada pela empresa." />
      )}
      {dados.situacao === "vencido" && <Aviso tipo="erro" texto="Esta reunião já passou." />}
      {aberto && !escolha && (
        <div className="flex flex-wrap gap-2">
          <Button disabled={enviando || dados.resposta === "vou"} onClick={() => void responder("vou")}>
            <CalendarCheck className="size-4" aria-hidden />
            Confirmar presença
          </Button>
          <Button variant="contorno" disabled={enviando} onClick={() => setEscolha("remarcar")}>
            <CalendarClock className="size-4" aria-hidden />
            Remarcar
          </Button>
          <Button variant="contorno" disabled={enviando} onClick={() => setEscolha("nao_vou")}>
            <CalendarX2 className="size-4" aria-hidden />
            Cancelar
          </Button>
        </div>
      )}
      {aberto && escolha === "remarcar" && podeEscolher && (
        <Card className="gap-3">
          <p className="font-medium">Escolha o novo horário</p>
          <EscolherHorario
            buscar={buscar}
            aoEscolher={(h, fuso) => void remarcarPara(h, fuso)}
            desabilitado={enviando}
          />
          <div className="flex flex-wrap gap-2">
            <Button variant="contorno" disabled={enviando} onClick={() => setPodeEscolher(false)}>
              Nenhum horário serve
            </Button>
            <Button variant="fantasma" disabled={enviando} onClick={() => setEscolha(null)}>
              Voltar
            </Button>
          </div>
        </Card>
      )}
      {aberto && escolha && escolha !== "vou" && (escolha !== "remarcar" || !podeEscolher) && (
        <Card className="gap-3">
          <label className="grid gap-1 text-sm" htmlFor="recado-do-convite">
            {escolha === "remarcar"
              ? "Quando fica melhor para você? (opcional)"
              : "Quer dizer o motivo? (opcional)"}
            <textarea
              id="recado-do-convite"
              className="min-h-24 rounded-md border border-linha bg-cartao px-3 py-2 text-base"
              maxLength={1000}
              value={recado}
              onChange={(e) => setRecado(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button disabled={enviando} onClick={() => void responder(escolha)}>
              {escolha === "remarcar" ? "Pedir para remarcar" : "Cancelar a reunião"}
            </Button>
            <Button variant="fantasma" disabled={enviando} onClick={() => setEscolha(null)}>
              Voltar
            </Button>
          </div>
        </Card>
      )}
      <p className="text-xs text-texto-2">
        Este convite foi mandado pelo Mago OS em nome de {dados.empresa}.
      </p>
    </main>
  );
}
