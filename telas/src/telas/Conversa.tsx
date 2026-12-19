/**
 * Conversa com o mago (M4-02, decisão 5 da spec): a pessoa fala com o coordenador, que cria as tarefas e passa ao
 * especialista. Aberta pelo mago no menu de baixo do celular, pelo botão do menu lateral ou por Ctrl+J. Cada pessoa
 * vê só as conversas dela. O texto do agente aparece sempre como texto (nunca HTML). Enquanto o agente trabalha, a
 * tela pergunta a cada 2 segundos se ele já respondeu.
 *
 * Botão de anexar (M10-11): um arquivo por mensagem (no celular, também a câmera), com a prévia e o X para tirar antes
 * de enviar. O arquivo espera o uso na caixa de arquivos recebidos, e o agente o usa como pelo Telegram e pelo
 * WhatsApp (comprovante de reembolso ou anexo de uma tarefa).
 *
 * Conversa falada (M12-15, decisão 0133): o botão do microfone liga o reconhecimento e a fala do aparelho. O que a
 * pessoa fala vai como mensagem (com a marca porVoz), a resposta é falada curta (os detalhes ficam na tela) e a ação
 * guardada aparece como cartão: o "sim" ou o "não" falados, ou os botões, decidem.
 */

import {
  AVISO_DA_TELA,
  arquivoNoTextoDaMensagem,
  type ConfirmacaoDeVoz,
  type Conversa as ConversaDoContrato,
  extensaoBloqueada,
  type MensagemDeConversa,
  prepararFala,
  respostaDaConfirmacao,
  TAMANHO_MAXIMO_DO_ARQUIVO_RECEBIDO,
} from "@mago-os/contratos";
import { ArrowLeft, Camera, FileText, Mic, MicOff, Paperclip, Plus, Send, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AvaliarResposta } from "@/componentes/AvaliarResposta";
import { Mago } from "@/componentes/Mago";
import { Button } from "@/componentes/ui/button";
import { cn } from "@/lib/utils";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import {
  AvisoDaConversaFalada,
  aceitarAviso,
  avisoJaAceito,
  CartaoDeConfirmacao,
  NAO_RECONHECE_FALA,
  PainelDaConversaFalada,
  useConversaFalada,
} from "./ConversaFalada";

interface AgenteDaConversa {
  id: string;
  nome: string;
  situacao: string;
}

interface Lista {
  coordenador: AgenteDaConversa | null;
  /** Os especialistas com quem a pessoa pode falar direto (administrador e gestor). */
  especialistas: AgenteDaConversa[];
  conversas: ConversaDoContrato[];
}

interface Aberta {
  conversa: ConversaDoContrato;
  mensagens: MensagemDeConversa[];
  emAndamento: number;
  /** M12-15: as ações guardadas da conversa falada. */
  confirmacoes?: ConfirmacaoDeVoz[];
}

/** O que o aparelho fala de uma mensagem do agente: curta, com os detalhes na tela. */
function textoParaFalar(m: MensagemDeConversa, pendente: ConfirmacaoDeVoz | null): string {
  if (pendente && Date.parse(pendente.criadaEm) <= Date.parse(m.criadaEm))
    return `${pendente.resumo}. Confirma?`;
  return prepararFala(m.texto, "pt", AVISO_DA_TELA.pt)?.falado ?? "A resposta está na tela.";
}

/** O arquivo escolhido, ainda não enviado; a prévia é só das imagens. */
interface Anexo {
  arquivo: File;
  previa: string | null;
}

const tamanhoParaLer = (b: number) =>
  b >= 1_048_576
    ? `${(b / 1_048_576).toFixed(1).replace(".", ",")} MB`
    : `${Math.max(1, Math.round(b / 1024))} KB`;

function emBase64(arquivo: File): Promise<string> {
  return new Promise((ok, erro) => {
    const leitor = new FileReader();
    leitor.onload = () => ok(String(leitor.result).replace(/^data:[^,]*,/, ""));
    leitor.onerror = () => erro(leitor.error);
    leitor.readAsDataURL(arquivo);
  });
}

/** O tipo que o navegador informa, ou o genérico quando ele não sabe. */
const tipoDoArquivo = (arquivo: File) =>
  /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(arquivo.type) && arquivo.type.length <= 120
    ? arquivo.type
    : "application/octet-stream";

/** O que impede o arquivo de ir, conferido antes de ler (a API confere de novo). */
function problemaDoArquivo(arquivo: File): string | null {
  if (arquivo.size === 0) return "O arquivo está vazio.";
  if (arquivo.size > TAMANHO_MAXIMO_DO_ARQUIVO_RECEBIDO)
    return "Esse arquivo passa de 25 MB, o limite para o Mago OS receber.";
  if (extensaoBloqueada(arquivo.name))
    return "Esse tipo de arquivo não é aceito (pode rodar um programa). Mande outro formato, como PDF ou imagem.";
  return null;
}

const SUGESTOES = [
  "Planeja a migração do blog para o WordPress novo, com prazo sexta",
  "Cria uma tarefa para revisar o contrato do cliente até amanhã",
];

export function Conversa({ euId }: { euId: string }) {
  const [lista, setLista] = useState<Lista | null>(null);
  const [abertaId, setAbertaId] = useState<string | null>(() =>
    new URLSearchParams(location.search).get("c"),
  );
  const [aberta, setAberta] = useState<Aberta | null>(null);
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  /** Com quem é a conversa nova: vazio é o coordenador. */
  const [falarCom, setFalarCom] = useState("");
  const [anexo, setAnexo] = useState<Anexo | null>(null);
  const [avisoDaFala, setAvisoDaFala] = useState(false);
  const [decidindo, setDecidindo] = useState(false);
  /** A última mensagem que o aparelho já falou (ou que já estava na tela quando a conversa falada ligou). */
  const ultimaFalada = useRef<string | null>(null);
  const abertaRef = useRef<Aberta | null>(null);
  abertaRef.current = aberta;
  const falada = useConversaFalada((t) => void tratarFala(t));
  const fim = useRef<HTMLDivElement>(null);
  const escolherArquivo = useRef<HTMLInputElement>(null);
  const tirarFoto = useRef<HTMLInputElement>(null);
  // A prévia ocupa memória do navegador até sair da tela.
  useEffect(() => {
    const previa = anexo?.previa;
    return () => {
      if (previa) URL.revokeObjectURL(previa);
    };
  }, [anexo]);

  function anexar(arquivo: File | undefined) {
    if (!arquivo) return;
    const problema = problemaDoArquivo(arquivo);
    if (problema) return setErro(problema);
    setErro(null);
    setAnexo({
      arquivo,
      previa: arquivo.type.startsWith("image/") ? URL.createObjectURL(arquivo) : null,
    });
  }

  const carregarLista = useCallback(async () => {
    const r = await pedir<Lista>("GET", "/conversas");
    if (r.ok && r.dados) setLista(r.dados);
  }, []);
  const idAberto = useRef(abertaId);
  idAberto.current = abertaId;
  const carregarAberta = useCallback(async (id: string) => {
    const r = await pedir<Aberta>("GET", `/conversas/${encodeURIComponent(id)}`);
    // A resposta de uma conversa que a pessoa já trocou não entra na tela.
    if (idAberto.current !== id) return;
    if (r.ok && r.dados) setAberta(r.dados);
    else if (r.codigo === "CONVERSA_NAO_ENCONTRADA") {
      setAberta(null);
      setAbertaId(null);
    }
    // Falha de rede: mantém o que está na tela, e a próxima volta tenta de novo.
  }, []);

  useEffect(() => {
    void carregarLista();
  }, [carregarLista]);
  useEffect(() => {
    if (abertaId) void carregarAberta(abertaId);
    else setAberta(null);
    const url = abertaId ? `/conversa?c=${abertaId}` : "/conversa";
    if (location.pathname + location.search !== url) history.replaceState(null, "", url);
  }, [abertaId, carregarAberta]);
  // Enquanto o agente trabalha, pergunta de novo a cada 2 segundos; na conversa falada, também a cada 3 (a resposta
  // de uma tarefa demorada chega depois e é falada).
  const trabalhando = (aberta?.emAndamento ?? 0) > 0;
  const ligada = falada.ligada;
  useEffect(() => {
    if (!abertaId || (!trabalhando && !ligada)) return;
    const t = window.setInterval(() => void carregarAberta(abertaId), trabalhando ? 2000 : 3000);
    return () => window.clearInterval(t);
  }, [trabalhando, ligada, abertaId, carregarAberta]);
  // Conversa falada: fala o que o agente (ou o sistema) mandou depois da última fala.
  const { falar, voltarAOuvir } = falada;
  useEffect(() => {
    if (!ligada || !aberta) return;
    const mensagens = aberta.mensagens;
    const desde = ultimaFalada.current ? mensagens.findIndex((m) => m.id === ultimaFalada.current) : -1;
    const novas = mensagens.slice(desde + 1).filter((m) => m.autor.tipo !== "pessoa");
    const ultima = mensagens.at(-1);
    if (ultima) ultimaFalada.current = ultima.id;
    if (novas.length === 0) {
      if (aberta.emAndamento === 0) voltarAOuvir();
      return;
    }
    const pendente = aberta.confirmacoes?.find((c) => c.situacao === "pendente") ?? null;
    void falar(novas.map((m) => textoParaFalar(m, pendente)).join(" "));
  }, [ligada, aberta, falar, voltarAOuvir]);
  useEffect(() => {
    fim.current?.scrollIntoView({ block: "end" });
  }, [aberta?.mensagens.length, aberta?.emAndamento]);

  async function enviar(conteudo: string, porVoz = false) {
    const limpo = conteudo.trim();
    if ((!limpo && !anexo) || enviando) return;
    if (porVoz) falada.esperar();
    setEnviando(true);
    setErro(null);
    let arquivo: { nome: string; tipo: string; base64: string } | undefined;
    if (anexo) {
      try {
        arquivo = {
          nome: anexo.arquivo.name.slice(0, 200) || "arquivo",
          tipo: tipoDoArquivo(anexo.arquivo),
          base64: await emBase64(anexo.arquivo),
        };
      } catch {
        setEnviando(false);
        return setErro("Não foi possível ler o arquivo. Escolha de novo.");
      }
    }
    const r = await pedir<{ conversa: ConversaDoContrato }>("POST", "/conversas/mensagens", {
      ...(abertaId ? { conversaId: abertaId } : falarCom ? { agenteId: falarCom } : {}),
      ...(limpo ? { texto: limpo } : {}),
      ...(arquivo ? { arquivo } : {}),
      ...(porVoz ? { porVoz: true } : {}),
    });
    setEnviando(false);
    if (!r.ok || !r.dados) {
      const mensagem = r.mensagem ?? "Não foi possível enviar.";
      if (porVoz) void falada.falar(mensagem);
      return setErro(mensagem);
    }
    setTexto("");
    setAnexo(null);
    if (r.dados.conversa.id !== abertaId) setAbertaId(r.dados.conversa.id);
    else void carregarAberta(r.dados.conversa.id);
    void carregarLista();
  }

  /** O que a pessoa falou: o "sim" ou o "não" da ação guardada, ou uma mensagem nova (que cancela a guardada). */
  async function tratarFala(texto: string) {
    const pendente = abertaRef.current?.confirmacoes?.find((c) => c.situacao === "pendente");
    const resposta = pendente ? respostaDaConfirmacao(texto) : null;
    if (pendente && resposta) return decidir(pendente, resposta === "sim" ? "confirmar" : "cancelar", true);
    return enviar(texto, true);
  }

  async function decidir(c: ConfirmacaoDeVoz, decisao: "confirmar" | "cancelar", porVoz = false) {
    if (decidindo) return;
    setDecidindo(true);
    setErro(null);
    if (porVoz) falada.esperar();
    const r = await pedir(
      "POST",
      `/conversas/${encodeURIComponent(c.conversaId)}/confirmacoes/${encodeURIComponent(c.id)}`,
      {
        decisao,
        ...(porVoz ? { porVoz: true } : {}),
      },
    );
    setDecidindo(false);
    if (!r.ok) {
      const mensagem = r.mensagem ?? "Não foi possível decidir.";
      setErro(mensagem);
      if (porVoz) void falada.falar(mensagem);
    }
    // O resultado chega como mensagem na conversa (e é falado na conversa falada).
    await carregarAberta(c.conversaId);
  }

  function ligarOuDesligarFala() {
    if (falada.ligada) return falada.desligar();
    if (!falada.suportado) return setErro(NAO_RECONHECE_FALA);
    if (!avisoJaAceito()) return setAvisoDaFala(true);
    comecarAFalar();
  }

  function comecarAFalar() {
    setAvisoDaFala(false);
    setErro(null);
    ultimaFalada.current = abertaRef.current?.mensagens.at(-1)?.id ?? null;
    falada.ligar();
  }

  async function apagar(id: string) {
    if (!window.confirm("Apagar esta conversa? As tarefas criadas continuam.")) return;
    await pedir("DELETE", `/conversas/${encodeURIComponent(id)}`);
    if (abertaId === id) setAbertaId(null);
    void carregarLista();
  }

  const agentes = [...(lista?.coordenador ? [lista.coordenador] : []), ...(lista?.especialistas ?? [])];
  // O agente da conversa aberta, ou o escolhido para a conversa nova (vazio: o coordenador).
  const idDoAgente = aberta?.conversa.agenteId ?? (falarCom || lista?.coordenador?.id);
  const coordenador = agentes.find((a) => a.id === idDoAgente) ?? lista?.coordenador ?? null;
  const pensando = (aberta?.emAndamento ?? 0) > 0;
  const nome = coordenador?.nome ?? "Coordenador";

  return (
    <main className="mx-auto grid w-full min-w-0 max-w-5xl gap-4 px-4 py-5 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)] md:py-8">
      <aside className={cn("grid min-w-0 content-start gap-2", abertaId && "hidden md:grid")}>
        <Button onClick={() => setAbertaId(null)} variant="contorno">
          <Plus /> Conversa nova
        </Button>
        {lista?.conversas.length === 0 && <p className="text-sm text-texto-2">Nenhuma conversa ainda.</p>}
        <ul className="grid min-w-0 gap-1">
          {lista?.conversas.map((c) => (
            <li key={c.id} className="group flex min-w-0 items-center gap-1">
              <button
                type="button"
                onClick={() => setAbertaId(c.id)}
                className={cn(
                  "min-w-0 flex-1 truncate rounded-md px-3 py-2 text-left text-sm",
                  c.id === abertaId ? "bg-tinta text-sobre-tinta" : "hover:bg-suave",
                )}
                title={c.canal === "telegram" ? "Conversa pelo Telegram" : undefined}
              >
                {c.canal === "telegram" && (
                  <Send className="mr-1.5 inline size-3.5 align-[-2px]" aria-label="Pelo Telegram" />
                )}
                {c.titulo}
              </button>
              <button
                type="button"
                onClick={() => void apagar(c.id)}
                aria-label={`Apagar a conversa ${c.titulo}`}
                className="rounded p-1.5 text-texto-2 opacity-60 hover:text-perigo group-hover:opacity-100"
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <section className="grid min-h-[60dvh] min-w-0 grid-rows-[auto_1fr_auto] gap-3">
        <div className="flex items-center gap-2">
          {abertaId && (
            <button
              type="button"
              onClick={() => setAbertaId(null)}
              className="md:hidden"
              aria-label="Voltar às conversas"
            >
              <ArrowLeft className="size-5" />
            </button>
          )}
          <Mago tamanho={32} estado={pensando ? "pensando" : enviando ? "ouvindo" : "parado"} />
          <div className="min-w-0">
            <h1 className="truncate text-lg font-semibold">
              {aberta?.conversa.titulo ?? `Fale com o ${nome}`}
            </h1>
            <p className="text-xs text-texto-2">
              {pensando ? `${nome} está trabalhando...` : "Peça uma tarefa, um plano ou um acompanhamento."}
            </p>
          </div>
        </div>

        <div className="grid min-h-0 content-start gap-3 overflow-y-auto">
          {coordenador && coordenador.situacao !== "ativo" && (
            <Aviso
              tipo="erro"
              texto={`${nome} ainda está pausado. O administrador escolhe o modelo de IA e liga em Agentes.`}
            />
          )}
          {!aberta && (lista?.especialistas.length ?? 0) > 0 && (
            <label className="grid gap-1.5 text-sm font-medium">
              Falar com
              <select
                value={falarCom}
                onChange={(e) => setFalarCom(e.target.value)}
                className="h-11 w-full min-w-0 rounded-md border border-linha bg-cartao px-3 text-base font-normal"
              >
                <option value="">
                  {lista?.coordenador?.nome ?? "Coordenador"} (recebe e distribui os pedidos)
                </option>
                {lista?.especialistas.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.nome} (direto, sem passar pelo coordenador)
                  </option>
                ))}
              </select>
            </label>
          )}
          {!aberta && (
            <div className="grid gap-2">
              {SUGESTOES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setTexto(s)}
                  className="rounded-lg border border-linha p-3 text-left text-sm hover:bg-suave"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
          {aberta?.mensagens.map((m) => (
            <BolhaDaMensagem
              key={m.id}
              mensagem={m}
              minha={m.autor.tipo === "pessoa" && m.autor.pessoaId === euId}
            />
          ))}
          {aberta?.confirmacoes
            ?.filter((c) => c.situacao === "pendente")
            .map((c) => (
              <CartaoDeConfirmacao
                key={c.id}
                confirmacao={c}
                decidindo={decidindo}
                aoDecidir={(d) => void decidir(c, d)}
              />
            ))}
          {pensando && <p className="text-sm text-texto-2">...</p>}
          <div ref={fim} />
        </div>

        <form
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void enviar(texto);
          }}
        >
          {(erro ?? falada.erro) && <Aviso tipo="erro" texto={(erro ?? falada.erro) as string} />}
          {avisoDaFala && (
            <AvisoDaConversaFalada
              aoComecar={() => {
                aceitarAviso();
                comecarAFalar();
              }}
              aoFechar={() => setAvisoDaFala(false)}
            />
          )}
          {falada.estado !== "desligado" && (
            <PainelDaConversaFalada
              estado={falada.estado}
              parcial={falada.parcial}
              aoParar={falada.pararDeFalar}
              aoEncerrar={falada.desligar}
            />
          )}
          {anexo && (
            <div className="flex min-w-0 items-center gap-3 rounded-md border border-linha bg-suave p-2">
              {anexo.previa ? (
                <img
                  src={anexo.previa}
                  alt={`Prévia de ${anexo.arquivo.name}`}
                  className="size-14 shrink-0 rounded object-cover"
                />
              ) : (
                <FileText className="size-8 shrink-0 text-texto-2" aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{anexo.arquivo.name}</p>
                <p className="text-xs text-texto-2">{tamanhoParaLer(anexo.arquivo.size)}</p>
              </div>
              <button
                type="button"
                onClick={() => setAnexo(null)}
                aria-label={`Tirar o arquivo ${anexo.arquivo.name}`}
                className="rounded p-2 text-texto-2 hover:text-perigo"
              >
                <X className="size-4" />
              </button>
            </div>
          )}
          <input
            ref={escolherArquivo}
            type="file"
            className="hidden"
            aria-label="Escolher o arquivo"
            onChange={(e) => {
              anexar(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <input
            ref={tirarFoto}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            aria-label="Foto da câmera"
            onChange={(e) => {
              anexar(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <div className="flex items-end gap-2">
            <Button
              className="shrink-0"
              type="button"
              variant="contorno"
              onClick={() => escolherArquivo.current?.click()}
              disabled={enviando}
              aria-label="Anexar arquivo"
              title="Anexar arquivo (até 25 MB)"
            >
              <Paperclip />
            </Button>
            <Button
              type="button"
              variant="contorno"
              onClick={() => tirarFoto.current?.click()}
              disabled={enviando}
              aria-label="Tirar foto"
              className="shrink-0 md:hidden"
            >
              <Camera />
            </Button>
            <label htmlFor="mensagem" className="sr-only">
              Mensagem para o {nome}
            </label>
            <textarea
              id="mensagem"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void enviar(texto);
                }
              }}
              maxLength={4000}
              rows={2}
              placeholder={anexo ? "O que fazer com o arquivo (opcional)" : `Escreva para o ${nome}`}
              className="min-h-11 w-0 min-w-0 flex-1 resize-none rounded-md border border-linha bg-cartao px-3 py-2 text-base"
            />
            <Button
              className="shrink-0"
              type="button"
              variant={falada.ligada ? undefined : "contorno"}
              onClick={ligarOuDesligarFala}
              aria-label={falada.ligada ? "Encerrar a conversa falada" : "Conversa falada"}
              aria-pressed={falada.ligada}
              title={falada.ligada ? "Encerrar a conversa falada" : "Falar com o agente"}
            >
              {falada.ligada ? <MicOff /> : <Mic />}
            </Button>
            <Button
              className="shrink-0"
              type="submit"
              disabled={enviando || pensando || (!texto.trim() && !anexo)}
              aria-label="Enviar"
            >
              <Send />
            </Button>
          </div>
        </form>
      </section>
    </main>
  );
}

function BolhaDaMensagem({ mensagem, minha }: { mensagem: MensagemDeConversa; minha: boolean }) {
  const sistema = mensagem.autor.tipo === "sistema";
  // O arquivo que a pessoa mandou (por aqui, pelo Telegram ou pelo WhatsApp) aparece à parte, sem o id para o agente.
  const arquivo = mensagem.autor.tipo === "pessoa" ? arquivoNoTextoDaMensagem(mensagem.texto) : null;
  const tamanho = arquivo?.detalhes.split(", ")[1];
  return (
    <div className={cn("grid max-w-[85%] gap-1", minha ? "justify-self-end" : "justify-self-start")}>
      <div
        className={cn(
          "whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm",
          minha ? "bg-tinta text-sobre-tinta" : sistema ? "border border-alerta/40 bg-suave" : "bg-suave",
        )}
      >
        {/* Texto puro: o React não interpreta HTML vindo do agente. */}
        {arquivo ? (
          <>
            {arquivo.legenda && <span className="mb-2 block">{arquivo.legenda}</span>}
            <span className="flex min-w-0 items-center gap-1.5">
              <Paperclip className="size-3.5 shrink-0" aria-label="Arquivo" />
              <span className="truncate">{arquivo.nome}</span>
              {tamanho && <span className="shrink-0 opacity-75">{tamanho}</span>}
            </span>
          </>
        ) : (
          mensagem.texto
        )}
      </div>
      {(mensagem.tarefas.length > 0 || (mensagem.execucaoId && !minha)) && (
        <div className="flex flex-wrap gap-2 text-xs">
          {mensagem.tarefas.map((id, i) => (
            <a key={id} href={`/tarefas/${id}`} className="underline">
              {mensagem.tarefas.length > 1 ? `Abrir tarefa ${i + 1}` : "Abrir a tarefa"}
            </a>
          ))}
          {mensagem.execucaoId && !minha && (
            <a href={`/execucoes/${mensagem.execucaoId}`} className="text-texto-2 underline">
              Ver passo a passo
            </a>
          )}
        </div>
      )}
      {mensagem.autor.tipo === "agente" && (
        <AvaliarResposta tipo="mensagem_do_coordenador" id={mensagem.id} carregar={false} />
      )}
    </div>
  );
}
