/**
 * Agentes › Memória › Achados da madrugada (M12-05, decisão 0124): o que a manutenção da noite achou. Nada muda
 * sozinho: contatos repetidos (juntar ou descartar), contradições das fichas, compromissos vencidos e memórias para
 * revisar. O administrador escolhe quem recebe o aviso (sem ninguém, os administradores).
 */
import type { AchadosDaMemoria as Achados } from "@mago-os/contratos";
import { useCallback, useEffect, useState } from "react";
import { SugerirCorrecao } from "@/componentes/SugerirCorrecao";
import { Button } from "@/componentes/ui/button";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { usePessoas } from "./Tarefas";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

export function AchadosDaMemoria({ ehAdministrador }: { ehAdministrador: boolean }) {
  const pessoas = usePessoas();
  const [achados, setAchados] = useState<Achados | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);

  const carregar = useCallback(async () => {
    const r = await pedir<Achados>("GET", "/memorias/achados");
    setAchados(r.dados ?? null);
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  // Quem não cuida da memória da empresa toda não vê a seção.
  if (!achados) return null;

  async function descartar(id: string) {
    const r = await pedir("POST", `/memorias/achados/repetidos/${id}/descartar`, {});
    setMensagem(
      r.ok
        ? { tipo: "ok", texto: "Sugestão descartada. Não volta." }
        : { tipo: "erro", texto: r.mensagem ?? "Não deu certo." },
    );
    void carregar();
  }
  async function escolher(pessoaId: string) {
    const r = await pedir("POST", "/memorias/responsavel", { pessoaId: pessoaId || null });
    setMensagem(
      r.ok
        ? { tipo: "ok", texto: "Responsável guardado." }
        : { tipo: "erro", texto: r.mensagem ?? "Não deu certo." },
    );
    void carregar();
  }

  const nada =
    achados.repetidos.length === 0 &&
    achados.contradicoes.length === 0 &&
    achados.compromissosVencidos.length === 0 &&
    achados.memoriasEmContradicao === 0 &&
    achados.memoriasParaRevisar === 0 &&
    achados.memoriasVencidas === 0;

  return (
    <section id="achados" aria-label="Achados da madrugada" className="grid gap-3 rounded-lg border p-4">
      <div className="grid gap-1">
        <h2 className="text-lg font-semibold">Achados da madrugada</h2>
        <p className="text-sm text-texto-2">
          Toda noite o sistema revisa a memória e só aponta o que achou. Nada é mudado sem uma pessoa decidir.
          {achados.ultimaManutencao &&
            ` Última revisão: ${new Date(`${achados.ultimaManutencao}T12:00:00`).toLocaleDateString("pt-BR")}.`}
        </p>
      </div>
      {mensagem && <Aviso {...mensagem} />}

      {ehAdministrador && (
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Responsável pela memória (recebe o aviso)</span>
          <select
            className="h-9 rounded-md border bg-fundo px-2"
            value={achados.responsavelId ?? ""}
            onChange={(e) => void escolher(e.target.value)}
          >
            <option value="">Os administradores</option>
            {pessoas.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
          </select>
        </label>
      )}

      {nada && <p className="text-sm text-texto-2">Nada para decidir agora.</p>}

      {achados.repetidos.length > 0 && (
        <div className="grid gap-2">
          <h3 className="font-medium">Contatos que parecem o mesmo ({achados.repetidos.length})</h3>
          <ul className="grid gap-2">
            {achados.repetidos.map((s) => {
              const [a, b] = s.contatos;
              if (!a || !b) return null;
              return (
                <li key={s.id} className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm">
                  <span className="grow">
                    <a className="underline" href={`/contatos/${a.id}`}>
                      {a.nome}
                    </a>
                    {" e "}
                    <a className="underline" href={`/contatos/${b.id}`}>
                      {b.nome}
                    </a>
                    <span className="text-texto-2">
                      {s.motivo === "identificador"
                        ? " (mesmo e-mail ou telefone)"
                        : " (nome quase igual e mais uma pista)"}
                    </span>
                  </span>
                  <a
                    className="rounded-md border px-2 py-1 font-medium hover:bg-fundo-2"
                    href={`/contatos/${a.id}?juntar=${b.id}`}
                  >
                    Juntar
                  </a>
                  <Button size="pequeno" variant="fantasma" onClick={() => void descartar(s.id)}>
                    Não são o mesmo
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {achados.contradicoes.length > 0 && (
        <div className="grid gap-2">
          <h3 className="font-medium">Contradições nas fichas ({achados.contradicoes.length})</h3>
          <ul className="grid gap-1 text-sm">
            {achados.contradicoes.map((p, i) => (
              <li key={`${p.contatoId}-${i}`} className="grid gap-1">
                <span>
                  <a className="underline" href={`/contatos/${p.contatoId}`}>
                    {p.nome}
                  </a>
                  : {p.texto}
                </span>
                <SugerirCorrecao contatoId={p.contatoId} ponto={p.texto} fatoId={null} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {achados.compromissosVencidos.length > 0 && (
        <div className="grid gap-2">
          <h3 className="font-medium">Compromissos vencidos ({achados.compromissosVencidos.length})</h3>
          <ul className="grid gap-1 text-sm">
            {achados.compromissosVencidos.map((p, i) => (
              <li key={`${p.contatoId}-${i}`}>
                <a className="underline" href={`/contatos/${p.contatoId}`}>
                  {p.nome}
                </a>
                : {p.texto}
              </li>
            ))}
          </ul>
        </div>
      )}

      {(achados.memoriasEmContradicao > 0 ||
        achados.memoriasParaRevisar > 0 ||
        achados.memoriasVencidas > 0) && (
        <ul className="grid gap-1 text-sm">
          {achados.memoriasEmContradicao > 0 && (
            <li>
              {achados.memoriasEmContradicao} memória(s) esperando aprovação por contradizer outra (veja
              acima).
            </li>
          )}
          {achados.memoriasParaRevisar > 0 && (
            <li>
              {achados.memoriasParaRevisar} memória(s) há mais de 12 meses sem mudar: marque "Só as para
              revisar".
            </li>
          )}
          {achados.memoriasVencidas > 0 && (
            <li>
              {achados.memoriasVencidas} memória(s) já passaram da data e saíram do que os agentes usam.
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
