/**
 * Provedor falso das integrações, para os testes e o ambiente local (decisão 0152). Faz o papel do Google: abre um
 * "login", troca o código por tokens, renova, testa e cancela. O estado fica no objeto `controle`, que o teste mexe
 * para simular o token cancelado, o provedor fora do ar e conferir o que foi cancelado.
 */
import { createHash } from "node:crypto";
import {
  type CamadaDoProvedor,
  type ConexaoFeita,
  type Credencial,
  ErroDeAutorizacao,
  ErroDoProvedorFora,
} from "./provedores.ts";

export interface ControleDoProvedorFalso {
  /** O código que o "login" devolve, com a conta e as permissões que a pessoa aceitou. */
  codigos: Map<string, { conta: string; permissoes: string[]; desafio?: string }>;
  /** Tokens de renovação que o provedor ainda aceita. */
  validos: Set<string>;
  /** Com true, toda chamada falha como provedor fora do ar. */
  foraDoAr: boolean;
  /** Tokens de renovação cancelados pelo Mago OS (para o teste conferir). */
  revogados: string[];
  /** Senhas aceitas na forma senha (conta -> senha). */
  senhas: Map<string, string>;
  /** Quantas renovações e testes aconteceram. */
  chamadas: { renovar: number; testar: number };
}

export function controleDoProvedorFalso(): ControleDoProvedorFalso {
  return {
    codigos: new Map(),
    validos: new Set(),
    foraDoAr: false,
    revogados: [],
    senhas: new Map(),
    chamadas: { renovar: 0, testar: 0 },
  };
}

export const PERMISSOES_DO_FALSO = [
  { id: "falso.agenda", texto: "Ver e mudar os eventos das agendas que você escolher" },
  { id: "falso.email", texto: "Ver o seu endereço de e-mail" },
];

const desafioDe = (verificador: string) => createHash("sha256").update(verificador).digest("base64url");

export function provedorFalso(
  controle: ControleDoProvedorFalso,
  o: { id?: string; nome?: string; disponivel?: boolean } = {},
): CamadaDoProvedor {
  const id = o.id ?? "falso";
  function conferirNoAr() {
    if (controle.foraDoAr) throw new ErroDoProvedorFora("O provedor falso está fora do ar.");
  }
  function conferirToken(cred: Credencial) {
    const renovacao = String(cred.renovacao ?? "");
    if (!controle.validos.has(renovacao))
      throw new ErroDeAutorizacao("A autorização foi cancelada no provedor.");
  }
  return {
    id,
    nome: o.nome ?? "Provedor falso",
    descricao: "Provedor de mentira, só para os testes.",
    tipos: ["empresa", "pessoa"],
    formas: ["login", "senha"],
    permissoes: PERMISSOES_DO_FALSO,
    linkParaTirarOAcesso: "https://provedor-falso.invalid/seguranca",
    disponivel: o.disponivel ?? true,
    enderecoDeLogin({ estado, desafio, retorno }) {
      const u = new URL("https://provedor-falso.invalid/login");
      u.searchParams.set("state", estado);
      u.searchParams.set("code_challenge", desafio);
      u.searchParams.set("code_challenge_method", "S256");
      u.searchParams.set("redirect_uri", retorno);
      return u.toString();
    },
    async trocarCodigo({ codigo, verificador }): Promise<ConexaoFeita> {
      conferirNoAr();
      const dados = controle.codigos.get(codigo);
      controle.codigos.delete(codigo);
      if (!dados) throw new ErroDeAutorizacao("O código do login não vale.");
      if (dados.desafio && dados.desafio !== desafioDe(verificador))
        throw new ErroDeAutorizacao("O código do login não é deste pedido.");
      const renovacao = `renovacao-${codigo}`;
      controle.validos.add(renovacao);
      return {
        credencial: {
          acesso: `acesso-${codigo}`,
          renovacao,
          venceEm: Date.now() + 3_600_000,
          conta: dados.conta,
        },
        conta: dados.conta,
        permissoes: dados.permissoes,
      };
    },
    async conectarComSenha({ conta, senha, servidor, porta }): Promise<ConexaoFeita> {
      conferirNoAr();
      if (controle.senhas.get(conta) !== senha)
        throw new ErroDeAutorizacao("A conta ou a senha não conferem.");
      const renovacao = `senha-${conta}`;
      controle.validos.add(renovacao);
      return {
        credencial: { conta, senha, renovacao },
        conta,
        permissoes: ["falso.email"],
        configuracao: { ...(servidor ? { servidor } : {}), ...(porta ? { porta } : {}) },
      };
    },
    async renovar(cred) {
      conferirNoAr();
      conferirToken(cred);
      if (typeof cred.venceEm === "number" && cred.venceEm > Date.now() + 60_000) return null;
      controle.chamadas.renovar += 1;
      return { ...cred, acesso: `${String(cred.acesso)}+`, venceEm: Date.now() + 3_600_000 };
    },
    async testar(cred) {
      controle.chamadas.testar += 1;
      conferirNoAr();
      conferirToken(cred);
    },
    async revogar(cred) {
      conferirNoAr();
      const renovacao = String(cred.renovacao ?? "");
      controle.validos.delete(renovacao);
      controle.revogados.push(renovacao);
    },
  };
}
