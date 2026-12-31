/**
 * O link de agendamento (M13-05, decisão 0156).
 *
 * - `EscolherHorario`: a semana de horários livres, no fuso de quem olha (a página do link e o "Remarcar" do convite).
 * - `AgendarPublico`: a página do link (`/agendar/<código>` ou `/agendar/<empresa>/<apelido>`), sem login.
 * - `MeuLinkDeAgendamento`: o próprio link, no Perfil.
 * - `LinkDeReuniao`: o link de uma reunião específica, no negócio e no chamado.
 */
import type {
  DesafioDoAgendamento,
  HorarioLivre,
  HorariosLivres,
  LinkDeReuniao as Link,
  MarcacaoFeita,
  MeuLinkDeAgendamento as MeuLink,
  PaginaDoAgendamento,
  PedidoDeMarcacao,
} from "@mago-os/contratos";
import { CalendarClock, ChevronLeft, ChevronRight, Copy, Link2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { FUSOS } from "./Perfil";
import { usePessoas } from "./Tarefas";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;
const FUSO_DAQUI = Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo";
const caixa = "h-11 rounded-md border border-linha bg-cartao px-3 text-base";

function somarDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const nomeDoDia = (dia: string) =>
  new Date(`${dia}T12:00:00Z`).toLocaleDateString("pt-BR", {
    timeZone: "UTC",
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
  });

async function copiar(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    return false;
  }
}

// ------------------------------------------------------------------------------------------------ escolher o horário

/** A semana de horários livres. `buscar` devolve a semana a partir do dia, no fuso escolhido. */
export function EscolherHorario({
  buscar,
  aoEscolher,
  desabilitado = false,
}: {
  buscar: (de: string | null, fuso: string) => Promise<HorariosLivres | null>;
  aoEscolher: (h: HorarioLivre, fuso: string) => void;
  desabilitado?: boolean;
}) {
  const [fuso, setFuso] = useState(FUSO_DAQUI);
  const [de, setDe] = useState<string | null>(null);
  const [semana, setSemana] = useState<HorariosLivres | null | undefined>(undefined);

  const carregar = useCallback(async () => {
    setSemana(undefined);
    const s = await buscar(de, fuso);
    // A primeira semana sem horário pula para o primeiro dia livre.
    if (s && de === null && s.primeiroDia && !s.dias.some((d) => d.horarios.length > 0)) {
      setDe(s.primeiroDia);
      return;
    }
    setSemana(s);
  }, [buscar, de, fuso]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  const fusos = FUSOS.includes(FUSO_DAQUI) ? FUSOS : [FUSO_DAQUI, ...FUSOS];
  const vazia = semana && !semana.dias.some((d) => d.horarios.length > 0);
  const hoje = semana?.dias[0]?.dia;
  return (
    <div className="grid gap-3">
      <label className="grid gap-1 text-sm" htmlFor="fuso-do-agendamento">
        Horários no fuso
        <select
          id="fuso-do-agendamento"
          className={caixa}
          value={fuso}
          onChange={(e) => {
            setFuso(e.target.value);
            setDe(null);
          }}
        >
          {fusos.map((f) => (
            <option key={f} value={f}>
              {f.replace(/_/g, " ")}
            </option>
          ))}
        </select>
      </label>
      {semana === undefined && <p className="text-sm text-texto-2">Procurando horários livres...</p>}
      {semana === null && <Aviso tipo="erro" texto="Não deu para ver os horários agora. Tente de novo." />}
      {semana && (
        <>
          <div className="flex items-center justify-between gap-2">
            <Button
              size="pequeno"
              variant="fantasma"
              disabled={!de || de <= (hoje ?? "")}
              onClick={() => setDe(de ? somarDias(de, -7) : null)}
            >
              <ChevronLeft aria-hidden /> Antes
            </Button>
            <span className="text-sm text-texto-2">
              {nomeDoDia(semana.de)} a {nomeDoDia(semana.ate)}
            </span>
            <Button
              size="pequeno"
              variant="fantasma"
              disabled={!semana.temMais}
              onClick={() => setDe(somarDias(semana.ate, 1))}
            >
              Depois <ChevronRight aria-hidden />
            </Button>
          </div>
          {vazia && <p className="text-sm text-texto-2">Nenhum horário livre nesses dias.</p>}
          <div className="grid gap-3">
            {semana.dias
              .filter((d) => d.horarios.length > 0)
              .map((d) => (
                <div key={d.dia} className="grid gap-1.5">
                  <span className="text-sm font-medium capitalize">{nomeDoDia(d.dia)}</span>
                  <div className="flex flex-wrap gap-2">
                    {d.horarios.map((h) => (
                      <Button
                        key={h.inicioEm}
                        size="pequeno"
                        variant="contorno"
                        disabled={desabilitado}
                        onClick={() => aoEscolher(h, semana.fuso)}
                      >
                        {h.hora}
                      </Button>
                    ))}
                  </div>
                </div>
              ))}
          </div>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ a página pública

/** A prova de trabalho: o primeiro número cujo SHA-256 com o desafio começa com os bits zerados. */
async function resolverDesafio(d: DesafioDoAgendamento): Promise<string> {
  const cod = new TextEncoder();
  for (let n = 0; n < 50_000_000; n++) {
    const h = new Uint8Array(await crypto.subtle.digest("SHA-256", cod.encode(`${d.desafio}:${n}`)));
    let bits = d.dificuldade;
    let ok = true;
    for (let i = 0; bits > 0; i++) {
      const b = h[i] ?? 0;
      if (bits >= 8) {
        if (b !== 0) ok = false;
        bits -= 8;
      } else {
        if (b >> (8 - bits) !== 0) ok = false;
        bits = 0;
      }
    }
    if (ok) return String(n);
  }
  throw new Error("sem resposta");
}

const quandoCurto = (h: HorarioLivre, fuso: string) =>
  new Date(h.inicioEm).toLocaleString("pt-BR", {
    timeZone: fuso,
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });

/** A página do link: `/agendar/<código>` ou `/agendar/<empresa>/<apelido>`. */
export function AgendarPublico({ caminho }: { caminho: string }) {
  const resto = caminho.replace(/^\/agendar\//, "");
  const [pagina, setPagina] = useState<PaginaDoAgendamento | null | undefined>(undefined);
  const [escolhido, setEscolhido] = useState<{ h: HorarioLivre; fuso: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    const url = resto.includes("/")
      ? `/publico/agendamentos/pessoa/${resto
          .split("/")
          .map((x) => encodeURIComponent(x))
          .join("/")}`
      : `/publico/agendamentos/${encodeURIComponent(resto)}`;
    void pedir<{ pagina: PaginaDoAgendamento }>("GET", url).then((r) =>
      setPagina(r.ok ? (r.dados?.pagina ?? null) : null),
    );
  }, [resto]);
  useEffect(() => {
    const anterior = document.title;
    if (pagina) document.title = `${pagina.titulo} · ${pagina.empresa}`;
    return () => {
      document.title = anterior;
    };
  }, [pagina]);

  const base = pagina ? `/publico/agendamentos/${encodeURIComponent(pagina.codigo)}` : "";
  const buscar = useCallback(
    async (de: string | null, fuso: string) => {
      const q = new URLSearchParams({ fuso, ...(de ? { de } : {}) });
      const r = await pedir<HorariosLivres>("GET", `${base}/horarios?${q}`);
      return r.ok ? (r.dados ?? null) : null;
    },
    // versao: depois de um horário pego, a semana é lida de novo.
    // biome-ignore lint/correctness/useExhaustiveDependencies: versao recarrega de propósito
    [base, versao],
  );

  type Prova = { desafio: DesafioDoAgendamento; resposta: string; em: number } | null;
  const desafio = useRef<{ em: number; prova: Promise<Prova> } | null>(null);
  const novaProva = useCallback(async (): Promise<Prova> => {
    const em = Date.now();
    const d = await pedir<DesafioDoAgendamento>("GET", `${base}/desafio`);
    if (!d.ok || !d.dados) return null;
    return { desafio: d.dados, resposta: await resolverDesafio(d.dados), em };
  }, [base]);
  useEffect(() => {
    if (escolhido && base) desafio.current = { em: Date.now(), prova: novaProva() };
  }, [escolhido, base, novaProva]);

  async function marcar(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (!escolhido) return;
    const f = new FormData(ev.currentTarget);
    setEnviando(true);
    setMensagem(null);
    // O desafio começa a ser resolvido quando o horário é escolhido; só vale 2 segundos depois de pedido.
    const prova = await (desafio.current && Date.now() - desafio.current.em < 9 * 60_000
      ? desafio.current.prova
      : novaProva());
    desafio.current = null;
    if (!prova) {
      setEnviando(false);
      setMensagem({ tipo: "erro", texto: "Não deu para marcar agora. Tente de novo." });
      return;
    }
    const falta = prova.em + 2_200 - Date.now();
    if (falta > 0) await new Promise((r) => setTimeout(r, falta));
    const d = { dados: prova.desafio };
    const resposta = prova.resposta;
    const whatsapp = String(f.get("whatsapp") ?? "").replace(/[^\d+]/g, "");
    const assunto = String(f.get("assunto") ?? "").trim();
    const corpo: PedidoDeMarcacao = {
      inicioEm: escolhido.h.inicioEm,
      fuso: escolhido.fuso,
      nome: String(f.get("nome") ?? "").trim(),
      email: String(f.get("email") ?? "")
        .trim()
        .toLowerCase(),
      ...(whatsapp ? { whatsapp: whatsapp.startsWith("+") ? whatsapp : `+${whatsapp}` } : {}),
      ...(assunto ? { assunto } : {}),
      desafio: d.dados.desafio,
      resposta,
    };
    const r = await pedir<MarcacaoFeita>("POST", `${base}/marcar`, corpo);
    setEnviando(false);
    if (r.ok && r.dados) {
      window.location.assign(`/convite/${r.dados.convite}?marcado=1`);
      return;
    }
    if (r.codigo === "HORARIO_PEGO") {
      setEscolhido(null);
      setVersao((v) => v + 1);
    }
    setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu para marcar agora. Tente de novo." });
  }

  if (pagina === undefined) return <main className="min-h-dvh" aria-busy="true" />;
  if (pagina === null)
    return (
      <main className="mx-auto grid max-w-xl gap-2 px-4 py-16 text-center">
        <h1 className="text-xl font-semibold">Link não encontrado</h1>
        <p className="text-texto-2">O link pode estar incompleto. Fale com a empresa.</p>
      </main>
    );
  const fechado = {
    desligado: "Este link de agendamento não está recebendo marcações agora. Fale com a empresa.",
    usado: "Esta reunião já foi marcada. Se precisar mudar, use o link do convite que chegou por e-mail.",
    vencido: "Este link venceu. Peça um novo à empresa.",
    aberto: null,
  }[pagina.situacao];
  return (
    <main className="mx-auto grid max-w-xl gap-4 px-4 py-10">
      <div className="flex items-center gap-3">
        {pagina.temLogo && (
          <img
            src={`${base}/logo`}
            alt=""
            className="size-10 rounded-md object-cover"
            width={40}
            height={40}
          />
        )}
        <p className="text-sm text-texto-2">{pagina.empresa}</p>
      </div>
      <h1 className="text-2xl font-bold tracking-tight">{pagina.titulo}</h1>
      <p className="flex items-center gap-2 text-texto-2">
        <CalendarClock className="size-4" aria-hidden />
        {pagina.duracaoEmMinutos} minutos
        {pagina.comQuem.length > 0 ? `, com ${pagina.comQuem.join(", ")}` : ""}
      </p>
      {pagina.boasVindas && <p className="whitespace-pre-line">{pagina.boasVindas}</p>}
      {mensagem && <Aviso {...mensagem} />}
      {fechado && <Aviso tipo="erro" texto={fechado} />}
      {!fechado && !escolhido && (
        <Card className="gap-3">
          <CardTitulo>Escolha um horário</CardTitulo>
          <EscolherHorario buscar={buscar} aoEscolher={(h, fuso) => setEscolhido({ h, fuso })} />
        </Card>
      )}
      {!fechado && escolhido && (
        <Card className="gap-3">
          <CardTitulo className="first-letter:uppercase">
            {quandoCurto(escolhido.h, escolhido.fuso)}
          </CardTitulo>
          <CardDescricao>O convite chega no seu e-mail, com o arquivo para a sua agenda.</CardDescricao>
          <form className="grid gap-3" onSubmit={(e) => void marcar(e)}>
            <Campo id="agendar-nome" name="nome" rotulo="Seu nome" required minLength={2} maxLength={200} />
            <Campo
              id="agendar-email"
              name="email"
              type="email"
              rotulo="Seu e-mail"
              required
              maxLength={254}
            />
            <Campo
              id="agendar-whatsapp"
              name="whatsapp"
              type="tel"
              rotulo="WhatsApp, com o código do país (opcional, para os lembretes)"
              placeholder="+55 11 98765-4321"
              maxLength={25}
            />
            <label className="grid gap-1 text-sm" htmlFor="agendar-assunto">
              Sobre o que quer falar? (opcional)
              <textarea
                id="agendar-assunto"
                name="assunto"
                className="min-h-20 rounded-md border border-linha bg-cartao px-3 py-2 text-base"
                maxLength={1000}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={enviando}>
                {enviando ? "Marcando..." : "Marcar reunião"}
              </Button>
              <Button type="button" variant="fantasma" disabled={enviando} onClick={() => setEscolhido(null)}>
                Outro horário
              </Button>
            </div>
          </form>
        </Card>
      )}
      <p className="text-xs text-texto-2">Agendamento pelo Mago OS em nome de {pagina.empresa}.</p>
    </main>
  );
}

// ------------------------------------------------------------------------------------------------ o meu link

/** O próprio link, no Perfil: ligar, o endereço, o texto e as regras. */
export function MeuLinkDeAgendamento() {
  const [link, setLink] = useState<MeuLink | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [versao, setVersao] = useState(0);
  const carregar = useCallback(async () => {
    const r = await pedir<MeuLink>("GET", "/agenda/meu-link");
    setLink(r.dados ?? null);
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  if (!link) return null;

  async function mudar(corpo: Record<string, unknown>, ok: string) {
    const r = await pedir<MeuLink>("POST", "/agenda/meu-link", corpo);
    if (r.ok && r.dados) {
      setLink(r.dados);
      setVersao((v) => v + 1);
    } else await carregar();
    setMensagem(r.ok ? { tipo: "ok", texto: ok } : { tipo: "erro", texto: r.mensagem ?? "" });
  }

  async function salvar(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const texto = (nome: string) => String(f.get(nome) ?? "").trim();
    const numero = (nome: string) => Number(f.get(nome));
    const limite = texto("limite");
    await mudar(
      {
        apelido: texto("apelido"),
        titulo: texto("titulo"),
        boasVindas: texto("boas-vindas") || null,
        local: texto("local") || null,
        link: texto("link") || null,
        duracaoEmMinutos: numero("duracao"),
        antecedenciaEmMinutos: Math.round(numero("antecedencia") * 60),
        intervaloEmMinutos: numero("intervalo"),
        limitePorDia: limite ? Number(limite) : null,
        diasAFrente: numero("dias"),
      },
      "Link salvo.",
    );
  }

  return (
    <Card className="gap-3">
      <CardTitulo>Link de agendamento</CardTitulo>
      <CardDescricao>
        Mande este link ao cliente: ele vê os seus horários livres (expediente, feriados, ausências e
        compromissos, Google incluído), marca sozinho e recebe o convite por e-mail. Você é avisado na hora.
      </CardDescricao>
      {mensagem && <Aviso {...mensagem} />}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={link.ligado}
          onChange={(e) => {
            const ligado = e.target.checked;
            setLink({ ...link, ligado });
            void mudar({ ligado }, ligado ? "Link ligado." : "Link desligado.");
          }}
        />
        Receber marcações pelo link
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <code className="break-all rounded bg-suave px-2 py-1 text-sm">{link.url}</code>
        <Button
          size="pequeno"
          variant="contorno"
          onClick={() =>
            void copiar(link.url).then((ok) =>
              setMensagem(ok ? { tipo: "ok", texto: "Link copiado." } : { tipo: "erro", texto: link.url }),
            )
          }
        >
          <Copy aria-hidden /> Copiar
        </Button>
      </div>
      {!link.enderecoDaEmpresa && (
        <p className="text-sm text-texto-2">
          Quando a empresa escolher o endereço da central de ajuda, o link fica com o seu apelido no endereço.
        </p>
      )}
      <form key={versao} className="grid gap-3" onSubmit={(e) => void salvar(e)}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo id="link-apelido" name="apelido" rotulo="Apelido no endereço" defaultValue={link.apelido} />
          <Campo
            id="link-titulo"
            name="titulo"
            rotulo="Nome da reunião"
            defaultValue={link.titulo}
            required
          />
        </div>
        <label className="grid gap-1 text-sm" htmlFor="link-boas-vindas">
          Texto da página (opcional)
          <textarea
            id="link-boas-vindas"
            name="boas-vindas"
            className="min-h-20 rounded-md border border-linha bg-cartao px-3 py-2 text-base"
            maxLength={1000}
            defaultValue={link.boasVindas ?? ""}
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo id="link-local" name="local" rotulo="Local (opcional)" defaultValue={link.local ?? ""} />
          <Campo
            id="link-chamada"
            name="link"
            rotulo="Link da chamada de vídeo (opcional, https)"
            defaultValue={link.link ?? ""}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo
            id="link-duracao"
            name="duracao"
            type="number"
            min={5}
            max={480}
            rotulo="Duração (minutos)"
            defaultValue={link.regras.duracaoEmMinutos}
          />
          <Campo
            id="link-antecedencia"
            name="antecedencia"
            type="number"
            min={0}
            max={720}
            step={0.5}
            rotulo="Antecedência mínima (horas)"
            defaultValue={link.regras.antecedenciaEmMinutos / 60}
          />
          <Campo
            id="link-intervalo"
            name="intervalo"
            type="number"
            min={0}
            max={240}
            rotulo="Intervalo entre reuniões (minutos)"
            defaultValue={link.regras.intervaloEmMinutos}
          />
          <Campo
            id="link-limite"
            name="limite"
            type="number"
            min={1}
            max={48}
            rotulo="Limite por dia (vazio: sem limite)"
            defaultValue={link.regras.limitePorDia ?? ""}
          />
          <Campo
            id="link-dias"
            name="dias"
            type="number"
            min={1}
            max={90}
            rotulo="Até quantos dias à frente"
            defaultValue={link.regras.diasAFrente}
          />
        </div>
        <div>
          <Button type="submit">Salvar</Button>
        </div>
      </form>
    </Card>
  );
}

// ------------------------------------------------------------------------------------------------ o link de uma reunião

/** O link de uma reunião específica, para o negócio ou o chamado: quem participa, a duração e o endereço. */
export function LinkDeReuniao({
  euId,
  titulo,
  negocioId,
  chamadoId,
}: {
  euId: string;
  titulo: string;
  negocioId?: string;
  chamadoId?: string;
}) {
  const pessoas = usePessoas();
  const [aberto, setAberto] = useState(false);
  const [participantes, setParticipantes] = useState<string[]>([]);
  const [links, setLinks] = useState<Link[]>([]);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const de = negocioId ? `negocioId=${negocioId}` : `chamadoId=${chamadoId}`;
  const carregar = useCallback(async () => {
    const r = await pedir<{ links: Link[] }>("GET", `/agenda/links-de-reuniao?${de}`);
    setLinks(r.dados?.links ?? []);
  }, [de]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function criar(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const r = await pedir<Link>("POST", "/agenda/links-de-reuniao", {
      titulo: String(f.get("titulo") ?? "").trim(),
      duracaoEmMinutos: Number(f.get("duracao")),
      participantes,
      ...(negocioId ? { negocioId } : {}),
      ...(chamadoId ? { chamadoId } : {}),
    });
    if (r.ok && r.dados) {
      const ok = await copiar(r.dados.url);
      setMensagem({
        tipo: "ok",
        texto: ok ? "Link criado e copiado. Vale por 14 dias, para uma marcação." : r.dados.url,
      });
      setAberto(false);
      setParticipantes([]);
      void carregar();
    } else setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
  }

  return (
    <div className="grid gap-2">
      {mensagem && <Aviso {...mensagem} />}
      {links.map((l) => (
        <div key={l.id} className="flex flex-wrap items-center gap-2 text-sm">
          <Link2 className="size-4" aria-hidden />
          <span>
            {l.titulo}, vence em {new Date(l.venceEm).toLocaleDateString("pt-BR")}
          </span>
          <Button
            size="pequeno"
            variant="fantasma"
            onClick={() =>
              void copiar(l.url).then((ok) =>
                setMensagem(ok ? { tipo: "ok", texto: "Link copiado." } : { tipo: "erro", texto: l.url }),
              )
            }
          >
            <Copy aria-hidden /> Copiar link
          </Button>
        </div>
      ))}
      {!aberto && (
        <div>
          <Button size="pequeno" variant="contorno" onClick={() => setAberto(true)}>
            <Link2 aria-hidden /> Link para o cliente marcar
          </Button>
        </div>
      )}
      {aberto && (
        <Card className="gap-3">
          <CardDescricao>
            O cliente vê só os horários em que você e quem você marcar abaixo estão livres, e marca uma vez.
          </CardDescricao>
          <form className="grid gap-3" onSubmit={(e) => void criar(e)}>
            <Campo
              id="reuniao-titulo"
              name="titulo"
              rotulo="Nome da reunião"
              defaultValue={titulo}
              required
            />
            <Campo
              id="reuniao-duracao"
              name="duracao"
              type="number"
              min={5}
              max={480}
              rotulo="Duração (minutos)"
              defaultValue={30}
            />
            <div className="grid gap-1.5 text-sm">
              <span className="font-medium">Quem mais participa</span>
              <div className="flex flex-wrap gap-3">
                {pessoas
                  .filter((p) => p.id !== euId)
                  .map((p) => (
                    <label key={p.id} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={participantes.includes(p.id)}
                        onChange={(x) =>
                          setParticipantes(
                            x.target.checked
                              ? [...participantes, p.id]
                              : participantes.filter((y) => y !== p.id),
                          )
                        }
                      />
                      {p.nome}
                    </label>
                  ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="submit">Criar e copiar o link</Button>
              <Button type="button" variant="fantasma" onClick={() => setAberto(false)}>
                Voltar
              </Button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}
