// 공기업 채용 알리미: 잡알리오(job.alio.go.kr) 진행 중 공고 수집 → data/jobs.json
// 의존성 없음. node scripts/update.mjs
import fs from 'node:fs';

const BASE = 'https://job.alio.go.kr';
const UA = { 'User-Agent': 'Mozilla/5.0 (gonggi-alimi; public recruitment notice aggregator)' };
const today = new Date(Date.now() + 9 * 3600e3);
const ymd = d => d.toISOString().slice(0, 10);
const dot = d => ymd(d).replace(/-/g, '.');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clean = s => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();

async function get(url, tries = 4) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30000) }); if (r.ok) return await r.text(); } catch (e) {}
    await sleep(5000 * (i + 1));
  }
  throw new Error('fetch failed ' + url);
}

// 잡알리오가 잠깐 안 열릴 때: 기존 자료가 36시간 안에 갱신됐으면 경고만 남기고 정상 종료한다.
// 36시간 넘게 갱신되지 못하면 실패로 끝내 알림 메일이 가게 한다. (2026-12-14)
function recentEnough(hours = 36) {
  try {
    const p = JSON.parse(fs.readFileSync('data/jobs.json', 'utf8'));
    return (Date.now() - Date.parse(p.updatedAt)) / 3600e3 < hours;
  } catch (e) { return false; }
}

function parseList(html) {
  const out = [];
  const body = html.slice(html.indexOf('<caption>채용정보</caption>'));
  for (const row of body.split('<tr>').slice(2)) {
    const m = row.match(/recruitview\.do\?idx=(\d+)"[^>]*\/?>([\s\S]*?)<\/a>/);
    if (!m) continue;
    const tds = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(x => clean(x[1]));
    // tds: [체크, 번호, 제목, 기관, 근무지, 고용형태, 등록일, 마감일(+D-n), 상태]
    const endRaw = (tds[7] || '').match(/(\d{2})\.(\d{2})\.(\d{2})/);
    out.push({
      id: m[1], title: clean(m[2]), org: tds[3] || '', loc: tds[4] || '', emp: tds[5] || '',
      reg: (tds[6] || '').replace(/\./g, '-'), end: endRaw ? `20${endRaw[1]}-${endRaw[2]}-${endRaw[3]}` : '',
      status: tds[8] || ''
    });
  }
  return out;
}

const LABELS = ['표준직무(NCS)', '학력정보', '근무분야', '채용구분', '고용형태', '대체인력여부', '근무지', '급여정보', '채용인원', '우대조건', '채용기간', '등록일'];
const KEYS = ['ncs', 'edu', 'field', 'hireType', 'emp', 'replace', 'loc', 'pay', 'count', 'pref', 'period', 'reg'];
function parseDetail(html) {
  const t = clean(html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, ''));
  const d = {};
  const u = t.match(/공고 URL\s*:\s*(\S+)/); if (u && /^https?:/.test(u[1])) d.url = u[1];
  let pos = t.indexOf(LABELS[0]);
  for (let i = 0; i < LABELS.length && pos >= 0; i++) {
    const start = t.indexOf(LABELS[i], pos); if (start < 0) continue;
    let end = -1;
    for (let j = i + 1; j < LABELS.length && end < 0; j++) end = t.indexOf(LABELS[j], start + LABELS[i].length);
    if (end < 0) end = t.indexOf("'", start + LABELS[i].length);
    d[KEYS[i]] = t.slice(start + LABELS[i].length, end > 0 ? end : start + 200).trim().slice(0, 300);
    pos = start + LABELS[i].length;
  }
  const q = t.indexOf('응시자격');
  if (q > 0) {
    let e = t.indexOf('우대내용', q); const e2 = t.indexOf('결격사유', q);
    if (e2 > 0 && (e < 0 || e2 < e)) e = e2;
    d.qual = t.slice(q + 4, e > 0 ? e : q + 700).trim().slice(0, 700);
  }
  return d;
}

function tags(j) {
  const s = `${j.title} ${j.emp} ${j.hireType || ''} ${j.field || ''}`;
  const t = [];
  if (/청년인턴|체험형|채용형 인턴|인턴/.test(s)) t.push('인턴');
  if (/^정규직/.test(j.emp)) t.push('정규직');
  if (/무기계약/.test(s)) t.push('무기계약직');
  if (/비정규직/.test(j.emp)) t.push('비정규직');
  if (/청년인턴/.test(j.emp)) t.push('인턴');
  if (/신입/.test(j.hireType || '')) t.push('신입');
  if (/경력/.test(j.hireType || '')) t.push('경력');
  if (/고졸|고등학교/.test(`${j.title} ${j.edu || ''}`)) t.push('고졸');
  if (/학력무관/.test(j.edu || '')) t.push('학력무관');
  if (/대체|휴직/.test(s) || j.replace === '예') t.push('대체인력');
  return [...new Set(t)];
}

(async () => {
  fs.mkdirSync('data/cache', { recursive: true });
  const cachePath = 'data/cache/details.json';
  const cache = fs.existsSync(cachePath) ? JSON.parse(fs.readFileSync(cachePath, 'utf8')) : {};
  const from = new Date(today.getTime() - 120 * 86400e3);
  const list = [];
  for (let p = 1; p <= 40; p++) {
    const url = `${BASE}/recruit.do?pageNo=${p}&pageSet=50&ing=2&s_date=${dot(from)}&e_date=${dot(today)}&order=REG_DATE&sort=DESC`;
    let html;
    try { html = await get(url); }
    catch (e) {
      if (recentEnough()) { console.log(`::warning::잡알리오 접속 실패, 기존 자료 유지 (${e.message})`); return; }
      throw e;
    }
    const rows = parseList(html);
    if (!rows.length) break;
    list.push(...rows);
    if (rows.length < 50) break;
    await sleep(400);
  }
  const t0 = ymd(today);
  const open = [...new Map(list.map(j => [j.id, j])).values()].filter(j => !j.end || j.end >= t0);
  console.log('목록', list.length, '진행중', open.length);
  const need = open.filter(j => !cache[j.id]);
  let done = 0;
  for (let i = 0; i < need.length; i += 4) {
    await Promise.all(need.slice(i, i + 4).map(async j => {
      try { cache[j.id] = parseDetail(await get(`${BASE}/recruitview.do?idx=${j.id}`)); done++; } catch (e) { console.log('상세 실패', j.id); }
    }));
    await sleep(300);
  }
  console.log('상세 새로', done);
  const prev = fs.existsSync('data/jobs.json') ? JSON.parse(fs.readFileSync('data/jobs.json', 'utf8')) : { items: [] };
  const firstSeen = Object.fromEntries((prev.items || []).map(x => [x.id, x.seen]));
  const items = open.map(j => {
    const d = cache[j.id] || {};
    const it = { ...j, ...Object.fromEntries(Object.entries(d).filter(([k, v]) => v && !['loc', 'emp', 'reg'].includes(k))) };
    it.loc = j.loc || d.loc || ''; it.emp = j.emp || d.emp || '';
    it.ncs = (d.ncs || '').split(/\s*,\s*/).filter(Boolean);
    it.view = `${BASE}/recruitview.do?idx=${j.id}`;
    it.tags = tags({ ...it, hireType: d.hireType, edu: d.edu, field: d.field, replace: d.replace });
    it.seen = firstSeen[j.id] || t0;
    it.isNew = (Date.parse(t0) - Date.parse(it.seen)) / 86400e3 < 3 || (Date.parse(t0) - Date.parse(j.reg)) / 86400e3 < 3;
    return it;
  });
  for (const id of Object.keys(cache)) if (!open.find(j => j.id === id)) delete cache[id];
  fs.writeFileSync(cachePath, JSON.stringify(cache));
  fs.writeFileSync('data/jobs.json', JSON.stringify({
    updatedAt: new Date().toISOString(),
    updatedAtKST: new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace('T', ' '),
    source: '잡알리오(job.alio.go.kr, 공공기관 채용정보시스템)', total: items.length, items
  }));
  console.log('저장', items.length);
})();
