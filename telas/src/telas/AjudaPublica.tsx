/**
 * A página pública da central de ajuda (M11-06, decisão 0109), em /ajuda/<endereço> e /ajuda/<endereço>/<artigo>, sem
 * login: o logo e a cor da empresa, a busca, as categorias com os artigos e as perguntas frequentes, o artigo com o
 * "isto ajudou?" e o "não achei, falar com a equipe", que abre um chamado com a busca que a pessoa fez.
 */
import type { AchadoNaCentral, ArtigoPublico, CentralPublica } from "@mago-os/contratos";
import { ArrowLeft, CheckCircle2, MessageCircle, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { TextoSimples } from "@/componentes/TextoSimples";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardTitulo } from "@/componentes/ui/card";
import { lerTexto } from "@/lib/texto-simples";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

/** O texto sobre a cor da empresa: escuro nas cores claras, branco nas escuras. */
export function textoSobre(cor: string): string {
  const n = Number.parseInt(cor.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? "#111827" : "#ffffff";
}

/** O WhatsApp no formato internacional: com +, ou com o +55 quando a pessoa digitou só o DDD e o número. */
export function whatsappInternacional(valor: string): string | null {
  const digitos = valor.replace(/\D/g, "");
  if (!digitos) return null;
  if (valor.trim().startsWith("+")) return `+${digitos}`;
  return digitos.length === 10 || digitos.length === 11 ? `+55${digitos}` : `+${digitos}`;
}

export function AjudaPublica({ caminho }: { caminho: string }) {
  const [endereco = "", artigoId = null] = caminho.split("/").slice(2);
  const base = `/publico/ajuda/${encodeURIComponent(endereco)}`;
  const [central, setCentral] = useState<CentralPublica | null | undefined>(undefined);
  const [busca, setBusca] = useState("");
  const [achados, setAchados] = useState<AchadoNaCentral[] | null>(null);
  const [falar, setFalar] = useState(false);

  useEffect(() => {
    void pedir<{ central: CentralPublica }>("GET", base).then((r) =>
      setCentral(r.ok ? (r.dados?.central ?? null) : null),
    );
  }, [base]);
  useEffect(() => {
    const anterior = document.title;
    if (central) document.title = `${central.titulo} · ${central.empresa.nome}`;
    return () => {
      document.title = anterior;
    };
  }, [central]);
  // A busca enquanto a pessoa escreve (a partir de 2 letras, depois de uma pausa curta).
  useEffect(() => {
    const q = busca.trim();
    if (q.length < 2) {
      setAchados(null);
      return;
    }
    const espera = setTimeout(() => {
      void pedir<{ artigos: AchadoNaCentral[] }>("GET", `${base}/busca?q=${encodeURIComponent(q)}`).then(
        (r) => setAchados(r.dados?.artigos ?? []),
      );
    }, 300);
    return () => clearTimeout(espera);
  }, [busca, base]);

  if (central === undefined) return <main className="min-h-dvh" aria-busy="true" />;
  if (central === null)
    return (
      <main className="mx-auto grid max-w-xl gap-2 px-4 py-16 text-center">
        <h1 className="text-xl font-semibold">Central de ajuda não encontrada</h1>
        <p className="text-texto-2">Confira o endereço ou fale com a empresa pelo site dela.</p>
      </main>
    );

  const sobre = textoSobre(central.cor);
  return (
    <div className="min-h-dvh bg-fundo">
      <header style={{ backgroundColor: central.cor, color: sobre }}>
        <div className="mx-auto grid max-w-3xl gap-4 px-4 pt-5 pb-8 md:pt-8 md:pb-10">
          <a href={`/ajuda/${central.endereco}`} className="flex items-center gap-3">
            {central.empresa.temLogo ? (
              <img
                src={`/api${base}/logo`}
                alt={central.empresa.nome}
                className="max-h-10 max-w-40 rounded bg-white/90 object-contain p-1"
              />
            ) : (
              <span className="text-lg font-semibold">{central.empresa.nome}</span>
            )}
          </a>
          <div className="grid gap-1">
            <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{central.titulo}</h1>
            {central.boasVindas && <p className="opacity-90">{central.boasVindas}</p>}
          </div>
          <label className="relative block" htmlFor="busca-da-central">
            <span className="sr-only">Procurar na central de ajuda</span>
            <Search className="pointer-events-none absolute top-3.5 left-3 size-5 text-texto-2" />
            <input
              id="busca-da-central"
              type="search"
              placeholder="Procure sua dúvida"
              maxLength={200}
              autoComplete="off"
              className="h-12 w-full rounded-md border border-linha bg-cartao pr-3 pl-10 text-base text-tinta outline-none focus-visible:ring-2 focus-visible:ring-tinta/20"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
          </label>
        </div>
      </header>
      <main className="mx-auto grid max-w-3xl gap-4 px-4 py-6">
        {achados !== null ? (
          <Achados achados={achados} endereco={central.endereco} />
        ) : artigoId ? (
          <PaginaDoArtigo base={base} central={central} id={artigoId} aoFalar={() => setFalar(true)} />
        ) : (
          <Inicio central={central} />
        )}
        <NaoAchei base={base} busca={busca} cor={central.cor} aberto={falar} aoAbrir={() => setFalar(true)} />
      </main>
    </div>
  );
}

function Achados({ achados, endereco }: { achados: AchadoNaCentral[]; endereco: string }) {
  if (achados.length === 0)
    return (
      <p className="text-texto-2" role="status">
        Nada encontrado com essas palavras. Tente outras, ou fale com a equipe abaixo.
      </p>
    );
  return (
    <ul className="grid gap-2" aria-label="Resultados da busca">
      {achados.map((a) => (
        <li key={a.id}>
          <a
            href={`/ajuda/${endereco}/${a.id}`}
            className="block rounded-cartao border border-linha bg-cartao p-4 hover:bg-suave"
          >
            <span className="font-medium">{a.titulo}</span>
            <span className="mt-1 block text-sm text-texto-2">{a.trecho}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

function Inicio({ central }: { central: CentralPublica }) {
  if (central.categorias.length === 0)
    return <p className="text-texto-2">Ainda não há artigos publicados. Fale com a equipe abaixo.</p>;
  return (
    <div className="grid gap-4">
      {central.categorias.map((g) => (
        <Card key={g.id ?? "outros"} className="gap-2">
          <CardTitulo>{g.nome}</CardTitulo>
          {g.descricao && <p className="text-sm text-texto-2">{g.descricao}</p>}
          <ul className="grid">
            {g.artigos.map((a) =>
              a.tipo === "pergunta" ? (
                <li key={a.id} className="border-t border-linha first:border-t-0">
                  <details className="group py-2.5">
                    <summary className="cursor-pointer font-medium">{a.titulo}</summary>
                    <div className="mt-2">
                      <TextoSimples
                        blocos={lerTexto(a.texto ?? "")}
                        imagem={(id) => `/api/publico/ajuda/${central.endereco}/imagens/${id}`}
                      />
                    </div>
                  </details>
                </li>
              ) : (
                <li key={a.id} className="border-t border-linha first:border-t-0">
                  <a className="block py-2.5 hover:underline" href={`/ajuda/${central.endereco}/${a.id}`}>
                    {a.titulo}
                  </a>
                </li>
              ),
            )}
          </ul>
        </Card>
      ))}
    </div>
  );
}

function PaginaDoArtigo({
  base,
  central,
  id,
  aoFalar,
}: {
  base: string;
  central: CentralPublica;
  id: string;
  aoFalar: () => void;
}) {
  const [artigo, setArtigo] = useState<ArtigoPublico | null | undefined>(undefined);
  const [votou, setVotou] = useState<boolean | null>(null);
  const carregar = useCallback(async () => {
    const r = await pedir<{ artigo: ArtigoPublico }>("GET", `${base}/artigos/${encodeURIComponent(id)}`);
    setArtigo(r.ok ? (r.dados?.artigo ?? null) : null);
  }, [base, id]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  const blocos = useMemo(() => lerTexto(artigo?.texto ?? ""), [artigo]);

  async function votar(ajudou: boolean) {
    await pedir("POST", `${base}/artigos/${encodeURIComponent(id)}/voto`, { ajudou });
    setVotou(ajudou);
    if (!ajudou) aoFalar();
  }

  if (artigo === undefined) return <div aria-busy="true" />;
  if (artigo === null)
    return (
      <div className="grid gap-2">
        <h2 className="text-xl font-semibold">Artigo não encontrado</h2>
        <a className="underline" href={`/ajuda/${central.endereco}`}>
          Voltar para o início
        </a>
      </div>
    );
  return (
    <article className="grid gap-4">
      <a
        href={`/ajuda/${central.endereco}`}
        className="flex items-center gap-1 text-sm text-texto-2 hover:underline"
      >
        <ArrowLeft className="size-4" />
        {artigo.categoria ? artigo.categoria.nome : "Início"}
      </a>
      <h2 className="text-2xl font-bold tracking-tight">{artigo.titulo}</h2>
      <TextoSimples blocos={blocos} imagem={(imagem) => `/api${base}/imagens/${imagem}`} />
      <p className="text-xs text-texto-2">
        Atualizado em {new Date(artigo.atualizadoEm).toLocaleDateString("pt-BR")}
      </p>
      <Card className="flex-row flex-wrap items-center gap-3">
        {votou === null ? (
          <>
            <span className="font-medium">Isto ajudou?</span>
            <Button size="pequeno" variant="contorno" onClick={() => void votar(true)}>
              Sim
            </Button>
            <Button size="pequeno" variant="contorno" onClick={() => void votar(false)}>
              Não
            </Button>
          </>
        ) : (
          <span role="status" className="text-sm">
            {votou
              ? "Que bom! Obrigado pela resposta."
              : "Obrigado pela resposta. Conte para a equipe o que faltou."}
          </span>
        )}
      </Card>
    </article>
  );
}

function NaoAchei({
  base,
  busca,
  cor,
  aberto,
  aoAbrir,
}: {
  base: string;
  busca: string;
  cor: string;
  aberto: boolean;
  aoAbrir: () => void;
}) {
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [numero, setNumero] = useState<number | null | undefined>(undefined);

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email")).trim();
    const whatsapp = whatsappInternacional(String(f.get("whatsapp")));
    if (!email && !whatsapp)
      return setMensagem({ tipo: "erro", texto: "Deixe um e-mail ou um WhatsApp para a equipe responder." });
    const site = String(f.get("site") ?? "");
    const r = await pedir<{ numero: number | null }>("POST", `${base}/nao-achei`, {
      nome: String(f.get("nome")).trim(),
      mensagem: String(f.get("mensagem")).trim(),
      ...(email ? { email } : {}),
      ...(whatsapp ? { whatsapp } : {}),
      ...(busca.trim() ? { busca: busca.trim().slice(0, 200) } : {}),
      ...(site ? { site } : {}),
    });
    if (r.ok) {
      setNumero(r.dados?.numero ?? null);
      setMensagem(null);
    } else setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu para enviar agora. Tente de novo." });
  }

  if (numero !== undefined)
    return (
      <Card className="gap-2" role="status">
        <p className="flex items-center gap-2 font-medium text-ok-texto">
          <CheckCircle2 className="size-5" />
          Recebemos seu pedido{numero ? ` (número ${numero})` : ""}.
        </p>
        <p className="text-sm text-texto-2">A equipe responde pelo e-mail ou WhatsApp que você deixou.</p>
      </Card>
    );
  if (!aberto)
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-cartao border border-linha bg-cartao p-4">
        <span>Não achou o que procurava?</span>
        <Button style={{ backgroundColor: cor, color: textoSobre(cor) }} onClick={aoAbrir}>
          <MessageCircle />
          Falar com a equipe
        </Button>
      </div>
    );
  return (
    <Card className="gap-3">
      <CardTitulo>Falar com a equipe</CardTitulo>
      <p className="text-sm text-texto-2">
        Conte o que você precisa. A equipe responde pelo e-mail ou pelo WhatsApp (deixe pelo menos um).
      </p>
      {mensagem && <Aviso {...mensagem} />}
      <form className="grid gap-3" onSubmit={(e) => void enviar(e)}>
        <Campo
          id="nao-achei-nome"
          name="nome"
          rotulo="Seu nome"
          required
          maxLength={120}
          autoComplete="name"
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo
            id="nao-achei-email"
            name="email"
            type="email"
            rotulo="E-mail"
            maxLength={254}
            autoComplete="email"
          />
          <Campo
            id="nao-achei-whatsapp"
            name="whatsapp"
            type="tel"
            rotulo="WhatsApp"
            maxLength={20}
            autoComplete="tel"
            placeholder="(11) 91234-5678"
          />
        </div>
        <label className="grid gap-1.5 text-sm" htmlFor="nao-achei-mensagem">
          <span className="font-medium">O que você precisa</span>
          <textarea
            id="nao-achei-mensagem"
            name="mensagem"
            required
            maxLength={4000}
            rows={5}
            className="w-full rounded-md border border-linha bg-cartao px-3 py-2 text-base outline-none focus-visible:border-tinta"
          />
        </label>
        {/* O campo escondido: pessoas não veem nem preenchem; robôs costumam preencher. */}
        <input name="site" tabIndex={-1} autoComplete="off" aria-hidden="true" className="sr-only" />
        <div>
          <Button type="submit" style={{ backgroundColor: cor, color: textoSobre(cor) }}>
            Enviar
          </Button>
        </div>
      </form>
    </Card>
  );
}
