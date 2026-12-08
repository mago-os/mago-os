/**
 * O time de vendas do funil (M9-13, decisão 0080), no editor do funil em Vendas › Configurações: o agente geral (o SDR
 * ou outro agente de atendimento) e até cinco especialistas, com as etapas deste funil. Os canais que vendem pelo funil
 * são atendidos por este time; o funil sem time usa o do funil padrão.
 */
import { type Funil, MAXIMO_DE_ESPECIALISTAS, type TimeDeVendas } from "@mago-os/contratos";
import { useCallback, useEffect, useState } from "react";
import { type AgenteNaLista, listarAgentes } from "@/agentes";
import { Button } from "@/componentes/ui/button";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import {
  CamposDoEspecialista,
  type EspecialistaEmEdicao,
  lerEspecialistas,
  paraEdicao,
} from "./Especialistas";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

export function TimeDoFunil({ funil }: { funil: Funil }) {
  const [time, setTime] = useState<TimeDeVendas | null>(null);
  const [agentes, setAgentes] = useState<AgenteNaLista[]>([]);
  const [geral, setGeral] = useState("");
  const [lista, setLista] = useState<EspecialistaEmEdicao[]>([]);
  const [mudou, setMudou] = useState(false);
  const [mensagem, setMensagem] = useState<Mensagem>(null);

  // As etapas como texto: o objeto do funil pode mudar a cada desenho, e a lista recarregaria sem parar.
  const etapasDoFunil = funil.etapas.map((e) => e.id).join(",");
  const carregar = useCallback(async () => {
    const [t, a] = await Promise.all([
      pedir<{ time: TimeDeVendas }>("GET", `/vendas/funis/${funil.id}/time`),
      listarAgentes(),
    ]);
    const doFunil = t.dados?.time ?? null;
    setTime(doFunil);
    setAgentes((a.dados ?? []).filter((x) => x.papel === "atendimento" && x.situacao !== "desligado"));
    // O funil que usa o time padrão começa vazio: montar aqui cria o time próprio dele.
    const proprio = doFunil && !doFunil.usaOTimePadrao;
    setGeral(proprio ? (doFunil.agenteGeralId ?? "") : "");
    // Só as etapas deste funil (uma etapa de outro funil, de antes dos times, sai ao salvar).
    const doFunilIds = new Set(etapasDoFunil.split(","));
    setLista(
      proprio
        ? doFunil.especialistas.map((e) => ({
            ...paraEdicao(e),
            etapas: e.etapas.filter((x) => doFunilIds.has(x)),
          }))
        : [],
    );
    setMudou(false);
  }, [funil.id, etapasDoFunil]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  if (!time) return null;

  const nomeDo = (id: string | null) => agentes.find((a) => a.id === id)?.nome ?? "Agente";
  const livres = agentes.filter((a) => a.id !== geral && !lista.some((e) => e.agenteId === a.id));

  async function salvar() {
    const lidos = lerEspecialistas(lista, nomeDo);
    if ("erro" in lidos) return setMensagem({ tipo: "erro", texto: lidos.erro });
    const r = await pedir("POST", `/vendas/funis/${funil.id}/time`, {
      agenteGeralId: geral || null,
      // Sem agente geral, o time sai inteiro (os especialistas escondidos não vão junto).
      especialistas: geral ? lidos.especialistas : [],
    });
    setMensagem(
      r.ok
        ? {
            tipo: "ok",
            texto: geral
              ? "Time do funil salvo."
              : funil.padrao
                ? "O funil padrão ficou sem time: cada canal atende com o agente dele."
                : "O funil ficou sem time próprio e usa o do funil padrão.",
          }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    if (r.ok) void carregar();
  }

  return (
    <section className="grid gap-3 rounded-md border border-linha p-3" aria-label="Time de vendas do funil">
      <div className="grid gap-1">
        <h3 className="font-medium">Time de vendas</h3>
        <p className="text-sm text-texto-2">
          Quem atende os canais que vendem por este funil: o agente geral conversa com o cliente e passa ao
          especialista quando o assunto é dele ou o negócio chega a uma etapa dele.
        </p>
        <p className="text-sm text-texto-2">
          {time.canais.length > 0
            ? `Canais deste funil: ${time.canais.map((c) => c.nome).join(", ")}.`
            : "Nenhum canal vende por este funil ainda (escolha o funil em Configurações › Canais)."}
        </p>
        {time.usaOTimePadrao && (
          <p className="text-sm text-texto-2">
            {time.agenteGeralId
              ? `Sem time próprio, este funil usa o do funil padrão (${nomeDo(time.agenteGeralId)}). Escolha um agente geral para montar o time dele.`
              : "Sem time próprio. Nem o funil padrão tem time: cada canal atende com o agente dele."}
          </p>
        )}
      </div>
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Agente geral</span>
        <select
          aria-label="Agente geral do time"
          className="h-10 rounded-md border border-linha bg-cartao px-2"
          value={geral}
          onChange={(ev) => {
            setMudou(true);
            setGeral(ev.target.value);
            setLista((l) => l.filter((e) => e.agenteId !== ev.target.value));
          }}
        >
          <option value="">
            {funil.padrao
              ? "Nenhum (cada canal atende com o agente dele)"
              : "Nenhum (usa o time do funil padrão)"}
          </option>
          {agentes.map((a) => (
            <option key={a.id} value={a.id}>
              {a.nome}
            </option>
          ))}
        </select>
      </label>
      {geral &&
        lista.map((e, i) => (
          <CamposDoEspecialista
            key={e.agenteId}
            e={e}
            nome={nomeDo(e.agenteId)}
            funis={[funil]}
            mudar={(m) => {
              setMudou(true);
              setLista((l) => l.map((x, j) => (j === i ? { ...x, ...m } : x)));
            }}
            tirar={() => {
              setMudou(true);
              setLista((l) => l.filter((_, j) => j !== i));
            }}
            rotuloDeTirar="Tirar do time"
          />
        ))}
      {geral && lista.length < MAXIMO_DE_ESPECIALISTAS && livres.length > 0 && (
        <select
          aria-label="Adicionar especialista ao time"
          className="h-9 justify-self-start rounded-md border border-linha bg-cartao px-2 text-sm"
          value=""
          onChange={(ev) => {
            const agenteId = ev.target.value;
            if (!agenteId) return;
            setMudou(true);
            setLista((l) => [...l, { agenteId, assuntos: "", etapas: [], desconto: "", minimo: "" }]);
          }}
        >
          <option value="">Adicionar especialista...</option>
          {livres.map((a) => (
            <option key={a.id} value={a.id}>
              {a.nome}
            </option>
          ))}
        </select>
      )}
      {mudou && <p className="text-sm text-alerta-texto">Há mudanças não salvas no time.</p>}
      {mensagem && <Aviso {...mensagem} />}
      <Button type="button" size="pequeno" className="justify-self-start" onClick={() => void salvar()}>
        Salvar time
      </Button>
    </section>
  );
}
