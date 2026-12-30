/**
 * As agendas de uma conta do Google (M13-02, decisão 0153), dentro de "Minhas conexões": quais entram no Mago OS, de
 * que jeito (completa ou só ocupado) e qual é a principal, onde os eventos do Mago OS aparecem.
 */
import {
  type AgendaDaConta,
  type AgendaLigada,
  type ModoDaAgenda,
  NOMES_DOS_MODOS,
} from "@mago-os/contratos";
import { CalendarDays, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { pedir } from "@/tarefas";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

const AVISO_DA_COMPLETA =
  "Na agenda completa, o administrador e o gestor da sua área veem os eventos inteiros, e os colegas veem só que você está ocupado. Para uma agenda pessoal, prefira só ocupado.";

export function AgendasDoGoogle({
  conexaoId,
  aoMensagem,
}: {
  conexaoId: string;
  aoMensagem: (m: Mensagem) => void;
}) {
  const [agendas, setAgendas] = useState<AgendaDaConta[] | null>(null);
  const [falhou, setFalhou] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    const r = await pedir<{ agendas: AgendaDaConta[] }>("GET", `/integracoes/conexoes/${conexaoId}/agendas`);
    if (!r.ok) return setFalhou(r.mensagem ?? "Não deu para ler as agendas desta conta.");
    setFalhou(null);
    setAgendas(r.dados?.agendas ?? []);
  }, [conexaoId]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function agir(metodo: "POST" | "DELETE", caminho: string, corpo: unknown, ok: string) {
    setOcupado(true);
    aoMensagem(null);
    const r = await pedir(metodo, caminho, corpo);
    setOcupado(false);
    if (!r.ok) return aoMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo." });
    aoMensagem({ tipo: "ok", texto: ok });
    await carregar();
  }

  function ligar(a: AgendaDaConta, modo: ModoDaAgenda) {
    void agir(
      "POST",
      `/integracoes/conexoes/${conexaoId}/agendas`,
      { idNoGoogle: a.idNoGoogle, modo },
      `A agenda ${a.nome} entrou. Os eventos aparecem em até 1 minuto.`,
    );
  }

  function mudarModo(l: AgendaLigada, modo: ModoDaAgenda) {
    if (
      !confirm(
        `Mudar ${l.nome} para ${NOMES_DOS_MODOS[modo].toLowerCase()}? A agenda é lida de novo do zero.`,
      )
    )
      return;
    void agir(
      "POST",
      `/integracoes/agendas/${l.id}`,
      { modo },
      "Agenda mudada. Ela é lida de novo em até 1 minuto.",
    );
  }

  function tirar(l: AgendaLigada) {
    if (
      !confirm(
        `Tirar ${l.nome} do Mago OS? Os eventos que vieram dela saem da sua agenda aqui (no Google, nada muda).`,
      )
    )
      return;
    void agir("DELETE", `/integracoes/agendas/${l.id}`, undefined, `A agenda ${l.nome} saiu.`);
  }

  if (falhou) return <p className="text-sm text-alerta">{falhou}</p>;
  if (!agendas) return <p className="text-sm text-texto-2">Lendo as agendas...</p>;
  const temCompleta = agendas.some((a) => a.ligada?.modo === "completa");
  return (
    <div className="grid gap-2 border-t border-linha pt-2">
      <span className="flex items-center gap-2 text-sm font-medium">
        <CalendarDays className="size-4 text-texto-2" />
        Agendas desta conta
      </span>
      <ul className="grid gap-2">
        {agendas.map((a) => {
          const l = a.ligada;
          return (
            <li key={a.idNoGoogle} className="grid gap-1 text-sm">
              <span className="flex flex-wrap items-center gap-2">
                <span
                  aria-hidden
                  className="inline-block size-3 rounded-full border border-linha"
                  style={a.cor ? { backgroundColor: a.cor } : undefined}
                />
                <span className="font-medium">{a.nome}</span>
                {l?.principal && <span className="text-xs text-ok">Principal</span>}
                {!a.podeEscrever && <span className="text-xs text-texto-2">Só leitura</span>}
              </span>
              <span className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1">
                  <span className="sr-only">Como a agenda {a.nome} entra</span>
                  <select
                    className="rounded-md border border-linha bg-cartao px-2 py-1"
                    value={l?.modo ?? "fora"}
                    disabled={ocupado}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === "fora") {
                        if (l) tirar(l);
                      } else if (l) mudarModo(l, v as ModoDaAgenda);
                      else ligar(a, v as ModoDaAgenda);
                    }}
                  >
                    <option value="fora">Não entra</option>
                    <option value="completa">{NOMES_DOS_MODOS.completa}</option>
                    <option value="so_ocupado">{NOMES_DOS_MODOS.so_ocupado}</option>
                  </select>
                </label>
                {l && l.modo === "completa" && a.podeEscrever && !l.principal && (
                  <Button
                    size="pequeno"
                    variant="contorno"
                    disabled={ocupado}
                    onClick={() =>
                      void agir(
                        "POST",
                        `/integracoes/agendas/${l.id}`,
                        { principal: true },
                        `Os eventos do Mago OS vão para ${l.nome} a partir de agora.`,
                      )
                    }
                  >
                    Tornar principal
                  </Button>
                )}
                {l && (
                  <Button
                    size="pequeno"
                    variant="fantasma"
                    disabled={ocupado}
                    onClick={() =>
                      void agir(
                        "POST",
                        `/integracoes/agendas/${l.id}/sincronizar`,
                        {},
                        `${l.nome} foi lida agora.`,
                      )
                    }
                  >
                    <RefreshCw className="size-3.5" />
                    Sincronizar agora
                  </Button>
                )}
              </span>
              {l && (
                <span className={`text-xs ${l.erro ? "text-alerta" : "text-texto-2"}`}>
                  {l.erro
                    ? `O Google recusou a leitura: ${l.erro}`
                    : l.sincronizadaEm
                      ? `Lida em ${new Date(l.sincronizadaEm).toLocaleString("pt-BR")}`
                      : "Ainda não foi lida."}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {temCompleta && <p className="text-xs text-texto-2">{AVISO_DA_COMPLETA}</p>}
      <p className="text-xs text-texto-2">
        A agenda principal recebe os eventos que você cria ou para os quais é convidado no Mago OS, sem e-mail
        de convite do Google. Das agendas só ocupado entram só os horários: o título e os detalhes ficam no
        Google.
      </p>
    </div>
  );
}
