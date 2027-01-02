export { abrirEmail, motivoDoFiltro, semCitacoes } from "./abrir.ts";
export { type AcessoAoEmail, type ClienteDeEmail, clienteDeEmail, EmailRecusado } from "./cliente.ts";
export { destinatariosDaResposta, enviarEmailPendente, type OpcoesDoEnvioDeEmail } from "./enviar.ts";
export { type ServidorDeEmailFalso, servidorDeEmailFalso } from "./falso.ts";
export {
  caminhoDoFiltrado,
  comecarLeituras,
  lerCaixasDeEmail,
  liberarFiltrado,
  type OpcoesDaLeitura,
} from "./ler.ts";
export {
  acessoDaCredencial,
  descobrirServidor,
  ehProvedorDeEmail,
  provedoresDeEmail,
  RecusaDoEmail,
  type ResolverMx,
} from "./provedores.ts";
export { assuntoDaTroca, canalDoEmail, receberEmail } from "./receber.ts";
export { type OpcoesDasRotasDoEmail, registrarRotasDoEmail } from "./rotas.ts";
export {
  caixasDaVisao,
  documentoDoEmail,
  escreverEmailNovo,
  htmlLimpo,
  temImagemDeFora,
  textoEncaminhado,
} from "./visao.ts";
