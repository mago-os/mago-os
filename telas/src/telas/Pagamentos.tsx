/**
 * Financeiro > Configurações > Pagamentos (M10-04, decisão 0087): a conta da empresa no Asaas. Passo a passo para
 * pegar a chave, escolher o ambiente, testar a conexão, ligar ou desligar as notificações do próprio Asaas e ver os
 * últimos avisos recebidos. A chave nunca volta do servidor (só os 4 últimos caracteres). Configurar pede "aprovar"
 * no financeiro e o segundo fator; quem só vê os dados sensíveis vê a situação.
 */
import {
  type AmbienteDoGateway,
  type AvisoRecebido,
  type ContaDePagamentos,
  dinheiroParaMostrar,
  type TesteDaContaDePagamentos,
} from "@mago-os/contratos";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

const NOMES_DAS_SITUACOES: Record<ContaDePagamentos["situacao"], string> = {
  ligada: "Ligada",
  com_falha: "Com falha",
  desligada: "Desligada",
};
const NOMES_DOS_AMBIENTES: Record<AmbienteDoGateway, string> = {
  testes: "Testes (sandbox, sem dinheiro de verdade)",
  producao: "Produção",
};
const NOMES_DOS_AVISOS: Record<AvisoRecebido["situacao"], string> = {
  recebido: "recebido",
  processado: "processado",
  ignorado: "ignorado",
  falhou: "falhou",
};

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

function textoDoTeste(t: TesteDaContaDePagamentos) {
  return t.ok && t.saldoCentavos !== null
    ? `${t.mensagem} Saldo disponível no Asaas: ${dinheiroParaMostrar(t.saldoCentavos, "BRL")}.`
    : t.mensagem;
}

function Ligar({
  conta,
  aoLigar,
  aoCancelar,
  avisar,
}: {
  conta: ContaDePagamentos | null;
  aoLigar: () => void;
  aoCancelar: (() => void) | null;
  avisar: (m: Mensagem) => void;
}) {
  const [enviando, setEnviando] = useState(false);
  const [ambiente, setAmbiente] = useState<AmbienteDoGateway>(conta?.ambiente ?? "testes");

  async function enviar(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const dados = new FormData(evento.currentTarget);
    setEnviando(true);
    const r = await pedir<{ conta: ContaDePagamentos; teste: TesteDaContaDePagamentos }>(
      "POST",
      "/financeiro/pagamentos",
      {
        gateway: "asaas",
        ambiente,
        chave: String(dados.get("chave") ?? "").trim(),
        notificacoesDoGateway: dados.get("notificacoes") === "on",
      },
    );
    setEnviando(false);
    if (!r.ok || !r.dados)
      return avisar({ tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." });
    avisar({ tipo: "ok", texto: `Asaas ligado. ${textoDoTeste(r.dados.teste)}` });
    aoLigar();
  }

  return (
    <Card className="grid gap-4">
      <div className="grid gap-1">
        <CardTitulo>{conta ? "Trocar a chave do Asaas" : "Ligar o Asaas"}</CardTitulo>
        <CardDescricao>
          A conta e as tarifas são da sua empresa no Asaas. O Mago OS gera as cobranças e dá baixa sozinho
          quando o pagamento cai.
        </CardDescricao>
      </div>
      <ol className="grid list-decimal gap-1 pl-5 text-sm text-texto-2">
        <li>Entre na sua conta do Asaas (ou crie uma em asaas.com; para testar, use o sandbox).</li>
        <li>Abra Integrações e depois Chaves de API, e gere uma chave nova.</li>
        <li>Copie a chave e cole aqui. Ela fica guardada cifrada e não aparece de novo.</li>
        <li>
          O Mago OS testa a chave e cadastra sozinho no Asaas o endereço que recebe os avisos de pagamento.
        </li>
      </ol>
      <form onSubmit={enviar} className="grid gap-3" aria-label="Ligar o Asaas">
        <fieldset className="grid gap-1.5">
          <legend className="text-sm font-medium">Ambiente</legend>
          {(["testes", "producao"] as const).map((a) => (
            <label key={a} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="ambiente"
                value={a}
                checked={ambiente === a}
                onChange={() => setAmbiente(a)}
              />
              {NOMES_DOS_AMBIENTES[a]}
            </label>
          ))}
        </fieldset>
        <Campo
          id="pagamentos-chave"
          name="chave"
          rotulo="Chave de API do Asaas"
          type="password"
          autoComplete="off"
          required
          minLength={20}
          maxLength={400}
        />
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="notificacoes" defaultChecked={conta?.notificacoesDoGateway ?? false} />
          <span>
            O Asaas também manda as notificações dele aos clientes (e-mail e SMS de cobrança). Desligado, só a
            régua do Mago OS fala com o cliente, sem mensagem em dobro.
          </span>
        </label>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={enviando}>
            {enviando ? "Testando..." : "Testar e ligar"}
          </Button>
          {aoCancelar && (
            <Button type="button" variant="contorno" onClick={aoCancelar}>
              Cancelar
            </Button>
          )}
        </div>
      </form>
    </Card>
  );
}

export function Pagamentos({
  podeConfigurar,
  avisar,
}: {
  podeConfigurar: boolean;
  avisar: (m: Mensagem) => void;
}) {
  const [contas, setContas] = useState<ContaDePagamentos[] | null>(null);
  const [avisos, setAvisos] = useState<AvisoRecebido[]>([]);
  const [trocando, setTrocando] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    const r = await pedir<{ contas: ContaDePagamentos[]; avisos: AvisoRecebido[] }>(
      "GET",
      "/financeiro/pagamentos",
    );
    if (!r.ok || !r.dados)
      return avisar({ tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." });
    setContas(r.dados.contas);
    setAvisos(r.dados.avisos);
  }, [avisar]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  if (!contas) return <p className="text-texto-2">Carregando...</p>;
  const conta = contas.find((c) => c.gateway === "asaas") ?? null;
  const ligada = conta && conta.situacao !== "desligada";

  async function acao(caminho: string, corpo: unknown, sucesso: string) {
    if (!conta) return;
    setOcupado(true);
    const r = await pedir<{ conta: ContaDePagamentos; teste?: TesteDaContaDePagamentos }>(
      "POST",
      `/financeiro/pagamentos/${conta.id}${caminho}`,
      corpo,
    );
    setOcupado(false);
    if (!r.ok || !r.dados)
      return avisar({ tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." });
    const t = r.dados.teste;
    avisar(t ? { tipo: t.ok ? "ok" : "erro", texto: textoDoTeste(t) } : { tipo: "ok", texto: sucesso });
    await carregar();
  }

  if (!ligada || trocando)
    return podeConfigurar ? (
      <Ligar
        conta={conta}
        aoLigar={() => {
          setTrocando(false);
          void carregar();
        }}
        aoCancelar={trocando ? () => setTrocando(false) : null}
        avisar={avisar}
      />
    ) : (
      <Card>
        <CardTitulo>Asaas</CardTitulo>
        <CardDescricao>O Asaas não está ligado. Quem configura o financeiro pode ligar aqui.</CardDescricao>
      </Card>
    );

  return (
    <div className="grid gap-4">
      <Card className="grid gap-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="grid gap-1">
            <CardTitulo>Asaas</CardTitulo>
            <CardDescricao>
              {NOMES_DAS_SITUACOES[conta.situacao]} · {NOMES_DOS_AMBIENTES[conta.ambiente]} · chave terminada
              em {conta.finalDaChave}
            </CardDescricao>
          </div>
          <span
            className={
              conta.situacao === "ligada"
                ? "rounded-full bg-ok/10 px-2 py-0.5 text-sm text-ok"
                : "rounded-full bg-perigo/10 px-2 py-0.5 text-sm text-perigo"
            }
          >
            {NOMES_DAS_SITUACOES[conta.situacao]}
          </span>
        </div>
        {conta.falha && (
          <p role="alert" className="text-sm text-perigo">
            {conta.falha}
            {conta.falhandoDesde ? ` (desde ${quando(conta.falhandoDesde)})` : ""}
          </p>
        )}
        <dl className="grid gap-1 text-sm">
          <div>
            <dt className="inline font-medium">Endereço dos avisos: </dt>
            <dd className="inline break-all text-texto-2">{conta.enderecoDosAvisos}</dd>
          </div>
          <div>
            <dt className="inline font-medium">Último aviso: </dt>
            <dd className="inline text-texto-2">
              {conta.ultimoAvisoEm ? quando(conta.ultimoAvisoEm) : "nenhum ainda"}
            </dd>
          </div>
          <div>
            <dt className="inline font-medium">Notificações do próprio Asaas aos clientes: </dt>
            <dd className="inline text-texto-2">{conta.notificacoesDoGateway ? "ligadas" : "desligadas"}</dd>
          </div>
        </dl>
        {podeConfigurar && (
          <div className="flex flex-wrap gap-2">
            <Button variant="contorno" disabled={ocupado} onClick={() => void acao("/testar", {}, "")}>
              Testar conexão
            </Button>
            <Button
              variant="contorno"
              disabled={ocupado}
              onClick={() =>
                void acao(
                  "",
                  { notificacoesDoGateway: !conta.notificacoesDoGateway },
                  conta.notificacoesDoGateway
                    ? "As notificações do Asaas foram desligadas."
                    : "As notificações do Asaas foram ligadas.",
                )
              }
            >
              {conta.notificacoesDoGateway ? "Desligar notificações do Asaas" : "Ligar notificações do Asaas"}
            </Button>
            <Button variant="contorno" disabled={ocupado} onClick={() => setTrocando(true)}>
              Trocar a chave
            </Button>
            <Button
              variant="contorno"
              disabled={ocupado}
              onClick={() => {
                if (window.confirm("Desligar o Asaas? Os avisos de pagamento param de chegar."))
                  void acao("/desligar", {}, "Asaas desligado.");
              }}
            >
              Desligar
            </Button>
          </div>
        )}
      </Card>
      <Card className="grid gap-3">
        <div className="grid gap-1">
          <CardTitulo>Juros, multa e desconto das cobranças</CardTitulo>
          <CardDescricao>
            Valem para cada cobrança que o Mago OS gerar no Asaas. Zero deixa de fora.
          </CardDescricao>
        </div>
        {podeConfigurar ? (
          <form
            className="grid gap-3 md:grid-cols-4"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const numero = (campo: string) => Number(String(f.get(campo) ?? "0").replace(",", ".")) || 0;
              void acao(
                "",
                { jurosAoMes: numero("juros"), multa: numero("multa"), desconto: numero("desconto") },
                "Juros, multa e desconto salvos.",
              );
            }}
          >
            <Campo
              id="cobranca-juros"
              name="juros"
              rotulo="Juros ao mês (%)"
              inputMode="decimal"
              defaultValue={String(conta.jurosAoMes).replace(".", ",")}
            />
            <Campo
              id="cobranca-multa"
              name="multa"
              rotulo="Multa (%)"
              inputMode="decimal"
              defaultValue={String(conta.multa).replace(".", ",")}
            />
            <Campo
              id="cobranca-desconto"
              name="desconto"
              rotulo="Desconto até o vencimento (%)"
              inputMode="decimal"
              defaultValue={String(conta.desconto).replace(".", ",")}
            />
            <div className="flex items-end">
              <Button type="submit" variant="contorno" disabled={ocupado}>
                Salvar
              </Button>
            </div>
          </form>
        ) : (
          <p className="text-sm text-texto-2">
            Juros de {conta.jurosAoMes}% ao mês, multa de {conta.multa}% e desconto de {conta.desconto}% até o
            vencimento.
          </p>
        )}
      </Card>
      <Card className="grid gap-2">
        <CardTitulo>Últimos avisos do Asaas</CardTitulo>
        {avisos.length === 0 ? (
          <p className="text-sm text-texto-2">Nenhum aviso recebido ainda.</p>
        ) : (
          <ul className="grid gap-1 text-sm">
            {avisos.map((a) => (
              <li key={a.id} className="flex flex-wrap justify-between gap-2 border-b border-linha py-1">
                <span>
                  {a.evento}
                  {a.cobrancaNoGateway ? ` · ${a.cobrancaNoGateway}` : ""}
                  {a.vezes > 1 ? ` · chegou ${a.vezes} vezes` : ""}
                </span>
                <span className={a.situacao === "falhou" ? "text-perigo" : "text-texto-2"}>
                  {quando(a.recebidoEm)} · {NOMES_DOS_AVISOS[a.situacao]}
                  {a.situacao === "falhou" && a.erro ? `: ${a.erro}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
