-- Rótulos afetados por ocorrência: [{nome,safra,qty_pedido,preco,garrafas,valor}]
alter table public.pedido_ocorrencias add column if not exists itens jsonb default '[]'::jsonb;
