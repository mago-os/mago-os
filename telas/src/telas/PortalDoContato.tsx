/**
 * O acesso do contato ao portal, na ficha (M11-07, decisão 0110): se tem acesso e desde quando, o último acesso, e
 * (para quem edita o contato) convidar ou mandar o convite de novo, o "vê tudo da organização" e tirar o acesso. Só
 * para contato do tipo pessoa. A API confere o alcance de novo.
 */
import type { AcessoAoPortal, AcessoDoContatoAoPortal } from "@mago-os/contratos";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

const NOMES_DA_ORIGEM: Record<AcessoAoPortal["origem"], string> = {
  convite: "convidado pela equipe",
  chamado: "pelo chamado",
  projeto: "pelo projeto",
};

const data = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

export function PortalDoContato({ contatoId, podeEditar }: { contatoId: string; podeEditar: boolean }) {
  const [dados, setDados] = useState<AcessoDoContatoAoPortal | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    const r = await pedir<AcessoDoContatoAoPortal>("GET", `/contatos/${contatoId}/portal`);
    setDados(r.ok ? (r.dados ?? null) : null);
  }, [contatoId]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function agir(caminho: string, corpo: unknown, ok: string) {
    setOcupado(true);
    const r = await pedir<AcessoDoContatoAoPortal>("POST", `/contatos/${contatoId}/portal${caminho}`, corpo);
    setOcupado(false);
    setMensagem(r.ok ? { tipo: "ok", texto: ok } : { tipo: "erro", texto: r.mensagem ?? "" });
    void carregar();
  }

  if (!dados) return null;
  const { acesso, portalLigado, email } = dados;
  // Sem o portal no ar e sem acesso, não há nada a mostrar além do aviso para quem edita.
  if (!acesso && !portalLigado && !podeEditar) return null;
  const ativo = acesso?.situacao === "ativo";

  return (
    <Card className="gap-3">
      <CardTitulo>Portal do cliente</CardTitulo>
      {acesso ? (
        <dl className="grid gap-1 text-sm">
          <div className="flex flex-wrap gap-2">
            <dt className="text-texto-2">Acesso:</dt>
            <dd>
              {ativo
                ? `ativo desde ${data(acesso.criadoEm)}, ${NOMES_DA_ORIGEM[acesso.origem]}`
                : `tirado em ${data(acesso.tiradoEm ?? acesso.criadoEm)}`}
            </dd>
          </div>
          {acesso.convidadoEm && (
            <div className="flex flex-wrap gap-2">
              <dt className="text-texto-2">Último convite:</dt>
              <dd>{data(acesso.convidadoEm)}</dd>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <dt className="text-texto-2">Último acesso:</dt>
            <dd>{acesso.ultimoAcessoEm ? data(acesso.ultimoAcessoEm) : "ainda não entrou"}</dd>
          </div>
        </dl>
      ) : (
        <CardDescricao>Este contato ainda não tem acesso ao portal.</CardDescricao>
      )}
      {!portalLigado && (
        <CardDescricao>
          O portal está desligado.{" "}
          <a href="/atendimento/configuracoes" className="underline">
            Ligue em Atendimento › Configurações
          </a>{" "}
          para convidar.
        </CardDescricao>
      )}
      {mensagem && <Aviso {...mensagem} />}
      {podeEditar && ativo && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={acesso.veTudoDaOrganizacao}
            disabled={ocupado}
            onChange={(e) =>
              void agir(
                "",
                { veTudoDaOrganizacao: e.target.checked },
                e.target.checked
                  ? "Agora o contato vê também o que é das organizações dele."
                  : "Agora o contato vê só o que é dele.",
              )
            }
          />
          <span>
            Vê tudo da organização
            <span className="block text-texto-2">
              Além do que é dele, vê o que é das organizações em que está na ficha.
            </span>
          </span>
        </label>
      )}
      {podeEditar && portalLigado && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="pequeno"
            variant={ativo ? "contorno" : "principal"}
            disabled={ocupado || !email}
            onClick={() => void agir("/convidar", {}, `Convite mandado para ${email}.`)}
          >
            {ativo ? "Mandar o convite de novo" : "Convidar para o portal"}
          </Button>
          {ativo && (
            <Button
              size="pequeno"
              variant="fantasma"
              disabled={ocupado}
              onClick={() => {
                if (
                  confirm(
                    "Tirar o acesso deste contato ao portal? A sessão dele cai na hora em todos os aparelhos.",
                  )
                )
                  void agir("/tirar", undefined, "Acesso tirado. O contato saiu do portal.");
              }}
            >
              Tirar o acesso
            </Button>
          )}
          {!email && <span className="text-sm text-texto-2">Ponha um e-mail na ficha para convidar.</span>}
        </div>
      )}
    </Card>
  );
}
