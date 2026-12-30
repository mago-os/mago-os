/**
 * Expediente, ausências e feriados (M13-03, decisão 0154). O editor da semana (com o almoço) serve ao expediente de
 * cada pessoa, no Perfil, e ao padrão da empresa, em Dados da empresa. A API confere quem pode mudar.
 */
import {
  type AgendaDaEmpresa,
  type Ausencia,
  type Expediente,
  type ExpedienteDaPessoa,
  LEMBRETES_PADRAO_AO_CONTATO,
} from "@mago-os/contratos";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { Lembretes } from "./Agenda";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;
const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const hora = "h-9 rounded-md border border-linha bg-cartao px-2";
const dataCurta = (dia: string) => dia.split("-").reverse().join("/");

function useCarregar<T>(caminho: string) {
  const [dados, setDados] = useState<T | null>(null);
  const carregar = useCallback(async () => {
    const r = await pedir<T>("GET", caminho);
    setDados(r.dados ?? null);
  }, [caminho]);
  useEffect(() => {
    void carregar();
  }, [carregar]);
  return { dados, carregar };
}

/** Lê a semana do formulário: cada dia marcado, com o começo, o fim e o almoço (que divide o dia em dois). */
export function lerSemana(f: FormData, prefixo: string): Expediente {
  const semana: Expediente = {};
  DIAS.forEach((_, i) => {
    if (f.get(`${prefixo}-dia-${i}`) !== "on") return;
    const inicio = String(f.get(`${prefixo}-inicio-${i}`));
    const fim = String(f.get(`${prefixo}-fim-${i}`));
    const pausaInicio = String(f.get(`${prefixo}-pausa-inicio-${i}`) ?? "");
    const pausaFim = String(f.get(`${prefixo}-pausa-fim-${i}`) ?? "");
    semana[String(i)] =
      pausaInicio && pausaFim
        ? [
            [inicio, pausaInicio],
            [pausaFim, fim],
          ]
        : [[inicio, fim]];
  });
  return semana;
}

/** A semana, com um dia por linha: trabalha, das tantas às tantas, com o almoço. */
export function Semana({ valor, prefixo, pode }: { valor: Expediente; prefixo: string; pode: boolean }) {
  return (
    <div className="grid gap-2">
      {DIAS.map((nome, i) => {
        const intervalos = valor[String(i)] ?? [];
        const primeiro = intervalos[0];
        const ultimo = intervalos[intervalos.length - 1];
        return (
          <div key={nome} className="flex flex-wrap items-center gap-2 text-sm">
            <label className="inline-flex w-24 items-center gap-1.5">
              <input
                type="checkbox"
                name={`${prefixo}-dia-${i}`}
                defaultChecked={intervalos.length > 0}
                disabled={!pode}
              />
              {nome}
            </label>
            <input
              aria-label={`Início, ${nome}`}
              type="time"
              name={`${prefixo}-inicio-${i}`}
              className={hora}
              defaultValue={primeiro?.[0] ?? "09:00"}
              disabled={!pode}
            />
            <span>às</span>
            <input
              aria-label={`Fim, ${nome}`}
              type="time"
              name={`${prefixo}-fim-${i}`}
              className={hora}
              defaultValue={ultimo?.[1] === "24:00" ? "23:59" : (ultimo?.[1] ?? "18:00")}
              disabled={!pode}
            />
            <span className="text-texto-2">almoço</span>
            <input
              aria-label={`Começo do almoço, ${nome}`}
              type="time"
              name={`${prefixo}-pausa-inicio-${i}`}
              className={hora}
              defaultValue={intervalos.length > 1 ? primeiro?.[1] : ""}
              disabled={!pode}
            />
            <input
              aria-label={`Fim do almoço, ${nome}`}
              type="time"
              name={`${prefixo}-pausa-fim-${i}`}
              className={hora}
              defaultValue={intervalos.length > 1 ? ultimo?.[0] : ""}
              disabled={!pode}
            />
          </div>
        );
      })}
    </div>
  );
}

/** O expediente da pessoa (ou de quem ela cuida, com ?pessoa=), as ausências e se ela segue os feriados. */
export function MeuExpediente({ pessoaId }: { pessoaId?: string }) {
  const sufixo = pessoaId ? `?pessoa=${pessoaId}` : "";
  const expediente = useCarregar<ExpedienteDaPessoa>(`/agenda/expediente${sufixo}`);
  const ausencias = useCarregar<{ ausencias: Ausencia[]; podeMudar: boolean }>(`/agenda/ausencias${sufixo}`);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [versao, setVersao] = useState(0);
  const e = expediente.dados;
  if (!e) return null;

  async function salvar(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const r = await pedir("POST", `/agenda/expediente${sufixo}`, {
      expediente: lerSemana(f, "expediente"),
      segueFeriados: f.get("segue-feriados") === "on",
    });
    setMensagem(
      r.ok ? { tipo: "ok", texto: "Expediente salvo." } : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    await expediente.carregar();
    setVersao((v) => v + 1);
  }

  async function voltarAoPadrao() {
    const r = await pedir("POST", `/agenda/expediente${sufixo}`, { expediente: null });
    setMensagem(
      r.ok
        ? { tipo: "ok", texto: "Voltou ao expediente da empresa." }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    await expediente.carregar();
    setVersao((v) => v + 1);
  }

  async function ausencia(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const form = ev.currentTarget;
    const f = new FormData(form);
    const motivo = String(f.get("motivo") ?? "").trim();
    const r = await pedir("POST", "/agenda/ausencias", {
      ...(pessoaId ? { pessoaId } : {}),
      de: String(f.get("de")),
      ate: String(f.get("ate") || f.get("de")),
      ...(motivo ? { motivo } : {}),
    });
    setMensagem(
      r.ok ? { tipo: "ok", texto: "Ausência marcada." } : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    if (r.ok) form.reset();
    void ausencias.carregar();
  }

  return (
    <Card className="gap-3">
      <CardTitulo>Expediente</CardTitulo>
      <CardDescricao>
        Quando você trabalha, no seu fuso ({e.fuso}). A agenda avisa quando alguém marca algo fora dele, num
        feriado ou numa ausência, e a sugestão de horários e o SDR só oferecem horários dentro dele.
        {e.usaOPadrao ? " Agora vale o expediente da empresa." : ""}
      </CardDescricao>
      {mensagem && <Aviso {...mensagem} />}
      <form key={versao} className="grid gap-3" onSubmit={(ev) => void salvar(ev)}>
        <Semana valor={e.expediente} prefixo="expediente" pode={e.podeMudar} />
        <label className="inline-flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="segue-feriados"
            defaultChecked={e.segueFeriados}
            disabled={!e.podeMudar}
          />
          Folgo nos feriados da empresa
        </label>
        {e.podeMudar && (
          <div className="flex flex-wrap gap-2">
            <Button type="submit">Salvar expediente</Button>
            {!e.usaOPadrao && (
              <Button type="button" variant="contorno" onClick={() => void voltarAoPadrao()}>
                Usar o da empresa
              </Button>
            )}
          </div>
        )}
      </form>

      <h3 className="mt-2 text-sm font-semibold">Ausências</h3>
      <CardDescricao>
        Férias, folgas e viagens. Os colegas veem só "Ausente"; o motivo, só o gestor e o administrador.
      </CardDescricao>
      <ul className="grid gap-1 text-sm">
        {(ausencias.dados?.ausencias ?? []).map((a) => (
          <li key={a.id} className="flex items-center gap-2">
            <span className="flex-1">
              {a.de === a.ate ? dataCurta(a.de) : `${dataCurta(a.de)} a ${dataCurta(a.ate)}`}
              {a.motivo ? ` · ${a.motivo}` : ""}
            </span>
            {ausencias.dados?.podeMudar && (
              <Button
                size="pequeno"
                variant="fantasma"
                onClick={async () => {
                  await pedir("DELETE", `/agenda/ausencias/${a.id}`);
                  void ausencias.carregar();
                }}
              >
                Tirar
              </Button>
            )}
          </li>
        ))}
        {(ausencias.dados?.ausencias ?? []).length === 0 && (
          <li className="text-texto-2">Nenhuma ausência marcada.</li>
        )}
      </ul>
      {ausencias.dados?.podeMudar && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(ev) => void ausencia(ev)}>
          <Campo id="ausencia-de" name="de" type="date" rotulo="De" required />
          <Campo id="ausencia-ate" name="ate" type="date" rotulo="Até" />
          <Campo id="ausencia-motivo" name="motivo" rotulo="Motivo (opcional)" maxLength={200} />
          <Button type="submit" variant="contorno">
            Marcar ausência
          </Button>
        </form>
      )}
    </Card>
  );
}

/** O expediente padrão da empresa e os feriados (Dados da empresa). */
export function AgendaDaEmpresaCard({ podeEditar }: { podeEditar: boolean }) {
  const [ano, setAno] = useState(new Date().getFullYear());
  const { dados, carregar } = useCarregar<AgendaDaEmpresa>(`/empresa/agenda?ano=${ano}`);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [versao, setVersao] = useState(0);
  if (!dados) return null;

  async function salvar(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const r = await pedir("POST", "/empresa/agenda/expediente-padrao", {
      expedientePadrao: lerSemana(new FormData(ev.currentTarget), "padrao"),
    });
    setMensagem(
      r.ok
        ? { tipo: "ok", texto: "Expediente da empresa salvo." }
        : { tipo: "erro", texto: r.mensagem ?? "" },
    );
    await carregar();
    setVersao((v) => v + 1);
  }

  async function feriado(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const form = ev.currentTarget;
    const f = new FormData(form);
    const r = await pedir("POST", "/empresa/agenda/feriados", {
      dia: String(f.get("dia")),
      nome: String(f.get("nome")).trim(),
    });
    setMensagem(r.ok ? null : { tipo: "erro", texto: r.mensagem ?? "" });
    if (r.ok) form.reset();
    void carregar();
  }

  return (
    <Card className="gap-3">
      <CardTitulo>Expediente e feriados</CardTitulo>
      <CardDescricao>
        O expediente de quem não preencheu o seu, no fuso de cada pessoa
        {dados.padraoDoAtendimento ? " (agora, o mesmo horário do atendimento)" : ""}. Os feriados valem para
        a agenda e para os prazos do atendimento; os nacionais entram sozinhos a cada ano.
      </CardDescricao>
      {mensagem && <Aviso {...mensagem} />}
      <form key={versao} className="grid gap-3" onSubmit={(ev) => void salvar(ev)}>
        <Semana valor={dados.expedientePadrao} prefixo="padrao" pode={podeEditar} />
        {podeEditar && (
          <div>
            <Button type="submit">Salvar expediente da empresa</Button>
          </div>
        )}
      </form>

      <div className="mt-2 grid gap-2 text-sm">
        <h3 className="font-semibold">Lembretes aos clientes nas reuniões</h3>
        <p className="text-texto-2">
          Os lembretes que o cliente convidado para uma reunião recebe, quando o evento não escolhe outros.
        </p>
        {podeEditar ? (
          <Lembretes
            padrao
            valor={dados.lembretesAoContato ?? LEMBRETES_PADRAO_AO_CONTATO}
            aoMudar={async (v) => {
              const r = await pedir("POST", "/empresa/agenda/lembretes-ao-contato", {
                lembretesAoContato: v,
              });
              setMensagem(
                r.ok
                  ? { tipo: "ok", texto: "Lembretes aos clientes salvos." }
                  : { tipo: "erro", texto: r.mensagem ?? "" },
              );
              void carregar();
            }}
          />
        ) : (
          <p>
            {(dados.lembretesAoContato ?? LEMBRETES_PADRAO_AO_CONTATO).minutos
              .map((m) => (m >= 1440 ? `${m / 1440} dia(s)` : m >= 60 ? `${m / 60} hora(s)` : `${m} minutos`))
              .join(" e ")}{" "}
            antes
          </p>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-end gap-2">
        <h3 className="text-sm font-semibold">Feriados de</h3>
        <Campo
          id="feriados-da-empresa-ano"
          type="number"
          rotulo="Ano"
          min={2020}
          max={2100}
          value={ano}
          onChange={(ev) => setAno(Number(ev.target.value))}
          className="w-28"
        />
      </div>
      <ul className="grid gap-1 text-sm">
        {dados.feriados.map((f) => (
          <li key={f.id} className="flex items-center gap-2">
            <span className="flex-1">
              {dataCurta(f.dia)} · {f.nome}
            </span>
            {podeEditar && (
              <Button
                size="pequeno"
                variant="fantasma"
                onClick={async () => {
                  await pedir("DELETE", `/empresa/agenda/feriados/${f.id}`);
                  void carregar();
                }}
              >
                Tirar
              </Button>
            )}
          </li>
        ))}
        {dados.feriados.length === 0 && <li className="text-texto-2">Nenhum feriado nesse ano.</li>}
      </ul>
      {podeEditar && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(ev) => void feriado(ev)}>
          <Campo id="feriado-da-empresa-dia" name="dia" type="date" rotulo="Dia" required />
          <Campo id="feriado-da-empresa-nome" name="nome" rotulo="Nome" required maxLength={80} />
          <Button type="submit" variant="contorno">
            Acrescentar feriado
          </Button>
        </form>
      )}
    </Card>
  );
}
