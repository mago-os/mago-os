/**
 * Dados da empresa (M3-11): todos veem; o administrador (ou quem ele liberar) muda nome, nome legal, tipo e
 * documento, telefone, e-mail para os clientes (M10-13), fuso e idioma. Mudar o documento pede o segundo fator de novo.
 */
import {
  type DadosDaEmpresa as Dados,
  ICONES_DO_BOTAO_DO_MAGO,
  normalizarDocumento,
  type PedidoDeDadosDaEmpresa,
  TAMANHO_MAXIMO_DO_LOGO,
  TEXTO_PADRAO_DO_BOTAO_DO_MAGO,
  TIPOS_DE_LOGO,
} from "@mago-os/contratos";
import { useCallback, useEffect, useRef, useState } from "react";
import { type EmpresaMinha, listarEmpresas } from "@/acesso";
import { IconeDoBotao, NOMES_DOS_ICONES, QuadradoDaEmpresa } from "@/componentes/MarcaDaEmpresa";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { Card, CardDescricao, CardTitulo } from "@/componentes/ui/card";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { ConfirmarSegundoFator } from "./DoisFatores";
import { AgendaDaEmpresaCard } from "./Expediente";
import { FUSOS, IDIOMAS } from "./Perfil";

type Mensagem = { texto: string; tipo: "erro" | "ok" } | null;

const seletor = "h-11 rounded-md border border-linha bg-cartao px-3 text-base disabled:opacity-60";

export function DadosDaEmpresa() {
  const [dados, setDados] = useState<Dados | null>(null);
  const [form, setForm] = useState<PedidoDeDadosDaEmpresa | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [confirmar, setConfirmar] = useState(false);

  const carregar = useCallback(async () => {
    const r = await pedir<Dados>("GET", "/empresa/dados");
    if (!r.ok || !r.dados) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    setDados(r.dados);
    setForm({
      nome: r.dados.nome,
      tipo: r.dados.tipo,
      documento: r.dados.documento,
      nomeLegal: r.dados.nomeLegal,
      fusoHorario: r.dados.fusoHorario,
      idioma: r.dados.idioma,
      telefone: r.dados.telefone,
      email: r.dados.email,
    });
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function salvar() {
    if (!form) return;
    const corpo: PedidoDeDadosDaEmpresa = {
      ...form,
      // O CPF mascarado (de quem não vê dados sensíveis) volta como veio: o servidor entende que não mudou.
      documento: form.documento
        ? form.documento.includes("*")
          ? form.documento
          : normalizarDocumento(form.documento)
        : null,
      nomeLegal: form.nomeLegal?.trim() || null,
      telefone: form.telefone?.trim() || null,
      email: form.email?.trim().toLowerCase() || null,
    };
    const r = await pedir<Dados & { code?: string }>("POST", "/empresa/dados", corpo);
    if (!r.ok) {
      if (r.codigo === "CONFIRMACAO_NECESSARIA") return setConfirmar(true);
      return setMensagem({ tipo: "erro", texto: r.mensagem || "Confira os campos e tente de novo." });
    }
    setMensagem({ tipo: "ok", texto: "Dados da empresa salvos." });
    void carregar();
  }

  if (confirmar) {
    return (
      <ConfirmarSegundoFator
        aoConfirmar={() => {
          setConfirmar(false);
          void salvar();
        }}
      />
    );
  }
  if (!dados || !form) {
    return (
      <main className="px-4 py-8 text-sm text-texto-2">
        {mensagem ? <Aviso {...mensagem} /> : "Carregando..."}
      </main>
    );
  }
  const travado = !dados.podeEditar;
  const mudar = (campo: keyof PedidoDeDadosDaEmpresa, valor: string | null) =>
    setForm((f) => (f ? { ...f, [campo]: valor } : f));

  return (
    <main className="mx-auto grid max-w-2xl gap-4 px-4 py-5 md:py-8">
      <h1 className="text-2xl font-bold tracking-tight">Dados da empresa</h1>
      <Card className="gap-4">
        <CardTitulo>Conta</CardTitulo>
        <CardDescricao>
          {travado
            ? "Só o administrador muda os dados da empresa."
            : "O fuso vale para os prazos e as recorrências marcados daqui em diante. Mudar o documento pede a confirmação do segundo fator."}
        </CardDescricao>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void salvar();
          }}
        >
          <fieldset disabled={travado} className="grid gap-3">
            <Campo
              id="empresa-nome"
              rotulo="Nome no Mago OS"
              value={form.nome}
              onChange={(e) => mudar("nome", e.target.value)}
              required
              maxLength={200}
            />
            <div className="grid gap-1.5">
              <label htmlFor="empresa-tipo" className="text-sm font-medium">
                Tipo de conta
              </label>
              <select
                id="empresa-tipo"
                className={seletor}
                value={form.tipo ?? ""}
                onChange={(e) => {
                  const tipo = e.target.value === "" ? null : (e.target.value as "pf" | "pj");
                  setForm((f) => (f ? { ...f, tipo, documento: tipo ? f.documento : null } : f));
                }}
              >
                <option value="">Ainda não informado</option>
                <option value="pj">Empresa (CNPJ)</option>
                <option value="pf">Pessoa física (CPF)</option>
              </select>
            </div>
            {form.tipo && (
              <Campo
                id="empresa-documento"
                rotulo={form.tipo === "pj" ? "CNPJ" : "CPF"}
                value={form.documento ?? ""}
                onChange={(e) => mudar("documento", e.target.value || null)}
                inputMode={form.tipo === "pf" ? "numeric" : "text"}
                maxLength={20}
              />
            )}
            <Campo
              id="empresa-nome-legal"
              rotulo={form.tipo === "pf" ? "Nome completo" : "Razão social"}
              value={form.nomeLegal ?? ""}
              onChange={(e) => mudar("nomeLegal", e.target.value)}
              maxLength={200}
            />
            <Campo
              id="empresa-telefone"
              rotulo="Telefone"
              type="tel"
              value={form.telefone ?? ""}
              onChange={(e) => mudar("telefone", e.target.value)}
              maxLength={25}
            />
            <div className="grid gap-1">
              <Campo
                id="empresa-email"
                rotulo="E-mail para os clientes"
                type="email"
                autoComplete="email"
                value={form.email ?? ""}
                onChange={(e) => mudar("email", e.target.value)}
                maxLength={254}
                aria-describedby="empresa-email-dica"
              />
              <p id="empresa-email-dica" className="text-sm text-texto-2">
                As respostas dos clientes aos e-mails de venda e de cobrança chegam aqui. Vazio, vão para quem
                cuida da conta.
              </p>
            </div>
            <div className="grid gap-1.5">
              <label htmlFor="empresa-fuso" className="text-sm font-medium">
                Fuso horário
              </label>
              <select
                id="empresa-fuso"
                className={seletor}
                value={form.fusoHorario}
                onChange={(e) => mudar("fusoHorario", e.target.value)}
              >
                {[...new Set([form.fusoHorario, ...FUSOS])].map((f) => (
                  <option key={f} value={f}>
                    {f.replace("_", " ")}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-1.5">
              <label htmlFor="empresa-idioma" className="text-sm font-medium">
                Idioma
              </label>
              <select
                id="empresa-idioma"
                className={seletor}
                value={form.idioma}
                onChange={(e) => mudar("idioma", e.target.value)}
              >
                {IDIOMAS.map(([valor, nome]) => (
                  <option key={valor} value={valor}>
                    {nome}
                  </option>
                ))}
              </select>
            </div>
          </fieldset>
          {mensagem && <Aviso {...mensagem} />}
          {!travado && (
            <Button type="submit" className="justify-self-start">
              Salvar
            </Button>
          )}
        </form>
      </Card>
      <AgendaDaEmpresaCard podeEditar={!travado} />
      {!travado && <MarcaDaEmpresa />}
    </main>
  );
}

/** Lê um arquivo como base64 (sem o começo "data:..."). */
function emBase64(arquivo: File): Promise<string> {
  return new Promise((resolver, rejeitar) => {
    const leitor = new FileReader();
    leitor.onload = () => resolver(String(leitor.result).replace(/^data:[^,]*,/, ""));
    leitor.onerror = () => rejeitar(leitor.error);
    leitor.readAsDataURL(arquivo);
  });
}

/**
 * Marca da empresa (M9-02, decisão 0070), só para quem pode editar: o logo do canto do menu (PNG, JPG ou WebP até
 * 1 MB) e o texto e o ícone do botão "Falar com o mago". Depois de salvar, a tela recarrega para o menu mostrar.
 */
function MarcaDaEmpresa() {
  const [empresa, setEmpresa] = useState<EmpresaMinha | null>(null);
  const [texto, setTexto] = useState("");
  const [icone, setIcone] = useState("mago");
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [enviando, setEnviando] = useState(false);
  const arquivo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void listarEmpresas().then((l) => {
      const ativa = (l ?? []).find((e) => e.ativa) ?? null;
      setEmpresa(ativa);
      setTexto(ativa?.botaoDoMago?.texto ?? "");
      setIcone(ativa?.botaoDoMago?.icone ?? "mago");
    });
  }, []);

  async function enviarLogo(f: File) {
    setMensagem(null);
    if (!(TIPOS_DE_LOGO as readonly string[]).includes(f.type))
      return setMensagem({ tipo: "erro", texto: "Use uma imagem PNG, JPG ou WebP." });
    if (f.size > TAMANHO_MAXIMO_DO_LOGO)
      return setMensagem({ tipo: "erro", texto: "O logo pode ter até 1 MB." });
    setEnviando(true);
    try {
      const r = await pedir<{ logo: string }>("POST", "/empresa/logo", { imagem: await emBase64(f) });
      if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
      window.location.reload();
    } catch {
      setMensagem({ tipo: "erro", texto: "Não deu para ler o arquivo. Escolha a imagem de novo." });
    } finally {
      setEnviando(false);
    }
  }

  async function tirarLogo() {
    const r = await pedir("POST", "/empresa/logo/remover", {});
    if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    window.location.reload();
  }

  async function salvarBotao(e: React.FormEvent) {
    e.preventDefault();
    const r = await pedir("POST", "/empresa/botao-do-mago", { texto: texto.trim() || null, icone });
    if (!r.ok) return setMensagem({ tipo: "erro", texto: r.mensagem ?? "" });
    window.location.reload();
  }

  if (!empresa) return null;
  return (
    <Card className="gap-4">
      <div className="grid gap-1">
        <CardTitulo>Marca no menu</CardTitulo>
        <CardDescricao>
          O logo aparece no canto do menu para todos da empresa. Sem logo, aparecem as iniciais.
        </CardDescricao>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <QuadradoDaEmpresa empresa={empresa} tamanho={56} />
        <input
          ref={arquivo}
          type="file"
          accept={TIPOS_DE_LOGO.join(",")}
          className="sr-only"
          aria-label="Arquivo do logo"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void enviarLogo(f);
            e.target.value = "";
          }}
        />
        <Button type="button" variant="contorno" disabled={enviando} onClick={() => arquivo.current?.click()}>
          {enviando ? "Conferindo..." : empresa.logo ? "Trocar logo" : "Enviar logo"}
        </Button>
        {empresa.logo && (
          <Button type="button" variant="fantasma" onClick={() => void tirarLogo()}>
            Tirar logo
          </Button>
        )}
        <span className="text-xs text-texto-2">PNG, JPG ou WebP, quadrado, até 1 MB.</span>
      </div>
      <form className="grid gap-3 border-t border-linha pt-4" onSubmit={(e) => void salvarBotao(e)}>
        <Campo
          id="texto-do-botao-do-mago"
          rotulo="Texto do botão de falar com o mago"
          value={texto}
          maxLength={30}
          placeholder={TEXTO_PADRAO_DO_BOTAO_DO_MAGO}
          onChange={(e) => setTexto(e.target.value)}
        />
        <fieldset className="grid gap-2">
          <legend className="text-sm font-medium">Ícone do botão</legend>
          <div className="flex flex-wrap gap-2">
            {ICONES_DO_BOTAO_DO_MAGO.map((i) => (
              <label
                key={i}
                className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm ${
                  icone === i ? "border-tinta bg-suave font-medium" : "border-linha"
                }`}
              >
                <input
                  type="radio"
                  name="icone-do-botao"
                  value={i}
                  checked={icone === i}
                  onChange={() => setIcone(i)}
                  className="sr-only"
                />
                <IconeDoBotao icone={i} ativo={false} />
                {NOMES_DOS_ICONES[i]}
              </label>
            ))}
          </div>
        </fieldset>
        <Button type="submit" className="justify-self-start">
          Salvar botão
        </Button>
      </form>
      {mensagem && <Aviso {...mensagem} />}
    </Card>
  );
}
