/**
 * A camada de cada provedor das integrações (M13-01, decisão 0152). O núcleo só fala com um provedor por aqui, e cada
 * um tem uma versão falsa para os testes. Um intermediário futuro (Composio ou outro) entra como mais uma
 * implementação desta mesma interface, sem mudar o resto.
 *
 * A credencial (tokens ou senha) só existe decifrada dentro destas funções, durante a chamada. Nenhuma delas registra
 * a credencial, e os erros levam só um texto curto, sem segredo.
 */
import type {
  FormaDeConectar,
  PermissaoDoProvedor,
  ProvedorDeIntegracao,
  TipoDeConexao,
} from "@mago-os/contratos";

/** O que fica cifrado no cofre: os tokens do OAuth ou a senha, no formato de cada provedor. */
export type Credencial = Record<string, unknown>;

/** O provedor recusou a credencial (token vencido ou cancelado, senha trocada): só volta com a pessoa reconectando. */
export class ErroDeAutorizacao extends Error {
  constructor(mensagem = "O provedor recusou a autorização.") {
    super(mensagem);
    this.name = "ErroDeAutorizacao";
  }
}

/** Erro do lado do provedor ou tempo esgotado: a conexão volta sozinha. */
export class ErroDoProvedorFora extends Error {
  constructor(mensagem = "O provedor não respondeu.") {
    super(mensagem);
    this.name = "ErroDoProvedorFora";
  }
}

/** O que o provedor devolve ao conectar: a credencial, a conta para a pessoa reconhecer e as permissões concedidas. */
export interface ConexaoFeita {
  credencial: Credencial;
  conta: string;
  permissoes: string[];
  /** Dados que não são segredo (ex.: servidor e porta do IMAP). */
  configuracao?: Record<string, string | number>;
}

/** O app de login de um provedor (o ID e o segredo do cliente OAuth). */
export interface AppDoProvedor {
  id: string;
  segredo: string;
}

export interface DadosDaSenha {
  conta: string;
  senha: string;
  servidor?: string;
  porta?: number;
  /** M13-06: o servidor de envio (SMTP), quando o provedor não é conhecido. */
  servidorDeEnvio?: string;
  portaDeEnvio?: number;
}

export interface CamadaDoProvedor {
  id: string;
  nome: string;
  descricao: string;
  tipos: TipoDeConexao[];
  formas: FormaDeConectar[];
  /** As permissões que o Mago OS pede, com o que cada uma deixa fazer. */
  permissoes: PermissaoDoProvedor[];
  linkParaTirarOAcesso: string | null;
  /** Falso quando falta a configuração deste ambiente (ex.: o app do Google). */
  disponivel: boolean;
  /**
   * O login usa o app da própria empresa no provedor, e não o do Mago OS (M13-06: o app interno do Google Workspace,
   * pergunta A da decisão 0157). O app fica em apps_das_integracoes e vem em `app` no login.
   */
  appDaEmpresa?: boolean;
  /** Login na página do provedor: o endereço a abrir, com o state e o desafio do PKCE (S256). */
  enderecoDeLogin?(d: { estado: string; desafio: string; retorno: string; app?: AppDoProvedor }): string;
  /** Troca o código que o provedor devolveu pela credencial. */
  trocarCodigo?(d: {
    codigo: string;
    verificador: string;
    retorno: string;
    app?: AppDoProvedor;
  }): Promise<ConexaoFeita>;
  /** Conecta com a senha (senha de app do @gmail.com, IMAP): testa antes de devolver. */
  conectarComSenha?(d: DadosDaSenha): Promise<ConexaoFeita>;
  /**
   * Deixa a credencial pronta para usar (renova o token de acesso perto de vencer). Devolve a nova quando mudou, para
   * voltar ao cofre, ou null quando ficou igual.
   */
  renovar?(credencial: Credencial): Promise<Credencial | null>;
  /** Uma chamada barata ao provedor. Lança ErroDeAutorizacao ou ErroDoProvedorFora. */
  testar(credencial: Credencial): Promise<void>;
  /** Cancela a autorização no provedor, quando ele permite. */
  revogar?(credencial: Credencial): Promise<void>;
}

export type Provedores = ReadonlyMap<string, CamadaDoProvedor>;

export function criarProvedores(camadas: CamadaDoProvedor[]): Provedores {
  return new Map(camadas.map((c) => [c.id, c]));
}

/** O provedor como a tela mostra. */
export function paraProvedorDaTela(c: CamadaDoProvedor): ProvedorDeIntegracao {
  return {
    id: c.id,
    nome: c.nome,
    descricao: c.descricao,
    tipos: c.tipos,
    formas: c.formas,
    permissoes: c.permissoes,
    cancelaNoProvedor: c.revogar !== undefined,
    linkParaTirarOAcesso: c.linkParaTirarOAcesso,
    disponivel: c.disponivel,
  };
}

/** Texto curto do erro para guardar e mostrar: nunca a mensagem crua de uma biblioteca, que pode levar o token. */
export function textoDoErro(erro: unknown): string {
  if (erro instanceof ErroDeAutorizacao || erro instanceof ErroDoProvedorFora)
    return erro.message.slice(0, 300) || "Falha no provedor.";
  return "Falha inesperada ao falar com o provedor.";
}
