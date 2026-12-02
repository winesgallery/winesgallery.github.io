alter table public.lancamentos add column if not exists numero_boleto text;
update public.lancamentos set numero_boleto = substring(descricao from 'NN ([0-9]+)') where origem='c6_boleto' and numero_boleto is null and descricao ~ 'NN [0-9]+';
update public.lancamentos l set numero_boleto = regexp_replace(b.nosso_numero,'\D','','g') from public.pedido_boletos b where l.pedido_id=b.pedido_id and l.parcela=b.parcela and l.origem='pedido' and l.numero_boleto is null and coalesce(b.nosso_numero,'')<>'';
