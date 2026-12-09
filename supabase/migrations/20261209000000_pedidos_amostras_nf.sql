-- Status da NF no pedido de amostras (ex.: NF cancelada no Bling).
alter table public.pedidos_amostras
  add column if not exists nf_numero text,
  add column if not exists nf_status text,
  add column if not exists nf_obs text,
  add column if not exists nf_em timestamptz,
  add column if not exists nf_por text;
