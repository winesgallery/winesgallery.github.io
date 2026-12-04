// api/_auth.js — autenticação no servidor (sessão assinada) e helpers de segurança.
// Arquivos com prefixo "_" não viram rota na Vercel; só são importados pelas funções.
//
// Variáveis de ambiente (Vercel):
//   SESSION_SECRET   obrigatória p/ login: texto aleatório com 32+ caracteres
//   AUTH_ENFORCE     "1" liga o bloqueio. Sem ela, roda em MODO RELATÓRIO: nada é
//                    bloqueado, apenas registrado nos logs ("[auth-report-only]").
//   ALLOWED_ORIGINS  (opcional) origens extras permitidas no CORS, separadas por vírgula
import crypto from 'node:crypto';

// Sessão deslizante: cada renovação (o navegador renova sozinho enquanto o sistema está em uso) vale mais 14 dias.
// Só pede senha de novo quem ficar 14 dias sem abrir o sistema ou quem for desativado.
const TTL_SECONDS = 14 * 24 * 60 * 60;
const DEFAULT_ORIGINS = [
  'https://winesgallery-github-io.vercel.app',
  'https://winesgallery.github.io',
  'https://winesgallery.com.br',
  'https://www.winesgallery.com.br',
];

export const enforcing = () => process.env.AUTH_ENFORCE === '1';

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('SESSION_SECRET ausente ou curta (mínimo 32 caracteres)');
  return s;
}
const b64u = (x) => Buffer.from(x).toString('base64url');
const hmac = (data) => crypto.createHmac('sha256', secret()).update(data).digest('base64url');

export function signToken(user) {
  const payload = b64u(JSON.stringify({
    u: user.user, r: user.role, n: user.name,
    exp: Math.floor(Date.now() / 1000) + TTL_SECONDS,
  }));
  return `${payload}.${hmac(payload)}`;
}

// Retorna { u, r, n, exp } se o token do header Authorization for válido; senão null.
export function readSession(req) {
  try {
    const h = req.headers['authorization'] || '';
    if (!h.startsWith('Bearer ')) return null;
    const [payload, sig] = h.slice(7).split('.');
    if (!payload || !sig) return null;
    const a = Buffer.from(sig);
    const b = Buffer.from(hmac(payload));
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!data.exp || data.exp < Date.now() / 1000) return null;
    return data;
  } catch (e) {
    return null;
  }
}

// ── Senhas ────────────────────────────────────────────────────────────────
// Formato novo: "scrypt$<salt>$<hash>". Formato legado: texto puro (como está hoje no banco).
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('base64url');
  const h = crypto.scryptSync(pw, salt, 32).toString('base64url');
  return `scrypt$${salt}$${h}`;
}
export function isHashed(v) { return typeof v === 'string' && v.startsWith('scrypt$'); }

export function checkPassword(pw, stored) {
  if (typeof stored !== 'string' || !stored || typeof pw !== 'string') return { ok: false, legacy: false };
  if (isHashed(stored)) {
    const [, salt, h] = stored.split('$');
    const calc = crypto.scryptSync(pw, salt, 32);
    const ref = Buffer.from(h || '', 'base64url');
    return { ok: ref.length === calc.length && crypto.timingSafeEqual(calc, ref), legacy: false };
  }
  // legado: compara em tempo constante via hash dos dois lados
  const a = crypto.createHash('sha256').update(pw).digest();
  const b = crypto.createHash('sha256').update(stored).digest();
  return { ok: crypto.timingSafeEqual(a, b), legacy: true };
}

// ── CORS ──────────────────────────────────────────────────────────────────
export function applyCors(req, res, methods = 'GET, POST, OPTIONS') {
  const origin = req.headers.origin;
  const allowed = [
    ...DEFAULT_ORIGINS,
    ...(process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  ];
  if (!enforcing()) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (origin && !allowed.includes(origin)) {
      console.warn('[auth-report-only]', JSON.stringify({ reason: 'origin-nao-listada', origin, path: req.url }));
    }
  } else if (origin && allowed.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', methods);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

// ── Guarda ────────────────────────────────────────────────────────────────
// Uso: const s = requireAuth(req, res); if (!s) return;
// Modo relatório: nunca bloqueia; registra o que seria negado e devolve sessão "anon".
export function requireAuth(req, res, { roles } = {}) {
  const s = readSession(req);
  if (s && (!roles || roles.includes(s.r))) return s;
  const reason = s ? 'sem-permissao' : 'sem-sessao';
  if (!enforcing()) {
    console.warn('[auth-report-only]', JSON.stringify({ reason, path: req.url, origin: req.headers.origin || null, auth: (req.headers['authorization'] || '').slice(0, 7) || null, authLen: (req.headers['authorization'] || '').length, m: req.body && req.body.method, t: req.body && req.body.table, ua: String(req.headers['user-agent'] || '').slice(0, 40), ref: String(req.headers['referer'] || '').slice(0, 60) }));
    return s || { u: '(anon)', r: 'anon', legacy: true };
  }
  res.status(s ? 403 : 401).json({ error: s ? 'Sem permissão' : 'Não autenticado' });
  return null;
}
