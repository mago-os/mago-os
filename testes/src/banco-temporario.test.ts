/**
 * O banco temporário dos testes: antes de apagar, espera as conexões já fechadas saírem do servidor, para o
 * "drop database ... with (force)" não derrubar uma conexão que ainda estava terminando (o FATAL 57P01 sem ninguém
 * escutando derrubava a verificação à toa).
 */
import {
  type BancoTemporario,
  criarBancoTemporario,
  esperarConexoesFecharem,
  urlDoServidorDeTeste,
} from "@mago-os/nucleo/banco-temporario";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

describe.skipIf(!bancoDisponivel)("banco temporário dos testes", () => {
  let banco: BancoTemporario;
  let admin: pg.Client;

  beforeAll(async () => {
    banco = await criarBancoTemporario({ migrar: false });
    admin = new pg.Client({ connectionString: urlDoServidorDeTeste() });
    await admin.connect();
  });

  afterAll(async () => {
    await admin?.end();
  });

  it("espera as conexões fecharem e só então apaga o banco", async () => {
    const aberta = new pg.Client({ connectionString: banco.urlDono });
    await aberta.connect();
    // Com uma conexão aberta, espera o tempo combinado e diz quantas ficaram.
    expect(await esperarConexoesFecharem(admin, banco.nome, 200, 20)).toBe(1);
    // A conexão começa a fechar e o banco é apagado logo em seguida: nenhum erro escapa.
    const fechando = aberta.end();
    await banco.apagar();
    await fechando;
    const existe = await admin.query("select 1 from pg_database where datname = $1", [banco.nome]);
    expect(existe.rowCount).toBe(0);
  });
});
