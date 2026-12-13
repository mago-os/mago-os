/**
 * A cobrança de um lançamento a receber (M10-05, decisão 0088), na ficha do lançamento: gerar no Asaas (boleto, Pix,
 * cartão ou o cliente escolhe), copiar o link, a segunda via com o vencimento novo e cancelar, mais as antigas. A
 * situação vem dos avisos do Asaas. Gerar e cancelar pedem o segundo fator (o servidor confere). Enviar ao contato:
 * a mensagem com o link sai pela conversa dele (WhatsApp ou chat do site), por e-mail ou pelos dois (ajuste de
 * 12/12/2026, com os canais da cobrança da conta já marcados), e a cobrança guarda que foi mandada.
 */
import {
  type CanalDaCobranca,
  COBRANCA_EM_ANDAMENTO,
  type Cobranca,
  dinheiroParaMostrar,
  type EmailAoContato,
  FORMAS_DE_PAGAMENTO,
  type FormaDePagamento,
  type Lancamento,
  NOMES_DOS_EMAILS_AO_CONTATO,
  type ResumoDaConversa,
  type SituacaoDeCobranca,
} from "@mago-os/contratos";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { pedir } from "@/tarefas";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

export const NOMES_DAS_FORMAS: Record<FormaDePagamento, string> = {
  boleto: "Boleto",
  pix: "Pix",
  cartao: "Cartão de crédito",
  o_cliente_escolhe: "O cliente escolhe",
};
export const NOMES_DAS_SITUACOES_DA_COBRANCA: Record<SituacaoDeCobranca, string> = {
  gerada: "Gerada",
  vista: "Vista pelo cliente",
  vencida: "Vencida",
  confirmada: "Confirmada",
  paga: "Paga",
  em_analise: "Em análise no Asaas",
  estornada: "Estornada",
  cancelada: "Cancelada",
};

const dia = (iso: string) => iso.split("-").reverse().join("/");
const hoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const PODE_MEXER: readonly SituacaoDeCobranca[] = ["gerada", "vista", "vencida"];

export function CobrancaDoLancamento({
  l,
  podeEditar,
  avisar,
  aoMandarEmail,
}: {
  l: Lancamento;
  podeEditar: boolean;
  avisar: (m: Mensagem) => void;
  /** O e-mail da cobrança entrou na fila: a lista de "E-mails ao cliente" carrega de novo. */
  aoMandarEmail?: () => void;
}) {
  const [cobrancas, setCobrancas] = useState<Cobranca[] | null>(null);
  // Os canais da cobrança da conta e se o contato tem e-mail (ajuste da M10-05): o envio já vem com eles marcados.
  const [canais, setCanais] = useState<CanalDaCobranca[]>([]);
  const [contatoTemEmail, setContatoTemEmail] = useState(false);
  const [acao, setAcao] = useState<"gerar" | "segunda" | "enviar" | null>(null);
  const [conversas, setConversas] = useState<ResumoDaConversa[] | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const andando = useRef(false);

  const carregar = useCallback(async () => {
    const r = await pedir<{ cobrancas: Cobranca[]; canais: CanalDaCobranca[]; contatoTemEmail: boolean }>(
      "GET",
      `/financeiro/lancamentos/${l.id}/cobrancas`,
    );
    if (r.ok && r.dados) {
      setCobrancas(r.dados.cobrancas);
      setCanais(r.dados.canais ?? []);
      setContatoTemEmail(r.dados.contatoTemEmail ?? false);
    }
  }, [l.id]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  if (!cobrancas) return null;
  const atual = cobrancas.find((c) => COBRANCA_EM_ANDAMENTO.includes(c.situacao)) ?? null;
  const antigas = cobrancas.filter((c) => c !== atual);
  const aberto = l.situacao === "em_aberto" || l.situacao === "atrasado";
  if (!atual && antigas.length === 0 && !(podeEditar && aberto)) return null;

  async function enviar(caminho: string, corpo: unknown, sucesso: string) {
    setOcupado(true);
    const r = await pedir<{ cobranca: Cobranca }>("POST", caminho, corpo);
    setOcupado(false);
    if (!r.ok || !r.dados) {
      avisar({ tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." });
      return;
    }
    avisar({ tipo: "ok", texto: sucesso });
    setAcao(null);
    await carregar();
  }

  async function abrirEnvio() {
    setAcao("enviar");
    setConversas(null);
    if (!l.contatoId) return setConversas([]);
    const r = await pedir<{ conversas: ResumoDaConversa[] }>("GET", `/contatos/${l.contatoId}/conversas`);
    setConversas(r.ok && r.dados ? r.dados.conversas.filter((c) => c.conversa.situacao !== "resolvida") : []);
  }

  /** Manda pela conversa, por e-mail ou pelos dois (ajuste da M10-05); um aviso só, com o que saiu e o que não. */
  async function mandar(
    cobranca: Cobranca,
    por: { conversaId: string | null; email: boolean },
    texto: string,
  ) {
    // Um envio por vez: o segundo clique antes de a tela travar o botão não manda de novo.
    if (andando.current) return;
    andando.current = true;
    setOcupado(true);
    const foi: string[] = [];
    let erro: string | null = null;
    if (por.conversaId) {
      const m = await pedir<{ mensagemId: string }>(
        "POST",
        `/conversas-com-contatos/${por.conversaId}/mensagens`,
        { texto },
      );
      const marcada =
        m.ok && m.dados
          ? await pedir("POST", `/financeiro/cobrancas/${cobranca.id}/enviada`, {
              conversaId: por.conversaId,
              mensagemId: m.dados.mensagemId,
            })
          : m;
      if (marcada.ok) foi.push("pela conversa");
      else erro = `Pela conversa: ${marcada.mensagem ?? "a mensagem não saiu. Tente de novo."}`;
    }
    if (por.email) {
      const e = await pedir("POST", `/financeiro/cobrancas/${cobranca.id}/email`, { texto });
      if (e.ok) {
        foi.push("por e-mail (sai em até um minuto)");
        aoMandarEmail?.();
      } else erro = `${erro ? `${erro} ` : ""}Por e-mail: ${e.mensagem ?? "não saiu. Tente de novo."}`;
    }
    setOcupado(false);
    andando.current = false;
    if (erro)
      avisar({
        tipo: "erro",
        texto: foi.length ? `Cobrança enviada ${foi.join(" e ")}. ${erro}` : erro,
      });
    else avisar({ tipo: "ok", texto: `Cobrança enviada ao contato ${foi.join(" e ")}.` });
    // Nada saiu: o formulário fica aberto, com o texto, para tentar de novo.
    if (!foi.length) return;
    setAcao(null);
    await carregar();
  }

  async function copiar(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      avisar({ tipo: "ok", texto: "Link copiado." });
    } catch {
      avisar({ tipo: "erro", texto: "Não consegui copiar. Abra o link e copie do navegador." });
    }
  }

  return (
    <section className="grid gap-2" aria-label="Cobrança">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">Cobrança</h3>
        {podeEditar && aberto && !atual && (
          <Button className="ml-auto" variant="contorno" disabled={ocupado} onClick={() => setAcao("gerar")}>
            Gerar cobrança
          </Button>
        )}
      </div>
      {atual && (
        <div className="grid gap-2 rounded-md border border-linha p-3 text-sm">
          <p>
            <span className="font-medium">{NOMES_DAS_SITUACOES_DA_COBRANCA[atual.situacao]}</span> ·{" "}
            {NOMES_DAS_FORMAS[atual.forma]} · {dinheiroParaMostrar(atual.valorCentavos, atual.moeda)} · vence
            em {dia(atual.vencimento)}
            {atual.pagaEm ? ` · paga em ${dia(atual.pagaEm)}` : ""}
            {atual.enviadaEm ? ` · enviada ao contato em ${dia(atual.enviadaEm.slice(0, 10))}` : ""}
          </p>
          <div className="flex flex-wrap gap-2">
            {atual.link && (
              <>
                <Button variant="contorno" onClick={() => void copiar(atual.link as string)}>
                  Copiar link de pagamento
                </Button>
                <a
                  className="inline-flex h-11 items-center px-2 font-medium text-tinta underline"
                  href={atual.link}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  Abrir no Asaas
                </a>
              </>
            )}
            {atual.boleto && (
              <a
                className="inline-flex h-11 items-center px-2 font-medium text-tinta underline"
                href={atual.boleto}
                target="_blank"
                rel="noreferrer noopener"
              >
                Boleto em PDF
              </a>
            )}
            {podeEditar && PODE_MEXER.includes(atual.situacao) && (
              <>
                {atual.link && (
                  <Button variant="contorno" disabled={ocupado} onClick={() => void abrirEnvio()}>
                    Enviar ao contato
                  </Button>
                )}
                <Button variant="contorno" disabled={ocupado} onClick={() => setAcao("segunda")}>
                  Segunda via
                </Button>
                <Button
                  variant="contorno"
                  disabled={ocupado}
                  onClick={() => {
                    if (window.confirm("Cancelar esta cobrança no Asaas? O link deixa de funcionar."))
                      void enviar(`/financeiro/cobrancas/${atual.id}/cancelar`, {}, "Cobrança cancelada.");
                  }}
                >
                  Cancelar cobrança
                </Button>
              </>
            )}
          </div>
        </div>
      )}
      {acao === "gerar" && (
        <form
          className="grid gap-3 rounded-md border border-linha p-3 md:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const vencimento = String(f.get("vencimento") ?? "");
            void enviar(
              `/financeiro/lancamentos/${l.id}/cobrancas`,
              { forma: String(f.get("forma")), ...(vencimento ? { vencimento } : {}) },
              "Cobrança gerada no Asaas.",
            );
          }}
        >
          <label className="grid gap-1 text-sm font-medium" htmlFor="cobranca-forma">
            Forma de pagamento
            <select
              id="cobranca-forma"
              name="forma"
              className="h-11 rounded-md border border-linha bg-cartao px-3 text-base"
            >
              {FORMAS_DE_PAGAMENTO.map((f) => (
                <option key={f} value={f}>
                  {NOMES_DAS_FORMAS[f]}
                </option>
              ))}
            </select>
          </label>
          <Campo
            id="cobranca-vencimento"
            name="vencimento"
            rotulo="Vencimento"
            type="date"
            min={hoje()}
            defaultValue={[hoje(), l.vencimento].sort().at(-1)}
          />
          <div className="flex items-end justify-end gap-2">
            <Button type="button" variant="contorno" onClick={() => setAcao(null)}>
              Voltar
            </Button>
            <Button type="submit" disabled={ocupado}>
              Gerar
            </Button>
          </div>
        </form>
      )}
      {acao === "segunda" && atual && (
        <form
          className="grid gap-3 rounded-md border border-linha p-3 md:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void enviar(
              `/financeiro/cobrancas/${atual.id}/segunda-via`,
              { vencimento: String(f.get("vencimento")) },
              "Segunda via gerada. A anterior foi cancelada no Asaas.",
            );
          }}
        >
          <Campo
            id="segunda-via-vencimento"
            name="vencimento"
            rotulo="Novo vencimento"
            type="date"
            min={hoje()}
            defaultValue={hoje()}
            required
          />
          <div className="flex items-end justify-end gap-2 md:col-span-2">
            <Button type="button" variant="contorno" onClick={() => setAcao(null)}>
              Voltar
            </Button>
            <Button type="submit" disabled={ocupado}>
              Gerar segunda via
            </Button>
          </div>
        </form>
      )}
      {acao === "enviar" && atual?.link && conversas && conversas.length === 0 && !contatoTemEmail && (
        <div className="grid gap-2 rounded-md border border-linha p-3 text-sm">
          <p>
            {l.contatoNome ?? "O contato"} não tem conversa aberta no WhatsApp nem no chat do site, nem e-mail
            na ficha. Copie o link e mande por onde preferir.
          </p>
          <div className="flex justify-end">
            <Button type="button" variant="contorno" onClick={() => setAcao(null)}>
              Voltar
            </Button>
          </div>
        </div>
      )}
      {acao === "enviar" && atual?.link && conversas && (conversas.length > 0 || contatoTemEmail) && (
        <FormularioDeEnvio
          atual={atual}
          l={l}
          conversas={conversas}
          canais={canais}
          contatoTemEmail={contatoTemEmail}
          ocupado={ocupado}
          avisar={avisar}
          aoMandar={(por, texto) => void mandar(atual, por, texto)}
          aoVoltar={() => setAcao(null)}
        />
      )}
      {antigas.length > 0 && (
        <ul className="grid gap-1 text-sm text-texto-2">
          {antigas.map((c) => (
            <li key={c.id}>
              {NOMES_DAS_SITUACOES_DA_COBRANCA[c.situacao]} · {NOMES_DAS_FORMAS[c.forma]} · vencia em{" "}
              {dia(c.vencimento)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * O envio da cobrança ao contato (ajuste da M10-05): por onde (a conversa, o e-mail ou os dois), já com os canais da
 * cobrança da conta marcados entre os que servem, a conversa e o texto com o link. O e-mail leva o mesmo texto, com o
 * assunto fixo.
 */
function FormularioDeEnvio({
  atual,
  l,
  conversas,
  canais,
  contatoTemEmail,
  ocupado,
  avisar,
  aoMandar,
  aoVoltar,
}: {
  atual: Cobranca;
  l: Lancamento;
  conversas: ResumoDaConversa[];
  canais: CanalDaCobranca[];
  contatoTemEmail: boolean;
  ocupado: boolean;
  avisar: (m: Mensagem) => void;
  aoMandar: (por: { conversaId: string | null; email: boolean }, texto: string) => void;
  aoVoltar: () => void;
}) {
  const temConversa = conversas.length > 0;
  const marcados = {
    conversa: temConversa && canais.includes("whatsapp"),
    email: contatoTemEmail && canais.includes("email"),
  };
  // Nenhum dos canais da cobrança serve: marca o que serve.
  if (!marcados.conversa && !marcados.email) {
    if (temConversa) marcados.conversa = true;
    else marcados.email = true;
  }
  const [porConversa, setPorConversa] = useState(marcados.conversa);
  const [porEmail, setPorEmail] = useState(marcados.email);
  return (
    <form
      className="grid gap-3 rounded-md border border-linha p-3"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const texto = String(f.get("texto") ?? "");
        if (!porConversa && !porEmail) {
          avisar({ tipo: "erro", texto: "Escolha por onde mandar." });
          return;
        }
        if (!texto.includes(atual.link as string)) {
          avisar({ tipo: "erro", texto: "Deixe o link de pagamento no texto." });
          return;
        }
        aoMandar({ conversaId: porConversa ? String(f.get("conversa")) : null, email: porEmail }, texto);
      }}
    >
      <fieldset className="grid gap-1 text-sm">
        <legend className="mb-1 font-medium">Por onde</legend>
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={porConversa}
            disabled={!temConversa}
            onChange={(e) => setPorConversa(e.target.checked)}
          />
          WhatsApp ou chat do site
          {!temConversa && <span className="text-texto-2">(sem conversa aberta)</span>}
        </label>
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={porEmail}
            disabled={!contatoTemEmail}
            onChange={(e) => setPorEmail(e.target.checked)}
          />
          E-mail
          {!contatoTemEmail && <span className="text-texto-2">(o contato não tem e-mail)</span>}
        </label>
      </fieldset>
      {porConversa && (
        <label className="grid gap-1 text-sm font-medium" htmlFor="envio-conversa">
          Conversa
          <select
            id="envio-conversa"
            name="conversa"
            className="h-11 rounded-md border border-linha bg-cartao px-3 text-base"
          >
            {conversas.map((c) => (
              <option key={c.conversa.id} value={c.conversa.id}>
                {c.conversa.canal.nome} · {c.conversa.identificador}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="grid gap-1 text-sm font-medium" htmlFor="envio-texto">
        Mensagem
        <textarea
          id="envio-texto"
          name="texto"
          rows={4}
          maxLength={4000}
          className="rounded-md border border-linha bg-cartao p-3 text-base"
          defaultValue={`Olá, ${(l.contatoNome ?? "").split(" ")[0]}! Segue o link para pagar ${l.descricao}, no valor de ${dinheiroParaMostrar(atual.valorCentavos, atual.moeda)}, com vencimento em ${dia(atual.vencimento)}: ${atual.link}`}
        />
      </label>
      {porEmail && (
        <p className="text-xs text-texto-2">
          O e-mail sai em nome da empresa, com o assunto "Cobrança de{" "}
          {dinheiroParaMostrar(atual.valorCentavos, atual.moeda)}, vence em {dia(atual.vencimento)}" e o botão
          de pagar.
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="contorno" onClick={aoVoltar}>
          Voltar
        </Button>
        <Button type="submit" disabled={ocupado}>
          Enviar
        </Button>
      </div>
    </form>
  );
}

const NOMES_DAS_SITUACOES_DO_EMAIL: Record<EmailAoContato["situacao"], string> = {
  pendente: "Na fila para sair",
  enviado: "Enviado",
  falhou: "Não saiu",
  sem_email: "Não saiu",
};

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

/**
 * Os e-mails ao cliente da conta (M10-13): venda fechada, fatura do período, lembrete da régua e a cobrança mandada
 * por uma pessoa, com a situação e o motivo.
 */
export function EmailsDoLancamento({ lancamentoId }: { lancamentoId: string }) {
  const [emails, setEmails] = useState<EmailAoContato[] | null>(null);
  useEffect(() => {
    void pedir<{ emails: EmailAoContato[] }>("GET", `/financeiro/lancamentos/${lancamentoId}/emails`).then(
      (r) => {
        if (r.ok && r.dados) setEmails(r.dados.emails);
      },
    );
  }, [lancamentoId]);
  if (!emails?.length) return null;
  return (
    <section className="grid gap-2" aria-label="E-mails ao cliente">
      <h3 className="font-semibold">E-mails ao cliente</h3>
      <ul className="grid gap-1 text-sm">
        {emails.map((e) => (
          <li key={e.id}>
            <span className="font-medium">{NOMES_DOS_EMAILS_AO_CONTATO[e.tipo]}</span>
            {" · "}
            {NOMES_DAS_SITUACOES_DO_EMAIL[e.situacao]}
            {e.para && <span className="text-texto-2"> · para {e.para}</span>}
            {e.enviadoEm && <span className="text-texto-2"> · {quando(e.enviadoEm)}</span>}
            {e.situacao !== "enviado" && e.motivo && <span className="text-texto-2"> · {e.motivo}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
