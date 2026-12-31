/**
 * Notificações (M3-06): o sino na tela, o push no celular e no computador e as preferências de cada pessoa.
 * O aviso em si é o contrato Aviso (contratos/src/agentes/chave.ts), que passa a valer para tarefas também.
 *
 * Decisão 12 do Sandro (19/11/2026): push pelo próprio app instalável (Web Push, com chaves VAPID no Infisical),
 * sem serviço pago. No iPhone, só com o app instalado na tela de início (limite da Apple).
 */
import { type Static, Type } from "typebox";
import { Aviso, TIPOS_DE_AVISO, type TipoDeAviso } from "../agentes/chave.ts";
import { DataHora, Id, OuNulo, Texto } from "../comum.ts";
import { QuemMandaOAlerta } from "../integracoes/agenda.ts";
import { Hora } from "../tarefas/prazos.ts";

/** A assinatura de push que o navegador entrega (padrão Web Push). Uma por aparelho. */
export const PedidoDeAssinaturaDePush = Type.Object(
  {
    endpoint: Type.String({ format: "uri", pattern: "^https://", maxLength: 1000 }),
    chaves: Type.Object(
      {
        p256dh: Type.String({ minLength: 1, maxLength: 200 }),
        auth: Type.String({ minLength: 1, maxLength: 100 }),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false, description: "Assinatura de push do navegador deste aparelho." },
);
export type PedidoDeAssinaturaDePush = Static<typeof PedidoDeAssinaturaDePush>;

export const AssinaturaDePush = Type.Object(
  { id: Id, criadaEm: DataHora, ultimoEnvioEm: OuNulo(DataHora) },
  {
    additionalProperties: false,
    description: "Aparelho com o push ligado (sem as chaves, que ficam no servidor).",
  },
);
export type AssinaturaDePush = Static<typeof AssinaturaDePush>;

/**
 * Por onde cada tipo de aviso chega: no sino (tela), no celular ou computador (push) e, desde a M5-08, no Telegram
 * (quando a pessoa tem o Telegram vinculado nesta empresa). Sem o campo telegram, vale o padrão do tipo.
 */
export const CanaisDoAviso = Type.Object(
  {
    tela: Type.Boolean(),
    push: Type.Boolean(),
    telegram: Type.Optional(Type.Boolean()),
    /** O WhatsApp oficial do Mago OS (M8-09): o mesmo padrão do Telegram. */
    whatsapp: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);
export type CanaisDoAviso = Static<typeof CanaisDoAviso>;

export const PreferenciasDeNotificacao = Type.Object(
  {
    /** Só os tipos que a pessoa mudou; os outros valem tela e push ligados. */
    porTipo: Type.Partial(
      Type.Object(
        Object.fromEntries(TIPOS_DE_AVISO.map((t) => [t, CanaisDoAviso])) as Record<
          (typeof TIPOS_DE_AVISO)[number],
          typeof CanaisDoAviso
        >,
      ),
      { additionalProperties: false },
    ),
    /** Horário de silêncio, no fuso da pessoa: o push e o Telegram esperam; o sino recebe na hora. */
    silencio: OuNulo(Type.Object({ de: Hora, ate: Hora }, { additionalProperties: false })),
    /**
     * Resumo do dia pelo Telegram (M5-08), na hora escolhida, no fuso da pessoa. Sem o campo, ligado às 8h; nulo,
     * desligado.
     */
    resumoDoDia: Type.Optional(OuNulo(Type.Object({ hora: Hora }, { additionalProperties: false }))),
    /**
     * Os alertas padrão da agenda (M5-07), em minutos antes do começo, para os eventos que não escolhem os próprios.
     * Sem o campo, 10 minutos antes; lista vazia, sem alerta.
     */
    alertasDaAgenda: Type.Optional(
      Type.Array(Type.Integer({ minimum: 0, maximum: 10080 }), { maxItems: 5, uniqueItems: true }),
    ),
    /**
     * M13-02 (decisão 0153): quem manda o alerta dos eventos que estão nas agendas do Google ligadas. Sem o campo, o
     * Mago OS.
     */
    quemMandaOAlerta: Type.Optional(QuemMandaOAlerta),
  },
  { additionalProperties: false, description: "O que chega por onde, e o horário de silêncio." },
);
export type PreferenciasDeNotificacao = Static<typeof PreferenciasDeNotificacao>;

// Avisos pelo Telegram (M5-08, decisão 0037).

/** Pelo Telegram chega na hora só o urgente; o resto entra no resumo do dia (decisão 7 da spec do M5). */
export const AVISOS_URGENTES_NO_TELEGRAM = [
  "mencao",
  "precisa_de_ajuda",
  "prazo_vencido",
  "agentes_parados",
  // 26/12/2026 (teste do M12): o agente externo pausado por passar do limite fica parado até alguém liberar.
  "agente_passou_do_limite",
  // M5-05: o aviso de uma rotina é um lembrete que alguém marcou de propósito.
  "aviso_de_rotina",
  // O aviso de que a rotina rodou só existe quando o dono pediu ("Me avisar cada vez que rodar"): já é um pedido dele.
  "rotina_rodou",
  // M5-07: o convite (com os botões de resposta), a mudança ou o cancelamento de um evento e o alerta antes dele.
  "convite_de_evento",
  "evento_mudou",
  "alerta_de_evento",
  // M8-02: o número de WhatsApp caiu e as mensagens dos clientes deixam de chegar.
  "canal_desconectado",
  // M8-04: o cliente esperando a equipe (decisão 0054).
  "conversa_nova",
  "mensagem_na_conversa",
  "mencao_em_conversa",
  // M8-06: o agente passou o cliente para uma pessoa, e ninguém assumiu no prazo (decisão 0056).
  "conversa_precisa_de_pessoa",
  "conversa_passou_do_prazo",
  // M9-06: o lead quente é o cliente pronto para o vendedor (decisão 0074).
  "lead_quente",
  // M9-08: o aceite ou a recusa de uma proposta.
  "proposta_aceita",
  "proposta_recusada",
  // M9-09: o cliente respondeu à cadência (é hora de uma pessoa falar com ele).
  "cadencia_respondida",
  // 08/12/2026: um negócio novo do canal ou de um agente ficou com você (nada nasce sem dono).
  "negocio_para_voce",
  // M10-02: a conta vence amanhã ou venceu sem baixa.
  "lancamento_vencendo",
  "lancamento_vencido",
  // M13-04: o cliente cancelou, pediu para remarcar ou não confirmou a reunião.
  "cliente_respondeu_ao_evento",
  "cliente_sem_resposta_ao_evento",
  // M13-05: um cliente marcou uma reunião pelo link de agendamento.
  "cliente_marcou_pelo_link",
] as const satisfies readonly TipoDeAviso[];

/**
 * Tipos que o Telegram não repete como aviso: o pedido de aprovação já chega lá com os botões (M5-04), e os avisos
 * sobre o próprio Telegram não fazem sentido por ele.
 */
export const AVISOS_FORA_DO_TELEGRAM = [
  "aprovacao_pedida",
  "telegram_desvinculado",
  "telegram_aprovacoes_travadas",
  "whatsapp_desvinculado",
] as const satisfies readonly TipoDeAviso[];

/** A hora do resumo do dia quando a pessoa não escolheu. */
export const HORA_PADRAO_DO_RESUMO = "08:00";

/** Os canais de um tipo de aviso para a pessoa, com os padrões (tela e push ligados; Telegram, só o urgente). */
export function canaisDoTipo(p: PreferenciasDeNotificacao, tipo: TipoDeAviso): Required<CanaisDoAviso> {
  const escolhido = p.porTipo[tipo];
  const foraDoTelegram = (AVISOS_FORA_DO_TELEGRAM as readonly string[]).includes(tipo);
  const urgente = (AVISOS_URGENTES_NO_TELEGRAM as readonly string[]).includes(tipo);
  // Quem desligou o sino e o push de um tipo antes de existir o Telegram não quer o tipo em lugar nenhum.
  const desligouTudo = escolhido?.tela === false && escolhido?.push === false;
  return {
    tela: escolhido?.tela ?? true,
    push: escolhido?.push ?? true,
    telegram: !foraDoTelegram && (escolhido?.telegram ?? (urgente && !desligouTudo)),
    whatsapp: !foraDoTelegram && (escolhido?.whatsapp ?? (urgente && !desligouTudo)),
  };
}

/** A hora do resumo do dia, ou nula se a pessoa desligou. */
export function horaDoResumo(p: PreferenciasDeNotificacao): string | null {
  if (p.resumoDoDia === null) return null;
  return p.resumoDoDia?.hora ?? HORA_PADRAO_DO_RESUMO;
}

/** Ações de auditoria da M3-06 (o push ligado e desligado por aparelho). */
export const ACOES_NOTIFICACOES = ["push.ligou", "push.desligou", "notificacoes.mudou_preferencias"] as const;

// Seletor completo de empresas (M7-05, decisão 0050) -----------------------------------------------------------------

/** Até quanto o contador conta (acima disso, a tela mostra "99+"). */
export const MAXIMO_DO_CONTADOR = 99;

/**
 * Uma empresa da pessoa no seletor do topo, com o que está esperando nela: os avisos não lidos que ela ainda pode ver
 * (os de tarefa só enquanto ela vê a tarefa) e as aprovações pendentes que ela pode decidir.
 */
export const EmpresaNoSeletor = Type.Object(
  {
    id: Id,
    nome: Texto(200, "Nome da empresa."),
    perfil: Type.String(),
    area: OuNulo(Type.String()),
    ativa: Type.Boolean(),
    avisos: Type.Integer({ minimum: 0, maximum: MAXIMO_DO_CONTADOR + 1 }),
    aprovacoes: Type.Integer({ minimum: 0, maximum: MAXIMO_DO_CONTADOR + 1 }),
  },
  { additionalProperties: false },
);
export type EmpresaNoSeletor = Static<typeof EmpresaNoSeletor>;

/** Um aviso na central "Todas as empresas": o aviso e o nome da empresa dele. */
export const AvisoDeQualquerEmpresa = Type.Object(
  { aviso: Aviso, empresaNome: Texto(200, "Nome da empresa do aviso.") },
  { additionalProperties: false },
);
export type AvisoDeQualquerEmpresa = Static<typeof AvisoDeQualquerEmpresa>;
