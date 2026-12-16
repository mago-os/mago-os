/**
 * As imagens do "Falar com o suporte": o print colado (Cmd + V ou Ctrl + V), o print desta tela tirado pelo navegador
 * e a imagem anexada. A pessoa vê cada imagem antes de mandar e pode tirá-la, porque a tela pode ter dados de clientes.
 *
 * O print da tela usa a captura do navegador (getDisplayMedia), que pede licença a cada vez. Onde ela não existe (no
 * iPhone, por exemplo), o botão não aparece e ficam o colar e o anexar.
 */
import { ANEXOS_POR_ENVIO_AO_SUPORTE } from "@mago-os/contratos";
import { Camera, ImagePlus, X } from "lucide-react";
import { useEffect, useMemo } from "react";
import { Button } from "@/componentes/ui/button";
import { pedir } from "@/tarefas";

/** Os formatos que o suporte aceita como imagem. */
export const TIPOS_DE_IMAGEM = ["image/png", "image/jpeg", "image/webp"] as const;
type TipoDeImagem = (typeof TIPOS_DE_IMAGEM)[number];
const TAMANHO_MAXIMO = 25 * 1024 * 1024;

const eImagemAceita = (arquivo: File): arquivo is File & { type: TipoDeImagem } =>
  (TIPOS_DE_IMAGEM as readonly string[]).includes(arquivo.type);

const carimbo = () => new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "");

/** Acrescenta as imagens novas à lista, com os limites de formato, tamanho e quantidade. Devolve o aviso, se houver. */
export function juntarImagens(atuais: File[], novas: File[]): { imagens: File[]; aviso: string | null } {
  let aviso: string | null = null;
  const imagens = [...atuais];
  for (const arquivo of novas) {
    if (!eImagemAceita(arquivo)) {
      aviso = "Só dá para mandar imagens PNG, JPG ou WebP.";
      continue;
    }
    if (arquivo.size > TAMANHO_MAXIMO) {
      aviso = "Cada imagem pode ter até 25 MB.";
      continue;
    }
    if (imagens.length >= ANEXOS_POR_ENVIO_AO_SUPORTE) {
      aviso = `Dá para mandar até ${ANEXOS_POR_ENVIO_AO_SUPORTE} imagens de uma vez.`;
      break;
    }
    imagens.push(arquivo);
  }
  return { imagens, aviso };
}

/** As imagens que vieram ao colar (o print copiado), já com um nome. */
export function imagensColadas(e: React.ClipboardEvent): File[] {
  const arquivos: File[] = [];
  for (const item of Array.from(e.clipboardData?.items ?? [])) {
    if (item.kind !== "file" || !item.type.startsWith("image/")) continue;
    const arquivo = item.getAsFile();
    if (!arquivo) continue;
    const extensao = arquivo.type.split("/")[1] ?? "png";
    arquivos.push(
      arquivo.name && arquivo.name !== "image.png"
        ? arquivo
        : new File([arquivo], `print-colado-${carimbo()}.${extensao}`, { type: arquivo.type }),
    );
  }
  return arquivos;
}

/** Se o navegador sabe capturar a tela (no iPhone, não). */
export const sabeTirarPrint = (): boolean =>
  typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function";

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Tira o print da aba: o navegador pede licença (chame direto do clique), `esconder` some com o formulário para ele
 * não sair no print, e um quadro do vídeo vira PNG. Devolve nulo se a pessoa cancelou.
 */
export async function tirarPrintDaTela(esconder: (escondido: boolean) => void): Promise<File | null> {
  let fluxo: MediaStream;
  try {
    fluxo = await navigator.mediaDevices.getDisplayMedia({
      video: { displaySurface: "browser" },
      audio: false,
      preferCurrentTab: true,
      selfBrowserSurface: "include",
      surfaceSwitching: "exclude",
    } as DisplayMediaStreamOptions);
  } catch {
    return null;
  }
  esconder(true);
  try {
    // O formulário some e a tela se redesenha antes do quadro.
    await esperar(400);
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = fluxo;
    await video.play();
    await esperar(150);
    const tela = document.createElement("canvas");
    tela.width = video.videoWidth;
    tela.height = video.videoHeight;
    tela.getContext("2d")?.drawImage(video, 0, 0, tela.width, tela.height);
    const blob = await new Promise<Blob | null>((r) => tela.toBlob(r, "image/png"));
    return blob ? new File([blob], `print-da-tela-${carimbo()}.png`, { type: "image/png" }) : null;
  } finally {
    for (const trilha of fluxo.getTracks()) trilha.stop();
    esconder(false);
  }
}

function emBase64(arquivo: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result).split(",")[1] ?? "");
    leitor.onerror = () => reject(leitor.error);
    leitor.readAsDataURL(arquivo);
  });
}

/** Manda as imagens ao pedido, uma de cada vez. Devolve quantas não entraram. */
export async function mandarImagens(pedidoId: string, imagens: File[]): Promise<number> {
  let falhas = 0;
  for (const imagem of imagens) {
    const r = await pedir("POST", `/suporte/pedidos/${pedidoId}/anexos`, {
      nome: imagem.name.slice(0, 200),
      tipo: imagem.type,
      arquivo: await emBase64(imagem),
    });
    if (!r.ok) falhas++;
  }
  return falhas;
}

/** A lista das imagens com a prévia e os botões de colar, tirar print e anexar. */
export function ImagensDoSuporte({
  imagens,
  aoMudar,
  aoAvisar,
  aoEsconder,
  desligado,
}: {
  imagens: File[];
  aoMudar: (imagens: File[]) => void;
  aoAvisar: (aviso: string | null) => void;
  /** Esconde o formulário durante o print (só no "Falar com o suporte"). */
  aoEsconder?: (escondido: boolean) => void;
  desligado?: boolean;
}) {
  const previas = useMemo(() => imagens.map((i) => URL.createObjectURL(i)), [imagens]);
  useEffect(
    () => () => {
      for (const u of previas) URL.revokeObjectURL(u);
    },
    [previas],
  );
  const cheio = imagens.length >= ANEXOS_POR_ENVIO_AO_SUPORTE;

  const acrescentar = (novas: File[]) => {
    const r = juntarImagens(imagens, novas);
    aoMudar(r.imagens);
    aoAvisar(r.aviso);
  };

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {aoEsconder && sabeTirarPrint() && (
          <Button
            type="button"
            variant="contorno"
            size="pequeno"
            disabled={desligado || cheio}
            onClick={() => {
              void tirarPrintDaTela(aoEsconder).then((print) => {
                if (print) acrescentar([print]);
              });
            }}
          >
            <Camera /> Tirar print desta tela
          </Button>
        )}
        <label
          className={`inline-flex items-center gap-1 rounded-md border border-linha px-3 py-1.5 text-sm ${
            desligado || cheio ? "pointer-events-none opacity-50" : "cursor-pointer hover:bg-suave"
          }`}
        >
          <ImagePlus className="size-4" aria-hidden /> Anexar imagem
          <input
            type="file"
            className="sr-only"
            accept={TIPOS_DE_IMAGEM.join(",")}
            multiple
            disabled={desligado || cheio}
            onChange={(e) => {
              acrescentar(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
        </label>
      </div>
      <p className="text-xs text-texto-2">
        Você também pode colar um print aqui (Cmd + V ou Ctrl + V). Confira as imagens antes de mandar: a tela
        pode mostrar dados de clientes.
      </p>
      {imagens.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Imagens que vão junto">
          {imagens.map((imagem, i) => (
            <li key={previas[i]} className="relative">
              <a href={previas[i]} target="_blank" rel="noreferrer" title={imagem.name}>
                <img
                  src={previas[i]}
                  alt={imagem.name}
                  className="h-20 w-28 rounded-md border border-linha object-cover"
                />
              </a>
              <button
                type="button"
                aria-label={`Tirar ${imagem.name}`}
                disabled={desligado}
                className="absolute -top-2 -right-2 grid size-6 place-items-center rounded-full border border-linha bg-cartao shadow"
                onClick={() => aoMudar(imagens.filter((_, j) => j !== i))}
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Se o nome do anexo é de uma imagem (para mostrar a miniatura). */
export const eNomeDeImagem = (nome: string): boolean => /\.(png|jpe?g|webp)$/i.test(nome);
