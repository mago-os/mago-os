/**
 * Links de pagamento avulsos (M10-05, decisão 0088): valor fixo ou do item do catálogo, criados no Asaas. Cada
 * pagamento por um link vira uma conta a receber já paga, ligada ao contato quando o CPF ou o e-mail de quem pagou já
 * está cadastrado. Criar e desativar pedem o segundo fator (o servidor confere).
 */
import {
  type CategoriaFinanceira,
  dinheiroParaMostrar,
  FORMAS_DE_PAGAMENTO,
  type LinkDePagamento,
  type ResumoDoCatalogo,
} from "@mago-os/contratos";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/componentes/ui/button";
import { Campo } from "@/componentes/ui/campo";
import { pedir } from "@/tarefas";
import { Aviso } from "./Acesso";
import { centavosDoTexto } from "./Catalogo";
import { NOMES_DAS_FORMAS } from "./Cobrancas";
import { MenuDoFinanceiro, Seletor } from "./Lancamentos";

type Mensagem = { tipo: "erro" | "ok"; texto: string } | null;

export function LinksDePagamento({
  podeEditar,
  podeAprovar,
  verSaldos,
}: {
  podeEditar: boolean;
  podeAprovar: boolean;
  verSaldos: boolean;
}) {
  const [links, setLinks] = useState<LinkDePagamento[] | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [criando, setCriando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [origem, setOrigem] = useState<"valor" | "catalogo">("valor");
  const [catalogo, setCatalogo] = useState<ResumoDoCatalogo[]>([]);
  const [categorias, setCategorias] = useState<CategoriaFinanceira[]>([]);

  const carregar = useCallback(async () => {
    const r = await pedir<{ links: LinkDePagamento[] }>("GET", "/financeiro/links-de-pagamento");
    setLinks(r.ok && r.dados ? r.dados.links : []);
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  function abrir() {
    setCriando(true);
    void pedir<{ itens: ResumoDoCatalogo[] }>("GET", "/catalogo").then((r) =>
      setCatalogo(
        (r.dados?.itens ?? []).filter(
          (i) => i.tipo !== "pacote" && i.moeda === "BRL" && i.situacao === "ativo",
        ),
      ),
    );
    void pedir<{ categorias: CategoriaFinanceira[] }>("GET", "/financeiro/categorias").then((r) =>
      setCategorias(
        (r.dados?.categorias ?? []).filter((c) => c.tipo === "receita" && c.situacao === "ativa"),
      ),
    );
  }

  async function postar(caminho: string, corpo: unknown, sucesso: string) {
    setOcupado(true);
    const r = await pedir<{ link: LinkDePagamento }>("POST", caminho, corpo);
    setOcupado(false);
    if (!r.ok || !r.dados) {
      setMensagem({ tipo: "erro", texto: r.mensagem ?? "Não deu certo. Tente de novo." });
      return false;
    }
    setMensagem({ tipo: "ok", texto: sucesso });
    await carregar();
    return true;
  }

  async function copiar(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setMensagem({ tipo: "ok", texto: "Link copiado." });
    } catch {
      setMensagem({ tipo: "erro", texto: "Não consegui copiar. Abra o link e copie do navegador." });
    }
  }

  return (
    <main className="mx-auto grid max-w-4xl gap-4 px-4 py-5 md:py-8">
      <header className="grid gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Links de pagamento</h1>
        <p className="text-texto-2">
          Um link do Asaas para vender sem gerar a cobrança antes. Cada pagamento vira uma conta a receber já
          paga.
        </p>
        <MenuDoFinanceiro atual="links-de-pagamento" podeAprovar={podeAprovar} verSaldos={verSaldos} />
      </header>
      {mensagem && <Aviso {...mensagem} />}
      {podeEditar && !criando && (
        <div>
          <Button onClick={abrir}>Criar link de pagamento</Button>
        </div>
      )}
      {criando && (
        <form
          className="grid gap-3 rounded-md border border-linha p-3 md:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const corpo: Record<string, unknown> = {
              nome: String(f.get("nome") ?? "").trim(),
              forma: String(f.get("forma")),
            };
            const descricao = String(f.get("descricao") ?? "").trim();
            if (descricao) corpo.descricao = descricao;
            const categoria = String(f.get("categoria") ?? "");
            if (categoria) corpo.categoriaId = categoria;
            if (origem === "catalogo") corpo.itemDoCatalogoId = String(f.get("item") ?? "");
            else {
              const valor = centavosDoTexto(String(f.get("valor") ?? ""));
              if (valor === null || valor < 500) {
                setMensagem({ tipo: "erro", texto: "O Asaas só aceita link de R$ 5,00 para cima." });
                return;
              }
              corpo.valorCentavos = valor;
            }
            void postar("/financeiro/links-de-pagamento", corpo, "Link criado no Asaas.").then(
              (ok) => ok && setCriando(false),
            );
          }}
        >
          <Campo id="link-nome" name="nome" rotulo="Nome" maxLength={200} required />
          <Seletor id="link-forma" name="forma" rotulo="Forma de pagamento">
            {FORMAS_DE_PAGAMENTO.map((f) => (
              <option key={f} value={f}>
                {NOMES_DAS_FORMAS[f]}
              </option>
            ))}
          </Seletor>
          <Seletor
            id="link-origem"
            rotulo="Valor"
            value={origem}
            onChange={(e) => setOrigem(e.target.value as "valor" | "catalogo")}
          >
            <option value="valor">Valor fixo</option>
            <option value="catalogo">Do item do catálogo</option>
          </Seletor>
          {origem === "valor" ? (
            <Campo id="link-valor" name="valor" rotulo="Valor (R$)" inputMode="decimal" required />
          ) : (
            <Seletor id="link-item" name="item" rotulo="Item do catálogo" required>
              {catalogo.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.nome} · {dinheiroParaMostrar(i.precoCentavos, "BRL")}
                </option>
              ))}
            </Seletor>
          )}
          <Seletor id="link-categoria" name="categoria" rotulo="Categoria da receita">
            <option value="">Sem categoria</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </Seletor>
          <Campo
            id="link-descricao"
            name="descricao"
            rotulo="Texto para o cliente (opcional)"
            maxLength={500}
          />
          <div className="flex justify-end gap-2 md:col-span-2">
            <Button type="button" variant="contorno" onClick={() => setCriando(false)}>
              Voltar
            </Button>
            <Button type="submit" disabled={ocupado}>
              Criar
            </Button>
          </div>
        </form>
      )}
      {links && links.length === 0 && <p className="text-sm text-texto-2">Nenhum link criado ainda.</p>}
      {links && links.length > 0 && (
        <ul className="grid gap-2" aria-label="Links de pagamento">
          {links.map((k) => (
            <li key={k.id} className="grid gap-2 rounded-md border border-linha p-3 text-sm">
              <p>
                <span className="font-medium">{k.nome}</span> · {NOMES_DAS_FORMAS[k.forma]} ·{" "}
                {dinheiroParaMostrar(k.valorCentavos, "BRL")} ·{" "}
                {k.pagamentos === 1 ? "1 pagamento" : `${k.pagamentos} pagamentos`}
                {k.situacao === "desativado" ? " · desativado" : ""}
              </p>
              {k.situacao === "ativo" && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="contorno" onClick={() => void copiar(k.url)}>
                    Copiar link
                  </Button>
                  <a
                    className="inline-flex h-11 items-center px-2 font-medium text-tinta underline"
                    href={k.url}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    Abrir no Asaas
                  </a>
                  {podeEditar && (
                    <Button
                      variant="contorno"
                      disabled={ocupado}
                      onClick={() => {
                        if (window.confirm(`Desativar o link "${k.nome}"? Ele deixa de receber pagamentos.`))
                          void postar(
                            `/financeiro/links-de-pagamento/${k.id}/desativar`,
                            {},
                            "Link desativado.",
                          );
                      }}
                    >
                      Desativar
                    </Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
