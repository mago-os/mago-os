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
 *
 * Voz em tempo real (M12-16, decisão 0134): quem escolheu a voz em tempo real (e a empresa liberou) conversa com o
 * provedor de voz direto do aparelho; os pedidos vão ao coordenador como mensagens faladas, com as mesmas regras e a
 * mesma confirmação. Sem conta, no limite ou com falha, a conversa volta para a voz do aparelho com o aviso.
 *
 * Navegação (M12-17, decisão 0135): a resposta pode levar um lugar do Mago OS (abrir_tela ou abrir_formulario). Se é
 * a resposta do pedido que a pessoa acabou de fazer nesta tela, o app muda de tela sozinho; nos outros casos (resposta
 * que chegou depois ou conversa antiga), aparece o botão "Abrir", e nada muda sem o toque.
 */

import {
  AVISO_DA_TELA,
  arquivoNoTextoDaMensagem,
  type ConfirmacaoDeVoz,
  type Conversa as ConversaDoContrato,
  caminhoInterno,
  extensaoBloqueada,
  type FerramentaDaVoz,
  type MensagemDeConversa,
  type MinhaVoz,
  NOMES_DOS_PERSONAGENS,
  prepararFala,
  respostaDaConfirmacao,
  TAMANHO_MAXIMO_DO_ARQUIVO_RECEBIDO,
} from "@mago-os/contratos";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  FileText,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AvaliarResposta } from "@/componentes/AvaliarResposta";
import type { EstadoDoMago } from "@/componentes/desenho-do-mago";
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
import { avisoDoProvedor } from "./Voz";
import { type EstadoDoTempoReal, useVozEmTempoReal } from "./VozEmTempoReal";

const TEXTO_DO_TEMPO_REAL: Record<Exclude<EstadoDoTempoReal, "desligado">, string> = {
  conectando: "Conectando a voz em tempo real...",
  ouvindo: "Voz em tempo real. Pode falar.",
  falando: "Falando. Fale por cima para interromper.",
  esperando: "Perguntando ao coordenador...",
};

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

/** O estado do rosto pelo estado da voz: esperando a resposta (ou o coordenador trabalhando) é "pensando". */
function estadoDoRosto(voz: string, pensando: boolean): EstadoDoMago {
  if (voz === "falando") return "falando";
  if (voz === "conectando" || voz === "esperando" || pensando) return "pensando";
  if (voz === "ouvindo") return "ouvindo";
  return "parado";
}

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
  // M12-17: o pedido que a pessoa acabou de fazer aqui. A resposta dele que leva um lugar muda a tela sozinha.
  const pedidoDoMomento = useRef<{ conversaId: string; mensagemId: string } | null>(null);
  useEffect(() => {
    const pedido = pedidoDoMomento.current;
    if (!pedido || !aberta || aberta.conversa.id !== pedido.conversaId) return;
    const inicio = aberta.mensagens.findIndex((m) => m.id === pedido.mensagemId);
    if (inicio < 0) return;
    const respostas = aberta.mensagens.slice(inicio + 1).filter((m) => m.autor.tipo === "agente");
    const comDestino = respostas.find((m) => m.destino && caminhoInterno(m.destino.caminho));
    if (comDestino?.destino) {
      pedidoDoMomento.current = null;
      window.location.assign(comDestino.destino.caminho);
      return;
    }
    // A resposta chegou sem lugar: o que vier depois (outra tarefa) só mostra o botão "Abrir".
    if (aberta.emAndamento === 0 && respostas.length > 0) pedidoDoMomento.current = null;
  }, [aberta]);
  const falada = useConversaFalada((t) => void tratarFala(t));
  // M12-16: a voz da pessoa (aparelho ou tempo real) e a voz em tempo real.
  const [minhaVoz, setMinhaVoz] = useState<MinhaVoz | null>(null);
  const [avisoDoTempoReal, setAvisoDoTempoReal] = useState(false);
  useEffect(() => {
    void pedir<MinhaVoz>("GET", "/voz/minha").then((r) => {
      if (r.ok && r.dados) setMinhaVoz(r.dados);
    });
  }, []);
  const tempoReal = useVozEmTempoReal({
    ferramenta: (nome, args) => atenderFerramenta(nome, args),
    aoTerminar: (fim) => {
      // comecarAFalar limpa o erro: o aviso de por que voltou para o aparelho vem depois.
      if (fim.voltarParaOAparelho && falada.suportado) comecarAFalar();
      setErro(fim.motivo);
    },
  });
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
  // M12-18: o personagem da pessoa (ou o padrão da empresa); "desligado" fica só o ícone.
  const rosto = minhaVoz?.rosto?.efetivo ?? "mago";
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
    const r = await pedir<{ conversa: ConversaDoContrato; mensagem: MensagemDeConversa }>(
      "POST",
      "/conversas/mensagens",
      {
        ...(abertaId ? { conversaId: abertaId } : falarCom ? { agenteId: falarCom } : {}),
        ...(limpo ? { texto: limpo } : {}),
        ...(arquivo ? { arquivo } : {}),
        ...(porVoz ? { porVoz: true } : {}),
      },
    );
    setEnviando(false);
    if (!r.ok || !r.dados) {
      const mensagem = r.mensagem ?? "Não foi possível enviar.";
      if (porVoz) void falada.falar(mensagem);
      return setErro(mensagem);
    }
    setTexto("");
    setAnexo(null);
    pedidoDoMomento.current = { conversaId: r.dados.conversa.id, mensagemId: r.dados.mensagem.id };
    if (r.dados.conversa.id !== abertaId) setAbertaId(r.dados.conversa.id);
    else void carregarAberta(r.dados.conversa.id);
    void carregarLista();
  }

  /** Espera o coordenador responder (sem tarefa em andamento e com mensagem nova) e devolve o que falar. */
  async function esperarResposta(conversaId: string, desde: string | null): Promise<string> {
    for (let i = 0; i < 80; i++) {
      await new Promise((pronto) => window.setTimeout(pronto, 1500));
      const r = await pedir<Aberta>("GET", `/conversas/${encodeURIComponent(conversaId)}`);
      if (!r.ok || !r.dados) continue;
      if (idAberto.current === conversaId) setAberta(r.dados);
      const mensagens = r.dados.mensagens;
      const inicio = desde ? mensagens.findIndex((m) => m.id === desde) : -1;
      const novas = mensagens.slice(inicio + 1).filter((m) => m.autor.tipo !== "pessoa");
      if (r.dados.emAndamento === 0 && novas.length > 0) {
        const pendente = r.dados.confirmacoes?.find((c) => c.situacao === "pendente") ?? null;
        return novas.map((m) => textoParaFalar(m, pendente)).join(" ");
      }
    }
    return "O coordenador ainda está trabalhando. A resposta vai aparecer na tela.";
  }

  /** As ferramentas do modelo de voz em tempo real: o pedido vai ao coordenador como mensagem falada. */
  async function atenderFerramenta(nome: FerramentaDaVoz, args: Record<string, unknown>): Promise<string> {
    const atual = abertaRef.current;
    const pendente = atual?.confirmacoes?.find((c) => c.situacao === "pendente") ?? null;
    const desde = atual?.mensagens.at(-1)?.id ?? null;
    const texto = String(args.texto ?? "")
      .trim()
      .slice(0, 4000);
    const resposta = nome === "pedir_ao_coordenador" && pendente ? respostaDaConfirmacao(texto) : null;
    const decisao =
      nome === "confirmar_acao" || resposta === "sim"
        ? "confirmar"
        : nome === "cancelar_acao" || resposta === "nao"
          ? "cancelar"
          : null;
    if (decisao) {
      if (!pendente) return "Não há nenhuma ação esperando a confirmação.";
      const r = await pedir(
        "POST",
        `/conversas/${encodeURIComponent(pendente.conversaId)}/confirmacoes/${encodeURIComponent(pendente.id)}`,
        { decisao, porVoz: true },
      );
      if (!r.ok) return r.mensagem ?? "Não foi possível decidir.";
      return esperarResposta(pendente.conversaId, desde);
    }
    if (!texto) return "Não entendi o pedido.";
    const r = await pedir<{ conversa: ConversaDoContrato; mensagem: MensagemDeConversa }>(
      "POST",
      "/conversas/mensagens",
      {
        ...(idAberto.current ? { conversaId: idAberto.current } : falarCom ? { agenteId: falarCom } : {}),
        texto,
        porVoz: true,
      },
    );
    if (!r.ok || !r.dados) return r.mensagem ?? "Não foi possível enviar.";
    const conversaId = r.dados.conversa.id;
    pedidoDoMomento.current = { conversaId, mensagemId: r.dados.mensagem.id };
    if (conversaId !== idAberto.current) {
      idAberto.current = conversaId;
      setAbertaId(conversaId);
    }
    void carregarLista();
    return esperarResposta(conversaId, conversaId === atual?.conversa.id ? desde : null);
  }

  /** O botão rápido: troca a voz da pessoa e continua a conversa falada com a outra. */
  async function trocarVoz(voz: "aparelho" | "tempo_real", aceitoOAviso = false) {
    if (voz === "tempo_real" && minhaVoz && !minhaVoz.avisoAceito && !aceitoOAviso)
      return setAvisoDoTempoReal(true);
    setAvisoDoTempoReal(false);
    const r = await pedir<MinhaVoz>("POST", "/voz/minha", {
      voz,
      ...(aceitoOAviso ? { aceitoOAviso: true } : {}),
    });
    if (!r.ok || !r.dados) return setErro(r.mensagem ?? "Não foi possível trocar a voz.");
    setMinhaVoz(r.dados);
    setErro(null);
    if (voz === "tempo_real") {
      falada.desligar();
      void tempoReal.ligar();
    } else {
      tempoReal.desligar();
      comecarAFalar();
    }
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
    if (tempoReal.ligada) return tempoReal.desligar();
    if (falada.ligada) return falada.desligar();
    if (minhaVoz?.preferencia === "tempo_real" && minhaVoz.tempoReal.liberada) {
      setErro(null);
      return void tempoReal.ligar();
    }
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
          {rosto === "desligado" ? (
            <Sparkles className="size-8 shrink-0 p-1" aria-hidden="true" />
          ) : (
            <Mago
              tamanho={32}
              personagem={rosto}
              estado={pensando ? "pensando" : enviando ? "ouvindo" : "parado"}
            />
          )}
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
          {avisoDoTempoReal && (
            <section
              aria-label="Aviso da voz em tempo real"
              className="grid gap-2 rounded-md border border-linha bg-suave p-3 text-sm"
            >
              <p>{avisoDoProvedor(minhaVoz?.tempoReal.provedor ?? null)}</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" onClick={() => void trocarVoz("tempo_real", true)}>
                  Entendi, usar
                </Button>
                <Button type="button" variant="fantasma" onClick={() => setAvisoDoTempoReal(false)}>
                  Cancelar
                </Button>
              </div>
            </section>
          )}
          {rosto !== "desligado" && (falada.estado !== "desligado" || tempoReal.estado !== "desligado") && (
            <div className="flex justify-center py-2">
              <Mago
                tamanho={160}
                personagem={rosto}
                seguirAVoz
                rotulo={`Rosto animado: ${NOMES_DOS_PERSONAGENS[rosto]}`}
                estado={estadoDoRosto(
                  tempoReal.estado !== "desligado" ? tempoReal.estado : falada.estado,
                  pensando,
                )}
              />
            </div>
          )}
          {falada.estado !== "desligado" && (
            <PainelDaConversaFalada
              estado={falada.estado}
              parcial={falada.parcial}
              aoParar={falada.pararDeFalar}
              aoEncerrar={falada.desligar}
              {...(minhaVoz?.tempoReal.liberada
                ? {
                    troca: {
                      rotulo: "Usar a voz em tempo real",
                      aoTrocar: () => void trocarVoz("tempo_real"),
                    },
                  }
                : {})}
            />
          )}
          {tempoReal.estado !== "desligado" && (
            <PainelDaConversaFalada
              estado={tempoReal.estado === "conectando" ? "esperando" : tempoReal.estado}
              titulo={TEXTO_DO_TEMPO_REAL[tempoReal.estado]}
              parcial={tempoReal.transcricao}
              aoParar={() => {}}
              aoEncerrar={tempoReal.desligar}
              troca={{ rotulo: "Usar a voz do aparelho", aoTrocar: () => void trocarVoz("aparelho") }}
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
              onPaste={(e) => {
                // Colar (Cmd+V / Ctrl+V) uma imagem ou um arquivo copiado vira o anexo; texto cola como sempre.
                const colado = Array.from(e.clipboardData.files)[0];
                if (!colado) return;
                e.preventDefault();
                const extensao = colado.type.split("/")[1]?.split("+")[0] || "png";
                const generico = !colado.name || /^image\.\w+$/i.test(colado.name);
                anexar(
                  generico
                    ? new File([colado], `imagem-colada-${Date.now()}.${extensao}`, { type: colado.type })
                    : colado,
                );
              }}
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
              variant={falada.ligada || tempoReal.ligada ? undefined : "contorno"}
              onClick={ligarOuDesligarFala}
              aria-label={
                falada.ligada || tempoReal.ligada ? "Encerrar a conversa falada" : "Conversa falada"
              }
              aria-pressed={falada.ligada || tempoReal.ligada}
              title={falada.ligada || tempoReal.ligada ? "Encerrar a conversa falada" : "Falar com o agente"}
            >
              {falada.ligada || tempoReal.ligada ? <MicOff /> : <Mic />}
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
      {mensagem.destino && caminhoInterno(mensagem.destino.caminho) && (
        <a
          href={mensagem.destino.caminho}
          className="inline-flex items-center gap-1.5 justify-self-start rounded-md border border-linha px-3 py-1.5 text-sm font-medium"
        >
          Abrir: {mensagem.destino.rotulo}
          <ArrowRight className="size-4" />
        </a>
      )}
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
