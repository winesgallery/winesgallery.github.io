// api/db.js — Proxy Vercel para Supabase REST (PostgREST)
// Contrato do body (POST):
// { method: 'select'|'insert'|'update'|'upsert'|'delete', table, data, filters, select, order, onConflict }
// - filters: objeto { coluna: valor } -> aplica "coluna=eq.valor" (igualdade simples)
// - select: string de colunas (ex: '*' ou 'id,nome'), só usado em 'select'
// - order: string (ex: 'created_at.desc')
// - onConflict: string de coluna(s) para upsert (ex: 'usuario')
//
// Também atende { method:'login', usuario, senha } -> api/_login.js
//
// Segurança (ver api/_auth.js):
//  - validação de entrada SEMPRE ativa (nome de tabela/coluna, select, order);
//  - exige sessão, lista de tabelas, perfis e filtros obrigatórios em update/delete
//    quando AUTH_ENFORCE=1; sem ela roda em modo relatório (só registra "[auth-report-only]").
import { applyCors, requireAuth, enforcing, hashPassword, isHashed } from './_auth.js';
import { handleLogin, handleRenew } from './_login.js';

// Tabelas que o app realmente usa. Fora daqui (ex.: bling_tokens, backups) = negado.
const ALLOWED = new Set(`users clientes pedidos auditoria regras_comissao regras_comissao_cascata comissoes
rotulos_depara metas bonificacao_config precos pedidos_amostras estoque_amostras estoque_produtos
estoque_movimentos config_sistema user_permissions pipeline interacoes tarefas configuracoes_crm
perguntas_qualificacao opcoes_pergunta respostas_qualificacao plano_config metas_vendedor vendedor_mapping
bling_sync_log financeiro_parcelas financeiro_receitas_manuais financeiro_despesas financeiro_config
financeiro_armazenagem financeiro_import_lotes financeiro_import_itens financeiro_import_custos
financeiro_compras_nac_lotes financeiro_compras_nac_itens financeiro_compras_nac_custos
financeiro_pedido_rotulo_map financeiro_comissoes_pagamento financeiro_pedido_scp plano_televendas_params
plano_offtrade_fases plano_offtrade_clientes plano_consolidado_overrides plano_b2c_whatsapp_params
plano_b2c_social_params plano_b2c_eventos_planejados plano_b2c_params_mensal rh_colaboradores
rh_folha_lancamentos agenda pedido_fluxo pedido_fluxo_historico pedido_boletos c6_importacoes pedido_envios pedido_ocorrencias lancamentos lancamentos_regras fin_centros_custo fin_marcas fin_processos_importacao fin_orcamento fin_depara_contador fin_rotulos fin_pedido_rotulo fin_antecipadoras fin_antecipacoes fin_obrigacoes fin_socios
rh_holerites estoque_locais estoque_local_itens pedido_retiradas filiais politica_canal precos_canal
fichas_tecnicas cliente_carta bonificacao_entrada campanhas campanha_itens estoque_reservas
documentos_comerciais documentos_comerciais_log
credito_cadastro credito_clientes credito_liberacoes credito_cobrancas feriados_nacionais`.split(/\s+/));

// Primeira camada de perfis (refinar por tabela/perfil nas próximas etapas).
const ADMIN_ONLY = new Set(['rh_colaboradores', 'rh_folha_lancamentos', 'rh_holerites']); // ler e escrever
const ADMIN_WRITE = new Set(['users', 'user_permissions']); // escrever

const RE_IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RE_SELECT = /^[A-Za-z0-9_,.*()\s:!]*$/;
const RE_ORDER = /^[A-Za-z0-9_.,]*$/;
const RE_CONFLICT = /^[A-Za-z0-9_,]*$/;

function policy(s, method, table, data, filters) {
  if (!ALLOWED.has(table)) return 'tabela-nao-permitida';
  const admin = s.r === 'admin';
  if (ADMIN_ONLY.has(table) && !admin) return 'somente-admin';
  if (ADMIN_WRITE.has(table) && method !== 'select' && !admin) {
    const proprioPwd = table === 'users' && method === 'update' && filters?.usuario === s.u
      && data && Object.keys(data).every((k) => k === 'senha_hash');
    if (!proprioPwd) return 'escrita-somente-admin';
  }
  if ((method === 'update' || method === 'delete') && !(filters && Object.keys(filters).length)) return 'sem-filtro';
  return null;
}

// Administrador vê a senha só enquanto ela ainda está em texto (provisória). Senha já criptografada nunca é devolvida.
const semSenha = (rows, admin) => (Array.isArray(rows) ? rows : [rows]).forEach((r) => { if (r && typeof r === 'object' && !(admin && r.senha_hash && !isHashed(r.senha_hash))) delete r.senha_hash; });

export default async function handler(req, res) {
  applyCors(req, res, 'GET, POST, PUT, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();

  // Login: POST /api/db { method:'login', usuario, senha } (não cria função nova — limite de 12 no plano Hobby)
  if (req.body && req.body.method === 'login') return handleLogin(req, res);
  // Renovação silenciosa da sessão (token novo a cada uso; confere se o usuário segue ativo)
  if (req.body && req.body.method === 'renew') return handleRenew(req, res);

  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    return res.status(500).json({ error: 'Supabase não configurado (SUPABASE_URL / SUPABASE_SERVICE_KEY ausentes)' });
  }

  const { method, table, data, filters, select, order, onConflict } = req.body || {};
  if (!method || !table) {
    return res.status(400).json({ error: 'method e table são obrigatórios' });
  }

  // ── Validação de entrada (sempre ativa) ───────────────────────────────
  if (typeof table !== 'string' || !RE_IDENT.test(table) || table === 'bling_tokens') {
    return res.status(400).json({ error: 'table inválida' });
  }
  if (filters && (typeof filters !== 'object' || Object.keys(filters).some((c) => !RE_IDENT.test(c)))) {
    return res.status(400).json({ error: 'filters inválidos' });
  }
  if ((select != null && (typeof select !== 'string' || !RE_SELECT.test(select)))
    || (order != null && (typeof order !== 'string' || !RE_ORDER.test(order)))
    || (onConflict != null && (typeof onConflict !== 'string' || !RE_CONFLICT.test(onConflict)))) {
    return res.status(400).json({ error: 'parâmetros inválidos' });
  }

  // ── Autenticação e permissões ─────────────────────────────────────────
  const session = requireAuth(req, res);
  if (!session) return; // já respondeu 401/403 (modo bloqueio)
  const negado = policy(session, method, table, data, filters);
  if (negado) {
    if (enforcing()) return res.status(403).json({ error: 'Operação não permitida (' + negado + ')' });
    console.warn('[auth-report-only]', JSON.stringify({ reason: negado, method, table, user: session.u }));
  }

  // Senha nunca é gravada em texto puro quando o bloqueio está ligado
  let body = data;
  if (enforcing() && table === 'users' && data && method !== 'select') {
    const fix = (o) => (o && o.senha_hash && !isHashed(o.senha_hash) ? { ...o, senha_hash: hashPassword(String(o.senha_hash)) } : o);
    body = Array.isArray(data) ? data.map(fix) : fix(data);
  }

  const baseHeaders = {
    'apikey': SUPABASE_KEY,
    'Authorization': `Bearer ${SUPABASE_KEY}`,
    'Content-Type': 'application/json'
  };

  function buildQuery() {
    const params = [];
    if (filters && typeof filters === 'object') {
      for (const [col, val] of Object.entries(filters)) {
        params.push(`${col}=eq.${encodeURIComponent(val)}`);
      }
    }
    if (method === 'select') {
      params.push(`select=${encodeURIComponent(select || '*')}`);
      if (order) params.push(`order=${encodeURIComponent(order)}`);
    }
    return params.length ? `?${params.join('&')}` : '';
  }

  try {
    let url = `${SUPABASE_URL}/rest/v1/${table}${buildQuery()}`;
    let opts = { headers: { ...baseHeaders } };

    if (method === 'select') {
      opts.method = 'GET';
    } else if (method === 'insert') {
      opts.method = 'POST';
      opts.headers['Prefer'] = 'return=representation';
      opts.body = JSON.stringify(body);
    } else if (method === 'upsert') {
      opts.method = 'POST';
      opts.headers['Prefer'] = 'resolution=merge-duplicates,return=representation';
      if (onConflict) url += (url.includes('?') ? '&' : '?') + `on_conflict=${encodeURIComponent(onConflict)}`;
      opts.body = JSON.stringify(body);
    } else if (method === 'update') {
      opts.method = 'PATCH';
      opts.headers['Prefer'] = 'return=representation';
      opts.body = JSON.stringify(body);
    } else if (method === 'delete') {
      opts.method = 'DELETE';
      opts.headers['Prefer'] = 'return=representation';
    } else {
      return res.status(400).json({ error: 'method inválido: ' + method });
    }

    const resp = await fetch(url, opts);
    const text = await resp.text();
    const result = text ? JSON.parse(text) : [];

    if (!resp.ok) {
      return res.status(resp.status).json({ error: result });
    }
    if (enforcing() && table === 'users') semSenha(result, session.r === 'admin'); // o navegador não recebe senhas criptografadas
    return res.status(200).json({ data: result });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
