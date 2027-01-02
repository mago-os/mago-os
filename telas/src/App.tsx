import {
  Bot,
  Brain,
  CalendarClock,
  CalendarDays,
  Contact,
  Handshake,
  Headset,
  Webhook as IconeDeWebhook,
  KeyRound,
  Landmark,
  LifeBuoy,
  MessageCircle,
  MessagesSquare,
  Package,
  Plug,
  ScrollText,
  Shield,
  Tags,
  Users,
  Wallet,
} from "lucide-react";
import { Fragment, isValidElement, useCallback, useEffect, useState } from "react";
import {
  type AvisoDeAcesso,
  conferirSessaoNoServidor,
  destinoDepoisDeEntrar,
  type EmpresaMinha,
  lerPerfil,
  listarAvisos,
  listarEmpresas,
  listarPessoas,
  type MinhasPermissoes,
  minhasPermissoes,
  type Sessao,
  sair,
  trocarEmpresa,
} from "./acesso";
import { Busca } from "./componentes/Busca";
import { BotaoDoTema, Casca, type ItemDoMenu, Logo } from "./componentes/Casca";
import { EstadoDoSistema } from "./componentes/EstadoDoSistema";
import { Mago } from "./componentes/Mago";
import { Sino } from "./componentes/Sino";
import { Button } from "./componentes/ui/button";
import { Card } from "./componentes/ui/card";
import { interceptarLinks, irPara, useEndereco } from "./navegacao";
import { suporteDisponivel } from "./suporte";
import { Entrar, RecuperarSenha, RedefinirSenha } from "./telas/Acesso";
import { Auditoria, Pessoas, RegrasDaPlataforma, Seguranca } from "./telas/Administrador";
import { Agenda, PaginaDoEvento } from "./telas/Agenda";
import { AgendarPublico } from "./telas/Agendamento";
import { Agentes, PaginaDoAgente } from "./telas/Agentes";
import { AjudaPublica } from "./telas/AjudaPublica";
import { AvisosDeAcesso, MeusAparelhos } from "./telas/Aparelhos";
import { ListaDeAprovacoes, PaginaDaAprovacao } from "./telas/Aprovacoes";
import { AvisosDoMago } from "./telas/Avisos";
import { BaseDeConhecimento } from "./telas/BaseDeConhecimento";
import { Cadencias } from "./telas/Cadencias";
import { CaixaDeConversas, ContarConversas } from "./telas/CaixaDeConversas";
import { Canais } from "./telas/Canais";
import { Catalogo } from "./telas/Catalogo";
import { CentralDeAjuda, EditorDoArtigo } from "./telas/CentralDeAjuda";
import { Chamados, PaginaDoChamado } from "./telas/Chamados";
import { ChavesDeApi } from "./telas/ChavesDeApi";
import { ConfigDoAtendimento } from "./telas/ConfigDoAtendimento";
import { ContasDeIa } from "./telas/ContasDeIa";
import { ListaDeContatos, PaginaDoContato } from "./telas/Contatos";
import { Contratos } from "./telas/Contratos";
import { Conversa } from "./telas/Conversa";
import { CaixaDaConversaFalada, ProvedorDaConversaFalada } from "./telas/ConversaFaladaGlobal";
import { AceitarConvite } from "./telas/Convite";
import { ConvitePublico } from "./telas/ConvitePublico";
import { Custos } from "./telas/Custos";
import { DadosDaEmpresa } from "./telas/DadosDaEmpresa";
import { AtivarDoisFatores, ConfirmarSegundoFator } from "./telas/DoisFatores";
import { Empresas } from "./telas/Empresas";
import { Etiquetas } from "./telas/Etiquetas";
import { PaginaDaExecucao } from "./telas/Execucoes";
import { ExemplosDoAgente } from "./telas/ExemplosDoAgente";
import { ConfigDoFinanceiro } from "./telas/Financeiro";
import { FluxoDeCaixa } from "./telas/FluxoDeCaixa";
import { ImportarAgente } from "./telas/ImportarAgente";
import { Instrucoes } from "./telas/Instrucoes";
import { Integracoes } from "./telas/Integracoes";
import { Lancamentos } from "./telas/Lancamentos";
import { LinksDePagamento } from "./telas/LinksDePagamento";
import { Memoria } from "./telas/Memoria";
import { MeuFinanceiro, Reembolsos } from "./telas/MeuFinanceiro";
import { MeusPedidosAoSuporte, PedidoAoSuporteDaPessoa } from "./telas/MeusPedidosAoSuporte";
import { NovaConta } from "./telas/NovaConta";
import { Paineis } from "./telas/Paineis";
import { PainelDoAtendimento } from "./telas/PainelDoAtendimento";
import { AvisoDaParada } from "./telas/Parada";
import { MeuPerfil } from "./telas/Perfil";
import { PesquisaPublica } from "./telas/PesquisaDeSatisfacao";
import { PortalPublico } from "./telas/PortalPublico";
import { CentralDePrioridades, Prioridades } from "./telas/Prioridades";
import { PaginaDoProjeto, Projetos } from "./telas/Projetos";
import { PropostaPublica } from "./telas/PropostaPublica";
import { ProvaDoAgente } from "./telas/ProvaDoAgente";
import { PAGINAS_PUBLICAS, Privacidade, Sobre, Termos } from "./telas/Publicas";
import { ListaDeRotinas, PaginaDaRotina } from "./telas/Rotinas";
import { Skills } from "./telas/Skills";
import { PaginaDaTarefa, Tarefas } from "./telas/Tarefas";
import { TestarAgente } from "./telas/TestarAgente";
import { ConfigDeVendas, Midias, PaginaDoNegocio, Vendas } from "./telas/Vendas";
import { Voz } from "./telas/Voz";
import { Webhooks } from "./telas/Webhooks";
import { aplicarTema, lerTema, type Tema } from "./tema";

/** Telas de acesso, abertas sem login (sem biblioteca de rotas por enquanto: o endereço escolhe a tela). */
const TELAS_DE_ACESSO = ["/entrar", "/recuperar-senha", "/redefinir-senha", "/convite", "/nova-conta"];

function saudacao(hora = new Date().getHours()): string {
  if (hora < 5) return "Boa noite";
  if (hora < 12) return "Bom dia";
  if (hora < 18) return "Boa tarde";
  return "Boa noite";
}

/** Evento do navegador que permite instalar o app (Chrome e Android). */
interface PedidoDeInstalacao extends Event {
  prompt(): Promise<void>;
}

function useInstalacao() {
  const [pedido, setPedido] = useState<PedidoDeInstalacao | null>(null);
  useEffect(() => {
    const guardar = (e: Event) => {
      e.preventDefault();
      setPedido(e as PedidoDeInstalacao);
    };
    const instalado = () => setPedido(null);
    window.addEventListener("beforeinstallprompt", guardar);
    window.addEventListener("appinstalled", instalado);
    return () => {
      window.removeEventListener("beforeinstallprompt", guardar);
      window.removeEventListener("appinstalled", instalado);
    };
  }, []);
  return pedido;
}

/** Topo simples das telas sem a casca (entrar, 2FA). */
function TopoSimples({
  tema,
  aoTrocarTema,
  aoSair,
}: {
  tema: Tema;
  aoTrocarTema: (t: Tema) => void;
  aoSair?: () => void;
}) {
  return (
    <header className="border-b border-linha bg-cartao/90 pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
        <Logo />
        <div className="flex items-center gap-1">
          <BotaoDoTema tema={tema} aoTrocar={aoTrocarTema} />
          {aoSair && (
            <Button variant="fantasma" size="pequeno" onClick={aoSair}>
              Sair
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}

export function App() {
  const [tema, setTema] = useState<Tema>(lerTema);
  const instalar = useInstalacao();
  // Decisão 0144: a troca de tela não recarrega a página; a versão muda a cada troca e monta a tela de novo.
  const { caminho, versao } = useEndereco();
  useEffect(() => interceptarLinks(), []);
  const [sessao, setSessao] = useState<Sessao | null | undefined>(undefined);
  const [empresas, setEmpresas] = useState<EmpresaMinha[]>([]);
  /** As empresas já chegaram da API (antes disso, não dá para saber o que a pessoa pode ver). */
  const [empresasProntas, setEmpresasProntas] = useState(false);
  const [avisos, setAvisos] = useState<AvisoDeAcesso[]>([]);
  const [permissoes, setPermissoes] = useState<MinhasPermissoes | null>(null);
  const [dono, setDono] = useState(false);
  /** O perfil já chegou (antes disso, não dá para saber se a pessoa é o Dono e pode abrir a Mago Plataforma). */
  const [donoPronto, setDonoPronto] = useState(false);
  const [nomes, setNomes] = useState<Map<string, string>>(new Map());
  // M8-04: o número de conversas esperando a equipe, no menu (atualiza com o tempo real).
  const [esperandoAEquipe, setEsperandoAEquipe] = useState(0);
  const veConversas = (permissoes?.modulos.conversas?.acoes.ver ?? "nada") !== "nada";
  // "Meus pedidos ao suporte" entra no menu quando o suporte da plataforma está no ar (depois do login completo).
  const [suporteNoAr, setSuporteNoAr] = useState(false);
  useEffect(() => {
    if (permissoes) void suporteDisponivel().then(setSuporteNoAr);
  }, [permissoes]);

  useEffect(() => aplicarTema(tema), [tema]);

  /** Não deu para conferir a sessão ao abrir (sem internet ou o servidor reiniciando): a tela tenta de novo sozinha. */
  const [semConexao, setSemConexao] = useState(false);
  /** Confere a sessão; numa falha, mantém o que já se sabia (nunca tira a pessoa do sistema por isso). */
  const conferirSessao = useCallback(async () => {
    const r = await conferirSessaoNoServidor();
    if (r === "falhou") {
      setSemConexao(true);
      return false;
    }
    setSemConexao(false);
    setSessao(r);
    return true;
  }, []);
  useEffect(() => {
    let ativo = true;
    let tentativas = 0;
    let espera: ReturnType<typeof setTimeout> | null = null;
    const tentar = async () => {
      if ((await conferirSessao()) || !ativo) return;
      tentativas += 1;
      espera = setTimeout(() => void tentar(), Math.min(30_000, 1000 * 2 ** Math.min(tentativas - 1, 5)));
    };
    void tentar();
    return () => {
      ativo = false;
      if (espera) clearTimeout(espera);
    };
  }, [conferirSessao]);

  const completa = sessao?.falta === "nada";
  const carregarEmpresas = useCallback(async () => {
    setEmpresas((await listarEmpresas()) ?? []);
    setEmpresasProntas(true);
  }, []);
  const carregarAvisos = useCallback(async () => setAvisos((await listarAvisos()) ?? []), []);
  useEffect(() => {
    if (!completa) return;
    void carregarEmpresas();
    void carregarAvisos();
    void lerPerfil().then((p) => {
      setDono(p?.donoDaPlataforma ?? false);
      setDonoPronto(true);
    });
  }, [completa, carregarEmpresas, carregarAvisos]);
  // Os números do seletor (M7-05): a cada minuto, para as outras empresas (a aberta se atualiza pelo sino).
  useEffect(() => {
    if (!completa) return;
    const relogio = setInterval(() => void carregarEmpresas(), 60_000);
    return () => clearInterval(relogio);
  }, [completa, carregarEmpresas]);

  // Permissões na empresa ativa (só existe com uma empresa escolhida; sem empresa, não há o que pedir à API).
  const temEmpresaAtiva = empresas.some((e) => e.ativa);
  useEffect(() => {
    if (temEmpresaAtiva) void minhasPermissoes().then(setPermissoes);
  }, [temEmpresaAtiva]);

  // Nomes das pessoas da empresa, para a auditoria mostrar quem fez.
  useEffect(() => {
    if (caminho !== "/auditoria" || !completa || !temEmpresaAtiva) return;
    void listarPessoas().then((l) => setNomes(new Map((l ?? []).map((p) => [p.id, p.nome]))));
  }, [caminho, completa, temEmpresaAtiva]);

  // A cada minuto, confere se a sessão ainda vale: um aparelho desconectado em outro lugar sai na hora. Só sai quando o
  // servidor diz que a sessão acabou; sem internet ou com o servidor reiniciando, a pessoa continua na tela.
  useEffect(() => {
    if (!sessao) return;
    const intervalo = setInterval(async () => {
      if ((await conferirSessaoNoServidor(true)) === null) window.location.assign("/entrar");
    }, 60_000);
    return () => clearInterval(intervalo);
  }, [sessao]);

  async function aoSair() {
    await sair();
    window.location.assign("/entrar");
  }

  // M9-01: a área "Mago Plataforma" (só do Dono) não é uma empresa: é a parte da tela em /plataforma/*.
  const naPlataforma = caminho === "/plataforma" || caminho.startsWith("/plataforma/");
  /** A área está aberta de verdade (só para o Dono; para os outros, o endereço cai no Início normal). */
  const plataformaAberta = naPlataforma && dono;
  // O endereço solto e o antigo (/empresas) levam à tela Empresas da área, depois de saber se a pessoa é o Dono.
  useEffect(() => {
    if (dono && (caminho === "/plataforma" || caminho === "/empresas"))
      window.location.replace("/plataforma/empresas");
  }, [dono, caminho]);
  // Decisão 0151: a Memória saiu de Agentes; os avisos já enviados ainda trazem o endereço antigo.
  useEffect(() => {
    if (/^\/agentes\/memoria(\/|$)/.test(caminho))
      irPara(caminho.replace("/agentes/memoria", "/memoria") + window.location.search, { substituir: true });
  }, [caminho]);

  async function aoTrocarEmpresa(empresaId: string) {
    if (empresaId === "plataforma") {
      window.location.assign("/plataforma/empresas");
      return;
    }
    // Saindo da Mago Plataforma, a empresa escolhida abre no Início (mesmo que já fosse a ativa).
    if (naPlataforma && empresas.find((e) => e.ativa)?.id === empresaId) {
      window.location.assign("/");
      return;
    }
    const r = await trocarEmpresa(empresaId);
    if (r.ok) {
      if (naPlataforma) window.location.assign("/");
      else window.location.reload();
    }
  }

  // Páginas públicas (Sobre e Política de Privacidade): abertas sem login, sem a casca.
  if (PAGINAS_PUBLICAS.includes(caminho)) {
    return (
      <div className="min-h-dvh">
        <TopoSimples tema={tema} aoTrocarTema={setTema} />
        {caminho === "/sobre" ? <Sobre /> : caminho === "/termos" ? <Termos /> : <Privacidade />}
      </div>
    );
  }

  // A página pública da proposta (M9-08): pelo link, sem login e sem a casca.
  if (caminho.startsWith("/p/")) {
    return (
      <div className="min-h-dvh">
        <PropostaPublica codigo={caminho.slice(3)} />
      </div>
    );
  }

  // O convite ao contato (M13-04): pelo link do e-mail ou do WhatsApp, sem login e sem a casca.
  if (/^\/convite\/[0-9a-f]{32}\.[A-Za-z0-9_-]{43}$/.test(caminho)) {
    return (
      <div className="min-h-dvh">
        <ConvitePublico codigo={caminho.slice(9)} />
      </div>
    );
  }

  // O link de agendamento (M13-05): /agendar/<código> ou /agendar/<empresa>/<apelido>, sem login e sem a casca.
  if (
    /^\/agendar\/[0-9a-f]{32}\.[A-Za-z0-9_-]{43}$/.test(caminho) ||
    /^\/agendar\/[a-z0-9-]{1,40}\/[a-z0-9-]{1,40}$/.test(caminho)
  ) {
    return (
      <div className="min-h-dvh">
        <AgendarPublico caminho={caminho} />
      </div>
    );
  }

  // A pesquisa de satisfação (M11-11): pelo link, sem login e sem a casca.
  if (/^\/s\/[A-Za-z0-9_-]{43}$/.test(caminho)) {
    return (
      <div className="min-h-dvh">
        <PesquisaPublica codigo={caminho.slice(3)} />
      </div>
    );
  }

  // A central de ajuda pública (M11-06): pelo endereço da empresa, sem login e sem a casca.
  if (/^\/ajuda\/[a-z0-9-]{3,40}(\/[0-9a-f-]{36})?\/?$/.test(caminho)) {
    return <AjudaPublica caminho={caminho.replace(/\/$/, "")} />;
  }

  // O portal do cliente (M11-07; os chamados, M11-08; os projetos, M11-09; o financeiro, M11-10): pelo endereço da empresa, com a sessão própria do cliente e
  // sem a casca.
  if (
    /^\/portal\/[a-z0-9-]{3,40}(\/entrar|\/chamados(\/(novo|[0-9a-f-]{36}))?|\/projetos(\/[0-9a-f-]{36})?|\/tarefas\/[0-9a-f-]{36}|\/faturas(\/[0-9a-f-]{36}\/recibo)?|\/propostas|\/contratos)?\/?$/.test(
      caminho,
    )
  ) {
    return <PortalPublico caminho={caminho.replace(/\/$/, "")} />;
  }

  // Telas de acesso: abertas sem login, sem a casca.
  if (TELAS_DE_ACESSO.includes(caminho)) {
    return (
      <div className="min-h-dvh">
        <TopoSimples tema={tema} aoTrocarTema={setTema} />
        {caminho === "/entrar" && <Entrar aoEntrar={() => window.location.assign(destinoDepoisDeEntrar())} />}
        {caminho === "/convite" && <AceitarConvite />}
        {caminho === "/nova-conta" && <NovaConta />}
        {caminho === "/recuperar-senha" && <RecuperarSenha />}
        {caminho === "/redefinir-senha" && <RedefinirSenha />}
      </div>
    );
  }

  if (sessao === undefined) {
    return (
      <div className="grid min-h-dvh place-items-center p-6" aria-busy="true">
        {semConexao && (
          <p role="status" className="text-center text-sm text-texto-2">
            Sem conexão com o Mago OS. Tentando de novo...
          </p>
        )}
      </div>
    );
  }
  // Sem login, nada aparece: vai para a tela de entrar.
  if (sessao === null) {
    window.location.replace("/entrar");
    return null;
  }

  if (sessao.falta !== "nada") {
    return (
      <div className="min-h-dvh">
        <TopoSimples tema={tema} aoTrocarTema={setTema} aoSair={() => void aoSair()} />
        {sessao.falta === "ativar" ? (
          <AtivarDoisFatores
            obrigatorio={sessao.doisFatores.obrigatorio}
            soPasskey={sessao.doisFatores.exigePasskey}
            aoConcluir={() => void conferirSessao()}
          />
        ) : (
          <ConfirmarSegundoFator
            soPasskey={sessao.doisFatores.exigePasskey}
            aoConfirmar={() => void conferirSessao()}
          />
        )}
      </div>
    );
  }

  // Telas do administrador: aparecem só para quem tem a permissão (a API confere de novo).
  const pode = (modulo: string, acao: "ver" | "criar" | "editar" | "aprovar" | "excluir") =>
    (permissoes?.modulos[modulo]?.acoes[acao] ?? "nada") !== "nada";
  const menuExtra: ItemDoMenu[] = [
    ...(pode("pessoas", "ver") && permissoes?.perfil !== "funcionario"
      ? [{ caminho: "/pessoas", nome: "Pessoas", icone: Users }]
      : []),
    ...(pode("agentes", "ver") ? [{ caminho: "/agentes", nome: "Agentes", icone: Bot }] : []),
    ...(temEmpresaAtiva ? [{ caminho: "/memoria", nome: "Memória", icone: Brain }] : []),
    ...(pode("conversas", "ver")
      ? [{ caminho: "/conversas", nome: "Conversas", icone: MessagesSquare, contador: esperandoAEquipe }]
      : []),
    ...(pode("contatos", "ver") ? [{ caminho: "/contatos", nome: "Contatos", icone: Contact }] : []),
    ...(pode("vendas", "ver") ? [{ caminho: "/vendas", nome: "Vendas", icone: Handshake }] : []),
    ...(pode("catalogo", "ver") ? [{ caminho: "/catalogo", nome: "Catálogo", icone: Package }] : []),
    ...(pode("financeiro", "ver")
      ? [{ caminho: "/financeiro/a-pagar", nome: "Financeiro", icone: Wallet }]
      : []),
    ...(pode("atendimento", "ver")
      ? [{ caminho: "/atendimento", nome: "Atendimento", icone: LifeBuoy }]
      : []),
    ...(pode("agenda", "ver") ? [{ caminho: "/agenda", nome: "Agenda", icone: CalendarDays }] : []),
    ...(pode("rotinas", "ver") ? [{ caminho: "/rotinas", nome: "Rotinas", icone: CalendarClock }] : []),
    ...(pode("empresa", "ver")
      ? [{ caminho: "/dados-da-empresa", nome: "Dados da empresa", icone: Landmark }]
      : []),
    ...(permissoes?.perfil === "administrador"
      ? [{ caminho: "/etiquetas", nome: "Etiquetas", icone: Tags }]
      : []),
    ...(pode("api", "ver") && permissoes?.modulos.api?.acoes.ver === "tudo"
      ? [
          { caminho: "/chaves-de-api", nome: "Chaves de API", icone: KeyRound },
          { caminho: "/webhooks", nome: "Webhooks", icone: IconeDeWebhook },
        ]
      : []),
    ...(pode("canais", "ver") ? [{ caminho: "/canais", nome: "Canais", icone: MessageCircle }] : []),
    // M13-01: as conexões da empresa e as das pessoas, para quem cuida das integrações (alcance "tudo").
    ...(permissoes?.modulos.integracoes?.acoes.ver === "tudo"
      ? [{ caminho: "/integracoes", nome: "Integrações", icone: Plug }]
      : []),
    ...(pode("seguranca", "ver") ? [{ caminho: "/seguranca", nome: "Segurança", icone: Shield }] : []),
    ...(pode("auditoria", "ver") ? [{ caminho: "/auditoria", nome: "Auditoria", icone: ScrollText }] : []),
    ...(suporteNoAr ? [{ caminho: "/suporte", nome: "Meus pedidos ao suporte", icone: Headset }] : []),
  ];

  let conteudo: React.ReactNode;
  const tarefaAberta = /^\/tarefas\/([0-9a-f-]{36})$/i.exec(caminho)?.[1];
  const agenteAberto = /^\/agentes\/([0-9a-f-]{36})$/i.exec(caminho)?.[1];
  const exemplosDoAgente = /^\/agentes\/([0-9a-f-]{36})\/exemplos$/i.exec(caminho)?.[1];
  const testarAgente = /^\/agentes\/([0-9a-f-]{36})\/testar$/i.exec(caminho)?.[1];
  const provaDoAgente = /^\/agentes\/([0-9a-f-]{36})\/prova$/i.exec(caminho)?.[1];
  const memoriaAberta = /^\/memoria\/([0-9a-f-]{36})$/i.exec(caminho)?.[1];
  const projetoAberto = /^\/projetos\/([0-9a-f-]{36})$/i.exec(caminho)?.[1];
  const aprovacaoAberta = /^\/aprovacoes\/([0-9a-f-]{36})$/i.exec(caminho)?.[1];
  const execucaoAberta = /^\/execucoes\/([0-9a-f-]{36})$/i.exec(caminho)?.[1];
  const rotinaAberta = /^\/rotinas\/([0-9a-f-]{36})$/i.exec(caminho)?.[1];
  const eventoAberto = /^\/agenda\/([0-9a-f-]{36})$/i.exec(caminho)?.[1];
  const contatoAberto = /^\/contatos\/([0-9a-f-]{36})$/i.exec(caminho)?.[1];
  const negocioAberto = /^\/vendas\/([0-9a-f-]{36})$/i.exec(caminho)?.[1];
  const chamadoAberto = /^\/atendimento\/chamados\/([0-9a-f-]{36})$/i.exec(caminho)?.[1];
  const pedidoAoSuporte = /^\/suporte\/pedidos\/([0-9a-f-]{36})$/i.exec(caminho)?.[1];
  const artigoAberto = /^\/atendimento\/central\/artigos\/([0-9a-f-]{36}|novo)$/i.exec(caminho)?.[1];
  if ((naPlataforma || caminho === "/empresas") && !donoPronto) conteudo = null;
  else if (plataformaAberta)
    conteudo = caminho === "/plataforma/regras" ? <RegrasDaPlataforma /> : <Empresas />;
  else if (caminho === "/empresas" && dono) conteudo = null;
  else if (caminho === "/perfil")
    conteudo = <MeuPerfil podeMudarOLimiteDaVoz={pode("contas_de_ia", "editar")} />;
  else if (caminho === "/suporte") conteudo = <MeusPedidosAoSuporte />;
  else if (pedidoAoSuporte) conteudo = <PedidoAoSuporteDaPessoa id={pedidoAoSuporte} />;
  else if (caminho === "/conversa" && temEmpresaAtiva)
    conteudo = <Conversa euId={sessao.pessoa.id} podeMudarOLimiteDaVoz={pode("contas_de_ia", "editar")} />;
  else if (caminho === "/agentes" && pode("agentes", "ver"))
    conteudo = (
      <Agentes
        podeCadastrar={pode("agentes", "criar")}
        podeContasDeIa={pode("contas_de_ia", "ver")}
        podeBase={pode("conhecimento", "ver")}
        podeParar={pode("agentes", "excluir")}
        euId={sessao.pessoa.id}
      />
    );
  else if (caminho === "/agentes/contas-de-ia" && pode("contas_de_ia", "ver"))
    conteudo = (
      <ContasDeIa
        podeCriar={pode("contas_de_ia", "criar")}
        podeEditar={pode("contas_de_ia", "editar")}
        podeExcluir={pode("contas_de_ia", "excluir")}
      />
    );
  // M12-13: importar um agente que já existe (cria agentes e edita instruções).
  else if (caminho === "/agentes/importar" && pode("agentes", "criar") && pode("instrucoes", "editar"))
    conteudo = <ImportarAgente />;
  else if (caminho === "/agentes/instrucoes" && pode("instrucoes", "ver")) conteudo = <Instrucoes />;
  else if (caminho === "/agentes/voz" && pode("contas_de_ia", "ver"))
    conteudo = <Voz podeEditar={pode("contas_de_ia", "editar")} />;
  else if (caminho === "/agentes/custos" && pode("contas_de_ia", "ver"))
    conteudo = <Custos podeEditar={pode("contas_de_ia", "editar")} />;
  else if (caminho === "/agentes/conhecimento" && pode("conhecimento", "ver"))
    conteudo = (
      <BaseDeConhecimento
        podeCriar={pode("conhecimento", "criar")}
        podeEditar={pode("conhecimento", "editar")}
      />
    );
  // Decisão 0151: a memória do sistema (cada pessoa vê ao menos a própria; o alcance vem da API).
  else if ((caminho === "/memoria" || memoriaAberta) && temEmpresaAtiva)
    conteudo = (
      <Memoria
        veContatos={pode("contatos", "ver")}
        editaContatos={pode("contatos", "editar")}
        euId={sessao.pessoa.id}
        ehAdministrador={permissoes?.perfil === "administrador"}
        {...(memoriaAberta ? { aberta: memoriaAberta } : {})}
      />
    );
  else if (caminho === "/agentes/skills" && pode("instrucoes", "ver"))
    conteudo = <Skills podeCriar={pode("instrucoes", "criar")} />;
  else if (exemplosDoAgente && pode("agentes", "ver"))
    conteudo = <ExemplosDoAgente agenteId={exemplosDoAgente} />;
  else if (testarAgente && pode("agentes", "ver")) conteudo = <TestarAgente agenteId={testarAgente} />;
  else if (provaDoAgente && pode("agentes", "ver")) conteudo = <ProvaDoAgente agenteId={provaDoAgente} />;
  else if (agenteAberto && pode("agentes", "ver"))
    conteudo = (
      <PaginaDoAgente
        id={agenteAberto}
        podeEditar={pode("agentes", "editar")}
        podeDesligar={pode("agentes", "excluir")}
        podeBase={pode("conhecimento", "ver")}
        personalizar={{
          duplicar: pode("agentes", "criar"),
          voltar: pode("instrucoes", "editar"),
          duplicarSkill: pode("instrucoes", "aprovar"),
        }}
        euId={sessao.pessoa.id}
      />
    );
  else if (caminho === "/agenda" && temEmpresaAtiva && pode("agenda", "ver"))
    conteudo = <Agenda euId={sessao.pessoa.id} />;
  else if (eventoAberto && temEmpresaAtiva && pode("agenda", "ver"))
    conteudo = <PaginaDoEvento id={eventoAberto} euId={sessao.pessoa.id} />;
  else if (caminho === "/rotinas" && temEmpresaAtiva && pode("rotinas", "ver")) conteudo = <ListaDeRotinas />;
  else if (caminho === "/contatos" && temEmpresaAtiva && pode("contatos", "ver"))
    conteudo = <ListaDeContatos podeCriar={pode("contatos", "criar")} />;
  else if (caminho === "/vendas" && temEmpresaAtiva && pode("vendas", "ver"))
    conteudo = (
      <Vendas
        podeCriar={pode("vendas", "criar")}
        podeEditar={pode("vendas", "editar")}
        podeConfigurar={pode("vendas", "aprovar")}
      />
    );
  else if (caminho === "/vendas/configuracoes" && temEmpresaAtiva && pode("vendas", "aprovar"))
    conteudo = <ConfigDeVendas />;
  else if (caminho === "/vendas/midias" && temEmpresaAtiva && pode("vendas", "ver"))
    conteudo = <Midias podeEnviar={pode("vendas", "aprovar")} />;
  else if (caminho === "/vendas/cadencias" && temEmpresaAtiva && pode("vendas", "ver"))
    conteudo = <Cadencias podeConfigurar={pode("vendas", "aprovar")} />;
  else if (negocioAberto && temEmpresaAtiva && pode("vendas", "ver"))
    conteudo = (
      <PaginaDoNegocio id={negocioAberto} podeEditar={pode("vendas", "editar")} euId={sessao.pessoa.id} />
    );
  else if (
    (caminho === "/financeiro/a-pagar" ||
      caminho === "/financeiro/a-receber" ||
      caminho.startsWith("/financeiro/a-receber/")) &&
    temEmpresaAtiva &&
    pode("financeiro", "ver")
  )
    conteudo = (
      <Lancamentos
        key={caminho}
        tipo={caminho === "/financeiro/a-pagar" ? "despesa" : "receita"}
        podeCriar={pode("financeiro", "criar")}
        podeEditar={pode("financeiro", "editar")}
        podeAprovar={pode("financeiro", "aprovar")}
        verSaldos={permissoes?.modulos.financeiro?.verSensiveis === true}
      />
    );
  else if (
    caminho === "/financeiro/fluxo-de-caixa" &&
    temEmpresaAtiva &&
    pode("financeiro", "ver") &&
    permissoes?.modulos.financeiro?.verSensiveis === true
  )
    conteudo = (
      <FluxoDeCaixa podeEditar={pode("financeiro", "editar")} podeAprovar={pode("financeiro", "aprovar")} />
    );
  else if (
    (caminho === "/financeiro/contratos" || caminho.startsWith("/financeiro/contratos/")) &&
    temEmpresaAtiva &&
    pode("financeiro", "ver")
  )
    conteudo = (
      <Contratos
        podeCriar={pode("financeiro", "criar")}
        podeEditar={pode("financeiro", "editar")}
        podeAprovar={pode("financeiro", "aprovar")}
        verSaldos={permissoes?.modulos.financeiro?.verSensiveis === true}
      />
    );
  else if (caminho === "/financeiro/links-de-pagamento" && temEmpresaAtiva && pode("financeiro", "ver"))
    conteudo = (
      <LinksDePagamento
        podeEditar={pode("financeiro", "editar")}
        podeAprovar={pode("financeiro", "aprovar")}
        verSaldos={permissoes?.modulos.financeiro?.verSensiveis === true}
      />
    );
  else if (caminho === "/financeiro/reembolsos" && temEmpresaAtiva && pode("financeiro", "aprovar"))
    conteudo = <Reembolsos verSaldos={permissoes?.modulos.financeiro?.verSensiveis === true} />;
  else if (caminho === "/meu-financeiro" && temEmpresaAtiva) conteudo = <MeuFinanceiro />;
  else if (
    (caminho === "/atendimento" || caminho === "/atendimento/chamados") &&
    temEmpresaAtiva &&
    pode("atendimento", "ver")
  )
    conteudo = (
      <Chamados
        euId={sessao.pessoa.id}
        podeCriar={pode("atendimento", "criar")}
        podeConfigurar={pode("atendimento", "aprovar")}
      />
    );
  else if (chamadoAberto && temEmpresaAtiva && pode("atendimento", "ver"))
    conteudo = (
      <PaginaDoChamado
        id={chamadoAberto}
        euId={sessao.pessoa.id}
        podeCriar={pode("atendimento", "criar")}
        podeEditar={pode("atendimento", "editar")}
        podeCriarTarefa={pode("tarefas", "criar")}
        podeConfigurar={pode("atendimento", "aprovar")}
      />
    );
  else if (caminho === "/atendimento/central" && temEmpresaAtiva && pode("atendimento", "ver"))
    conteudo = (
      <CentralDeAjuda
        podeCriar={pode("atendimento", "criar")}
        podeEditar={pode("atendimento", "editar")}
        podeConfigurar={pode("atendimento", "aprovar")}
      />
    );
  else if (artigoAberto && temEmpresaAtiva && pode("atendimento", "ver"))
    conteudo = (
      <EditorDoArtigo
        key={artigoAberto}
        id={artigoAberto === "novo" ? null : artigoAberto}
        podeCriar={pode("atendimento", "criar")}
        podeEditar={pode("atendimento", "editar")}
        podeConfigurar={pode("atendimento", "aprovar")}
      />
    );
  else if (caminho === "/atendimento/painel" && temEmpresaAtiva && pode("atendimento", "ver"))
    conteudo = <PainelDoAtendimento />;
  else if (caminho === "/atendimento/configuracoes" && temEmpresaAtiva && pode("atendimento", "ver"))
    conteudo = <ConfigDoAtendimento podeConfigurar={pode("atendimento", "aprovar")} />;
  else if (caminho === "/financeiro/configuracoes" && temEmpresaAtiva && pode("financeiro", "ver"))
    conteudo = (
      <ConfigDoFinanceiro
        podeConfigurar={pode("financeiro", "aprovar")}
        verSensiveis={permissoes?.modulos.financeiro?.verSensiveis === true}
        administrador={permissoes?.perfil === "administrador"}
      />
    );
  else if (caminho === "/catalogo" && temEmpresaAtiva && pode("catalogo", "ver"))
    conteudo = <Catalogo podeEditar={pode("catalogo", "editar")} />;
  else if (contatoAberto && temEmpresaAtiva && pode("contatos", "ver"))
    conteudo = <PaginaDoContato id={contatoAberto} />;
  else if (rotinaAberta && temEmpresaAtiva && pode("rotinas", "ver"))
    conteudo = <PaginaDaRotina id={rotinaAberta} />;
  else if (caminho === "/aprovacoes" && temEmpresaAtiva) conteudo = <ListaDeAprovacoes />;
  else if (aprovacaoAberta && temEmpresaAtiva) conteudo = <PaginaDaAprovacao id={aprovacaoAberta} />;
  else if (execucaoAberta && temEmpresaAtiva) conteudo = <PaginaDaExecucao id={execucaoAberta} />;
  else if (caminho === "/tarefas" && temEmpresaAtiva)
    conteudo = (
      <Tarefas
        podeCriar={pode("tarefas", "criar")}
        podeEditar={pode("tarefas", "editar")}
        euId={sessao.pessoa.id}
      />
    );
  else if (tarefaAberta && temEmpresaAtiva)
    conteudo = (
      <PaginaDaTarefa
        id={tarefaAberta}
        euId={sessao.pessoa.id}
        podeEditar={pode("tarefas", "editar")}
        podeDestravar={pode("tarefas", "aprovar")}
        podeExcluir={pode("tarefas", "excluir")}
        podeApagarComentarios={permissoes?.modulos.tarefas?.acoes.excluir === "tudo"}
        podeVerCustos={pode("contas_de_ia", "ver")}
      />
    );
  else if (caminho === "/projetos" && temEmpresaAtiva && pode("projetos", "ver"))
    conteudo = (
      <Projetos
        podeCriarEspaco={pode("espacos", "criar")}
        podeEditarEspaco={pode("espacos", "editar")}
        podeCriarProjeto={pode("projetos", "criar")}
        euId={sessao.pessoa.id}
      />
    );
  else if (projetoAberto && temEmpresaAtiva && pode("projetos", "ver"))
    conteudo = (
      <PaginaDoProjeto
        id={projetoAberto}
        euId={sessao.pessoa.id}
        administra={permissoes?.modulos.projetos?.acoes.editar === "tudo"}
        podeCriarTarefa={pode("tarefas", "criar")}
        podeEditarTarefa={pode("tarefas", "editar")}
        podeExcluir={pode("projetos", "excluir")}
        podeVerCustos={pode("contas_de_ia", "ver")}
      />
    );
  else if (caminho === "/pessoas" && menuExtra.some((m) => m.caminho === "/pessoas"))
    conteudo = (
      <Pessoas
        podeAjustar={pode("permissoes", "editar")}
        podeConvidar={pode("pessoas", "criar")}
        podeDesligar={pode("pessoas", "excluir")}
        podeTrocarPerfil={permissoes?.perfil === "administrador"}
        euId={sessao.pessoa.id}
      />
    );
  else if (caminho === "/seguranca" && menuExtra.some((m) => m.caminho === "/seguranca"))
    conteudo = <Seguranca podeEditar={pode("seguranca", "editar")} />;
  else if (caminho === "/auditoria" && menuExtra.some((m) => m.caminho === "/auditoria"))
    conteudo = <Auditoria nomes={nomes} />;
  else if (caminho === "/aparelhos") conteudo = <MeusAparelhos />;
  else if (caminho === "/chaves-de-api" && menuExtra.some((m) => m.caminho === "/chaves-de-api"))
    conteudo = <ChavesDeApi euId={sessao.pessoa.id} />;
  else if (caminho === "/webhooks" && menuExtra.some((m) => m.caminho === "/webhooks"))
    conteudo = <Webhooks />;
  else if (
    /^\/conversas(\/[0-9a-f-]{36}|\/emails)?$/i.test(caminho) &&
    menuExtra.some((m) => m.caminho === "/conversas")
  )
    conteudo = (
      <CaixaDeConversas
        euId={sessao.pessoa.id}
        conversaInicial={/^\/conversas\/([0-9a-f-]{36})$/i.exec(caminho)?.[1] ?? null}
        chamados={{ ver: pode("atendimento", "ver"), criar: pode("atendimento", "criar") }}
      />
    );
  else if (caminho === "/integracoes" && menuExtra.some((m) => m.caminho === "/integracoes"))
    conteudo = <Integracoes />;
  else if (caminho === "/canais" && menuExtra.some((m) => m.caminho === "/canais"))
    conteudo = <Canais podeCriar={pode("canais", "criar")} />;
  else if (caminho === "/prioridades" && temEmpresaAtiva) conteudo = <Prioridades />;
  else if (caminho === "/dados-da-empresa" && temEmpresaAtiva && pode("empresa", "ver"))
    conteudo = <DadosDaEmpresa />;
  else if (caminho === "/etiquetas" && temEmpresaAtiva && permissoes?.perfil === "administrador")
    conteudo = <Etiquetas />;
  else if (caminho === "/paineis" && temEmpresaAtiva)
    conteudo = (
      <Paineis
        euId={sessao.pessoa.id}
        podeCriarTarefa={pode("tarefas", "criar")}
        podeEditarTarefa={pode("tarefas", "editar")}
        podeVerAgentes={pode("agentes", "ver")}
        podeCadastrarAgentes={pode("agentes", "criar")}
        podeVerProjetos={pode("projetos", "ver")}
        administraProjetos={permissoes?.modulos.projetos?.acoes.editar === "tudo"}
        podeExcluirProjetos={pode("projetos", "excluir")}
      />
    );
  // Enquanto as empresas e as permissões chegam, outra tela não mostra o Início no lugar dela (piscava a cada clique).
  else if (caminho !== "/" && (!empresasProntas || (temEmpresaAtiva && permissoes === null))) conteudo = null;
  else
    conteudo = (
      <Inicio
        sessao={sessao}
        empresa={empresas.find((e) => e.ativa)?.nome ?? null}
        central={temEmpresaAtiva && pode("tarefas", "ver")}
      />
    );

  return (
    // Decisão 0144: a conversa falada fica acima das telas (e da troca de tela), com a caixa flutuante fora da Conversa.
    <ProvedorDaConversaFalada>
      <Casca
        sessao={sessao}
        empresas={empresas}
        caminho={caminho}
        menuExtra={plataformaAberta ? [] : menuExtra}
        plataforma={plataformaAberta}
        dono={dono}
        telaCheia={isValidElement(conteudo) && conteudo.type === CaixaDeConversas}
        vozRapida={temEmpresaAtiva && !plataformaAberta && pode("agentes", "ver")}
        tema={tema}
        aoTrocarTema={setTema}
        aoTrocarEmpresa={(id) => void aoTrocarEmpresa(id)}
        aoSair={() => void aoSair()}
        instalar={instalar ? () => void instalar.prompt() : null}
        sino={
          temEmpresaAtiva && !plataformaAberta ? (
            <Sino
              variasEmpresas={empresas.length > 1}
              aoMudar={() => void carregarEmpresas()}
              aoTrocarEmpresa={async (id) => {
                await trocarEmpresa(id);
              }}
            />
          ) : null
        }
        busca={
          temEmpresaAtiva && !plataformaAberta ? (
            <Busca
              podeAgentes={pode("agentes", "ver")}
              podeCriarTarefa={pode("tarefas", "criar")}
              podeCriarProjeto={pode("projetos", "criar")}
            />
          ) : null
        }
      >
        <AvisosDeAcesso avisos={avisos} aoResponder={() => void carregarAvisos()} />
        {temEmpresaAtiva && !plataformaAberta && <AvisosDoMago />}
        {temEmpresaAtiva && !plataformaAberta && veConversas && (
          <ContarConversas aoContar={setEsperandoAEquipe} />
        )}
        {temEmpresaAtiva && !plataformaAberta && pode("agentes", "excluir") && <AvisoDaParada />}
        <div className="min-h-0 flex-1">
          <Fragment key={versao}>{conteudo}</Fragment>
        </div>
        {temEmpresaAtiva && !plataformaAberta && <CaixaDaConversaFalada caminho={caminho} />}
      </Casca>
    </ProvedorDaConversaFalada>
  );
}

function Inicio({ sessao, empresa, central }: { sessao: Sessao; empresa: string | null; central: boolean }) {
  return (
    <main className="mx-auto grid max-w-5xl gap-4 px-4 py-5 md:grid-cols-[1.4fr_1fr] md:gap-5 md:py-8">
      {/* No celular, a central de prioridades é a primeira coisa da tela. */}
      {central && (
        <div className="md:order-last md:col-span-2">
          <CentralDePrioridades compacta />
        </div>
      )}
      <Card className="items-center gap-2 overflow-hidden text-center md:flex-row md:items-center md:text-left">
        <div className="grid gap-2 md:flex-1">
          <p className="text-xs font-semibold tracking-[0.08em] text-texto-2 uppercase">
            {empresa ?? "Meu dia"}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-balance md:text-3xl">
            {saudacao()}, {sessao.pessoa.nome.split(" ")[0]}!
          </h1>
          <p className="text-texto-2 text-pretty">
            O Mago OS está sendo construído. Aqui pessoas e agentes de IA vão trabalhar juntos em tarefas,
            projetos e rotinas.
          </p>
        </div>
        <Mago tamanho={190} estado="parado" rotulo="Rosto animado do mago" className="shrink-0" />
      </Card>
      <EstadoDoSistema />
    </main>
  );
}
