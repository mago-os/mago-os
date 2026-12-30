/**
 * Integrações (M13-01, decisão 0152). Duas telas com as mesmas peças:
 *
 * - **Integrações** (menu do administrador): o que dá para ligar, as conexões da empresa (com o responsável) e as
 *   conexões das pessoas, que o administrador vê e pode desligar, mas não usa.
 * - **Minhas conexões** (no Perfil): cada pessoa conecta, testa, reconecta e desliga só as próprias.
 *
 * O token e a senha nunca voltam da API: a tela mostra a conta, o que a conexão acessa, desde quando e a saúde.
 */
import {
  type Conexao,
  type EstadoDaConexao,
  PROVEDOR_GOOGLE_AGENDA,
  type ProvedorDeIntegracao,
  type TipoDeConexao,
} from "@mago-os/contratos";
import { Plug, RefreshCw, Trash2 } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { AgendasDoGoogle } from "./AgendasDoGoogle";
import { ConfirmarSegundoFator } from "./DoisFatores";
import { usePessoas } from "./Tarefas";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

const NOMES_DOS_ESTADOS: Record<EstadoDaConexao, string> = {
  funcionando: "Funcionando",
  autorizacao_vencida: "Autorização vencida",
  provedor_fora: "Provedor fora do ar",
  parada: "Parada",
  desligada: "Desligada",
};

const COR_DO_ESTADO: Record<EstadoDaConexao, string> = {
  funcionando: "text-ok",
  autorizacao_vencida: "text-perigo",
  provedor_fora: "text-alerta",
  parada: "text-texto-2",
  desligada: "text-texto-2",
};

/** O que o endereço traz de volta do login no provedor (o núcleo devolve ?conexao= ou ?erro=). */
const ERROS_DO_RETORNO: Record<string, string> = {
  LOGIN_VENCIDO: "O login demorou demais ou já foi usado. Tente de novo.",
  RECUSADO: "O acesso não foi autorizado na página do provedor.",
  LOGIN_RECUSADO: "O provedor não aceitou o login. Tente de novo.",
  CONTA_DIFERENTE: "Para reconectar, entre com a mesma conta da conexão. Para outra conta, conecte uma nova.",
  PROVEDOR_DESCONHECIDO: "Esse provedor não está mais disponível.",
  CONEXAO_NAO_ENCONTRADA: "Essa conexão não existe mais.",
};

function mensagemDoRetorno(): Mensagem {
  const q = new URLSearchParams(window.location.search);
  const erro = q.get("erro");
  if (erro) return { tipo: "erro", texto: ERROS_DO_RETORNO[erro] ?? "Não deu para conectar. Tente de novo." };
  if (q.get("conexao")) return { tipo: "ok", texto: "Conexão feita." };
  return null;
}

/** Tira o resultado do login do endereço, para um recarregar não repetir a mensagem. */
function limparEndereco() {
  if (window.location.search) window.history.replaceState(null, "", window.location.pathname);
}

const dataHora = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR") : "");
const dia = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

function useIntegracoes(so: "minhas" | "todas") {
  const [provedores, setProvedores] = useState<ProvedorDeIntegracao[] | null>(null);
  const [ligado, setLigado] = useState(true);
  const [conexoes, setConexoes] = useState<Conexao[] | null>(null);
  const [falhou, setFalhou] = useState<string | null>(null);
  const carregar = useCallback(async () => {
    const [p, c] = await Promise.all([
      pedir<{ ligado: boolean; provedores: ProvedorDeIntegracao[] }>("GET", "/integracoes/provedores"),
      pedir<{ conexoes: Conexao[] }>("GET", `/integracoes/conexoes?so=${so}`),
    ]);
    setProvedores(p.dados?.provedores ?? []);
    setLigado(p.dados?.ligado ?? true);
    setConexoes(c.dados?.conexoes ?? []);
    setFalhou(p.ok && c.ok ? null : (p.mensagem ?? c.mensagem ?? null));
  }, [so]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  return { provedores, ligado, conexoes, falhou, carregar };
}

/** Conectar um provedor: pelo login na página dele, ou com a senha (que só entra e nunca volta). */
function Conectar({
  provedor,
  tipo,
  aoConectar,
  aoMensagem,
}: {
  provedor: ProvedorDeIntegracao;
  tipo: TipoDeConexao;
  aoConectar: () => void;
  aoMensagem: (m: Mensagem) => void;
}) {
  const [comSenha, setComSenha] = useState(false);
  const [confirmar, setConfirmar] = useState<Record<string, unknown> | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(corpo: Record<string, unknown>) {
    setEnviando(true);
    aoMensagem(null);
    const r = await pedir<{ irPara?: string; conexao?: Conexao }>("POST", "/integracoes/conexoes", corpo);
    setEnviando(false);
    if (r.ok && r.dados?.irPara) {
      window.location.assign(r.dados.irPara);
      return;
    }
    if (r.ok && r.dados?.conexao) {
      setComSenha(false);
      aoMensagem({ tipo: "ok", texto: "Conexão feita." });
      return aoConectar();
    }
    if (r.codigo === "CONFIRMACAO_NECESSARIA") return setConfirmar(corpo);
    aoMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu para conectar." });
  }

  if (confirmar)
    return (
      <ConfirmarSegundoFator
        aoConfirmar={() => {
          const corpo = confirmar;
          setConfirmar(null);
          void enviar(corpo);
        }}
      />
    );

  return (
    <li className="grid gap-2 rounded-lg border border-linha bg-cartao p-3">
      <span className="flex items-center gap-2 font-medium">
        <Plug className="size-4 text-texto-2" />
        {provedor.nome}
      </span>
      <span className="text-sm text-texto-2">{provedor.descricao}</span>
      {provedor.permissoes.length > 0 && (
        <span className="text-xs text-texto-2">
          Pede acesso a: {provedor.permissoes.map((p) => p.texto.toLowerCase()).join("; ")}.
        </span>
      )}
      {!provedor.disponivel && (
        <span className="text-xs text-texto-2">Ainda não configurado neste servidor.</span>
      )}
      {provedor.disponivel && !comSenha && (
        <div className="flex flex-wrap gap-2">
          {provedor.formas.includes("login") && (
            <Button
              size="pequeno"
              disabled={enviando}
              onClick={() => void enviar({ provedor: provedor.id, tipo, forma: "login" })}
            >
              Conectar
            </Button>
          )}
          {provedor.formas.includes("senha") && (
            <Button size="pequeno" variant="contorno" disabled={enviando} onClick={() => setComSenha(true)}>
              Conectar com senha
            </Button>
          )}
        </div>
      )}
      {comSenha && (
        <form
          className="grid gap-2"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const servidor = String(f.get("servidor") ?? "")
              .trim()
              .toLowerCase();
            void enviar({
              provedor: provedor.id,
              tipo,
              forma: "senha",
              conta: String(f.get("conta") ?? "").trim(),
              senha: String(f.get("senha") ?? ""),
              ...(servidor ? { servidor } : {}),
            });
          }}
        >
          <Campo id={`conta-${provedor.id}`} name="conta" rotulo="Conta (e-mail)" required maxLength={320} />
          <Campo
            id={`senha-${provedor.id}`}
            name="senha"
            type="password"
            rotulo="Senha de app"
            required
            maxLength={500}
          />
          <Campo
            id={`servidor-${provedor.id}`}
            name="servidor"
            rotulo="Servidor (opcional, quando o provedor não é conhecido)"
            placeholder="Ex.: imap.provedor.com.br"
            maxLength={253}
          />
          <div className="flex gap-2">
            <Button type="submit" size="pequeno" disabled={enviando}>
              Conectar
            </Button>
            <Button type="button" size="pequeno" variant="fantasma" onClick={() => setComSenha(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
    </li>
  );
}

/** Uma conexão, com a saúde e os botões que quem olha pode usar. */
function CartaoDaConexao({
  conexao,
  provedor,
  podeTrocarResponsavel,
  aoMudar,
  aoMensagem,
  children,
}: {
  conexao: Conexao;
  provedor: ProvedorDeIntegracao | undefined;
  podeTrocarResponsavel: boolean;
  aoMudar: () => void;
  aoMensagem: (m: Mensagem) => void;
  children?: ReactNode;
}) {
  const [ocupado, setOcupado] = useState(false);
  const [senhaNova, setSenhaNova] = useState(false);
  const pessoas = usePessoas();

  async function agir(caminho: string, corpo: unknown, ok: string) {
    setOcupado(true);
    aoMensagem(null);
    const r = await pedir<{ irPara?: string; conexao?: Conexao }>("POST", caminho, corpo);
    setOcupado(false);
    if (r.ok && r.dados?.irPara) {
      window.location.assign(r.dados.irPara);
      return;
    }
    if (!r.ok) return aoMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo." });
    const estado = r.dados?.conexao?.estado;
    aoMensagem(
      estado && estado !== "funcionando"
        ? {
            tipo: "erro",
            texto: `A conexão não está funcionando: ${NOMES_DOS_ESTADOS[estado].toLowerCase()}.`,
          }
        : { tipo: "ok", texto: ok },
    );
    setSenhaNova(false);
    aoMudar();
  }

  async function desligar() {
    const de = conexao.dona && !conexao.podeMexer ? ` de ${conexao.dona.nome}` : "";
    if (!confirm(`Desligar a conexão${de} com ${conexao.conta}? O que depende dela para de funcionar.`))
      return;
    setOcupado(true);
    const r = await pedir<{ cancelouNoProvedor: boolean; linkParaTirarOAcesso: string | null }>(
      "DELETE",
      `/integracoes/conexoes/${conexao.id}`,
    );
    setOcupado(false);
    if (!r.ok) return aoMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu para desligar." });
    aoMensagem({
      tipo: "ok",
      texto: r.dados?.linkParaTirarOAcesso
        ? `Conexão desligada. Para tirar o acesso também na conta, abra ${r.dados.linkParaTirarOAcesso}`
        : "Conexão desligada, e o acesso foi cancelado também no provedor.",
    });
    aoMudar();
  }

  const nomeDoProvedor = provedor?.nome ?? conexao.provedor;
  const caiu = conexao.estado === "autorizacao_vencida" || conexao.estado === "provedor_fora";
  return (
    <li className="grid gap-1.5 rounded-lg border border-linha bg-cartao p-3">
      <span className="flex flex-wrap items-center gap-2 font-medium">
        <Plug className="size-4 text-texto-2" />
        {nomeDoProvedor}
        <span className="font-normal text-texto-2">{conexao.conta}</span>
      </span>
      <span className={`text-sm ${COR_DO_ESTADO[conexao.estado]}`}>
        {NOMES_DOS_ESTADOS[conexao.estado]}
        {caiu && conexao.ultimoErro ? `: ${conexao.ultimoErro}` : ""}
        {conexao.esperando > 0
          ? ` · ${conexao.esperando} ${conexao.esperando === 1 ? "trabalho esperando" : "trabalhos esperando"}`
          : ""}
      </span>
      {conexao.permissoes.length > 0 && (
        <span className="text-xs text-texto-2">
          Acessa: {conexao.permissoes.map((p) => p.texto.toLowerCase()).join("; ")}.
        </span>
      )}
      {conexao.faltam.length > 0 && (
        <span className="text-xs text-alerta">
          Não autorizado (o que depende disso não vai funcionar):{" "}
          {conexao.faltam.map((p) => p.texto.toLowerCase()).join("; ")}.
        </span>
      )}
      <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-texto-2">
        {conexao.dona && <span>De {conexao.dona.nome}</span>}
        {conexao.conectadaPor && <span>Conectada por {conexao.conectadaPor.nome}</span>}
        <span>Desde {dia(conexao.conectadaEm)}</span>
        {conexao.testadaEm && <span>Testada em {dataHora(conexao.testadaEm)}</span>}
        {conexao.tipo === "empresa" && (
          <span>
            {conexao.responsavel
              ? `Avisos para ${conexao.responsavel.nome}`
              : "Sem responsável: os avisos vão para os administradores"}
          </span>
        )}
      </span>
      {podeTrocarResponsavel && conexao.tipo === "empresa" && conexao.podeMexer && (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={`responsavel-${conexao.id}`} className="text-xs text-texto-2">
            Responsável pelos avisos
          </label>
          <select
            id={`responsavel-${conexao.id}`}
            value={conexao.responsavel?.id ?? ""}
            disabled={ocupado}
            onChange={(e) =>
              e.target.value &&
              void agir(
                `/integracoes/conexoes/${conexao.id}/responsavel`,
                { pessoaId: e.target.value },
                "Responsável trocado.",
              )
            }
            className="h-9 rounded-md border border-linha bg-cartao px-2 text-sm"
          >
            {!conexao.responsavel && <option value="">Escolha uma pessoa</option>}
            {pessoas.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
          </select>
        </div>
      )}
      {senhaNova && (
        <form
          className="grid gap-2"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            const senha = String(new FormData(e.currentTarget).get("senha") ?? "");
            void agir(
              `/integracoes/conexoes/${conexao.id}/reconectar`,
              { senha },
              "Conexão funcionando de novo.",
            );
          }}
        >
          <Campo
            id={`senha-nova-${conexao.id}`}
            name="senha"
            type="password"
            rotulo="Senha de app nova"
            required
            maxLength={500}
          />
          <div className="flex gap-2">
            <Button type="submit" size="pequeno" disabled={ocupado}>
              Reconectar
            </Button>
            <Button type="button" size="pequeno" variant="fantasma" onClick={() => setSenhaNova(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
      {!senhaNova && (conexao.podeMexer || conexao.podeDesligar) && conexao.estado !== "desligada" && (
        <div className="flex flex-wrap gap-2">
          {conexao.podeMexer && conexao.estado !== "parada" && (
            <>
              {caiu && (
                <Button
                  size="pequeno"
                  disabled={ocupado}
                  onClick={() =>
                    conexao.forma === "senha"
                      ? setSenhaNova(true)
                      : void agir(`/integracoes/conexoes/${conexao.id}/reconectar`, {}, "")
                  }
                >
                  <RefreshCw /> Reconectar
                </Button>
              )}
              <Button
                size="pequeno"
                variant="contorno"
                disabled={ocupado}
                onClick={() =>
                  void agir(`/integracoes/conexoes/${conexao.id}/testar`, {}, "Conexão funcionando.")
                }
              >
                Testar
              </Button>
            </>
          )}
          {conexao.podeDesligar && (
            <Button
              size="pequeno"
              variant="fantasma"
              className="text-perigo"
              disabled={ocupado}
              onClick={() => void desligar()}
            >
              <Trash2 /> Desligar
            </Button>
          )}
        </div>
      )}
      {children}
    </li>
  );
}

/** A tela Integrações, do administrador. */
export function Integracoes() {
  const { provedores, ligado, conexoes, falhou, carregar } = useIntegracoes("todas");
  const [mensagem, setMensagem] = useState<Mensagem>(() => mensagemDoRetorno());
  useEffect(limparEndereco, []);
  const daEmpresa = conexoes?.filter((c) => c.tipo === "empresa") ?? [];
  const dasPessoas = conexoes?.filter((c) => c.tipo === "pessoa") ?? [];
  const paraLigar = provedores?.filter((p) => p.tipos.includes("empresa")) ?? [];
  const provedor = (id: string) => provedores?.find((p) => p.id === id);

  return (
    <main className="mx-auto grid w-full max-w-3xl gap-4 px-4 py-5 md:py-8">
      <div className="grid gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Integrações</h1>
        <p className="text-sm text-texto-2">
          O que liga o Mago OS ao que a empresa já usa fora dele, como agendas e caixas de e-mail. As senhas e
          autorizações ficam guardadas cifradas e nunca aparecem na tela, nos registros nem para os agentes.
        </p>
      </div>
      {!ligado && (
        <Aviso tipo="erro" texto="As integrações ainda não foram ligadas neste servidor (falta o cofre)." />
      )}
      {mensagem && <Aviso tipo={mensagem.tipo} texto={mensagem.texto} />}
      {falhou && <Aviso tipo="erro" texto={falhou} />}

      <Card className="gap-3">
        <CardTitulo>Conexões da empresa</CardTitulo>
        <CardDescricao>
          Servem à empresa toda. Quem é o responsável recebe o aviso quando uma delas cai e reconecta com um
          toque.
        </CardDescricao>
        {conexoes && daEmpresa.length === 0 && (
          <p className="text-sm text-texto-2">Nenhuma conexão da empresa ainda.</p>
        )}
        <ul className="grid gap-2">
          {daEmpresa.map((c) => (
            <CartaoDaConexao
              key={c.id}
              conexao={c}
              provedor={provedor(c.provedor)}
              podeTrocarResponsavel
              aoMudar={() => void carregar()}
              aoMensagem={setMensagem}
            />
          ))}
        </ul>
      </Card>

      <Card className="gap-3">
        <CardTitulo>Ligar</CardTitulo>
        {provedores && paraLigar.length === 0 && (
          <p className="text-sm text-texto-2">
            Nenhuma integração disponível ainda. As agendas e os e-mails chegam nas próximas versões.
          </p>
        )}
        <ul className="grid gap-2">
          {paraLigar.map((p) => (
            <Conectar
              key={p.id}
              provedor={p}
              tipo="empresa"
              aoConectar={() => void carregar()}
              aoMensagem={setMensagem}
            />
          ))}
        </ul>
      </Card>

      {dasPessoas.length > 0 && (
        <Card className="gap-3">
          <CardTitulo>Conexões das pessoas</CardTitulo>
          <CardDescricao>
            Cada pessoa conecta as próprias pelo Perfil, e só ela usa. Você vê que existem e pode desligar
            uma, mas não vê o conteúdo.
          </CardDescricao>
          <ul className="grid gap-2">
            {dasPessoas.map((c) => (
              <CartaoDaConexao
                key={c.id}
                conexao={c}
                provedor={provedor(c.provedor)}
                podeTrocarResponsavel={false}
                aoMudar={() => void carregar()}
                aoMensagem={setMensagem}
              />
            ))}
          </ul>
        </Card>
      )}
    </main>
  );
}

/** Minhas conexões, no Perfil. Some quando não há nada para ligar nem conexão da pessoa. */
export function MinhasConexoes() {
  const { provedores, conexoes, carregar } = useIntegracoes("minhas");
  const [mensagem, setMensagem] = useState<Mensagem>(() => mensagemDoRetorno());
  useEffect(limparEndereco, []);
  const paraLigar = provedores?.filter((p) => p.tipos.includes("pessoa")) ?? [];
  if (!provedores || !conexoes || (paraLigar.length === 0 && conexoes.length === 0)) return null;
  return (
    <Card className="gap-3">
      <div className="grid gap-1">
        <CardTitulo className="flex items-center gap-2">
          <Plug className="size-4" />
          Minhas conexões
        </CardTitulo>
        <CardDescricao>
          As suas contas de fora ligadas ao Mago OS, como a sua agenda. Só você conecta e usa. Se uma cair,
          você recebe o aviso e reconecta com um toque.
        </CardDescricao>
      </div>
      {mensagem && <Aviso tipo={mensagem.tipo} texto={mensagem.texto} />}
      <ul className="grid gap-2">
        {conexoes.map((c) => (
          <CartaoDaConexao
            key={c.id}
            conexao={c}
            provedor={provedores.find((p) => p.id === c.provedor)}
            podeTrocarResponsavel={false}
            aoMudar={() => void carregar()}
            aoMensagem={setMensagem}
          >
            {c.provedor === PROVEDOR_GOOGLE_AGENDA && c.podeMexer && c.estado === "funcionando" && (
              <AgendasDoGoogle conexaoId={c.id} aoMensagem={setMensagem} />
            )}
          </CartaoDaConexao>
        ))}
        {paraLigar.map((p) => (
          <Conectar
            key={p.id}
            provedor={p}
            tipo="pessoa"
            aoConectar={() => void carregar()}
            aoMensagem={setMensagem}
          />
        ))}
      </ul>
    </Card>
  );
}
