/**
 * Agentes › Importar (M12-13, decisão 0131): trazer um agente que já existe. A pessoa escolhe a pasta, o ZIP ou cola o
 * texto (de um GPT, de uma Gem ou de um Projeto do Claude); o Mago OS separa as peças, tira os segredos e, com a IA do
 * coordenador, sugere a camada e marca o que contraria as regras. Na revisão, cada peça pode trocar de destino, ser
 * corrigida ou ficar de fora. Nada é salvo antes de "Importar".
 */
import type {
  DestinoDaPeca,
  PecaDaImportacao,
  PecaParaImportar,
  PropostaDeImportacao,
  ResultadoDaImportacao,
} from "@mago-os/contratos";
import { ArrowLeft, FileArchive, FolderOpen, ShieldAlert, TextCursorInput } from "lucide-react";
import { useEffect, useState } from "react";
import { type AgenteNaLista, listarAgentes } from "@/agentes";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import {
  type ArquivoLido,
  analisarImportacao,
  importarAgente,
  type LeituraDosArquivos,
  lerPasta,
  lerZip,
  paraAnalisar,
} from "@/importacao";
import { cn } from "@/lib/utils";
import { Aviso } from "./Acesso";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;
type Fonte = "pasta" | "zip" | "texto";

const NOMES_DOS_DESTINOS: Record<DestinoDaPeca, string> = {
  instrucoes: "Instruções",
  skill: "Skill",
  documento: "Base de conhecimento",
  memoria: "Memória do agente",
  exemplo: "Exemplo de resposta",
  fora: "Não importar",
};

/** Para onde cada peça pode ir na revisão (o destino original, mais instruções, base e fora). */
function destinosPossiveis(p: PecaDaImportacao): DestinoDaPeca[] {
  if (p.pdf) return ["documento", "fora"];
  const base: DestinoDaPeca[] = ["instrucoes", "documento", "fora"];
  return p.destino === "fora" || base.includes(p.destino) ? base : [p.destino, ...base];
}

/** O texto da peça quando ela muda para instruções ou base. */
const textoDaPeca = (p: PecaDaImportacao) =>
  p.destino === "exemplo" ? `Pergunta: ${p.pedido ?? ""}\nResposta: ${p.resposta ?? ""}` : p.texto;

/** As peças ligadas, no formato da importação. */
function paraImportar(pecas: PecaDaImportacao[]): PecaParaImportar[] {
  return pecas.flatMap((p): PecaParaImportar[] => {
    if (!p.ligada || p.destino === "fora") return [];
    if (p.destino === "instrucoes")
      return [{ destino: "instrucoes", camada: p.camada ?? "agente", texto: p.texto }];
    if (p.destino === "skill")
      return [{ destino: "skill", nome: p.nome ?? "skill", descricao: p.descricao ?? "", texto: p.texto }];
    if (p.destino === "documento")
      return [
        p.pdf && p.caminho
          ? { destino: "documento", nome: p.nome ?? p.caminho, pdf: p.caminho }
          : { destino: "documento", nome: p.nome ?? p.caminho ?? "Documento importado", texto: p.texto },
      ];
    if (p.destino === "memoria") return [{ destino: "memoria", texto: p.texto }];
    return [{ destino: "exemplo", pedido: p.pedido ?? "", resposta: p.resposta ?? "" }];
  });
}

export function ImportarAgente() {
  const [fonte, setFonte] = useState<Fonte>("pasta");
  const [nome, setNome] = useState("");
  const [texto, setTexto] = useState("");
  const [leitura, setLeitura] = useState<LeituraDosArquivos | null>(null);
  const [destino, setDestino] = useState<"novo" | "existente">("novo");
  const [nomeDoAgente, setNomeDoAgente] = useState("");
  const [agenteId, setAgenteId] = useState("");
  const [agentes, setAgentes] = useState<AgenteNaLista[]>([]);
  const [proposta, setProposta] = useState<PropostaDeImportacao | null>(null);
  const [pecas, setPecas] = useState<PecaDaImportacao[]>([]);
  const [resultado, setResultado] = useState<ResultadoDaImportacao | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    void listarAgentes().then((r) =>
      setAgentes((r.dados ?? []).filter((a) => a.tipo === "interno" && a.situacao !== "desligado")),
    );
  }, []);

  const escolherArquivos = async (ler: () => Promise<LeituraDosArquivos>, nomeSugerido: string) => {
    setMensagem(null);
    setProposta(null);
    try {
      const l = await ler();
      setLeitura(l);
      if (!nome) setNome(nomeSugerido.slice(0, 80));
      if (!nomeDoAgente) setNomeDoAgente(nomeSugerido.slice(0, 80));
      if (l.arquivos.length === 0)
        setMensagem({ tipo: "erro", texto: "Nenhum arquivo que dá para importar." });
    } catch (erro) {
      setLeitura(null);
      setMensagem({
        tipo: "erro",
        texto: erro instanceof Error ? erro.message : "Não deu para ler os arquivos.",
      });
    }
  };

  const analisar = async () => {
    setOcupado(true);
    setMensagem(null);
    const r = await analisarImportacao({
      origem: fonte,
      nome: nome.trim() || "Agente importado",
      ...(fonte === "texto" ? { textoColado: texto } : {}),
      arquivos: fonte === "texto" ? [] : paraAnalisar(leitura?.arquivos ?? []),
    });
    setOcupado(false);
    if (!r.ok || !r.dados) {
      setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu para analisar agora." });
      return;
    }
    setProposta(r.dados.proposta);
    setPecas(r.dados.proposta.pecas);
  };

  const mudarPeca = (id: string, mudanca: Partial<PecaDaImportacao>) =>
    setPecas((atuais) => atuais.map((p) => (p.id === id ? { ...p, ...mudanca } : p)));

  const trocarDestino = (p: PecaDaImportacao, novo: DestinoDaPeca) => {
    if (novo === "fora") return mudarPeca(p.id, { destino: "fora", ligada: false });
    if (novo === p.destino) return;
    const texto = textoDaPeca(p);
    if (novo === "instrucoes")
      return mudarPeca(p.id, { destino: novo, texto, camada: "agente", ligada: true });
    if (novo === "documento")
      return mudarPeca(p.id, {
        destino: novo,
        texto,
        nome: p.nome ?? p.caminho?.split("/").pop() ?? "Documento importado",
        ligada: true,
      });
    mudarPeca(p.id, { destino: novo, ligada: true });
  };

  const importar = async () => {
    const lista = paraImportar(pecas);
    if (lista.length === 0) {
      setMensagem({ tipo: "erro", texto: "Ligue ao menos uma peça para importar." });
      return;
    }
    const pdfs = (leitura?.arquivos ?? [])
      .filter((a): a is ArquivoLido & { pdfBase64: string } => a.pdfBase64 !== null)
      .filter((a) => lista.some((x) => x.destino === "documento" && x.pdf === a.caminho))
      .map((a) => ({ caminho: a.caminho, base64: a.pdfBase64 }));
    setOcupado(true);
    setMensagem(null);
    const r = await importarAgente({
      origem: fonte,
      nome: nome.trim() || "Agente importado",
      destino:
        destino === "novo"
          ? { tipo: "novo", nome: nomeDoAgente.trim() || nome.trim() || "Agente importado" }
          : { tipo: "existente", agenteId },
      pecas: lista,
      pdfs,
    });
    setOcupado(false);
    if (!r.ok || !r.dados) {
      setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu para importar agora." });
      return;
    }
    setResultado(r.dados.resultado);
  };

  if (resultado)
    return (
      <div className="grid gap-6">
        <Voltar />
        <Card className="grid gap-3">
          <CardTitulo>Agente importado</CardTitulo>
          <CardDescricao>
            {resultado.criouAgente
              ? "O agente novo começou pausado, pedindo aprovação em tudo o que muda dados. Escolha o modelo dele e, ao ligar, ele passa pela prova."
              : resultado.instrucoesEmProva
                ? "As instruções novas estão em prova: entram no ar quando o agente passar."
                : "As instruções do agente foram trocadas; a versão anterior ficou no histórico."}
          </CardDescricao>
          <ul className="grid gap-1 text-sm">
            <li>Parágrafos de instruções: {resultado.instrucoes}</li>
            {resultado.camadaDaEmpresa && <li>A camada da empresa ganhou parágrafos.</li>}
            <li>Skills (em rascunho): {resultado.skills}</li>
            <li>Documentos na base: {resultado.documentos}</li>
            <li>Memórias: {resultado.memorias}</li>
            <li>Exemplos: {resultado.exemplos}</li>
          </ul>
          <a href={`/agentes/${resultado.agenteId}`} className="text-sm font-medium text-tinta underline">
            Abrir o agente
          </a>
        </Card>
      </div>
    );

  const prontoParaAnalisar =
    fonte === "texto" ? texto.trim().length > 0 : (leitura?.arquivos.length ?? 0) > 0;
  const destinoOk = destino === "novo" || agenteId !== "";

  return (
    <div className="grid gap-6">
      <Voltar />
      <div className="grid gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Importar um agente</h1>
        <p className="text-sm text-texto-2">
          Traga um agente que você já usa (Claude Code, Codex, um GPT, uma Gem ou um Projeto do Claude). Nada
          é salvo antes de você revisar e importar.
        </p>
      </div>

      <Card className="grid gap-2">
        <CardTitulo>Importar ou conectar?</CardTitulo>
        <CardDescricao>
          Importar copia as instruções, skills, documentos e memórias para um agente do Mago OS, que passa a
          rodar aqui. Se o agente precisa continuar rodando onde está (com as ferramentas da máquina dele),
          conecte como agente externo pelo MCP em Agentes › Cadastrar agente.
        </CardDescricao>
      </Card>

      {mensagem && <Aviso {...mensagem} />}

      <Card className="grid gap-4">
        <CardTitulo>1. De onde vem</CardTitulo>
        <fieldset className="flex flex-wrap gap-2" aria-label="De onde vem">
          {(
            [
              ["pasta", "Pasta", FolderOpen],
              ["zip", "Arquivo ZIP", FileArchive],
              ["texto", "Texto colado", TextCursorInput],
            ] as const
          ).map(([valor, rotulo, Icone]) => (
            <button
              key={valor}
              type="button"
              aria-pressed={fonte === valor}
              onClick={() => {
                setFonte(valor);
                setProposta(null);
                setLeitura(null);
              }}
              className={cn(
                "inline-flex h-10 items-center gap-1.5 rounded-md border px-3 text-sm font-medium",
                fonte === valor ? "border-tinta bg-suave" : "border-linha hover:bg-suave",
              )}
            >
              <Icone className="size-4" /> {rotulo}
            </button>
          ))}
        </fieldset>
        {fonte === "pasta" && (
          <label className="grid gap-1.5 text-sm font-medium">
            Escolha a pasta do agente
            <input
              type="file"
              aria-label="Pasta do agente"
              // @ts-expect-error: atributo do navegador para escolher uma pasta inteira.
              webkitdirectory=""
              multiple
              onChange={(e) => {
                const lista = e.target.files;
                if (!lista?.length) return;
                const primeiro =
                  (lista[0] as File & { webkitRelativePath?: string }).webkitRelativePath ?? "";
                void escolherArquivos(() => lerPasta(lista), primeiro.split("/")[0] || "Agente importado");
              }}
            />
          </label>
        )}
        {fonte === "zip" && (
          <label className="grid gap-1.5 text-sm font-medium">
            Escolha o arquivo ZIP
            <input
              type="file"
              accept=".zip,application/zip"
              aria-label="Arquivo ZIP"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void escolherArquivos(() => lerZip(f), f.name.replace(/\.zip$/i, ""));
              }}
            />
          </label>
        )}
        {fonte === "texto" && (
          <div className="grid gap-1.5">
            <label htmlFor="importar-texto" className="text-sm font-medium">
              Cole as instruções (de um GPT, de uma Gem ou de um Projeto do Claude)
            </label>
            <textarea
              id="importar-texto"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              rows={10}
              maxLength={60_000}
              className="rounded-md border border-linha bg-cartao p-3 text-base"
            />
            <p className="text-xs text-texto-2">
              Os arquivos de conhecimento do GPT ou da Gem você baixa de lá e importa depois como pasta ou
              ZIP.
            </p>
          </div>
        )}
        {leitura && fonte !== "texto" && (
          <p className="text-sm text-texto-2">
            {leitura.arquivos.length} arquivo(s) lidos
            {leitura.fora.length > 0 && `; ${leitura.fora.length} ficaram de fora (tipo ou tamanho)`}.
          </p>
        )}
        <Campo
          id="importar-nome"
          rotulo="Nome da origem (vira a etiqueta dos documentos)"
          value={nome}
          maxLength={80}
          onChange={(e) => setNome(e.target.value)}
        />
        <div>
          <Button type="button" onClick={analisar} disabled={!prontoParaAnalisar || ocupado}>
            {ocupado && !proposta ? "Analisando..." : "Analisar"}
          </Button>
        </div>
      </Card>

      {proposta && (
        <Card className="grid gap-4">
          <CardTitulo>2. Revisão</CardTitulo>
          {proposta.conferidaPelaIa ? (
            <CardDescricao>
              A IA do coordenador sugeriu a camada de cada parágrafo e desligou o que contraria as regras.
              Confira antes de importar.
            </CardDescricao>
          ) : (
            <Aviso
              tipo="erro"
              texto={`Não conferido pela IA${proposta.semIaPorque ? ` (${proposta.semIaPorque})` : ""}: todas as instruções vão para a camada do agente. Leia cada parágrafo antes de importar.`}
            />
          )}
          {proposta.segredos.length > 0 && (
            <div className="grid gap-1 rounded-md border border-linha bg-suave p-3 text-sm">
              <p className="flex items-center gap-1.5 font-medium">
                <ShieldAlert className="size-4" /> Segredos tirados ({proposta.segredos.length})
              </p>
              <p className="text-texto-2">
                No lugar ficou "[segredo removido]". O valor não foi lido pela IA nem será salvo. Cadastre as
                chaves de que o agente precisar em Contas de IA ou nas integrações.
              </p>
              <ul className="list-disc pl-5">
                {proposta.segredos.map((s) => (
                  <li key={`${s.caminho}-${s.linha}-${s.tipo}`}>
                    {s.tipo} em {s.caminho ?? "texto colado"}, linha {s.linha}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <ul className="grid gap-3" aria-label="Peças da importação">
            {pecas.map((p) => (
              <li
                key={p.id}
                className={cn("grid gap-2 rounded-md border border-linha p-3", !p.ligada && "opacity-70")}
              >
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <label className="inline-flex items-center gap-1.5 font-medium">
                    <input
                      type="checkbox"
                      checked={p.ligada}
                      disabled={p.destino === "fora"}
                      onChange={(e) => mudarPeca(p.id, { ligada: e.target.checked })}
                      aria-label={`Importar ${p.caminho ?? "texto colado"} (${p.id})`}
                    />
                    {p.caminho ?? "Texto colado"}
                  </label>
                  <select
                    value={p.destino}
                    aria-label={`Destino de ${p.id}`}
                    onChange={(e) => trocarDestino(p, e.target.value as DestinoDaPeca)}
                    className="h-9 rounded-md border border-linha bg-cartao px-2"
                  >
                    {destinosPossiveis(p).map((d) => (
                      <option key={d} value={d}>
                        {NOMES_DOS_DESTINOS[d]}
                      </option>
                    ))}
                  </select>
                  {p.destino === "instrucoes" && (
                    <select
                      value={p.camada ?? "agente"}
                      aria-label={`Camada de ${p.id}`}
                      onChange={(e) => mudarPeca(p.id, { camada: e.target.value as "agente" | "empresa" })}
                      className="h-9 rounded-md border border-linha bg-cartao px-2"
                    >
                      <option value="agente">Camada do agente</option>
                      <option value="empresa">Camada da empresa</option>
                    </select>
                  )}
                </div>
                {p.conflito && (
                  <p className="text-sm font-medium text-red-700">Contraria as regras: {p.conflito}</p>
                )}
                {p.aviso && <p className="text-sm text-texto-2">{p.aviso}</p>}
                {(p.destino === "skill" || p.destino === "documento") && (
                  <p className="text-sm text-texto-2">
                    {p.destino === "skill" ? `Skill "${p.nome}": ${p.descricao}` : `Documento "${p.nome}"`}
                    {p.pdf && " (PDF)"}
                  </p>
                )}
                {p.destino === "exemplo" && (
                  <p className="text-sm text-texto-2">
                    Pergunta: {p.pedido} · Resposta: {p.resposta}
                  </p>
                )}
                {(p.destino === "instrucoes" || p.destino === "memoria") && (
                  <textarea
                    value={p.texto}
                    aria-label={`Texto de ${p.id}`}
                    onChange={(e) => mudarPeca(p.id, { texto: e.target.value })}
                    rows={Math.min(8, Math.max(2, p.texto.split("\n").length))}
                    maxLength={p.destino === "memoria" ? 500 : 20_000}
                    className="rounded-md border border-linha bg-cartao p-2 text-sm"
                  />
                )}
              </li>
            ))}
          </ul>
          {leitura && leitura.fora.length > 0 && (
            <details className="text-sm">
              <summary>Não importados ({leitura.fora.length})</summary>
              <ul className="list-disc pl-5 text-texto-2">
                {leitura.fora.map((f) => (
                  <li key={f.caminho}>
                    {f.caminho}: {f.motivo}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Card>
      )}

      {proposta && (
        <Card className="grid gap-4">
          <CardTitulo>3. Para onde vai</CardTitulo>
          <div className="grid gap-2 text-sm" role="radiogroup" aria-label="Para onde vai">
            <label className="inline-flex items-center gap-2">
              <input type="radio" checked={destino === "novo"} onChange={() => setDestino("novo")} />
              Um agente de atendimento novo (começa pausado)
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="radio"
                checked={destino === "existente"}
                onChange={() => setDestino("existente")}
              />
              Um agente interno que já existe (as instruções dele são trocadas; a versão anterior fica no
              histórico)
            </label>
          </div>
          {destino === "novo" ? (
            <Campo
              id="importar-agente-nome"
              rotulo="Nome do agente novo"
              value={nomeDoAgente}
              maxLength={80}
              onChange={(e) => setNomeDoAgente(e.target.value)}
            />
          ) : (
            <label className="grid gap-1.5 text-sm font-medium">
              Agente
              <select
                value={agenteId}
                onChange={(e) => setAgenteId(e.target.value)}
                className="h-11 rounded-md border border-linha bg-cartao px-2 font-normal"
              >
                <option value="">Escolha</option>
                {agentes.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nome}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div>
            <Button type="button" onClick={importar} disabled={!destinoOk || ocupado}>
              {ocupado ? "Importando..." : "Importar"}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}

function Voltar() {
  return (
    <a href="/agentes" className="inline-flex items-center gap-1 text-sm text-texto-2 hover:text-texto">
      <ArrowLeft className="size-4" /> Agentes
    </a>
  );
}
