/**
 * O texto simples (lib/texto-simples) em elementos do React: as páginas públicas (M6-05c) e os artigos da central de
 * ajuda (M11-06), que também têm imagem (o endereço vem de quem mostra: a página pública ou a tela da equipe).
 */
import type { Bloco, Trecho } from "@/lib/texto-simples";

function Trechos({ trechos }: { trechos: Trecho[] }) {
  return trechos.map((t, i) => {
    const chave = `${i}-${t.texto}`;
    if (t.tipo === "negrito") return <strong key={chave}>{t.texto}</strong>;
    if (t.tipo === "link")
      return (
        <a
          key={chave}
          className="text-tinta underline"
          href={t.endereco}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t.texto}
        </a>
      );
    return <span key={chave}>{t.texto}</span>;
  });
}

export function BlocoDoTexto({ bloco, imagem }: { bloco: Bloco; imagem?: (id: string) => string }) {
  switch (bloco.tipo) {
    case "imagem":
      return imagem ? (
        <img
          src={imagem(bloco.id)}
          alt={bloco.texto}
          loading="lazy"
          className="max-h-[28rem] max-w-full rounded-cartao border border-linha object-contain"
        />
      ) : null;
    case "titulo":
      return bloco.nivel === 1 ? (
        <h1 className="text-2xl font-semibold tracking-tight">{bloco.texto}</h1>
      ) : (
        <h2 className="mt-4 text-lg font-semibold tracking-tight">{bloco.texto}</h2>
      );
    case "paragrafo":
      return (
        <p className="text-sm leading-relaxed text-texto-2">
          <Trechos trechos={bloco.trechos} />
        </p>
      );
    case "lista":
      return (
        <ul className="grid list-disc gap-1 pl-5 text-sm leading-relaxed text-texto-2">
          {bloco.itens.map((item, i) => (
            <li key={i}>
              <Trechos trechos={item} />
            </li>
          ))}
        </ul>
      );
    case "tabela":
      return (
        <div className="overflow-x-auto rounded-cartao border border-linha">
          <table className="w-full text-left text-sm">
            <thead className="bg-suave">
              <tr>
                {bloco.cabecalho.map((c, i) => (
                  <th key={i} className="px-3 py-2 font-medium">
                    <Trechos trechos={c} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {bloco.linhas.map((linha, i) => (
                <tr key={i} className="border-t border-linha align-top">
                  {linha.map((c, j) => (
                    <td key={j} className="px-3 py-2 text-texto-2">
                      <Trechos trechos={c} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

/** Todos os blocos de um texto, na ordem. */
export function TextoSimples({ blocos, imagem }: { blocos: Bloco[]; imagem?: (id: string) => string }) {
  return (
    <div className="grid gap-3">
      {blocos.map((b, i) => (
        <BlocoDoTexto key={`${i}-${b.tipo}`} bloco={b} {...(imagem ? { imagem } : {})} />
      ))}
    </div>
  );
}
