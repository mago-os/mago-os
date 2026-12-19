/**
 * Agentes › Voz (M12-16, decisão 0134): quem pode usar a voz em tempo real com o coordenador, a voz do provedor e o
 * limite mensal, com o gasto do mês. A voz do aparelho (grátis) continua liberada para todos. E o cartão "Voz na
 * conversa" do Perfil: a escolha de cada pessoa, com o aviso da primeira vez.
 */
import {
  AVISO_DA_VOZ_EM_TEMPO_REAL,
  type ConfiguracaoDeVoz,
  type MinhaVoz,
  NOMES_DOS_PROVEDORES_DE_VOZ,
  type PainelDaVoz,
  type PerfilQueUsaAVoz,
  type QuemUsaAVozEmTempoReal,
} from "@mago-os/contratos";
import { ArrowLeft, AudioLines } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { listarPessoas, type PessoaDaEmpresa } from "@/acesso";
import { Button } from "@/componentes/ui/button";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

const dolares = (micros: number) =>
  (micros / 1_000_000).toLocaleString("pt-BR", { style: "currency", currency: "USD" });

const NOME_DO_PERFIL: Record<PerfilQueUsaAVoz, string> = {
  administrador: "Administradores",
  gestor_area: "Gestores de área",
  funcionario: "Funcionários",
};

const QUEM: { valor: QuemUsaAVozEmTempoReal; rotulo: string }[] = [
  { valor: "ninguem", rotulo: "Ninguém (só a voz do aparelho)" },
  { valor: "todos", rotulo: "Todos" },
  { valor: "alguns", rotulo: "Alguns perfis e pessoas" },
];

export function avisoDoProvedor(provedor: string | null): string {
  return AVISO_DA_VOZ_EM_TEMPO_REAL.replace(
    "{provedor}",
    provedor ? (NOMES_DOS_PROVEDORES_DE_VOZ[provedor] ?? provedor) : "OpenAI, ElevenLabs ou Google",
  );
}

export function Voz({ podeEditar }: { podeEditar: boolean }) {
  const [painel, setPainel] = useState<PainelDaVoz | null>(null);
  const [cfg, setCfg] = useState<ConfiguracaoDeVoz | null>(null);
  const [limite, setLimite] = useState("");
  const [pessoas, setPessoas] = useState<PessoaDaEmpresa[]>([]);
  const [mensagem, setMensagem] = useState<{ tipo: "erro" | "ok"; texto: string } | null>(null);

  const carregar = useCallback(async () => {
    const r = await pedir<PainelDaVoz>("GET", "/voz");
    if (!r.ok || !r.dados) {
      setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu para abrir a voz." });
      return;
    }
    setPainel(r.dados);
    setCfg(r.dados.configuracao);
    setLimite(
      r.dados.configuracao.limiteMensal === null
        ? ""
        : String(r.dados.configuracao.limiteMensal / 100).replace(".", ","),
    );
  }, []);
  useEffect(() => {
    void carregar();
    void listarPessoas().then((l) => setPessoas((l ?? []).filter((p) => p.situacao === "ativo")));
  }, [carregar]);

  async function salvar() {
    if (!cfg) return;
    const texto = limite.trim().replace(",", ".");
    const valor = texto === "" ? null : Math.round(Number(texto) * 100);
    if (valor !== null && (!Number.isFinite(valor) || valor < 0)) {
      setMensagem({ tipo: "erro", texto: "Digite o limite em dólares, como 20 ou 12,50." });
      return;
    }
    const r = await pedir<ConfiguracaoDeVoz>("POST", "/voz/configuracao", {
      ...cfg,
      voz: cfg.voz?.trim() ? cfg.voz.trim() : null,
      limiteMensal: valor,
    });
    setMensagem(
      r.ok ? { tipo: "ok", texto: "Configuração da voz salva." } : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    if (r.ok) void carregar();
  }

  function alternar<T>(lista: T[], item: T): T[] {
    return lista.includes(item) ? lista.filter((x) => x !== item) : [...lista, item];
  }

  const limiteEmMicros =
    painel?.configuracao.limiteMensal != null ? painel.configuracao.limiteMensal * 10_000 : null;

  return (
    <main className="mx-auto grid max-w-2xl gap-4 px-4 py-5 md:py-8">
      <a href="/agentes" className="inline-flex items-center gap-1 text-sm text-texto-2 hover:text-tinta">
        <ArrowLeft className="size-4" /> Agentes
      </a>
      <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
        <AudioLines className="size-6" /> Voz
      </h1>
      {mensagem && <Aviso {...mensagem} />}
      {painel && cfg && (
        <>
          <Card className="gap-3">
            <CardTitulo>Voz do aparelho</CardTitulo>
            <CardDescricao>
              Grátis e liberada para todos: a conversa falada com o coordenador usa o reconhecimento e a voz
              do próprio navegador.
            </CardDescricao>
          </Card>
          <Card className="gap-3">
            <CardTitulo>Voz em tempo real (paga)</CardTitulo>
            <CardDescricao>
              Uma voz mais natural, com a conta de voz em tempo real da empresa. O coordenador continua
              decidindo e fazendo tudo, com as mesmas permissões e confirmações. O áudio vai direto do
              aparelho para o provedor, e cada minuto entra no gasto da empresa.
            </CardDescricao>
            {painel.conta ? (
              <p className="text-sm">
                Conta: <span className="font-medium">{painel.conta.nome}</span> (
                {NOMES_DOS_PROVEDORES_DE_VOZ[painel.conta.provedor] ?? painel.conta.provedor},{" "}
                <span className="font-mono text-xs">{painel.conta.modelo}</span>)
              </p>
            ) : (
              <p className="text-sm text-texto-2">
                Nenhuma conta faz a voz em tempo real. Em{" "}
                <a href="/agentes/contas-de-ia" className="underline underline-offset-2">
                  Contas de IA
                </a>
                , escolha "Usar para a voz em tempo real" numa conta da OpenAI, da ElevenLabs ou do Google,
                por chave de API.
              </p>
            )}
            <p className="text-sm">
              Neste mês: {dolares(painel.gastoDoMes)} em {painel.minutosDoMes} min
              {limiteEmMicros !== null && ` de ${dolares(limiteEmMicros)}`}
            </p>
            <fieldset className="grid gap-1.5" disabled={!podeEditar}>
              <legend className="text-sm font-medium">Quem pode usar</legend>
              {QUEM.map((q) => (
                <label key={q.valor} className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="quem-usa"
                    checked={cfg.tempoReal === q.valor}
                    onChange={() => setCfg({ ...cfg, tempoReal: q.valor })}
                  />
                  {q.rotulo}
                </label>
              ))}
            </fieldset>
            {cfg.tempoReal === "alguns" && (
              <div className="grid gap-3 rounded-md border border-linha p-3">
                <fieldset className="grid gap-1.5" disabled={!podeEditar}>
                  <legend className="text-sm font-medium">Perfis</legend>
                  {(Object.keys(NOME_DO_PERFIL) as PerfilQueUsaAVoz[]).map((p) => (
                    <label key={p} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={cfg.perfis.includes(p)}
                        onChange={() => setCfg({ ...cfg, perfis: alternar(cfg.perfis, p) })}
                      />
                      {NOME_DO_PERFIL[p]}
                    </label>
                  ))}
                </fieldset>
                <fieldset className="grid gap-1.5" disabled={!podeEditar}>
                  <legend className="text-sm font-medium">Pessoas</legend>
                  <div className="grid max-h-56 gap-1.5 overflow-y-auto">
                    {pessoas.map((p) => (
                      <label key={p.id} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={cfg.pessoas.includes(p.id)}
                          onChange={() => setCfg({ ...cfg, pessoas: alternar(cfg.pessoas, p.id) })}
                        />
                        {p.nome}
                      </label>
                    ))}
                  </div>
                </fieldset>
              </div>
            )}
            <div className="flex flex-wrap gap-3">
              <label className="grid gap-1">
                <span className="text-xs">Voz do provedor (vazio: a padrão)</span>
                <input
                  className="h-9 w-44 rounded-md border border-linha bg-cartao px-2"
                  placeholder="marin, Kore..."
                  value={cfg.voz ?? ""}
                  maxLength={60}
                  disabled={!podeEditar}
                  onChange={(e) => setCfg({ ...cfg, voz: e.target.value })}
                />
              </label>
              <label className="grid gap-1">
                <span className="text-xs">Limite do mês em US$ (vazio: sem limite próprio)</span>
                <input
                  className="h-9 w-44 rounded-md border border-linha bg-cartao px-2"
                  inputMode="decimal"
                  placeholder="20"
                  value={limite}
                  disabled={!podeEditar}
                  onChange={(e) => setLimite(e.target.value)}
                />
              </label>
            </div>
            <p className="text-xs text-texto-2">
              Aos 80% do limite, os administradores recebem um aviso. No limite, a conversa volta para a voz
              do aparelho até o mês seguinte. O teto de IA da empresa e o da conta também valem.
            </p>
            {podeEditar && (
              <div>
                <Button onClick={() => void salvar()}>Salvar</Button>
              </div>
            )}
          </Card>
        </>
      )}
    </main>
  );
}

/** O cartão "Voz na conversa" do Perfil: a voz do aparelho ou a voz em tempo real, se a empresa liberar. */
export function VozNaConversa() {
  const [minha, setMinha] = useState<MinhaVoz | null>(null);
  const [aceitando, setAceitando] = useState(false);
  const [mensagem, setMensagem] = useState<{ tipo: "erro" | "ok"; texto: string } | null>(null);

  const carregar = useCallback(async () => {
    const r = await pedir<MinhaVoz>("GET", "/voz/minha");
    if (r.ok && r.dados) setMinha(r.dados);
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function escolher(voz: "aparelho" | "tempo_real", aceitoOAviso = false) {
    if (voz === "tempo_real" && minha && !minha.avisoAceito && !aceitoOAviso) {
      setAceitando(true);
      return;
    }
    const r = await pedir<MinhaVoz>("POST", "/voz/minha", {
      voz,
      ...(aceitoOAviso ? { aceitoOAviso: true } : {}),
    });
    setAceitando(false);
    if (r.ok && r.dados) {
      setMinha(r.dados);
      setMensagem(null);
    } else setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
  }

  if (!minha) return null;
  const liberada = minha.tempoReal.liberada;
  return (
    <Card className="gap-3">
      <CardTitulo>Voz na conversa</CardTitulo>
      <CardDescricao>A voz da conversa falada com o coordenador.</CardDescricao>
      {mensagem && <Aviso {...mensagem} />}
      <fieldset className="grid gap-1.5">
        <legend className="sr-only">Voz na conversa</legend>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="voz-na-conversa"
            checked={minha.preferencia === "aparelho"}
            onChange={() => void escolher("aparelho")}
          />
          Voz do aparelho (grátis)
        </label>
        <label className={`flex items-center gap-2 text-sm ${liberada ? "" : "text-texto-2"}`}>
          <input
            type="radio"
            name="voz-na-conversa"
            checked={minha.preferencia === "tempo_real"}
            disabled={!liberada && minha.preferencia !== "tempo_real"}
            onChange={() => void escolher("tempo_real")}
          />
          Voz em tempo real (paga pela empresa)
        </label>
      </fieldset>
      {!liberada && minha.tempoReal.motivo && (
        <p className="text-xs text-texto-2">{minha.tempoReal.motivo}</p>
      )}
      {aceitando && (
        <section
          aria-label="Aviso da voz em tempo real"
          className="grid gap-2 rounded-md border border-linha p-3 text-sm"
        >
          <p>{avisoDoProvedor(minha.tempoReal.provedor)}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="pequeno" onClick={() => void escolher("tempo_real", true)}>
              Entendi, usar
            </Button>
            <Button size="pequeno" variant="fantasma" onClick={() => setAceitando(false)}>
              Cancelar
            </Button>
          </div>
        </section>
      )}
    </Card>
  );
}
