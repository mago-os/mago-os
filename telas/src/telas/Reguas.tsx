/**
 * A régua de cobrança (M10-08, decisão 0091): em Financeiro > Configurações, as réguas da empresa (a padrão e as dos
 * contratos), com os passos antes e depois do vencimento; e, na ficha da conta a receber, em que passo a régua está, o
 * que foi enviado e os botões de parar e retomar.
 */
import {
  MAXIMO_DE_PASSOS_DA_REGUA,
  nomeDoDiaDoPasso,
  type PassoDaRegua,
  REGUA_SUGERIDA,
  type Regua,
  type ReguaDoLancamento,
} from "@mago-os/contratos";
import { Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { nomesDosCanais, SeletorDeCanais } from "./CanaisDaCobranca";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

const seletor = "min-h-11 rounded-md border border-linha bg-cartao px-3 text-base";

/** O fuso da hora do envio, como a tela mostra: "horário de Brasília" no fuso de São Paulo. */
export const nomeDoFuso = (fuso: string) =>
  fuso === "America/Sao_Paulo" ? "horário de Brasília" : `fuso ${fuso.replaceAll("_", " ")}`;

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

function FichaDaRegua({
  regua,
  fuso,
  aoSalvar,
  aoFechar,
}: {
  regua: Regua | null;
  fuso: string;
  aoSalvar: (r: Regua) => void;
  aoFechar: () => void;
}) {
  const inicial = regua ?? { ...REGUA_SUGERIDA, nome: "Nova régua", padrao: false };
  const [passos, setPassos] = useState<PassoDaRegua[]>(inicial.passos);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [ocupado, setOcupado] = useState(false);
  const mudar = (i: number, p: Partial<PassoDaRegua>) =>
    setPassos((l) => l.map((x, j) => (j === i ? { ...x, ...p } : x)));

  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setOcupado(true);
    const r = await pedir<{ regua: Regua }>(
      "POST",
      regua ? `/financeiro/reguas/${regua.id}` : "/financeiro/reguas",
      {
        nome: String(f.get("nome")).trim(),
        ativa: f.get("ativa") === "on",
        padrao: f.get("padrao") === "on",
        horaDoEnvio: String(f.get("hora")),
        passos: [...passos].sort((a, b) => a.dias - b.dias),
      },
    );
    setOcupado(false);
    if (r.ok && r.dados) aoSalvar(r.dados.regua);
    else setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu para salvar a régua." });
  }

  return (
    <Card className="grid gap-3 p-4">
      <CardTitulo>{regua ? regua.nome : "Nova régua"}</CardTitulo>
      <CardDescricao>
        Cada lembrete sai na hora do envio, no dia escolhido em relação ao vencimento, pelos canais da
        cobrança (a conversa do cliente no WhatsApp ou no chat do site, e o e-mail), sempre com o link da
        cobrança. No texto pronto, use {"{nome}"}, {"{valor}"}, {"{vencimento}"} e {"{link}"}. No passo que o
        agente escreve, o e-mail leva o texto sugerido para o mesmo dia.
      </CardDescricao>
      <form className="grid gap-3" onSubmit={(e) => void salvar(e)}>
        <div className="grid gap-3 md:grid-cols-2">
          <Campo
            id="regua-nome"
            name="nome"
            rotulo="Nome"
            required
            maxLength={80}
            defaultValue={inicial.nome}
          />
          <Campo
            id="regua-hora"
            name="hora"
            type="time"
            rotulo={`Hora do envio (${nomeDoFuso(fuso)})`}
            required
            defaultValue={inicial.horaDoEnvio ?? "09:00"}
          />
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="ativa" defaultChecked={inicial.ativa ?? false} />
          Ligada (manda os lembretes sem uma pessoa a cada vez)
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="padrao" defaultChecked={inicial.padrao ?? false} />
          Régua padrão (as contas sem contrato e os contratos sem régua própria)
        </label>
        <ol className="grid gap-3">
          {passos.map((p, i) => (
            <li key={`passo-${i}`} className="grid gap-2 rounded-md border border-linha bg-cartao p-3">
              <div className="flex flex-wrap items-end gap-2">
                <span className="pb-3 text-sm font-medium">Passo {i + 1}</span>
                <div className="grid gap-1.5">
                  <label htmlFor={`regua-passo-${i}-dias`} className="text-xs text-texto-2">
                    Dias do vencimento (negativo é antes)
                  </label>
                  <input
                    id={`regua-passo-${i}-dias`}
                    type="number"
                    min={-30}
                    max={60}
                    className={`${seletor} w-28`}
                    value={p.dias}
                    onChange={(e) => mudar(i, { dias: Number(e.target.value) })}
                  />
                </div>
                <span className="pb-3 text-sm text-texto-2">{nomeDoDiaDoPasso(p.dias)}</span>
                <div className="grid gap-1.5">
                  <label htmlFor={`regua-passo-${i}-modo`} className="text-xs text-texto-2">
                    Como sai
                  </label>
                  <select
                    id={`regua-passo-${i}-modo`}
                    className={seletor}
                    value={p.modo}
                    onChange={(e) => mudar(i, { modo: e.target.value as PassoDaRegua["modo"] })}
                  >
                    <option value="texto">Texto pronto</option>
                    <option value="agente">O agente escreve</option>
                  </select>
                </div>
                <SeletorDeCanais
                  id={`regua-passo-${i}-canais`}
                  rotulo="Canais"
                  herdar="Os da cobrança"
                  canais={p.canais ?? null}
                  aoMudar={(canais) => mudar(i, { canais })}
                />
                <span className="flex-1" />
                <Button
                  size="icone"
                  variant="fantasma"
                  aria-label={`Tirar o passo ${i + 1}`}
                  disabled={passos.length === 1}
                  onClick={() => setPassos((l) => l.filter((_, j) => j !== i))}
                >
                  <Trash2 />
                </Button>
              </div>
              <label className="grid gap-1.5 text-sm">
                <span className="text-xs text-texto-2">
                  {p.modo === "texto"
                    ? "A mensagem (o link vai no fim se faltar {link})"
                    : "A orientação para o agente (ele recebe o valor, o vencimento e o link)"}
                </span>
                <textarea
                  aria-label={`Texto do passo ${i + 1}`}
                  className="rounded-md border border-linha bg-cartao p-2 text-base"
                  rows={3}
                  maxLength={2000}
                  value={p.texto}
                  onChange={(e) => mudar(i, { texto: e.target.value })}
                />
              </label>
            </li>
          ))}
        </ol>
        <Button
          size="pequeno"
          variant="contorno"
          className="justify-self-start"
          disabled={passos.length >= MAXIMO_DE_PASSOS_DA_REGUA}
          onClick={() =>
            setPassos((l) => [
              ...l,
              {
                dias: Math.min(60, (l.at(-1)?.dias ?? 0) + 7),
                modo: "texto",
                texto: "Olá, {nome}. Para pagar: {link}",
              },
            ])
          }
        >
          <Plus />
          Passo
        </Button>
        {mensagem && <Aviso {...mensagem} />}
        <div className="flex gap-2">
          <Button type="submit" disabled={ocupado}>
            Salvar régua
          </Button>
          <Button variant="fantasma" onClick={aoFechar}>
            Cancelar
          </Button>
        </div>
      </form>
    </Card>
  );
}

/**
 * O aviso quando a régua padrão falta ou está desligada (ajuste de 13/12/2026): sem ela, as contas sem contrato e os
 * contratos sem régua própria não recebem lembrete. Nulo quando está tudo certo.
 */
function avisoDaPadrao(reguas: Regua[]): string | null {
  const padrao = reguas.find((r) => r.padrao);
  if (!padrao)
    return 'Nenhuma régua é a padrão: as contas sem contrato e os contratos sem régua própria não recebem lembrete. Edite uma régua e marque "Régua padrão".';
  if (!padrao.ativa)
    return `A régua padrão "${padrao.nome}" está desligada: as contas sem contrato e os contratos sem régua própria não recebem lembrete. Edite a régua e marque "Ligada".`;
  return null;
}

/** As réguas da empresa (Financeiro > Configurações > Régua de cobrança). */
export function ReguasDeCobranca({
  podeConfigurar,
  avisar,
}: {
  podeConfigurar: boolean;
  avisar: (m: Mensagem) => void;
}) {
  const [reguas, setReguas] = useState<Regua[] | null>(null);
  const [fuso, setFuso] = useState("America/Sao_Paulo");
  const [aberta, setAberta] = useState<Regua | "nova" | null>(null);
  const carregar = useCallback(async () => {
    const r = await pedir<{ reguas: Regua[]; fuso: string }>("GET", "/financeiro/reguas");
    setReguas(r.dados?.reguas ?? []);
    if (r.dados?.fuso) setFuso(r.dados.fuso);
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  if (!reguas) return null;

  async function criarPadrao() {
    const r = await pedir<{ regua: Regua }>("POST", "/financeiro/reguas", REGUA_SUGERIDA);
    if (!r.ok) return avisar({ tipo: "erro", texto: r.mensagem ?? "Não deu para criar a régua." });
    avisar({ tipo: "ok", texto: "Régua criada desligada. Confira os textos e ligue quando quiser." });
    await carregar();
  }

  if (aberta)
    return (
      <FichaDaRegua
        regua={aberta === "nova" ? null : aberta}
        fuso={fuso}
        aoFechar={() => setAberta(null)}
        aoSalvar={(r) => {
          setAberta(null);
          avisar({ tipo: "ok", texto: `Régua "${r.nome}" salva.` });
          void carregar();
        }}
      />
    );

  return (
    <Card className="grid gap-3 p-4">
      <CardTitulo>Régua de cobrança</CardTitulo>
      <CardDescricao>
        Lembretes antes e depois do vencimento das contas a receber com cobrança no Asaas, pelos canais da
        cobrança. A régua para sozinha quando o pagamento chega ou quando o cliente responde, respeita as
        regras da cobrança acima (silêncio, dias e limite por semana) e não manda nada a quem pediu para sair.
      </CardDescricao>
      {reguas.length === 0 ? (
        <div className="grid gap-2">
          <p className="text-texto-2">A empresa ainda não tem régua de cobrança.</p>
          {podeConfigurar && (
            <Button className="justify-self-start" onClick={() => void criarPadrao()}>
              Criar a régua padrão
            </Button>
          )}
        </div>
      ) : (
        <ul className="grid gap-2">
          {avisoDaPadrao(reguas) && (
            <li role="alert" className="rounded-md border border-perigo p-3 text-sm text-perigo">
              {avisoDaPadrao(reguas)}
            </li>
          )}
          {reguas.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 rounded-md border border-linha p-3">
              <div className="grid flex-1 gap-0.5">
                <span className="font-medium">
                  {r.nome}
                  {r.padrao ? " (padrão)" : ""}
                </span>
                <span className="text-sm text-texto-2">
                  {r.ativa ? "Ligada" : "Desligada"}, às {r.horaDoEnvio} ({nomeDoFuso(fuso)}):{" "}
                  {r.passos.map((p) => nomeDoDiaDoPasso(p.dias).toLowerCase()).join(", ")}
                  {r.contratos > 0
                    ? `. Em ${r.contratos} ${r.contratos === 1 ? "contrato" : "contratos"}.`
                    : "."}
                </span>
              </div>
              {podeConfigurar && (
                <Button size="pequeno" variant="contorno" onClick={() => setAberta(r)}>
                  Editar
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {podeConfigurar && reguas.length > 0 && (
        <Button
          size="pequeno"
          variant="contorno"
          className="justify-self-start"
          onClick={() => setAberta("nova")}
        >
          <Plus />
          Régua
        </Button>
      )}
    </Card>
  );
}

const NOMES_DA_SITUACAO: Record<ReguaDoLancamento["situacao"], string> = {
  sem_regua: "Fora da régua",
  na_regua: "Na régua",
  parada: "Parada",
  terminou: "Todos os lembretes saíram",
};

/** Na ficha da conta a receber: em que passo a régua está, o que saiu, parar e retomar. */
export function ReguaDaConta({
  lancamentoId,
  podeEditar,
  avisar,
}: {
  lancamentoId: string;
  podeEditar: boolean;
  avisar: (m: Mensagem) => void;
}) {
  const [regua, setRegua] = useState<ReguaDoLancamento | null>(null);
  useEffect(() => {
    void pedir<{ regua: ReguaDoLancamento }>("GET", `/financeiro/lancamentos/${lancamentoId}/regua`).then(
      (r) => setRegua(r.dados?.regua ?? null),
    );
  }, [lancamentoId]);
  if (!regua?.regua) return null;

  async function mudar(acao: "parar" | "retomar") {
    const r = await pedir<{ regua: ReguaDoLancamento }>(
      "POST",
      `/financeiro/lancamentos/${lancamentoId}/regua`,
      {
        acao,
      },
    );
    if (r.ok && r.dados) {
      setRegua(r.dados.regua);
      avisar({
        tipo: "ok",
        texto: acao === "parar" ? "Régua parada nesta conta." : "Régua retomada nesta conta.",
      });
    } else avisar({ tipo: "erro", texto: r.mensagem ?? "Não deu para mudar a régua." });
  }

  const agora = Date.now();
  return (
    <section aria-label="Régua de cobrança" className="grid gap-2 rounded-md border border-linha p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex-1 text-sm font-semibold">
          Régua de cobrança: {regua.regua.nome} ({NOMES_DA_SITUACAO[regua.situacao]})
        </h3>
        {podeEditar && regua.situacao === "na_regua" && (
          <Button size="pequeno" variant="contorno" onClick={() => void mudar("parar")}>
            Parar a régua
          </Button>
        )}
        {podeEditar && regua.situacao === "parada" && (
          <Button size="pequeno" variant="contorno" onClick={() => void mudar("retomar")}>
            Retomar a régua
          </Button>
        )}
      </div>
      {regua.motivo && <p className="text-sm text-texto-2">Motivo: {regua.motivo}.</p>}
      {regua.passos.length > 0 && (
        <ol className="grid gap-1 text-sm">
          {regua.passos.map((p) => (
            <li key={p.dias} className="flex flex-wrap gap-2">
              <span className="font-medium">{nomeDoDiaDoPasso(p.dias)}</span>
              <span className="text-texto-2">
                {p.enviadoEm
                  ? `enviado em ${quando(p.enviadoEm)}`
                  : p.pulado
                    ? "ficou de fora"
                    : new Date(p.em).getTime() > agora
                      ? `sai em ${quando(p.em)}`
                      : "não saiu"}
                {p.canais?.length ? ` (${nomesDosCanais(p.canais)})` : ""}
              </span>
              {p.deFora && <span className="basis-full text-xs text-texto-2">Não foi por: {p.deFora}.</span>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
