/**
 * Os chamados do cliente no portal (M11-08, decisão 0111): o resumo no início (o que espera o cliente), a lista, abrir
 * um chamado (com a busca na central de ajuda antes de mandar, se ela estiver no ar), e a página do chamado, com a
 * linha do tempo pública, responder, anexar e confirmar que resolveu. Celular primeiro.
 */
import {
  type AchadoNaCentral,
  type CategoriaNoPortal,
  type ChamadoAbertoNoPortal,
  type ChamadoNoPortal,
  type InicioDoPortal,
  NOMES_DAS_SITUACOES_NO_PORTAL,
  type SituacaoDoChamado,
} from "@mago-os/contratos";
import { ChevronLeft, FileText, LifeBuoy, Paperclip, Plus, Send, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { cn } from "@/lib/utils";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { PesquisasNoPortal } from "./PesquisaDeSatisfacao";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

const TIPOS_ACEITOS = "image/png,image/jpeg,image/webp,application/pdf";

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

function arquivoEmBase64(arquivo: File): Promise<string> {
  return new Promise((pronto, falhou) => {
    const leitor = new FileReader();
    leitor.onload = () => pronto(String(leitor.result).split(",")[1] ?? "");
    leitor.onerror = () => falhou(leitor.error);
    leitor.readAsDataURL(arquivo);
  });
}

function Situacao({ situacao }: { situacao: SituacaoDoChamado }) {
  const cor =
    situacao === "esperando_cliente" || situacao === "resolvido"
      ? "bg-amber-100 text-amber-900"
      : situacao === "fechado"
        ? "bg-cinza-100 text-texto-2"
        : "bg-sky-100 text-sky-900";
  return (
    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", cor)}>
      {NOMES_DAS_SITUACOES_NO_PORTAL[situacao]}
    </span>
  );
}

function LinhaDoChamado({ endereco, ch }: { endereco: string; ch: ChamadoNoPortal }) {
  return (
    <li>
      <a
        href={`/portal/${endereco}/chamados/${ch.id}`}
        className="grid gap-1 rounded-md border border-linha bg-cartao p-3 hover:border-tinta"
      >
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0 font-medium">
            Nº {ch.numero} · {ch.titulo}
          </span>
          <Situacao situacao={ch.situacao} />
        </span>
        <span className="text-sm text-texto-2">
          {ch.categoria ? `${ch.categoria} · ` : ""}atualizado em {quando(ch.atualizadoEm)}
          {ch.precisaDeVoce && (
            <strong className="ml-1 text-amber-800 dark:text-amber-300">
              · {ch.situacao === "resolvido" ? "confirme se resolveu" : "responda"}
            </strong>
          )}
        </span>
      </a>
    </li>
  );
}

/** O resumo no início do portal. */
export function ResumoDosChamados({ base, endereco }: { base: string; endereco: string }) {
  const [inicio, setInicio] = useState<InicioDoPortal | null>(null);
  const carregar = useCallback(() => {
    void pedir<{ inicio: InicioDoPortal }>("GET", `${base}/inicio`).then((r) => {
      if (r.ok && r.dados) setInicio(r.dados.inicio);
    });
  }, [base]);
  useEffect(() => carregar(), [carregar]);
  return (
    <>
      {inicio && <PesquisasNoPortal base={base} pesquisas={inicio.pesquisas} aoResponder={carregar} />}
      <Card className="gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitulo>Meus chamados</CardTitulo>
          <Button asChild size="pequeno">
            <a href={`/portal/${endereco}/chamados/novo`}>
              <Plus /> Abrir chamado
            </a>
          </Button>
        </div>
        {inicio && inicio.esperandoVoce.length > 0 && (
          <>
            <CardDescricao>Esperando você:</CardDescricao>
            <ul className="grid gap-2" aria-label="Chamados esperando você">
              {inicio.esperandoVoce.map((ch) => (
                <LinhaDoChamado key={ch.id} endereco={endereco} ch={ch} />
              ))}
            </ul>
          </>
        )}
        {inicio && (
          <CardDescricao>
            {inicio.emAndamento === 0
              ? "Nenhum chamado em andamento."
              : inicio.emAndamento === 1
                ? "1 chamado em andamento."
                : `${inicio.emAndamento} chamados em andamento.`}{" "}
            <a className="underline underline-offset-2" href={`/portal/${endereco}/chamados`}>
              Ver todos
            </a>
          </CardDescricao>
        )}
      </Card>
    </>
  );
}

function Voltar({ href, texto }: { href: string; texto: string }) {
  return (
    <a
      href={href}
      className="flex items-center gap-1 justify-self-start text-sm text-texto-2 hover:underline"
    >
      <ChevronLeft className="size-4" /> {texto}
    </a>
  );
}

export function ListaDeChamados({ base, endereco }: { base: string; endereco: string }) {
  const [chamados, setChamados] = useState<ChamadoNoPortal[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    void pedir<{ chamados: ChamadoNoPortal[] }>("GET", `${base}/chamados`).then((r) => {
      if (r.ok && r.dados) setChamados(r.dados.chamados);
      else setErro(r.mensagem ?? "Não deu para carregar os chamados.");
    });
  }, [base]);
  return (
    <>
      <Voltar href={`/portal/${endereco}`} texto="Início" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">Meus chamados</h1>
        <Button asChild>
          <a href={`/portal/${endereco}/chamados/novo`}>
            <Plus /> Abrir chamado
          </a>
        </Button>
      </div>
      {erro && <Aviso tipo="erro" texto={erro} />}
      {chamados && chamados.length === 0 && (
        <p className="text-texto-2">Você ainda não abriu nenhum chamado.</p>
      )}
      {chamados && chamados.length > 0 && (
        <ul className="grid gap-2" aria-label="Chamados">
          {chamados.map((ch) => (
            <LinhaDoChamado key={ch.id} endereco={endereco} ch={ch} />
          ))}
        </ul>
      )}
    </>
  );
}

/** Abrir um chamado: com a busca na central enquanto a pessoa escreve o título, se a central estiver no ar. */
export function NovoChamado({
  base,
  endereco,
  centralNoAr,
}: {
  base: string;
  endereco: string;
  centralNoAr: boolean;
}) {
  const [categorias, setCategorias] = useState<CategoriaNoPortal[]>([]);
  const [titulo, setTitulo] = useState("");
  const [achados, setAchados] = useState<AchadoNaCentral[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    void pedir<{ categorias: CategoriaNoPortal[] }>("GET", `${base}/categorias`).then((r) => {
      if (r.ok && r.dados) setCategorias(r.dados.categorias);
    });
  }, [base]);
  useEffect(() => {
    const q = titulo.trim();
    if (!centralNoAr || q.length < 3) {
      setAchados([]);
      return;
    }
    const espera = setTimeout(() => {
      void pedir<{ artigos: AchadoNaCentral[] }>(
        "GET",
        `/publico/ajuda/${endereco}/busca?q=${encodeURIComponent(q.slice(0, 200))}`,
      ).then((r) => setAchados(r.ok && r.dados ? r.dados.artigos.slice(0, 3) : []));
    }, 350);
    return () => clearTimeout(espera);
  }, [titulo, centralNoAr, endereco]);

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    const arquivo = dados.get("arquivo");
    const categoriaId = String(dados.get("categoria") ?? "");
    setEnviando(true);
    setErro(null);
    const r = await pedir<ChamadoAbertoNoPortal>("POST", `${base}/chamados`, {
      titulo: titulo.trim(),
      texto: String(dados.get("texto") ?? "").trim(),
      ...(categoriaId ? { categoriaId } : {}),
    });
    if (!r.ok || !r.dados) {
      setEnviando(false);
      return setErro(r.mensagem ?? "Não deu para abrir o chamado.");
    }
    const id = r.dados.chamado.id;
    if (arquivo instanceof File && arquivo.size > 0) {
      const a = await pedir("POST", `${base}/chamados/${id}/anexos`, {
        nome: arquivo.name.slice(0, 200),
        tipo: arquivo.type,
        arquivo: await arquivoEmBase64(arquivo),
      });
      if (!a.ok) {
        location.href = `/portal/${endereco}/chamados/${id}?anexo=falhou`;
        return;
      }
    }
    location.href = `/portal/${endereco}/chamados/${id}`;
  }

  return (
    <>
      <Voltar href={`/portal/${endereco}/chamados`} texto="Meus chamados" />
      <h1 className="text-2xl font-bold tracking-tight">Abrir chamado</h1>
      {erro && <Aviso tipo="erro" texto={erro} />}
      <Card className="gap-4">
        <form className="grid gap-4" onSubmit={(e) => void enviar(e)}>
          {categorias.length > 0 && (
            <div className="grid gap-1.5">
              <label htmlFor="chamado-categoria" className="text-sm font-medium">
                Assunto
              </label>
              <select
                id="chamado-categoria"
                name="categoria"
                className="h-11 rounded-md border border-linha bg-cartao px-3 text-base"
                defaultValue=""
              >
                <option value="">Escolha (opcional)</option>
                {categorias.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.paiId ? `${categorias.find((p) => p.id === c.paiId)?.nome ?? ""} › ${c.nome}` : c.nome}
                  </option>
                ))}
              </select>
            </div>
          )}
          <Campo
            id="chamado-titulo"
            name="titulo"
            rotulo="Do que se trata"
            maxLength={200}
            required
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
          />
          {achados.length > 0 && (
            <div className="grid gap-2 rounded-md border border-linha bg-fundo p-3" aria-live="polite">
              <p className="flex items-center gap-1.5 text-sm font-medium">
                <LifeBuoy className="size-4" /> Talvez isto ajude antes de mandar:
              </p>
              <ul className="grid gap-1">
                {achados.map((a) => (
                  <li key={a.id}>
                    <a
                      className="text-sm underline underline-offset-2"
                      href={`/ajuda/${endereco}/${a.id}`}
                      target="_blank"
                      rel="noopener"
                    >
                      {a.titulo}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="grid gap-1.5">
            <label htmlFor="chamado-texto" className="text-sm font-medium">
              Conte o que aconteceu
            </label>
            <textarea
              id="chamado-texto"
              name="texto"
              required
              maxLength={10000}
              rows={6}
              className="w-full rounded-md border border-linha bg-cartao px-3 py-2 text-base outline-none focus-visible:border-tinta"
            />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="chamado-arquivo" className="text-sm font-medium">
              Anexo (opcional: imagem ou PDF, até 25 MB)
            </label>
            <input
              id="chamado-arquivo"
              name="arquivo"
              type="file"
              accept={TIPOS_ACEITOS}
              className="text-sm"
            />
          </div>
          <Button type="submit" disabled={enviando}>
            <Send /> {enviando ? "Enviando..." : "Abrir chamado"}
          </Button>
        </form>
      </Card>
    </>
  );
}

/** A página do chamado: a linha do tempo pública, responder, anexar e confirmar que resolveu. */
export function ChamadoDoCliente({ base, endereco, id }: { base: string; endereco: string; id: string }) {
  const [ficha, setFicha] = useState<ChamadoAbertoNoPortal | null | undefined>(undefined);
  const [mensagem, setMensagem] = useState<Mensagem>(() =>
    new URLSearchParams(location.search).get("anexo") === "falhou"
      ? { tipo: "erro", texto: "O chamado foi aberto, mas o anexo não entrou. Tente anexar de novo aqui." }
      : null,
  );
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    void pedir<ChamadoAbertoNoPortal>("GET", `${base}/chamados/${id}`).then((r) =>
      setFicha(r.ok ? (r.dados ?? null) : null),
    );
  }, [base, id]);

  if (ficha === undefined) return <div aria-busy="true" />;
  if (ficha === null)
    return (
      <>
        <Voltar href={`/portal/${endereco}/chamados`} texto="Meus chamados" />
        <p className="text-texto-2">Chamado não encontrado.</p>
      </>
    );

  const ch = ficha.chamado;
  /** A resposta e o encerrar devolvem o chamado; no encerrado, a mensagem abre outro e a página vai para ele. */
  const depois = (r: { ok: boolean; dados?: ChamadoAbertoNoPortal; mensagem?: string }, ok?: string) => {
    setEnviando(false);
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo." });
    if (r.dados.chamado.id !== ch.id) {
      location.href = `/portal/${endereco}/chamados/${r.dados.chamado.id}`;
      return;
    }
    setFicha(r.dados);
    setMensagem(ok ? { tipo: "ok", texto: ok } : null);
  };

  async function responder(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setEnviando(true);
    const r = await pedir<ChamadoAbertoNoPortal>("POST", `${base}/chamados/${ch.id}/responder`, {
      texto: texto.trim(),
    });
    if (r.ok) setTexto("");
    depois(r);
  }

  async function anexar(arquivo: File) {
    setEnviando(true);
    const r = await pedir<ChamadoAbertoNoPortal>("POST", `${base}/chamados/${ch.id}/anexos`, {
      nome: arquivo.name.slice(0, 200),
      tipo: arquivo.type,
      arquivo: await arquivoEmBase64(arquivo),
    });
    depois(r, "Anexo enviado.");
  }

  async function apagar(anexo: { id: string; nome: string }) {
    if (!window.confirm(`Apagar "${anexo.nome}"? O arquivo sai do chamado e não volta.`)) return;
    setEnviando(true);
    depois(
      await pedir<ChamadoAbertoNoPortal>("DELETE", `${base}/chamados/${ch.id}/anexos/${anexo.id}`),
      "Arquivo apagado.",
    );
  }

  async function encerrar() {
    setEnviando(true);
    depois(
      await pedir<ChamadoAbertoNoPortal>("POST", `${base}/chamados/${ch.id}/encerrar`),
      "Obrigado! O chamado foi encerrado.",
    );
  }

  const encerrado = ch.situacao === "fechado";
  return (
    <>
      <Voltar href={`/portal/${endereco}/chamados`} texto="Meus chamados" />
      <div className="grid gap-1">
        <div className="flex items-start justify-between gap-2">
          <h1 className="text-xl font-bold tracking-tight md:text-2xl">
            Nº {ch.numero} · {ch.titulo}
          </h1>
          <Situacao situacao={ch.situacao} />
        </div>
        <p className="text-sm text-texto-2">
          Aberto por {ch.contato} em {quando(ch.criadoEm)}
          {ch.categoria ? ` · ${ch.categoria}` : ""}
        </p>
      </div>
      {mensagem && <Aviso {...mensagem} />}
      {ch.situacao === "resolvido" && (
        <Card className="gap-3 border-amber-300">
          <CardTitulo>A equipe marcou como resolvido</CardTitulo>
          <CardDescricao>Se ficou tudo certo, confirme. Se não, é só responder abaixo.</CardDescricao>
          <Button className="justify-self-start" disabled={enviando} onClick={() => void encerrar()}>
            Sim, resolveu
          </Button>
        </Card>
      )}
      {ficha.descricao && (
        <Card className="gap-2">
          <CardDescricao>O que você escreveu ao abrir</CardDescricao>
          <p className="whitespace-pre-wrap wrap-anywhere">{ficha.descricao}</p>
        </Card>
      )}
      <ol className="grid gap-3" aria-label="Histórico do chamado">
        {ficha.acontecimentos.map((a) => {
          const doCliente = a.autor.lado === "cliente";
          if (a.tipo === "resposta" || a.tipo === "mensagem")
            return (
              <li
                key={a.id}
                className={cn(
                  "grid max-w-[90%] gap-1 rounded-lg border p-3",
                  doCliente
                    ? "justify-self-end border-linha bg-cartao"
                    : "justify-self-start border-sky-200 bg-sky-50 text-sky-950 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-50",
                )}
              >
                <span className="text-xs text-texto-2">
                  {a.autor.nome} · {quando(a.em)}
                </span>
                <p className="whitespace-pre-wrap wrap-anywhere">{a.texto}</p>
              </li>
            );
          return (
            <li key={a.id} className="text-center text-xs text-texto-2">
              {a.tipo === "abriu" && `${a.autor.nome} abriu o chamado · ${quando(a.em)}`}
              {a.tipo === "situacao" &&
                a.situacao &&
                `Situação: ${NOMES_DAS_SITUACOES_NO_PORTAL[a.situacao]} · ${quando(a.em)}`}
              {a.tipo === "anexo" && a.anexo && (
                <span className="inline-flex flex-wrap items-center justify-center gap-2">
                  <a
                    className="inline-flex items-center gap-1 underline underline-offset-2"
                    href={`/api${base}/chamados/${ch.id}/anexos/${a.anexo.id}`}
                    target="_blank"
                    rel="noopener"
                  >
                    <FileText className="size-3.5" /> {a.autor.nome} anexou {a.anexo.nome} · {quando(a.em)}
                  </a>
                  {a.anexo.meu && (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 text-red-700 underline-offset-2 hover:underline dark:text-red-400"
                      aria-label={`Apagar ${a.anexo.nome}`}
                      disabled={enviando}
                      onClick={() => a.anexo && void apagar(a.anexo)}
                    >
                      <Trash2 className="size-3.5" /> Apagar
                    </button>
                  )}
                </span>
              )}
              {a.tipo === "anexo_apagado" && `${a.autor.nome} apagou um arquivo · ${quando(a.em)}`}
            </li>
          );
        })}
      </ol>
      {encerrado ? (
        <Card className="gap-2">
          <CardDescricao>
            Este chamado está encerrado. Se precisar de algo, escreva abaixo: abrimos um chamado novo, ligado
            a este.
          </CardDescricao>
        </Card>
      ) : null}
      <Card className="gap-3">
        <form className="grid gap-3" onSubmit={(e) => void responder(e)}>
          <label htmlFor="chamado-resposta" className="text-sm font-medium">
            {encerrado ? "Escrever de novo" : "Responder"}
          </label>
          <textarea
            id="chamado-resposta"
            required
            maxLength={10000}
            rows={4}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            className="w-full rounded-md border border-linha bg-cartao px-3 py-2 text-base outline-none focus-visible:border-tinta"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={enviando || !texto.trim()}>
              <Send /> Enviar
            </Button>
            {!encerrado && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-linha px-3 py-2 text-sm">
                <Paperclip className="size-4" /> Anexar
                <input
                  type="file"
                  accept={TIPOS_ACEITOS}
                  className="sr-only"
                  disabled={enviando}
                  onChange={(e) => {
                    const f = e.currentTarget.files?.[0];
                    e.currentTarget.value = "";
                    if (f) void anexar(f);
                  }}
                />
              </label>
            )}
            {!encerrado && ch.situacao !== "resolvido" && (
              <Button type="button" variant="fantasma" disabled={enviando} onClick={() => void encerrar()}>
                Já resolveu, pode encerrar
              </Button>
            )}
          </div>
        </form>
      </Card>
    </>
  );
}
