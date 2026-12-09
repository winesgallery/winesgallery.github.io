-- Comprovante de pagamento (Pix, transferência, cartão) anexado pelo vendedor na tela do pedido.
alter table public.pedidos
  add column if not exists comprovante_url text,
  add column if not exists comprovante_nome text,
  add column if not exists comprovante_em timestamptz,
  add column if not exists comprovante_por text;
