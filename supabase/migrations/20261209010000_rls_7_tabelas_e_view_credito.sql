-- Proteção: liga RLS nas 7 tabelas que estavam abertas e faz a view de crédito respeitar o RLS.
-- O sistema acessa o banco só pelo servidor (api/db.js, chave de serviço), que ignora RLS: nada muda para os usuários.
alter table public.bkp_tarefas_baixa_1203 enable row level security;
alter table public.bkp_pipeline_baixa_1203 enable row level security;
alter table public.feriados_nacionais enable row level security;
alter table public.credito_liberacoes enable row level security;
alter table public.credito_cobrancas enable row level security;
alter table public.credito_cadastro enable row level security;
alter table public.bkp_lanc_dupl_0312 enable row level security;
alter view public.credito_clientes set (security_invoker = true);
