// 공기업 채용 알리미 공통 매칭 (웹·발송 공용)
// cond = { r:[지역], t:[NCS 직무], w:[고용형태], x:1(대체인력 제외), k:키워드 }
function gongMatch(items, cond, today) {
  const r = cond.r || [], t = cond.t || [], w = cond.w || [];
  const kw = (cond.k || '').trim().toLowerCase();
  const out = [];
  for (const it of items) {
    if (it.end && it.end < today) continue;
    const loc = it.loc || '';
    if (r.length && !r.some(x => loc.startsWith(x)) && !/외 \d+/.test(loc)) continue;
    if (t.length && !(it.ncs || []).some(x => t.includes(x))) continue;
    if (w.length && !(it.tags || []).some(x => w.includes(x))) continue;
    if (cond.x && (it.tags || []).includes('대체인력')) continue;
    if (kw) {
      const hay = `${it.title} ${it.org} ${it.qual || ''} ${it.field || ''}`.toLowerCase();
      if (!kw.split(/\s+/).every(k => hay.includes(k))) continue;
    }
    out.push(it);
  }
  out.sort((a, b) => (a.end || '9999') < (b.end || '9999') ? -1 : (a.end || '9999') > (b.end || '9999') ? 1 : 0);
  return out;
}
function gongDday(end, today) {
  if (!end) return '상시';
  const d = Math.round((Date.parse(end) - Date.parse(today)) / 86400000);
  return d === 0 ? 'D-day' : 'D-' + d;
}
if (typeof module !== 'undefined') module.exports = { gongMatch, gongDday };
