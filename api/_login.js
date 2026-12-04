// api/_login.js — valida usuário/senha NO SERVIDOR e devolve um token de sessão assinado.
// O navegador nunca mais recebe a tabela de usuários com senhas.
// Chamado por api/db.js quando o body traz { method: 'login' }. Fica num arquivo com prefixo "_"
// porque o plano Hobby da Vercel limita a 12 funções (api/*.js sem "_").
import { signToken, readSession, checkPassword, hashPassword, enforcing } from './_auth.js';

const ROLE_NAME = { 4: 'admin', 5: 'gerente', 6: 'vendedor', 7: 'coordenador' };
const MAX_FALHAS = 8;
const JANELA_MS = 15 * 60 * 1000;
const falhas = new Map(); // melhor esforço (memória da instância serverless)

function chave(req, usuario) {
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'ip?';
  return `${ip}|${usuario}`;
}
function bloqueado(k) {
  const r = falhas.get(k);
  if (!r) return false;
  if (Date.now() - r.desde > JANELA_MS) { falhas.delete(k); return false; }
  return r.n >= MAX_FALHAS;
}
function registraFalha(k) {
  const r = falhas.get(k);
  if (!r || Date.now() - r.desde > JANELA_MS) falhas.set(k, { n: 1, desde: Date.now() });
  else r.n += 1;
}

export async function handleLogin(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
  if (!SUPABASE_URL || !SUPABASE_KEY) return res.status(500).json({ error: 'Supabase não configurado' });

  const usuario = String(req.body?.usuario ?? '').trim().toLowerCase();
  const senha = String(req.body?.senha ?? '').trim();
  if (!usuario || !senha || usuario.length > 100 || senha.length > 200) {
    return res.status(400).json({ error: 'Informe usuário e senha' });
  }

  const k = chave(req, usuario);
  if (bloqueado(k)) return res.status(429).json({ error: 'Muitas tentativas. Aguarde alguns minutos.' });

  try {
    const headers = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' };
    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/users?select=id,usuario,nome,senha_hash,role_id,ativo,reporta_para&ativo=eq.true`,
      { headers },
    );
    if (!r.ok) return res.status(502).json({ error: 'Falha ao consultar usuários' });
    const rows = await r.json();
    const row = rows.find((x) => String(x.usuario || '').toLowerCase() === usuario);
    const chk = row ? checkPassword(senha, row.senha_hash) : { ok: false };

    if (!row || !chk.ok) {
      registraFalha(k);
      await new Promise((ok) => setTimeout(ok, 400));
      return res.status(401).json({ error: 'Usuário ou senha inválidos' });
    }
    falhas.delete(k);

    // Migra senha de texto puro para hash (só quando o bloqueio está ligado)
    if (chk.legacy && enforcing()) {
      await fetch(`${SUPABASE_URL}/rest/v1/users?id=eq.${encodeURIComponent(row.id)}`, {
        method: 'PATCH',
        headers: { ...headers, Prefer: 'return=minimal' },
        body: JSON.stringify({ senha_hash: hashPassword(senha) }),
      }).catch(() => {});
    }

    const user = {
      id: row.id,
      user: String(row.usuario || '').toLowerCase(),
      name: row.nome || row.usuario,
      role: ROLE_NAME[row.role_id] || 'vendedor',
      reportaPara: String(row.reporta_para || '').toLowerCase() || null,
    };
    const token = signToken(user);
    console.warn('[login-ok]', user.user, 'tokenLen=' + token.length);
    return res.status(200).json({ token, user });
  } catch (err) {
    console.error('[login-erro]', err && err.message);
    return res.status(500).json({ error: 'Login indisponível: ' + err.message });
  }
}

// Renovação silenciosa: { method:'renew' } com o token ainda válido no header Authorization.
// Confere no banco se o usuário continua ativo e com que perfil, e devolve um token novo (+14 dias).
// Assim ninguém precisa digitar a senha de novo, e quem for desativado perde o acesso na próxima renovação.
export async function handleRenew(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });
  const s = readSession(req);
  if (!s || !s.u) return res.status(401).json({ error: 'Sessão inválida ou vencida' });

  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
  if (!SUPABASE_URL || !SUPABASE_KEY) return res.status(500).json({ error: 'Supabase não configurado' });

  try {
    const headers = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` };
    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/users?select=id,usuario,nome,role_id,ativo,reporta_para&usuario=eq.${encodeURIComponent(s.u)}&limit=1`,
      { headers },
    );
    // Falha do banco não derruba a sessão: o navegador tenta de novo mais tarde.
    if (!r.ok) return res.status(502).json({ error: 'Falha ao consultar usuários' });
    const rows = await r.json();
    const row = rows[0];
    if (!row || row.ativo !== true) return res.status(401).json({ error: 'Usuário desativado' });

    const user = {
      id: row.id,
      user: String(row.usuario || '').toLowerCase(),
      name: row.nome || row.usuario,
      role: ROLE_NAME[row.role_id] || 'vendedor',
      reportaPara: String(row.reporta_para || '').toLowerCase() || null,
    };
    return res.status(200).json({ token: signToken(user), user });
  } catch (err) {
    console.error('[renew-erro]', err && err.message);
    return res.status(502).json({ error: 'Renovação indisponível' });
  }
}
