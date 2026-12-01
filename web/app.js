import { checkReport } from "./check.js";

// Approximate tile positions (column, row) so the map reads like Taiwan without boundary data.
const TILES = {
  連江縣: [0, 0], 臺北市: [3, 0], 基隆市: [4, 0],
  金門縣: [0, 1], 桃園市: [2, 1], 新北市: [3, 1], 宜蘭縣: [4, 1],
  新竹市: [1, 2], 新竹縣: [2, 2],
  苗栗縣: [1, 3], 臺中市: [2, 3],
  澎湖縣: [0, 4], 彰化縣: [1, 4], 南投縣: [2, 4], 花蓮縣: [3, 4],
  雲林縣: [1, 5], 嘉義市: [2, 5],
  嘉義縣: [1, 6], 臺東縣: [3, 6],
  臺南市: [1, 7], 高雄市: [2, 7],
  屏東縣: [2, 8],
};
const CW = 104, CH = 54, GAP = 4, PADX = 6, PADY = 6;

const $ = (s) => document.querySelector(s);
const state = { sp: "dog", R: null, facts: new Map(), editing: false, route: null };

// 新竹、嘉義 have both a city and a county: keep the full name so the tiles stay unique.
const short = (c) => (/^(新竹|嘉義)/.test(c) ? c : c.replace(/[縣市]$/, ""));
const pct = (v) => `${Math.round(v)}%`;
const ymZh = (ym) => `${Math.floor(ym / 100)} 年 ${ym % 100} 月`;
const ymShort = (ym) => `${ym % 100} 月`;
// Model output sometimes mixes in simplified characters; unify the few that appear. Numbers are untouched.
const tw = (s) => s.replace(/猫/g, "貓").replace(/离/g, "離").replace(/台(?=[北中南東])/g, "臺");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function band(v) {
  if (v == null) return "none";
  if (v > 100) return "over";
  if (v >= 90) return "near";
  if (v < 60) return "room";
  return "mid";
}
const BAND_TEXT = { over: "超過上限", near: "接近上限", mid: "", room: "有空間", none: "" };

// A number that opens its source. `id` must be a fact in results.json.
function num(id, text) {
  const f = state.facts.get(id);
  if (!f) throw new Error(`missing fact ${id}`);
  return `<button type="button" class="num" data-fact="${esc(id)}">${esc(text ?? f.value)}</button>`;
}

async function main() {
  const res = await fetch("eval/results.json", { cache: "no-store" });
  if (!res.ok) throw new Error(`讀不到 eval/results.json（${res.status}）`);
  state.R = await res.json();
  for (const f of state.R.facts) state.facts.set(f.id, f);
  const d = state.R.data;
  $("#asof").innerHTML = `農業部收容月報至 ${ymZh(d.latest_ym)}<span class="dot">・</span>快照 ${d.sources.monthly.fetched_at.slice(0, 10)}`;
  for (const b of document.querySelectorAll(".seg button")) {
    b.addEventListener("click", () => setSpecies(b.dataset.sp));
  }
  document.addEventListener("click", onClick);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePop(); });
  $("#pop-x").addEventListener("click", closePop);
  $("#edit").addEventListener("click", toggleEdit);
  $("#rank-more").addEventListener("click", () => { state.rankAll = !state.rankAll; renderRank(); });
  $("#show-draft").addEventListener("click", toggleDraft);
  $("#export").addEventListener("click", exportReport);
  renderReport(tw(state.R.report?.final_text ?? ""));
  renderNoAI();
  renderFoot();
  setSpecies("dog");
  $("#app").setAttribute("aria-busy", "false");
}

function setSpecies(sp) {
  state.sp = sp;
  state.route = null;
  for (const b of document.querySelectorAll(".seg button")) b.setAttribute("aria-pressed", String(b.dataset.sp === sp));
  renderMaps();
  renderTransfers();
  renderRank();
}

// ---------------------------------------------------------------- maps
function mapSVG(kind) {
  const { R, sp } = state;
  const rows = R.forecast[sp];
  const plan = R.plans[sp];
  const byCity = new Map(rows.map((r) => [r.city, r]));
  const node = new Map(plan.nodes.map((n) => [n.city, n]));
  const w = PADX * 2 + 5 * CW + 4 * GAP;
  const h = PADY * 2 + 9 * CH + 8 * GAP;
  const pos = (c) => [PADX + TILES[c][0] * (CW + GAP), PADY + TILES[c][1] * (CH + GAP)];
  let s = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${kind === "before" ? "照現況發展" : "照建議調度後"}的縣市使用率圖">`;
  s += `<text x="${PADX}" y="${PADY + 2 * (CH + GAP) + 16}" class="isl">離島</text>`;
  for (const c of Object.keys(TILES)) {
    const [x, y] = pos(c);
    const r = byCity.get(c);
    let v = null;
    let id = null;
    if (r) {
      if (kind === "before") { v = r.forecast[0].pred; id = `${sp}.${c}.pred.h1`; }
      else if (node.has(c)) { v = node.get(c).after; id = `${sp}.${c}.after`; }
      else { v = r.forecast[0].pred; id = `${sp}.${c}.pred.h1`; }
    }
    const b = band(v);
    const attrs = id ? `class="tile b-${b}" tabindex="0" role="button" data-fact="${id}" aria-label="${c} ${pct(v)}"` : `class="tile b-none"`;
    s += `<g ${attrs}><rect x="${x}" y="${y}" width="${CW}" height="${CH}" rx="2"/>`;
    s += `<text x="${x + 7}" y="${y + 20}" class="tn">${short(c)}</text>`;
    s += `<text x="${x + CW - 7}" y="${y + CH - 9}" class="tv" text-anchor="end">${v == null ? "—" : pct(v)}</text>`;
    const nd = node.get(c);
    if (kind === "after" && nd && (nd.in || nd.out)) {
      const delta = nd.in - nd.out;
      // on the name line, right-aligned, so it never sits next to the percentage
      s += `<text x="${x + CW - 6}" y="${y + 20}" class="td" text-anchor="end">`;
      s += `${delta > 0 ? "+" : "−"}${Math.abs(delta)}</text>`;
    }
    s += "</g>";
  }
  if (kind === "after") {
    s += `<defs><marker id="ah" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L8 4 L0 8 z" class="ahead"/></marker></defs>`;
    // Only the route the user opened in the table is drawn; drawing all of them covers the tiles.
    for (const t of plan.transfers.filter((_, k) => k === state.route)) {
      const [x1, y1] = pos(t.from);
      const [x2, y2] = pos(t.to);
      const ax = x1 + CW / 2, ay = y1 + CH / 2, bx = x2 + CW / 2, by = y2 + CH / 2;
      const len = Math.hypot(bx - ax, by - ay);
      const ux = (bx - ax) / len, uy = (by - ay) / len;
      // start and end on the tile edges so the line never covers a tile's own numbers
      const edge = Math.min(ux ? CW / 2 / Math.abs(ux) : Infinity, uy ? CH / 2 / Math.abs(uy) : Infinity);
      const trim = edge - 6;
      for (const [x0, y0] of [[x1, y1], [x2, y2]]) s += `<rect class="pick" x="${x0 + 1.5}" y="${y0 + 1.5}" width="${CW - 3}" height="${CH - 3}" rx="2"/>`;
      if (len - 2 * trim < 24) continue; // neighbours: the two outlines are enough, an arrow would cover the numbers
      s += `<line class="route-case" x1="${ax + ux * trim}" y1="${ay + uy * trim}" x2="${bx - ux * trim}" y2="${by - uy * trim}"/>`;
      s += `<line class="route" x1="${ax + ux * trim}" y1="${ay + uy * trim}" x2="${bx - ux * trim}" y2="${by - uy * trim}" marker-end="url(#ah)"/>`;
    }
  }
  return s + "</svg>";
}

function renderMaps() {
  const { R, sp } = state;
  const plan = R.plans[sp];
  const zh = sp === "dog" ? "犬" : "貓";
  const nxt = R.data.next_ym;
  const overNext = state.facts.get(`${sp}.cities_over_next`).value;
  const overAfter = state.facts.get(`${sp}.cities_over_after`).value;
  $("#h-maps").textContent = `${ymZh(nxt)}${zh}隻預測`;
  const names = R.forecast[sp].filter((r) => r.forecast[0].pred > 100)
    .sort((a, b) => b.forecast[0].pred - a.forecast[0].pred).map((r) => short(r.city)).join("、");
  $("#result").innerHTML =
    `照建議轉送 ${num(`${sp}.moved_total`)} 隻，超過上限的縣市從 ${num(`${sp}.cities_over_next`)} 個降到 ${num(`${sp}.cities_over_after`)} 個`;
  $("#lede").innerHTML =
    `${names ? `照現況，${names}超過上限` : "照現況沒有縣市超過上限"}，本島共超出 ${num(`${sp}.overflow_before`)} 隻；調度後還超出 ${num(`${sp}.overflow_after`)} 隻（離島不列入轉送）。`;
  $("#cap-before").textContent = `照現況：${overNext} 縣市超過上限`;
  $("#cap-after").textContent = `調度後：${overAfter} 縣市超過上限`;
  $("#map-before").innerHTML = mapSVG("before");
  $("#map-after").innerHTML = mapSVG("after");
}

// ---------------------------------------------------------------- transfers
function renderTransfers() {
  const { R, sp } = state;
  const plan = R.plans[sp];
  const zh = sp === "dog" ? "犬" : "貓";
  $("#tr-sum").innerHTML = plan.transfers.length
    ? `${num(`${sp}.routes`)} 條路線、${num(`${sp}.moved_total`)} 隻${zh}；點一列看理由`
    : "這個月沒有需要轉送的縣市。";
  const left = plan.nodes.filter((n) => n.over_n > 0 && n.after > 100.5);
  if (left.length) {
    $("#tr-sum").innerHTML += `<br><strong>還有 ${num(`${sp}.overflow_after`)} 隻找不到接收方</strong>：` +
      left.map((n) => (n.open_n - n.out < plan.rules.min_route
        ? `${n.city}（開放認養的只有 ${num(`${sp}.${n.city}.open_n`)} 隻可轉）`
        : `${n.city}（限制內找不到還有空間的接收方）`)).join("、") +
      "。這部分建議加強在地認養曝光，或由承辦人調整限制。";
  }
  const tb = $("#tr-table tbody");
  tb.innerHTML = plan.transfers.map((t, k) => {
    const reason =
      `${t.from}下個月預測 ${num(`${sp}.${t.from}.pred.h1`, pct(t.src_pred))}，超出上限 ${num(`${sp}.${t.from}.over_n`)} 隻；` +
      `目前開放認養的${zh} ${num(`${sp}.${t.from}.open_n`)} 隻（只有已開放認養的才列入可轉送）。` +
      `${t.to}預測 ${num(`${sp}.${t.to}.pred.h1`, pct(t.dst_pred))}，接收後 ${num(`${sp}.${t.to}.after`, pct(t.dst_after))}，` +
      `就算照預測區間上緣也只到 ${num(`${sp}.${t.to}.after_hi`, pct(t.dst_after_hi))}。` +
      `直線 ${num(`${sp}.t${k}.km`)} 公里，是限制內成本最低的組合之一。`;
    return `<tr class="row" data-k="${k}" tabindex="0" aria-expanded="false">
      <td>${t.from}</td><td>${t.to}</td>
      <td class="n">${num(`${sp}.t${k}.n`)} 隻</td>
      <td class="n">${num(`${sp}.t${k}.km`)} 公里</td>
      <td class="n">${num(`${sp}.${t.to}.after`, pct(t.dst_after))}</td></tr>
      <tr class="why" data-k="${k}" hidden><td colspan="5">${reason}</td></tr>`;
  }).join("");
  const r = plan.rules;
  $("#tr-rules").innerHTML =
    `限制：接收方調度後 ≤ ${r.receiver_max_rate}%，照預測區間上緣也 ≤ ${r.receiver_max_rate_at_interval_top}%；每條路線每月 ${r.min_route}～${r.route_cap} 隻；` +
    `直線 ${r.max_km} 公里內；花蓮、臺東只跟公路相鄰的縣市配對；離島不列入；只建議同物種。<span class="nw">求解：線性規劃（scipy HiGHS）</span>。`;
}

// ---------------------------------------------------------------- ranking
function intervalBar(f) {
  const max = 220;
  const x = (v) => Math.min(v, max) / max * 100;
  return `<span class="ib" aria-hidden="true"><span class="ib-lim" style="left:${x(100)}%"></span>` +
    `<span class="ib-rng b-${band(f.pred)}" style="left:${x(f.lo)}%;width:${Math.max(x(f.hi) - x(f.lo), 1)}%"></span>` +
    `<span class="ib-mid" style="left:${x(f.pred)}%"></span></span>`;
}

function renderRank() {
  const { R, sp } = state;
  const all = [...R.forecast[sp]].sort((a, b) => b.forecast[0].pred - a.forecast[0].pred);
  const watch = all.filter((r) => r.forecast[0].pred >= 90 || r.rate >= 90);
  const rows = state.rankAll ? all : watch;
  const [f1, f2, f3] = all[0].forecast;
  $("#rank-more").textContent = state.rankAll ? `只看需要注意的 ${watch.length} 個縣市` : `顯示全部 ${all.length} 個縣市`;
  $("#rank-table thead").innerHTML = `<tr><th>縣市</th><th class="n">上限</th><th class="n">${ymShort(R.data.latest_ym)}實際</th>
    <th class="n">${ymShort(f1.ym)}預測</th><th class="ib-h">80% 區間（直線＝上限 100%）</th><th class="n">${ymShort(f2.ym)}</th><th class="n">${ymShort(f3.ym)}</th>
    <th class="n">開放認養</th><th>狀態</th></tr>`;
  $("#rank-table tbody").innerHTML = rows.map((r) => {
    const f = r.forecast[0];
    const b = band(f.pred);
    const c = r.city;
    return `<tr><td>${c}${r.island ? '<span class="tag">離島</span>' : ""}</td>
      <td class="n">${num(`${sp}.${c}.cap`)}</td>
      <td class="n">${num(`${sp}.${c}.rate`, pct(r.rate))}</td>
      <td class="n strong">${num(`${sp}.${c}.pred.h1`, pct(f.pred))}<span class="rng">${num(`${sp}.${c}.lo.h1`, Math.round(f.lo))}–${num(`${sp}.${c}.hi.h1`, Math.round(f.hi))}</span></td>
      <td>${intervalBar(f)}</td>
      <td class="n">${num(`${sp}.${c}.pred.h2`, pct(r.forecast[1].pred))}</td>
      <td class="n">${num(`${sp}.${c}.pred.h3`, pct(r.forecast[2].pred))}</td>
      <td class="n">${num(`${sp}.${c}.open_n`)}</td>
      <td><span class="st st-${b}">${BAND_TEXT[b]}</span></td></tr>`;
  }).join("");
}

// ---------------------------------------------------------------- weekly report
function citiesList() {
  return state.R.forecast.dog.map((r) => r.city);
}

function markup(text, result) {
  let out = "";
  let i = 0;
  for (const t of result.tokens) {
    out += esc(text.slice(i, t.start));
    const cls = t.ok ? "rn" : "rn bad";
    const title = t.ok ? "" : ' title="對不上資料"';
    const data = t.facts.length ? ` data-fact="${esc(t.facts[0])}"` : "";
    const tag = t.facts.length ? "button" : "span";
    out += `<${tag} ${tag === "button" ? 'type="button" ' : ""}class="${cls}"${data}${title}>${esc(text.slice(t.start, t.end))}</${tag}>`;
    i = t.end;
  }
  return out + esc(text.slice(i));
}

function renderReport(text) {
  const { R } = state;
  const result = checkReport(text, R.facts, R.months, citiesList());
  state.result = result;
  state.text = text;
  if (!state.editing) $("#rep-text").innerHTML = markup(text, result);
  const chk = $("#check");
  const exp = $("#export");
  if (!text) {
    chk.className = "check bad";
    chk.textContent = "還沒有週報。執行 python pipeline/llm.py report 產生。";
    exp.disabled = true;
  } else if (result.ok) {
    chk.className = "check ok";
    chk.textContent = `數字核對：${result.numbers} 個數字全部對得上資料，可以匯出。`;
    exp.disabled = false;
  } else {
    chk.className = "check bad";
    chk.textContent = `數字核對：${result.bad} 個數字對不上資料（標紅），改正前不能匯出。`;
    exp.disabled = true;
  }
  exp.title = exp.disabled ? "週報有數字對不上資料" : "";
  const rep = R.report;
  if (rep) {
    const s = rep.summary;
    $("#rep-meta").textContent =
      `${rep.model.name}（${rep.model.license}）在本機產生，畫面重播第 ${rep.final_seed} 份。` +
      `同一份資料寫了 ${s.reports} 份初稿，${s.drafts_blocked} 份有數字對不上（共 ${s.draft_bad_numbers}／${s.draft_numbers} 個數字）被擋下；` +
      `把錯的行告訴模型重寫 2 次後仍有 ${s.after_repair_blocked} 份對不上。顯示時把模型偶爾寫出的簡體字改成正體，數字不動。`;
  }
}

function toggleEdit() {
  const el = $("#rep-text");
  state.editing = !state.editing;
  $("#edit").textContent = state.editing ? "完成修改" : "修改文字";
  if (state.editing) {
    el.textContent = state.text;
    el.contentEditable = "plaintext-only";
    el.focus();
    el.oninput = () => renderReport(el.innerText);
  } else {
    el.contentEditable = "false";
    el.oninput = null;
    renderReport(el.innerText);
  }
}

function toggleDraft() {
  const box = $("#draft");
  const btn = $("#show-draft");
  const open = box.hidden;
  box.hidden = !open;
  btn.setAttribute("aria-expanded", String(open));
  btn.textContent = open ? "收起初稿" : "看被擋下的初稿";
  if (!open || box.dataset.done) return;
  const blocked = state.R.report.attempts.find((a) => !a.rounds[0].ok);
  if (!blocked) { box.textContent = "沒有被擋下的初稿。"; return; }
  const text = tw(blocked.rounds[0].text);
  const res = checkReport(text, state.R.facts, state.R.months, citiesList());
  box.innerHTML = `<p class="draft-h">第 ${blocked.seed} 份初稿：${res.bad} 個數字對不上（標紅），所以沒有放上來。上面顯示的是第 ${state.R.report.final_seed} 份全部對得上的版本；要用這份就把標紅的數字改對，核對通過才會開放匯出。</p>` +
    `<div class="rep-text">${markup(text, res)}</div>`;
  box.dataset.done = "1";
}

function exportReport() {
  if (!state.result?.ok) return;
  const { R } = state;
  const src = Object.values(R.data.sources).map((s) => `- ${s.title}：${s.page}（${s.license}；抓取 ${s.fetched_at}；SHA-256 ${s.sha256.slice(0, 16)}…）`).join("\n");
  const body = `${state.text}\n\n---\n資料來源\n${src}\n\n${R.data.notes.map((n) => `- ${n}`).join("\n")}\n`;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([body], { type: "text/plain;charset=utf-8" }));
  a.download = `收容調度週報_${R.data.next_ym}.txt`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// ---------------------------------------------------------------- without AI
function renderNoAI() {
  const { R } = state;
  const hold = R.eval.holdout.mae_pp;
  const base = R.eval.llm_baseline?.variants;
  const s = R.report?.summary;
  const rows = [];
  if (base) {
    const p = base.plain, g = base.forced_guess;
    rows.push([
      "下個月哪些縣市犬隻會超過上限？（6 個月 × 22 縣市）",
      `同一個語言模型、不給資料：${p.llm_parsed_cells}／${p.cells} 格答得出數字（拒答）。硬要它猜：答出 ${g.llm_parsed_cells} 格，誤差 ${g.mae_pp.llm.mae} 個百分點，抓到超過上限 ${g.over_limit.llm.tp} 次（F1 ${g.over_limit.llm.f1}）。`,
      `誤差 ${g.mae_pp_same_cells.ours} 個百分點（同一批格子），抓到 ${g.over_limit.ours.tp}／${g.over_limit.ours.tp + g.over_limit.ours.fn} 次（F1 ${g.over_limit.ours.f1}）。沿用上月 F1 ${g.over_limit.persistence.f1}。`,
    ]);
  }
  rows.push([
    "未來 1～3 個月使用率，平均差幾個百分點？",
    `沿用上月：犬 ${hold.dog_all.persistence}、貓 ${hold.cat_all.persistence}。去年同月：犬 ${hold.dog_all.seasonal_naive}、貓 ${hold.cat_all.seasonal_naive}。`,
    `犬 ${hold.dog_all.model}、貓 ${hold.cat_all.model}；80% 區間實際涵蓋 ${Math.round(hold.dog_all.interval80_coverage * 100)}%／${Math.round(hold.cat_all.interval80_coverage * 100)}%。`,
  ]);
  if (s) {
    rows.push([
      "週報裡的數字對不對？",
      `語言模型自己寫：${s.reports} 份初稿共 ${s.draft_numbers} 個數字，${s.draft_bad_numbers} 個對不上（例如把轉送方向寫反、寫出不存在的「彰化縣→嘉義市」路線、把臺南寫成錯字）。`,
      `程式逐一核對，對不上就標紅、不給匯出；畫面只放全部對得上的版本。`,
    ]);
  }
  // keep "0／132", "F1 0.83", "貓 20.05" on one line
  const nw = (t) => t.replace(/(F1 [\d.]+|[\d.]+%?／[\d.]+%?|[犬貓] [\d.]+)/g, '<span class="nw">$1</span>');
  $("#noai-table tbody").innerHTML = rows.map((r) => `<tr><th scope="row">${r[0]}</th><td>${nw(r[1])}</td><td>${nw(r[2])}</td></tr>`).join("");
  $("#noai-note").textContent =
    `誠實說明：預測只比沿用上月好一點（犬好 ${((1 - hold.dog_all.model / hold.dog_all.persistence) * 100).toFixed(1)}%、貓好 ${((1 - hold.cat_all.model / hold.cat_all.persistence) * 100).toFixed(1)}%），` +
    `沒達到事先寫好的「至少好 5%」門檻；保留集只跑一次，分數照實寫。系統的價值主要在預測區間、調度最佳化與週報核對。`;
}

function renderFoot() {
  const { R } = state;
  const src = Object.values(R.data.sources).map((s) =>
    `<li><a href="${esc(s.page)}" target="_blank" rel="noopener">${esc(s.title)}</a>（${esc(s.provider)}；${esc(s.license)}；抓取 ${esc(s.fetched_at.slice(0, 16).replace("T", " "))}；SHA-256 <code>${esc(s.sha256.slice(0, 12))}</code>）</li>`).join("");
  const m = R.report?.model;
  $("#foot").innerHTML = `<h2>資料與模型</h2><ul>${src}</ul>
    <p>${R.data.notes.map(esc).join(" ")}認養資料只用文字欄位，不使用動物照片。本系統不提供任何個別動物的健康判斷或建議。</p>
    <p>預測：scikit-learn 梯度提升樹（BSD-3）；調度：SciPy HiGHS（BSD-3）；週報：${m ? esc(`${m.name}，${m.license}，${m.runtime}`) : "本機語言模型"}，事先在本機產生，畫面重播。程式 MIT 授權。</p>`;
}

// ---------------------------------------------------------------- source popover
function onClick(e) {
  const row = e.target.closest("tr.row");
  const n = e.target.closest("[data-fact]");
  if (n) { openPop(n); return; }
  if (row) { toggleWhy(row); return; }
  if (!e.target.closest("#pop")) closePop();
}

function toggleWhy(row) {
  const why = row.nextElementSibling;
  why.hidden = !why.hidden;
  row.setAttribute("aria-expanded", String(!why.hidden));
  state.route = why.hidden ? null : Number(row.dataset.k);
  for (const r of document.querySelectorAll("#tr-table tr.row")) {
    if (r !== row && r.getAttribute("aria-expanded") === "true") {
      r.setAttribute("aria-expanded", "false");
      r.nextElementSibling.hidden = true;
    }
  }
  $("#map-after").innerHTML = mapSVG("after");
}

document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") return;
  const el = document.activeElement;
  if (el?.matches?.("tr.row")) { e.preventDefault(); toggleWhy(el); }
  else if (el?.matches?.("g[data-fact]")) { e.preventDefault(); openPop(el); }
});

function openPop(el) {
  const f = state.facts.get(el.dataset.fact);
  if (!f) return;
  const src = f.source;
  const unit = { "%": "%", pp: " 個百分點" }[f.unit] ?? ` ${f.unit}`;
  $("#pop-title").textContent = f.label;
  $("#pop-value").textContent = `${Number.isInteger(f.value) ? f.value : f.value.toFixed(1)}${unit === " 縣市數" ? " 個縣市" : unit}`;
  const rows = [["資料", src.dataset]];
  if (src.fields?.length) rows.push(["欄位", src.fields.join("、")]);
  if (src.ym) rows.push(["月份", String(src.ym).replace(/(\d{4})(\d{2})/, "$1-$2")]);
  if (src.raw) rows.push(["原始值", src.raw]);
  if (src.formula) rows.push(["算法", src.formula]);
  $("#pop-dl").innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
  const pop = $("#pop");
  pop.hidden = false;
  const r = (el.closest("td, .lede, p") ?? el).getBoundingClientRect();
  const r0 = el.getBoundingClientRect();
  const pw = pop.offsetWidth, ph = pop.offsetHeight;
  let left = Math.min(Math.max(8, r0.left), window.innerWidth - pw - 8);
  let top = r.bottom + 6;
  if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 6);
  pop.style.left = `${left + window.scrollX}px`;
  pop.style.top = `${top + window.scrollY}px`;
}

function closePop() {
  $("#pop").hidden = true;
}

main().catch((err) => {
  $("#app").innerHTML = `<section class="panel"><h2>畫面載入失敗</h2><p>${esc(err.message)}</p>
    <p>請在專案資料夾執行 <code>python -m http.server 5188 --bind 127.0.0.1</code>，再開 http://127.0.0.1:5188/ 。直接雙擊 index.html 會被瀏覽器擋下讀檔。</p></section>`;
  $("#app").setAttribute("aria-busy", "false");
});
