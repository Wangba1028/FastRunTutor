// 寄信：由資料庫排程呼叫（email_kick），從 email_outbox 取信 → Resend 寄出 → 回寫結果
// 需要的密鑰：RESEND_API_KEY（在 Supabase 後台 Edge Functions → Secrets 設定，不要放進程式庫）
import { createClient } from 'npm:@supabase/supabase-js@2';
import { render } from './templates.js';

const FROM = Deno.env.get('MAIL_FROM') || '快跑家教 <notify@mail.kcghq.com>';
const REPLY_TO = 'service@kcghq.com';
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: ok } = await db.rpc('email_check_secret', { p: req.headers.get('x-cron-secret') || '' });
  if (ok !== true) return json({ error: 'forbidden' }, 403);
  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) return json({ error: 'RESEND_API_KEY not set' }, 503);   // 還沒設定金鑰：不取信，信會留著等

  const { data: jobs, error } = await db.rpc('email_claim', { p_n: 10 });
  if (error) { console.error('claim', error.message); return json({ error: 'claim' }, 500); }
  let sent = 0;
  for (const j of jobs || []) {
    let good = false, id: string | null = null, why = '', subject = '';
    try {
      const m = render(j); subject = m.subject;
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'Idempotency-Key': `frt-email-${j.id}` },
        body: JSON.stringify({ from: FROM, to: [j.to], reply_to: REPLY_TO, subject: m.subject, html: m.html, text: m.text }),
        signal: AbortSignal.timeout(15000),
      });
      const b = await r.json().catch(() => ({}));
      good = r.ok; id = b.id || null; if (!r.ok) why = `${r.status} ${b.message || ''}`;
    } catch (e) { why = e instanceof Error ? e.message : 'error'; }
    const d = await db.rpc('email_done', { p_id: j.id, p_ok: good, p_sent_to: j.to, p_subject: subject, p_provider: id, p_error: why });
    if (d.error) console.error('done', j.id, d.error.message);
    if (good) sent++;
    await new Promise((r) => setTimeout(r, 600));   // Resend 有每秒次數限制
  }
  return json({ claimed: (jobs || []).length, sent });
});
