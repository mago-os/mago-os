/**
 * Notificações em Meu perfil (M3-06): ligar o push neste aparelho, o que chega por onde e o horário de silêncio.
 * No iPhone, o push só funciona com o app instalado na tela de início (limite da Apple).
 */
import {
  AVISOS_FORA_DO_TELEGRAM,
  canaisDoTipo,
  HORA_PADRAO_DO_RESUMO,
  horaDoResumo,
  type PreferenciasDeNotificacao,
  TIPOS_DE_AVISO,
  type TipoDeAviso,
} from "@mago-os/contratos";
import { useCallback, useEffect, useState } from "react";
import { desligarPush, lerNotificacoes, ligarPush, salvarPreferenciasDeNotificacao } from "@/agentes";
import { Button } from "@/componentes/ui/button";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { Aviso } from "./Acesso";

const NOMES: Record<TipoDeAviso, string> = {
  tarefa_atribuida: "Tarefa passada para mim",
  mencao: "Menção com @",
  comentario: "Comentário em tarefa que sigo",
  resultado_entregue: "Resultado entregue em tarefa que criei",
  precisa_de_ajuda: "Tarefa precisa de ajuda",
  prazo_hoje: "Prazo vencendo hoje",
  prazo_vencido: "Prazo vencido",
  agente_sem_sinal: "Agente sem sinal",
  agente_passou_do_limite: "Agente passou do limite",
  agente_desligado: "Agente desligado",
  anexo_bloqueado: "Anexo bloqueado pelo antivírus",
  aprovacao_pedida: "Agente pediu a minha aprovação",
  aprovacao_decidida: "Pedido de aprovação decidido",
  teto_de_gasto: "Teto de gasto com IA",
  agentes_parados: "Agentes parados",
  agentes_retomados: "Agentes retomados",
  telegram_desvinculado: "Meu Telegram passou para outra pessoa",
  whatsapp_desvinculado: "Meu WhatsApp passou para outra pessoa",
  telegram_aprovacoes_travadas: "Aprovações pelo Telegram travadas por código errado",
  aviso_de_rotina: "Aviso de uma rotina",
  rotina_falhou: "Rotina minha que falhou",
  rotina_desligada: "Rotinas desligadas porque o dono saiu",
  rotina_rodou: "Rotina minha que rodou (quando peço o aviso)",
  convite_de_evento: "Convite para um evento",
  evento_mudou: "Evento mudou ou foi cancelado",
  alerta_de_evento: "Alerta antes de um evento",
  chave_de_api_vencendo: "Chave de API perto de vencer",
  webhook_desligado: "Webhook desligado por falhas",
  canal_desconectado: "Número de WhatsApp desconectado",
  canal_segurando_mensagens: "Número de WhatsApp segurando mensagens pelo ritmo de envio",
  conversa_nova: "Conversa nova esperando a equipe",
  mensagem_na_conversa: "Mensagem nova numa conversa minha",
  mencao_em_conversa: "Me chamaram numa nota de conversa",
  agente_pronto_para_responder: "Agente de atendimento pronto para responder sozinho",
  conversa_precisa_de_pessoa: "O agente passou um cliente para a equipe",
  conversa_passou_do_prazo: "Cliente esperando além do prazo para assumir",
  midia_vencendo: "Mídia comercial perto de vencer",
  lead_quente: "Lead quente num negócio meu",
  proposta_aceita: "Proposta aceita pelo cliente",
  proposta_recusada: "Proposta recusada pelo cliente",
  cadencia_respondida: "Cliente respondeu ao follow-up",
  negocio_para_voce: "Negócio novo que ficou comigo",
  resumo_da_venda_sem_humano: "Resumo diário da venda sem humano",
  lancamento_vencendo: "Conta para vencer",
  lancamento_vencido: "Conta vencida sem pagamento",
  reembolso_pedido: "Pedido de reembolso para aprovar",
  reembolso_decidido: "Meu reembolso aprovado ou recusado",
  reembolso_pago: "Meu reembolso pago",
  pagamento_recebido: "Cobrança paga pelo Asaas",
  pagamento_estornado: "Pagamento estornado no Asaas",
  pagamentos_com_falha: "Falha na conta do Asaas",
  contrato_reajuste: "Reajuste de contrato para confirmar",
  contrato_terminando: "Contrato perto do fim da vigência",
  contrato_renovado: "Contrato renovado",
  contrato_sem_cobranca: "Cobrança de contrato que não saiu",
  regua_parada: "Régua de cobrança parada",
  email_ao_cliente_falhou: "E-mail ao cliente que não saiu",
  chamado_para_voce: "Chamado que ficou comigo",
  chamado_na_fila: "Chamado novo na minha fila",
  prazo_do_chamado_perto: "Chamado perto do prazo",
  prazo_do_chamado_estourado: "Chamado que passou do prazo",
  mensagem_no_chamado: "Mensagem nova num chamado meu",
  sugestao_no_chamado: "Resposta do agente para eu conferir",
  artigo_sugerido: "Artigo sugerido para a central de ajuda",
  entrega_aprovada: "Entrega aprovada pelo cliente",
  ajuste_pedido: "Ajuste pedido pelo cliente",
  entrega_sem_resposta: "Entrega sem resposta do cliente",
  comentario_do_cliente: "Comentário do cliente no portal",
  nota_baixa: "Nota baixa na pesquisa de satisfação",
  triagem_falhou: "Triagem do chamado que não rodou",
  memoria_para_aprovar: "Memória para aprovar",
  resumo_da_memoria: "Resumo semanal das memórias",
  achados_da_memoria: "Achados da manutenção da memória",
  agente_prova_passou: "Mudança aprovada na prova",
  agente_prova_barrou: "Mudança barrada na prova",
  agente_prova_caiu: "Nota da prova caiu",
  agente_prova_sem_rodar: "Prova não rodou",
  voz_em_tempo_real_perto_do_limite: "Voz em tempo real perto do limite",
  rotina_sem_etiqueta: "Rotina sem o filtro de etiqueta",
  voz_reserva_entrou: "A reserva de uma IA entrou no lugar da principal",
  conexao_caiu: "Integração que caiu",
  conexoes_paradas: "Integrações paradas de quem saiu da empresa",
  agenda_mudou_nos_dois_lados: "Evento mudado no Mago OS e no Google ao mesmo tempo",
  cliente_respondeu_ao_evento: "O cliente cancelou ou pediu para remarcar uma reunião",
  cliente_marcou_pelo_link: "Um cliente marcou uma reunião pelo seu link",
  cliente_sem_resposta_ao_evento: "O cliente ainda não confirmou a reunião",
  lembrete_ao_cliente_falhou: "O convite ou o lembrete ao cliente não saiu",
};

type Mensagem = { texto: string; tipo: "erro" | "ok" } | null;

/** A chave pública VAPID (base64 url) no formato que o navegador pede. */
function chaveEmBytes(base64: string): Uint8Array<ArrayBuffer> {
  const padded = `${base64}${"=".repeat((4 - (base64.length % 4)) % 4)}`
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const bin = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

const ehIphoneSemApp = () =>
  /iPhone|iPad/.test(navigator.userAgent) && !window.matchMedia("(display-mode: standalone)").matches;

export function Notificacoes() {
  const [chave, setChave] = useState<string | null>(null);
  const [ligado, setLigado] = useState(false);
  const [prefs, setPrefs] = useState<PreferenciasDeNotificacao>({ porTipo: {}, silencio: null });
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const suporta = typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window;

  const carregar = useCallback(async () => {
    const r = await lerNotificacoes();
    if (!r.ok || !r.dados) return;
    setChave(r.dados.chavePublica);
    setLigado(r.dados.pushNesteAparelho);
    setPrefs(r.dados.preferencias);
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function aoLigar() {
    if (!chave) return;
    try {
      const permissao = await Notification.requestPermission();
      if (permissao !== "granted") {
        setMensagem({
          tipo: "erro",
          texto: "O navegador não deixou mostrar notificações. Libere nas configurações.",
        });
        return;
      }
      const registro = await navigator.serviceWorker.ready;
      const assinatura =
        (await registro.pushManager.getSubscription()) ??
        (await registro.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: chaveEmBytes(chave),
        }));
      const json = assinatura.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      const r = await ligarPush({ endpoint: json.endpoint, chaves: json.keys });
      setMensagem(
        r.ok
          ? { tipo: "ok", texto: "Push ligado neste aparelho." }
          : { tipo: "erro", texto: r.mensagem ?? "" },
      );
      void carregar();
    } catch {
      setMensagem({ tipo: "erro", texto: "Não foi possível ligar o push neste aparelho." });
    }
  }

  async function aoDesligar() {
    await desligarPush();
    try {
      const registro = await navigator.serviceWorker.ready;
      await (await registro.pushManager.getSubscription())?.unsubscribe();
    } catch {
      // Sem service worker: já está desligado no servidor.
    }
    setMensagem({ tipo: "ok", texto: "Push desligado neste aparelho." });
    void carregar();
  }

  async function salvar(novas: PreferenciasDeNotificacao) {
    setPrefs(novas);
    const r = await salvarPreferenciasDeNotificacao(novas);
    setMensagem(r.ok ? null : { tipo: "erro", texto: r.mensagem ?? "" });
  }

  // Os padrões vêm do contrato (no Telegram, por padrão, só o urgente; M5-08).
  const canais = (t: TipoDeAviso) => canaisDoTipo(prefs, t);
  // Grava só o que a pessoa mudou: o Telegram sem escolha continua seguindo o padrão do tipo.
  const mudar = (t: TipoDeAviso, canal: "tela" | "push" | "telegram" | "whatsapp", valor: boolean) => {
    const atual = prefs.porTipo[t];
    const base = {
      tela: atual?.tela ?? true,
      push: atual?.push ?? true,
      ...(atual?.telegram !== undefined ? { telegram: atual.telegram } : {}),
      ...(atual?.whatsapp !== undefined ? { whatsapp: atual.whatsapp } : {}),
    };
    void salvar({ ...prefs, porTipo: { ...prefs.porTipo, [t]: { ...base, [canal]: valor } } });
  };
  const resumo = horaDoResumo(prefs);

  return (
    <Card className="gap-3">
      <CardTitulo>Notificações</CardTitulo>
      <CardDescricao>
        O sino mostra os avisos com o Mago OS aberto; o push avisa no celular ou no computador mesmo fechado.
      </CardDescricao>
      <div className="flex flex-wrap items-center gap-2">
        {!chave ? (
          <p className="text-sm text-texto-2">O push ainda não está ligado neste ambiente.</p>
        ) : !suporta ? (
          <p className="text-sm text-texto-2">Este navegador não aceita push.</p>
        ) : ligado ? (
          <Button variant="contorno" size="pequeno" onClick={() => void aoDesligar()}>
            Desligar o push neste aparelho
          </Button>
        ) : (
          <Button size="pequeno" onClick={() => void aoLigar()}>
            Ligar o push neste aparelho
          </Button>
        )}
      </div>
      {ehIphoneSemApp() && (
        <p className="text-sm text-texto-2">
          No iPhone, o push só funciona com o Mago OS instalado na tela de início: toque em Compartilhar e em
          Adicionar à Tela de Início.
        </p>
      )}
      {mensagem && <Aviso {...mensagem} />}
      <table className="text-sm">
        <thead>
          <tr className="text-left text-texto-2">
            <th className="py-1 font-medium">Aviso</th>
            <th className="w-16 py-1 text-center font-medium">Sino</th>
            <th className="w-16 py-1 text-center font-medium">Push</th>
            <th className="w-16 py-1 text-center font-medium">Telegram</th>
            <th className="w-16 py-1 text-center font-medium">WhatsApp</th>
          </tr>
        </thead>
        <tbody>
          {TIPOS_DE_AVISO.map((t) => (
            <tr key={t} className="border-t border-linha">
              <td className="py-1.5">{NOMES[t]}</td>
              <td className="text-center">
                <input
                  type="checkbox"
                  aria-label={`${NOMES[t]} no sino`}
                  checked={canais(t).tela}
                  onChange={(e) => mudar(t, "tela", e.target.checked)}
                />
              </td>
              <td className="text-center">
                <input
                  type="checkbox"
                  aria-label={`${NOMES[t]} no push`}
                  checked={canais(t).push}
                  onChange={(e) => mudar(t, "push", e.target.checked)}
                />
              </td>
              <td className="text-center">
                {(AVISOS_FORA_DO_TELEGRAM as readonly string[]).includes(t) ? (
                  <span className="text-xs text-texto-2" title="Não vai como aviso pelo Telegram">
                    -
                  </span>
                ) : (
                  <input
                    type="checkbox"
                    aria-label={`${NOMES[t]} no Telegram`}
                    checked={canais(t).telegram}
                    onChange={(e) => mudar(t, "telegram", e.target.checked)}
                  />
                )}
              </td>
              <td className="text-center">
                {(AVISOS_FORA_DO_TELEGRAM as readonly string[]).includes(t) ? (
                  <span className="text-xs text-texto-2" title="Não vai como aviso pelo WhatsApp">
                    -
                  </span>
                ) : (
                  <input
                    type="checkbox"
                    aria-label={`${NOMES[t]} no WhatsApp`}
                    checked={canais(t).whatsapp}
                    onChange={(e) => mudar(t, "whatsapp", e.target.checked)}
                  />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <fieldset className="flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={prefs.silencio !== null}
            onChange={(e) =>
              void salvar({ ...prefs, silencio: e.target.checked ? { de: "22:00", ate: "07:00" } : null })
            }
          />
          Horário de silêncio (o push, o Telegram e o WhatsApp esperam; o sino recebe na hora)
        </label>
        {prefs.silencio && (
          <>
            <input
              type="time"
              aria-label="Silêncio de"
              className="h-9 rounded-md border border-linha bg-cartao px-2"
              value={prefs.silencio.de}
              onChange={(e) =>
                prefs.silencio &&
                void salvar({ ...prefs, silencio: { ...prefs.silencio, de: e.target.value } })
              }
            />
            até
            <input
              type="time"
              aria-label="Silêncio até"
              className="h-9 rounded-md border border-linha bg-cartao px-2"
              value={prefs.silencio.ate}
              onChange={(e) =>
                prefs.silencio &&
                void salvar({ ...prefs, silencio: { ...prefs.silencio, ate: e.target.value } })
              }
            />
          </>
        )}
      </fieldset>
      <fieldset className="flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={resumo !== null}
            onChange={(e) =>
              void salvar({
                ...prefs,
                resumoDoDia: e.target.checked ? { hora: HORA_PADRAO_DO_RESUMO } : null,
              })
            }
          />
          Resumo do dia pelo Telegram (as prioridades de hoje)
        </label>
        {resumo !== null && (
          <>
            às
            <input
              type="time"
              aria-label="Hora do resumo do dia"
              className="h-9 rounded-md border border-linha bg-cartao px-2"
              value={resumo}
              onChange={(e) =>
                e.target.value && void salvar({ ...prefs, resumoDoDia: { hora: e.target.value } })
              }
            />
          </>
        )}
      </fieldset>
      <label className="flex flex-wrap items-center gap-2 text-sm">
        Alertas da agenda, em minutos antes do evento
        <input
          aria-label="Alertas da agenda em minutos"
          className="h-9 w-40 rounded-md border border-linha bg-cartao px-2"
          defaultValue={(prefs.alertasDaAgenda ?? [10]).join(", ")}
          key={(prefs.alertasDaAgenda ?? [10]).join(",")}
          onBlur={(e) => {
            const lista = [
              ...new Set(
                e.target.value
                  .split(/[,\s]+/)
                  .filter(Boolean)
                  .map(Number)
                  .filter((n) => Number.isInteger(n) && n >= 0 && n <= 10080),
              ),
            ].slice(0, 5);
            void salvar({ ...prefs, alertasDaAgenda: lista });
          }}
        />
        <span className="text-xs text-texto-2">
          (vale para os eventos sem alertas próprios; vazio: sem alerta)
        </span>
      </label>
      <label className="flex flex-wrap items-center gap-2 text-sm">
        Alerta dos eventos que estão no seu Google Agenda
        <select
          aria-label="Quem manda o alerta dos eventos no Google Agenda"
          className="h-9 rounded-md border border-linha bg-cartao px-2"
          value={prefs.quemMandaOAlerta ?? "mago"}
          onChange={(e) => void salvar({ ...prefs, quemMandaOAlerta: e.target.value as "mago" | "google" })}
        >
          <option value="mago">O Mago OS manda (o Google fica quieto)</option>
          <option value="google">O Google manda (o Mago OS fica quieto)</option>
        </select>
        <span className="text-xs text-texto-2">(para o alerta não chegar em dobro)</span>
      </label>
      <p className="text-xs text-texto-2">
        O Telegram vale quando ele está vinculado nesta empresa (cartão Telegram, acima). O pedido de
        aprovação já chega lá com os botões.
      </p>
    </Card>
  );
}
