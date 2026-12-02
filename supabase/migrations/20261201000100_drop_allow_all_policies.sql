-- Já aplicada em produção em 01/12/2026 (projeto WG Sales Plataform).
-- Remove policies permissivas (roles {public}, cmd ALL) que davam leitura/escrita a qualquer portador da chave pública.
-- O app usa service_role (ignora RLS). RLS segue habilitado: sem policy, anon/authenticated ficam bloqueados.
-- Para reverter uma tabela: create policy <nome> on public.<tabela> for all using (true) with check (true);
drop policy if exists allow_all_authenticated on public.auditoria;
drop policy if exists allow_all_authenticated on public.bling_tokens;
drop policy if exists allow_all_bonificacao_apurada on public.bonificacao_apurada;
drop policy if exists allow_all_bonificacao_config on public.bonificacao_config;
drop policy if exists allow_all_bonif_sol on public.bonificacoes_solicitadas;
drop policy if exists allow_all_authenticated on public.cliente_extras;
drop policy if exists allow_all_authenticated on public.clientes;
drop policy if exists allow_all_authenticated on public.comentarios;
drop policy if exists allow_all_comissoes on public.comissoes;
drop policy if exists allow_all_config on public.config_sistema;
drop policy if exists allow_all_cfg_crm on public.configuracoes_crm;
drop policy if exists allow_all_estoque_amostras on public.estoque_amostras;
drop policy if exists allow_all_estoque_movimentos on public.estoque_movimentos;
drop policy if exists allow_all_estoque_produtos on public.estoque_produtos;
drop policy if exists allow_all_interacoes on public.interacoes;
drop policy if exists allow_all_authenticated on public.itens;
drop policy if exists allow_all_metas on public.metas;
drop policy if exists allow_all_opcoes on public.opcoes_pergunta;
drop policy if exists allow_all_authenticated on public.pedido_historico;
drop policy if exists allow_all_authenticated on public.pedidos;
drop policy if exists allow_all_pedidos_amostras on public.pedidos_amostras;
drop policy if exists allow_all_perguntas on public.perguntas_qualificacao;
drop policy if exists allow_all_pipeline on public.pipeline;
drop policy if exists allow_all_precos on public.precos;
drop policy if exists allow_all_regras on public.regras_comissao;
drop policy if exists allow_all_cascata on public.regras_comissao_cascata;
drop policy if exists allow_all_respostas on public.respostas_qualificacao;
drop policy if exists allow_all_authenticated on public.roles;
drop policy if exists allow_all_rotulos on public.rotulos_depara;
drop policy if exists allow_all_tarefas on public.tarefas;
drop policy if exists allow_all_user_permissions on public.user_permissions;
drop policy if exists allow_all_authenticated on public.users;
