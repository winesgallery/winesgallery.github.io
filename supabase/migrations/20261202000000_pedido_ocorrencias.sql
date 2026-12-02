-- Ocorrências de transporte/entrega por pedido (quebra de garrafas, avaria, extravio, atraso etc.).
-- Um pedido pode ter várias ocorrências. RLS ligada e SEM policies: acesso só pelo servidor (/api/db).
create table if not exists public.pedido_ocorrencias (
  id uuid primary key default gen_random_uuid(),
  pedido_id text not null,
  tipo text not null,
  data_ocorrencia date not null default current_date,
  garrafas integer not null default 0,
  valor_prejuizo numeric(12,2) not null default 0,
  descricao text,
  fotos jsonb not null default '[]'::jsonb,
  status text not null default 'aberta' check (status in ('aberta','em_tratativa','resolvida')),
  resolucao text,
  resolucao_obs text,
  valor_recuperado numeric(12,2),
  transportadora text,
  criado_por text,
  criado_em timestamptz not null default now(),
  atualizado_por text,
  atualizado_em timestamptz,
  resolvido_por text,
  resolvido_em timestamptz
);
create index if not exists pedido_ocorrencias_pedido_idx on public.pedido_ocorrencias (pedido_id);
create index if not exists pedido_ocorrencias_status_idx on public.pedido_ocorrencias (status);
alter table public.pedido_ocorrencias enable row level security;
