// Weekly-report number check. Same file runs in the browser and in node
// (scripts/check-report.mjs), so the screen and eval/results.json agree.
//
// Rule: every Arabic numeral in the report must match a fact in results.json.
// Candidate facts are those for the counties named in the same sentence (plus
// county-free facts); if the sentence names no county, any fact may match.
// A number matches when the fact, rounded to the number of decimals the report
// shows, equals it, and the unit is compatible.

const UNIT_OF = [
  [/^(個百分點|百分點)/, ["pp"]],
  [/^(%|％)/, ["%", "pp"]],
  [/^隻/, ["隻"]],
  [/^(公里|km)/i, ["公里"]],
  [/^條/, ["條"]],
  [/^個縣市/, ["縣市數"]],
  [/^個?月/, ["個月"]],
];

const SENTENCE_END = /[。！？；\n]/;

// Wording right before a number says what it must be. The cue closest to the number wins
// (looking back only to the previous number), so "預測 132%，超出上限 270 隻" requires 270
// to be an overflow count, not the capacity.
// With 隻 these can only be overflow counts; with % the sentence talks about the ratio itself.
const OVER = ["over_n", "overflow_before", "overflow_after", "cities_over_now", "cities_over_next", "cities_over_after",
  "pred", "lo", "hi", "rate"];
// On a tie (same end position) the earlier entry wins, so 不超過 beats 超過.
const CUES = [
  [/不(能|可|得|會)?超[出過]/g, ["rule", "after"]],
  [/超[出過]上限約?/g, OVER],
  [/仍?超[出過]/g, OVER],
  [/(上限|可留容)/g, ["cap", "rule"]],
  [/(接收後|調度後|轉入後|之後|後約)/g, ["after", "rule"]],
  [/(轉送|轉出|轉入|移送|接收|共)/g, ["move", "in", "out", "moved_total", "routes", "rule"]],
  [/(預測|預估)/g, ["pred", "lo", "hi", "n_pred", "over_n", "cities_over_next"]],
  [/(本月|目前|現況|最新)/g, ["rate", "n_est", "cities_over_now"]],
  [/開放認養/g, ["open_n"]],
  [/(誤差|MAE)/gi, ["eval"]],
];

// "雲林縣 → 嘉義市" style routes. Both ends must be real counties, and a count or distance
// written after a route must be that route's own number.
const ROUTE_RE = /([一-鿿]{1,3}[縣市])\s*(?:→|->|➜|至|到|轉送至|送往|轉往)\s*([一-鿿]{1,3}[縣市])/g;
const ROUTE_KINDS = new Set(["move", "km"]);

function norm(c) {
  return c.replace(/台/g, "臺");
}

function lastRoute(prefix, cities) {
  let r = null;
  for (const m of prefix.matchAll(ROUTE_RE)) r = m;
  if (!r) return null;
  const a = norm(r[1]);
  const b = norm(r[2]);
  const known = (x) => cities.includes(x);
  return { key: `${a}→${b}`, known: known(a) && known(b), raw: r[0] };
}

function cueKinds(prefix) {
  let best = null;
  for (const [re, kinds] of CUES) {
    for (const m of prefix.matchAll(re)) {
      const end = m.index + m[0].length;
      if (!best || end > best.end) best = { end, kinds };
    }
  }
  return best ? best.kinds : null;
}

function short(city) {
  return city.replace(/[縣市]$/, "");
}

function citiesIn(sentence, cities) {
  const s = sentence.replace(/台/g, "臺");
  return cities.filter((c) => s.includes(c) || s.includes(short(c)));
}

function speciesIn(sentence) {
  const dog = /[犬狗]/.test(sentence);
  const cat = /[貓猫]/.test(sentence);
  if (dog && !cat) return "dog";
  if (cat && !dog) return "cat";
  return null;
}

function decimals(raw) {
  const i = raw.indexOf(".");
  return i < 0 ? 0 : raw.length - i - 1;
}

function roundTo(v, d) {
  const f = 10 ** d;
  return Math.round(v * f) / f;
}

// Dates are checked as dates (allowed months only), then removed from number scanning.
function findDates(text, months) {
  const allowedYM = new Set(months.map(String));
  const allowedM = new Set(months.map((m) => String(m % 100)));
  const allowedY = new Set(months.map((m) => String(Math.floor(m / 100))));
  const out = [];
  const patterns = [
    [/(\d{4})\s*年\s*(\d{1,2})\s*月/g, (m) => allowedYM.has(m[1] + m[2].padStart(2, "0"))],
    [/(\d{4})\s*[-/.]\s*(\d{1,2})(?![\d.])/g, (m) => allowedYM.has(m[1] + m[2].padStart(2, "0"))],
    [/(\d{4})\s*年(?!\s*\d)/g, (m) => allowedY.has(m[1])],
    [/(?<![\d.])(\d{1,2})\s*月(?!份?[底初中]?\s*\d)/g, (m) => allowedM.has(String(Number(m[1])))],
  ];
  for (const [re, ok] of patterns) {
    for (const m of text.matchAll(re)) {
      const start = m.index;
      const end = start + m[0].length;
      if (out.some((d) => start < d.end && end > d.start)) continue;
      out.push({ start, end, raw: m[0], kind: "date", ok: ok(m), facts: [] });
    }
  }
  return out;
}

export function checkReport(text, facts, months, cities) {
  const tokens = findDates(text, months);
  const numRe = /(?<![\d.])(\d+(?:\.\d+)?)(?![\d.])/g;
  let prevEnd = 0;
  for (const m of text.matchAll(numRe)) {
    const start = m.index;
    const end = start + m[0].length;
    if (tokens.some((d) => start < d.end && end > d.start)) continue;
    const raw = m[1];
    const value = Number(raw);
    const after = text.slice(end).replace(/^\s+/, "");
    let units = null;
    let unitLen = 0;
    for (const [re, u] of UNIT_OF) {
      const um = after.match(re);
      if (um) { units = u; unitLen = um[0].length + (text.slice(end).length - after.length); break; }
    }
    // sentence around the number
    let s0 = start;
    while (s0 > 0 && !SENTENCE_END.test(text[s0 - 1])) s0--;
    let s1 = end;
    while (s1 < text.length && !SENTENCE_END.test(text[s1])) s1++;
    const sentence = text.slice(s0, s1);
    const named = citiesIn(sentence, cities);
    const sp = speciesIn(sentence);
    const d = decimals(raw);
    const kinds = cueKinds(text.slice(Math.max(prevEnd, s0), start));
    const route = lastRoute(text.slice(s0, start), cities);
    prevEnd = end;
    const hits = route && !route.known ? [] : facts.filter((f) =>
      (!route || !ROUTE_KINDS.has(f.kind) || f.route === route.key) &&
      (!route || ROUTE_KINDS.has(f.kind) || kinds !== null) &&
      (kinds === null || kinds.includes(f.kind)) &&
      (named.length === 0 || f.city === null || named.includes(f.city)) &&
      (sp === null || f.species === null || f.species === sp) &&
      (units === null || units.includes(f.unit)) &&
      roundTo(f.value, d) === value
    );
    tokens.push({ start, end: end + unitLen, raw: text.slice(start, end + unitLen), kind: "number",
      ok: hits.length > 0, facts: hits.map((f) => f.id) });
  }
  tokens.sort((a, b) => a.start - b.start);
  const numbers = tokens.length;
  const bad = tokens.filter((t) => !t.ok).length;
  return { tokens, numbers, bad, ok: bad === 0 && numbers > 0 };
}
