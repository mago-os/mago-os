/**
 * O custo de IA de uma tarefa ou de um projeto (M12-12, decisão 0130): o dos agentes internos que trabalharam nela e
 * o informado pelos agentes externos (na conta deles), separados. Só para quem vê os custos; some quando não há custo.
 */
import type { CustoDeIa as Custo } from "@mago-os/contratos";
import { useEffect, useState } from "react";
import { pedir } from "@/tarefas";
import { dolares } from "./Custos";

export function CustoDeIa({ caminho }: { caminho: string }) {
  const [custo, setCusto] = useState<Custo | null>(null);
  useEffect(() => {
    let vivo = true;
    void pedir<Custo>("GET", caminho).then((r) => vivo && setCusto(r.ok && r.dados ? r.dados : null));
    return () => {
      vivo = false;
    };
  }, [caminho]);
  if (!custo) return null;
  const total = custo.internos.custo + custo.informado.custo;
  if (total === 0 && custo.internos.tokens + custo.informado.tokens === 0) return null;
  const partes = [
    custo.internos.custo > 0 || custo.internos.tokens > 0
      ? `agentes internos ${dolares(custo.internos.custo)}`
      : null,
    custo.informado.custo > 0 || custo.informado.tokens > 0
      ? `informado pelos agentes externos ${dolares(custo.informado.custo)}`
      : null,
  ].filter(Boolean);
  return (
    <p className="text-sm" data-custo-de-ia>
      <span className="text-texto-2">Custo de IA:</span> <span className="font-medium">{dolares(total)}</span>
      {partes.length > 0 && <span className="text-texto-2"> ({partes.join(" · ")})</span>}
      {custo.semPreco && <span className="text-texto-2"> · algum modelo sem preço (usou o maior)</span>}
    </p>
  );
}
