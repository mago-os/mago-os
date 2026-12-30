export { controleDoProvedorFalso, PERMISSOES_DO_FALSO, provedorFalso } from "./falso.ts";
export {
  type CamadaDoProvedor,
  type ConexaoFeita,
  type Credencial,
  criarProvedores,
  ErroDeAutorizacao,
  ErroDoProvedorFora,
  type Provedores,
} from "./provedores.ts";
export { type OpcoesDasRotasDasIntegracoes, registrarRotasDasIntegracoes } from "./rotas.ts";
export {
  ConexaoIndisponivel,
  cuidarDasIntegracoes,
  type Dependentes,
  esperarConexao,
  type OpcoesDasIntegracoes,
  testarConexao,
  usarConexao,
  usarOuEsperar,
} from "./servico.ts";
