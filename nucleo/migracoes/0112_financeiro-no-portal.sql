-- M11-10: faturas, propostas e contratos no portal do cliente (contrato em contratos/src/portal/financeiro.ts,
-- decisão 0113). A empresa escolhe, na configuração do portal, o que o cliente vê: cada aba nasce desligada, porque
-- não há um "módulo ligado" por empresa e o financeiro não deve aparecer ao cliente sem a empresa escolher.
-- Nada mais muda no banco: o portal lê os lançamentos, as cobranças, as propostas e os contratos que já existem.
-- Explicado em docs/banco/decisoes.md, seção 115.

-- Up Migration

ALTER TABLE public.portais_do_cliente ADD COLUMN mostra_faturas boolean NOT NULL DEFAULT false;
ALTER TABLE public.portais_do_cliente ADD COLUMN mostra_propostas boolean NOT NULL DEFAULT false;
ALTER TABLE public.portais_do_cliente ADD COLUMN mostra_contratos boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.portais_do_cliente.mostra_faturas IS
  '[empresa] Se o cliente vê no portal as faturas dele: as contas a receber com cobrança (M11-10). Padrão: não.';
COMMENT ON COLUMN public.portais_do_cliente.mostra_propostas IS
  '[empresa] Se o cliente vê no portal as propostas enviadas a ele, com o aceite (M11-10). Padrão: não.';
COMMENT ON COLUMN public.portais_do_cliente.mostra_contratos IS
  '[empresa] Se o cliente vê no portal os contratos recorrentes dele (M11-10). Padrão: não.';

-- Down Migration

ALTER TABLE public.portais_do_cliente DROP COLUMN mostra_contratos;
ALTER TABLE public.portais_do_cliente DROP COLUMN mostra_propostas;
ALTER TABLE public.portais_do_cliente DROP COLUMN mostra_faturas;
