// What the memo cannot vouch for: the checks every transfer needs before it leaves, and the counties asked to take in
// more than half of what they are expected to hold. Built from the plan here, never by the model, and kept out of the memo's number check.
const ZH = { dog: "犬", cat: "貓" };

const FIXED = [
  ["出發前檢疫", "誰安排獸醫逐隻檢查、哪一天做"],
  ["狂犬病疫苗與晶片", "逐隻核對疫苗在有效期內，晶片登記跟這隻動物相符"],
  ["到達後隔離觀察", "放在哪一區、觀察幾天，由接收縣市的獸醫訂"],
  ["運費", "由哪一方出，要不要申請補助"],
  ["路上傷病或死亡", "責任算誰的，多久內通報對方"],
  ["對方縣市同意", "每個接收縣市都要有書面同意"],
  ["民間代養場點交", "動物放在民間代養場的縣市，由誰到場點交、誰出車"],
];

export function heavyIntake(plans) {
  return Object.keys(ZH).flatMap((sp) => plans[sp].nodes.filter((n) => n.in > n.n_pred / 2)
    .map((n) => ({ city: n.city, zh: ZH[sp], take: n.in, held: n.n_pred })));
}

// -> [[what to confirm, how]]
export function confirmList(plans) {
  const heavy = heavyIntake(plans);
  const first = heavy.length
    ? [["接收量偏大", `${heavy.map((h) => `${h.city}要收 ${h.take} 隻${h.zh}（預估在養約 ${h.held} 隻）`).join("、")}，超過在養數的一半，先問對方人力和籠舍夠不夠`]]
    : [];
  return [...first, ...FIXED];
}

export function confirmText(list) {
  return `送出前要確認（系統附上，不是 AI 寫的）：\n${list.map(([what, how], i) => `${i + 1}. ${what}：${how}。`).join("\n")}`;
}
