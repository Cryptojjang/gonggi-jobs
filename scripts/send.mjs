// 공기업 채용 알리미 매일 발송 (GitHub Actions 08:00 KST)
// node scripts/send.mjs [data/jobs.json] [--dry] [--force] [--only=<chatId>]   env: ALIMI_ADMIN_KEY
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { gongMatch, gongDday } = require('./match.cjs');

const API = 'https://gonggi-alimi.pages.dev/api/admin';
const SITE = 'https://gonggi-alimi.pages.dev';
const KEY = process.env.ALIMI_ADMIN_KEY;
const args = process.argv.slice(2);
const DRY = args.includes('--dry'), FORCE = args.includes('--force');
const ONLY = (args.find(a => a.startsWith('--only=')) || '').slice(7);
const dataPath = args.find(a => !a.startsWith('--')) || 'data/jobs.json';
if (!KEY) { console.error('ALIMI_ADMIN_KEY 없음'); process.exit(1); }

const now = new Date(Date.now() + 9 * 3600e3);
const today = now.toISOString().slice(0, 10);
const WD = '일월화수목금토'[now.getUTCDay()];
const items = JSON.parse(fs.readFileSync(dataPath, 'utf8')).items || [];
const api = async (p, body) => {
  const r = await fetch(API + p, { method: body ? 'POST' : 'GET', headers: { 'x-admin-key': KEY, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(p + ' ' + r.status + ' ' + await r.text());
  return r.json();
};
const cut = (s, n) => (s = String(s || '').replace(/\s+/g, ' ').trim()).length > n ? s.slice(0, n - 1) + '…' : s;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const a = (url, t) => `<a href="${esc(url)}">${esc(t)}</a>`;
const mmdd = d => d ? d.slice(5).replace('-', '/') : '';
const daysLeft = end => end ? Math.round((Date.parse(end) - Date.parse(today)) / 86400000) : null;
function condQuery(c) {
  const q = new URLSearchParams();
  for (const k of ['r', 't', 'w']) if (c[k]?.length) q.set(k, c[k].join(','));
  if (c.x) q.set('x', '1'); if (c.k) q.set('k', c.k);
  const s = q.toString(); return s ? '/?' + s : '/';
}
const line = (i, n) => `<b>${n}. [${gongDday(i.end, today)}]</b> ${a(i.view, cut(i.title, 60))}\n   ${esc(cut(i.org, 20))} · ${esc(i.loc)} · ${esc(i.emp)}${i.end ? ' · 마감 ' + mmdd(i.end) : ''}`;

const { subs } = await api('/subs');
const messages = [];
for (const s of subs) {
  if (ONLY && String(s.chatId) !== ONLY) continue;
  if (!FORCE && s.lastSent && Date.now() - s.lastSent < 18 * 3600e3) continue;
  const matched = gongMatch(items, s.cond || {}, today);
  const sent = new Set(s.sent || []);
  const first = sent.size === 0;
  const fresh = matched.filter(i => !sent.has(i.id));
  const pick = fresh.slice(0, 10);
  const urgent = matched.filter(i => sent.has(i.id) && [1, 3].includes(daysLeft(i.end))).slice(0, 5);
  if (!pick.length && !urgent.length) continue;
  const parts = [`🏛️ <b>공기업 채용 알리미 · ${mmdd(today)}(${WD})</b>`];
  if (pick.length) {
    parts.push(first ? `지금 지원할 수 있는 맞춤 공고 ${matched.length}건 중 마감 순으로 ${pick.length}건이에요.` : `내 조건에 맞는 새 채용공고 ${fresh.length}건${fresh.length > pick.length ? ` (그중 ${pick.length}건)` : ''}`);
    parts.push(pick.map((i, k) => line(i, k + 1)).join('\n\n'));
  }
  if (urgent.length) parts.push('⏰ 마감 임박 (내 조건 공고)\n' + urgent.map(i => `• [${gongDday(i.end, today)}] ${a(i.view, cut(i.title, 50))}`).join('\n'));
  parts.push(`👉 ${a(SITE + condQuery(s.cond || {}), `내 맞춤 공고 ${matched.length}건 전체 보기 · 자소서 도우미`)}\n그만 받기: /stop`);
  parts.push('※ 지원 전 기관 원문 공고를 꼭 확인하세요.');
  messages.push({ chatId: s.chatId, text: parts.join('\n\n'), html: true, ids: first ? matched.map(i => i.id) : fresh.map(i => i.id) });
}
console.log(`구독 ${subs.length}명, 보낼 메시지 ${messages.length}건 (기준일 ${today}, 공고 ${items.length}건)`);
if (DRY) { for (const m of messages) console.log('---- ' + m.chatId + '\n' + m.text); process.exit(0); }
let ok = 0, fail = 0;
for (let i = 0; i < messages.length; i += 40) {
  const { results } = await api('/send', { messages: messages.slice(i, i + 40) });
  for (const r of results) r.ok ? ok++ : (fail++, console.log('실패', r.chatId, r.err));
}
console.log(`발송 완료: 성공 ${ok}, 실패 ${fail}`);
