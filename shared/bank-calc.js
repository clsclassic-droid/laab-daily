/* การ์ดยอดโอนวันนี้ — ส่วนที่ใช้ร่วมกันหน้าร้านลาบ/ก๋วยเตี๋ยว และหน้าซัน/เกด (19 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 02:52 · DB 47)
   · โอนจ่ายจากบัญชีนี้: รวมรายการหน้าคลังกลางที่จ่ายโอนเป็นแถวละร้านค้า · กรอก "โอนจริง" ได้ (ส่วนลด) — ไม่กรอก = เท่ายอดบิล
   · รายการธนาคารอื่นๆ: ดอกเบี้ยรับ (ลงบัญชี 4900) · ค่าธรรมเนียมธนาคาร (ลงบัญชี 6900) · อื่นๆ (คิดในการ์ดอย่างเดียว บวก = เข้า ลบ = ออก)
   · ส่วนต่างบิล−โอนจริง: บวก = ส่วนลดรับ Dr 1020 / Cr 4900 · ลบ = จ่ายเกิน Dr 6900 / Cr 1020 */
const N = (v) => { const n = Number(String(v ?? "").replace(/,/g, "")); return Number.isFinite(n) ? n : 0; };
const R2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

export const BANK_ITEM_TYPES = [["interest", "ดอกเบี้ยรับ (เงินเข้า)"], ["fee", "ค่าธรรมเนียมธนาคาร (เงินออก)"], ["other", "อื่นๆ (เข้าใส่บวก · ออกใส่ลบ · ไม่ลงบัญชี)"]];

/* ชื่อร้านค้าจากคำอธิบายใบ เช่น "จ่ายแทน: ซื้อ ตับหมู 2 กก. (พี่ผึ้ง)" → "พี่ผึ้ง" */
export const vendorOf = (title) => {
  const m = /\(([^()]+)\)\s*$/.exec(String(title || ""));
  return m ? m[1].trim() : "ไม่ระบุร้านค้า";
};

/* ชื่อรายการสั้นๆ จากคำอธิบายใบ เช่น "ซื้อ เส้นบะหมี่ 35 กก. (ตลาดสด)" → "เส้นบะหมี่ 35 กก." (19 ธ.ค. 2569) */
export const billLabel = (title) => String(title || "").replace(/\s*\([^()]+\)\s*$/, "").replace(/^ซื้อ\s+/, "").trim() || "รายการ";
/* ลิงก์ (ไม่รวมโฟลเดอร์หลัก) ไปหน้าคลังกลาง → รายจ่าย แล้วเลื่อนไปที่รายการซื้อนั้น (?find=) — ใช้กับ siteLink(path, วันที่) */
export const whFindPath = (r) => "wh/?tab=buy" + (r && r.sid && r.type === "wh_purchase" ? "&find=" + r.sid : "");

/* rows: [{ title, bank, sid?, type? }] (bank = ยอดที่ออกจากบัญชีธนาคารนี้) → [{ key, n, bill, list }] เรียงตามชื่อ
   list = รายการในกลุ่ม [{ title, amt, sid, type }] ไว้กางดูว่ายอดมาจากรายการไหน (19 ธ.ค. 2569 บอสหนึ่ง "แก้เลย") */
export function groupBankBills(rows) {
  const g = {};
  for (const r of rows || []) {
    const b = R2(N(r.bank)); if (!b) continue;
    const k = vendorOf(r.title);
    (g[k] ||= { key: k, n: 0, bill: 0, list: [] }); g[k].n += 1; g[k].bill = R2(g[k].bill + b);
    g[k].list.push({ title: r.title, amt: b, sid: r.sid || null, type: r.type || null });
  }
  return Object.values(g).sort((a, b) => a.key.localeCompare(b.key, "th"));
}

/* bills จาก groupBankBills · pays = {key: ยอดโอนจริง (ข้อความ/ตัวเลข)} · items = [{t, amt, note}] */
export function bankAdj(bills, pays, items) {
  let bill = 0, paid = 0;
  const rows = (bills || []).map((b) => {
    const has = pays && pays[b.key] !== undefined && pays[b.key] !== null && String(pays[b.key]).trim() !== "";
    const p = has ? R2(N(pays[b.key])) : b.bill;
    bill = R2(bill + b.bill); paid = R2(paid + p);
    return { ...b, paid: p, diff: R2(b.bill - p), has };
  });
  let interest = 0, fee = 0, other = 0;
  for (const it of items || []) {
    const a = R2(N(it.amt));
    if (it.t === "interest") interest = R2(interest + Math.abs(a));
    else if (it.t === "fee") fee = R2(fee + Math.abs(a));
    else other = R2(other + a);
  }
  return { rows, bill, paid, diff: R2(bill - paid), interest, fee, other,
    inflow: R2(interest + other), outflow: R2(paid + fee) };
}

/* บรรทัดบัญชีของ ส่วนลดรับ/จ่ายเกิน + ดอกเบี้ย + ค่าธรรมเนียม (สมดุลเสมอ) · sfx เช่น "-LS" */
export function bankAdjLines(adj, sfx, bankCode = "1020") {
  const tot = {};
  const add = (code, dr, cr) => { const t = (tot[code] ||= { dr: 0, cr: 0 }); t.dr = R2(t.dr + dr); t.cr = R2(t.cr + cr); };
  if (adj.diff > 0) { add(bankCode + sfx, adj.diff, 0); add("4900" + sfx, 0, adj.diff); }
  if (adj.diff < 0) { add("6900" + sfx, -adj.diff, 0); add(bankCode + sfx, 0, -adj.diff); }
  if (adj.interest) { add(bankCode + sfx, adj.interest, 0); add("4900" + sfx, 0, adj.interest); }
  if (adj.fee) { add("6900" + sfx, adj.fee, 0); add(bankCode + sfx, 0, adj.fee); }
  const out = [];
  for (const [code, t] of Object.entries(tot)) {
    const net = R2(t.dr - t.cr);
    if (net > 0) out.push({ code, dr: net, cr: 0 }); else if (net < 0) out.push({ code, dr: 0, cr: -net });
  }
  return out;
}
