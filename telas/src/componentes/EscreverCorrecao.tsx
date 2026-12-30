/**
 * "Escrever correção" (decisão 0151): a pessoa escreve o que quer mudar, o coordenador traduz em mudanças nas
 * informações do contato e a tela mostra como cada uma vai ficar. Nada muda antes do "Confirmar", que faz todas.
 */
import type { FichaDoContato, SugestaoDeCorrecao } from "@mago-os/contratos";
import { useState } from "react";
import { Button } from "@/componentes/ui/button";
import { pedir } from "@/tarefas";

type Mudanca = { chave: string; antes: string | null; depois: string | null; fazer: () => Promise<Resposta> };
type Resposta = Awaited<ReturnType<typeof pedir<{ ficha: FichaDoContato }>>>;

export function EscreverCorrecao({
  contatoId,
  ponto,
  fatoId,
  aoMudar,
  aoFechar,
}: {
  contatoId: string;
  ponto: string;
  fatoId: string | null;
  aoMudar?: (ficha: FichaDoContato) => void;
  aoFechar: () => void;
}) {
  const [texto, setTexto] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [mudancas, setMudancas] = useState<Mudanca[] | null>(null);
  const [perguntar, setPerguntar] = useState<string | null>(null);
  const [feito, setFeito] = useState(false);

  const emMudancas = (s: SugestaoDeCorrecao): Mudanca[] => {
    const fatos = `/contatos/${contatoId}/fatos`;
    const mudam = s.itens.flatMap((i): Mudanca[] => {
      const caminho = `${fatos}/${encodeURIComponent(i.fatoId)}`;
      if (i.acao === "apagar")
        return [
          { chave: i.fatoId, antes: i.textoAtual, depois: null, fazer: () => pedir("DELETE", caminho) },
        ];
      if (i.acao === "corrigir" && i.textoNovo && i.textoNovo !== i.textoAtual) {
        const novo = i.textoNovo;
        return [
          {
            chave: i.fatoId,
            antes: i.textoAtual,
            depois: novo,
            fazer: () => pedir("POST", caminho, { texto: novo }),
          },
        ];
      }
      return [];
    });
    if (!s.fatoNovo) return mudam;
    const corpo = { texto: s.fatoNovo, tipo: "fato" };
    return [
      ...mudam,
      { chave: "novo", antes: null, depois: s.fatoNovo, fazer: () => pedir("POST", fatos, corpo) },
    ];
  };

  async function entender() {
    setOcupado(true);
    setErro(null);
    const r = await pedir<SugestaoDeCorrecao>("POST", `/contatos/${contatoId}/ficha/sugestao`, {
      ponto,
      fatoId,
      instrucao: texto.trim(),
    });
    setOcupado(false);
    if (!r.ok || !r.dados) return setErro(r.mensagem ?? "Não deu certo. Tente de novo.");
    setMudancas(emMudancas(r.dados));
    setPerguntar(r.dados.perguntar);
  }

  /** Uma mudança de cada vez: se uma falhar, as que já foram feitas saem da lista e as outras ficam. */
  async function confirmar() {
    if (!mudancas) return;
    setOcupado(true);
    setErro(null);
    let ficha: FichaDoContato | null = null;
    let faltam = mudancas;
    for (const m of mudancas) {
      const r = await m.fazer();
      if (!r.ok) {
        setErro(r.mensagem ?? "Não deu certo. Tente de novo.");
        break;
      }
      ficha = r.dados?.ficha ?? ficha;
      faltam = faltam.filter((x) => x !== m);
    }
    setOcupado(false);
    setMudancas(faltam);
    setFeito(faltam.length === 0);
    if (ficha) aoMudar?.(ficha);
  }

  if (feito) return <p className="text-xs text-ok">Correção feita.</p>;

  if (mudancas)
    return (
      <section className="grid gap-2 rounded-md border border-linha p-2" aria-label="Como vai ficar">
        {mudancas.length > 0 ? (
          <>
            <p className="text-xs font-medium text-texto-2">Vai ficar assim (nada muda sem você confirmar)</p>
            <ul className="grid gap-2 text-sm">
              {mudancas.map((m) => (
                <li key={m.chave} className="grid gap-0.5 break-words">
                  {m.antes && <s className="text-texto-2">{m.antes}</s>}
                  {m.depois ? (
                    <span>
                      <strong>{m.antes ? "Fica: " : "Entra: "}</strong>
                      {m.depois}
                    </span>
                  ) : (
                    <span className="text-xs text-texto-2">Vai ser apagada.</span>
                  )}
                </li>
              ))}
            </ul>
          </>
        ) : (
          !perguntar && (
            <p className="text-xs text-texto-2">
              O coordenador não achou o que mudar com esse texto. Escreva de outro jeito.
            </p>
          )
        )}
        {perguntar && (
          <p className="text-xs">
            <strong>Precisa confirmar:</strong> {perguntar}
          </p>
        )}
        {erro && <p className="text-xs text-perigo">{erro}</p>}
        <div className="flex flex-wrap gap-2">
          {mudancas.length > 0 && (
            <Button type="button" size="pequeno" disabled={ocupado} onClick={() => void confirmar()}>
              {ocupado ? "Guardando..." : "Confirmar"}
            </Button>
          )}
          <Button
            type="button"
            size="pequeno"
            variant="contorno"
            disabled={ocupado}
            onClick={() => {
              setMudancas(null);
              setErro(null);
            }}
          >
            Escrever de novo
          </Button>
          <Button type="button" size="pequeno" variant="fantasma" disabled={ocupado} onClick={aoFechar}>
            Cancelar
          </Button>
        </div>
      </section>
    );

  return (
    <form
      className="grid gap-2 rounded-md border border-linha p-2"
      onSubmit={(e) => {
        e.preventDefault();
        void entender();
      }}
    >
      <label className="grid gap-1 text-sm">
        <span className="font-medium">O que está certo?</span>
        <textarea
          value={texto}
          rows={2}
          maxLength={500}
          disabled={ocupado}
          placeholder="Ex.: o e-mail certo é o segundo, pode apagar o outro"
          onChange={(e) => setTexto(e.target.value)}
          className="rounded-md border border-linha bg-transparent px-2 py-1"
        />
      </label>
      {erro && <p className="text-xs text-perigo">{erro}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="pequeno" disabled={ocupado || texto.trim().length < 3}>
          {ocupado ? "O coordenador está lendo..." : "Ver como fica"}
        </Button>
        <Button type="button" size="pequeno" variant="fantasma" disabled={ocupado} onClick={aoFechar}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
