-- Já aplicada em produção em 01/12/2026 (projeto WG Sales Plataform).
-- Habilita RLS (sem policies) nas tabelas que estavam expostas via chave pública.
-- O app acessa o banco por /api/db com service_role, que ignora RLS.
alter table public.bling_sync_log enable row level security;
alter table public.financeiro_armazenagem enable row level security;
alter table public.financeiro_comissoes_pagamento enable row level security;
alter table public.financeiro_compras_nac_custos enable row level security;
alter table public.financeiro_compras_nac_itens enable row level security;
alter table public.financeiro_compras_nac_lotes enable row level security;
alter table public.financeiro_config enable row level security;
alter table public.financeiro_despesas enable row level security;
alter table public.financeiro_import_custos enable row level security;
alter table public.financeiro_import_itens enable row level security;
alter table public.financeiro_import_lotes enable row level security;
alter table public.financeiro_parcelas enable row level security;
alter table public.financeiro_pedido_rotulo_map enable row level security;
alter table public.financeiro_pedido_scp enable row level security;
alter table public.financeiro_receitas_manuais enable row level security;
alter table public.metas_vendedor enable row level security;
alter table public.plano_b2c_eventos_planejados enable row level security;
alter table public.plano_b2c_params_mensal enable row level security;
alter table public.plano_b2c_social_params enable row level security;
alter table public.plano_b2c_whatsapp_params enable row level security;
alter table public.plano_config enable row level security;
alter table public.plano_consolidado_overrides enable row level security;
alter table public.plano_offtrade_clientes enable row level security;
alter table public.plano_offtrade_fases enable row level security;
alter table public.plano_televendas_params enable row level security;
alter table public.vendedor_mapping enable row level security;
