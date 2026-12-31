export { cuidarDosCanais, lerAgendasDasPessoas, registrarAvisoDoGoogle } from "./agenda/canais.ts";
export { GoogleFalso, googleAgendaFalso } from "./agenda/falso.ts";
export { registrarRotasDasAgendas } from "./agenda/rotas.ts";
export { agendasQueDependem, cuidarDasAgendas, ligarAgendaDaConta } from "./agenda/servico.ts";
export { controleDoProvedorFalso, PERMISSOES_DO_FALSO, provedorFalso } from "./falso.ts";
export { provedorGoogleAgenda } from "./provedores/google.ts";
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
