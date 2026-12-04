# Segurança — autenticação no servidor

## O que mudou
- `api/_login.js` (chamado por `POST /api/db` com `method:'login'`): usuário e senha são validados **no servidor**; devolve um token assinado. A sessão é deslizante: o navegador renova sozinho (`method:'renew'`, a cada 30 min e ao voltar para a aba) e cada renovação vale mais 14 dias; a renovação confere no banco se o usuário continua ativo e com qual perfil. Quem fica 14 dias sem abrir o sistema, ou é desativado, volta a digitar a senha.
- `api/_auth.js`: token, hash de senha (scrypt), CORS e a guarda `requireAuth`.
- `api/db.js`: valida entrada, lista de tabelas permitidas (`bling_tokens` nunca), perfis, `update`/`delete` exigem filtro, `senha_hash` nunca volta ao navegador.
- Demais funções (`send-email`, `upload-*`, `extract-receipt`, `bling*`, `sync-bling`) exigem sessão. `bling-auth` e `bling-connect` ficam abertos (retorno do OAuth do Bling).
- `index.html`: login via `/api/db` (`method:'login'`); o token fica guardado no navegador (`localStorage`, chave `wg_sess_v1`), é anexado automaticamente em toda chamada `/api/` e é apagado ao clicar em Sair. Em computador compartilhado, use Sair. Senhas fixas (`defaultUsers`) removidas.

## Variáveis na Vercel
| Variável | Para quê |
|---|---|
| `SESSION_SECRET` | **Obrigatória.** Texto aleatório com 32+ caracteres. |
| `AUTH_ENFORCE` | `1` liga o bloqueio. Sem ela, **modo relatório**: nada é bloqueado, só registrado nos logs como `[auth-report-only]`. |
| `ALLOWED_ORIGINS` | Opcional. Origens extras permitidas no CORS, separadas por vírgula. |
| `ANTHROPIC_API_KEY` | Necessária para `extract-receipt` (leitura de comprovante e sugestão de categoria por IA). Confirmar na Vercel que está cadastrada. |

> Situação em 01/12/2026: `AUTH_ENFORCE=1` está ligado (bloqueio ativo).

## Como ligar (sem derrubar o sistema)
1. Faça o merge deste PR. Sem `SESSION_SECRET` nada muda: o login cai no fluxo antigo.
2. Cadastre `SESSION_SECRET` e faça redeploy. O login passa a ser no servidor; ainda em modo relatório.
3. Use o sistema por alguns dias e leia os logs (`[auth-report-only]`): mostram o que seria bloqueado (chamadas sem sessão, origens não listadas, tabelas fora da lista).
4. Corrija o que o relatório apontar e cadastre `AUTH_ENFORCE=1`. A partir daí as senhas de texto puro são migradas para hash no primeiro login de cada usuário.
5. Reverter é remover `AUTH_ENFORCE` e fazer redeploy.

## Pendências
- Trocar as senhas dos usuários que estavam em `defaultUsers` (ficaram no histórico do Git, que é público).
- (feito em 01/12/2026) Policies `allow_all` do Supabase removidas — ver `supabase/migrations/`.
- Refinar permissões por perfil/tabela (hoje: `rh_*` só admin; `users` e `user_permissions` escrita só admin).
- `js/*.js` parecem cópias antigas não carregadas pelo `index.html`.
