/**
 * Agentes personalizáveis (M9-13, decisão 0080), na página de um agente de atendimento: "Criar outro SDR" (uma cópia
 * com outro nome, pausada), "Voltar ao original" nas instruções de quem nasceu de um modelo pronto e "Duplicar e
 * editar" uma skill pronta da plataforma (vira uma skill da empresa, só neste agente). A API confere as permissões.
 */
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

type Mensagem = { tipo: "erro" | "ok"; texto: string; link?: { href: string; texto: string } } | null;
type Modelo = "sdr" | "negociacao" | null;

const NOME_DO_MODELO: Record<"sdr" | "negociacao", string> = { sdr: "SDR", negociacao: "Negociação" };
const PREFIXO = "plataforma:";

/** Um nome de skill a partir de um texto: minúsculas, números e hífen. */
export function nomeDeSkill(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function PersonalizarAgente({
  agenteId,
  nome,
  pode,
}: {
  agenteId: string;
  nome: string;
  pode: { duplicar: boolean; voltar: boolean; duplicarSkill: boolean };
}) {
  const [modelo, setModelo] = useState<Modelo | undefined>(undefined);
  const [prontas, setProntas] = useState<string[]>([]);
  const [nomeDaCopia, setNomeDaCopia] = useState("");
  const [nomesDasSkills, setNomesDasSkills] = useState<Record<string, string>>({});
  const [mensagem, setMensagem] = useState<Mensagem>(null);

  const carregar = useCallback(async () => {
    const [m, s] = await Promise.all([
      pedir<{ modelo: Modelo }>("GET", `/agentes/${agenteId}/modelo-de-origem`),
      pedir<string[]>("GET", `/agentes/${agenteId}/skills`),
    ]);
    setModelo(m.dados?.modelo ?? null);
    const lista = (s.dados ?? [])
      .filter((id) => id.startsWith(PREFIXO))
      .map((id) => id.slice(PREFIXO.length));
    setProntas(lista);
    setNomesDasSkills(Object.fromEntries(lista.map((p) => [p, nomeDeSkill(`${p}-${nome}`)])));
  }, [agenteId, nome]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  if (modelo === undefined) return null;

  async function duplicar() {
    const r = await pedir<{ agenteId: string }>("POST", `/agentes/${agenteId}/duplicar`, {
      nome: nomeDaCopia.trim(),
    });
    if (r.ok && r.dados) {
      setNomeDaCopia("");
      setMensagem({
        tipo: "ok",
        texto: "Cópia criada, pausada. Ponha no time de um funil e ligue quando estiver pronta.",
        link: { href: `/agentes/${r.dados.agenteId}`, texto: "Abrir a cópia" },
      });
    } else setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
  }

  async function voltar() {
    if (!modelo) return;
    if (
      !window.confirm(
        `Voltar as instruções deste agente ao texto original do ${NOME_DO_MODELO[modelo]}? O texto de agora fica no histórico.`,
      )
    )
      return;
    const r = await pedir<{ versao: number }>("POST", `/agentes/${agenteId}/voltar-ao-original`);
    setMensagem(
      r.ok && r.dados
        ? { tipo: "ok", texto: `Instruções de volta ao original (versão ${r.dados.versao}).` }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
  }

  async function duplicarSkill(pronta: string) {
    const r = await pedir("POST", `/agentes/${agenteId}/skills/duplicar`, {
      skillDaPlataforma: pronta,
      nome: nomeDeSkill(nomesDasSkills[pronta] ?? ""),
    });
    if (r.ok) {
      setMensagem({
        tipo: "ok",
        texto: "Skill copiada para a empresa e trocada só neste agente.",
        link: { href: "/agentes/skills", texto: "Editar em Skills" },
      });
      void carregar();
    } else setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
  }

  return (
    <Card className="gap-3 text-sm" aria-label="Personalizar o agente">
      <div className="grid gap-1">
        <CardTitulo>Personalizar</CardTitulo>
        <CardDescricao>
          {modelo
            ? `Este agente nasceu do modelo pronto ${NOME_DO_MODELO[modelo]}. Mude as instruções e as skills à vontade; dá para voltar ao original quando quiser.`
            : "Crie uma cópia deste agente para outro funil, com as mesmas instruções, skills, modelo e limites."}
        </CardDescricao>
      </div>
      {pode.duplicar && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label="Nome do novo agente"
            className="h-9 min-w-0 flex-1 rounded-md border border-linha bg-cartao px-3"
            placeholder={modelo === "sdr" ? "Nome do novo SDR, ex.: SDR Tráfego" : "Nome da cópia"}
            maxLength={80}
            value={nomeDaCopia}
            onChange={(e) => setNomeDaCopia(e.target.value)}
          />
          <Button
            size="pequeno"
            variant="contorno"
            disabled={!nomeDaCopia.trim()}
            onClick={() => void duplicar()}
          >
            {modelo === "sdr" ? "Criar outro SDR" : "Duplicar agente"}
          </Button>
        </div>
      )}
      {modelo && pode.voltar && (
        <Button size="pequeno" variant="contorno" className="self-start" onClick={() => void voltar()}>
          Voltar ao original
        </Button>
      )}
      {prontas.length > 0 && pode.duplicarSkill && (
        <div className="grid gap-2">
          <span className="font-medium">Skills prontas deste agente</span>
          {prontas.map((p) => (
            <div key={p} className="grid gap-1">
              <span>
                {p} <span className="text-texto-2">(nome da cópia)</span>
              </span>
              <div className="flex items-center gap-2">
                <input
                  aria-label={`Nome da cópia de ${p}`}
                  className="h-9 min-w-0 flex-1 rounded-md border border-linha bg-cartao px-3"
                  maxLength={64}
                  value={nomesDasSkills[p] ?? ""}
                  onChange={(e) =>
                    setNomesDasSkills((n) => ({
                      ...n,
                      [p]: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""),
                    }))
                  }
                />
                <Button
                  size="pequeno"
                  variant="contorno"
                  aria-label={`Duplicar e editar ${p}`}
                  disabled={(nomesDasSkills[p] ?? "").length < 2}
                  onClick={() => void duplicarSkill(p)}
                >
                  Duplicar e editar
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
      {mensagem && (
        <div className="grid gap-1">
          <Aviso tipo={mensagem.tipo} texto={mensagem.texto} />
          {mensagem.link && (
            <a href={mensagem.link.href} className="text-sm underline">
              {mensagem.link.texto}
            </a>
          )}
        </div>
      )}
    </Card>
  );
}
