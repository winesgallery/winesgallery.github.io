-- Fase 4A: baixa gravada direto na base única. Quando true, a sincronização não sobrescreve status/pagamento desta linha.
alter table public.lancamentos add column if not exists baixa_ledger boolean not null default false;
