/**
 * Memória › Contatos (decisão 0151): o que se sabe de cada contato, de todos juntos, com busca pela informação ou pelo
 * nome. São os mesmos fatos da ficha: o que muda aqui aparece lá. Só os contatos que a pessoa já pode ver.
 */
import type { FatoComContato, ResumoDoContato } from "@mago-os/contratos";
import { Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { EscolherContato } from "./Contatos";
import { Fato } from "./FichaDoContato";

const NENHUM: string[] = [];
type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

export function MemoriaDosContatos({ podeEditar }: { podeEditar: boolean }) {
  const [texto, setTexto] = useState("");
  const [fatos, setFatos] = useState<FatoComContato[] | null>(null);
  const [temMais, setTemMais] = useState(false);
  const [paginas, setPaginas] = useState(1);
  const [novo, setNovo] = useState(false);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  // Só a busca mais nova vale: a resposta atrasada de um texto antigo não troca a lista.
  const vez = useRef(0);

  const carregar = useCallback(async () => {
    vez.current += 1;
    const minha = vez.current;
    const lidos: FatoComContato[] = [];
    let mais = false;
    for (let pagina = 1; pagina <= paginas; pagina += 1) {
      const q = new URLSearchParams({ pagina: String(pagina) });
      if (texto.trim()) q.set("texto", texto.trim());
      const r = await pedir<{ fatos: FatoComContato[]; temMais: boolean }>("GET", `/contatos/fatos?${q}`);
      if (minha !== vez.current) return;
      if (!r.ok || !r.dados) {
        setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu para carregar. Tente de novo." });
        break;
      }
      lidos.push(...r.dados.fatos);
      mais = r.dados.temMais;
      if (!mais) break;
    }
    setFatos(lidos);
    setTemMais(mais);
  }, [texto, paginas]);
  useEffect(() => {
    const t = setTimeout(() => void carregar(), 250);
    return () => clearTimeout(t);
  }, [carregar]);

  const mudar = async (contatoId: string, metodo: "POST" | "DELETE", fatoId: string, corrigido?: string) => {
    const r = await pedir(
      metodo,
      `/contatos/${contatoId}/fatos/${encodeURIComponent(fatoId)}`,
      corrigido !== undefined ? { texto: corrigido } : undefined,
    );
    setMensagem(
      r.ok
        ? { tipo: "ok", texto: metodo === "DELETE" ? "Informação apagada." : "Informação corrigida." }
        : { tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." },
    );
    await carregar();
  };

  return (
    <div className="grid gap-4">
      <p className="text-sm text-texto-2">
        O que se sabe de cada cliente ou lead. É a mesma informação da ficha do contato: o que você mudar aqui
        aparece lá.
      </p>
      {mensagem && <Aviso {...mensagem} />}
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-48 flex-1">
          <Campo
            id="memoria-contatos-busca"
            rotulo="Procurar"
            placeholder="Uma informação ou o nome do contato"
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value);
              setPaginas(1);
            }}
          />
        </div>
        {podeEditar && !novo && <Button onClick={() => setNovo(true)}>Nova informação</Button>}
      </div>
      {novo && (
        <NovaInformacao
          aoTerminar={(m) => {
            setNovo(false);
            if (!m) return;
            setMensagem(m);
            void carregar();
          }}
        />
      )}
      {fatos?.length === 0 && (
        <Card>
          <p className="text-sm text-texto-2">
            {texto.trim() ? "Nada encontrado com essa busca." : "Nenhuma informação de contato ainda."}
          </p>
        </Card>
      )}
      <ul className="grid gap-2">
        {(fatos ?? []).map(({ contato, fato, podeEditar: pode }) => (
          <Fato
            key={`${fato.id}-${fato.texto}`}
            f={fato}
            contato={contato}
            podeEditar={pode}
            aoMudar={(metodo, id, t) => mudar(contato.id, metodo, id, t)}
          />
        ))}
      </ul>
      {temMais && (
        <Button variant="contorno" className="w-fit" onClick={() => setPaginas((p) => p + 1)}>
          Ver mais
        </Button>
      )}
    </div>
  );
}

function NovaInformacao({ aoTerminar }: { aoTerminar: (m: Mensagem) => void }) {
  const [contato, setContato] = useState<ResumoDoContato | null>(null);
  const [texto, setTexto] = useState("");
  const [compromisso, setCompromisso] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!contato) return;
    setEnviando(true);
    const r = await pedir("POST", `/contatos/${contato.id}/fatos`, {
      texto: texto.trim(),
      tipo: compromisso ? "compromisso" : "fato",
    });
    setEnviando(false);
    if (!r.ok) return setErro(r.mensagem ?? "Não deu certo. Tente de novo.");
    aoTerminar({ tipo: "ok", texto: `Informação guardada na ficha de ${contato.nome}.` });
  }

  return (
    <Card className="gap-3">
      <CardTitulo>Nova informação de um contato</CardTitulo>
      {erro && <Aviso tipo="erro" texto={erro} />}
      {contato ? (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <strong>{contato.nome}</strong>
          <Button type="button" size="pequeno" variant="fantasma" onClick={() => setContato(null)}>
            Trocar
          </Button>
        </p>
      ) : (
        <EscolherContato rotulo="Contato" semIds={NENHUM} aoEscolher={setContato} />
      )}
      <form className="grid gap-3" onSubmit={(e) => void guardar(e)}>
        <Campo
          id="memoria-contatos-texto"
          rotulo="O que se sabe"
          placeholder="Ex.: prefere falar por e-mail"
          value={texto}
          maxLength={300}
          onChange={(e) => setTexto(e.target.value)}
        />
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={compromisso} onChange={(e) => setCompromisso(e.target.checked)} />É
          um compromisso nosso
        </label>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={enviando || !contato || texto.trim().length < 3}>
            <Plus className="size-4" /> Guardar
          </Button>
          <Button type="button" variant="fantasma" onClick={() => aoTerminar(null)}>
            Cancelar
          </Button>
        </div>
      </form>
    </Card>
  );
}
