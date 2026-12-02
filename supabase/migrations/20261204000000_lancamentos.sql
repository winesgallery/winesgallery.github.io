-- Base única de lançamentos financeiros (receitas e despesas)
create table if not exists public.lancamentos (
  id text primary key,
  tipo text not null check (tipo in ('receita','despesa')),
  origem text not null,              -- pedido | manual | despesa | c6_boleto | c6_extrato
  origem_ref text,
  pedido_id text,
  parcela int,
  descricao text,
  contraparte text,
  documento text,
  categoria text,
  subcategoria text,
  canal text,
  valor numeric(14,2) not null default 0,
  data_competencia date,
  data_vencimento date,
  data_pagamento date,
  valor_pago numeric(14,2),
  status text not null default 'previsto' check (status in ('previsto','pago','cancelado')),
  conta text default 'C6',
  a_classificar boolean not null default false,
  c6_chave text unique,
  observacoes text,
  excluido boolean not null default false,
  criado_por text,
  criado_em timestamptz default now(),
  atualizado_por text,
  atualizado_em timestamptz default now()
);
create index if not exists lancamentos_tipo_idx on public.lancamentos(tipo);
create index if not exists lancamentos_venc_idx on public.lancamentos(data_vencimento);
create index if not exists lancamentos_status_idx on public.lancamentos(status);
create index if not exists lancamentos_classif_idx on public.lancamentos(a_classificar) where a_classificar;
alter table public.lancamentos enable row level security;
