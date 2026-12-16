/**
 * Meus pedidos ao suporte (M11-13, decisão 0116): os pedidos que a pessoa fez pelo "Falar com o suporte", com a linha
 * do tempo pública (como o cliente vê no portal), as imagens e a resposta. Só os próprios pedidos.
 */
import {
  type AcontecimentoNoPortal,
  NOMES_DAS_SITUACOES_NO_PORTAL,
  type PedidoAoSuporte,
  type PedidoAoSuporteAberto,
} from "@mago-os/contratos";
import { ChevronLeft, FileText, LifeBuoy, Send } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  eNomeDeImagem,
  ImagensDoSuporte,
  imagensColadas,
  juntarImagens,
  mandarImagens,
} from "@/componentes/ImagensDoSuporte";
import { Button } from "@/componentes/ui/button";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { cn } from "@/lib/utils";
import { abrirFalarComOSuporte } from "@/suporte";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

/** Os anexos seguidos da mesma pessoa, em até 10 minutos, viram um quadro só, com as miniaturas lado a lado. */
type GrupoDeImagens = {
  id: string;
  autor: AcontecimentoNoPortal["autor"];
  em: string;
  imagens: { id: string; nome: string }[];
};

function agruparImagens(lista: AcontecimentoNoPortal[]): (AcontecimentoNoPortal | GrupoDeImagens)[] {
  const saida: (AcontecimentoNoPortal | GrupoDeImagens)[] = [];
  for (const a of lista) {
    if (a.tipo !== "anexo" || !a.anexo) {
      saida.push(a);
      continue;
    }
    const ultimo = saida.at(-1);
    if (
      ultimo &&
      "imagens" in ultimo &&
      ultimo.autor.lado === a.autor.lado &&
      ultimo.autor.nome === a.autor.nome &&
      new Date(a.em).getTime() - new Date(ultimo.em).getTime() < 10 * 60_000
    )
      ultimo.imagens.push(a.anexo);
    else saida.push({ id: a.id, autor: a.autor, em: a.em, imagens: [a.anexo] });
  }
  return saida;
}

function Situacao({ pedido }: { pedido: PedidoAoSuporte }) {
  return (
    <span
      className={cn(
        "shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
        pedido.precisaDeVoce ? "bg-amber-100 text-amber-900" : "bg-suave text-texto-2",
      )}
    >
      {NOMES_DAS_SITUACOES_NO_PORTAL[pedido.situacao]}
    </span>
  );
}

export function MeusPedidosAoSuporte() {
  const [pedidos, setPedidos] = useState<PedidoAoSuporte[] | null>(null);
  useEffect(() => {
    void pedir<{ pedidos: PedidoAoSuporte[] }>("GET", "/suporte/pedidos").then((r) =>
      setPedidos(r.dados?.pedidos ?? []),
    );
  }, []);
  return (
    <main className="mx-auto grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-4 px-4 py-5 md:py-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold tracking-tight md:text-2xl">Meus pedidos ao suporte</h1>
        <Button onClick={() => abrirFalarComOSuporte()}>
          <LifeBuoy /> Falar com o suporte
        </Button>
      </div>
      {pedidos === null ? (
        <div aria-busy="true" />
      ) : pedidos.length === 0 ? (
        <p className="text-texto-2">Você ainda não pediu ajuda ao suporte.</p>
      ) : (
        <ul className="grid gap-2">
          {pedidos.map((p) => (
            <li key={p.id}>
              <a
                href={`/suporte/pedidos/${p.id}`}
                className="flex items-center justify-between gap-3 rounded-md border border-linha bg-cartao p-3 hover:bg-suave"
              >
                <span className="grid min-w-0 gap-0.5">
                  <span className="truncate font-medium">
                    Nº {p.numero} · {p.titulo}
                  </span>
                  <span className="text-xs text-texto-2">Atualizado em {quando(p.atualizadoEm)}</span>
                </span>
                <Situacao pedido={p} />
              </a>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

export function PedidoAoSuporteDaPessoa({ id }: { id: string }) {
  const [ficha, setFicha] = useState<PedidoAoSuporteAberto | null | undefined>(undefined);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [imagens, setImagens] = useState<File[]>([]);

  const carregar = useCallback(async () => {
    const r = await pedir<PedidoAoSuporteAberto>("GET", `/suporte/pedidos/${id}`);
    setFicha(r.ok ? (r.dados ?? null) : null);
  }, [id]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  const voltar = (
    <a href="/suporte" className="inline-flex items-center gap-1 text-sm text-texto-2 hover:text-tinta">
      <ChevronLeft className="size-4" /> Meus pedidos ao suporte
    </a>
  );
  if (ficha === undefined) return <div aria-busy="true" />;
  if (ficha === null)
    return (
      <main className="mx-auto grid max-w-3xl gap-4 px-4 py-5">
        {voltar}
        <p className="text-texto-2">Pedido não encontrado.</p>
      </main>
    );

  const p = ficha.pedido;
  async function escrever(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setEnviando(true);
    setErro(null);
    let destino = p.id;
    if (texto.trim()) {
      const r = await pedir<{ pedidoId: string }>("POST", `/suporte/pedidos/${p.id}/mensagens`, {
        texto: texto.trim(),
      });
      if (!r.ok || !r.dados) {
        setEnviando(false);
        return setErro(r.mensagem ?? "Não deu certo.");
      }
      destino = r.dados.pedidoId;
      setTexto("");
    }
    const falhas = await mandarImagens(destino, imagens);
    setEnviando(false);
    setImagens([]);
    if (falhas > 0)
      setErro(
        falhas === 1
          ? "Uma imagem não entrou. Tente de novo."
          : `${falhas} imagens não entraram. Tente de novo.`,
      );
    if (destino !== p.id) location.href = `/suporte/pedidos/${destino}`;
    else void carregar();
  }

  const encerrado = p.situacao === "fechado";
  return (
    <main className="mx-auto grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-4 px-4 py-5 md:py-8">
      {voltar}
      <div className="grid gap-1">
        <div className="flex items-start justify-between gap-2">
          <h1 className="text-xl font-bold tracking-tight md:text-2xl">
            Nº {p.numero} · {p.titulo}
          </h1>
          <Situacao pedido={p} />
        </div>
        <p className="text-sm text-texto-2">Pedido em {quando(p.criadoEm)}</p>
      </div>
      {p.situacao === "resolvido" && (
        <Card className="gap-1 border-amber-300">
          <CardTitulo>O suporte marcou como resolvido</CardTitulo>
          <CardDescricao>Se ainda não ficou certo, é só responder abaixo.</CardDescricao>
        </Card>
      )}
      <Card className="gap-2">
        <CardDescricao>O que você mandou</CardDescricao>
        <p className="whitespace-pre-wrap wrap-anywhere">{ficha.descricao}</p>
      </Card>
      <ol className="grid gap-3" aria-label="Histórico do pedido">
        {agruparImagens(ficha.acontecimentos).map((a) =>
          "imagens" in a ? (
            <li
              key={a.id}
              className={cn(
                "grid max-w-[90%] gap-2 rounded-lg border p-3",
                a.autor.lado === "cliente"
                  ? "justify-self-end border-linha bg-cartao"
                  : "justify-self-start border-sky-200 bg-sky-50 text-sky-950 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-50",
              )}
            >
              <span className="text-xs text-texto-2">
                {a.autor.lado === "cliente" ? "Você" : `${a.autor.nome}, do suporte,`} anexou{" "}
                {a.imagens.length === 1 ? "1 arquivo" : `${a.imagens.length} arquivos`} · {quando(a.em)}
              </span>
              <ul className="flex flex-wrap gap-2" aria-label="Arquivos anexados">
                {a.imagens.map((x) => {
                  const link = `/api/suporte/pedidos/${p.id}/anexos/${x.id}`;
                  return (
                    <li key={x.id} className="w-32">
                      <a
                        href={link}
                        target="_blank"
                        rel="noreferrer"
                        title={`Abrir ${x.nome}`}
                        className="grid gap-1 text-xs underline-offset-2 hover:underline"
                      >
                        {eNomeDeImagem(x.nome) ? (
                          <img
                            src={link}
                            alt={x.nome}
                            loading="lazy"
                            className="h-24 w-32 rounded-md border border-linha bg-suave object-cover"
                          />
                        ) : (
                          <span className="grid h-24 w-32 place-items-center rounded-md border border-linha bg-suave">
                            <FileText className="size-6 text-texto-2" aria-hidden />
                          </span>
                        )}
                        <span className="truncate">{x.nome}</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </li>
          ) : a.tipo === "resposta" || a.tipo === "mensagem" ? (
            <li
              key={a.id}
              className={cn(
                "grid max-w-[90%] gap-1 rounded-lg border p-3",
                a.autor.lado === "cliente"
                  ? "justify-self-end border-linha bg-cartao"
                  : "justify-self-start border-sky-200 bg-sky-50 text-sky-950 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-50",
              )}
            >
              <span className="text-xs text-texto-2">
                {a.autor.lado === "cliente" ? "Você" : `${a.autor.nome}, do suporte`} · {quando(a.em)}
              </span>
              <p className="whitespace-pre-wrap wrap-anywhere">{a.texto}</p>
            </li>
          ) : (
            <li key={a.id} className="text-center text-xs text-texto-2">
              {a.tipo === "abriu" && `Você pediu ajuda · ${quando(a.em)}`}
              {a.tipo === "situacao" &&
                a.situacao &&
                `Situação: ${NOMES_DAS_SITUACOES_NO_PORTAL[a.situacao]} · ${quando(a.em)}`}
            </li>
          ),
        )}
      </ol>
      <Card className="gap-3">
        <form
          className="grid gap-3"
          onSubmit={(e) => void escrever(e)}
          onPaste={(e) => {
            if (encerrado) return;
            const coladas = imagensColadas(e);
            if (coladas.length === 0) return;
            e.preventDefault();
            const r = juntarImagens(imagens, coladas);
            setImagens(r.imagens);
            setErro(r.aviso);
          }}
        >
          <label htmlFor="pedido-resposta" className="text-sm font-medium">
            {encerrado ? "Escrever de novo (abrimos um pedido novo, ligado a este)" : "Responder"}
          </label>
          <textarea
            id="pedido-resposta"
            required={encerrado || imagens.length === 0}
            maxLength={10000}
            rows={4}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            className="w-full rounded-md border border-linha bg-cartao px-3 py-2 text-base outline-none focus-visible:border-tinta"
          />
          {!encerrado && (
            <ImagensDoSuporte
              imagens={imagens}
              aoMudar={setImagens}
              aoAvisar={setErro}
              desligado={enviando}
            />
          )}
          {erro && <Aviso tipo="erro" texto={erro} />}
          <Button
            type="submit"
            className="justify-self-start"
            disabled={enviando || (!texto.trim() && (encerrado || imagens.length === 0))}
          >
            <Send /> Enviar
          </Button>
        </form>
      </Card>
    </main>
  );
}
