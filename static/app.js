'use strict';
// 前端只負責畫面與互動；資料、統計、排名、CSV 都由 server.py 的 API 提供。

const $ = id => document.getElementById(id);
const state = {
  meta: null, sel: new Set(), from: 0, to: 0, tab: 'chart', asc: false, rankYear: 0,
  recCode: '', recYear: '', recQuery: '', bankQuery: '', bankTopic: ''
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
  document.querySelector('.wrap').classList.toggle('recommendations-mode', state.tab === 'recommendations' || state.tab === 'official');
  const view = $('view');
  if ((state.tab === 'chart' || state.tab === 'table') && !state.sel.size) {
    view.innerHTML = '<div class="empty">請先從左側「國家／地區」下拉選單勾選要查詢的地區。</div>';
    return;
  }
  try {
    let html, after = () => {};
    if (state.tab === 'recommendations' || state.tab === 'official') {
      view.innerHTML = '<div class="empty" role="status">正在載入所選國家／年份的改善方向…</div>';
      markRecommendationContextLoading();
      const url = state.recCode && state.recYear
        ? `/api/recommendations?code=${encodeURIComponent(state.recCode)}&year=${state.recYear}`
        : '/api/recommendations';
      const d = await getJSON(url);
      if (my !== token) return;
      view.innerHTML = state.tab === 'official' ? officialConditionsHTML(d.question_bank) : recommendationsHTML(d);
      if (state.tab === 'recommendations') bindRecommendationEvents(d);
      updateRecommendationContext(d);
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
      if ((state.tab === 'recommendations' || state.tab === 'official') && $('rec-source-note')) {
        $('rec-rate').textContent = '—';
        $('rec-ci').textContent = '目前無法讀取所選年份';
        $('rec-target').textContent = 'SDG 2030 參考值：12 / 1,000';
        $('rec-source-note').textContent = `無法取得資料：${e.message}。請確認 server.py 正在執行。`;
        view.innerHTML = `<div class="empty err" role="alert">無法載入改善方向：${escapeHTML(e.message)}。請確認 server.py 正在執行，並重新選擇國家或年份重試。</div>`;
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
    ${recommendationEvidenceHTML(item.evidence)}
    <h4>建議行動</h4>
    <ul>${item.actions.map(action => `<li>${escapeHTML(action)}</li>`).join('')}</ul>
    <div class="rec-indicators"><strong>可搭配查證的在地指標</strong><ul>${item.indicators.map(indicator => `<li>${escapeHTML(indicator)}</li>`).join('')}</ul></div>
    <p class="rec-sources"><strong>指引來源：</strong>${item.sources.map(source => `<a href="${escapeHTML(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(source.title)}</a>`).join(' · ')}</p>
  </article>`).join('');
}

function evidenceStatusClass(status) {
  if (status === 'same_year') return 'same-year';
  if (status === 'reference_year') return 'reference-year';
  if (status === 'pending') return 'pending';
  return 'unselected';
}

function recommendationEvidenceHTML(evidence) {
  if (!evidence?.length) return '';
  if (evidence.every(item => item.status === 'unselected')) {
    return '<div class="rec-evidence"><strong>WHO 國家／年份資料</strong><p>選擇國家與年份後，顯示此方向可配對的資料；目前尚未選擇。</p></div>';
  }
  return `<section class="rec-evidence" aria-label="WHO 國家指標情境">
    <h4>國家／年份證據</h4>
    ${evidence.map(item => {
      const observation = item.observation;
      const value = observation
        ? `<p class="evidence-value"><strong>${escapeHTML(observation.indicator_name)}：</strong>${escapeHTML(observation.value)}${escapeHTML(observation.unit)} <span>（${escapeHTML(observation.observed_year)}）</span></p>`
        : '';
      const source = observation
        ? `<p class="evidence-source"><a href="${escapeHTML(observation.source_url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(observation.source_title)}</a></p>`
        : '';
      const definition = observation
        ? `<details><summary>指標定義與限制</summary><p>${escapeHTML(observation.definition)}</p></details>`
        : '';
      return `<div class="evidence-item">
        <div class="evidence-heading"><strong>${escapeHTML(item.label)}</strong><span class="evidence-badge ${evidenceStatusClass(item.status)}">${escapeHTML(item.status_label)}</span></div>
        ${value}<p>${escapeHTML(item.analysis)}</p>${source}${definition}
      </div>`;
    }).join('')}
  </section>`;
}

function evidenceSummaryHTML(data) {
  const selected = data.country && data.year;
  const dimensions = data.evidence_dimensions || [];
  const snapshot = data.country_indicator_snapshot;
  const badges = dimensions.map(item => `<span class="dimension-status"><span>${escapeHTML(item.label)}</span><b class="evidence-badge ${evidenceStatusClass(item.status)}">${escapeHTML(item.status_label)}</b></span>`).join('');
  const selectionText = selected
    ? `目前選擇：${escapeHTML(data.country.name)}・${escapeHTML(data.year)}。只有觀測年份相同才標示「同年資料支持」；其他年份會標示實際資料年。`
    : '選擇國家與年份後，系統會配對 WHO 可取得的國家指標；資料缺漏會標示「待查」，不會當作照護不足。';
  const source = snapshot
    ? `<p class="evidence-snapshot">${escapeHTML(snapshot.record_count)} 筆觀測／${escapeHTML(snapshot.country_count)} 個國家 · <a href="${escapeHTML(snapshot.source_url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(snapshot.source_title)}</a></p>`
    : '';
  return `<section class="rec-context" aria-live="polite">
    <h3>WHO 國家／年份指標情境</h3>
    <p>${selectionText}</p>
    <div class="dimension-statuses">${badges}</div>
    ${source}
    <p class="note">此處摘要使用接生覆蓋資料；醫療機構衛生、產後照護與其他指標請見「官方資料」分頁。國家層級數值不能單獨判斷死亡原因。</p>
  </section>`;
}

function generatedSentenceContentHTML(data) {
  if (!data.country_year_context) {
    return '<p class="sentence-empty">選擇國家與年份後，系統會依該年度資料和各改善面向的關鍵詞組成情境句。</p>';
  }
  const items = matchingRecommendations(data.recommendations, state.recQuery)
    .filter(item => item.generated_sentence);
  if (!items.length) return '<p class="sentence-empty">沒有符合搜尋關鍵詞的情境句。</p>';

  return `<p class="country-year-context">${escapeHTML(data.country_year_context)}</p>
    <ol class="generated-sentence-list">${items.map(item => {
      const keywords = (item.sentence_keywords || []).map(word => `<span class="keyword">${escapeHTML(word)}</span>`).join('');
      const badges = (item.sentence_evidence || []).map(evidence =>
        `<span class="evidence-badge ${evidenceStatusClass(evidence.status)}">${escapeHTML(evidence.status_label)}</span>`
      ).join('');
      const sources = (item.sentence_sources || []).map(source =>
        `<a href="${escapeHTML(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(source.title)}（${escapeHTML(source.observed_year)}）</a>`
      ).join(' · ');
      return `<li class="generated-sentence-item">
        <strong>${escapeHTML(item.category)}</strong>
        <p>${escapeHTML(item.generated_sentence)}</p>
        <div class="rec-keywords" aria-label="此句使用的關鍵詞">${keywords}</div>
        <div class="sentence-evidence-badges">${badges}</div>
        ${sources ? `<p class="sentence-sources">WHO 國家資料：${sources}</p>` : ''}
      </li>`;
    }).join('')}</ol>
    <p class="note">情境句用來整理查證方向；新生兒死亡率與服務指標本身不能證明死因。</p>`;
}

function sentenceAndSdgHTML(data) {
  const definition = data.sdg_definition;
  const target = definition.target;
  return `<div class="sentence-sdg-layout">
    <section class="sentence-panel" aria-live="polite">
      <h3>國家／年份關鍵詞情境句</h3>
      <div id="generated-sentence-content">${generatedSentenceContentHTML(data)}</div>
    </section>
    <aside class="sdg-meaning" aria-label="SDG 3.2.2 指標意義">
      <p class="sdg-indicator">${escapeHTML(definition.indicator)}</p>
      <h3>${escapeHTML(definition.title)}</h3>
      <p>${escapeHTML(definition.definition)}</p>
      <p class="sdg-unit">單位：${escapeHTML(definition.unit)}</p>
      <div class="sdg-target"><strong>${escapeHTML(target.year)} 年目標參考</strong><p>${escapeHTML(target.description)}</p><b>≤ ${escapeHTML(target.value)} / 1,000</b></div>
      <a href="${escapeHTML(definition.source_url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(definition.source_title)}</a>
    </aside>
  </div>`;
}

function filteredBankTopics(bank) {
  const query = state.bankQuery.trim().toLocaleLowerCase();
  return bank.topics.filter(topic => !state.bankTopic || topic.id === state.bankTopic)
    .map(topic => {
      const common = [topic.title, ...topic.keywords].join(' ');
      const questions = topic.questions.filter(question => !query || [common, question.prompt,
        question.metric.name, question.action, ...question.keywords].join(' ').toLocaleLowerCase().includes(query));
      return { ...topic, questions };
    }).filter(topic => topic.questions.length);
}

function bankResultsHTML(bank) {
  const topics = filteredBankTopics(bank);
  const count = topics.reduce((total, topic) => total + topic.questions.length, 0);
  if (!count) return '<p class="empty" role="status">沒有符合的查核題，請調整關鍵詞或改善面向。</p>';
  return `<p class="bank-result-count" role="status">顯示 ${topics.length} 個面向、${count} 道查核題</p>
    <div class="bank-topic-list">${topics.map(topic => {
      const sameYear = topic.questions.filter(q => q.status.startsWith('same_year')).length;
      return `<details class="bank-topic" ${state.bankQuery || state.bankTopic ? 'open' : ''}>
        <summary><span><strong>${escapeHTML(topic.title)}</strong><small>${topic.questions.length} 道查核題${sameYear ? ` · ${sameYear} 道有同年資料` : ''}</small></span><span class="bank-expand" aria-hidden="true">＋</span></summary>
        <div class="bank-topic-body">
          <div class="rec-keywords">${topic.keywords.map(word => `<span class="keyword">${escapeHTML(word)}</span>`).join('')}</div>
          <ol class="bank-questions">${topic.questions.map(question => {
            const observation = question.observation;
            const statusClass = question.status === 'same_year_gap' || question.status === 'answer_no' ? 'coverage-gap'
              : question.status === 'same_year_met' || question.status === 'answer_yes' ? 'same-year' : evidenceStatusClass(question.status);
            return `<li>
              <div class="bank-question-heading"><h4>${escapeHTML(question.prompt)}</h4><span class="evidence-badge ${statusClass}">${escapeHTML(question.status_label)}</span></div>
              <p class="bank-sentence">${escapeHTML(question.sentence)}</p>
              ${question.binary_answer ? `<p class="bank-observation">答案來源：<a href="${escapeHTML(question.binary_answer.source_url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(question.binary_answer.source_title)}</a>（${escapeHTML(question.binary_answer.year)}）</p>` : ''}
              <div class="rec-keywords" aria-label="本題關鍵詞">${question.keywords.map(word => `<span class="keyword">${escapeHTML(word)}</span>`).join('')}</div>
              ${observation ? `<p class="bank-observation">${observation.data_kind === 'official_estimate' ? '官方估計值' : observation.data_kind === 'survey' ? '調查期資料值' : '資料值'}：${escapeHTML(observation.value)}${escapeHTML(observation.unit)}（${escapeHTML(observation.year)}） · <a href="${escapeHTML(observation.source_url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(observation.source_title)}</a></p>` : ''}
              <details class="bank-rule"><summary>所需資料與條件改善行動</summary>
                <p><strong>所需指標：</strong>${escapeHTML(question.metric.name)}（${escapeHTML(question.metric.unit)}）。</p>
                <p><strong>查核參考：</strong>${escapeHTML(question.metric.reference_value)}% 完整覆蓋，為本站查核參考；依各題分母判讀，不是 WHO 統一門檻。</p>
                <p><strong>查證有覆蓋差距時：</strong>${escapeHTML(question.action)}</p>
                <p><strong>完整覆蓋時：</strong>${escapeHTML(question.maintain)}</p>
                <p>${escapeHTML(question.scope_note)}</p>
                ${question.source_url ? `<p><a href="${escapeHTML(question.source_url)}" target="_blank" rel="noopener noreferrer">本題官方指標定義</a></p>` : ''}
              </details>
            </li>`;
          }).join('')}</ol>
          <p class="bank-sources">題目整理依據：${topic.sources.map(source => `<a href="${escapeHTML(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(source.title)}</a>`).join(' · ')}</p>
        </div>
      </details>`;
    }).join('')}</div>`;
}

function officialConditionsHTML(bank) {
  const coverage = bank.data_coverage || {};
  const indicators = bank.context_indicators || [];
  const coverageText = coverage.record_count
    ? `本次收錄 ${coverage.country_count} 個國家／地區、${coverage.indicator_count} 項指標，共 ${coverage.record_count} 筆資料。`
    : '';
  return `<section class="official-conditions" aria-label="官方資料">
    <h4>官方資料</h4><p>${escapeHTML(coverageText)}</p>
    <p class="note">每國每年可取得的指標不同；調查年可能涵蓋前幾年的出生個案，官方估計年也不等於當年實地調查。出生體重與早產比例為出生結果資料，未拿來作100%服務覆蓋比較。</p>
    ${!indicators.length ? '<p>選擇國家與年份後，顯示已收錄的指標與實際資料年。</p>' : `<p class="note">所選國家／地區共收錄 ${bank.country_data_count} 筆；下列每項配對所選年，無同年資料時列出最近資料年。</p>
      <div class="official-indicator-grid">${indicators.map(item => `<article class="official-indicator">
        <strong>${escapeHTML(item.indicator_name)}</strong>
        <p class="official-value">${escapeHTML(item.value)}${escapeHTML(item.unit)}</p>
        <p>${escapeHTML(item.kind_label)} · ${escapeHTML(item.status_label)}</p>
        ${item.lower_bound != null && item.upper_bound != null ? `<p class="note">來源區間：${escapeHTML(item.lower_bound)}–${escapeHTML(item.upper_bound)}</p>` : ''}
        <details><summary>資料範圍與來源</summary>
          ${item.reference_period ? `<p>參考期間：${escapeHTML(item.reference_period)}</p>` : ''}
          ${item.underlying_source_year ? `<p>估計所據來源年：${escapeHTML(item.underlying_source_year)}</p>` : ''}
          ${[item.period_note, item.method_note, item.definition, item.reference_period_description, item.source_notes, item.notes].filter(Boolean).map(note => `<p>${escapeHTML(note)}</p>`).join('')}
          ${item.model_predicted_without_eligible_location_input ? '<p>此為模型推估；來源未納入符合模型條件的當地輸入資料。</p>' : ''}
          <p><a href="${escapeHTML(item.source_url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(item.source_title)}</a></p>
          ${item.source_workbook_url ? `<p><a href="${escapeHTML(item.source_workbook_url)}" target="_blank" rel="noopener noreferrer">估計所據來源工作簿</a></p>` : ''}
          ${item.metadata_url ? `<p><a href="${escapeHTML(item.metadata_url)}" target="_blank" rel="noopener noreferrer">官方指標定義</a></p>` : ''}
        </details>
      </article>`).join('')}</div>`}
  </section>`;
}

function questionBankHTML(bank) {
  return `<section class="question-bank" aria-label="改善條件關鍵詞題庫">
    <div class="bank-title"><h3>改善條件關鍵詞題庫</h3><span>${bank.topics.length} 個面向 · ${escapeHTML(bank.question_count)} 道查核題</span></div>
    <p class="bank-context">${escapeHTML(bank.range_context)}</p>
    <div class="bank-bands" aria-label="本站死亡率查核區間">${bank.bands.map(band => `<span class="bank-band ${bank.band?.id === band.id ? 'active' : ''}">${escapeHTML(band.label)}${bank.band?.id === band.id ? ' · 目前區間' : ''}</span>`).join('')}</div>
    <p class="bank-unit">區間單位：每 1,000 名活產。分類使用未四捨五入的死亡率。</p>
    <details class="bank-method"><summary>區間與條件判讀方式</summary><p>${escapeHTML(bank.range_notice)}</p><p>${escapeHTML(bank.coverage_notice)}</p><p>同年資料才比較條件；跨年只作參考，缺值標示待查。各面向的排列是本站查核順序，不代表該國的死因或改善優先級。</p></details>
    ${officialConditionsHTML(bank)}
    <div class="bank-toolbar">
      <div><label class="t" for="bank-search">搜尋題目或關鍵詞</label><input id="bank-search" type="search" value="${escapeHTML(state.bankQuery)}" placeholder="例如：醫院衛生、洗手、產後" aria-label="搜尋條件題庫"></div>
      <div><label class="t" for="bank-topic">改善面向</label><select id="bank-topic"><option value="">全部面向</option>${bank.topics.map(topic => `<option value="${escapeHTML(topic.id)}" ${state.bankTopic === topic.id ? 'selected' : ''}>${escapeHTML(topic.title)}</option>`).join('')}</select></div>
    </div>
    <div id="bank-results">${bankResultsHTML(bank)}</div>
  </section>`;
}

function recommendationsHTML(data) {
  const matchCount = matchingRecommendations(data.recommendations, state.recQuery).length;
  const countText = state.recQuery ? `找到 ${matchCount} 個改善方向` : `共 ${matchCount} 個改善方向`;

  return `<section class="rec-results">
      <div class="rec-intro"><h2>建議改善方向</h2><p>${escapeHTML(data.notice)}</p></div>
      <label class="t" for="rec-search">搜尋關鍵詞</label>
      <input id="rec-search" type="search" value="${escapeHTML(state.recQuery)}" placeholder="例如：早產、感染、產後訪視" aria-label="搜尋改善方向與關鍵詞">
      <p class="rec-count" id="rec-count" aria-live="polite">${countText}</p>
      <div class="rec-list" id="rec-list">${recommendationCards(data.recommendations, state.recQuery)}</div>
      ${evidenceSummaryHTML(data)}
      ${sentenceAndSdgHTML(data)}
      <p class="note">本頁提供政策與服務改善方向，不是臨床診斷或個別醫療建議。實際優先次序應依當地死因與照護覆蓋資料決定。</p>
    </section>`;
}

function recommendationYearOptions(years) {
  const placeholder = `<option value="" ${state.recYear === '' ? 'selected' : ''}>未選擇</option>`;
  return placeholder + years.slice().reverse()
    .map(year => `<option value="${year}" ${String(year) === String(state.recYear) ? 'selected' : ''}>${year}</option>`).join('');
}

function updateRecommendationContext(data) {
  const indicator = data.indicator;
  const selected = regions().find(item => item.code === state.recCode);
  const hasYear = Boolean(state.recCode && state.recYear);
  const targetText = !hasYear ? '選擇國家與年份後顯示比較'
    : data.comparison === 'at_or_below' ? '不高於目標參考值'
    : data.comparison === 'above' ? '高於目標參考值' : '此年無可用觀測值';
  $('rec-metric-label').textContent = state.recYear
    ? `新生兒死亡率・${state.recYear}` : '新生兒死亡率';
  $('rec-rate').textContent = hasYear && indicator.value != null ? fmt(indicator.value) : '—';
  $('rec-ci').textContent = hasYear
    ? indicator.ci
      ? `95% 不確定區間 ${fmt(indicator.ci[0])}–${fmt(indicator.ci[1])}`
      : '此資料沒有不確定區間'
    : !state.recCode ? '選擇國家和年份後顯示指標。'
    : selected?.data_years.length ? `已選擇${selected.name}，請選擇年份。`
    : `${selected?.name || '此地區'}沒有可用指標資料。`;
  $('rec-target').innerHTML = `SDG 2030 參考值：${data.target.value} / 1,000<br>${targetText}`;
  $('rec-source-note').textContent = hasYear ? indicator.source_note
    : !state.recCode ? '尚未選擇國家與年份；右側建議可先瀏覽。'
    : selected?.data_years.length ? `已選擇${selected.name}；選擇年份後顯示死亡率資料。`
    : `${selected?.name || '此地區'}無指標資料；仍可參考通用建議。`;
}

function drawRecommendationControls() {
  const countryOptions = ['<option value="">未選擇</option>']
    .concat(regions().map(item => `<option value="${escapeHTML(item.code)}">${escapeHTML(item.name)}${item.data_years.length ? '' : '（無指標資料）'}</option>`));
  $('rec-country').innerHTML = countryOptions.join('');
  $('rec-country').value = state.recCode;
  updateRecommendationYearOptions();
}

function updateRecommendationYearOptions() {
  const selected = regions().find(item => item.code === state.recCode);
  const availableYears = selected ? state.meta.years : [];
  const select = $('rec-year');
  if (!select) return;
  select.disabled = !state.recCode || availableYears.length === 0;
  select.innerHTML = recommendationYearOptions(availableYears);
  select.value = state.recYear;
}

function markRecommendationContextLoading() {
  const selected = regions().find(item => item.code === state.recCode);
  $('rec-metric-label').textContent = state.recYear ? `新生兒死亡率・${state.recYear}` : '新生兒死亡率';
  $('rec-rate').textContent = '—';
  $('rec-ci').textContent = state.recYear ? '正在載入所選年份資料…'
    : !state.recCode ? '選擇國家和年份後顯示指標。'
    : selected?.data_years.length ? `已選擇${selected.name}，請選擇年份。`
    : `${selected?.name || '此地區'}沒有可用指標資料。`;
  $('rec-target').innerHTML = 'SDG 2030 參考值：12 / 1,000<br>選擇國家與年份後顯示比較';
  $('rec-source-note').textContent = state.recYear ? '正在載入所選國家／年份資料…'
    : !state.recCode ? '尚未選擇國家與年份；右側建議可先瀏覽。'
    : selected?.data_years.length ? `已選擇${selected.name}；選擇年份後顯示死亡率資料。`
    : `${selected?.name || '此地區'}無指標資料；仍可參考通用建議。`;
}

function bindRecommendationSelectionEvents() {
  $('rec-country').onchange = event => {
    state.recCode = event.target.value;
    state.recYear = '';
    updateRecommendationYearOptions();
    markRecommendationContextLoading();
    render();
  };
  $('rec-year').onchange = event => {
    state.recYear = event.target.value;
    markRecommendationContextLoading();
    render();
  };
}

function bindRecommendationEvents(data) {
  bindRecommendationSelectionEvents();
  if ($('bank-search')) $('bank-search').oninput = event => {
    state.bankQuery = event.target.value;
    $('bank-results').innerHTML = bankResultsHTML(data.question_bank);
  };
  if ($('bank-topic')) $('bank-topic').onchange = event => {
    state.bankTopic = event.target.value;
    $('bank-results').innerHTML = bankResultsHTML(data.question_bank);
  };
  $('rec-search').oninput = event => {
    state.recQuery = event.target.value;
    const matchCount = matchingRecommendations(data.recommendations, state.recQuery).length;
    $('rec-count').textContent = state.recQuery ? `找到 ${matchCount} 個改善方向` : `共 ${matchCount} 個改善方向`;
    $('generated-sentence-content').innerHTML = generatedSentenceContentHTML(data);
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
  state.recCode = '';
  state.recYear = '';
  for (const id of ['from', 'to']) $(id).innerHTML = ys.map(y => `<option>${y}</option>`).join('');
  $('from').value = state.from; $('to').value = state.to;
  $('status').textContent = state.meta.status;
  drawRecommendationControls();
  bindRecommendationSelectionEvents();
  bindEvents(); drawList(); render();
}
init();
