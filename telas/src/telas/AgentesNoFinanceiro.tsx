/**
 * O teto de valor dos agentes no financeiro (M10-12, decisão 0095): em Financeiro > Configurações > Agentes. Quem vê o
 * financeiro vê o teto; só o administrador muda. Sem teto, tudo o que um agente decidir ou registrar vai para uma pessoa.
 */
import { dinheiroParaMostrar, type TetoDosAgentes } from "@mago-os/contratos";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { centavosDoTexto } from "./Catalogo";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

const paraOCampo = (centavos: number | null) =>
  centavos === null ? "" : (centavos / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 });

export function AgentesNoFinanceiro({
  administrador,
  avisar,
}: {
  administrador: boolean;
  avisar: (m: Mensagem) => void;
}) {
  const [teto, setTeto] = useState<TetoDosAgentes | null>(null);
  const [texto, setTexto] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const carregar = useCallback(async () => {
    const r = await pedir<TetoDosAgentes>("GET", "/financeiro/agentes/teto");
    if (!r.dados) return;
    setTeto(r.dados);
    setTexto(paraOCampo(r.dados.tetoCentavos));
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  if (!teto) return null;

  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const centavos = texto.trim() ? centavosDoTexto(texto) : null;
    if (texto.trim() && (centavos === null || centavos < 1))
      return avisar({ tipo: "erro", texto: "Escreva o teto em reais, como 150,00, ou deixe em branco." });
    setOcupado(true);
    const r = await pedir<TetoDosAgentes>("POST", "/financeiro/agentes/teto", { tetoCentavos: centavos });
    setOcupado(false);
    if (!r.ok || !r.dados)
      return avisar({ tipo: "erro", texto: r.mensagem ?? "Não deu para salvar o teto." });
    setTeto(r.dados);
    setTexto(paraOCampo(r.dados.tetoCentavos));
    avisar({
      tipo: "ok",
      texto:
        r.dados.tetoCentavos === null
          ? "Sem teto: tudo o que os agentes decidirem ou registrarem vai para uma pessoa aprovar."
          : `Teto salvo: até ${dinheiroParaMostrar(r.dados.tetoCentavos, "BRL")}, os agentes liberados agem sozinhos.`,
    });
  }

  return (
    <Card className="grid gap-3 p-4">
      <CardTitulo>Agentes no financeiro</CardTitulo>
      <CardDescricao>
        Os agentes só aprovam reembolsos e dão baixa quando o administrador libera essas ações nas regras de
        cada agente, em Agentes. Mesmo liberados, nunca passam da permissão de quem pede, ninguém decide o
        próprio reembolso, e o que passar do teto vai sempre para uma pessoa aprovar. Dar baixa só registra o
        pagamento: nenhum dinheiro sai.
      </CardDescricao>
      <p aria-live="polite">
        {teto.tetoCentavos === null
          ? "Sem teto: tudo vai para uma pessoa aprovar."
          : `Teto atual: ${dinheiroParaMostrar(teto.tetoCentavos, "BRL")} por decisão ou baixa.`}
        {teto.mudadaPorNome && teto.mudadaEm && (
          <span className="text-texto-2">
            {" "}
            Mudado por {teto.mudadaPorNome} em {new Date(teto.mudadaEm).toLocaleDateString("pt-BR")}.
          </span>
        )}
      </p>
      {administrador ? (
        <form className="grid gap-3 md:max-w-sm" onSubmit={(e) => void salvar(e)}>
          <Campo
            id="teto-dos-agentes"
            rotulo="Teto por decisão ou baixa (R$)"
            inputMode="decimal"
            placeholder="Sem teto"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
          <p className="text-sm text-texto-2">
            Em branco, tudo vai para uma pessoa. Valores em outra moeda sempre vão.
          </p>
          <Button type="submit" disabled={ocupado} className="justify-self-start">
            Salvar o teto
          </Button>
        </form>
      ) : (
        <p className="text-sm text-texto-2">Só o administrador muda o teto.</p>
      )}
    </Card>
  );
}
