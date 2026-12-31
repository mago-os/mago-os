/**
 * O Google Agenda falso, para os testes e o ambiente local (M13-02, decisão 0153). Guarda as agendas e os eventos de
 * cada conta em memória, com versão (etag), ordem das mudanças (para o syncToken) e as ocorrências mudadas de uma
 * série. O teste mexe por `mudarNoGoogle`, `criarNoGoogle` e `apagarNoGoogle`, como a pessoa mexeria no Google.
 */
import { PROVEDOR_GOOGLE_AGENDA } from "@mago-os/contratos";
import { type ControleDoProvedorFalso, provedorFalso } from "../falso.ts";
import type { CamadaDaAgenda } from "../provedores/google.ts";
import { PERMISSOES_DO_GOOGLE_AGENDA } from "../provedores/google.ts";
import { type Credencial, ErroDeAutorizacao, ErroDoProvedorFora } from "../provedores.ts";
import {
  type AgendaNoGoogle,
  type ApiDaAgenda,
  type EventoNoGoogle,
  PontoDaLeituraVencido,
  RecusaDoGoogle,
} from "./api.ts";

interface AgendaFalsa {
  info: AgendaNoGoogle;
  eventos: Map<string, EventoNoGoogle & { _seq: number }>;
}

export class GoogleFalso {
  readonly contas = new Map<string, Map<string, AgendaFalsa>>();
  /** As ocorrências que `ocorrencias` devolve, por série (o teste preenche para a repetição que o Mago OS não guarda). */
  readonly instancias = new Map<string, EventoNoGoogle[]>();
  /** M13-05: os canais de aviso abertos (id do canal: a agenda e o segredo), e com true o Google recusa abrir. */
  readonly canais = new Map<string, { agenda: string; segredo: string }>();
  recusarCanais = false;
  /** Com true, o próximo syncToken usado responde 410. */
  vencerPontos = false;
  /** O que o Mago OS mandou, para o teste conferir. */
  readonly chamadas: { metodo: string; agenda: string; id?: string; corpo?: unknown }[] = [];
  private seq = 0;
  private ids = 0;
  private readonly controle: ControleDoProvedorFalso;

  constructor(controle: ControleDoProvedorFalso) {
    this.controle = controle;
  }

  /** Cria a conta com a agenda principal (id = o e-mail, como no Google) e outras, se vierem. */
  conta(conta: string, outras: Partial<AgendaNoGoogle>[] = [], fuso = "America/Sao_Paulo"): void {
    const agendas = new Map<string, AgendaFalsa>();
    agendas.set(conta, {
      info: {
        id: conta,
        summary: conta,
        primary: true,
        accessRole: "owner",
        timeZone: fuso,
        backgroundColor: "#4285f4",
      },
      eventos: new Map(),
    });
    for (const a of outras) {
      const id = a.id ?? `agenda-${++this.ids}@group.calendar.google.com`;
      agendas.set(id, {
        info: { summary: id, accessRole: "owner", timeZone: fuso, ...a, id },
        eventos: new Map(),
      });
    }
    this.contas.set(conta, agendas);
  }

  agenda(conta: string, agenda: string): AgendaFalsa {
    const a = this.contas.get(conta)?.get(agenda);
    if (!a) throw new RecusaDoGoogle(404, "O Google recusou: notFound.");
    return a;
  }

  evento(conta: string, agenda: string, id: string): (EventoNoGoogle & { _seq: number }) | undefined {
    return this.agenda(conta, agenda).eventos.get(id);
  }

  eventos(conta: string, agenda: string): EventoNoGoogle[] {
    return [...this.agenda(conta, agenda).eventos.values()];
  }

  private gravar(conta: string, agenda: string, e: EventoNoGoogle): EventoNoGoogle {
    const seq = ++this.seq;
    const gravado = { ...e, etag: `"${seq}"`, updated: new Date(Date.now() + seq).toISOString(), _seq: seq };
    this.agenda(conta, agenda).eventos.set(e.id, gravado);
    const { _seq, ...sem } = gravado;
    return structuredClone(sem);
  }

  /** A pessoa cria um evento no Google (com convidados de fora, se quiser). */
  criarNoGoogle(conta: string, agenda: string, e: Partial<EventoNoGoogle>): EventoNoGoogle {
    const id = e.id ?? `g${++this.ids}`;
    return this.gravar(conta, agenda, {
      status: "confirmed",
      organizer: { self: true, email: conta },
      ...e,
      id,
      iCalUID: e.iCalUID ?? `${id}@google.com`,
      etag: "",
      updated: "",
    });
  }

  /** A pessoa muda um evento (ou uma ocorrência de série, pelo id `<série>_<começo>`) no Google. */
  mudarNoGoogle(conta: string, agenda: string, id: string, mudanca: Partial<EventoNoGoogle>): EventoNoGoogle {
    const atual = this.evento(conta, agenda, id) ?? this.excecaoNova(conta, agenda, id);
    return this.gravar(conta, agenda, { ...atual, ...mudanca, id });
  }

  apagarNoGoogle(conta: string, agenda: string, id: string): void {
    const atual = this.evento(conta, agenda, id) ?? this.excecaoNova(conta, agenda, id);
    this.gravar(conta, agenda, { ...atual, status: "cancelled" });
  }

  /** A ocorrência de uma série que ainda não foi mudada: `<série>_AAAAMMDD` ou `<série>_AAAAMMDDTHHMMSSZ`. */
  private excecaoNova(conta: string, agenda: string, id: string): EventoNoGoogle {
    const m = /^(.+)_(\d{8})(T\d{6}Z)?$/.exec(id);
    const serie = m ? this.evento(conta, agenda, m[1] as string) : undefined;
    if (!m || !serie) throw new RecusaDoGoogle(404, "O Google recusou: notFound.");
    const d = m[2] as string;
    const dia = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
    const original = m[3]
      ? {
          dateTime: `${dia}T${m[3].slice(1, 3)}:${m[3].slice(3, 5)}:${m[3].slice(5, 7)}Z`,
          ...(serie.start?.timeZone ? { timeZone: serie.start.timeZone } : {}),
        }
      : { date: dia };
    const { recurrence, _seq, ...base } = serie;
    return { ...base, id, recurringEventId: serie.id, originalStartTime: original };
  }

  private conferir(cred: Credencial): string {
    if (this.controle.foraDoAr) throw new ErroDoProvedorFora("O Google falso está fora do ar.");
    if (!this.controle.validos.has(String(cred.renovacao ?? "")))
      throw new ErroDeAutorizacao("O Google recusou a autorização. Reconecte a conta.");
    return String(cred.conta ?? "");
  }

  api(): ApiDaAgenda {
    return {
      listarAgendas: async (cred) => {
        const conta = this.conferir(cred);
        return [...(this.contas.get(conta)?.values() ?? [])].map((a) => structuredClone(a.info));
      },
      listarEventos: async (cred, agenda, p) => {
        const conta = this.conferir(cred);
        const todos = [...this.agenda(conta, agenda).eventos.values()];
        let itens: (EventoNoGoogle & { _seq: number })[];
        if (p.ponto) {
          if (this.vencerPontos) {
            this.vencerPontos = false;
            throw new PontoDaLeituraVencido();
          }
          const desde = Number(p.ponto.slice(1));
          itens = todos.filter((e) => e._seq > desde);
        } else if (p.ocorrencias) {
          itens = todos.filter((e) => e.status !== "cancelled" && !e.recurrence);
          const de = p.de ? Date.parse(p.de) : -Infinity;
          const ate = p.ate ? Date.parse(p.ate) : Infinity;
          itens = itens.filter((e) => {
            const ini = Date.parse(e.start?.dateTime ?? `${e.start?.date}T00:00:00Z`);
            return ini < ate && ini >= de - 86_400_000 * 15;
          });
        } else itens = todos.filter((e) => e.status !== "cancelled");
        itens.sort((a, b) => a._seq - b._seq);
        const ponto = `t${this.seq}`;
        return {
          itens: itens.map(({ _seq, ...e }) => structuredClone(e)),
          proximaPagina: null,
          pontoDaLeitura: p.ocorrencias ? null : ponto,
        };
      },
      buscar: async (cred, agenda, id) => {
        const conta = this.conferir(cred);
        const e = this.evento(conta, agenda, id);
        if (!e) return null;
        const { _seq, ...sem } = e;
        return structuredClone(sem);
      },
      ocorrencias: async (cred, _agenda, eventoId) => {
        this.conferir(cred);
        return structuredClone(this.instancias.get(eventoId) ?? []);
      },
      importar: async (cred, agenda, corpo) => {
        const conta = this.conferir(cred);
        this.chamadas.push({ metodo: "importar", agenda, corpo: structuredClone(corpo) });
        const existente = [...this.agenda(conta, agenda).eventos.values()].find(
          (e) => e.iCalUID === corpo.iCalUID && !e.recurringEventId,
        );
        const id = existente?.id ?? `m${++this.ids}`;
        return this.gravar(conta, agenda, {
          ...(existente ?? {}),
          status: "confirmed",
          organizer: { self: true, email: conta },
          ...corpo,
          id,
          iCalUID: corpo.iCalUID ?? `${id}@google.com`,
          etag: "",
          updated: "",
        } as EventoNoGoogle);
      },
      mudar: async (cred, agenda, id, corpo) => {
        const conta = this.conferir(cred);
        this.chamadas.push({ metodo: "mudar", agenda, id, corpo: structuredClone(corpo) });
        const atual = this.evento(conta, agenda, id) ?? this.excecaoNova(conta, agenda, id);
        if (atual.organizer && atual.organizer.self === false && (corpo.start || corpo.summary))
          throw new RecusaDoGoogle(403, "O Google recusou: forbiddenForNonOrganizer.");
        return this.gravar(conta, agenda, { ...atual, ...corpo, id } as EventoNoGoogle);
      },
      apagar: async (cred, agenda, id) => {
        const conta = this.conferir(cred);
        this.chamadas.push({ metodo: "apagar", agenda, id });
        const atual = this.evento(conta, agenda, id);
        if (atual?.status === "cancelled") return;
        if (!atual) {
          try {
            this.gravar(conta, agenda, { ...this.excecaoNova(conta, agenda, id), status: "cancelled" });
          } catch {
            /* já não existe: não é erro */
          }
          return;
        }
        this.gravar(conta, agenda, { ...atual, status: "cancelled" });
      },
      vigiar: async (cred, agenda, canal) => {
        this.conferir(cred);
        this.chamadas.push({ metodo: "vigiar", agenda, id: canal.id, corpo: { endereco: canal.endereco } });
        if (this.recusarCanais) throw new RecusaDoGoogle(403, "O Google recusou: insufficientPermissions.");
        this.canais.set(canal.id, { agenda, segredo: canal.segredo });
        return { idDoRecurso: `recurso-${canal.id}`, venceEm: new Date(Date.now() + canal.segundos * 1000) };
      },
      pararDeVigiar: async (cred, canal) => {
        this.conferir(cred);
        this.chamadas.push({ metodo: "pararDeVigiar", agenda: "", id: canal.id });
        this.canais.delete(canal.id);
      },
    };
  }
}

/** O provedor do Google Agenda falso: o login e a saúde do provedor falso, com a agenda em memória. */
export function googleAgendaFalso(controle: ControleDoProvedorFalso, google: GoogleFalso): CamadaDaAgenda {
  return {
    ...provedorFalso(controle, { id: PROVEDOR_GOOGLE_AGENDA, nome: "Google Agenda" }),
    tipos: ["pessoa"],
    formas: ["login"],
    permissoes: PERMISSOES_DO_GOOGLE_AGENDA,
    agenda: google.api(),
  };
}
