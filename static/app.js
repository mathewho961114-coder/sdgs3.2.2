'use strict';
// 前端只負責畫面與互動；資料、統計、排名、CSV 都由 server.py 的 API 提供。

const $ = id => document.getElementById(id);
const state = {
  meta: null, sel: new Set(), from: 0, to: 0, tab: 'chart', asc: false, rankYear: 0,
  recCode: '', recYear: 0, recQuery: ''
};
const cache = new Map();   // 資料是靜態的，同一個網址只抓一次
let token = 0;             // 避免快速切換時舊回應蓋掉新畫面

async function getJSON(url) {
  if (!cache.has(url)) {
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    cache.set(url, await r.json());
  }
  return cache.get(url);
}

const fmt = v => v == null ? '—' : v.toFixed(2);
const regions = () => state.meta.regions;
const visible = () => regions().filter(r => state.sel.has(r.name));
const query = () => `codes=${visible().map(r => r.code).join(',')}&from=${state.from}&to=${state.to}`;
const chartWidth = () => Math.max(280, Math.round(($('view').clientWidth || 760) - 32));
const color = name => `hsl(${(regions().findIndex(r => r.name === name) * 137.5 + 200) % 360 | 0} 62% 45%)`;

// ── 左側地區下拉選單 ─────────────────────────────
function drawList() {
  const q = $('q').value.trim();
  const n = state.sel.size;
  $('ddt').textContent = n ? (n <= 2 ? [...state.sel].join('、') : `已選 ${n} 個地區（共 ${regions().length}）`) : '請選擇地區';
  $('clist').innerHTML = regions()
    .filter(r => !q || r.name.includes(q) || r.code.toLowerCase().includes(q.toLowerCase()))
    .map(r => {
      const tag = !r.has ? '<small style="color:var(--muted)">（無資料）</small>'
        : r.source ? `<small style="color:var(--muted)">（${r.source}）</small>` : '';
      const on = state.sel.has(r.name);
      return `<label><input type="checkbox" value="${r.name}" ${on ? 'checked' : ''}>` +
        `<span class="sw" style="background:${on ? color(r.name) : '#9db4be'}"></span>${r.name} ${tag}</label>`;
    }).join('') || '<div class="empty">沒有符合的結果</div>';
}

// ── 主畫面 ───────────────────────────────────────
async function render() {
  const my = ++token;
  document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === state.tab));
  document.querySelector('.wrap').classList.toggle('recommendations-mode', state.tab === 'recommendations');
  const view = $('view');
  if ((state.tab === 'chart' || state.tab === 'table') && !state.sel.size) {
    view.innerHTML = '<div class="empty">請先從左側「國家／地區」下拉選單勾選要查詢的地區。</div>';
    return;
  }
  try {
    let html, after = () => {};
    if (state.tab === 'recommendations') {
      const url = `/api/recommendations?code=${encodeURIComponent(state.recCode)}&year=${state.recYear}`;
      const d = await getJSON(url);
      if (my !== token) return;
      if (view.querySelector('#rec-country')) {
        updateRecommendationContext(d);
      } else {
        view.innerHTML = recommendationsHTML(d);
        bindRecommendationEvents(d);
      }
      return;
    } else if (state.tab === 'chart') {
      const d = await getJSON('/api/series?' + query());
      html = chartHTML(d); after = () => bindTip(d);
    } else if (state.tab === 'rank') {
      const d = await getJSON('/api/rank?year=' + state.rankYear);
      html = rankHTML(d);
      after = () => { $('ry').onchange = e => { state.rankYear = +e.target.value; render(); }; };
    } else {
      const d = await getJSON('/api/series?' + query());
      html = tableHTML(d);
      after = () => { $('ys').onclick = () => { state.asc = !state.asc; render(); }; };
    }
    if (my !== token) return;
    view.innerHTML = html;
    after();
  } catch (e) {
    if (my === token) {
      if (state.tab === 'recommendations' && $('rec-source-note')) {
        $('rec-rate').textContent = '—';
        $('rec-ci').textContent = '目前無法讀取所選年份';
        $('rec-target').textContent = 'SDG 2030 參考值：12 / 1,000';
        $('rec-source-note').textContent = `無法取得資料：${e.message}。請確認 server.py 正在執行。`;
      } else {
        view.innerHTML = `<div class="empty err">無法取得資料：${escapeHTML(e.message)}。請確認 server.py 正在執行。</div>`;
      }
    }
  }
}

function chartHTML(d) {
  const ents = visible().filter(r => r.has), ys = d.years, W = chartWidth(), H = W < 520 ? 280 : 360;
  const m = { l: W < 520 ? 34 : 42, r: 12, t: 12, b: 26 };
  if (!ents.length) return '<div class="empty">所選地區在資料集中皆無觀測值。</div>';
  let mx = 0;
  ents.forEach(r => ys.forEach(y => {
    const s = d.series[r.code];
    const v = Math.max(s.values[y] ?? 0, ents.length === 1 ? (s.ci[y]?.[1] ?? 0) : 0);
    if (v > mx) mx = v;
  }));
  const top = Math.ceil(mx * 1.05) || 1;
  const x = y => m.l + (ys.length > 1 ? (y - ys[0]) / (ys[ys.length - 1] - ys[0]) : .5) * (W - m.l - m.r);
  const yy = v => H - m.b - v / top * (H - m.t - m.b);

  let g = '';
  for (let i = 0; i <= 5; i++) {
    const v = top * i / 5;
    g += `<line x1="${m.l}" x2="${W - m.r}" y1="${yy(v)}" y2="${yy(v)}" stroke="var(--line)"/>` +
         `<text x="${m.l - 6}" y="${yy(v) + 4}" text-anchor="end">${v.toFixed(v < 10 ? 1 : 0)}</text>`;
  }
  const step = Math.max(1, Math.ceil(ys.length / (W < 520 ? 5 : 9)));
  ys.forEach((y, i) => {
    if (i % step === 0 || i === ys.length - 1)
      g += `<text x="${x(y)}" y="${H - 8}" text-anchor="middle">${y}</text>`;
  });

  const paths = ents.map(r => {
    const vals = d.series[r.code].values;
    const p = ys.filter(y => vals[y] != null).map((y, i) => (i ? 'L' : 'M') + x(y).toFixed(1) + ' ' + yy(vals[y]).toFixed(1)).join('');
    return `<path d="${p}" fill="none" stroke="${color(r.name)}" stroke-width="2.2" stroke-linejoin="round" ${r.source ? 'stroke-dasharray="6 4"' : ''}/>`;
  }).join('');

  let band = '';
  if (ents.length === 1) {
    const r = ents[0], ci = d.series[r.code].ci, p = ys.filter(y => ci[y]);
    if (p.length > 1) {
      const up = p.map((y, i) => (i ? 'L' : 'M') + x(y).toFixed(1) + ' ' + yy(ci[y][1]).toFixed(1)).join('');
      const lo = p.slice().reverse().map(y => 'L' + x(y).toFixed(1) + ' ' + yy(ci[y][0]).toFixed(1)).join('');
      band = `<path d="${up}${lo}Z" fill="${color(r.name)}" opacity=".15"/>`;
    }
  }

  const leg = ents.map(r => `<span style="margin-right:14px"><span class="sw" style="display:inline-block;background:${color(r.name)}"></span> ${r.name}</span>`).join('');
  const pct = v => v == null ? '—' : v.toFixed(1) + '%';
  const sum = d.summary.map(s =>
    `<tr><td>${s.name}</td><td>${fmt(s.first)}（${s.first_year}）</td><td>${fmt(s.last)}（${s.last_year}）</td><td>${pct(s.change_pct)}</td><td>${pct(s.cagr_pct)}</td></tr>`).join('');

  return `<div class="chartbox" id="cb"><svg viewBox="0 0 ${W} ${H}" id="sv" role="img" aria-label="新生兒死亡率趨勢圖">${g}${band}${paths}<line id="vl" y1="${m.t}" y2="${H - m.b}" stroke="var(--muted)" stroke-dasharray="3 3" style="display:none"/></svg><div class="tip" id="tip"></div></div>` +
    `<div style="margin-top:6px;font-size:13px">${leg}</div>` +
    (d.missing.length ? `<p class="note">資料集中沒有：${d.missing.join('、')}。</p>` : '') +
    `<div class="tbl" style="max-height:none"><table><thead><tr><th>國家／地區</th><th>起始值</th><th>最新值</th><th>總變化</th><th>年均降幅</th></tr></thead><tbody>${sum}</tbody></table></div>` +
    `<p class="note">單位：每 1,000 名活產。年均降幅＝期間內每年平均下降的百分比。虛線為非 WHO 的官方統計；只選一個 WHO 地區時，陰影為 95% 不確定區間。</p>`;
}

function bindTip(d) {
  const sv = $('sv'), tip = $('tip'), vl = $('vl');
  if (!sv) return;
  const ys = d.years, ents = visible().filter(r => r.has), W = chartWidth(), ml = W < 520 ? 34 : 42, mr = 12;
  const xOf = y => ml + (ys.length > 1 ? (y - ys[0]) / (ys[ys.length - 1] - ys[0]) : .5) * (W - ml - mr);
  sv.onpointermove = e => {
    const r = sv.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * W;
    let best = ys[0], bd = 1e9;
    for (const y of ys) { const dd = Math.abs(xOf(y) - px); if (dd < bd) { bd = dd; best = y; } }
    vl.setAttribute('x1', xOf(best)); vl.setAttribute('x2', xOf(best)); vl.style.display = '';
    tip.innerHTML = '<b>' + best + '</b><br>' + ents.map(en =>
      `<span style="color:${color(en.name)}">●</span> ${en.name}：${fmt(d.series[en.code].values[best])}`).join('<br>');
    tip.style.display = 'block';
    const cb = $('cb').getBoundingClientRect(), left = e.clientX - cb.left + 14;
    tip.style.left = Math.min(left, cb.width - tip.offsetWidth - 4) + 'px';
    tip.style.top = (e.clientY - cb.top + 10) + 'px';
  };
  sv.onpointerleave = () => { tip.style.display = 'none'; vl.style.display = 'none'; };
}

function rankHTML(d) {
  const years = state.meta.years.slice().reverse();
  const rows = d.rows.map((r, i) =>
    `<div class="bar"><span>${i + 1}. ${r.name}</span><span><i class="${state.sel.has(r.name) ? 's' : ''}" style="width:${r.value / d.max * 100}%"></i></span><b>${fmt(r.value)}</b></div>`).join('');
  return `<label class="t" for="ry" style="margin-top:0">查詢年份</label>` +
    `<select id="ry" style="max-width:160px">${years.map(y => `<option ${y === state.rankYear ? 'selected' : ''}>${y}</option>`).join('')}</select>` +
    `<div style="margin-top:12px">${rows || '<div class="empty">此年份沒有資料</div>'}</div>` +
    `<p class="note">由低到高排列；深色為左側已勾選的地區。${d.missing.length ? '此年份無資料：' + d.missing.join('、') + '。' : ''}</p>`;
}

function tableHTML(d) {
  const ents = visible(), ys = state.asc ? d.years : d.years.slice().reverse();
  const cell = (r, y) => {
    const s = d.series[r.code], ci = s?.ci[y];
    return `<td title="${ci ? '95% 區間：' + ci[0].toFixed(2) + '–' + ci[1].toFixed(2) : ''}">${fmt(s?.values[y])}</td>`;
  };
  return `<div class="tbl"><table><thead><tr><th><button id="ys" style="all:unset;cursor:pointer" aria-label="切換年份排序">年份 ${state.asc ? '▲' : '▼'}</button></th>${ents.map(r => `<th>${r.name}</th>`).join('')}</tr></thead>` +
    `<tbody>${ys.map(y => `<tr><td>${y}</td>${ents.map(r => cell(r, y)).join('')}</tr>`).join('')}</tbody></table></div>` +
    `<p class="note">單位：每 1,000 名活產；滑鼠停在數字上可看 95% 不確定區間；「—」表示資料集無此觀測值。</p>`;
}

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
}

function matchingRecommendations(items, query) {
  const q = query.trim().toLocaleLowerCase();
  return items.filter(item => !q || [item.title, item.summary, ...item.keywords]
    .join(' ').toLocaleLowerCase().includes(q));
}

function recommendationCards(items, query) {
  const filtered = matchingRecommendations(items, query);
  if (!filtered.length) return '<div class="empty">沒有符合關鍵詞的建議，請試試「早產」、「感染」或「追蹤」。</div>';

  return filtered.map(item => `<article class="rec-card panel">
    <p class="rec-category">${escapeHTML(item.category)}</p>
    <h3>${escapeHTML(item.title)}</h3>
    <p>${escapeHTML(item.summary)}</p>
    <div class="rec-keywords" aria-label="改善關鍵詞">${item.keywords.map(word => `<span class="keyword">${escapeHTML(word)}</span>`).join('')}</div>
    <h4>建議行動</h4>
    <ul>${item.actions.map(action => `<li>${escapeHTML(action)}</li>`).join('')}</ul>
    <div class="rec-indicators"><strong>可搭配查證的在地指標</strong><ul>${item.indicators.map(indicator => `<li>${escapeHTML(indicator)}</li>`).join('')}</ul></div>
    <p class="rec-sources"><strong>指引來源：</strong>${item.sources.map(source => `<a href="${escapeHTML(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(source.title)}</a>`).join(' · ')}</p>
  </article>`).join('');
}

function recommendationsHTML(data) {
  const region = regions().find(item => item.code === state.recCode);
  const availableYears = region?.data_years || [];
  const yearOptions = recommendationYearOptions(availableYears);
  const countryOptions = regions().map(item => `<option value="${escapeHTML(item.code)}" ${item.code === state.recCode ? 'selected' : ''}>${escapeHTML(item.name)}${item.data_years.length ? '' : '（無指標資料）'}</option>`).join('');
  const matchCount = matchingRecommendations(data.recommendations, state.recQuery).length;
  const countText = state.recQuery ? `找到 ${matchCount} 個改善方向` : `共 ${matchCount} 個改善方向`;

  return `<div class="rec-layout">
    <aside class="rec-context panel">
      <div class="rec-context-heading"><h2>選擇國家與年份</h2><p class="note">建議關鍵詞跨國家、跨年份共用。</p></div>
      <label class="t" for="rec-country">國家／地區</label>
      <select id="rec-country">${countryOptions}</select>
      <label class="t" for="rec-year">年份</label>
      <select id="rec-year" ${availableYears.length ? '' : 'disabled'}>${yearOptions}</select>
      ${recommendationContextHTML(data)}
    </aside>
    <section class="rec-results">
      <div class="rec-intro"><h2>建議改善方向</h2><p>${escapeHTML(data.notice)}</p></div>
      <label class="t" for="rec-search">搜尋關鍵詞</label>
      <input id="rec-search" type="search" value="${escapeHTML(state.recQuery)}" placeholder="例如：早產、感染、產後訪視" aria-label="搜尋改善方向與關鍵詞">
      <p class="rec-count" id="rec-count" aria-live="polite">${countText}</p>
      <div class="rec-list" id="rec-list">${recommendationCards(data.recommendations, state.recQuery)}</div>
      <p class="note">本頁提供政策與服務改善方向，不是臨床診斷或個別醫療建議。實際優先次序應依當地死因與照護覆蓋資料決定。</p>
    </section>
  </div>`;
}

function recommendationYearOptions(years) {
  return years.length
    ? years.slice().reverse().map(year => `<option value="${year}" ${year === state.recYear ? 'selected' : ''}>${year}</option>`).join('')
    : `<option value="${state.recYear}" selected>此地區無指標資料</option>`;
}

function recommendationContextHTML(data) {
  const indicator = data.indicator;
  const value = indicator.value == null ? '—' : fmt(indicator.value);
  const ci = indicator.ci ? `95% 不確定區間 ${fmt(indicator.ci[0])}–${fmt(indicator.ci[1])}` : '此資料沒有不確定區間';
  const targetText = data.comparison === 'at_or_below' ? '不高於目標參考值' : data.comparison === 'above' ? '高於目標參考值' : '此年無可用觀測值';
  return `<div class="rec-metric">
    <span class="rec-metric-label" id="rec-metric-label">新生兒死亡率・${data.year}</span>
    <strong id="rec-rate">${value}</strong>
    <span class="rec-unit">每 1,000 名活產</span>
    <p id="rec-ci">${ci}</p>
    <p class="rec-target" id="rec-target">SDG 2030 參考值：${data.target.value} / 1,000<br>${targetText}</p>
  </div>
  <p class="note" id="rec-source-note">${escapeHTML(indicator.source_note)}</p>`;
}

function updateRecommendationContext(data) {
  const indicator = data.indicator;
  const targetText = data.comparison === 'at_or_below' ? '不高於目標參考值' : data.comparison === 'above' ? '高於目標參考值' : '此年無可用觀測值';
  $('rec-metric-label').textContent = `新生兒死亡率・${data.year}`;
  $('rec-rate').textContent = indicator.value == null ? '—' : fmt(indicator.value);
  $('rec-ci').textContent = indicator.ci
    ? `95% 不確定區間 ${fmt(indicator.ci[0])}–${fmt(indicator.ci[1])}`
    : '此資料沒有不確定區間';
  $('rec-target').innerHTML = `SDG 2030 參考值：${data.target.value} / 1,000<br>${targetText}`;
  $('rec-source-note').textContent = indicator.source_note;
}

function updateRecommendationYearOptions() {
  const selected = regions().find(item => item.code === state.recCode);
  const availableYears = selected?.data_years || [];
  const select = $('rec-year');
  if (!select) return;
  select.disabled = availableYears.length === 0;
  select.innerHTML = recommendationYearOptions(availableYears);
}

function markRecommendationContextLoading() {
  $('rec-metric-label').textContent = `新生兒死亡率・${state.recYear}`;
  $('rec-rate').textContent = '…';
  $('rec-ci').textContent = '正在載入所選年份資料…';
  $('rec-target').textContent = 'SDG 2030 參考值：12 / 1,000';
  $('rec-source-note').textContent = '正在載入所選國家／年份資料…';
}

function bindRecommendationEvents(data) {
  $('rec-country').onchange = event => {
    state.recCode = event.target.value;
    const selected = regions().find(item => item.code === state.recCode);
    state.recYear = selected?.data_years.slice(-1)[0] ?? state.meta.rank_year;
    updateRecommendationYearOptions();
    markRecommendationContextLoading();
    render();
  };
  $('rec-year').onchange = event => {
    state.recYear = +event.target.value;
    markRecommendationContextLoading();
    render();
  };
  $('rec-search').oninput = event => {
    state.recQuery = event.target.value;
    const matchCount = matchingRecommendations(data.recommendations, state.recQuery).length;
    $('rec-count').textContent = state.recQuery ? `找到 ${matchCount} 個改善方向` : `共 ${matchCount} 個改善方向`;
    $('rec-list').innerHTML = recommendationCards(data.recommendations, state.recQuery);
  };
}

// ── 事件 ─────────────────────────────────────────
function bindEvents() {
  const dp = $('ddp'), db = $('dd'), tog = o => { dp.hidden = !o; db.setAttribute('aria-expanded', o); };
  $('clist').onchange = e => { e.target.checked ? state.sel.add(e.target.value) : state.sel.delete(e.target.value); drawList(); render(); };
  $('q').oninput = drawList;
  $('all').onclick = () => { regions().forEach(r => state.sel.add(r.name)); drawList(); render(); };
  $('none').onclick = () => { state.sel.clear(); drawList(); render(); };
  $('from').onchange = () => { state.from = +$('from').value; if (state.from > state.to) { state.to = state.from; $('to').value = state.to; } render(); };
  $('to').onchange = () => { state.to = +$('to').value; if (state.to < state.from) { state.from = state.to; $('from').value = state.from; } render(); };
  $('csv').onclick = () => {                      // CSV 由 Python 產生
    const a = document.createElement('a');
    a.href = '/api/export.csv?' + query(); a.download = 'unicef-neonatal-mortality.csv'; a.click();
  };
  document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { state.tab = b.dataset.tab; render(); });
  db.onclick = () => { tog(dp.hidden); if (!dp.hidden) $('q').focus(); };
  document.addEventListener('click', e => { if (!$('ddw').contains(e.target)) tog(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !dp.hidden) { tog(false); db.focus(); } });
  let lastW = 0, rt;
  window.addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => {
      const w = $('view').clientWidth;
      if (w !== lastW) { lastW = w; if (state.meta && state.tab === 'chart' && state.sel.size) render(); }
    }, 120);
  });
}

async function init() {
  try {
    state.meta = await getJSON('/api/meta');
  } catch (e) {
    $('status').textContent = '無法連線到後端，請先執行 python server.py。';
    $('view').innerHTML = '<div class="empty err">無法連線到 Python 後端。</div>';
    return;
  }
  const ys = state.meta.years;
  state.from = ys[0]; state.to = ys[ys.length - 1]; state.rankYear = state.meta.rank_year;
  const firstDataRegion = regions().find(region => region.data_years.length);
  state.recCode = firstDataRegion?.code ?? regions()[0]?.code ?? '';
  state.recYear = firstDataRegion?.data_years.slice(-1)[0] ?? state.meta.rank_year;
  for (const id of ['from', 'to']) $(id).innerHTML = ys.map(y => `<option>${y}</option>`).join('');
  $('from').value = state.from; $('to').value = state.to;
  $('status').textContent = state.meta.status;
  bindEvents(); drawList(); render();
}
init();
