/**
 * Marca da empresa (M9-02, decisão 0070): o canto do menu com o logo (ou as iniciais) e o nome da empresa aberta, a
 * lista para trocar de empresa (com a Mago Plataforma no fim, para o Dono) e o ícone do botão "Falar com o mago".
 */
import type { IconeDoBotaoDoMago } from "@mago-os/contratos";
import {
  Bot,
  Check,
  ChevronsUpDown,
  Headset,
  Lightbulb,
  MessageCircle,
  Sparkles,
  WandSparkles,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { EmpresaMinha } from "@/acesso";
import { cn } from "@/lib/utils";
import { Mago } from "./Mago";

/** Iniciais da empresa: a primeira letra das duas primeiras palavras, ou as duas primeiras de uma palavra só. */
export function iniciaisDaEmpresa(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  const texto =
    partes.length > 1 ? `${partes[0]?.[0] ?? ""}${partes[1]?.[0] ?? ""}` : (partes[0] ?? "").slice(0, 2);
  return texto.toUpperCase() || "?";
}

/** O endereço do logo de uma empresa (a versão no endereço deixa o navegador guardar a imagem). */
export const enderecoDoLogo = (empresaId: string, versao: string) =>
  `/api/conta/empresas/${empresaId}/logo?v=${versao}`;

/** O quadrado da empresa: o logo, ou as iniciais na cor da tinta. */
export function QuadradoDaEmpresa({
  empresa,
  tamanho = 32,
}: {
  empresa: Pick<EmpresaMinha, "id" | "nome" | "logo">;
  tamanho?: number;
}) {
  const [falhou, setFalhou] = useState(false);
  const estilo = { width: tamanho, height: tamanho };
  if (empresa.logo && !falhou)
    return (
      <img
        src={enderecoDoLogo(empresa.id, empresa.logo)}
        alt=""
        style={estilo}
        className="shrink-0 rounded-md bg-cartao object-contain"
        onError={() => setFalhou(true)}
      />
    );
  return (
    <span
      aria-hidden="true"
      style={{ ...estilo, fontSize: Math.round(tamanho * 0.38) }}
      className="grid shrink-0 place-items-center rounded-md bg-tinta font-semibold text-sobre-tinta"
    >
      {iniciaisDaEmpresa(empresa.nome)}
    </span>
  );
}

/** O quadrado do Mago, na Mago Plataforma. */
function QuadradoDoMago({ tamanho = 32 }: { tamanho?: number }) {
  return (
    <span
      style={{ width: tamanho, height: tamanho }}
      className="grid shrink-0 place-items-center rounded-md bg-tinta"
    >
      <Mago tamanho={Math.round(tamanho * 0.8)} cor="sobre-tinta" />
    </span>
  );
}

const ICONES = {
  brilho: Sparkles,
  conversa: MessageCircle,
  robo: Bot,
  varinha: WandSparkles,
  fone: Headset,
  lampada: Lightbulb,
} as const;

/** Os nomes dos ícones na tela de configuração. */
export const NOMES_DOS_ICONES: Record<IconeDoBotaoDoMago, string> = {
  mago: "Mago",
  brilho: "Brilho",
  conversa: "Conversa",
  robo: "Robô",
  varinha: "Varinha",
  fone: "Fone",
  lampada: "Lâmpada",
};

/** O ícone do botão "Falar com o mago" escolhido pela empresa. */
export function IconeDoBotao({
  icone,
  ativo,
  tamanho = 18,
}: {
  icone: string;
  ativo: boolean;
  tamanho?: number;
}) {
  const Icone = ICONES[icone as keyof typeof ICONES];
  if (!Icone) return <Mago tamanho={tamanho} cor={ativo ? "sobre-tinta" : "tinta"} />;
  return <Icone style={{ width: tamanho, height: tamanho }} />;
}

/**
 * O canto do menu. Com uma empresa só (e sem ser o Dono), mostra a marca e não abre nada; com mais de uma, a setinha
 * avisa que dá para trocar, e clicar abre a lista.
 */
export function CantoDoMenu({
  empresas,
  plataforma,
  dono,
  aoTrocar,
}: {
  empresas: EmpresaMinha[];
  plataforma: boolean;
  dono: boolean;
  aoTrocar: (empresaId: string) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);
  const ativa = empresas.find((e) => e.ativa);
  const podeTrocar = empresas.length > 1 || dono;

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      if (caixa.current && !caixa.current.contains(e.target as Node)) setAberto(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAberto(false);
    };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", tecla);
    };
  }, [aberto]);

  const marca = plataforma ? (
    <>
      <QuadradoDoMago />
      <span className="truncate font-semibold tracking-tight">Mago Plataforma</span>
    </>
  ) : ativa ? (
    <>
      <QuadradoDaEmpresa empresa={ativa} />
      <span className="truncate font-semibold tracking-tight">{ativa.nome}</span>
    </>
  ) : (
    <>
      <QuadradoDoMago />
      <span className="truncate font-semibold tracking-tight">
        {podeTrocar ? "Escolha a empresa" : "Mago OS"}
      </span>
    </>
  );

  if (!podeTrocar)
    return (
      <a href="/" className="flex min-h-11 min-w-0 items-center gap-2.5">
        {marca}
      </a>
    );

  return (
    <div ref={caixa} className="relative min-w-0">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={aberto}
        aria-label={`Empresa aberta: ${plataforma ? "Mago Plataforma" : (ativa?.nome ?? "nenhuma")}. Trocar de empresa`}
        onClick={() => setAberto((a) => !a)}
        className="flex min-h-11 w-full min-w-0 items-center gap-2.5 rounded-md px-1 text-left transition-colors hover:bg-suave active:translate-y-px"
      >
        {marca}
        <ChevronsUpDown className="ml-auto size-4 shrink-0 text-texto-2" aria-hidden="true" />
      </button>
      {aberto && (
        <div
          role="menu"
          aria-label="Trocar de empresa"
          className="absolute top-full left-0 z-30 mt-1 grid w-64 max-w-[calc(100vw-2rem)] gap-0.5 rounded-lg border border-linha bg-cartao p-1 shadow-lg"
        >
          {empresas.map((e) => {
            const aqui = !plataforma && e.ativa;
            const n = (e.avisos ?? 0) + (e.aprovacoes ?? 0);
            return (
              <button
                key={e.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  setAberto(false);
                  if (!aqui) aoTrocar(e.id);
                }}
                className={cn(
                  "flex min-h-11 items-center gap-2.5 rounded-md px-2 text-left text-sm hover:bg-suave",
                  aqui && "font-semibold",
                )}
              >
                <QuadradoDaEmpresa empresa={e} tamanho={28} />
                <span className="min-w-0 flex-1 truncate">{e.nome}</span>
                {n > 0 && (
                  <span
                    className="rounded-full bg-alerta px-1.5 text-xs font-semibold text-white"
                    title={`${n} esperando`}
                  >
                    {n > 99 ? "99+" : n}
                  </span>
                )}
                {aqui && <Check className="size-4 shrink-0" aria-label="aberta" />}
              </button>
            );
          })}
          {dono && (
            <>
              <div className="my-1 border-t border-linha" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setAberto(false);
                  if (!plataforma) aoTrocar("plataforma");
                }}
                className={cn(
                  "flex min-h-11 items-center gap-2.5 rounded-md px-2 text-left text-sm hover:bg-suave",
                  plataforma && "font-semibold",
                )}
              >
                <QuadradoDoMago tamanho={28} />
                <span className="flex-1">Mago Plataforma</span>
                {plataforma && <Check className="size-4 shrink-0" aria-label="aberta" />}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
