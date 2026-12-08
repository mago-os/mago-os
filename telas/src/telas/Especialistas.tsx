/**
 * Os campos de um agente especialista (assuntos, etapas do funil e limites de negociação), usados na lista do canal
 * (M9-07) e no time de vendas do funil (M9-13).
 */
import type { EspecialistaDoCanal, Funil } from "@mago-os/contratos";
import { Trash2 } from "lucide-react";
import { Button } from "@/componentes/ui/button";
import { centavosDoTexto } from "./Catalogo";

/** Um especialista como a tela edita: os assuntos e os valores em texto. */
export interface EspecialistaEmEdicao {
  agenteId: string;
  assuntos: string;
  etapas: string[];
  desconto: string;
  minimo: string;
}

export const paraEdicao = (e: EspecialistaDoCanal): EspecialistaEmEdicao => ({
  agenteId: e.agenteId,
  assuntos: e.assuntos.join(", "),
  etapas: e.etapas,
  desconto: e.descontoMaximoPorcento === null ? "" : String(e.descontoMaximoPorcento).replace(".", ","),
  minimo:
    e.valorMinimoCentavos === null
      ? ""
      : (e.valorMinimoCentavos / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 }),
});

/** Os especialistas da tela no formato do contrato, ou o primeiro valor que não dá para ler. */
export function lerEspecialistas(
  lista: EspecialistaEmEdicao[],
  nomeDo: (id: string) => string,
): { especialistas: EspecialistaDoCanal[] } | { erro: string } {
  const especialistas: EspecialistaDoCanal[] = [];
  for (const e of lista) {
    const desconto = e.desconto.trim() ? Number(e.desconto.replace(",", ".")) : null;
    if (desconto !== null && (!Number.isFinite(desconto) || desconto < 0 || desconto > 100))
      return { erro: `O desconto máximo de ${nomeDo(e.agenteId)} vai de 0 a 100.` };
    const minimo = e.minimo.trim() ? centavosDoTexto(e.minimo) : null;
    if (e.minimo.trim() && minimo === null)
      return { erro: `Escreva o valor mínimo de ${nomeDo(e.agenteId)}, por exemplo 1.500,00.` };
    especialistas.push({
      agenteId: e.agenteId,
      assuntos: [
        ...new Set(
          e.assuntos
            .split(",")
            .map((x) => x.trim().slice(0, 60))
            .filter((x) => x.length > 0),
        ),
      ].slice(0, 20),
      etapas: e.etapas,
      descontoMaximoPorcento: desconto === null ? null : Math.round(desconto * 100) / 100,
      valorMinimoCentavos: minimo,
    });
  }
  return { especialistas };
}

/**
 * Os campos de um especialista (assuntos, etapas e limites), no canal e no time do funil. As etapas vêm dos funis
 * dados (no time, só o funil dele).
 */
export function CamposDoEspecialista({
  e,
  nome,
  funis,
  mudar,
  tirar,
  rotuloDeTirar,
}: {
  e: EspecialistaEmEdicao;
  nome: string;
  funis: Funil[];
  mudar: (m: Partial<EspecialistaEmEdicao>) => void;
  tirar: () => void;
  rotuloDeTirar: string;
}) {
  return (
    <fieldset className="grid gap-2 rounded-md border border-linha p-3">
      <legend className="px-1 font-medium">{nome}</legend>
      <label className="grid gap-1">
        <span>Assuntos que atende (separados por vírgula)</span>
        <input
          className="h-10 rounded-md border border-linha bg-cartao px-3"
          placeholder="desconto, prazo de pagamento"
          value={e.assuntos}
          onChange={(ev) => mudar({ assuntos: ev.target.value })}
        />
      </label>
      <div className="grid gap-1">
        <span>Etapas do funil em que entra</span>
        {funis.map((f) => (
          <div key={f.id} className="flex flex-wrap items-center gap-3">
            {funis.length > 1 && <span className="text-texto-2">{f.nome}:</span>}
            {f.etapas
              .filter((et) => et.tipo === "aberta")
              .map((et) => (
                <label key={et.id} className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={e.etapas.includes(et.id)}
                    onChange={(ev) =>
                      mudar({
                        etapas: ev.target.checked
                          ? [...e.etapas, et.id]
                          : e.etapas.filter((x) => x !== et.id),
                      })
                    }
                  />
                  {et.nome}
                </label>
              ))}
          </div>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid gap-1">
          <span>Desconto máximo sem aprovação (%)</span>
          <input
            className="h-10 rounded-md border border-linha bg-cartao px-3"
            inputMode="decimal"
            placeholder="vazio: sempre pede aprovação"
            value={e.desconto}
            onChange={(ev) => mudar({ desconto: ev.target.value })}
          />
        </label>
        <label className="grid gap-1">
          <span>Valor mínimo do negócio (BRL)</span>
          <input
            className="h-10 rounded-md border border-linha bg-cartao px-3"
            inputMode="decimal"
            placeholder="vazio: sem valor mínimo"
            value={e.minimo}
            onChange={(ev) => mudar({ minimo: ev.target.value })}
          />
        </label>
      </div>
      <Button type="button" size="pequeno" variant="fantasma" className="justify-self-start" onClick={tirar}>
        <Trash2 />
        {rotuloDeTirar}
      </Button>
    </fieldset>
  );
}
