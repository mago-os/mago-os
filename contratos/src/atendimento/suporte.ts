/**
 * O suporte da plataforma (M11-13, decisão 0116): o "Falar com o suporte" no Mago OS vira um chamado na empresa que o
 * Dono escolheu para atender a plataforma, e quem pediu acompanha pelo próprio Mago OS.
 *
 * Regras:
 * 1. O chamado fica na empresa do suporte, com a fila, o responsável, o prazo e o painel de lá (nada sem dono).
 * 2. Quem pediu vê só os próprios pedidos e, deles, só o que é público (como o cliente no portal): a abertura, as
 *    respostas, as próprias mensagens e a mudança de situação. A empresa de onde ele pediu não vê nada disso.
 * 3. O pedido leva a tela, o número de rastreio do erro e os últimos passos (endereços das telas, sem dado digitado).
 * 4. Sem a empresa do suporte escolhida, o botão não aparece.
 * 5. O pedido e as respostas aceitam imagens (o print colado, tirado da tela ou anexado), com os mesmos limites dos
 *    anexos do chamado: formato conferido, antivírus e até 25 MB cada.
 */
import { type Static, Type } from "typebox";
import { DataHora, Id, OuNulo, Texto } from "../comum.ts";
import { AcontecimentoNoPortal } from "../portal/chamados.ts";
import { SituacaoDoChamado, TAMANHO_DO_TEXTO_DO_CHAMADO } from "./chamados.ts";

/** Pedidos ao suporte por pessoa a cada hora e mensagens por hora. */
export const PEDIDOS_AO_SUPORTE_POR_HORA = 5;
export const MENSAGENS_AO_SUPORTE_POR_HORA = 60;
/** Imagens que uma pessoa manda ao suporte por hora, e de uma vez (no pedido ou numa resposta). */
export const ANEXOS_AO_SUPORTE_POR_HORA = 20;
export const ANEXOS_POR_ENVIO_AO_SUPORTE = 5;
/** Quantos passos (telas visitadas) o pedido leva. */
export const PASSOS_NO_PEDIDO = 10;

export const EstadoDoSuporte = Type.Object(
  { disponivel: Type.Boolean({ description: "Se o Dono já escolheu a empresa que atende o suporte." }) },
  { additionalProperties: false },
);
export type EstadoDoSuporte = Static<typeof EstadoDoSuporte>;

export const PedidoDeAjuda = Type.Object(
  {
    titulo: Texto(200, "Do que se trata."),
    texto: Texto(TAMANHO_DO_TEXTO_DO_CHAMADO, "O que aconteceu."),
    tela: Type.Optional(OuNulo(Type.String({ maxLength: 300, description: "O endereço da tela." }))),
    rastreio: Type.Optional(
      OuNulo(Type.String({ maxLength: 100, description: "O número de rastreio do erro." })),
    ),
    passos: Type.Optional(
      Type.Array(Type.String({ maxLength: 300 }), {
        maxItems: PASSOS_NO_PEDIDO,
        description: "Os endereços das últimas telas, da mais antiga para a mais nova.",
      }),
    ),
  },
  { additionalProperties: false },
);
export type PedidoDeAjuda = Static<typeof PedidoDeAjuda>;

export const PedidoAoSuporte = Type.Object(
  {
    id: Id,
    numero: Type.Integer(),
    titulo: Type.String(),
    situacao: SituacaoDoChamado,
    criadoEm: DataHora,
    atualizadoEm: DataHora,
    /** O suporte espera a pessoa: responder ou confirmar que resolveu. */
    precisaDeVoce: Type.Boolean(),
  },
  { additionalProperties: false },
);
export type PedidoAoSuporte = Static<typeof PedidoAoSuporte>;

export const PedidoAoSuporteAberto = Type.Object(
  {
    pedido: PedidoAoSuporte,
    descricao: Type.String(),
    acontecimentos: Type.Array(AcontecimentoNoPortal),
  },
  { additionalProperties: false },
);
export type PedidoAoSuporteAberto = Static<typeof PedidoAoSuporteAberto>;

export const MensagemAoSuporte = Type.Object(
  { texto: Texto(TAMANHO_DO_TEXTO_DO_CHAMADO, "A mensagem.") },
  { additionalProperties: false },
);
export type MensagemAoSuporte = Static<typeof MensagemAoSuporte>;

/** Na Mago Plataforma: a empresa que atende o suporte e as que o Dono pode escolher. */
export const EmpresaDoSuporte = Type.Object(
  {
    empresa: OuNulo(Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false })),
    opcoes: Type.Array(Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false })),
  },
  { additionalProperties: false },
);
export type EmpresaDoSuporte = Static<typeof EmpresaDoSuporte>;

export const PedidoDeEmpresaDoSuporte = Type.Object(
  { empresaId: OuNulo(Id) },
  { additionalProperties: false },
);
export type PedidoDeEmpresaDoSuporte = Static<typeof PedidoDeEmpresaDoSuporte>;

/** O texto do chamado: o que a pessoa escreveu e, embaixo, de onde ela pediu. */
export function descricaoDoPedido(
  p: PedidoDeAjuda,
  de: { pessoa: string; email: string; empresa: string | null },
): string {
  const linhas = [p.texto.trim(), "", `Pedido por ${de.pessoa} (${de.email})`];
  if (de.empresa) linhas.push(`Empresa: ${de.empresa}`);
  if (p.tela) linhas.push(`Tela: ${p.tela}`);
  if (p.rastreio) linhas.push(`Número de rastreio: ${p.rastreio}`);
  if (p.passos?.length) linhas.push(`Últimos passos: ${p.passos.join(" > ")}`);
  return linhas.join("\n").slice(0, TAMANHO_DO_TEXTO_DO_CHAMADO);
}
