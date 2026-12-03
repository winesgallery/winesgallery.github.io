import { applyCors, requireAuth, readSession } from './_auth.js';
// api/bling-nf.js
// Busca no Bling as notas fiscais dos pedidos que ainda estão "aguardando NF" e grava em pedido_fluxo.
// POST (ou GET, para uso em cron) sem corpo: verifica até 12 pedidos pendentes, os verificados há mais tempo primeiro.
// Pedidos com NF informada à mão (nf_manual = true) nunca são tocados.

export default async function handler(req, res) {
  applyCors(req, res, 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!requireAuth(req, res)) return;

  const SB = process.env.SUPABASE_URL;
  const KEY = process.env.SUPABASE_SERVICE_KEY;
  const CID = process.env.BLING_CLIENT_ID;
  const CSEC = process.env.BLING_CLIENT_SECRET;
  if (!SB || !KEY || !CID || !CSEC) return res.status(500).json({ error: 'Variáveis de ambiente não configuradas' });

  // Diagnóstico SOMENTE LEITURA (administrador): lê uma NF pelo número e lista os campos que o Bling devolve.
  // Faz apenas GET no Bling; não grava nada no Bling nem no banco. Uso: /api/bling-nf?modo=ler-nf&numero=000174
  if (req.query && req.query.modo === 'ler-nf') {
    const ses = readSession(req);
    if (!ses || ses.r !== 'admin') return res.status(403).json({ error: 'Somente administrador' });
    try {
      const numero = String(req.query.numero || '').replace(/\D/g, '');
      if (!numero) return res.status(400).json({ error: 'Informe o número da NF' });
      const token = await getValidAccessToken(SB, KEY, CID, CSEC);
      if (!token) return res.status(401).json({ error: 'Bling não conectado' });
      const bh = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
      const lr = await fetch(`https://api.bling.com.br/Api/v3/nfe?tipo=1&numero=${encodeURIComponent(String(Number(numero)))}&limite=5`, { headers: bh });
      const lj = await lr.json();
      if (!lr.ok) return res.status(lr.status).json({ etapa: 'lista', erro: lj });
      const achada = (lj.data || []).find(x => String(x.numero).replace(/\D/g, '').replace(/^0+/, '') === String(Number(numero))) || (lj.data || [])[0];
      if (!achada) return res.status(404).json({ error: 'NF não encontrada no Bling', lista: lj });
      const dr = await fetch(`https://api.bling.com.br/Api/v3/nfe/${achada.id}`, { headers: bh });
      const dj = await dr.json();
      if (!dr.ok) return res.status(dr.status).json({ etapa: 'detalhe', erro: dj });
      const campos = [];
      const walk = (v, path) => {
        if (campos.length > 900) return;
        if (Array.isArray(v)) { if (!v.length) campos.push(path + ' = []'); v.slice(0, 3).forEach((x, i) => walk(x, `${path}[${i}]`)); }
        else if (v && typeof v === 'object') { Object.keys(v).forEach(k => walk(v[k], path ? `${path}.${k}` : k)); }
        else campos.push(`${path} = ${String(v).slice(0, 60)}`);
      };
      walk(dj.data || dj, '');
      const txt = campos.join('\n').toLowerCase();
      const achados = {};
      ['ipi', 'pis', 'cofins', 'ibs', 'cbs', 'icms', 'cfop', 'retenc', 'partilha', 'importac', 'funrural', 'cest', 'classificacaofiscal', 'indicadorpresenca', 'regime', 'consumidorfinal', 'serie'].forEach(k => { achados[k] = txt.includes(k); });
      return res.status(200).json({ id: achada.id, numero: achada.numero, achados, total: campos.length, campos });
    } catch (e) {
      return res.status(500).json({ error: e.message });
    }
  }

  // Comparação SOMENTE LEITURA (administrador): lê no Bling as NFs de venda já emitidas e extrai natureza, finalidade, CFOP e tributação por item,
  // para conferir se o padrão fiscal é o mesmo entre pedidos do mesmo canal. Não grava nada no Bling nem no banco.
  if (req.method === 'GET' && req.query && req.query.modo === 'comparar-nfs') {
    const ses = readSession(req);
    if (!ses || ses.r !== 'admin') return res.status(403).json({ error: 'Somente administrador' });
    try {
      const sbh = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
      const fl = await (await fetch(`${SB}/rest/v1/pedido_fluxo?nf_status=eq.emitida&nf_origem=eq.bling&nf_bling_id=not.is.null&select=pedido_id,nf_numero,nf_bling_id,nf_data&order=nf_data.desc&limit=15`, { headers: sbh })).json();
      const ids = (Array.isArray(fl) ? fl : []).map(x => `"${String(x.pedido_id).replace(/"/g, '')}"`).join(',');
      const peds = ids ? await (await fetch(`${SB}/rest/v1/pedidos?id=in.(${encodeURIComponent(ids)})&select=id,tipo,fat_forma,total`, { headers: sbh })).json() : [];
      const pm = {}; (Array.isArray(peds) ? peds : []).forEach(x => { pm[x.id] = x; });
      const token = await getValidAccessToken(SB, KEY, CID, CSEC);
      if (!token) return res.status(401).json({ error: 'Bling não conectado' });
      const bh = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const pick = (o, re) => { const r = []; const w = (v, path) => { if (r.length > 40) return; if (Array.isArray(v)) v.slice(0, 6).forEach((x, i) => w(x, `${path}[${i}]`)); else if (v && typeof v === 'object') Object.keys(v).forEach(k => w(v[k], path ? `${path}.${k}` : k)); else if (re.test(path) && v !== null && v !== '' && v !== 0) r.push(`${path}=${String(v).slice(0, 50)}`); }; w(o, ''); return r; };
      const nfs = [];
      for (const f of (Array.isArray(fl) ? fl : [])) {
        const dr = await fetch(`https://api.bling.com.br/Api/v3/nfe/${encodeURIComponent(f.nf_bling_id)}`, { headers: bh });
        const dj = await dr.json().catch(() => ({}));
        const d = dj.data || {};
        const ped = pm[f.pedido_id] || {};
        const itens = Array.isArray(d.itens) ? d.itens : [];
        nfs.push({
          numero: f.nf_numero, pedido: f.pedido_id, canal: ped.tipo || null, forma: ped.fat_forma || null,
          ok: dr.ok, erro: dr.ok ? null : ('Bling ' + dr.status),
          tipo: d.tipo, finalidade: d.finalidade, situacao: d.situacao,
          natureza: (d.naturezaOperacao && (d.naturezaOperacao.descricao || d.naturezaOperacao.id)) || null,
          cfops: [...new Set(itens.map(i => i.cfop).filter(Boolean))],
          fiscal: pick(d, /(cfop|icms|pis|cofins|ipi|cst|csosn|origem|natureza|finalidade|presenca|consumidor|regime)/i).slice(0, 40),
        });
        await wait(400);
      }
      return res.status(200).json({ total: nfs.length, nfs });
    } catch (e) { return res.status(500).json({ error: e.message }); }
  }

  const sb = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const out = { verificados: 0, emitidas: [], semNota: 0, xmlCompletados: [], erros: [] };

  // Naturezas de operação do Bling (somente leitura)
  if (req.method === 'GET' && req.query && req.query.modo === 'naturezas') {
    try {
      const token = await getValidAccessToken(SB, KEY, CID, CSEC);
      if (!token) return res.status(401).json({ error: 'Bling não conectado' });
      const nr = await fetch('https://api.bling.com.br/Api/v3/naturezas-operacoes?limite=100', { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
      const nj = await nr.json();
      if (!nr.ok) return res.status(nr.status).json({ error: 'Bling ' + nr.status });
      return res.status(200).json({ naturezas: (nj.data || []).map(n => ({ id: n.id, descricao: n.descricao, situacao: n.situacao, padrao: !!n.padrao })) });
    } catch (e) { return res.status(500).json({ error: e.message }); }
  }
  // Emissão de NF a partir do pedido. simular=true (padrão) só confere; gerar de verdade exige administrador e a liberação em financeiro_config.
  if (req.method === 'POST' && req.body && req.body.modo === 'emitir') {
    try {
      const ses = readSession(req);
      const simular = req.body.simular !== false;
      const pid = String(req.body.pedido_id || '');
      if (!pid) return res.status(400).json({ error: 'Informe o pedido' });
      const q = async (u) => (await (await fetch(`${SB}/rest/v1/${u}`, { headers: sb })).json());
      const p = (await q(`pedidos?id=eq.${encodeURIComponent(pid)}&select=id,status,total,bling_id,cliente_snapshot,itens_snapshot,fat_forma`))[0];
      if (!p) return res.status(404).json({ error: 'Pedido não encontrado' });
      const fl = (await q(`pedido_fluxo?pedido_id=eq.${encodeURIComponent(pid)}&select=nf_status`))[0];
      const cfg = (await q(`financeiro_config?chave=eq.nf_emissao_ativa&select=valor`))[0];
      const flag = cfg && Number(cfg.valor) === 1;
      let cli = p.cliente_snapshot; for (let i = 0; i < 3 && typeof cli === 'string'; i++) { try { cli = JSON.parse(cli); } catch (e) { break; } }
      let its = p.itens_snapshot; for (let i = 0; i < 3 && typeof its === 'string'; i++) { try { its = JSON.parse(its); } catch (e) { break; } }
      cli = cli || {}; its = Array.isArray(its) ? its : [];
      const doc = String(cli.cnpj || cli.cpf || '').replace(/\D/g, '');
      const checks = [
        { ok: p.status === 'fechado', txt: 'Pedido fechado' },
        { ok: !(fl && fl.nf_status === 'emitida'), txt: 'Ainda sem NF emitida' },
        { ok: doc.length === 11 || doc.length === 14, txt: 'CPF/CNPJ válido' },
        { ok: its.length > 0 && its.every(x => Number(x.qty) > 0 && Number(x.price) > 0), txt: 'Itens com quantidade e preço' },
        { ok: Number(p.total) > 0, txt: 'Total maior que zero' },
        { ok: !!p.bling_id, txt: 'Pedido existe no Bling' },
      ];
      const ok = checks.every(c => c.ok);
      if (simular) return res.status(200).json({ ok, simulado: true, checks, mensagem: ok ? 'Simulação concluída: o pedido está pronto. Nada foi criado no Bling.' : 'Há pendências. Nada foi criado no Bling.' });
      if (!ses || ses.r !== 'admin') return res.status(403).json({ error: 'Somente administrador gera NF', checks });
      if (!flag) return res.status(403).json({ error: 'Geração de NF pelo sistema está bloqueada', checks });
      if (!ok) return res.status(422).json({ error: 'Pedido com pendências', checks });
      const token = await getValidAccessToken(SB, KEY, CID, CSEC);
      if (!token) return res.status(401).json({ error: 'Bling não conectado' });
      const gr = await fetch(`https://api.bling.com.br/Api/v3/pedidos/vendas/${encodeURIComponent(p.bling_id)}/gerar-nfe`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
      const gj = await gr.json().catch(() => ({}));
      if (!gr.ok) return res.status(gr.status).json({ error: 'Bling ' + gr.status + ': ' + JSON.stringify(gj).slice(0, 250), checks });
      return res.status(200).json({ ok: true, checks, mensagem: 'NF gerada no Bling. Confira e envie à SEFAZ pelo Bling; o sistema recebe o número e o PDF na próxima verificação.', retorno: gj });
    } catch (e) { return res.status(500).json({ error: e.message }); }
  }

  try {
    const pend = await (await fetch(
      `${SB}/rest/v1/pedido_fluxo?nf_status=eq.aguardando&nf_manual=eq.false&select=pedido_id&order=nf_verificado_em.asc.nullsfirst&limit=12`,
      { headers: sb })).json();
    // NFs já emitidas, mas ainda sem XML (o Bling às vezes libera o XML depois do PDF): completa depois
    const semXml = await (await fetch(
      `${SB}/rest/v1/pedido_fluxo?nf_status=eq.emitida&nf_manual=eq.false&nf_xml_url=is.null&nf_bling_id=not.is.null&select=pedido_id,nf_bling_id,nf_pdf_url&order=nf_verificado_em.asc.nullsfirst&limit=8`,
      { headers: sb })).json();
    const listaPend = Array.isArray(pend) ? pend : [];
    const listaSemXml = Array.isArray(semXml) ? semXml : [];
    if (!listaPend.length && !listaSemXml.length) return res.status(200).json(out);

    const inList = listaPend.map(r => `"${String(r.pedido_id).replace(/"/g, '')}"`).join(',');
    const peds = await (await fetch(
      `${SB}/rest/v1/pedidos?id=in.(${encodeURIComponent(inList)})&select=id,bling_id`, { headers: sb })).json();
    const blingDe = {};
    (peds || []).forEach(p => { blingDe[p.id] = p.bling_id; });
    // amostras (bonificação) também têm NF: o ID do Bling delas fica em pedidos_amostras
    const faltam = listaPend.map(r => r.pedido_id).filter(id => !blingDe[id]);
    if (faltam.length) {
      const il = faltam.map(id => `"${String(id).replace(/"/g, '')}"`).join(',');
      const ams = await (await fetch(
        `${SB}/rest/v1/pedidos_amostras?id=in.(${encodeURIComponent(il)})&select=id,bling_id`, { headers: sb })).json();
      (Array.isArray(ams) ? ams : []).forEach(a => { blingDe[a.id] = a.bling_id; });
    }

    const token = await getValidAccessToken(SB, KEY, CID, CSEC);
    if (!token) return res.status(401).json({ error: 'Bling não conectado. Acesse /api/bling-connect.' });
    const bh = { Authorization: `Bearer ${token}`, Accept: 'application/json' };

    const patch = (pid, data) => fetch(`${SB}/rest/v1/pedido_fluxo?pedido_id=eq.${encodeURIComponent(pid)}`,
      { method: 'PATCH', headers: sb, body: JSON.stringify(data) });

    for (const r of listaPend) {
      const pid = r.pedido_id;
      const bid = blingDe[pid];
      const agora = new Date().toISOString();
      try {
        out.verificados++;
        if (!bid) { await patch(pid, { nf_verificado_em: agora, nf_erro: 'Pedido sem ID do Bling' }); continue; }
        const pr = await fetch(`https://api.bling.com.br/Api/v3/pedidos/vendas/${bid}`, { headers: bh });
        const pj = await pr.json();
        if (!pr.ok) throw new Error('Bling pedido ' + pr.status + ': ' + JSON.stringify(pj).slice(0, 200));
        const nfId = pj?.data?.notaFiscal?.id;
        await sleep(400);
        if (!nfId) { out.semNota++; await patch(pid, { nf_verificado_em: agora, nf_erro: null, nf_etapa: 'pedido_venda', nf_bling_id: null, nf_bling_situacao: null }); continue; }
        const nr = await fetch(`https://api.bling.com.br/Api/v3/nfe/${nfId}`, { headers: bh });
        const nj = await nr.json();
        if (!nr.ok) throw new Error('Bling NF ' + nr.status + ': ' + JSON.stringify(nj).slice(0, 200));
        const d = nj?.data || {};
        const numero = d.numero ? String(d.numero) : '';
        const chave = d.chaveAcesso || '';
        const sit = d.situacao != null ? String(d.situacao) : '';
        const saida = d.tipo == null || Number(d.tipo) === 1; // só NF de saída (venda); entrada/importação não conta
        const emitida = saida && !!numero && (!!chave || sit === '5' || sit === '6');
        if (!emitida) {
          await patch(pid, { nf_verificado_em: agora, nf_bling_id: String(nfId), nf_bling_situacao: sit, nf_etapa: 'nf_gerada', nf_erro: saida ? null : 'A nota ligada a este pedido no Bling é de entrada, não de venda' });
        } else {
          await patch(pid, {
            nf_status: 'emitida', nf_etapa: 'emitida', nf_origem: 'bling', nf_bling_id: String(nfId), nf_bling_situacao: sit,
            nf_numero: numero, nf_serie: d.serie != null ? String(d.serie) : null, nf_chave: chave || null,
            nf_data: d.dataEmissao ? String(d.dataEmissao).slice(0, 10) : null,
            nf_pdf_url: d.linkPDF || d.linkDanfe || null, nf_xml_url: d.xml || d.linkXml || null,
            nf_verificado_em: agora, nf_emitida_em: agora, nf_erro: null,
          });
          await fetch(`${SB}/rest/v1/pedido_fluxo_historico`, { method: 'POST', headers: sb,
            body: JSON.stringify({ pedido_id: pid, etapa: 'nf', texto: 'NF ' + numero + ' emitida (buscada no Bling)', usuario: 'sistema' }) });
          out.emitidas.push(pid);
        }
        await sleep(400);
      } catch (e) {
        out.erros.push({ pedido: pid, erro: e.message });
        await patch(pid, { nf_verificado_em: agora, nf_erro: String(e.message).slice(0, 300) });
      }
    }
    // completa o XML das NFs que já saíram só com o PDF
    for (const r of listaSemXml) {
      const pid = r.pedido_id;
      try {
        const nr = await fetch(`https://api.bling.com.br/Api/v3/nfe/${r.nf_bling_id}`, { headers: bh });
        const nj = await nr.json();
        if (!nr.ok) throw new Error('Bling NF ' + nr.status + ': ' + JSON.stringify(nj).slice(0, 200));
        const d = nj?.data || {};
        const xml = d.xml || d.linkXml || null;
        const agora = new Date().toISOString();
        const upd = { nf_verificado_em: agora, nf_erro: null };
        if (xml) upd.nf_xml_url = xml;
        if (!r.nf_pdf_url && (d.linkPDF || d.linkDanfe)) upd.nf_pdf_url = d.linkPDF || d.linkDanfe;
        await patch(pid, upd);
        if (xml) out.xmlCompletados.push(pid);
        await sleep(400);
      } catch (e) {
        out.erros.push({ pedido: pid, erro: e.message });
        await patch(pid, { nf_verificado_em: new Date().toISOString(), nf_erro: String(e.message).slice(0, 300) });
      }
    }
    return res.status(200).json(out);
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}

async function getValidAccessToken(SB, KEY, CID, CSEC) {
  const headers = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
  const rows = await (await fetch(`${SB}/rest/v1/bling_tokens?id=eq.1&select=*`, { headers })).json();
  const row = rows?.[0];
  if (!row?.refresh_token) return null;
  const exp = row.expires_at ? new Date(row.expires_at).getTime() : 0;
  if (Date.now() <= exp - 60000) return row.access_token;
  const basic = Buffer.from(`${CID}:${CSEC}`).toString('base64');
  const rr = await fetch('https://api.bling.com.br/Api/v3/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: `Basic ${basic}` },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: row.refresh_token }),
  });
  const rd = await rr.json();
  if (!rr.ok || !rd.access_token) return null;
  await fetch(`${SB}/rest/v1/bling_tokens?id=eq.1`, {
    method: 'PATCH', headers,
    body: JSON.stringify({ access_token: rd.access_token, refresh_token: rd.refresh_token || row.refresh_token,
      expires_at: new Date(Date.now() + (rd.expires_in || 21600) * 1000).toISOString(), updated_at: new Date().toISOString() }),
  });
  return rd.access_token;
}
