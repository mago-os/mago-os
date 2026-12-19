/**
 * Exemplos e correções de um agente (M12-07, decisão 0125): os exemplos de boa resposta que vão para o contexto dele
 * (editar, apagar, aprovar os que esperam e escrever um novo) e as correções dadas com o 👎. Quem vê: o responsável
 * pelo agente e o administrador.
 */
import type { CorrecaoNaLista, ExemploDeResposta, NumerosDasAvaliacoes } from "@mago-os/contratos";
import { ArrowLeft } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";

interface Dados {
  exemplos: ExemploDeResposta[];
  correcoes: CorrecaoNaLista[];
  numeros: NumerosDasAvaliacoes;
  podeAprovar: boolean;
}

const ORIGEM: Record<ExemploDeResposta["origem"], string> = {
  bom_exemplo: "Marcada com 👍",
  correcao: "Correção de um 👎",
  tela: "Escrito aqui",
  importacao: "Veio da importação",
};

export function ExemplosDoAgente({ agenteId }: { agenteId: string }) {
  const [dados, setDados] = useState<Dados | null | undefined>(undefined);
  const [mensagem, setMensagem] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [novo, setNovo] = useState(false);
  const carregar = useCallback(async () => {
    const r = await pedir<Dados>("GET", `/agentes/${agenteId}/exemplos`);
    setDados(r.ok && r.dados ? r.dados : null);
  }, [agenteId]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function acao(metodo: "POST" | "DELETE", caminho: string, ok: string, corpo?: unknown) {
    const r = await pedir(metodo, caminho, corpo);
    setMensagem(r.ok ? { tipo: "ok", texto: ok } : { tipo: "erro", texto: r.mensagem ?? "Não deu certo." });
    if (r.ok) await carregar();
    return r.ok;
  }

  if (dados === undefined) return <main className="min-h-dvh" aria-busy="true" />;
  return (
    <main className="mx-auto grid max-w-3xl gap-4 px-4 py-5 md:py-8">
      <a
        href={`/agentes/${agenteId}`}
        className="flex w-fit items-center gap-1 text-sm text-texto-2 hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> Voltar ao agente
      </a>
      <h1 className="text-2xl font-bold tracking-tight">Exemplos e correções</h1>
      {dados === null ? (
        <p className="text-texto-2">Só o responsável pelo agente e o administrador veem esta página.</p>
      ) : (
        <>
          <p className="text-sm text-texto-2">
            Os exemplos mais parecidos com cada pedido vão para o agente (até 3), como modelo de boa resposta.
            Apagar tira o exemplo do agente na hora. Neste mês: {dados.numeros.boas} 👍, {dados.numeros.ruins}{" "}
            👎 e {dados.numeros.correcoes} com correção.
          </p>
          {mensagem && <Aviso {...mensagem} />}
          <Card className="gap-3" aria-label="Exemplos de boas respostas">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitulo>Exemplos de boas respostas</CardTitulo>
              {!novo && (
                <Button size="pequeno" onClick={() => setNovo(true)}>
                  Escrever um exemplo
                </Button>
              )}
            </div>
            {novo && (
              <FormularioDoExemplo
                rotulo="Guardar o exemplo"
                aoCancelar={() => setNovo(false)}
                aoSalvar={async (corpo) => {
                  if (await acao("POST", `/agentes/${agenteId}/exemplos`, "Exemplo guardado.", corpo))
                    setNovo(false);
                }}
              />
            )}
            {dados.exemplos.length === 0 ? (
              <CardDescricao>
                Nenhum exemplo ainda. Eles nascem do 👍 e do 👎 com correção nas respostas do agente.
              </CardDescricao>
            ) : (
              <ul className="grid gap-3">
                {dados.exemplos.map((x) => (
                  <Exemplo
                    key={x.id}
                    x={x}
                    podeAprovar={dados.podeAprovar}
                    aoAprovar={() => void acao("POST", `/exemplos/${x.id}/aprovar`, "Exemplo aprovado.")}
                    aoApagar={() => {
                      if (window.confirm("Apagar este exemplo? Ele sai do agente na hora."))
                        void acao("DELETE", `/exemplos/${x.id}`, "Exemplo apagado.");
                    }}
                    aoSalvar={(corpo) => acao("POST", `/exemplos/${x.id}`, "Exemplo atualizado.", corpo)}
                  />
                ))}
              </ul>
            )}
          </Card>
          <Card className="gap-3" aria-label="Correções">
            <CardTitulo>Correções</CardTitulo>
            {dados.correcoes.length === 0 ? (
              <CardDescricao>Nenhuma correção ainda.</CardDescricao>
            ) : (
              <ul className="grid gap-3">
                {dados.correcoes.map(({ avaliacao: a, resposta }) => (
                  <li key={a.id} className="grid gap-1 rounded-md border border-linha p-3 text-sm">
                    <span className="text-xs text-texto-2">
                      {new Date(a.criadaEm).toLocaleString("pt-BR")} ·{" "}
                      {a.virou === "exemplo"
                        ? "Virou exemplo"
                        : a.virou === "memoria"
                          ? "Virou memória do agente"
                          : "Só a correção"}
                    </span>
                    {resposta && (
                      <p className="whitespace-pre-wrap text-texto-2">
                        <span className="font-medium">Resposta do agente: </span>
                        {resposta}
                      </p>
                    )}
                    <p className="whitespace-pre-wrap">
                      <span className="font-medium">Correção: </span>
                      {a.correcao}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </main>
  );
}

function Exemplo({
  x,
  podeAprovar,
  aoAprovar,
  aoApagar,
  aoSalvar,
}: {
  x: ExemploDeResposta;
  podeAprovar: boolean;
  aoAprovar: () => void;
  aoApagar: () => void;
  aoSalvar: (corpo: { pedido: string; resposta: string }) => Promise<boolean>;
}) {
  const [editando, setEditando] = useState(false);
  const espera = x.situacao === "aguardando_aprovacao";
  return (
    <li className="grid gap-2 rounded-md border border-linha p-3 text-sm">
      <span className="text-xs text-texto-2">
        {ORIGEM[x.origem]} · {new Date(x.atualizadoEm).toLocaleDateString("pt-BR")}
        {espera && (
          <span className="ml-1 font-medium text-alerta">
            · Espera aprovação (fala de dinheiro ou promessa)
          </span>
        )}
      </span>
      {editando ? (
        <FormularioDoExemplo
          atual={x}
          rotulo="Salvar"
          aoCancelar={() => setEditando(false)}
          aoSalvar={async (corpo) => {
            if (await aoSalvar(corpo)) setEditando(false);
          }}
        />
      ) : (
        <>
          <p className="whitespace-pre-wrap text-texto-2">
            <span className="font-medium">Pedido: </span>
            {x.pedido}
          </p>
          <p className="whitespace-pre-wrap">
            <span className="font-medium">Boa resposta: </span>
            {x.resposta}
          </p>
          <div className="flex flex-wrap gap-2">
            {espera && podeAprovar && (
              <Button size="pequeno" onClick={aoAprovar}>
                Aprovar
              </Button>
            )}
            <Button size="pequeno" variant="fantasma" onClick={() => setEditando(true)}>
              Editar
            </Button>
            <Button size="pequeno" variant="fantasma" onClick={aoApagar}>
              Apagar
            </Button>
          </div>
        </>
      )}
    </li>
  );
}

function FormularioDoExemplo({
  atual,
  rotulo,
  aoCancelar,
  aoSalvar,
}: {
  atual?: { pedido: string; resposta: string };
  rotulo: string;
  aoCancelar: () => void;
  aoSalvar: (corpo: { pedido: string; resposta: string }) => Promise<void>;
}) {
  const [pedido, setPedido] = useState(atual?.pedido ?? "");
  const [resposta, setResposta] = useState(atual?.resposta ?? "");
  const id = atual ? "editar" : "novo";
  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void aoSalvar({ pedido: pedido.trim(), resposta: resposta.trim() });
      }}
    >
      <label htmlFor={`pedido-${id}`} className="text-sm font-medium">
        Pedido
      </label>
      <textarea
        id={`pedido-${id}`}
        value={pedido}
        onChange={(e) => setPedido(e.target.value)}
        rows={2}
        maxLength={2000}
        required
        className="rounded-md border border-linha bg-fundo p-2 text-sm"
      />
      <label htmlFor={`resposta-${id}`} className="text-sm font-medium">
        Boa resposta
      </label>
      <textarea
        id={`resposta-${id}`}
        value={resposta}
        onChange={(e) => setResposta(e.target.value)}
        rows={4}
        maxLength={4000}
        required
        className="rounded-md border border-linha bg-fundo p-2 text-sm"
      />
      <div className="flex gap-2">
        <Button type="submit" size="pequeno" disabled={!pedido.trim() || !resposta.trim()}>
          {rotulo}
        </Button>
        <Button type="button" size="pequeno" variant="fantasma" onClick={aoCancelar}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
