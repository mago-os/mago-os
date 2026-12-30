/**
 * "O que sabemos" na tela do contato (M12-04, decisão 0123): o cartão curto, a ficha viva, o que está faltando e os
 * fatos que valem, cada um com de onde veio. Quem pode editar o contato corrige, acrescenta e apaga fatos: o fato da
 * equipe vale mais que o que a IA tirou das conversas.
 */
import type { FatoNaFicha, FichaDoContato as Ficha } from "@mago-os/contratos";
import { Pencil, Plus, Trash2, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { SugerirCorrecao } from "@/componentes/SugerirCorrecao";
import { Button } from "@/componentes/ui/button";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

const QUEM: Record<FatoNaFicha["ditoPor"], string> = {
  contato: "o contato",
  pessoa: "a equipe",
  agente: "um agente",
  registro: "o registro do negócio",
};

const LINK: Record<FatoNaFicha["provas"][number]["tipo"], (id: string) => string> = {
  conversa: (id) => `/conversas/${id}`,
  chamado: (id) => `/atendimento/chamados/${id}`,
  negocio: (id) => `/vendas/${id}`,
};
const ORIGEM: Record<FatoNaFicha["provas"][number]["tipo"], string> = {
  conversa: "conversa",
  chamado: "chamado",
  negocio: "negócio",
};

const dia = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR");

/** Um fato, com de onde veio. Com `contato` (na tela Memória), mostra de quem é. */
export function Fato({
  f,
  contato,
  podeEditar,
  aoMudar,
}: {
  f: FatoNaFicha;
  contato?: { id: string; nome: string };
  podeEditar: boolean;
  aoMudar: (metodo: "POST" | "DELETE", fatoId: string, texto?: string) => Promise<void>;
}) {
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState(f.texto);
  const ultima = f.provas[0];
  return (
    <li className="grid gap-1 rounded-md border border-linha p-3 text-sm">
      {contato && (
        <a className="w-fit font-medium underline" href={`/contatos/${contato.id}`}>
          {contato.nome}
        </a>
      )}
      {editando ? (
        <form
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void aoMudar("POST", f.id, texto).then(() => setEditando(false));
          }}
        >
          <label htmlFor={`fato-${f.id}`} className="text-xs text-texto-2">
            Corrigir o fato
          </label>
          <input
            id={`fato-${f.id}`}
            value={texto}
            maxLength={300}
            onChange={(e) => setTexto(e.target.value)}
            className="rounded-md border border-linha bg-transparent px-2 py-1"
          />
          <div className="flex gap-2">
            <Button type="submit" size="pequeno">
              Salvar correção
            </Button>
            <Button type="button" size="pequeno" variant="fantasma" onClick={() => setEditando(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex items-start justify-between gap-2">
          <p className="break-words">
            {f.tipo === "compromisso" && <strong>Compromisso: </strong>}
            {f.texto}
            {f.prazo && <span className="text-texto-2"> (prazo {dia(f.prazo)})</span>}
          </p>
          {podeEditar && (
            <div className="flex shrink-0 gap-1">
              <Button
                size="icone"
                variant="fantasma"
                aria-label={`Corrigir: ${f.texto}`}
                onClick={() => setEditando(true)}
              >
                <Pencil className="size-4" />
              </Button>
              <Button
                size="icone"
                variant="fantasma"
                aria-label={`Apagar: ${f.texto}`}
                onClick={() => {
                  if (window.confirm("Apagar este fato? Os agentes deixam de usar."))
                    void aoMudar("DELETE", f.id);
                }}
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          )}
        </div>
      )}
      <p className="text-xs text-texto-2">
        {f.corrigidoEm
          ? `Da equipe, em ${new Date(f.corrigidoEm).toLocaleDateString("pt-BR")}`
          : `Disse ${QUEM[f.ditoPor]}${f.naoVerificado ? " (não verificado)" : ""}`}
        {f.vezes > 1 ? `, ${f.vezes} vezes` : ""}
        {`, vale desde ${dia(f.validoDesde)}`}
        {f.validoAte ? ` até ${dia(f.validoAte)}` : ""}
        {ultima?.id && (
          <>
            {", "}
            <a href={LINK[ultima.tipo](ultima.id)} className="underline">
              ver a {ORIGEM[ultima.tipo]}
            </a>
          </>
        )}
      </p>
      {ultima && <p className="break-words text-xs text-texto-2 italic">"{ultima.citacao}"</p>}
    </li>
  );
}

export function FichaDoContato({ contatoId }: { contatoId: string }) {
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [novo, setNovo] = useState("");
  const [compromisso, setCompromisso] = useState(false);
  const alvo = encodeURIComponent(contatoId);
  const carregar = useCallback(() => {
    void pedir<{ ficha: Ficha }>("GET", `/contatos/${alvo}/ficha`).then((r) => {
      if (r.ok && r.dados) setFicha(r.dados.ficha);
    });
  }, [alvo]);
  useEffect(carregar, [carregar]);

  const mudar = async (metodo: "POST" | "DELETE", fatoId: string, texto?: string) => {
    setErro(null);
    const r = await pedir<{ ficha: Ficha }>(
      metodo,
      `/contatos/${alvo}/fatos/${encodeURIComponent(fatoId)}`,
      texto !== undefined ? { texto } : undefined,
    );
    if (r.ok && r.dados) setFicha(r.dados.ficha);
    else setErro(r.mensagem ?? "Não deu certo. Tente de novo.");
  };

  if (!ficha) return null;
  const vazio = ficha.fatos.length === 0 && ficha.historico.length === 0;
  if (vazio && !ficha.podeEditar) return null;
  return (
    <section className="grid gap-2" aria-label="O que sabemos">
      <h2 className="text-lg font-semibold">O que sabemos</h2>
      <p className="text-sm text-texto-2">
        O que os agentes aprenderam nas conversas, nos chamados e nos negócios com este contato. O cartão vai
        para os agentes antes de cada resposta.
      </p>
      {erro && <Aviso tipo="erro" texto={erro} />}
      {ficha.cartao && (
        <Card className="gap-2">
          <CardTitulo>Cartão</CardTitulo>
          <p className="whitespace-pre-wrap break-words text-sm">{ficha.cartao}</p>
          {ficha.ficha && (
            <details>
              <summary className="cursor-pointer text-sm text-texto-2">Ficha completa</summary>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm">{ficha.ficha}</p>
            </details>
          )}
          <CardDescricao>
            {ficha.semIa ? "Montada sem IA" : "Feita pela IA"}
            {ficha.feitaEm ? `, em ${new Date(ficha.feitaEm).toLocaleString("pt-BR")}` : ""}
          </CardDescricao>
        </Card>
      )}
      {ficha.faltando.length > 0 && (
        <Card className="gap-2" role="region" aria-label="O que está faltando">
          <CardTitulo className="flex items-center gap-2">
            <TriangleAlert className="size-4" /> O que está faltando
          </CardTitulo>
          <ul className="grid gap-1 text-sm">
            {ficha.faltando.map((p) => (
              <li key={`${p.tipo}-${p.fatoId ?? p.texto}`} className="grid gap-1 break-words">
                {p.texto}
                {p.tipo === "contradicao" && ficha.podeEditar && (
                  <SugerirCorrecao contatoId={alvo} ponto={p.texto} fatoId={p.fatoId} aoMudar={setFicha} />
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {ficha.fatos.length === 0 ? (
        <p className="text-sm text-texto-2">Nenhum fato registrado ainda.</p>
      ) : (
        <ul className="grid gap-2">
          {ficha.fatos.map((f) => (
            <Fato key={f.id} f={f} podeEditar={ficha.podeEditar} aoMudar={mudar} />
          ))}
        </ul>
      )}
      {ficha.podeEditar && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (novo.trim().length < 3) return;
            setErro(null);
            void pedir<{ ficha: Ficha }>("POST", `/contatos/${alvo}/fatos`, {
              texto: novo.trim(),
              tipo: compromisso ? "compromisso" : "fato",
            }).then((r) => {
              if (r.ok && r.dados) {
                setFicha(r.dados.ficha);
                setNovo("");
                setCompromisso(false);
              } else setErro(r.mensagem ?? "Não deu certo. Tente de novo.");
            });
          }}
        >
          <div className="grid min-w-60 flex-1 gap-1">
            <label htmlFor="fato-novo" className="text-sm font-medium">
              Acrescentar um fato
            </label>
            <input
              id="fato-novo"
              value={novo}
              maxLength={300}
              placeholder="Ex.: prefere falar por e-mail"
              onChange={(e) => setNovo(e.target.value)}
              className="rounded-md border border-linha bg-transparent px-2 py-1.5 text-sm"
            />
          </div>
          <label className="flex items-center gap-1 text-sm">
            <input type="checkbox" checked={compromisso} onChange={(e) => setCompromisso(e.target.checked)} />
            É um compromisso nosso
          </label>
          <Button type="submit" size="pequeno">
            <Plus className="size-4" /> Guardar fato
          </Button>
        </form>
      )}
      {ficha.historico.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm text-texto-2">
            Linha do tempo ({ficha.historico.length} fatos que mudaram ou se encerraram)
          </summary>
          <ul className="mt-2 grid gap-2">
            {ficha.historico.map((f) => (
              <Fato key={f.id} f={f} podeEditar={false} aoMudar={mudar} />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
