/**
 * Os canais da cobrança e as regras da régua (M10-14, decisão 0097): o cartão "Regras da cobrança" em Financeiro >
 * Configurações (os canais da empresa, o silêncio, os dias da semana e o limite por semana, separados de vendas) e o
 * seletor que troca os canais no funil, no contrato e em cada passo da régua.
 */
import {
  CANAIS_DA_COBRANCA,
  type CanalDaCobranca,
  NOMES_DOS_CANAIS_DA_COBRANCA,
  NOMES_DOS_DIAS_DA_SEMANA,
  type RegrasDaCobranca,
} from "@mago-os/contratos";
import { useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

const seletor = "min-h-11 rounded-md border border-linha bg-cartao px-3 text-base";

/** As escolhas de canais de um seletor: vazio herda; os outros são a lista dos canais, separados por vírgula. */
const ESCOLHAS: { valor: string; nome: string }[] = [
  { valor: "whatsapp,email", nome: "WhatsApp e e-mail" },
  { valor: "whatsapp", nome: "Só WhatsApp ou chat do site" },
  { valor: "email", nome: "Só e-mail" },
];

/** Os canais de um valor do seletor (vazio: nulo, herda os de cima). */
export function canaisDoValor(valor: string): CanalDaCobranca[] | null {
  const canais = CANAIS_DA_COBRANCA.filter((c) => valor.split(",").includes(c));
  return canais.length ? canais : null;
}

/** Os canais em texto, como "WhatsApp ou chat do site e E-mail". */
export const nomesDosCanais = (canais: readonly CanalDaCobranca[]) =>
  canais
    .map((c) => NOMES_DOS_CANAIS_DA_COBRANCA[c])
    .join(" e ")
    .replace(" e E-mail", " e e-mail");

/** O seletor dos canais de um funil, contrato ou passo: a primeira opção herda (`herdar` diz de onde). */
export function SeletorDeCanais({
  id,
  rotulo,
  herdar,
  canais,
  aoMudar,
  name,
}: {
  id: string;
  rotulo: string;
  herdar: string;
  canais: readonly CanalDaCobranca[] | null | undefined;
  aoMudar?: (canais: CanalDaCobranca[] | null) => void;
  name?: string;
}) {
  const valor = canais?.length ? CANAIS_DA_COBRANCA.filter((c) => canais.includes(c)).join(",") : "";
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {rotulo}
      </label>
      <select
        id={id}
        name={name}
        className={seletor}
        {...(aoMudar
          ? { value: valor, onChange: (e) => aoMudar(canaisDoValor(e.target.value)) }
          : { defaultValue: valor })}
      >
        <option value="">{herdar}</option>
        {ESCOLHAS.map((e) => (
          <option key={e.valor} value={e.valor}>
            {e.nome}
          </option>
        ))}
      </select>
    </div>
  );
}

/** As regras da cobrança da empresa (Financeiro > Configurações). */
export function RegrasDaCobrancaCard({
  podeConfigurar,
  avisar,
}: {
  podeConfigurar: boolean;
  avisar: (m: Mensagem) => void;
}) {
  const [regras, setRegras] = useState<RegrasDaCobranca | null>(null);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    void pedir<{ regras: RegrasDaCobranca }>("GET", "/financeiro/regras-da-cobranca").then((r) =>
      setRegras(r.dados?.regras ?? null),
    );
  }, []);
  if (!regras) return null;

  const alternar = <T,>(lista: readonly T[], item: T, ligado: boolean): T[] =>
    ligado ? [...new Set([...lista, item])] : lista.filter((x) => x !== item);

  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!regras) return;
    if (!regras.canais.length) return avisar({ tipo: "erro", texto: "Deixe pelo menos um canal ligado." });
    if (!regras.diasDaSemana.length)
      return avisar({ tipo: "erro", texto: "Deixe pelo menos um dia da semana ligado." });
    setOcupado(true);
    const r = await pedir<{ regras: RegrasDaCobranca }>("POST", "/financeiro/regras-da-cobranca", {
      ...regras,
      diasDaSemana: [...regras.diasDaSemana].sort((a, b) => a - b),
    });
    setOcupado(false);
    if (r.ok && r.dados) {
      setRegras(r.dados.regras);
      avisar({ tipo: "ok", texto: "Regras da cobrança salvas." });
    } else avisar({ tipo: "erro", texto: r.mensagem ?? "Não deu para salvar as regras." });
  }

  return (
    <Card className="grid gap-3 p-4">
      <CardTitulo>Regras da cobrança</CardTitulo>
      <CardDescricao>
        Por onde a cobrança vai ao cliente (no aceite da proposta, na fatura do contrato e nos lembretes da
        régua) e quando a régua pode mandar. O funil, o contrato e cada passo da régua podem trocar os canais.
        Estas regras valem só para a cobrança: as de vendas ficam em Vendas &gt; Configurações.
      </CardDescricao>
      <form className="grid gap-3" onSubmit={(e) => void salvar(e)}>
        <fieldset className="grid gap-1" disabled={!podeConfigurar}>
          <legend className="text-sm font-medium">Canais</legend>
          {CANAIS_DA_COBRANCA.map((c) => (
            <label key={c} className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={regras.canais.includes(c)}
                onChange={(e) =>
                  setRegras({
                    ...regras,
                    canais: CANAIS_DA_COBRANCA.filter((x) =>
                      alternar(regras.canais, c, e.target.checked).includes(x),
                    ),
                  })
                }
              />
              {NOMES_DOS_CANAIS_DA_COBRANCA[c]}
            </label>
          ))}
          <p className="text-xs text-texto-2">
            Se um canal não serve para um cliente (sem conversa, sem e-mail), o lembrete sai pelos outros e a
            ficha da conta diz o motivo.
          </p>
        </fieldset>
        <div className="grid gap-3 md:grid-cols-3">
          <Campo
            id="regras-cobranca-silencio-inicio"
            type="time"
            rotulo="Silêncio a partir de"
            required
            disabled={!podeConfigurar}
            value={regras.silencioInicio}
            onChange={(e) => setRegras({ ...regras, silencioInicio: e.target.value })}
          />
          <Campo
            id="regras-cobranca-silencio-fim"
            type="time"
            rotulo="Silêncio até"
            required
            disabled={!podeConfigurar}
            value={regras.silencioFim}
            onChange={(e) => setRegras({ ...regras, silencioFim: e.target.value })}
          />
          <Campo
            id="regras-cobranca-limite"
            type="number"
            min={1}
            max={30}
            rotulo="Lembretes por cliente por semana"
            required
            disabled={!podeConfigurar}
            value={regras.limitePorSemana}
            onChange={(e) => setRegras({ ...regras, limitePorSemana: Number(e.target.value) })}
          />
        </div>
        <fieldset className="grid gap-1" disabled={!podeConfigurar}>
          <legend className="text-sm font-medium">Dias em que a régua pode mandar</legend>
          <div className="flex flex-wrap gap-x-4">
            {NOMES_DOS_DIAS_DA_SEMANA.map((nome, dia) => (
              <label key={nome} className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={regras.diasDaSemana.includes(dia)}
                  onChange={(e) =>
                    setRegras({
                      ...regras,
                      diasDaSemana: alternar(regras.diasDaSemana, dia, e.target.checked),
                    })
                  }
                />
                {nome}
              </label>
            ))}
          </div>
          <p className="text-xs text-texto-2">
            No silêncio e nos dias fora da lista, o lembrete espera. A mensagem da venda fechada e a da fatura
            não contam no limite, e a da fatura espera o fim do silêncio para sair pelo WhatsApp. No máximo um
            lembrete por cobrança por dia.
          </p>
        </fieldset>
        {podeConfigurar && (
          <Button type="submit" className="justify-self-start" disabled={ocupado}>
            Salvar regras
          </Button>
        )}
      </form>
    </Card>
  );
}
