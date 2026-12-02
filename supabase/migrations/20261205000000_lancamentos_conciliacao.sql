alter table public.lancamentos add column if not exists conciliado boolean not null default false;
alter table public.lancamentos add column if not exists conciliado_ref text;
-- C6 credita boletos somados por dia: guarda a data de crédito para conciliar com o extrato
alter table public.lancamentos add column if not exists data_credito date;
alter table public.pedido_boletos add column if not exists data_credito date;
