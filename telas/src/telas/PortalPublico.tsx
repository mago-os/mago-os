/**
 * O portal do cliente (M11-07, decisão 0110), em /portal/<endereço>, sem login da equipe: a entrada sem senha (o link
 * por e-mail ou, se a empresa ligar, o código pelo WhatsApp), o link do e-mail em /portal/<endereço>/entrar#<código>
 * (o código fica depois do #: não vai para o servidor no endereço) e o início do cliente, com os dados dele, a troca
 * de e-mail com código e a saída deste aparelho ou de todos. Os chamados (M11-08) moram em /portal/<endereço>/chamados,
 * /chamados/novo e /chamados/<id>; os projetos (M11-09), em /projetos, /projetos/<id> e /tarefas/<id>. Sem sessão, a
 * página pede a entrada e depois mostra o que foi pedido. O financeiro (M11-10) mora em /faturas, /faturas/<id>/recibo,
 * /propostas e /contratos, quando a empresa liga cada aba.
 */
import {
  type ClienteNoPortal,
  MINUTOS_DO_CODIGO_DO_PORTAL,
  MINUTOS_DO_LINK_DO_PORTAL,
  type PortalPublico as Portal,
} from "@mago-os/contratos";
import { LogOut, Mail, MessageCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { textoSobre, whatsappInternacional } from "./AjudaPublica";
import { ChamadoDoCliente, ListaDeChamados, NovoChamado, ResumoDosChamados } from "./PortalChamados";
import {
  ListaDeContratos,
  ListaDeFaturas,
  ListaDePropostas,
  ReciboDaFatura,
  ResumoDoFinanceiro,
} from "./PortalFinanceiro";
import { ListaDeProjetos, ProjetoDoCliente, ResumoDosProjetos, TarefaDoCliente } from "./PortalProjetos";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

export function PortalPublico({ caminho }: { caminho: string }) {
  const [, , endereco = "", passo = "", sub = "", extra = ""] = caminho.split("/");
  const base = `/publico/portal/${encodeURIComponent(endereco)}`;
  const [portal, setPortal] = useState<Portal | null | undefined>(undefined);
  const [cliente, setCliente] = useState<ClienteNoPortal | null | undefined>(undefined);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  // O código do link é lido uma vez só e sai do endereço na hora (o link vale uma vez).
  const [token] = useState(() => (passo === "entrar" ? location.hash.slice(1) : ""));
  const conferido = useRef(false);

  useEffect(() => {
    void pedir<{ portal: Portal }>("GET", base).then((r) =>
      setPortal(r.ok ? (r.dados?.portal ?? null) : null),
    );
  }, [base]);
  useEffect(() => {
    if (conferido.current) return;
    conferido.current = true;
    if (passo === "entrar") {
      history.replaceState(null, "", `/portal/${endereco}`);
      if (!token) {
        setCliente(null);
        return;
      }
      void pedir<{ cliente: ClienteNoPortal }>("POST", `${base}/entrar`, { token }).then((r) => {
        if (!r.ok)
          setMensagem({
            tipo: "erro",
            texto: `${r.mensagem ?? "Este link não vale mais."} Peça um link novo abaixo.`,
          });
        setCliente(r.ok ? (r.dados?.cliente ?? null) : null);
      });
      return;
    }
    void pedir<{ cliente: ClienteNoPortal }>("GET", `${base}/eu`).then((r) =>
      setCliente(r.ok ? (r.dados?.cliente ?? null) : null),
    );
  }, [base, passo, endereco, token]);
  useEffect(() => {
    const anterior = document.title;
    if (portal) document.title = `Portal do cliente · ${portal.empresa}`;
    return () => {
      document.title = anterior;
    };
  }, [portal]);

  if (portal === undefined || cliente === undefined) return <main className="min-h-dvh" aria-busy="true" />;
  if (portal === null)
    return (
      <main className="mx-auto grid max-w-xl gap-2 px-4 py-16 text-center">
        <h1 className="text-xl font-semibold">Portal não encontrado</h1>
        <p className="text-texto-2">Confira o endereço ou fale com a empresa pelo site dela.</p>
      </main>
    );

  const sobre = textoSobre(portal.cor);
  return (
    <div className="min-h-dvh bg-fundo">
      <header style={{ backgroundColor: portal.cor, color: sobre }}>
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-5 md:py-6">
          <div className="flex min-w-0 items-center gap-3">
            {portal.temLogo ? (
              <img
                src={`/api${base}/logo`}
                alt={portal.empresa}
                className="max-h-10 max-w-40 rounded bg-white/90 object-contain p-1"
              />
            ) : (
              <span className="truncate text-lg font-semibold">{portal.empresa}</span>
            )}
            <span className="text-sm opacity-90">Portal do cliente</span>
          </div>
          {portal.centralNoAr && (
            <a href={`/ajuda/${endereco}`} className="text-sm underline underline-offset-2">
              Central de ajuda
            </a>
          )}
        </div>
      </header>
      <main className="mx-auto grid max-w-3xl gap-4 px-4 py-6">
        {mensagem && <Aviso {...mensagem} />}
        {cliente && passo === "chamados" && sub === "novo" ? (
          <NovoChamado base={base} endereco={endereco} centralNoAr={portal.centralNoAr} />
        ) : cliente && passo === "chamados" && sub ? (
          <ChamadoDoCliente base={base} endereco={endereco} id={sub} />
        ) : cliente && passo === "chamados" ? (
          <ListaDeChamados base={base} endereco={endereco} />
        ) : cliente && passo === "projetos" && sub ? (
          <ProjetoDoCliente base={base} endereco={endereco} id={sub} />
        ) : cliente && passo === "projetos" ? (
          <ListaDeProjetos base={base} endereco={endereco} />
        ) : cliente && passo === "tarefas" && sub ? (
          <TarefaDoCliente base={base} endereco={endereco} id={sub} />
        ) : cliente && passo === "faturas" && sub && extra === "recibo" ? (
          <ReciboDaFatura base={base} endereco={endereco} id={sub} />
        ) : cliente && passo === "faturas" ? (
          <ListaDeFaturas base={base} endereco={endereco} />
        ) : cliente && passo === "propostas" ? (
          <ListaDePropostas base={base} endereco={endereco} />
        ) : cliente && passo === "contratos" ? (
          <ListaDeContratos base={base} endereco={endereco} />
        ) : cliente ? (
          <Inicio
            base={base}
            endereco={endereco}
            cliente={cliente}
            aoMudar={setCliente}
            aoSair={(texto) => {
              setCliente(null);
              setMensagem({ tipo: "ok", texto });
            }}
          />
        ) : (
          <Entrada
            base={base}
            portal={portal}
            aoEntrar={(c) => {
              setMensagem(null);
              setCliente(c);
            }}
          />
        )}
      </main>
    </div>
  );
}

/** A entrada sem senha: o link por e-mail e, se a empresa ligar, o código pelo WhatsApp. */
function Entrada({
  base,
  portal,
  aoEntrar,
}: {
  base: string;
  portal: Portal;
  aoEntrar: (c: ClienteNoPortal) => void;
}) {
  const [jeito, setJeito] = useState<"email" | "whatsapp">("email");
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [telefone, setTelefone] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function pedirLink(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setEnviando(true);
    const email = String(new FormData(e.currentTarget).get("email") ?? "");
    const r = await pedir("POST", `${base}/link`, { email });
    setEnviando(false);
    setMensagem(
      r.ok
        ? {
            tipo: "ok",
            texto: `Se este e-mail tiver acesso ao portal, o link chega em instantes. Ele vale por ${MINUTOS_DO_LINK_DO_PORTAL} minutos e funciona uma vez só.`,
          }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
  }

  async function pedirCodigo(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const numero = whatsappInternacional(String(new FormData(e.currentTarget).get("telefone") ?? ""));
    if (!numero) return setMensagem({ tipo: "erro", texto: "Digite o seu WhatsApp com o DDD." });
    setEnviando(true);
    const r = await pedir("POST", `${base}/codigo`, { telefone: numero });
    setEnviando(false);
    if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    setTelefone(numero);
    setMensagem({
      tipo: "ok",
      texto: `Se este número tiver acesso ao portal, o código chega no WhatsApp em instantes. Ele vale por ${MINUTOS_DO_CODIGO_DO_PORTAL} minutos.`,
    });
  }

  async function entrarComCodigo(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const codigo = String(new FormData(e.currentTarget).get("codigo") ?? "").replace(/\D/g, "");
    const r = await pedir<{ cliente: ClienteNoPortal }>("POST", `${base}/entrar`, { telefone, codigo });
    if (r.ok && r.dados) return aoEntrar(r.dados.cliente);
    setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
  }

  return (
    <Card className="gap-4">
      <div className="grid gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Entrar no portal</h1>
        <CardDescricao>
          Sem senha:{" "}
          {jeito === "email" ? "mandamos um link para o seu e-mail" : "mandamos um código no seu WhatsApp"}.
        </CardDescricao>
      </div>
      {mensagem && <Aviso {...mensagem} />}
      {jeito === "email" ? (
        <form className="grid gap-3" onSubmit={(e) => void pedirLink(e)}>
          <Campo
            id="portal-email"
            name="email"
            type="email"
            rotulo="Seu e-mail"
            autoComplete="email"
            required
          />
          <Button type="submit" disabled={enviando}>
            <Mail /> Receber o link
          </Button>
        </form>
      ) : telefone ? (
        <form className="grid gap-3" onSubmit={(e) => void entrarComCodigo(e)}>
          <Campo
            id="portal-codigo"
            name="codigo"
            rotulo="Código que chegou no WhatsApp"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            required
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit">Entrar</Button>
            <Button type="button" variant="fantasma" onClick={() => setTelefone(null)}>
              Trocar o número
            </Button>
          </div>
        </form>
      ) : (
        <form className="grid gap-3" onSubmit={(e) => void pedirCodigo(e)}>
          <Campo
            id="portal-telefone"
            name="telefone"
            type="tel"
            rotulo="Seu WhatsApp com DDD"
            autoComplete="tel"
            required
          />
          <Button type="submit" disabled={enviando}>
            <MessageCircle /> Receber o código
          </Button>
        </form>
      )}
      {portal.entradaPorWhatsapp && (
        <button
          type="button"
          className="justify-self-start text-sm underline underline-offset-2"
          onClick={() => {
            setMensagem(null);
            setTelefone(null);
            setJeito(jeito === "email" ? "whatsapp" : "email");
          }}
        >
          {jeito === "email" ? "Prefiro receber um código no WhatsApp" : "Prefiro receber o link por e-mail"}
        </button>
      )}
    </Card>
  );
}

/** O início do cliente: os dados dele, a troca de e-mail com código e a saída. */
function Inicio({
  base,
  endereco,
  cliente,
  aoMudar,
  aoSair,
}: {
  base: string;
  endereco: string;
  cliente: ClienteNoPortal;
  aoMudar: (c: ClienteNoPortal) => void;
  aoSair: (texto: string) => void;
}) {
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [trocando, setTrocando] = useState<"nao" | "email" | "codigo">("nao");

  async function pedirTroca(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email") ?? "");
    const r = await pedir<{ message: string }>("POST", `${base}/email`, { email });
    if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    setTrocando("codigo");
    setMensagem({ tipo: "ok", texto: r.dados?.message ?? "Mandamos um código para o e-mail novo." });
  }

  async function confirmarTroca(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const codigo = String(new FormData(e.currentTarget).get("codigo") ?? "").replace(/\D/g, "");
    const r = await pedir<{ cliente: ClienteNoPortal }>("POST", `${base}/email/confirmar`, { codigo });
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    aoMudar(r.dados.cliente);
    setTrocando("nao");
    setMensagem({ tipo: "ok", texto: "E-mail trocado. Os outros aparelhos saíram do portal." });
  }

  async function sair(todos: boolean) {
    const r = await pedir("POST", `${base}/${todos ? "sair-de-todos" : "sair"}`);
    if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    aoSair(todos ? "Você saiu do portal em todos os aparelhos." : "Você saiu do portal.");
  }

  return (
    <>
      <div className="grid gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Olá, {cliente.nome.split(" ")[0]}!</h1>
        <p className="text-texto-2">Este é o seu espaço com {cliente.empresa}.</p>
      </div>
      {mensagem && <Aviso {...mensagem} />}
      {/* Os dados do cliente vêm primeiro (pedido do Sandro, 16/12/2026), depois o financeiro, os projetos e os chamados. */}
      <Card className="gap-3">
        <CardTitulo>Meus dados</CardTitulo>
        <dl className="grid gap-1 text-sm">
          <div className="flex flex-wrap gap-2">
            <dt className="text-texto-2">Nome:</dt>
            <dd>{cliente.nome}</dd>
          </div>
          <div className="flex flex-wrap gap-2">
            <dt className="text-texto-2">E-mail:</dt>
            <dd className="break-all">{cliente.email ?? "Sem e-mail"}</dd>
          </div>
          {cliente.organizacoes.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <dt className="text-texto-2">
                {cliente.organizacoes.length > 1 ? "Organizações:" : "Organização:"}
              </dt>
              <dd>{cliente.organizacoes.map((o) => o.nome).join(", ")}</dd>
            </div>
          )}
        </dl>
        {cliente.veTudoDaOrganizacao && cliente.organizacoes.length > 0 && (
          <CardDescricao>Você vê também o que é da sua organização, além do que é seu.</CardDescricao>
        )}
        {trocando === "nao" && (
          <Button
            variant="contorno"
            size="pequeno"
            className="justify-self-start"
            onClick={() => {
              setMensagem(null);
              setTrocando("email");
            }}
          >
            Trocar o e-mail
          </Button>
        )}
        {trocando === "email" && (
          <form className="grid gap-3" onSubmit={(e) => void pedirTroca(e)}>
            <Campo id="portal-email-novo" name="email" type="email" rotulo="E-mail novo" required />
            <div className="flex flex-wrap gap-2">
              <Button type="submit">Mandar o código</Button>
              <Button type="button" variant="fantasma" onClick={() => setTrocando("nao")}>
                Cancelar
              </Button>
            </div>
          </form>
        )}
        {trocando === "codigo" && (
          <form className="grid gap-3" onSubmit={(e) => void confirmarTroca(e)}>
            <Campo
              id="portal-codigo-email"
              name="codigo"
              rotulo="Código que chegou no e-mail novo"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
            />
            <div className="flex flex-wrap gap-2">
              <Button type="submit">Confirmar o e-mail novo</Button>
              <Button type="button" variant="fantasma" onClick={() => setTrocando("nao")}>
                Cancelar
              </Button>
            </div>
          </form>
        )}
      </Card>
      <ResumoDoFinanceiro base={base} endereco={endereco} />
      <ResumoDosProjetos base={base} endereco={endereco} />
      <ResumoDosChamados base={base} endereco={endereco} />
      <div className="flex flex-wrap gap-2">
        <Button variant="contorno" onClick={() => void sair(false)}>
          <LogOut /> Sair
        </Button>
        <Button variant="fantasma" onClick={() => void sair(true)}>
          Sair de todos os aparelhos
        </Button>
      </div>
    </>
  );
}
