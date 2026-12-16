/**
 * Faturas, propostas e contratos do cliente no portal (M11-10, decisão 0113): o resumo no início (as faturas em aberto
 * e as propostas esperando), a lista das faturas (pagar, boleto, pedir segunda via e o recibo da paga), a página do
 * recibo para imprimir, as propostas (leva à página do aceite) e os contratos. Cada parte só aparece se a empresa ligou
 * a aba na configuração do portal. Celular primeiro.
 */
import {
  type ContratoNoPortal,
  type FaturaNoPortal,
  type InicioDoPortal,
  NOMES_DAS_PERIODICIDADES,
  NOMES_DAS_SITUACOES_DA_FATURA,
  NOMES_DAS_SITUACOES_DA_PROPOSTA_NO_PORTAL,
  NOMES_DAS_SITUACOES_DO_CONTRATO,
  type PropostaNoPortal,
  type ReciboNoPortal,
} from "@mago-os/contratos";
import {
  ChevronLeft,
  ExternalLink,
  FileSignature,
  FileText,
  Printer,
  Receipt,
  ScrollText,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { cn } from "@/lib/utils";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

const dia = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR");
const dinheiro = (centavos: number, moeda: string) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: moeda }).format(centavos / 100);

function Voltar({ href, texto }: { href: string; texto: string }) {
  return (
    <a
      href={href}
      className="flex items-center gap-1 justify-self-start text-sm text-texto-2 hover:underline print:hidden"
    >
      <ChevronLeft className="size-4" /> {texto}
    </a>
  );
}

function Etiqueta({ texto, tom }: { texto: string; tom: "alerta" | "ok" | "neutro" | "andamento" }) {
  const cor = {
    alerta: "bg-red-100 text-red-900",
    ok: "bg-emerald-100 text-emerald-900",
    andamento: "bg-sky-100 text-sky-900",
    neutro: "bg-cinza-100 text-texto-2",
  }[tom];
  return <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", cor)}>{texto}</span>;
}

const tomDaFatura = (s: FaturaNoPortal["situacao"]) =>
  s === "vencida" ? "alerta" : s === "paga" ? "ok" : s === "em_analise" ? "andamento" : "neutro";

/** O resumo no início: as faturas em aberto, as propostas esperando e o caminho para cada aba ligada. */
export function ResumoDoFinanceiro({ base, endereco }: { base: string; endereco: string }) {
  const [inicio, setInicio] = useState<InicioDoPortal | null>(null);
  useEffect(() => {
    void pedir<{ inicio: InicioDoPortal }>("GET", `${base}/inicio`).then((r) => {
      if (r.ok && r.dados) setInicio(r.dados.inicio);
    });
  }, [base]);
  const f = inicio?.financeiro;
  if (!f || (!f.faturas && !f.propostas && !f.contratos)) return null;
  return (
    <Card className="gap-3">
      <CardTitulo>Financeiro</CardTitulo>
      {f.faturas &&
        (f.faturasEmAberto.length > 0 ? (
          <>
            <CardDescricao>Faturas em aberto:</CardDescricao>
            <ul className="grid gap-2" aria-label="Faturas em aberto">
              {f.faturasEmAberto.map((x) => (
                <li
                  key={x.id}
                  className={cn(
                    "flex flex-wrap items-center justify-between gap-2 rounded-md border bg-cartao p-3",
                    x.situacao === "vencida" ? "border-red-300" : "border-linha",
                  )}
                >
                  <span className="grid min-w-0">
                    <span className="font-medium">{x.descricao}</span>
                    <span className="text-sm text-texto-2">
                      {dinheiro(x.valorCentavos, x.moeda)} · vence em {dia(x.vencimento)}
                    </span>
                  </span>
                  <Etiqueta texto={NOMES_DAS_SITUACOES_DA_FATURA[x.situacao]} tom={tomDaFatura(x.situacao)} />
                </li>
              ))}
            </ul>
          </>
        ) : (
          <CardDescricao>Nenhuma fatura em aberto.</CardDescricao>
        ))}
      {f.propostas && f.propostasEsperando > 0 && (
        <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
          {f.propostasEsperando === 1
            ? "1 proposta esperando a sua resposta"
            : `${f.propostasEsperando} propostas esperando a sua resposta`}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {f.faturas && (
          <Button asChild size="pequeno" variant="contorno">
            <a href={`/portal/${endereco}/faturas`}>
              <Receipt /> Ver faturas
            </a>
          </Button>
        )}
        {f.propostas && (
          <Button asChild size="pequeno" variant="contorno">
            <a href={`/portal/${endereco}/propostas`}>
              <FileSignature /> Ver propostas
            </a>
          </Button>
        )}
        {f.contratos && (
          <Button asChild size="pequeno" variant="contorno">
            <a href={`/portal/${endereco}/contratos`}>
              <ScrollText /> Ver contratos
            </a>
          </Button>
        )}
      </div>
    </Card>
  );
}

function useLista<T>(url: string, chave: string, falha: string) {
  const [lista, setLista] = useState<T[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    void pedir<Record<string, T[]>>("GET", url).then((r) => {
      if (r.ok && r.dados) setLista(r.dados[chave] ?? []);
      else
        setErro(
          r.codigo === "NAO_ENCONTRADO" ? "Esta parte do portal não está disponível." : (r.mensagem ?? falha),
        );
    });
  }, [url, chave, falha]);
  return { lista, erro };
}

export function ListaDeFaturas({ base, endereco }: { base: string; endereco: string }) {
  const { lista, erro } = useLista<FaturaNoPortal>(
    `${base}/faturas`,
    "faturas",
    "Não deu para carregar as faturas.",
  );
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [pedindo, setPedindo] = useState<string | null>(null);

  async function segundaVia(id: string) {
    setPedindo(id);
    const r = await pedir<{ chamadoId: string }>("POST", `${base}/faturas/${id}/segunda-via`);
    setPedindo(null);
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo." });
    location.href = `/portal/${endereco}/chamados/${r.dados.chamadoId}`;
  }

  return (
    <>
      <Voltar href={`/portal/${endereco}`} texto="Início" />
      <h1 className="text-2xl font-bold tracking-tight">Faturas</h1>
      {erro && <Aviso tipo="erro" texto={erro} />}
      {mensagem && <Aviso {...mensagem} />}
      {lista && lista.length === 0 && <p className="text-texto-2">Nenhuma fatura por aqui ainda.</p>}
      {lista && lista.length > 0 && (
        <ul className="grid gap-2" aria-label="Faturas">
          {lista.map((x) => (
            <li key={x.id} className="grid gap-2 rounded-md border border-linha bg-cartao p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span className="grid min-w-0">
                  <span className="font-medium">{x.descricao}</span>
                  <span className="text-sm text-texto-2">
                    {dinheiro(x.valorCentavos, x.moeda)} ·{" "}
                    {x.situacao === "paga" && x.pagaEm
                      ? `paga em ${dia(x.pagaEm)}`
                      : `vence em ${dia(x.vencimento)}`}
                  </span>
                  {x.contato && <span className="text-xs text-texto-2">{x.contato}</span>}
                </span>
                <Etiqueta texto={NOMES_DAS_SITUACOES_DA_FATURA[x.situacao]} tom={tomDaFatura(x.situacao)} />
              </div>
              <div className="flex flex-wrap gap-2">
                {x.link && (
                  <Button asChild size="pequeno">
                    <a href={x.link} target="_blank" rel="noopener noreferrer">
                      <ExternalLink /> Pagar
                    </a>
                  </Button>
                )}
                {x.boleto && (
                  <Button asChild size="pequeno" variant="contorno">
                    <a href={x.boleto} target="_blank" rel="noopener noreferrer">
                      <FileText /> Boleto
                    </a>
                  </Button>
                )}
                {(x.situacao === "em_aberto" || x.situacao === "vencida") && (
                  <Button
                    size="pequeno"
                    variant="fantasma"
                    disabled={pedindo === x.id}
                    onClick={() => void segundaVia(x.id)}
                  >
                    Pedir segunda via
                  </Button>
                )}
                {x.situacao === "paga" && (
                  <Button asChild size="pequeno" variant="contorno">
                    <a href={`/portal/${endereco}/faturas/${x.id}/recibo`}>
                      <Receipt /> Recibo
                    </a>
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function ReciboDaFatura({ base, endereco, id }: { base: string; endereco: string; id: string }) {
  const [recibo, setRecibo] = useState<ReciboNoPortal | null | undefined>(undefined);
  useEffect(() => {
    void pedir<ReciboNoPortal>("GET", `${base}/faturas/${id}/recibo`).then((r) =>
      setRecibo(r.ok ? (r.dados ?? null) : null),
    );
  }, [base, id]);
  if (recibo === undefined) return <div aria-busy="true" />;
  if (recibo === null)
    return (
      <>
        <Voltar href={`/portal/${endereco}/faturas`} texto="Faturas" />
        <p className="text-texto-2">Recibo não encontrado. Só a fatura paga tem recibo.</p>
      </>
    );
  const f = recibo.fatura;
  return (
    <>
      <Voltar href={`/portal/${endereco}/faturas`} texto="Faturas" />
      <article className="grid gap-4 rounded-md border border-linha bg-cartao p-5" aria-label="Recibo">
        <h1 className="text-2xl font-bold tracking-tight">Recibo</h1>
        <p>
          {recibo.empresa} recebeu de <strong>{recibo.pagador}</strong> a quantia de{" "}
          <strong>{dinheiro(f.valorCentavos, f.moeda)}</strong>, referente a "{f.descricao}".
        </p>
        <dl className="grid gap-1 text-sm">
          <div className="flex flex-wrap gap-2">
            <dt className="text-texto-2">Pago em:</dt>
            <dd>{f.pagaEm ? dia(f.pagaEm) : ""}</dd>
          </div>
          <div className="flex flex-wrap gap-2">
            <dt className="text-texto-2">Vencimento:</dt>
            <dd>{dia(f.vencimento)}</dd>
          </div>
          <div className="flex flex-wrap gap-2">
            <dt className="text-texto-2">Emitido em:</dt>
            <dd>{new Date(recibo.emitidoEm).toLocaleDateString("pt-BR")}</dd>
          </div>
        </dl>
        <p className="text-xs text-texto-2">Este recibo não substitui a nota fiscal.</p>
      </article>
      <Button className="justify-self-start print:hidden" onClick={() => window.print()}>
        <Printer /> Imprimir ou salvar em PDF
      </Button>
    </>
  );
}

export function ListaDePropostas({ base, endereco }: { base: string; endereco: string }) {
  const { lista, erro } = useLista<PropostaNoPortal>(
    `${base}/propostas`,
    "propostas",
    "Não deu para carregar as propostas.",
  );
  return (
    <>
      <Voltar href={`/portal/${endereco}`} texto="Início" />
      <h1 className="text-2xl font-bold tracking-tight">Propostas</h1>
      {erro && <Aviso tipo="erro" texto={erro} />}
      {lista && lista.length === 0 && <p className="text-texto-2">Nenhuma proposta por aqui ainda.</p>}
      {lista && lista.length > 0 && (
        <ul className="grid gap-2" aria-label="Propostas">
          {lista.map((p) => {
            const esperando = p.situacao === "enviada" || p.situacao === "vista";
            return (
              <li key={p.id} className="grid gap-2 rounded-md border border-linha bg-cartao p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <span className="grid min-w-0">
                    <span className="font-medium">
                      Nº {p.numero} · {p.titulo}
                    </span>
                    <span className="text-sm text-texto-2">
                      {dinheiro(p.valorCentavos, p.moeda)}
                      {esperando ? ` · vale até ${dia(p.validaAte)}` : ""}
                    </span>
                  </span>
                  <Etiqueta
                    texto={NOMES_DAS_SITUACOES_DA_PROPOSTA_NO_PORTAL[p.situacao]}
                    tom={p.situacao === "aceita" ? "ok" : esperando ? "andamento" : "neutro"}
                  />
                </div>
                <Button
                  asChild
                  size="pequeno"
                  variant={esperando ? "principal" : "contorno"}
                  className="justify-self-start"
                >
                  <a href={p.link} target="_blank" rel="noopener noreferrer">
                    <ExternalLink /> {esperando ? "Abrir e responder" : "Abrir a proposta"}
                  </a>
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export function ListaDeContratos({ base, endereco }: { base: string; endereco: string }) {
  const { lista, erro } = useLista<ContratoNoPortal>(
    `${base}/contratos`,
    "contratos",
    "Não deu para carregar os contratos.",
  );
  return (
    <>
      <Voltar href={`/portal/${endereco}`} texto="Início" />
      <h1 className="text-2xl font-bold tracking-tight">Contratos</h1>
      {erro && <Aviso tipo="erro" texto={erro} />}
      {lista && lista.length === 0 && <p className="text-texto-2">Nenhum contrato por aqui ainda.</p>}
      {lista && lista.length > 0 && (
        <ul className="grid gap-2" aria-label="Contratos">
          {lista.map((x) => (
            <li key={x.id} className="grid gap-2 rounded-md border border-linha bg-cartao p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span className="grid min-w-0">
                  <span className="font-medium">{x.titulo}</span>
                  <span className="text-sm text-texto-2">
                    {dinheiro(x.valorCentavos, x.moeda)} · {NOMES_DAS_PERIODICIDADES[x.periodicidade]}
                  </span>
                </span>
                <Etiqueta
                  texto={NOMES_DAS_SITUACOES_DO_CONTRATO[x.situacao]}
                  tom={x.situacao === "ativo" ? "ok" : "neutro"}
                />
              </div>
              <dl className="grid gap-1 text-sm">
                <div className="flex flex-wrap gap-2">
                  <dt className="text-texto-2">Vigência:</dt>
                  <dd>
                    desde {dia(x.inicio)}
                    {x.fimDaVigencia ? ` até ${dia(x.fimDaVigencia)}` : ""}
                    {x.renovacaoAutomatica && x.situacao !== "encerrado" ? ", com renovação automática" : ""}
                  </dd>
                </div>
                {x.proximoVencimento && (
                  <div className="flex flex-wrap gap-2">
                    <dt className="text-texto-2">Próximo vencimento:</dt>
                    <dd>{dia(x.proximoVencimento)}</dd>
                  </div>
                )}
              </dl>
              {x.itens.length > 0 && (
                <ul className="grid gap-0.5 text-sm" aria-label={`Itens de ${x.titulo}`}>
                  {x.itens.map((i) => (
                    <li key={`${x.id}-${i.nome}`}>
                      {i.quantidade.toLocaleString("pt-BR")} × {i.nome}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
