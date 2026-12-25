// Live desk: message -> conditions (server reads with Opus 5.6, checks each one) -> plan solved again -> memo.
// Without the server it replays web/desk_demo.json (three recorded messages).
import { confirmList, confirmText } from "./desk_confirm.js";

const TILES = {
  連江縣: [0, 0], 臺北市: [3, 0], 基隆市: [4, 0], 金門縣: [0, 1], 桃園市: [2, 1], 新北市: [3, 1], 宜蘭縣: [4, 1],
  新竹市: [1, 2], 新竹縣: [2, 2], 苗栗縣: [1, 3], 臺中市: [2, 3], 澎湖縣: [0, 4], 彰化縣: [1, 4], 南投縣: [2, 4], 花蓮縣: [3, 4],
  雲林縣: [1, 5], 嘉義市: [2, 5], 嘉義縣: [1, 6], 臺東縣: [3, 6], 臺南市: [1, 7], 高雄市: [2, 7], 屏東縣: [2, 8],
};
const ISLES = { 連江縣: 1, 金門縣: 1, 澎湖縣: 1 };
const CW = 104, CH = 54, GAP = 4, PAD = 6;
const ZH = { dog: "犬", cat: "貓" };
const CIRCLE = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳";
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const short = (c) => (/^(新竹|嘉義)/.test(c) ? c : c.replace(/[縣市]$/, ""));
const pct = (v) => `${Math.round(v)}%`;
const st = { sp: "dog", base: null, plan: null, ops: [], shown: null, asks: [], later: [], live: true, demos: [], demo: null, demoMemo: null, drops: null, memo: null };

async function api(path, body) {
  const r = await fetch(path, body ? { method: "POST", body: JSON.stringify(body) } : {});
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}

async function main() {
  const demo = await fetch("web/desk_demo.json", { cache: "no-store" }).then((r) => r.json());
  st.demos = demo.demos;
  st.live = document.documentElement.dataset.live === "1";
  st.base = st.live ? await api("/api/base") : demo.base;
  const b = st.base;
  const ym = (v) => `${Math.floor(v / 100)} 年 ${v % 100} 月`;
  $("#asof").textContent = `收容月報至 ${ym(b.latest_ym)}，認養名冊 ${b.fetched}${st.live ? "" : "（重播三個錄好的例子）"}`;
  $("#try").innerHTML = "<span>試一個例子</span>" + st.demos.map((d, i) => `<button type="button" data-i="${i}">${esc(d.name)}</button>`).join(" ");
  $("#try").addEventListener("click", (e) => { const i = e.target.dataset?.i; if (i != null) { edit(st.demos[i].text); $("#msg").focus(); } });
  $("#form").addEventListener("submit", (e) => { e.preventDefault(); send(); });
  $("#msg").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) send(); });
  for (const x of document.querySelectorAll(".seg button")) x.addEventListener("click", () => { st.sp = x.dataset.sp; draw(); });
  $("#conds").addEventListener("click", (e) => {
    const { x, skip } = e.target.dataset;
    if (x != null) drop(Number(x));
    if (skip != null) { const [k, i] = skip.split("-"); st[k].splice(Number(i), 1); draw(); }
  });
  $("#conds").addEventListener("input", (e) => { if (e.target.dataset.a != null) st.asks[e.target.dataset.a].draft = e.target.value; });
  $("#conds").addEventListener("submit", (e) => { e.preventDefault(); answer(Number(e.target.dataset.form)); });
  $("#ct-t").addEventListener("click", () => { st.ct = !st.ct; draw(); });
  memoBtn((b) => b.addEventListener("click", memo));
  $("#memo-x").addEventListener("click", () => { $("#memo").hidden = true; });
  $("#memo-copy").addEventListener("click", async () => { await navigator.clipboard.writeText(`${st.memo.text}\n\n${confirmText(st.memo.confirm)}`); $("#memo-copy").textContent = "已複製"; });
  $("#memo-todo").addEventListener("click", () => $("#memo-confirm").scrollIntoView({ block: "start", behavior: motion() }));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("#memo").hidden = true; });
  st.plan = b.plan;
  draw();
  memoBtn((b) => { b.disabled = !st.live; });
  $("#app").setAttribute("aria-busy", "false");
}

function edit(text) {
  $("#msg").value = text;
  $("#msg").rows = Math.min(9, Math.max(5, text.split("\n").length));
}

function busy(t, kind = "") {
  $("#busy").hidden = !t;
  $("#busy").className = `busy ${kind}`;
  $("#busy").textContent = t || "";
}

const same = (a, b) => ["op", "city", "from", "to", "species", "name"].every((k) => (a[k] ?? "") === (b[k] ?? ""));

async function working(fn) {
  const btns = [...document.querySelectorAll("#go, .ans button")];
  btns.forEach((b) => { b.disabled = true; });
  busy("Opus 5.6 正在讀這段文字…");
  try { await fn(); } catch (e) { busy(e.message, "err"); }
  btns.forEach((b) => { b.disabled = false; });
}

function send() {
  const text = $("#msg").value.trim();
  if (!text) {
    busy("先貼一段公文或訊息，或按「試一個例子」。", "hint");
    return $("#msg").focus();
  }
  return working(async () => {
    let r, rec = null;
    if (st.live) r = await api("/api/read", { text, screen: st.sp });
    else {
      rec = st.demos.find((d) => d.text.trim() === text);
      if (!rec) throw new Error("這裡是重播版，只有上面三個例子有錄好的結果。請按其中一個再送出。");
      r = rec.read;
      Object.assign(st, { demo: rec, ops: [], asks: [], later: [] });
    }
    await take(r, text, { text, from: [text] }, rec);
    $("#msg").value = "";
    $("#msg").rows = 3;
    reveal();
  });
}

// The official answers one question. The answer is read together with the words that raised it.
function answer(i) {
  const a = st.asks[i], say = (a.draft ?? "").trim();
  if (!say) {
    busy("先寫下回答：哪個縣市、犬或貓、幾隻。", "hint");
    return document.querySelector(`[data-a="${i}"]`).focus();
  }
  return working(async () => {
    const text = `「${a.quote}」\n承辦人補充：${say}`, rec = st.live ? null : st.demo.answer;
    if (!st.live && rec?.say !== say) throw new Error(`重播模式只錄了這個回答：「${rec?.say ?? "無"}」`);
    const r = st.live ? await api("/api/read", { text, screen: st.sp }) : rec.read;
    if (!r.ops.length && !r.ask.length && !r.later.length) throw new Error("這個回答讀不出條件。請寫清楚哪個縣市、犬或貓、幾隻。");
    st.asks.splice(i, 1);
    const here = st.shown.from.includes(a.from);
    await take(r, text, here ? { text: `${st.shown.text}\n承辦人補充：${say}`, from: [...st.shown.from, text] } : { text, from: [text] }, rec);
    reveal();
  });
}

// Put what was just read into the plan. A later message about the same thing replaces the earlier condition;
// questions nobody has answered stay on screen until they are answered or skipped.
async function take(r, text, shown, rec) {
  const first = rec && rec !== st.demo ? st.demo.solve.ops.length : 0;   // replay: where these sit in the example's full list
  const add = r.ops.map((o, i) => ({ ...o, text, id: first + i }));
  st.ops = [...st.ops.filter((p) => !add.some((o) => same(o, p))), ...add];
  const merge = (old, now) => [...old.filter((p) => !now.some((o) => o.quote === p.quote)), ...now.map((o) => ({ ...o, from: text, draft: !st.live && rec?.answer ? rec.answer.say : "" }))];
  st.asks = merge(st.asks, r.ask);
  st.later = merge(st.later, r.later);
  await solve();
  if (add.length && add.every((o) => o.species && o.species !== "both" && o.species !== st.sp)) st.sp = add[0].species;
  Object.assign(st, { shown, seconds: r.seconds });
  busy("");
  draw();
}

const motion = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

// The new question or the new plan can land off screen at any size: go to it. One column puts it at the top;
// wide screens move only as far as needed, so the message and the map stay in sight. Call it after the page has its final height.
function reveal() {
  const el = document.querySelector("#conds .ans")?.closest(".grp") ?? $("#res");
  const { top, bottom } = el.getBoundingClientRect();
  if (top >= 0 && bottom <= innerHeight) return;
  el.scrollIntoView({ block: matchMedia("(max-width: 760px)").matches ? "start" : "nearest", behavior: motion() });
}

async function solve() {
  st.plan = st.live ? await api("/api/solve", { ops: st.ops }) : await recorded(st.ops.map((o) => o.id));
  st.ops = st.plan.ops.map((o, i) => ({ ...o, text: st.ops[i]?.text ?? o.quote, id: st.ops[i]?.id }));
}

// Replay: the example solved again with exactly these conditions left. A memo was recorded for the full lists only.
async function recorded(ids) {
  const { demo } = st, key = ids.join(","), all = (r) => r.solve.ops.map((_, i) => i).join(",");
  const rec = [demo, demo.answer].find((r) => r && all(r) === key);
  st.demoMemo = rec?.memo ?? null;
  memoBtn((b) => { b.disabled = !st.demoMemo; });
  if (rec) return rec.solve;
  if (!ids.length) return st.base.plan;
  st.drops ??= await fetch("web/desk_drops.json").then((r) => r.json());
  return st.drops[demo.name][key];
}

async function drop(i) {
  const was = st.ops;
  st.ops = was.filter((_, k) => k !== i);
  try {
    await solve();
    busy(st.live || st.demoMemo ? "" : "這是拿掉條件後重排的結果。重播版只錄了全部條件的簽稿，要寫簽稿請再讀一次這段文字。", "hint");
  } catch (e) { st.ops = was; busy(e.message, "err"); }
  draw();
}

// ---------------------------------------------------------------- drawing
function band(v) { return v == null ? "none" : v > 100 ? "over" : v >= 90 ? "near" : v < 60 ? "room" : "mid"; }

function map(kind) {
  const { sp } = st;
  const now = new Map(st.plan.plans[sp].nodes.map((n) => [n.city, n]));
  const old = new Map(st.base.plan.plans[sp].nodes.map((n) => [n.city, n]));
  const fc = new Map(st.base.forecast[sp].map((r) => [r.city, r]));
  const w = PAD * 2 + 5 * CW + 4 * GAP, h = PAD * 2 + 9 * CH + 8 * GAP;
  let s = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="各縣市使用率"><text x="${PAD}" y="${PAD + 2 * (CH + GAP) + 16}" class="isl">離島</text>`;
  let top = "";
  for (const [c, [cx, cy]] of Object.entries(TILES)) {
    const x = PAD + cx * (CW + GAP), y = PAD + cy * (CH + GAP);
    const n = kind === "after" ? now.get(c) : kind === "old" ? old.get(c) : null;
    const v = n ? n.after : fc.get(c)?.pred ?? null;
    s += `<g class="tile b-${band(v == null ? null : Math.round(v * 10) / 10)}"><rect x="${x}" y="${y}" width="${CW}" height="${CH}" rx="2"/>` +
      `<text x="${x + 7}" y="${y + 20}" class="tn">${short(c)}</text><text x="${x + CW - 7}" y="${y + CH - 9}" class="tv" text-anchor="end">${v == null ? "—" : pct(v)}</text>`;
    const d = n ? n.in - n.out : 0;
    if (d) s += `<text x="${x + CW - 6}" y="${y + 20}" class="td" text-anchor="end">${d > 0 ? "+" : "−"}${Math.abs(d)}</text>`;
    s += "</g>";
    const a = now.get(c), b = old.get(c);
    if (kind === "after" && st.ops.length && a && b && !same2(a, b)) {
      top += `<rect class="chgbox" x="${x + 2}" y="${y + 2}" width="${CW - 4}" height="${CH - 4}" rx="2"/>`;
    }
  }
  return `${s}${top}</svg>`;
}

// 排不進去的原因：來源縣市能送的（已開放認養）用完了，或 200 公里內沒有夠大的空位
function why(P) {
  return P.nodes.filter((n) => n.over_n > 0 && n.n_pred + n.in - n.out - n.cap >= 0.5)
    .map((n) => n.city + (n.open_n <= n.out ? `只有 ${n.open_n} 隻開放認養` : ` ${P.rules.max_km} 公里內沒有夠大的空位`)).join("；");
}

const same2 = (a, b) => a.in - a.out === b.in - b.out && a.cap === b.cap && a.n_pred === b.n_pred;

function effect(o) {
  const out = [];
  let moved = false;
  for (const sp of ["dog", "cat"]) {
    const e = o.effect?.[sp];
    if (!e || e.same) continue;
    moved = true;
    const z = ZH[sp];
    if (e.left > 0) out.push(`<b>多 ${e.left} 隻${z}排不進去</b>`);
    else if (e.left < 0) out.push(`多安置 ${-e.left} 隻${z}`);
    else if (e.moved) out.push(`${z}${e.moved > 0 ? "多" : "少"}轉 ${Math.abs(e.moved)} 隻`);
    if (e.km) out.push(`${z}的路程${e.km > 0 ? "多" : "少"} ${Math.abs(e.km)} 公里`);
  }
  return moved ? out.join("，") || "路線換了，隻數與路程不變" : "不影響目前路線";
}

function source() {
  const r = st.shown;
  $("#src").hidden = !r;
  document.querySelector(".src-top")?.remove();
  if (!r) return;
  // mark the quoted words in the message
  const marks = [];
  const put = (q, cls, tag) => { const i = q ? r.text.indexOf(q) : -1; if (i >= 0 && !marks.some((m) => i < m.e && i + q.length > m.s)) marks.push({ s: i, e: i + q.length, cls, tag }); };
  st.ops.forEach((o, i) => { if (r.from.includes(o.text)) put(o.quote, "", CIRCLE[i]); });
  st.asks.forEach((a) => r.from.includes(a.from) && put(a.quote, "q", "？"));
  st.later.forEach((a) => r.from.includes(a.from) && put(a.quote, "l", "晚"));
  marks.sort((a, b) => a.s - b.s);
  let h = "", p = 0;
  for (const m of marks) { h += esc(r.text.slice(p, m.s)) + `<mark class="${m.cls}"><sup>${m.tag}</sup>${esc(r.text.slice(m.s, m.e))}</mark>`; p = m.e; }
  $("#src").innerHTML = h + esc(r.text.slice(p));
  $("#src").insertAdjacentHTML("beforebegin", `<div class="src-top"><span>剛才讀的原文${st.seconds ? `（${st.seconds} 秒讀完）` : ""}</span></div>`);
  $("#src").querySelector("mark")?.scrollIntoView({ block: "nearest" });
}

function draw() {
  const { sp, plan, base, ops } = st;
  for (const b of document.querySelectorAll(".seg button")) b.setAttribute("aria-pressed", String(b.dataset.sp === sp));
  const P = plan.plans[sp], B = plan.before[sp], z = ZH[sp];
  const over = (nodes, k) => nodes.filter((n) => n[k] > 100.5).length;
  const n0 = over(P.nodes, "pred"), n1 = over(P.nodes, "after");
  const km = plan.km[sp];
  const month = `${base.next_ym % 100} 月${z}隻安排`;
  $("#h-res").textContent = ops.length ? `套用 ${ops.length} 個變動後的 ${month}` : `目前的 ${month}`;
  $("#memo-near").hidden = !ops.length;
  const diff = (a, b, u) => (a === b ? `${a} ${u}` : `<span class="was">${a} →</span> ${b} ${u}`);
  $("#result").innerHTML = `<span>轉送 ${diff(B.moved_total, P.moved_total, "隻")}，直線路程 ${diff(B.km, km, "公里")}</span> <span>` +
    (n0 ? `超過上限的縣市從 ${n0} 個降到 ${n1} 個` : "本島沒有縣市超過上限") +
    (Object.keys(ISLES).some((c) => base.forecast[sp].find((r) => r.city === c)?.pred > 100.5) ? "（離島不排路線，不算在內）" : "") +
    (P.overflow_after ? `，還有 <em>${P.overflow_after} 隻排不進去</em>（${why(P)}）` : "") + "</span>";
  $("#cap-a").textContent = ops.length ? "原本的安排" : "都不轉送";
  $("#cap-b").textContent = ops.length ? "重排後" : "照安排轉送後";
  $("#map-a").innerHTML = map(ops.length ? "old" : "raw");
  $("#map-b").innerHTML = map("after");

  const rows = plan.routes[sp];
  const count = (c) => rows.filter((r) => r.change === c).length;
  const live = rows.filter((r) => r.now);
  $("#rt-sum").textContent = ops.length && rows.some((r) => r.change !== "same")
    ? `${live.length} 條；新增 ${count("new")}、改隻數 ${count("changed")}、取消 ${count("gone")}`
    : `${live.length} 條${ops.length ? "，跟原本一樣" : ""}`;
  const TAG = { new: "新增", changed: "改", gone: "取消" };
  $("#rt tbody").innerHTML = rows.map((r) => `<tr class="${ops.length ? r.change : ""}"><td>${r.from}</td><td>${r.to}${ops.length && TAG[r.change] ? `<span class="tagc">${TAG[r.change]}</span>` : ""}</td>` +
    `<td class="n">${r.change === "changed" ? `<span class="was">${r.was} →</span> ` : ""}${r.now || r.was}</td><td class="n">${r.km}</td></tr>`).join("");
  const old = new Map(base.plan.plans[sp].nodes.map((n) => [n.city, n]));
  const touched = P.nodes.filter((n) => { const o = old.get(n.city); return ops.length && !same2(n, o) ? true : !ops.length && (n.in || n.out); })
    .sort((a, b2) => (b2.out - b2.in) - (a.out - a.in));
  $("#h-ct").textContent = ops.length ? (touched.length ? "有變的縣市" : "") : "參與轉送的縣市";
  // 沒有變動時縣市明細先收起來，想看再按；有變動時直接攤開
  const openCt = touched.length > 0 && (ops.length > 0 || !!st.ct);
  $("#ct").hidden = !openCt;
  $("#ct-t").hidden = !touched.length || ops.length > 0;
  $("#ct-t").textContent = st.ct ? "收起來" : `看這 ${touched.length} 個縣市的數字`;
  $("#ct-t").setAttribute("aria-expanded", String(openCt));
  $("#ct-old").hidden = !ops.length;
  $("#ct-new").textContent = ops.length ? "重排後" : "轉送後";
  const cell = (v, w = "") => `<td class="n${w}${v > 100.5 ? " st-over" : ""}">${pct(v)}</td>`;
  $("#ct tbody").innerHTML = touched.map((n) => {
    const o = old.get(n.city);
    return `<tr><td>${n.city}</td><td class="n">${n.cap !== o.cap ? `<span class="was">${o.cap.toLocaleString()} →</span> <b>${n.cap.toLocaleString()}</b>` : n.cap.toLocaleString()}</td>` +
      `<td class="n w">${n.n_pred !== o.n_pred ? `<span class="was">${o.n_pred} →</span> <b>${n.n_pred}</b>` : n.n_pred}</td>${cell(n.pred, " w")}${ops.length ? cell(o.after) : ""}${cell(n.after)}${cell(n.after_hi)}</tr>`;
  }).join("");
  const u = P.rules;
  $("#rules").innerHTML = `<li>每條路線 ${u.min_route}～${u.route_cap} 隻${u.small_source ? `；整個縣市不到 ${u.min_route} 隻要送時照實際隻數` : ""}</li><li>直線 ${u.max_km} 公里內</li><li>接收方調度後不超過 ${u.receiver_max_rate}%，預測偏高時也不超過 ${u.receiver_max_rate_at_interval_top}%</li><li>這是建議，由承辦人決定</li>`;

  source();
  const grp = (t, items) => (items.length ? `<div class="grp"><h3>${t}</h3><ol>${items.join("")}</ol></div>` : "");
  const li = (no, say, eff, more = "", btn = "") => `<li><span class="no">${no}</span><div><p class="say">${say}</p><p class="eff">${eff}</p>${more}</div>${btn}</li>`;
  const x = (attr, word, what) => `<button type="button" class="x" ${attr} aria-label="${word}：${esc(what)}">${word}</button>`;
  $("#conds").innerHTML =
    grp("已套用", ops.map((o, i) => li(CIRCLE[i], esc(o.say), effect(o) + (o.assumed ? `（原文沒寫犬或貓，先當${ZH[o.species]}）` : ""), "", x(`data-x="${i}"`, "拿掉", o.say)))) +
    grp("要你回答才會套用", st.asks.map((a, i) => li("？", esc(a.why), `「${esc(a.quote)}」`,
      `<form class="ans" data-form="${i}"><input data-a="${i}" value="${esc(a.draft ?? "")}" placeholder="哪個縣市、犬或貓、幾隻" aria-label="回答：${esc(a.why)}" autocomplete="off"><button type="submit" class="second">回答</button></form>`,
      x(`data-skip="asks-${i}"`, "略過", a.why)))) +
    grp(`${base.next_ym % 100} 月還用不到`, st.later.map((a, i) => li("晚", esc(a.why), `「${esc(a.quote)}」`, "", x(`data-skip="later-${i}"`, "略過", a.why)))) +
    (st.shown && !ops.length && !st.asks.length && !st.later.length ? `<p class="busy">這段文字裡沒有影響轉送的變動。</p>` : "");
}

const memoBtn = (fn) => document.querySelectorAll("[data-memo]").forEach(fn);

async function memo() {
  const { plans } = st.plan;      // the plan this memo is about; the official may change conditions while it is being written
  memoBtn((b) => { b.disabled = true; b.textContent = "簽稿寫作中…"; });
  try {
    st.memo = { ...(st.live ? await api("/api/memo", { ops: st.ops }) : st.demoMemo), confirm: confirmList(plans) };
    const m = st.memo;
    let h = "", p = 0;
    for (const [s, e, ok] of m.marks) { h += esc(m.text.slice(p, s)) + `<span class="rnk${ok ? "" : " bad"}">${esc(m.text.slice(s, e))}</span>`; p = e; }
    const todo = m.ok ? [] : m.rounds.at(-1).flagged;
    $("#memo-text").innerHTML = (todo.length ? `<ul class="todo">${todo.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : "") + h + esc(m.text.slice(p)) +
      `<section class="confirm" id="memo-confirm"><h3>送出前要確認</h3><p>這段由程式附上，不是 AI 寫的，也不算進上面的數字核對。</p><ol>${m.confirm.map(([what, how]) => `<li><b>${esc(what)}</b>：${esc(how)}。</li>`).join("")}</ol></section>`;
    $("#memo-todo").textContent = `送出前還有 ${m.confirm.length} 件事要確認，看清單`;
    $("#memo-check").className = `check ${m.ok ? "ok" : "bad"}`;
    $("#memo-check").textContent = m.ok
      ? `${m.numbers} 個數字都對得上資料，月份與用語也檢查過`
      : [m.bad && `${m.bad} 個數字對不上資料`, m.words && `${m.words} 處月份或用語不對`, "改正前不能複製"].filter(Boolean).join("，");
    $("#memo-copy").disabled = !m.ok;
    $("#memo-copy").textContent = "複製";
    $("#memo").hidden = false;
    $("#memo-text").scrollTop = 0;
    $("#memo-x").focus();
  } catch (e) { busy(e.message, "err"); }
  memoBtn((b) => { b.disabled = false; b.textContent = "寫成簽稿"; });
}

main().catch((e) => busy(`畫面載入失敗：${e.message}`, "err"));
