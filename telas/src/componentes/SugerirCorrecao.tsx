/**
 * "Sugerir correção" numa contradição da ficha (decisão 0138): o coordenador lê os fatos e sugere corrigir, apagar
 * ou manter cada um. Nada muda sem a pessoa: cada sugestão tem Aceitar (com o texto que dá para editar), Ignorar e
 * Apagar direto. Ao lado, "Escrever correção" (decisão 0151): a pessoa já diz o que está certo.
 */
import type { FichaDoContato, SugestaoDeCorrecao } from "@mago-os/contratos";
import { PencilLine, Sparkles } from "lucide-react";
import { useState } from "react";
import { EscreverCorrecao } from "@/componentes/EscreverCorrecao";
import { Button } from "@/componentes/ui/button";
import { pedir } from "@/tarefas";

type Item = SugestaoDeCorrecao["itens"][number];
type Estado = "aberta" | "editando" | "feita" | "mantida" | "ignorada";

const ROTULO: Record<Item["acao"], string> = {
  corrigir: "Corrigir",
  apagar: "Apagar",
  manter: "Manter",
};

export function SugerirCorrecao({
  contatoId,
  ponto,
  fatoId,
  aoMudar,
}: {
  contatoId: string;
  ponto: string;
  fatoId: string | null;
  /** A ficha nova depois de aceitar uma sugestão. */
  aoMudar?: (ficha: FichaDoContato) => void;
}) {
  const [escrevendo, setEscrevendo] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [sugestao, setSugestao] = useState<SugestaoDeCorrecao | null>(null);
  const [textos, setTextos] = useState<Record<string, string>>({});
  const [estados, setEstados] = useState<Record<string, Estado>>({});

  async function pedirSugestao() {
    setCarregando(true);
    setErro(null);
    const r = await pedir<SugestaoDeCorrecao>("POST", `/contatos/${contatoId}/ficha/sugestao`, {
      ponto,
      fatoId,
    });
    setCarregando(false);
    if (!r.ok || !r.dados) return setErro(r.mensagem ?? "Não deu certo. Tente de novo.");
    setSugestao(r.dados);
    setTextos(Object.fromEntries(r.dados.itens.map((i) => [i.fatoId, i.textoNovo ?? i.textoAtual])));
    setEstados({});
  }

  async function aplicar(item: Item, acao: "corrigir" | "apagar" | "manter", texto?: string) {
    setErro(null);
    const novo = (texto ?? "").trim();
    // Manter, ou editar sem mudar o texto: o fato fica como está e a sugestão sai da frente.
    if (acao === "manter" || (acao === "corrigir" && novo === item.textoAtual))
      return setEstados((e) => ({ ...e, [item.fatoId]: "mantida" }));
    const caminho = `/contatos/${contatoId}/fatos/${encodeURIComponent(item.fatoId)}`;
    const r =
      acao === "apagar"
        ? await pedir<{ ficha: FichaDoContato }>("DELETE", caminho)
        : await pedir<{ ficha: FichaDoContato }>("POST", caminho, { texto: novo });
    if (!r.ok) return setErro(r.mensagem ?? "Não deu certo. Tente de novo.");
    setEstados((e) => ({ ...e, [item.fatoId]: "feita" }));
    if (r.dados?.ficha) aoMudar?.(r.dados.ficha);
  }

  if (escrevendo)
    return (
      <EscreverCorrecao
        contatoId={contatoId}
        ponto={ponto}
        fatoId={fatoId}
        {...(aoMudar ? { aoMudar } : {})}
        aoFechar={() => setEscrevendo(false)}
      />
    );

  if (!sugestao)
    return (
      <div className="grid gap-1">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="pequeno"
            variant="contorno"
            disabled={carregando}
            onClick={() => void pedirSugestao()}
          >
            <Sparkles className="size-3.5" />
            {carregando ? "O coordenador está lendo os fatos..." : "Sugerir correção"}
          </Button>
          <Button
            type="button"
            size="pequeno"
            variant="contorno"
            disabled={carregando}
            onClick={() => setEscrevendo(true)}
          >
            <PencilLine className="size-3.5" />
            Escrever correção
          </Button>
        </div>
        {erro && <p className="text-xs text-perigo">{erro}</p>}
      </div>
    );

  return (
    <section className="grid gap-2 rounded-md border border-linha p-2" aria-label="Sugestão do coordenador">
      <p className="text-xs font-medium text-texto-2">Sugestão do coordenador (nada muda sem você aceitar)</p>
      {sugestao.itens.length === 0 && !sugestao.perguntar && (
        <p className="text-xs text-texto-2">
          O coordenador não achou o que mudar. Corrija à mão, se precisar.
        </p>
      )}
      {sugestao.itens.map((item) => {
        const estado = estados[item.fatoId] ?? "aberta";
        return (
          <div key={item.fatoId} className="grid gap-1 text-sm">
            <p className="break-words">
              <strong>{ROTULO[item.acao]}:</strong> "{item.textoAtual}"
            </p>
            <p className="text-xs text-texto-2">{item.motivo}</p>
            {estado === "feita" && <p className="text-xs text-ok">Feito.</p>}
            {estado === "mantida" && <p className="text-xs text-ok">Mantido.</p>}
            {estado === "ignorada" && <p className="text-xs text-texto-2">Ignorada.</p>}
            {estado === "editando" && (
              <form
                className="grid gap-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  void aplicar(item, "corrigir", textos[item.fatoId]);
                }}
              >
                <input
                  aria-label={`Texto do fato: ${item.textoAtual}`}
                  value={textos[item.fatoId] ?? ""}
                  maxLength={300}
                  onChange={(e) => setTextos((t) => ({ ...t, [item.fatoId]: e.target.value }))}
                  className="rounded-md border border-linha bg-transparent px-2 py-1"
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="submit"
                    size="pequeno"
                    disabled={(textos[item.fatoId] ?? "").trim().length < 3}
                  >
                    Salvar
                  </Button>
                  <Button
                    type="button"
                    size="pequeno"
                    variant="fantasma"
                    onClick={() => setEstados((e) => ({ ...e, [item.fatoId]: "aberta" }))}
                  >
                    Voltar
                  </Button>
                </div>
              </form>
            )}
            {estado === "aberta" && (
              <>
                {item.acao === "corrigir" && (
                  <p className="break-words text-xs">
                    <strong>Texto novo:</strong> "{item.textoNovo}"
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="pequeno"
                    onClick={() => void aplicar(item, item.acao, item.textoNovo ?? undefined)}
                  >
                    Aceitar
                  </Button>
                  <Button
                    type="button"
                    size="pequeno"
                    variant="fantasma"
                    onClick={() => {
                      setTextos((t) => ({ ...t, [item.fatoId]: item.textoNovo ?? item.textoAtual }));
                      setEstados((e) => ({ ...e, [item.fatoId]: "editando" }));
                    }}
                  >
                    Editar
                  </Button>
                  {item.acao !== "apagar" && (
                    <Button
                      type="button"
                      size="pequeno"
                      variant="fantasma"
                      onClick={() => void aplicar(item, "apagar")}
                    >
                      Apagar
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="pequeno"
                    variant="fantasma"
                    onClick={() => setEstados((e) => ({ ...e, [item.fatoId]: "ignorada" }))}
                  >
                    Ignorar
                  </Button>
                </div>
              </>
            )}
          </div>
        );
      })}
      {sugestao.perguntar && (
        <p className="text-xs">
          <strong>Precisa confirmar:</strong> {sugestao.perguntar}
        </p>
      )}
      {erro && <p className="text-xs text-perigo">{erro}</p>}
    </section>
  );
}
