/**
 * A cobrança de um lançamento a receber (M10-05, decisão 0088), na ficha do lançamento: gerar no Asaas (boleto, Pix,
 * cartão ou o cliente escolhe), copiar o link, a segunda via com o vencimento novo e cancelar, mais as antigas. A
 * situação vem dos avisos do Asaas. Gerar e cancelar pedem o segundo fator (o servidor confere).
 */
import {
  COBRANCA_EM_ANDAMENTO,
  type Cobranca,
  dinheiroParaMostrar,
  FORMAS_DE_PAGAMENTO,
  type FormaDePagamento,
  type Lancamento,
  type SituacaoDeCobranca,
} from "@mago-os/contratos";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { pedir } from "@/tarefas";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

export const NOMES_DAS_FORMAS: Record<FormaDePagamento, string> = {
  boleto: "Boleto",
  pix: "Pix",
  cartao: "Cartão de crédito",
  o_cliente_escolhe: "O cliente escolhe",
};
export const NOMES_DAS_SITUACOES_DA_COBRANCA: Record<SituacaoDeCobranca, string> = {
  gerada: "Gerada",
  vista: "Vista pelo cliente",
  vencida: "Vencida",
  confirmada: "Confirmada",
  paga: "Paga",
  em_analise: "Em análise no Asaas",
  estornada: "Estornada",
  cancelada: "Cancelada",
};

const dia = (iso: string) => iso.split("-").reverse().join("/");
const hoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const PODE_MEXER: readonly SituacaoDeCobranca[] = ["gerada", "vista", "vencida"];

export function CobrancaDoLancamento({
  l,
  podeEditar,
  avisar,
}: {
  l: Lancamento;
  podeEditar: boolean;
  avisar: (m: Mensagem) => void;
}) {
  const [cobrancas, setCobrancas] = useState<Cobranca[] | null>(null);
  const [acao, setAcao] = useState<"gerar" | "segunda" | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    const r = await pedir<{ cobrancas: Cobranca[] }>("GET", `/financeiro/lancamentos/${l.id}/cobrancas`);
    if (r.ok && r.dados) setCobrancas(r.dados.cobrancas);
  }, [l.id]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  if (!cobrancas) return null;
  const atual = cobrancas.find((c) => COBRANCA_EM_ANDAMENTO.includes(c.situacao)) ?? null;
  const antigas = cobrancas.filter((c) => c !== atual);
  const aberto = l.situacao === "em_aberto" || l.situacao === "atrasado";
  if (!atual && antigas.length === 0 && !(podeEditar && aberto)) return null;

  async function enviar(caminho: string, corpo: unknown, sucesso: string) {
    setOcupado(true);
    const r = await pedir<{ cobranca: Cobranca }>("POST", caminho, corpo);
    setOcupado(false);
    if (!r.ok || !r.dados) {
      avisar({ tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." });
      return;
    }
    avisar({ tipo: "ok", texto: sucesso });
    setAcao(null);
    await carregar();
  }

  async function copiar(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      avisar({ tipo: "ok", texto: "Link copiado." });
    } catch {
      avisar({ tipo: "erro", texto: "Não consegui copiar. Abra o link e copie do navegador." });
    }
  }

  return (
    <section className="grid gap-2" aria-label="Cobrança">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">Cobrança</h3>
        {podeEditar && aberto && !atual && (
          <Button className="ml-auto" variant="contorno" disabled={ocupado} onClick={() => setAcao("gerar")}>
            Gerar cobrança
          </Button>
        )}
      </div>
      {atual && (
        <div className="grid gap-2 rounded-md border border-linha p-3 text-sm">
          <p>
            <span className="font-medium">{NOMES_DAS_SITUACOES_DA_COBRANCA[atual.situacao]}</span> ·{" "}
            {NOMES_DAS_FORMAS[atual.forma]} · {dinheiroParaMostrar(atual.valorCentavos, atual.moeda)} · vence
            em {dia(atual.vencimento)}
            {atual.pagaEm ? ` · paga em ${dia(atual.pagaEm)}` : ""}
          </p>
          <div className="flex flex-wrap gap-2">
            {atual.link && (
              <>
                <Button variant="contorno" onClick={() => void copiar(atual.link as string)}>
                  Copiar link de pagamento
                </Button>
                <a
                  className="inline-flex h-11 items-center px-2 font-medium text-tinta underline"
                  href={atual.link}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  Abrir no Asaas
                </a>
              </>
            )}
            {atual.boleto && (
              <a
                className="inline-flex h-11 items-center px-2 font-medium text-tinta underline"
                href={atual.boleto}
                target="_blank"
                rel="noreferrer noopener"
              >
                Boleto em PDF
              </a>
            )}
            {podeEditar && PODE_MEXER.includes(atual.situacao) && (
              <>
                <Button variant="contorno" disabled={ocupado} onClick={() => setAcao("segunda")}>
                  Segunda via
                </Button>
                <Button
                  variant="contorno"
                  disabled={ocupado}
                  onClick={() => {
                    if (window.confirm("Cancelar esta cobrança no Asaas? O link deixa de funcionar."))
                      void enviar(`/financeiro/cobrancas/${atual.id}/cancelar`, {}, "Cobrança cancelada.");
                  }}
                >
                  Cancelar cobrança
                </Button>
              </>
            )}
          </div>
        </div>
      )}
      {acao === "gerar" && (
        <form
          className="grid gap-3 rounded-md border border-linha p-3 md:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const vencimento = String(f.get("vencimento") ?? "");
            void enviar(
              `/financeiro/lancamentos/${l.id}/cobrancas`,
              { forma: String(f.get("forma")), ...(vencimento ? { vencimento } : {}) },
              "Cobrança gerada no Asaas.",
            );
          }}
        >
          <label className="grid gap-1 text-sm font-medium" htmlFor="cobranca-forma">
            Forma de pagamento
            <select
              id="cobranca-forma"
              name="forma"
              className="h-11 rounded-md border border-linha bg-cartao px-3 text-base"
            >
              {FORMAS_DE_PAGAMENTO.map((f) => (
                <option key={f} value={f}>
                  {NOMES_DAS_FORMAS[f]}
                </option>
              ))}
            </select>
          </label>
          <Campo
            id="cobranca-vencimento"
            name="vencimento"
            rotulo="Vencimento"
            type="date"
            min={hoje()}
            defaultValue={[hoje(), l.vencimento].sort().at(-1)}
          />
          <div className="flex items-end justify-end gap-2">
            <Button type="button" variant="contorno" onClick={() => setAcao(null)}>
              Voltar
            </Button>
            <Button type="submit" disabled={ocupado}>
              Gerar
            </Button>
          </div>
        </form>
      )}
      {acao === "segunda" && atual && (
        <form
          className="grid gap-3 rounded-md border border-linha p-3 md:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void enviar(
              `/financeiro/cobrancas/${atual.id}/segunda-via`,
              { vencimento: String(f.get("vencimento")) },
              "Segunda via gerada. A anterior foi cancelada no Asaas.",
            );
          }}
        >
          <Campo
            id="segunda-via-vencimento"
            name="vencimento"
            rotulo="Novo vencimento"
            type="date"
            min={hoje()}
            defaultValue={hoje()}
            required
          />
          <div className="flex items-end justify-end gap-2 md:col-span-2">
            <Button type="button" variant="contorno" onClick={() => setAcao(null)}>
              Voltar
            </Button>
            <Button type="submit" disabled={ocupado}>
              Gerar segunda via
            </Button>
          </div>
        </form>
      )}
      {antigas.length > 0 && (
        <ul className="grid gap-1 text-sm text-texto-2">
          {antigas.map((c) => (
            <li key={c.id}>
              {NOMES_DAS_SITUACOES_DA_COBRANCA[c.situacao]} · {NOMES_DAS_FORMAS[c.forma]} · vencia em{" "}
              {dia(c.vencimento)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
