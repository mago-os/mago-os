/**
 * O histórico do contato na ficha (M8-01, ajuste de 13/12/2026, decisão 0101): tudo o que aconteceu com o contato numa
 * linha do tempo só, do mais novo ao mais antigo, com quem fez cada coisa e o link para o detalhe. Cada grupo segue a
 * permissão de quem olha (a API já filtra). Os filtros trocam o grupo; "Carregar mais" traz os mais antigos.
 */
import {
  type GrupoDoHistorico,
  type HistoricoDoContato as Historico,
  type ItemDoHistorico,
  NOMES_DOS_GRUPOS_DO_HISTORICO,
} from "@mago-os/contratos";
import {
  Bot,
  Building2,
  CalendarDays,
  CircleDollarSign,
  LifeBuoy,
  ListTodo,
  MessageCircle,
  ShoppingBag,
  User,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { cn } from "@/lib/utils";
import { pedir } from "@/tarefas";

const FILTROS: (GrupoDoHistorico | "tudo")[] = [
  "tudo",
  "conversas",
  "vendas",
  "financeiro",
  "tarefas",
  "atendimento",
  "agenda",
];

const ICONES: Record<GrupoDoHistorico, typeof MessageCircle> = {
  conversas: MessageCircle,
  vendas: ShoppingBag,
  financeiro: CircleDollarSign,
  tarefas: ListTodo,
  atendimento: LifeBuoy,
  agenda: CalendarDays,
};

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

function linkDo(item: ItemDoHistorico): string | null {
  const l = item.link;
  if (!l) return null;
  switch (l.tipo) {
    case "conversa":
      return `/conversas/${l.id}`;
    case "negocio":
      return `/vendas/${l.id}`;
    case "conta_a_receber":
      return `/financeiro/a-receber?id=${l.id}`;
    case "conta_a_pagar":
      return `/financeiro/a-pagar?id=${l.id}`;
    case "contrato":
      return `/financeiro/contratos?id=${l.id}`;
    case "tarefa":
      return `/tarefas/${l.id}`;
    // A tela dos chamados chega no M11-03; até lá, o item aparece sem link.
    case "chamado":
      return null;
    case "evento":
      return `/agenda/${l.id}`;
  }
}

function Quem({ quem }: { quem: ItemDoHistorico["quem"] }) {
  if (!quem) return null;
  const Icone = quem.tipo === "agente" ? Bot : quem.tipo === "sistema" ? Building2 : User;
  const papel =
    quem.tipo === "contato"
      ? "Contato"
      : quem.tipo === "agente"
        ? "Agente"
        : quem.tipo === "pessoa"
          ? "Equipe"
          : "";
  return (
    <span className="inline-flex items-center gap-1">
      <Icone className="size-3" aria-hidden />
      {papel ? `${papel}: ${quem.nome}` : quem.nome}
    </span>
  );
}

export function HistoricoDoContato({ contatoId }: { contatoId: string }) {
  const [grupo, setGrupo] = useState<GrupoDoHistorico | "tudo">("tudo");
  const [itens, setItens] = useState<ItemDoHistorico[] | null>(null);
  const [antes, setAntes] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState(false);

  const carregar = useCallback(
    async (deAntes: string | null) => {
      setCarregando(true);
      const q = new URLSearchParams();
      if (grupo !== "tudo") q.set("grupo", grupo);
      if (deAntes) q.set("antes", deAntes);
      const r = await pedir<Historico>("GET", `/contatos/${contatoId}/historico?${q}`);
      setCarregando(false);
      if (!r.ok || !r.dados) {
        setErro(true);
        return;
      }
      const pagina = r.dados;
      setErro(false);
      setItens((velhos) => (deAntes ? [...(velhos ?? []), ...pagina.itens] : pagina.itens));
      setAntes(pagina.antes);
    },
    [contatoId, grupo],
  );

  useEffect(() => {
    setItens(null);
    void carregar(null);
  }, [carregar]);

  return (
    <section className="grid gap-2" aria-label="Histórico do contato">
      <h2 className="text-lg font-semibold">Histórico</h2>
      <fieldset className="flex flex-wrap gap-1" aria-label="Filtrar o histórico">
        {FILTROS.map((f) => (
          <Button
            key={f}
            type="button"
            size="pequeno"
            variant={grupo === f ? "principal" : "contorno"}
            aria-pressed={grupo === f}
            onClick={() => setGrupo(f)}
          >
            {f === "tudo" ? "Tudo" : NOMES_DOS_GRUPOS_DO_HISTORICO[f]}
          </Button>
        ))}
      </fieldset>
      {erro && <p className="text-sm text-texto-2">Não deu para carregar o histórico. Tente de novo.</p>}
      {itens === null && !erro && <p className="text-sm text-texto-2">Carregando...</p>}
      {itens?.length === 0 && <p className="text-sm text-texto-2">Nada por aqui ainda.</p>}
      {itens && itens.length > 0 && (
        <ol className="grid gap-1">
          {itens.map((item) => {
            const Icone = ICONES[item.grupo];
            const href = linkDo(item);
            const conteudo = (
              <>
                <Icone className="mt-0.5 size-4 shrink-0 text-texto-2" aria-hidden />
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="break-words font-medium">{item.titulo}</span>
                  {item.detalhe && <span className="break-words text-texto-2">{item.detalhe}</span>}
                  <span className="flex flex-wrap gap-x-3 text-xs text-texto-2">
                    <span>{quando(item.quando)}</span>
                    <Quem quem={item.quem} />
                  </span>
                </span>
              </>
            );
            const classe = "flex items-start gap-2 rounded-lg border border-linha bg-cartao p-3 text-sm";
            return (
              <li key={item.id}>
                {href ? (
                  <a href={href} className={cn(classe, "hover:bg-suave")}>
                    {conteudo}
                  </a>
                ) : (
                  <div className={classe}>{conteudo}</div>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {antes && (
        <Button
          type="button"
          variant="contorno"
          className="justify-self-start"
          disabled={carregando}
          onClick={() => void carregar(antes)}
        >
          {carregando ? "Carregando..." : "Carregar mais"}
        </Button>
      )}
    </section>
  );
}
