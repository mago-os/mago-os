/**
 * Chave do agente (M2-04): como um agente externo prova quem é ao entrar pelo MCP. Ver docs/decisoes/0017.
 *
 * Formato: "mago_ag_" + 10 caracteres de identificação + "_" + 43 caracteres do segredo (32 bytes aleatórios em
 * base64url). O banco guarda só o começo (para reconhecer na lista e achar a chave) e o resumo SHA-256 da chave
 * inteira. A chave inteira aparece uma vez só, na hora de criar.
 */
import { type Static, Type } from "typebox";
import { conferir, DataHora, Id, OuNulo, type Problema, type Regra, Texto } from "../comum.ts";

/** A chave inteira, como o agente manda no cabeçalho Authorization ("Bearer mago_ag_..."). */
export const FORMATO_DA_CHAVE = /^mago_ag_([0-9a-z]{10})_([A-Za-z0-9_-]{43})$/;

/** O começo da chave ("mago_ag_" + identificação), que fica no banco e aparece na lista. */
export const PrefixoDaChave = Type.String({
  pattern: "^mago_ag_[0-9a-z]{10}$",
  description: "Começo da chave, para reconhecê-la na lista. Não dá acesso a nada sozinho.",
});

export const ChaveDeAgente = Type.Object(
  {
    id: Id,
    empresaId: Id,
    agenteId: Id,
    nome: Texto(80, "Para que serve a chave (ex.: Mac do Sandro, troca de novembro)."),
    prefixo: PrefixoDaChave,
    criadaPor: Id,
    criadaEm: DataHora,
    validaAte: OuNulo(DataHora),
    ultimoUsoEm: OuNulo(DataHora),
    revogadaEm: OuNulo(DataHora),
    revogadaPor: OuNulo(Id),
  },
  { additionalProperties: false, description: "Chave de um agente (sem o segredo)." },
);
export type ChaveDeAgente = Static<typeof ChaveDeAgente>;

export const regrasDaChave: Regra<ChaveDeAgente>[] = [
  (k): Problema[] =>
    (k.revogadaEm === null) !== (k.revogadaPor === null)
      ? [{ caminho: "/revogadaPor", mensagem: "chave revogada diz quem revogou" }]
      : [],
  (k): Problema[] =>
    k.validaAte !== null && Date.parse(k.validaAte) <= Date.parse(k.criadaEm)
      ? [{ caminho: "/validaAte", mensagem: "a validade precisa ser depois da criação" }]
      : [],
];

export function conferirChaveDeAgente(valor: unknown) {
  return conferir(ChaveDeAgente, valor, regrasDaChave);
}

/** O que a API recebe para criar uma chave (só o administrador). Sem validade: vale até ser revogada. */
export const PedidoDeChave = Type.Object(
  {
    nome: Texto(80, "Para que serve a chave."),
    validaAte: Type.Optional(OuNulo(DataHora)),
  },
  { additionalProperties: false },
);
export type PedidoDeChave = Static<typeof PedidoDeChave>;

/** A resposta de criar: a chave inteira vem só aqui, uma vez. */
export const ChaveCriada = Type.Object(
  {
    chave: ChaveDeAgente,
    segredo: Type.String({
      pattern: FORMATO_DA_CHAVE.source,
      description: "A chave inteira. Mostrada uma vez só.",
    }),
  },
  { additionalProperties: false },
);
export type ChaveCriada = Static<typeof ChaveCriada>;

/** Por que uma chave foi recusada (vai para a auditoria, nunca a chave em si). */
export const MOTIVOS_DE_RECUSA = [
  "formato",
  "desconhecida",
  "revogada",
  "vencida",
  "agente_pausado",
  "agente_desligado",
  "passou_do_limite",
  // M7-02: a chave entrou por um caminho que o administrador fechou para o agente (só MCP ou só API).
  "canal",
] as const;
export const MotivoDeRecusa = Type.Enum(MOTIVOS_DE_RECUSA);
export type MotivoDeRecusa = Static<typeof MotivoDeRecusa>;

/** Limites padrão por agente (plano: "limite de leitura por hora, padrão 500 registros"). */
export const LIMITES_DO_AGENTE = {
  /** Pedidos por minuto, por chave. Passou: pedido recusado e o agente pausado. */
  pedidosPorMinuto: 60,
  /** Registros lidos por hora, por agente (cada tarefa ou comentário devolvido conta 1). */
  leiturasPorHora: 500,
} as const;

/**
 * Limite de leitura por hora de cada agente externo (M12-12, decisão 0130): vazio vale o padrão (500); o
 * administrador põe de 50 a 50.000 e pode pôr um limite por um tempo (até 7 dias), que volta sozinho ao fixo.
 */
export const LEITURAS_POR_HORA_MINIMO = 50;
export const LEITURAS_POR_HORA_MAXIMO = 50_000;
export const DIAS_DO_LIMITE_TEMPORARIO = 7;
const LeiturasPorHora = Type.Integer({
  minimum: LEITURAS_POR_HORA_MINIMO,
  maximum: LEITURAS_POR_HORA_MAXIMO,
  description: "Registros lidos por hora.",
});
const LimiteTemporario = Type.Object(
  { valor: LeiturasPorHora, ate: DataHora },
  { additionalProperties: false, description: "O limite que vale até a data e hora de fim." },
);

/** Por que o agente externo foi pausado: leitura por hora ou pedidos por minuto. */
export const MOTIVOS_DA_PAUSA_POR_LIMITE = ["leituras", "pedidos"] as const;

export const PausaPorLimite = Type.Object(
  {
    motivo: Type.Enum(MOTIVOS_DA_PAUSA_POR_LIMITE),
    em: DataHora,
    /** A chave que estava em uso (para Revogar a chave). */
    chave: OuNulo(
      Type.Object(
        { id: Id, nome: Type.String(), prefixo: PrefixoDaChave, revogada: Type.Boolean() },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);
export type PausaPorLimite = Static<typeof PausaPorLimite>;

/** O limite de leitura do agente externo, como a página do agente mostra. */
export const LimiteDeLeitura = Type.Object(
  {
    padrao: Type.Integer({ minimum: 1 }),
    fixo: OuNulo(LeiturasPorHora),
    temporario: OuNulo(LimiteTemporario),
    /** O que vale agora: o por um tempo (se ainda vale), senão o fixo, senão o padrão. */
    valendo: Type.Integer({ minimum: 1 }),
    lidasNaHora: Type.Integer({ minimum: 0 }),
    /** Pausado por passar do limite (some quando o agente é liberado, retomado ou desligado). */
    pausa: OuNulo(PausaPorLimite),
    /** Quem pede pode Liberar e Revogar a chave: quem edita agentes e a pessoa responsável pelo agente. */
    podeLiberar: Type.Boolean(),
  },
  { additionalProperties: false },
);
export type LimiteDeLeitura = Static<typeof LimiteDeLeitura>;

/** Mudar o limite de leitura (null: volta ao padrão / tira o limite por um tempo). */
export const PedidoDeLimiteDeLeitura = Type.Object(
  { fixo: OuNulo(LeiturasPorHora), temporario: OuNulo(LimiteTemporario) },
  { additionalProperties: false },
);
export type PedidoDeLimiteDeLeitura = Static<typeof PedidoDeLimiteDeLeitura>;

/** Ações de auditoria das chaves. */
export const ACOES_CHAVES = ["chave.criou", "chave.revogou", "chave.recusou"] as const;

/**
 * Aviso para uma pessoa dentro do Mago OS (M2-04): o agente dela ficou sem sinal, passou do limite ou foi
 * desligado. Aparece no Início até ela marcar como lido; vai também por e-mail. Notificação push fica para o M3.
 */
/**
 * Tipos de aviso (notificação) para uma pessoa. Os de agente vêm da M2-04; os de tarefa, da M3-06: atribuída a
 * mim, menção, comentário numa tarefa que sigo, resultado entregue numa tarefa que criei, pedido de ajuda, prazo
 * vencendo hoje e prazo vencido.
 */
export const TIPOS_DE_AVISO = [
  "agente_sem_sinal",
  "agente_passou_do_limite",
  "agente_desligado",
  "tarefa_atribuida",
  "mencao",
  "comentario",
  "resultado_entregue",
  "precisa_de_ajuda",
  "prazo_hoje",
  "prazo_vencido",
  // M3-08: o antivírus bloqueou um anexo (vai para quem enviou e para os administradores).
  "anexo_bloqueado",
  // M4-03: um agente pediu aprovação (vai para quem pode aprovar) e a decisão (vai para o responsável do agente).
  "aprovacao_pedida",
  "aprovacao_decidida",
  "teto_de_gasto",
  // M4-09: os agentes foram parados (vai para os responsáveis e os administradores) e retomados.
  "agentes_parados",
  "agentes_retomados",
  // M5-01: a conta do Telegram da pessoa passou para outra pessoa (vai para quem perdeu).
  "telegram_desvinculado",
  // M5-04: três códigos errados travaram as aprovações pelo Telegram por 15 minutos (vai para a própria pessoa).
  "telegram_aprovacoes_travadas",
  // M5-05: o aviso que uma rotina manda (vai para quem o dono escolheu), a rotina que falhou três vezes (vai para o
  // dono, na central de prioridades) e as rotinas desligadas porque o dono saiu da empresa (vai para os
  // administradores).
  "aviso_de_rotina",
  "rotina_falhou",
  "rotina_desligada",
  // A rotina rodou e terminou bem (só para o dono que pediu "me avisar cada vez que rodar").
  "rotina_rodou",
  // M5-07: o convite para um evento (vai para os participantes, com os botões Vou, Não vou e Talvez no Telegram), a
  // mudança ou o cancelamento de um evento (para os participantes) e o alerta antes do começo.
  "convite_de_evento",
  "evento_mudou",
  "alerta_de_evento",
  // M7-02: uma chave de API vence em até 30 dias (vai para quem criou, uma vez).
  "chave_de_api_vencendo",
  // M7-03: um webhook passou 3 dias sem entregar e foi desligado (vai para os administradores).
  "webhook_desligado",
  // M8-02: um número de WhatsApp conectado caiu (vai para os administradores e a equipe do canal).
  "canal_desconectado",
  // M8-03: o ritmo de envio do número segurou mensagens (vai para os administradores, no máximo uma vez por hora).
  "canal_segurando_mensagens",
  // M8-04: conversa nova sem dono (vai para a equipe do canal), mensagem nova numa conversa minha (no máximo uma a
  // cada 5 minutos por conversa) e o @ numa nota interna.
  "conversa_nova",
  "mensagem_na_conversa",
  "mencao_em_conversa",
  // M8-05: o agente de um canal teve as sugestões enviadas sem edição até o número combinado (vai para os
  // administradores, uma vez).
  "agente_pronto_para_responder",
  // M8-06: o agente passou a conversa para uma pessoa (vai ao responsável pelo contato ou à equipe do canal), e
  // ninguém assumiu no prazo do canal (vai ao gestor da área; sem gestor, aos administradores).
  "conversa_precisa_de_pessoa",
  "conversa_passou_do_prazo",
  // M8-09: o WhatsApp da pessoa foi vinculado a outra pessoa.
  "whatsapp_desvinculado",
  // M9-05: uma mídia comercial vence em até 7 dias (vai para os administradores, uma vez).
  "midia_vencendo",
  // M9-06: a nota do lead chegou a 70 (vai ao responsável pelo negócio ou ao vendedor padrão, na central de
  // prioridades).
  "lead_quente",
  // M9-08: o contato aceitou ou recusou uma proposta (vai ao responsável pelo negócio e a quem enviou).
  "proposta_aceita",
  "proposta_recusada",
  // M9-09: o contato respondeu durante uma cadência de follow-up (vai ao responsável pelo negócio).
  "cadencia_respondida",
  // 08/12/2026: um negócio novo (do canal ou de um agente) ficou com esta pessoa, para nunca nascer sem dono.
  "negocio_para_voce",
  // M9-11: o resumo diário da venda sem humano de um canal (vai ao responsável pelo agente geral do canal).
  "resumo_da_venda_sem_humano",
  // M10-02: a conta vence amanhã (ou hoje) e venceu sem baixa (vão ao responsável pelo lançamento; sem ele ativo, ao
  // gestor da área financeiro e aos administradores).
  "lancamento_vencendo",
  "lancamento_vencido",
  // M10-02, Meu financeiro: o pedido de reembolso (vai a quem aprova), a decisão e o pagamento (vão a quem pediu).
  "reembolso_pedido",
  "reembolso_decidido",
  "reembolso_pago",
  // M10-04, pagamentos: a cobrança paga pelo gateway e o estorno dela (vão ao responsável pelo lançamento, ou a quem
  // cuida do financeiro) e a falha da chave ou dos avisos (vai a quem cuida do financeiro).
  "pagamento_recebido",
  "pagamento_estornado",
  "pagamentos_com_falha",
  // M10-07, contratos: o reajuste para confirmar, o fim da vigência a 30 dias (renova ou termina), a renovação feita e a
  // cobrança do período que não saiu (vão ao responsável pelo contrato; sem ele ativo, a quem cuida do financeiro).
  "contrato_reajuste",
  "contrato_terminando",
  "contrato_renovado",
  "contrato_sem_cobranca",
  "regua_parada",
  // M10-13: o e-mail ao cliente (venda fechada ou fatura do período) não saiu depois das tentativas (vai ao responsável
  // pela conta; sem ele ativo, a quem cuida do financeiro).
  "email_ao_cliente_falhou",
  // M11-01: um chamado ficou com esta pessoa sem ser ela quem escolheu (aberto por outra pessoa, por um agente, pela
  // API ou passado para ela), para nunca ficar sem dono.
  "chamado_para_voce",
  // M11-02: chamado novo na fila (às pessoas dela), perto do prazo (ao responsável) e prazo estourado (ao responsável
  // e aos gestores da fila e da área atendimento).
  "chamado_na_fila",
  "prazo_do_chamado_perto",
  "prazo_do_chamado_estourado",
  // M11-04: o cliente escreveu na conversa ligada a um chamado de outra pessoa (no máximo um a cada 5 minutos).
  "mensagem_no_chamado",
  // M11-05: o agente deixou uma resposta ao cliente esperando o responsável pelo chamado enviar ou descartar.
  "sugestao_no_chamado",
  // M11-06: um agente sugeriu um artigo da central de ajuda a partir de um chamado (rascunho para uma pessoa publicar).
  "artigo_sugerido",
  // M11-09: o cliente aprovou a entrega, pediu ajuste ou não respondeu no prazo, e comentou numa tarefa pelo portal (vão
  // ao responsável pela tarefa; sem ele, a quem pediu a aprovação, ao gerente e ao diretor do projeto).
  "entrega_aprovada",
  "ajuste_pedido",
  "entrega_sem_resposta",
  "comentario_do_cliente",
  // M11-11: o cliente deu nota 1 ou 2 na pesquisa de satisfação (vai a quem atendeu, ao gestor do atendimento e à
  // pessoa responsável pelo agente; sem ninguém, a quem cuida do atendimento).
  "nota_baixa",
  // Decisão 0117: a triagem do chamado não rodou (a conta de IA, o limite do plano ou o modelo); vai à pessoa responsável
  // pelo agente de suporte, no máximo um por hora.
  "triagem_falhou",
  // M12-01: uma memória espera quem aprova (o gestor da área; sem ele, os administradores), sem prazo; e o resumo
  // semanal das memórias, só na semana em que algo mudou.
  "memoria_para_aprovar",
  "resumo_da_memoria",
  // M12-05: os achados da manutenção de madrugada da memória, só nas noites em que achou algo.
  "achados_da_memoria",
  // M12-09: a prova do agente (a mudança passou ou foi barrada, a nota caiu, não deu para rodar).
  "agente_prova_passou",
  "agente_prova_barrou",
  "agente_prova_caiu",
  "agente_prova_sem_rodar",
  // M12-16: o gasto do mês com a voz em tempo real passou de 80% do limite.
  "voz_em_tempo_real_perto_do_limite",
  // Decisão 0141: a conta principal de uma voz falhou e a reserva entrou (no máximo um aviso por dia por conta).
  "voz_reserva_entrou",
  // Decisão 0137: a rotina que filtrava por uma etiqueta apagada perdeu o filtro.
  "rotina_sem_etiqueta",
  // M13-01 (decisão 0152): uma conexão com um provedor caiu (autorização vencida na hora; provedor fora do ar depois
  // de 1 hora), vai ao responsável e, sem ele, aos administradores; e as conexões que pararam porque a pessoa saiu
  // da empresa, com a lista do que dependia delas (vai aos administradores).
  "conexao_caiu",
  "conexoes_paradas",
  // M13-02: o mesmo evento mudou no Mago OS e no Google entre duas leituras; vale a última mudança.
  "agenda_mudou_nos_dois_lados",
  // M13-04: o cliente cancelou ou pediu para remarcar pela página do link (vai na hora ao responsável do evento), não
  // confirmou até 2 horas antes, ou o convite ou o lembrete a ele não saiu.
  "cliente_respondeu_ao_evento",
  "cliente_sem_resposta_ao_evento",
  "lembrete_ao_cliente_falhou",
  // M13-05: um cliente marcou uma reunião pelo link de agendamento (vai a quem atende).
  "cliente_marcou_pelo_link",
] as const;
export const TipoDeAviso = Type.Enum(TIPOS_DE_AVISO);
export type TipoDeAviso = Static<typeof TipoDeAviso>;

export const Aviso = Type.Object(
  {
    id: Id,
    empresaId: Id,
    pessoaId: Id,
    tipo: TipoDeAviso,
    texto: Texto(500, "O que aconteceu, numa frase."),
    link: Type.String({
      pattern: "^/[a-z0-9/_-]*$",
      maxLength: 200,
      description: "Tela do Mago OS a abrir.",
    }),
    criadoEm: DataHora,
    lidoEm: OuNulo(DataHora),
  },
  { additionalProperties: false, description: "Aviso para uma pessoa dentro do Mago OS." },
);
export type Aviso = Static<typeof Aviso>;

export function conferirAviso(valor: unknown) {
  return conferir(Aviso, valor);
}
