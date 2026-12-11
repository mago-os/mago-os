/**
 * A página pública da proposta (M9-08, decisão 0076), aberta pelo link sem login: a empresa, os itens, o total, as
 * condições e a validade; o PDF; o aceite simples (o nome e o código que chega pela conversa) e a recusa com o motivo
 * opcional.
 */
import { type PropostaPublica as Dados, precoParaMostrar, textoDoPagamento } from "@mago-os/contratos";
import { CheckCircle2, FileText } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

const dia = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR");

export function PropostaPublica({ codigo }: { codigo: string }) {
  const base = `/publico/propostas/${encodeURIComponent(codigo)}`;
  const [dados, setDados] = useState<Dados | null | undefined>(undefined);
  const [nome, setNome] = useState("");
  const [codigoDoAceite, setCodigoDoAceite] = useState("");
  const [pedido, setPedido] = useState<string | null>(null);
  const [recusando, setRecusando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [mensagem, setMensagem] = useState<Mensagem>(null);

  const carregar = useCallback(async () => {
    const r = await pedir<{ proposta: Dados }>("GET", base);
    setDados(r.ok ? (r.dados?.proposta ?? null) : null);
  }, [base]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  useEffect(() => {
    const anterior = document.title;
    if (dados) document.title = `Proposta Nº ${dados.numero} · ${dados.empresa.nome}`;
    return () => {
      document.title = anterior;
    };
  }, [dados]);

  if (dados === undefined) return <main className="min-h-dvh" aria-busy="true" />;
  if (dados === null)
    return (
      <main className="mx-auto grid max-w-xl gap-2 px-4 py-16 text-center">
        <h1 className="text-xl font-semibold">Proposta não encontrada</h1>
        <p className="text-texto-2">
          O link venceu ou foi trocado por uma versão nova. Peça o link de novo à empresa.
        </p>
      </main>
    );

  async function pedirCodigo(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const r = await pedir<{ por: string }>("POST", `${base}/codigo`, { nome: nome.trim() });
    if (r.ok && r.dados) {
      setPedido(r.dados.por);
      setMensagem({ tipo: "ok", texto: `Mandamos o código para ${r.dados.por}. Ele vale por 10 minutos.` });
    } else setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu para mandar o código agora." });
  }
  async function aceitar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const r = await pedir("POST", `${base}/aceitar`, { nome: nome.trim(), codigo: codigoDoAceite.trim() });
    if (r.ok) {
      setMensagem({ tipo: "ok", texto: "Proposta aceita. Obrigado! A empresa já foi avisada." });
      void carregar();
    } else setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu para aceitar agora." });
  }
  async function recusar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const r = await pedir("POST", `${base}/recusar`, motivo.trim() ? { motivo: motivo.trim() } : {});
    if (r.ok) {
      setRecusando(false);
      setMensagem({ tipo: "ok", texto: "Recusa registrada. A empresa foi avisada." });
      void carregar();
    } else setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
  }

  const podeResponder = dados.situacao === "vista" || dados.situacao === "enviada";
  return (
    <main className="mx-auto grid max-w-2xl gap-4 px-4 py-6 md:py-10">
      <header className="flex items-center justify-between gap-3">
        {dados.empresa.temLogo ? (
          <img
            src={`/api${base}/logo`}
            alt={dados.empresa.nome}
            className="max-h-12 max-w-40 object-contain"
          />
        ) : (
          <span className="text-lg font-semibold">{dados.empresa.nome}</span>
        )}
        <a
          className="inline-flex items-center gap-1 text-sm underline-offset-2 hover:underline"
          href={`/api${base}/pdf`}
          target="_blank"
          rel="noreferrer"
        >
          <FileText className="size-4" />
          Baixar o PDF
        </a>
      </header>
      <div className="grid gap-1">
        <h1 className="text-2xl font-bold tracking-tight">
          Proposta Nº {dados.numero}
          {dados.versao > 1 ? ` (versão ${dados.versao})` : ""}
        </h1>
        <p className="text-texto-2">
          {dados.titulo} · para {dados.contatoNome} · válida até {dia(dados.validaAte)}
        </p>
      </div>
      <Card className="gap-0 p-0">
        <ul>
          {dados.itens.map((i) => (
            <li
              key={i.itemId}
              className="flex flex-wrap items-start gap-3 border-t border-linha px-4 py-3 first:border-t-0"
            >
              <div className="grid min-w-0 flex-1 gap-0.5">
                <span className="font-medium">{i.nome}</span>
                {i.descricao && <span className="text-xs text-texto-2">{i.descricao}</span>}
              </div>
              <span className="text-sm text-texto-2">
                {i.quantidade.toLocaleString("pt-BR")} ×{" "}
                {precoParaMostrar(i.precoCentavos, dados.moeda, "avulso")}
                {i.descontoPorcento ? ` · ${i.descontoPorcento.toLocaleString("pt-BR")}% de desconto` : ""}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex justify-end border-t border-linha px-4 py-3 text-lg font-semibold">
          Total: {precoParaMostrar(dados.valorCentavos, dados.moeda, "avulso")}
        </div>
      </Card>
      <Card className="gap-1">
        <CardTitulo>Pagamento</CardTitulo>
        <p className="text-sm">{textoDoPagamento(dados.pagamento, dados.valorCentavos, dados.moeda)}</p>
      </Card>
      {dados.condicoes.trim() && (
        <Card className="gap-1">
          <CardTitulo>Condições</CardTitulo>
          <p className="whitespace-pre-line text-sm">{dados.condicoes}</p>
        </Card>
      )}
      {mensagem && <Aviso {...mensagem} />}
      {dados.situacao === "aceita" && (
        <p className="flex items-center gap-2 font-medium text-ok-texto">
          <CheckCircle2 className="size-5" />
          Proposta aceita{dados.aceitaEm ? ` em ${new Date(dados.aceitaEm).toLocaleString("pt-BR")}` : ""}.
        </p>
      )}
      {dados.situacao === "recusada" && <p className="font-medium text-texto-2">Proposta recusada.</p>}
      {podeResponder && (
        <Card className="gap-3">
          <CardTitulo>Aceitar a proposta</CardTitulo>
          {dados.codigoPor ? (
            <>
              <p className="text-sm text-texto-2">
                Confirme o seu nome. Vamos mandar um código de 6 dígitos para {dados.codigoPor}.
              </p>
              <form className="grid gap-2" onSubmit={(e) => void pedirCodigo(e)}>
                <Campo
                  id="aceite-nome"
                  rotulo="Seu nome completo"
                  required
                  maxLength={200}
                  autoComplete="name"
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                />
                <Button
                  type="submit"
                  variant={pedido ? "contorno" : "principal"}
                  className="justify-self-start"
                >
                  {pedido ? "Mandar outro código" : "Receber o código"}
                </Button>
              </form>
              {pedido && (
                <form className="grid gap-2" onSubmit={(e) => void aceitar(e)}>
                  <Campo
                    id="aceite-codigo"
                    rotulo="Código que chegou na conversa"
                    required
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    value={codigoDoAceite}
                    onChange={(e) => setCodigoDoAceite(e.target.value.replace(/\D/g, ""))}
                  />
                  <Button type="submit" className="justify-self-start">
                    Aceitar a proposta
                  </Button>
                  <p className="text-xs text-texto-3">
                    Ao aceitar, registramos o seu nome, o código confirmado, a data e a hora, o IP e o
                    navegador, junto com a impressão digital do PDF desta proposta.
                  </p>
                </form>
              )}
            </>
          ) : (
            <p className="text-sm text-texto-2">
              Para aceitar, peça à empresa para mandar a proposta pela conversa com você.
            </p>
          )}
          {!recusando ? (
            <Button variant="fantasma" className="justify-self-start" onClick={() => setRecusando(true)}>
              Recusar a proposta
            </Button>
          ) : (
            <form className="grid gap-2" onSubmit={(e) => void recusar(e)}>
              <label className="grid gap-1.5 text-sm">
                <span className="font-medium">Motivo (opcional)</span>
                <textarea
                  className="rounded-md border border-linha bg-cartao p-2 text-base"
                  rows={2}
                  maxLength={1000}
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                />
              </label>
              <div className="flex gap-2">
                <Button type="submit" variant="contorno">
                  Recusar
                </Button>
                <Button type="button" variant="fantasma" onClick={() => setRecusando(false)}>
                  Cancelar
                </Button>
              </div>
            </form>
          )}
        </Card>
      )}
      <p className="text-center text-xs text-texto-3">Proposta enviada pelo Mago OS.</p>
    </main>
  );
}
