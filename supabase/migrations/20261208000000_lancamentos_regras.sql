-- Regras de classificação por favorecido (aprendidas quando o usuário confirma um grupo em "A classificar")
create table if not exists public.lancamentos_regras (
  chave text not null,
  tipo text not null,
  categoria text not null,
  canal text,
  criado_por text,
  criado_em timestamptz not null default now(),
  primary key (chave, tipo)
);
alter table public.lancamentos_regras enable row level security;
