/**
 * Os chamados do cliente no portal (M11-08, decisão 0111): o início (o que pede a atenção dele), a lista, abrir com a
 * busca na central antes, acompanhar, responder, anexar e confirmar que resolveu.
 *
 * Regras:
 * 1. O cliente vê os chamados do alcance dele (os dele e, com "vê tudo da organização", os das organizações dele).
 *    O chamado juntado a outro some (o cliente segue no que ficou).
 * 2. Da linha do tempo, o cliente vê só o que é público: a abertura, as respostas da equipe, as mensagens do cliente,
 *    os anexos e a mudança de situação. As notas internas, a prioridade, a fila, o responsável, as conversas ligadas e
 *    os detalhes de envio nunca saem para o portal.
 * 3. A descrição só aparece quando foi o próprio cliente que escreveu (aberto pelo portal ou pela central de ajuda).
 * 4. A resposta da equipe pelo portal avisa o cliente por e-mail (e pelo WhatsApp, se ele tiver conversa com a
 *    empresa); a resposta que já saiu pela conversa ou por e-mail não manda aviso (sem mensagem em dobro).
 */
import { type Static, Type } from "typebox";
import {
  SituacaoDoChamado,
  TAMANHO_DO_TEXTO_DO_CHAMADO,
  TipoDeAnexoDoChamado,
} from "../atendimento/chamados.ts";
import { PesquisaNoPortal } from "../atendimento/satisfacao.ts";
import { DataHora, Id, OuNulo, Texto } from "../comum.ts";
import { FinanceiroNoInicio } from "./financeiro.ts";
import { EntregaEsperandoNoPortal } from "./projetos.ts";

/** A situação com as palavras do cliente. */
export const NOMES_DAS_SITUACOES_NO_PORTAL: Record<Static<typeof SituacaoDoChamado>, string> = {
  novo: "Recebido",
  aberto: "Em atendimento",
  esperando_cliente: "Esperando você",
  esperando_terceiros: "Em atendimento",
  resolvido: "Resolvido",
  fechado: "Encerrado",
};

/** Limites do cliente: chamados abertos por hora, respostas por hora e anexos por hora. */
export const CHAMADOS_NO_PORTAL_POR_HORA = 10;
export const RESPOSTAS_NO_PORTAL_POR_HORA = 60;
export const ANEXOS_NO_PORTAL_POR_HORA = 20;
/** Um aviso pelo WhatsApp por chamado a cada tantos minutos (o e-mail leva cada resposta). */
export const MINUTOS_ENTRE_AVISOS_PELO_WHATSAPP = 30;

export const ChamadoNoPortal = Type.Object(
  {
    id: Id,
    numero: Type.Integer(),
    titulo: Type.String(),
    situacao: SituacaoDoChamado,
    /** Quem abriu (com "vê tudo da organização", pode ser outra pessoa da organização). */
    contato: Type.String(),
    categoria: OuNulo(Type.String()),
    criadoEm: DataHora,
    atualizadoEm: DataHora,
    /** A equipe espera o cliente: responder ("esperando você") ou confirmar que resolveu. */
    precisaDeVoce: Type.Boolean(),
  },
  { additionalProperties: false },
);
export type ChamadoNoPortal = Static<typeof ChamadoNoPortal>;

export const TIPOS_NO_PORTAL = [
  "abriu",
  "resposta",
  "mensagem",
  "situacao",
  "anexo",
  "anexo_apagado",
] as const;

export const AcontecimentoNoPortal = Type.Object(
  {
    id: Id,
    tipo: Type.Enum(TIPOS_NO_PORTAL),
    /** Quem: o cliente (ou outra pessoa da organização) ou a equipe (o nome da pessoa ou do agente). */
    autor: Type.Object(
      { lado: Type.Enum(["cliente", "equipe"] as const), nome: Type.String() },
      { additionalProperties: false },
    ),
    texto: OuNulo(Type.String()),
    /** Na mudança de situação, a situação nova. */
    situacao: OuNulo(SituacaoDoChamado),
    /** No anexo, o id (para abrir), o nome e se foi quem olha que anexou (só ele pode apagar). */
    anexo: OuNulo(
      Type.Object(
        { id: Id, nome: Type.String(), meu: Type.Optional(Type.Boolean()) },
        { additionalProperties: false },
      ),
    ),
    em: DataHora,
  },
  { additionalProperties: false },
);
export type AcontecimentoNoPortal = Static<typeof AcontecimentoNoPortal>;

export const AnexoNoPortal = Type.Object(
  { id: Id, nome: Type.String(), tipo: TipoDeAnexoDoChamado, tamanho: Type.Integer(), enviadoEm: DataHora },
  { additionalProperties: false },
);
export type AnexoNoPortal = Static<typeof AnexoNoPortal>;

export const ChamadoAbertoNoPortal = Type.Object(
  {
    chamado: ChamadoNoPortal,
    /** O que o cliente escreveu ao abrir (nulo quando a equipe abriu: a descrição dela é interna). */
    descricao: OuNulo(Type.String()),
    acontecimentos: Type.Array(AcontecimentoNoPortal),
    anexos: Type.Array(AnexoNoPortal),
  },
  { additionalProperties: false },
);
export type ChamadoAbertoNoPortal = Static<typeof ChamadoAbertoNoPortal>;

export const CategoriaNoPortal = Type.Object(
  { id: Id, nome: Type.String(), paiId: OuNulo(Id) },
  { additionalProperties: false },
);
export type CategoriaNoPortal = Static<typeof CategoriaNoPortal>;

/** O início do portal: o que pede a atenção do cliente (as faturas entram no M11-10). */
export const InicioDoPortal = Type.Object(
  {
    esperandoVoce: Type.Array(ChamadoNoPortal),
    emAndamento: Type.Integer(),
    /** As entregas que esperam a aprovação do cliente (M11-09). */
    entregasParaAprovar: Type.Array(EntregaEsperandoNoPortal),
    /** Se o cliente tem algum projeto no portal (M11-09). */
    temProjetos: Type.Boolean(),
    /** As abas do financeiro e as faturas em aberto (M11-10). */
    financeiro: FinanceiroNoInicio,
    /** As pesquisas de satisfação esperando a nota do cliente (M11-11). */
    pesquisas: Type.Array(PesquisaNoPortal),
  },
  { additionalProperties: false },
);
export type InicioDoPortal = Static<typeof InicioDoPortal>;

const TextoDoCliente = Texto(TAMANHO_DO_TEXTO_DO_CHAMADO, "O texto.");

export const PedidoDeChamadoNoPortal = Type.Object(
  {
    titulo: Texto(200, "Do que se trata."),
    texto: TextoDoCliente,
    categoriaId: Type.Optional(OuNulo(Id)),
  },
  { additionalProperties: false },
);
export type PedidoDeChamadoNoPortal = Static<typeof PedidoDeChamadoNoPortal>;

export const PedidoDeRespostaNoPortal = Type.Object(
  { texto: TextoDoCliente },
  { additionalProperties: false },
);
export type PedidoDeRespostaNoPortal = Static<typeof PedidoDeRespostaNoPortal>;
