-- Todo pedido que recebe número do Bling entra sozinho na fila de NF / Receber (pedido_fluxo), sem depender do navegador.
create or replace function public.pedido_fluxo_auto() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if NEW.bling_id is not null
     and coalesce(NEW.excluido,false) = false
     and NEW.id not like 'BLING-%'
     and (TG_OP = 'INSERT' or OLD.bling_id is distinct from NEW.bling_id) then
    insert into public.pedido_fluxo (pedido_id, pagamento_forma, nf_status, nf_manual)
    values (NEW.id, NEW.fat_forma, 'aguardando', false)
    on conflict (pedido_id) do nothing;
    if found then
      insert into public.pedido_fluxo_historico (pedido_id, etapa, texto, usuario)
      values (NEW.id, 'bling', 'Pedido enviado ao Bling', NEW.vendedor_login);
    end if;
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_pedido_fluxo_auto on public.pedidos;
create trigger trg_pedido_fluxo_auto
after insert or update of bling_id on public.pedidos
for each row execute function public.pedido_fluxo_auto();
