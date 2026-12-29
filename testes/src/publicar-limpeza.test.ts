/**
 * A limpeza de imagens do publicar.sh (decisão 0078) nunca apaga a versão atual nem a anterior, que é a do "voltar".
 * Roda o trecho de verdade do script, com um "docker" de mentira que se comporta como o da VPS02: a imagem que perdeu a
 * etiqueta só é achada pelo Id, e não por "repositório@sha256" (o defeito achado em 29/12/2026).
 */
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";

const SCRIPT = readFileSync(join(import.meta.dirname, "../../infra/vps02/bin/publicar.sh"), "utf8");
const REPOSITORIO = "ghcr.io/mago-os/mago-os";
const id = (letra: string) => `sha256:${letra.repeat(64)}`;

let pasta: string;

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), "publicar-"));
});
afterEach(() => rmSync(pasta, { recursive: true, force: true }));

function trecho(inicio: string, fim: string): string {
  const de = SCRIPT.indexOf(inicio);
  const ate = SCRIPT.indexOf(fim, de);
  expect(de, inicio).toBeGreaterThan(-1);
  expect(ate, fim).toBeGreaterThan(de);
  return SCRIPT.slice(de, ate);
}

/** Um "docker" que só conhece as imagens com nome por "repositório@sha256" e anota o que mandaram apagar e baixar. */
function dockerDeMentira(imagens: { id: string; comNome: boolean }[], baixa = true): void {
  mkdirSync(join(pasta, "bin"));
  const acha = imagens
    .map((i) => `${i.id}${i.comNome ? `|${REPOSITORIO}@${i.id}` : ""}) echo "${i.id}"; exit 0;;`)
    .join("\n      ");
  const lista = (quais: typeof imagens) => quais.map((i) => `echo "${i.id}"`).join("; ") || ":";
  writeFileSync(
    join(pasta, "bin/docker"),
    `#!/usr/bin/env bash
case "$1 $2" in
  "image inspect")
    case "\${@: -1}" in
      ${acha}
    esac
    echo "No such image" >&2; exit 1;;
  "images --filter") ${lista(imagens.filter((i) => !i.comNome))};;
  "images "*) ${lista(imagens.filter((i) => i.comNome))};;
  "rmi "*) echo "$2" >> "${pasta}/apagadas";;
  "pull "*) echo "\${@: -1}" >> "${pasta}/baixadas"; exit ${baixa ? 0 : 1};;
esac
`,
  );
  chmodSync(join(pasta, "bin/docker"), 0o755);
}

function estado(ambiente: string, atual: string, anterior: string): void {
  const dir = join(pasta, ambiente, "estado");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "atual"), `${REPOSITORIO}@${atual}\n`);
  writeFileSync(join(dir, "anterior"), `${REPOSITORIO}@${anterior}\n`);
}

function rodar(corpo: string): void {
  mkdirSync(join(pasta, "telas"), { recursive: true });
  execFileSync(
    "bash",
    [
      "-c",
      `set -euo pipefail\nlog() { echo "$*"; }\n${corpo.replaceAll("/opt/mago-os", join(pasta, "mago-os"))}`,
    ],
    {
      env: {
        PATH: `${join(pasta, "bin")}:${process.env.PATH}`,
        TELAS: join(pasta, "telas"),
        IMAGEM: REPOSITORIO,
        ESTADO: join(pasta, "mago-os/estado"),
      },
      stdio: "pipe",
    },
  );
}

const linhas = (nome: string): string[] => {
  try {
    return readFileSync(join(pasta, nome), "utf8").trim().split("\n");
  } catch {
    return [];
  }
};

test("a limpeza guarda a versão anterior dos dois ambientes, mesmo sem nome, e apaga as outras", () => {
  dockerDeMentira([
    { id: id("a"), comNome: true }, // no ar no teste e na produção
    { id: id("b"), comNome: false }, // anterior do teste, que perdeu a etiqueta
    { id: id("c"), comNome: false }, // anterior da produção, que perdeu a etiqueta
    { id: id("d"), comNome: false }, // velha, de ninguém
  ]);
  estado("mago-os", id("a"), id("b"));
  estado("mago-os-producao", id("a"), id("c"));
  rodar(trecho("# 9. Limpeza", 'log "Pronto'));
  expect(linhas("apagadas")).toEqual([id("d")]);
});

test("a limpeza das imagens com nome guarda as 3 últimas e a anterior", () => {
  dockerDeMentira(["a", "b", "c", "d", "e"].map((l) => ({ id: id(l), comNome: true })));
  estado("mago-os", id("a"), id("e"));
  rodar(trecho("# 9. Limpeza", 'log "Pronto'));
  expect(linhas("apagadas")).toEqual([id("d")]);
});

test("o voltar baixa a versão anterior quando ela não está mais no servidor", () => {
  dockerDeMentira([{ id: id("a"), comNome: true }]);
  estado("mago-os", id("a"), id("b"));
  rodar(`${trecho('  alvo=$(cat "$ESTADO/anterior"', "\nelse\n")}`);
  expect(linhas("baixadas")).toEqual([`${REPOSITORIO}@${id("b")}`]);
});

test("o voltar não baixa nada quando a versão anterior está no servidor, e para se não conseguir baixar", () => {
  dockerDeMentira([{ id: id("b"), comNome: true }], false);
  estado("mago-os", id("a"), id("b"));
  const voltar = trecho('  alvo=$(cat "$ESTADO/anterior"', "\nelse\n");
  rodar(voltar);
  expect(linhas("baixadas")).toEqual([]);
  estado("mago-os", id("a"), id("c"));
  expect(() => rodar(voltar)).toThrow();
});
