import "../shared/tokens.js";
// หน้า "คลังกลาง + ซื้อของ" (หน้าจริง ตั้งแต่ 13 พ.ย. 2569) — 4 เมนู: ภาพรวม · ซื้อของ · สต๊อก · สินค้า
// ข้อมูล: inv_purchases (+ ซื้อเชื่อ inv_purchase_payments) · inv_moves (เบิก/คืน/ของเสีย from_loc/to_loc = 'main') · inv_items · inv_categories
// ภาพรวมต่อกิจการ = ฟังก์ชัน wh_overview (รวมสมุดบัญชีที่ฐานข้อมูล)
// ลงบัญชีอัตโนมัติที่ฐานข้อมูล (trigger wh_after_change → ใบบัญชี wh_purchase / wh_pay / wh_draw ผูก source_id)
// ดึงข้อมูลทั้งตารางเป็นช่วง ทีละ 1,000 แถว + นับเทียบ (Supabase ตัดเหลือ 1,000 แถวโดยไม่เตือน)
import { SalesChart, BuyCats } from "./overview-charts.jsx";
import PwInput from "../shared/pw-input.jsx";
import SiteNav, { initialDate, initialParam, siteLink, backupLink } from "../shared/site-nav.jsx";
import SearchBox from "../shared/search-box.jsx";
import React, { useEffect, useMemo, useState, useCallback, useRef, Fragment } from "react";
import { createRoot } from "react-dom/client";
import { supabase } from "../supabaseClient.js";

// 30 พ.ย. 2569: "บ้าน" (home) = ปลายทางเบิก/ซื้อของใช้ที่บ้าน ไม่มีกิจการ → ไม่ลงบัญชีร้านไหน (ดูสรุปที่แท็บ "บ้าน")
const LOCS = [["main", "คลังกลาง (ใช้ร่วม)"], ["ls", "ร้านลาบ"], ["factory", "โรงลูกชิ้น"], ["gbs", "ซัน"], ["gbk", "เกด"], ["ns", "ร้านก๋วยเตี๋ยว"], ["home", "บ้าน"]];
const LOC_NAME = Object.fromEntries(LOCS.map(([k, v]) => [k, v.replace(" (ใช้ร่วม)", "")]));
// 6 ธ.ค. 2569: หัวข้อที่ติ๊ก home_only (ค่าใช้จ่ายบ้าน) — คชจ.ของ = บ้าน เสมอ เลือกร้านไม่ได้ (ฐานข้อมูลบังคับซ้ำอีกชั้น)
const serviceCat = (data, cat) => !!(data.allCats || data.cats || []).find((x) => x.name === cat && x.is_service);   // หมวดค่าบริการ (14 ธ.ค. 2569)
const homeOnlyCat = (data, cat) => { const c = (data.allCats || data.cats || []).find((x) => x.name === cat);
  return !!(c && (data.groups || []).some((g) => g.id === c.group_id && g.home_only)); };
const HOME_OPT = [["home", "บ้าน"]];
/* ค่าใช้จ่ายบ้าน รายการตามคน (12 ธ.ค. 2569 บอสหนึ่ง "แก้เลย") — ชื่อเต็ม "พ่อ แม่ (อาหาร)" (ชื่อสินค้าซ้ำกันไม่ได้)
   ใต้หัวหมวดโชว์แค่ชื่อคน · เรียงตาม sort_order · หน้าบ้านสรุปคน × หมวด */
const HOME_PEOPLE = ["พ่อ แม่", "พี่หนึ่ง น้องนัท", "เอก อิม", "อร มิน", "ปอเช่", "บ้าน"];
const homeShort = (n) => (n || "").replace(/\s*\([^()]*\)\s*$/, "");
const DRAW_TO = [...LOCS.filter(([k]) => k !== "main"), ["waste", "ของเสีย (ทิ้ง)"]];
// 30 พ.ย. 2569: ใบกำกับภาษีในนามร้าน (vat_entity) — VAT ซื้อลงร้านนั้นทันที ของเข้าคลังทุนไม่รวม VAT · 6 ธ.ค. 2569: ร้านลาบแยก VAT ซื้อแล้ว เลือกได้
const VAT_ENTS = [["", "ร้านที่ได้ของ (เดิม)"], ["LS", "ร้านลาบ"], ["NS", "ร้านก๋วยเตี๋ยว"], ["FT", "โรงลูกชิ้น"], ["GBS", "ซัน"], ["GBK", "เกด"]];
const VAT_ENT_NAME = Object.fromEntries(VAT_ENTS.filter(([k]) => k));
const FLOW_COLS = [["ls", "ร้านลาบ"], ["factory", "โรงลูกชิ้น"], ["gbs", "ซัน"], ["gbk", "เกด"], ["ns", "ก๋วยเตี๋ยว"], ["home", "บ้าน"], ["make", "ใช้ทำของ"], ["sale", "ขาย"], ["waste", "เสีย"]];
const ENTS = [["LS", "ร้านลาบ"], ["FT", "โรงลูกชิ้น"], ["GBS", "ซัน"], ["GBK", "เกด"], ["NS", "ร้านก๋วยเตี๋ยว"]];
const ENT_NAME = Object.fromEntries(ENTS);
const PAY_FROM = [["pool", "กองกลาง"], ["drawer", "ลิ้นชักร้าน"], ["transfer", "โอน"]];
// 3 ธ.ค. 2569: "ic" = ร้านลาบเอาของจากร้านก๋วยเตี๋ยว (คนละผู้เสียภาษี) → ตั้งหนี้ระหว่างกิจการ 2100-LS / 1140-NS · ใช้ได้เฉพาะ คชจ.ของ = ร้านลาบ
// 3 ธ.ค. 2569 บ่าย (บอสหนึ่ง "แก้เลย" 13:53): ขยายเป็น "เอาจากร้านอื่น" ได้ทุกคู่ (คิดราคาทุน) · paid_entity = ร้านที่ให้ของ
//   ร้านที่เอาไป: ต้นทุน / เจ้าหนี้ระหว่างกิจการ · ร้านที่ให้: ลูกหนี้ระหว่างกิจการ / ลดต้นทุน (ฐานข้อมูล wh_post_purchase + inv_ic_accounts)
//   จ่ายคืน = เมนู "หนี้ระหว่างร้าน" (inv_ic_payments)
const IC = "ic", IC_NAME = "เอาจากร้านอื่น";
const PAID = [...PAY_FROM, ["credit", "ซื้อเชื่อ (จ่ายทีหลัง)"], [IC, IC_NAME + " (คิดราคาทุน)"]];
const PAID_BILL = PAID.filter(([k]) => k !== IC);
const PAID_NAME = { ...Object.fromEntries(PAY_FROM), credit: "ซื้อเชื่อ", [IC]: "เอาจาก" };
const noEnt = (pf) => pf === "pool" || pf === "credit"; // กองกลาง/ซื้อเชื่อ ไม่ระบุร้านที่จ่าย
const LOC_ENT = { ls: "LS", factory: "FT", gbs: "GBS", gbk: "GBK", ns: "NS" };
/* ร้านที่ให้ของ: ใช้ที่เลือกไว้ถ้าเป็นคนละร้านกับที่เอาไป ไม่งั้นเดาให้ (ร้านลาบ↔ร้านก๋วยเตี๋ยว ที่เหลือร้านแรกที่ไม่ใช่ตัวเอง) */
const defGiver = (loc) => (loc === "ls" ? "NS" : loc === "ns" ? "LS" : (ENTS.find(([k]) => k !== LOC_ENT[loc]) || ["LS"])[0]);
const icGiver = (loc, ent) => (ent && ENT_NAME[ent] && ent !== LOC_ENT[loc] ? ent : defGiver(loc));
const icErr = (loc, paid) => (paid === IC && !LOC_ENT[loc] ? `"${IC_NAME}" ใช้ได้เมื่อ คชจ.ของ เป็นร้าน (ไม่ใช่คลังกลาง/บ้าน)` : "");
/* 19 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 03:23: "เงินโอน" → "โอนจากบัญชี<ร้านที่จ่าย>" เช่น โอนจากบัญชีร้านก๋วยเตี๋ยว (แสดงอย่างเดียว ไม่แตะการลงบัญชี) */
/* 20 ธ.ค. 2569 (DB 53): "บัญชีซัน" จริงๆ = บัญชีโรงงาน (1020-FT) */
const TR_NAME = (ent) => "โอนจากบัญชี" + (ent === "FT" ? "โรงงาน" : ENT_NAME[ent] || "ส่วนตัว");
/* 19 ธ.ค. 2569 11:33 (บอสหนึ่ง "แก้เลย"): ตัวเลือก "โอน" + เลือกบัญชีที่โอน ร้าน/ส่วนตัว · ร้านอื่น = ตั้งหนี้ระหว่างร้าน (DB 48) · ส่วนตัว = paid_entity null (เงินบอส เหมือนกองกลาง)
   ค่าตั้งต้น = บัญชีร้านตาม คชจ.ของ · คลังกลาง/บ้าน = บัญชีที่เลือกครั้งล่าสุด (จำในเครื่อง wh-tr-ent) */
const ME = "ME";
const TR_SHOPS = [["LS", "บัญชีร้านลาบ"], ["NS", "บัญชีร้านก๋วยเตี๋ยว"], ["FT", "บัญชีโรงงาน"], ["GBK", "บัญชีเกด"]];
/* บัญชีส่วนตัว หลายบัญชี (20 ธ.ค. 2569 บอสหนึ่ง เลือก ข "แก้เลย" · DB 55): ค่าในช่อง = "ME:<id>" → inv_purchases.personal_bank_id
   "ME" เปล่า = รายการเดิม/ยังไม่มีบัญชีส่วนตัวในระบบ (ไม่นับเข้ายอดบัญชีไหน) · รายชื่อโหลดใน loadAll (PBANKS) */
let PBANKS = [];
const isMe = (v) => v === ME || String(v || "").startsWith("ME:");
const meId = (v) => (String(v || "").startsWith("ME:") ? String(v).slice(3) : null);
const trAccs = (cur) => [...TR_SHOPS,
  ...(PBANKS.length ? PBANKS.map((b) => ["ME:" + b.id, "บัญชีส่วนตัว · " + b.name]) : [[ME, "บัญชีส่วนตัว"]]),
  ...(PBANKS.length && cur === ME ? [[ME, "บัญชีส่วนตัว (ยังไม่เลือกบัญชี)"]] : []),
  ...(meId(cur) && !PBANKS.some((b) => b.id === meId(cur)) ? [[cur, "บัญชีส่วนตัว (ปิดแล้ว)"]] : [])];
const lastTr = () => { try { const v = localStorage.getItem("wh-tr-ent"); return TR_SHOPS.some(([k]) => k === v) || (meId(v) && PBANKS.some((b) => b.id === meId(v))) ? v : null; } catch { return null; } };
const keepTr = (v) => { try { localStorage.setItem("wh-tr-ent", v); } catch { /* ไม่เป็นไร */ } };
const trAcc = (loc, ent) => { if (isMe(ent)) return ent; const v = ent || LOC_ENT[loc] || lastTr() || "LS"; return v === "GBS" ? "FT" : v; };  // ซันไม่มีบัญชีเอง → บัญชีโรงงาน
const pbankOf = (paid, acc) => (paid === "transfer" ? meId(acc) : null);
const meVal = (p) => (p.personal_bank_id ? "ME:" + p.personal_bank_id : ME);
const payName = (pf, ent) => (pf === "transfer" ? TR_NAME(ent) : PAID_NAME[pf] + (ent && !noEnt(pf) ? " " + ENT_NAME[ent] : ""));
const paidTxt = (p) => payName(p.paid_from, p.paid_entity);

const A = (v) => { const n = parseFloat(String(v ?? "").replace(/,/g, "")); return isFinite(n) ? n : 0; };
const r2 = (n) => Math.round(n * 100) / 100;
const fmt = (n, d = 0) => (n == null ? "" : Number(n).toLocaleString("th-TH", { minimumFractionDigits: d, maximumFractionDigits: 2 }));
const todayTH = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const chk = ({ data, error }) => { if (error) throw error; return data; };
// ข้อความ error ภาษาคน — error จากคำขอนับแถว (HEAD) ไม่มีข้อความ เช่น ล็อกอินหมดอายุ
const errText = (e) => {
  const m = String(e?.message || e?.details || e?.hint || (typeof e === "string" ? e : "")).replace(/^.*?ERROR:\s*/, "").trim();
  return m || "เชื่อมต่อฐานข้อมูลไม่สำเร็จ (ล็อกอินอาจหมดอายุ) — กดรีเฟรชหน้านี้";
};
const monthStart = (d) => d.slice(0, 8) + "01";
const monthEnd = (d) => { const [y, m] = d.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const ENT_ORDER = [["LS", "ร้านลาบ"], ["FT", "โรงลูกชิ้น"], ["GBS", "ลูกชิ้นปิ้ง ซัน"], ["GBK", "ลูกชิ้นปิ้ง เกด"], ["NS", "ร้านก๋วยเตี๋ยว"], ["WH", "คลังกลาง (ขายตรง)"]];   // WH = ขายจากคลังกลาง (30 ธ.ค. 2569 DB 73)

/* ดึงทุกแถวทีละ 1,000 แล้วนับเทียบกับจำนวนจริง (ไม่ตรง = error) · q() สร้างคำค้นใหม่ทุกครั้ง */
/* ลำดับพนักงาน (15 ธ.ค. 2569 บอสหนึ่ง) — sort_order ก่อน (ปุ่ม ▲▼) · ยังไม่มีลำดับ = ท้าย เรียงชื่อ */
function empOrder(a, b) { const x = a.sort_order ?? 1e9, y = b.sort_order ?? 1e9; return x - y || String(a.name || "").localeCompare(String(b.name || ""), "th"); }
async function fetchAll(table, cols, filter = (q) => q, order = "id") {
  const { count, error: ce } = await filter(supabase.from(table).select(cols, { count: "exact", head: true }));
  if (ce) throw ce;
  if (typeof count !== "number") throw new Error(`นับแถว ${table} ไม่ได้`);
  const out = [];
  for (let from = 0; from < count; from += 1000) {
    out.push(...chk(await filter(supabase.from(table).select(cols)).order(order).range(from, from + 999)));
  }
  if (out.length !== count) throw new Error(`ดึงข้อมูล ${table} ไม่ครบ (${out.length}/${count}) ลองโหลดใหม่`);
  return out;
}
/* สต๊อกคลังกลางทุกสินค้า (ฟังก์ชัน inv_main_stock) ดึงทีละ 1,000 จนหมด */
async function fetchStock() {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const rows = chk(await supabase.rpc("inv_main_stock").order("item_id").range(from, from + 999));
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

/* ราคาครั้งก่อนของทุกสินค้า (ก่อนวันที่เลือก) — ฟังก์ชัน inv_last_prices ดึงทีละ 1,000 จนหมด */
async function fetchLastPrices(date) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const rows = chk(await supabase.rpc("inv_last_prices", { p_date: date }).order("item_id").range(from, from + 999));
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

/* สต๊อกทุกที่ ณ วันที่ (ฟังก์ชัน inv_loc_stock) ดึงทีละ 1,000 จนหมด */
async function fetchLocStock(date) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const rows = chk(await supabase.rpc("inv_loc_stock", { p_date: date }).order("item_id").order("location").range(from, from + 999));
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

async function loadAll(date) {
  const [items, cats, purchases, monthMoves, stock, credits, payments, bills, billLines, locStock, lastPrices, groups, stores, gbCounted, makes, pbanks] = await Promise.all([
    fetchAll("inv_items", "*"),
    fetchAll("inv_categories", "*", (q) => q, "name"),
    fetchAll("inv_purchases", "*", (q) => q.eq("purchase_date", date)),
    // เบิก/คืน/ของเสียของคลังกลางทั้งเดือน (ตารางสต๊อก) — วันนี้กรองจากชุดนี้
    fetchAll("inv_moves", "*", (q) => q.gte("move_date", monthStart(date)).lte("move_date", monthEnd(date)).or("from_loc.eq.main,to_loc.eq.main")),
    fetchStock(),
    fetchAll("inv_purchases", "*", (q) => q.eq("paid_from", "credit")),   // ซื้อเชื่อทุกวัน (ยอดค้าง)
    fetchAll("inv_purchase_payments", "*"),
    fetchAll("inv_bills", "*"),                                                       // บิลยอดเงินก่อน
    fetchAll("inv_purchases", "id,bill_id,amount", (q) => q.not("bill_id", "is", null)), // รายการที่ใส่ในบิลแล้ว
    fetchLocStock(date),
    fetchLastPrices(date),
    fetchAll("inv_cat_groups", "*", (q) => q, "sort_order"),   // หัวข้อ (19 พ.ย.)
    fetchAll("stores", "id,name", (q) => q, "name"),            // รายชื่อร้านที่ซื้อ ชุดเดียวกับหน้าร้านลาบ (27 พ.ย.)
    // ซัน/เกด ปิดยอดวันนี้แล้วหรือยัง (มียอดนับ close) — ตารางสต๊อกทุกที่ติดป้าย "ยังไม่ปิดยอด" (11 ธ.ค. 2569)
    fetchAll("inv_counts", "id,location", (q) => q.eq("count_date", date).eq("kind", "close").in("location", ["gbs", "gbk"])),
    fetchAll("inv_makes", "*", (q) => q.eq("make_date", date), "created_at"),   // ทำของวันนี้ (16 ธ.ค. 2569)
    fetchAll("personal_banks", "id,name,sort,is_active,created_at", (q) => q, "sort"),   // บัญชีส่วนตัว (20 ธ.ค. 2569 DB 55)
  ]);
  PBANKS = pbanks.filter((b) => b.is_active).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || String(a.created_at).localeCompare(String(b.created_at)));
  const gbClosed = { gbs: gbCounted.some((c) => c.location === "gbs"), gbk: gbCounted.some((c) => c.location === "gbk") };
  const billSum = {};
  for (const l of billLines) billSum[l.bill_id] = r2((billSum[l.bill_id] || 0) + A(l.amount));
  cats.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  const moves = monthMoves.filter((m) => m.move_date === date);
  const paidBy = {};
  for (const y of payments) paidBy[y.purchase_id] = r2((paidBy[y.purchase_id] || 0) + A(y.amount));
  items.sort((a, b) => (a.category || "").localeCompare(b.category || "", "th") || a.name.localeCompare(b.name, "th"));
  const bySort = (a, c) => (a.sort_order ?? 0) - (c.sort_order ?? 0) || a.name.localeCompare(c.name, "th");
  const vendors = [...new Set([...stores.map((s) => s.name), ...items.map((i) => i.def_vendor_name), ...purchases.map((p) => p.vendor_name), ...credits.map((p) => p.vendor_name)]
    .filter((v) => v && v !== "—"))].sort((a, b) => a.localeCompare(b, "th"));
  return { date, vendors, items, cats: cats.filter((c) => c.is_active).sort(bySort), allCats: [...cats].sort(bySort), groups: [...groups].sort(bySort), purchases, moves, monthMoves, makes, stock, credits, payments, paidBy, bills, billSum, locStock, gbClosed,
    // ราคาครั้งก่อน = ราคาซื้อล่าสุด · ยังไม่เคยซื้อ → ราคาตั้งต้น (start_price, 30 พ.ย. 2569) แถวนี้ไม่มีวันที่
    lastBy: { ...Object.fromEntries(items.filter((i) => i.start_price != null && A(i.start_price) > 0).map((i) => [i.id, { item_id: i.id, purchase_date: null, unit_price: i.start_price, start: true }])),
      ...Object.fromEntries(lastPrices.map((x) => [x.item_id, x])) },
    itemById: Object.fromEntries(items.map((i) => [i.id, i])), stockById: Object.fromEntries(stock.map((s) => [s.item_id, s])) };
}

/* ═══════════════ หน้าจอ ═══════════════ */
function Login() {
  const [email, setEmail] = useState(""), [pw, setPw] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const go = async (e) => {
    e.preventDefault(); setBusy(true); setErr("");
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: pw });
    if (error) setErr(error.message === "Invalid login credentials" ? "อีเมลหรือรหัสผ่านไม่ถูกต้อง" : error.message);
    setBusy(false);
  };
  return (
    <form className="card login" onSubmit={go}>
      <h1>คลังกลาง</h1>
      <label>อีเมล<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label>รหัสผ่าน<PwInput required value={pw} onChange={(e) => setPw(e.target.value)} /></label>
      {err && <p className="red">{err}</p>}
      <button disabled={busy}>{busy ? "กำลังเข้าสู่ระบบ…" : "เข้าสู่ระบบ"}</button>
    </form>
  );
}

const Num = ({ value, onChange, ph, w }) => (
  <input className="num" inputMode="decimal" placeholder={ph || ""} style={w ? { width: w } : null}
    value={value} onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, ""))} />
);

/* ── ซื้อของแบบร้านลาบ (14 พ.ย. 2569 บอสหนึ่งเลือก ก + ตกหน้าตาตามภาพตัวอย่าง v9) ──
   ของทุกรายการเรียงในหมวด · กรอกจำนวน × ราคา บันทึกเองเมื่อออกจากช่อง (1 รายการ/สินค้า/วัน ที่ไม่อยู่ในบิล)
   แต่ละสินค้ามีค่าปกติ คชจ.ของ (for_loc) · ใช้เงิน…จ่าย (paid_from) · VAT — วันไหนต่างจากปกติแตะแก้แถวนั้น (สีเหลือง)
   ราคาว่าง = ใช้ราคาครั้งก่อน · ต่างจากครั้งก่อนเกิน 10% = เตือน */
/* หัวข้อ/หมวด มาจากฐานข้อมูล (inv_cat_groups · inv_categories.group_id/sort_order) — บอสแก้เองที่เมนูสินค้า (19 พ.ย.) */
const QLOC = [["main", "คลังกลาง"], ["ls", "ร้านลาบ"], ["ns", "ก๋วยเตี๋ยว"], ["factory", "โรงลูกชิ้น"], ["gbs", "ซัน"], ["gbk", "เกด"], ["home", "บ้าน"]];
/* ปุ่มเลือกกิจการ (15 ธ.ค. 2569 บอสหนึ่ง "ข") — ใช้ร่วมหน้ารายจ่าย/สต๊อก · จำในเครื่อง (localStorage "wh-biz") */
/* ?find=<รายการซื้อ> (19 ธ.ค. 2569 บอสหนึ่ง "แก้เลย"): มาจากปุ่ม "แก้" ในการ์ดยอดโอนหน้าร้าน → เปิดหมวด/แถวของรายการนั้น เลื่อนไปให้ แล้วไฮไลต์ */
const FIND_ID = (() => { try { const v = new URLSearchParams(window.location.search).get("find"); return /^[0-9a-f-]{36}$/i.test(v || "") ? v : null; } catch { return null; } })();
const BIZ_BUY = [["", "ทุกกิจการ"], ["ls", "ร้านลาบ"], ["factory", "โรงลูกชิ้น"], ["gbs", "ซัน"], ["gbk", "เกด"], ["ns", "ก๋วยเตี๋ยว"], ["home", "บ้าน"]];
const BIZ_STOCK = [["", "ทุกกิจการ"], ["main", "คลังกลาง"], ["ls", "ร้านลาบ"], ["factory", "โรงลูกชิ้น"], ["gbs", "ซัน"], ["gbk", "เกด"], ["ns", "ก๋วยเตี๋ยว"]];
function useBiz(list) {
  const ok = (v) => (list.some(([k]) => k === v) ? v : "");
  const [biz, setB] = useState(() => { try { return ok(localStorage.getItem("wh-biz") || ""); } catch { return ""; } });
  return [biz, (k) => { setB(k); try { localStorage.setItem("wh-biz", k); } catch { /* เครื่องไม่ให้จำ */ } }];
}
// 21 ธ.ค. 2569 บอสหนึ่ง "แก้เลย": ปุ่มกิจการ/ปุ่มเรียง เป็นแถบปุ่มต่อกัน (.segbar สีเขียวเข้ม) แทนแคปซูลม่วง · ค้นหา + เรียง แถวเดียว
const BizChips = ({ list, biz, setBiz }) => (
  <div className="segbar biz" role="group" aria-label="เลือกกิจการ">
    {list.map(([k, t]) => <button key={k || "all"} type="button" className={biz === k ? "on" : ""} aria-pressed={biz === k} onClick={() => setBiz(k)}>{t}</button>)}</div>);
const QPAY = [["pool", "กองกลาง"], ["drawer", "ลิ้นชักร้าน"], ["transfer", "โอน"], ["credit", "เงินเชื่อ"], [IC, "เอาจากร้านอื่น"]];
/* 19 ธ.ค. 2569 บอสหนึ่ง "ก" แก้เลย: สินค้าที่มีสต๊อกคลังกลาง → "เอาจากร้านอื่น" ไปทำที่หน้าสต๊อก (ย้ายจาก) แทน
   ยังเลือกได้กับของที่ไม่เก็บสต๊อก (ข้าวสวย ค่าข้าวพนักงาน ฯลฯ) · รายการเดิมที่เป็น ic อยู่แล้วยังแสดงตัวเลือกนี้ */
const stockItem = (data, id) => !!(id && data.stockById && data.stockById[id]);
const payOpts = (list, data, id, cur) => (stockItem(data, id) && cur !== IC ? list.filter(([k]) => k !== IC) : list);
const dTH = (d) => { const m = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."]; return `${+d.slice(8)} ${m[+d.slice(5, 7) - 1]}`; };
const entFor = (loc, paid, ent) => (paid === IC ? icGiver(loc, ent) : noEnt(paid) ? null : paid === "transfer" ? (isMe(trAcc(loc, ent)) ? null : trAcc(loc, ent)) : LOC_ENT[loc] || (isMe(ent) ? null : ent) || "LS");

/* ลบสินค้า (4 ธ.ค. 2569 บอสหนึ่ง "แก้เลย"): มีข้อมูลค้าง (ซื้อ/ย้าย/นับ/ตั้งขาย) → เตือนพร้อมวันที่ ไม่ลบ · ไม่มี → ยืนยันแล้วลบ
   ฐานข้อมูลตรวจซ้ำตอนลบจริง (inv_item_delete) · ใช้ทั้งเมนูสินค้า และโหมด "แก้รายการของในหมวดนี้" หน้าซื้อของ */
async function deleteItem(it, reload, setMsg) {
  try {
    const u = chk(await supabase.rpc("inv_item_usage", { p_item: it.id })) || [];
    if (u.length) {
      const kinds = [...new Set(u.map((r) => r.kind))];
      const lines = kinds.map((k) => {
        const dated = u.filter((r) => r.kind === k && r.d);
        if (!dated.length) return `• ${k}`;
        const shown = dated.slice(0, 10).map((r) => dmy(r.d) + (r.n > 1 ? ` (${r.n} รายการ)` : "")).join(", ");
        return `• ${k}: ${shown}${dated.length > 10 ? ` และอีก ${dated.length - 10} วัน` : ""}`;
      });
      window.alert(`ลบ "${it.name}" ไม่ได้ — ยังมีข้อมูลอยู่\n${lines.join("\n")}\n\nถ้าไม่ใช้แล้ว ให้เอาเครื่องหมายถูก "ใช้อยู่" ออกแทน (เมนูสินค้า)`);
      return false;
    }
    if (!window.confirm(`ลบ "${it.name}" ถาวร?`)) return false;
    chk(await supabase.rpc("inv_item_delete", { p_item: it.id }));
    setMsg(`ลบ "${it.name}" แล้ว`); await reload();
    return true;
  } catch (e) { window.alert(errText(e)); return false; }
}

function QuickBuy({ data, reload, setMsg, openForm, editP }) {
  const [draft, setDraft] = useState({}), [open, setOpen] = useState({}), [editCat, setEditCat] = useState(""), [q, setQ] = useState(""), [ex, setEx] = useState({});
  const [busy, setBusy] = useState({}), [err, setErr] = useState("");
  const [um, setUm] = useState({});
  // เรียงตามหมวด | แยกตามร้าน (29 พ.ย. 2569 บอสหนึ่ง เลือกแบบ ก) · จำไว้ในเครื่อง
  const [byVendor, setByVendor] = useState(() => { try { return localStorage.getItem("wh-buy-by-vendor") === "1"; } catch { return false; } });
  const setVendorMode = (on) => { setByVendor(on); try { localStorage.setItem("wh-buy-by-vendor", on ? "1" : "0"); } catch { /* ไม่เป็นไร */ } };   // item_id → true = กรอกเป็นหน่วยซื้อ (ลัง/แพ็ค/หิ้ว) · false = หน่วยเล็ก
  const items = data.items.filter((i) => i.is_active && !i.is_produced);
  const [biz, setBiz] = useBiz(BIZ_BUY);
  /* ยอดคงเหลือใต้ชื่อสินค้า (19 ธ.ค. 2569 บอสหนึ่ง "ข" แก้เลย) — inv_loc_stock ณ สิ้นวันที่เลือก
     ทุกกิจการ = ทุกที่ที่มีของ · เลือกร้าน = คลังกลาง + ร้านนั้น · ไม่ขึ้นกับหมวดค่าบริการ/ค่าใช้จ่ายบ้าน และของที่ไม่เคยมีสต๊อก */
  const stockQ = useMemo(() => { const by = {}; for (const s of data.locStock) (by[s.item_id] ||= {})[s.location] = A(s.qty); return by; }, [data.locStock]);
  const stockLine = (it) => {
    if (serviceCat(data, it.category) || homeOnlyCat(data, it.category)) return null;
    const q = stockQ[it.id] || {}, inMain = !!data.stockById[it.id];
    if (!inMain && !Object.keys(q).length) return null;
    const show = STOCK_COLS.filter(([k]) => (biz ? k === "main" || k === biz : true) && (q[k] || (k === "main" && inMain)));
    if (!show.some(([k]) => q[k])) return <span className="qstk"><span className="red">หมด</span></span>;
    return (<span className="qstk">เหลือ: {show.map(([k, n], i) => <Fragment key={k}>{i > 0 && " · "}{n} {q[k] ? <><span className={q[k] < 0 ? "red b" : ""}>{qv(it, q[k], packMode(it))}</span> {unitOf(it)}</> : <span className="red">หมด</span>}
      {data.gbClosed && k in data.gbClosed && !data.gbClosed[k] && <span className="red"> (ยังไม่ปิดยอด)</span>}</Fragment>)}</span>);
  };
  const today = {};   // item_id → รายการวันนี้
  for (const p of data.purchases) (today[p.item_id] = today[p.item_id] || []).push(p);
  const single = (id) => { const l = today[id] || []; return l.length === 1 && !l[0].bill_id ? l[0] : null; };
  const locked = (id) => { const l = today[id] || []; return l.length > 1 || (l.length === 1 && !!l[0].bill_id); };
  /* หน่วยซื้อ (28 พ.ย. 2569): สินค้าที่ตั้ง buy_unit + pack_qty กรอกเป็นลัง/แพ็ค/หิ้วได้ ระบบเก็บเป็นหน่วยเล็กเสมอ
     f = ตัวคูณของแถวนั้น (หน่วยซื้อ = pack_qty, หน่วยเล็ก = 1) · ค่าเริ่ม = หน่วยซื้อ เว้นแต่รายการวันนี้หารไม่ลงตัว */
  const hasPack = (it) => !!(it.buy_unit && A(it.pack_qty) > 1);
  const packMode = (it) => {
    if (!hasPack(it)) return false;
    if (um[it.id] !== undefined) return um[it.id];
    const p = single(it.id);
    return (!p || evenPack(it, p)) && it.show_pack !== false;   // ยังไม่เคยเลือก (null) = หน่วยซื้อ
  };
  const evenPack = (it, p) => Math.abs(A(p.qty) / A(it.pack_qty) - Math.round(A(p.qty) / A(it.pack_qty))) < 1e-9;
  /* แตะหน่วยข้างจำนวน (23 ธ.ค. 2569 บอสหนึ่ง ตามรูป 13:44): เปลี่ยนทั้งช่องกรอก ยอดเหลือ และประวัติของสินค้านั้น · จำใน show_pack */
  const flipUnit = (it) => {
    const k = !packMode(it);
    setUm((m) => ({ ...m, [it.id]: k })); setView(it, k);
    setDraft((x) => { const n = { ...x }; if (n[it.id]) { const { qty: _q, price: _p, amt: _a, am: _m, ...r } = n[it.id]; n[it.id] = r; } return n; });
    setMd((x) => { const n = { ...x }; for (const p of today[it.id] || []) delete n[p.id]; return n; });
  };
  const unitBtn = (it, u) => (hasPack(it) ? <button type="button" className="qu sw" title={`แตะเพื่อสลับ ${it.buy_unit}/${it.unit}`} onClick={() => flipUnit(it)}>{u}</button> : <span className="qu">{it.unit}</span>);
  const fac = (it) => (packMode(it) ? A(it.pack_qty) : 1);
  const unitOf = (it) => (packMode(it) ? it.buy_unit : it.unit);
  const n4 = (x) => Math.round(x * 10000) / 10000;
  // ค่าที่แสดง = ที่กำลังพิมพ์ ?? รายการวันนี้ ?? ค่าปกติของสินค้า (จำนวน/ราคา แปลงเป็นหน่วยที่กรอก)
  const val = (it) => {
    const p = single(it.id), d = draft[it.id] || {}, f = fac(it);
    const base = p ? { qty: String(n4(A(p.qty) / f)), price: p.unit_price == null ? "" : String(f > 1 ? r2(A(p.unit_price) * f) : n4(A(p.unit_price))), amt: String(p.amount ?? ""), am: Math.abs(A(p.qty) * A(p.unit_price) - A(p.amount)) > 0.005, loc: p.for_loc, paid: p.paid_from, ent: p.paid_from === "transfer" && !p.paid_entity ? meVal(p) : p.paid_entity, inv: p.has_tax_invoice, vendor: p.vendor_name || "", note: p.note || "" }
      : { qty: "", price: "", amt: "", am: false, loc: bizLoc(it), paid: it.def_paid_from || "pool", ent: LOC_ENT[bizLoc(it)] && it.def_paid_from === "transfer" ? undefined : it.def_paid_entity, inv: !!it.def_tax_invoice, vendor: it.def_vendor_name || "", note: "" };
    return { ...base, ...d };
  };
  const last = (id) => data.lastBy[id];
  // กิจการของแถว: ซื้อวันนี้แล้ว = คชจ.ของ ที่บันทึก · ยังไม่ซื้อ = ค่าปกติ (ค่าใช้จ่ายบ้าน = บ้าน)
  const defLocOf = (it) => (homeOnlyCat(data, it.category) ? "home" : it.def_for_loc || "main");
  const inBiz = (it) => { if (!biz) return true; const l = today[it.id] || []; return l.length ? l.some((p) => p.for_loc === biz) : defLocOf(it) === biz; };
  // เลือกกิจการอยู่ → แถวที่ยังไม่ซื้อ ตั้ง คชจ.ของ เป็นกิจการนั้นให้ (ค่าใช้จ่ายบ้านเป็นบ้านเสมอ)
  function bizLoc(it) { return biz && !homeOnlyCat(data, it.category) ? biz : it.def_for_loc || "main"; }
  const inP = (p) => !biz || p.for_loc === biz;
  // กรอกยอดรวมเอง (v.am) → ราคาต่อหน่วย = รวม ÷ จำนวน (27 พ.ย. 2569 เหมือนหน้าร้านลาบ)
  const priceOf = (it, v) => (v.am ? (A(v.amt) > 0 && A(v.qty) > 0 ? Math.round((A(v.amt) / A(v.qty)) * 10000) / 10000 : null)
    : v.price !== "" ? A(v.price) : last(it.id) ? (fac(it) > 1 ? r2 : n4)(A(last(it.id).unit_price) * fac(it)) : null);   // ต่อหน่วยซื้อปัดเป็นสตางค์ (กัน 35 → 34.9992 → รวม 349.99)
  const setD = (id, k, v) => setDraft((x) => ({ ...x, [id]: { ...x[id], [k]: v } }));
  /* สินค้าที่วันนี้ซื้อหลายรายการ (15 ธ.ค. 2569 บอสหนึ่ง เลือก ข "แก้เลย"): โชว์ทุกรายการในแถว บรรทัดละรายการ
     แก้จำนวน × ราคา ตรงบรรทัดได้ (ยอดรวม = จำนวน × ราคา) · ลบจำนวนออก = ลบรายการนั้น (ถามก่อน) · คชจ.ของ/ใช้เงิน/อื่นๆ แตะ "แก้อื่นๆ" ไปฟอร์มแก้
     รายการในบิล แก้ตรงนี้ไม่ได้ (แก้ในบิล) */
  const [md, setMd] = useState({});   // purchase id → { qty, price } ที่กำลังพิมพ์
  const lineFac = (it, p) => (packMode(it) && evenPack(it, p) ? A(it.pack_qty) : 1);
  const lineVal = (it, p) => { const f = lineFac(it, p), d = md[p.id] || {};
    return { f, qty: d.qty ?? String(n4(A(p.qty) / f)), price: d.price ?? (p.unit_price == null ? "" : String(f > 1 ? r2(A(p.unit_price) * f) : n4(A(p.unit_price)))) }; };
  const commitLine = async (it, p) => {
    if (!md[p.id]) return;
    const v = lineVal(it, p), qty = A(v.qty), price = A(v.price), drop = () => setMd((x) => { const n = { ...x }; delete n[p.id]; return n; });
    setBusy((b) => ({ ...b, [it.id]: true })); setErr("");
    try {
      if (!(qty > 0)) {
        if (!window.confirm(`ลบ "${it.name}" ${fmt(p.qty)} ${it.unit} (${LOC_NAME[p.for_loc]}) ${fmt(p.amount, 2)} บาท ?`)) { drop(); setBusy((b) => ({ ...b, [it.id]: false })); return; }
        chk(await supabase.from("inv_purchases").delete().eq("id", p.id));
      } else {
        if (!(price > 0)) throw new Error("ใส่ราคาก่อน");
        chk(await supabase.from("inv_purchases").update({ qty: n4(qty * v.f), unit_price: n4(price / v.f), amount: r2(qty * price), updated_at: new Date().toISOString() }).eq("id", p.id));
      }
      await reload(); drop();
    } catch (e) { setErr(`${it.name}: ${errText(e)}`); }
    setBusy((b) => ({ ...b, [it.id]: false }));
  };
  const multiLines = (it) => {
    const list = (today[it.id] || []).slice().sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")));
    const sum = list.reduce((t, p) => t + A(p.amount), 0);
    return (
      <div className="qml">
        {list.map((p) => { const v = lineVal(it, p), tot = A(v.qty) > 0 && A(v.price) > 0 ? r2(A(v.qty) * A(v.price)) : null, u = v.f > 1 ? it.buy_unit : it.unit;
          return (
            <div key={p.id} className="qline">
              <span className="qmeta">{LOC_NAME[p.for_loc]} · {paidTxt(p)}{p.bill_id ? " · ในบิล" : ""}
                {editP && <button type="button" className="link" onClick={() => editP(p)}>แก้อื่นๆ</button>}</span>
              {p.bill_id ? <span className="qm">{fmt(v.qty)} {unitBtn(it, u)} × {fmt(A(v.price), 2)} = <b>{fmt(p.amount, 2)}</b></span> :
                <span className="qm">
                  <input className="qx" inputMode="decimal" placeholder="—" aria-label={`จำนวน ${it.name} ${LOC_NAME[p.for_loc]}`} value={v.qty}
                    onChange={(e) => setMd((x) => ({ ...x, [p.id]: { ...x[p.id], qty: e.target.value.replace(/[^0-9.]/g, "") } }))} onBlur={() => commitLine(it, p)} />
                  {unitBtn(it, u)}×
                  <input className="qx" inputMode="decimal" placeholder="ราคา" aria-label={`ราคา ${it.name} ${LOC_NAME[p.for_loc]}`} value={v.price}
                    onChange={(e) => setMd((x) => ({ ...x, [p.id]: { ...x[p.id], price: e.target.value.replace(/[^0-9.]/g, "") } }))} onBlur={() => commitLine(it, p)} />=
                  <span className="qt b">{tot == null ? "—" : fmt(md[p.id] ? tot : A(p.amount), 2)}</span>
                </span>}
            </div>); })}
        <div className="qline qlsum muted small">รวม {list.length} รายการ <b>{fmt(sum, 2)}</b></div>
      </div>);
  };

  // บันทึกแถว (ออกจากช่อง/เปลี่ยนตัวเลือก) — จำนวนว่าง = ลบรายการวันนี้
  const commit = async (it, patch = {}) => {
    const v = { ...val(it), ...patch }, p = single(it.id);
    // ค่าบริการ (เช่น ค่าเก็บขยะ — 14 ธ.ค. 2569): ใส่แค่ยอดรวมได้ จำนวนเป็น 1 ให้เอง
    if (serviceCat(data, it.category) && v.am && A(v.amt) > 0 && !(A(v.qty) > 0)) v.qty = "1";
    const qty = A(v.qty), price = priceOf(it, v);
    if (v.am && A(v.amt) > 0 && !(qty > 0)) { setErr(`${it.name}: ใส่จำนวนก่อน แล้วระบบจะคิดราคาต่อหน่วยให้`); return; }
    if (!p && !(qty > 0)) { setDraft((x) => { const n = { ...x }; if (patch.loc || patch.paid || "ent" in patch || patch.inv !== undefined || patch.vendor !== undefined || patch.note !== undefined) n[it.id] = { ...n[it.id], ...patch }; else delete n[it.id]; return n; }); return; }
    if (qty > 0 && price == null) return;   // ยังไม่มีราคา — รอใส่ราคา (แถวสีส้ม)
    if (qty > 0 && icErr(v.loc, v.paid)) { setErr(`${it.name}: ${icErr(v.loc, v.paid)}`); return; }
    setBusy((b) => ({ ...b, [it.id]: true })); setErr("");
    if (hasPack(it)) setUm((m) => ({ ...m, [it.id]: packMode(it) }));   // คงหน่วยที่กรอกไว้หลังบันทึก
    try {
      if (!(qty > 0)) chk(await supabase.from("inv_purchases").delete().eq("id", p.id));
      else {
        const f = fac(it);   // เก็บเป็นหน่วยเล็กเสมอ: จำนวน × f · ราคา ÷ f · ยอดเงินเท่าเดิม
        const row = { qty: n4(qty * f), unit_price: n4(price / f), amount: v.am ? r2(A(v.amt)) : r2(qty * price), for_loc: v.loc, paid_from: v.paid,
          paid_entity: entFor(v.loc, v.paid, v.ent), personal_bank_id: pbankOf(v.paid, trAcc(v.loc, v.ent)), has_tax_invoice: v.paid === IC ? false : !!v.inv,
          vendor_name: v.paid === IC ? ENT_NAME[entFor(v.loc, v.paid, v.ent)] : (v.vendor || "").trim() || null, note: (v.note || "").trim() || null };
        if (p) chk(await supabase.from("inv_purchases").update({ ...row, updated_at: new Date().toISOString() }).eq("id", p.id));
        else chk(await supabase.from("inv_purchases").insert({ ...row, purchase_date: data.date, item_id: it.id }));
      }
      await reload();
      setDraft((x) => { const n = { ...x }; delete n[it.id]; return n; });
    } catch (e) { setErr(`${it.name}: ${errText(e)}`); }
    setBusy((b) => ({ ...b, [it.id]: false }));
  };
  // แก้ค่าปกติของสินค้า (โหมด "แก้รายการของ")
  const saveDef = async (it, k, v) => {
    try { chk(await supabase.from("inv_items").update({ [k]: v, updated_at: new Date().toISOString() }).eq("id", it.id)); await reload(); }
    catch (e) { setErr(`${it.name}: ${errText(e)}`); }
  };

  const qs = q.trim();
  const shown = (it) => (qs ? it.name.includes(qs) : inBiz(it));   // ค้นหา = หาทุกรายการ ไม่สนกิจการที่เลือก
  const liveGroups = data.groups.filter((g) => g.is_active);
  const groups = liveGroups.map((g) => [g.name, g.note || "", data.cats.filter((c) => c.group_id === g.id).map((c) => c.name)]).filter((g) => g[2].length);
  const grouped = new Set(groups.flatMap((g) => g[2]));
  const noGroup = (c) => !c.group_id || !data.groups.some((g) => g.id === c.group_id);   // หัวข้อที่ซ่อน = หมวดในนั้นซ่อนด้วย
  const otherCats = data.cats.filter((c) => noGroup(c) && !grouped.has(c.name) && items.some((i) => i.category === c.name)).map((c) => c.name);
  if (otherCats.length || items.some((i) => !i.category)) groups.push(["หมวดอื่น", "ยังไม่ได้อยู่ในหัวข้อ", [...otherCats, ...(items.some((i) => !i.category) ? [""] : [])]]);
  const diffs = items.filter((it) => { const p = single(it.id), l = last(it.id); return p && l && A(l.unit_price) > 0 && Math.abs(A(p.unit_price) - A(l.unit_price)) / A(l.unit_price) > 0.1; });
  /* แยกตามร้าน: ร้าน = "ซื้อร้าน" ของวันนี้ (ไม่มีก็ใช้ค่าปกติ) · ของที่ไม่มีร้านอยู่ท้าย · ยอดรวมร้าน = ของที่ซื้อวันนี้ทุกรายการที่ร้านตรงกัน (รวมในบิล) ไว้เทียบกับบิล */
  const NOVEND = "ไม่ระบุร้าน";
  const vendorGroups = (() => {
    if (!byVendor) return [];
    const m = new Map();
    for (const it of items) { if (!shown(it)) continue; const vn = (val(it).vendor || "").trim() || NOVEND; if (!m.has(vn)) m.set(vn, []); m.get(vn).push(it); }
    return [...m.entries()].sort(([a], [b]) => (a === NOVEND) - (b === NOVEND) || a.localeCompare(b, "th"))
      .map(([vn, list]) => [vn, list.sort((x, y) => (x.category || "").localeCompare(y.category || "", "th") || x.name.localeCompare(y.name, "th"))]);
  })();

  const findDone = useRef(false);
  const [flash, setFlash] = useState(null);
  useEffect(() => {
    if (!FIND_ID || findDone.current) return;
    const p = data.purchases.find((x) => x.id === FIND_ID); if (!p) return;
    const it = data.itemById[p.item_id]; if (!it) return;
    findDone.current = true;
    if (biz && p.for_loc !== biz) setBiz("");
    setQ("");
    if (byVendor) setOpen((o) => ({ ...o, ["v:" + ((val(it).vendor || "").trim() || NOVEND)]: true }));
    else setOpen((o) => ({ ...o, [it.category || ""]: true }));
    setEx((x) => ({ ...x, [it.id]: true }));
    setFlash(it.id);
    setTimeout(() => { document.getElementById("qi-" + it.id)?.scrollIntoView({ behavior: "smooth", block: "center" }); }, 120);
    setTimeout(() => setFlash(null), 4000);
    try { const u = new URL(window.location.href); u.searchParams.delete("find"); window.history.replaceState(window.history.state, "", u.toString()); } catch { /* ไม่เป็นไร */ }
  }, [data]);

  /* กลุ่มย่อยในหมวด ตาม "คชจ.ของ" ค่าปกติ (30 พ.ย. 2569 บอสหนึ่ง "แก้เลย" 19:56) — ร้านเดียว → กลุ่มร้านนั้น · คลังกลาง = ใช้หลายร้าน
     มีกลุ่มเดียวไม่ต้องมีหัวข้อ */
  const SUB_ORDER = ["ls", "ns", "factory", "gbs", "gbk", "home", "main"];
  const subGroups = (list) => {
    const m = {};
    for (const it of list) { const k = SUB_ORDER.includes(it.def_for_loc) ? it.def_for_loc : "main"; (m[k] = m[k] || []).push(it); }
    /* 3 ธ.ค. 2569 บอสหนึ่ง "แก้เลย": จัดทุกรายการตามร้านที่ซื้อ ร้านเดียวกันอยู่ติดกัน (ซื้อวันนี้แล้ว = ร้านที่บันทึก · ยังไม่ซื้อ = ร้านค่าปกติของสินค้า)
       เทียบชื่อโดยตัดคำว่า "ร้าน" หน้าชื่อและช่องว่าง (เจ๊เวิน = ร้านเจ๊เวิน) · เรียงร้านตามตัวอักษร ไม่ระบุร้านอยู่ท้าย · ในร้านเดียวกัน ที่ซื้อแล้วอยู่บน แล้วตามชื่อ
       ใช้ค่าที่บันทึกแล้ว (ไม่ใช่ที่กำลังพิมพ์) เพื่อไม่ให้แถวกระโดดตอนพิมพ์ */
    const vkey = (n) => (n || "").trim().replace(/^ร้าน\s*/, "").replace(/\s+/g, "");
    const vOf = (it) => { const l = today[it.id] || []; return vkey(l.length ? l[0].vendor_name : it.def_vendor_name); };
    const boughtOf = (it) => (today[it.id] || []).length > 0;
    const hoSort = (a, b) => (homeOnlyCat(data, a.category) && homeOnlyCat(data, b.category) ? (a.sort_order ?? 9999) - (b.sort_order ?? 9999) : 0);   // ค่าใช้จ่ายบ้าน: เรียงตามคนที่บอสกำหนด
    for (const k of Object.keys(m)) m[k].sort((a, b) => { const x = vOf(a) || "\uffff", y = vOf(b) || "\uffff";
      return hoSort(a, b) || x.localeCompare(y, "th") || (boughtOf(b) - boughtOf(a)) || a.name.localeCompare(b.name, "th"); });
    const ks = SUB_ORDER.filter((k) => m[k]);
    return ks.map((k) => [k, ks.length > 1 ? (k === "main" ? "ใช้หลายร้าน" : QLOC.find(([x]) => x === k)[1]) : null, m[k]]);
  };
  const renderRow = (it, showCat) => {
    const v = val(it), l = last(it.id), lock = locked(it.id), editing = editCat === (it.category || "");
    const price = priceOf(it, v), qty = A(v.qty), tot = v.am ? (A(v.amt) > 0 ? r2(A(v.amt)) : null) : qty > 0 && price != null ? r2(qty * price) : null;
    const f = fac(it), lp = l ? A(l.unit_price) * f : 0;
    const off = qty > 0 && lp > 0 && price != null && Math.abs(price - lp) / lp > 0.1;
    const pend = qty > 0 && price == null;
    const ho = homeOnlyCat(data, it.category);
    const defLoc = ho ? "home" : it.def_for_loc || "main", defPaid = it.def_paid_from || "pool";
    const chg = (a, b) => (!editing && a !== b ? " chg" : "");
    const defVend = it.def_vendor_name || "";
    const changed = !editing && (v.loc !== defLoc || v.paid !== defPaid || !!v.inv !== !!it.def_tax_invoice || (v.vendor || "").trim() !== defVend);   // วันนี้ต่างจากค่าปกติ → จุดเหลือง
    const showOpt = editing || !!ex[it.id];   // ค่าปกติซ่อนไว้ — แตะชื่อเพื่อกาง
    const stk = showOpt ? null : stockLine(it);   // กางแล้ว ยอดเหลืออยู่ใน ItemPeek
    const onSel = (k, x) => (editing ? saveDef(it, { loc: "def_for_loc", paid: "def_paid_from" }[k], x)
      : k === "loc" && v.paid === "transfer" && LOC_ENT[x] ? (setD(it.id, "loc", x), setD(it.id, "ent", undefined), commit(it, { loc: x, ent: undefined })) : (setD(it.id, k, x), commit(it, { [k]: x })));
    return (
      <div key={it.id} id={"qi-" + it.id} style={flash === it.id ? { background: "var(--warn, #FFF3C4)", transition: "background .4s" } : undefined} className={"qi" + (pend ? " pend" : "") + (busy[it.id] ? " busy" : "") + ((today[it.id] || []).length ? " has" : "") + (showOpt ? " open" : "")}>
        <div className={"qn" + (stk ? " stk" : "")} role="button" aria-expanded={showOpt} onClick={() => !editing && setEx((x) => ({ ...x, [it.id]: !x[it.id] }))}>
          {editing ? <input className="qrename" aria-label="ชื่อสินค้า" value={draft[it.id]?.nm ?? it.name}
              onClick={(e) => e.stopPropagation()} onChange={(e) => setD(it.id, "nm", e.target.value)}
              onBlur={(e) => { const x = e.target.value.trim(); const drop = () => setDraft((o) => { const n = { ...o }; if (n[it.id]) { const { nm, ...r } = n[it.id]; n[it.id] = r; } return n; });
                if (!x || x === it.name) return drop();
                if (data.items.some((i) => i.id !== it.id && i.name === x)) { setErr(`มีสินค้าชื่อ "${x}" แล้ว`); return drop(); }
                saveDef(it, "name", x).then(drop); }} />
            : <b>{ho && showCat !== true ? homeShort(it.name) : it.name}</b>}{editing && <button className="link red" style={{ float: "right", marginLeft: 8 }} disabled={!!busy[it.id]}
              onClick={async (e) => { e.stopPropagation(); setBusy((b) => ({ ...b, [it.id]: true })); await deleteItem(it, reload, setMsg); setBusy((b) => { const n = { ...b }; delete n[it.id]; return n; }); }}>ลบ</button>}{showCat === true && !editing && <span className="qcat">{it.category || "ไม่มีหมวด"}</span>}{changed && <span className="qdot" title="ต่างจากค่าปกติ">●</span>}
          {stk}
          <small>{l ? <>{l.start ? "ราคาตั้งต้น" : `เทียบ ${dTH(l.purchase_date)}`} · {fmt(lp, 2)}/{unitOf(it)}</> : "ยังไม่เคยซื้อ"}
            {hasPack(it) && (f > 1 && qty > 0
              ? <> · {fmt(qty)} {it.buy_unit} = {fmt(n4(qty * f))} {it.unit}{price != null ? ` (${fmt(price / f, 2)}/${it.unit})` : ""}</>
              : <> · 1 {it.buy_unit} = {fmt(it.pack_qty)} {it.unit}</>)}</small>
          {!editing && <span className="qmore">{showOpt ? "▴" : "⋯"}</span>}</div>
        {showOpt && !lock && <div className="qopt">
        <label className={"qv" + ((editing ? it.def_tax_invoice : v.inv) ? " on" : "")}>
          <input type="checkbox" disabled={lock || (editing ? defPaid : v.paid) === IC} checked={editing ? !!it.def_tax_invoice : !!v.inv}
            onChange={(e) => (editing ? saveDef(it, "def_tax_invoice", e.target.checked) : (setD(it.id, "inv", e.target.checked), commit(it, { inv: e.target.checked })))} />VAT</label>
        <div className="qo">
          <span className="qp"><span className="ql">ซื้อร้าน</span>
            <Suggest inputClassName={"qs qvend" + chg((v.vendor || "").trim(), defVend)} style={{ display: "inline-block" }} options={data.vendors || []} disabled={lock} placeholder="—"
              value={editing ? (draft[it.id]?.dv ?? defVend) : v.vendor || ""}
              onChange={(val) => setD(it.id, editing ? "dv" : "vendor", val)}
              onBlur={(e) => { const x = e.target.value.trim(); if (editing) { if (x !== defVend) saveDef(it, "def_vendor_name", x || null); setDraft((o) => { const n = { ...o }; delete n[it.id]; return n; }); }
                else if (draft[it.id] && draft[it.id].vendor !== undefined) commit(it, { vendor: x }); }} /></span>
          {!editing && <span className="qp qnote"><span className="ql">หมายเหตุ</span>
            <input className="qs qnoteinp" aria-label={`หมายเหตุ ${it.name}`} disabled={lock} placeholder="—" value={v.note || ""}
              onChange={(e) => setD(it.id, "note", e.target.value)}
              onBlur={(e) => { if (draft[it.id] && draft[it.id].note !== undefined) commit(it, { note: e.target.value.trim() }); }} /></span>}
          <span className="qp"><span className="ql">คชจ.ของ</span>
            <select className={"qs" + chg(ho ? "home" : v.loc, defLoc)} disabled={lock || ho} value={editing || ho ? defLoc : v.loc} onChange={(e) => onSel("loc", e.target.value)}>
              {(ho ? HOME_OPT : QLOC).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></span>
          <span className="qp"><span className="ql">ใช้เงิน</span>
            <select className={"qs" + chg(v.paid, defPaid)} disabled={lock} value={editing ? defPaid : v.paid} onChange={(e) => onSel("paid", e.target.value)}>
              {payOpts(QPAY, data, it.id, editing ? defPaid : v.paid).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>{(editing ? defPaid : v.paid) !== IC && <span className="ql">จ่าย</span>}
            {(editing ? defPaid : v.paid) === IC && <select className="qs" aria-label="เอาจากร้าน" disabled={lock}
                value={icGiver(editing ? defLoc : v.loc, editing ? it.def_paid_entity : v.ent)}
                onChange={(e) => (editing ? saveDef(it, "def_paid_entity", e.target.value) : (setD(it.id, "ent", e.target.value), commit(it, { ent: e.target.value })))}>
                {ENTS.filter(([k]) => k !== LOC_ENT[editing ? defLoc : v.loc]).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>}
            {!editing && v.paid === "transfer" && <select className={"qs" + (trAcc(v.loc, v.ent) !== (LOC_ENT[v.loc] ? trAcc(v.loc, null) : trAcc(v.loc, v.ent)) ? " chg" : "")} aria-label="โอนจากบัญชี" disabled={lock} value={trAcc(v.loc, v.ent)}
                onChange={(e) => { const x = e.target.value; if (!LOC_ENT[v.loc]) keepTr(x); setD(it.id, "ent", x); commit(it, { ent: x }); }}>
                {trAccs(trAcc(v.loc, v.ent)).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>}
            {!noEnt(editing ? defPaid : v.paid) && (editing ? defPaid : v.paid) !== IC && (editing || v.paid !== "transfer") && (editing ? defLoc : v.loc) === "main" &&
              <select className="qs" disabled={lock} value={(editing ? it.def_paid_entity : v.ent) || "LS"}
                onChange={(e) => (editing ? saveDef(it, "def_paid_entity", e.target.value) : (setD(it.id, "ent", e.target.value), commit(it, { ent: e.target.value })))}>
                {ENTS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>}</span>
        </div></div>}
        {showOpt && !editing && <ItemPeek it={it} data={data} q={stockQ[it.id]} pk={packMode(it)} />}
        {/* 16 ธ.ค. 2569: ช่องโหมดแก้ค่าปกติใส่ key — เดิม React ใช้ช่องกรอกซื้อ (จำนวน/ราคา/รวม) ตัวเดิมต่อ ค่าเก่าค้างในช่อง แตะออกแล้วบันทึกทับ */}
        {editing ? <div className="qm muted small">กำลังแก้ค่าปกติ · แตะชื่อเพื่อเปลี่ยนชื่อ · หน่วยเล็ก
            <input key={"eu-" + it.id} className="qpk" aria-label="หน่วยเล็ก" defaultValue={it.unit} onBlur={(e) => { const x = e.target.value.trim(); if (x && x !== it.unit) saveDef(it, "unit", x); }} />
            · ซื้อเป็น <input key={"eb-" + it.id} className="qpk" aria-label="หน่วยซื้อ" placeholder="ลัง/แพ็ค" defaultValue={it.buy_unit || ""}
              onBlur={(e) => { const x = e.target.value.trim() || null; if (x !== (it.buy_unit || null)) saveDef(it, "buy_unit", x); }} />
            ละ <input key={"ep-" + it.id} className="qpk" inputMode="decimal" aria-label="จำนวนต่อหน่วยซื้อ" placeholder="12" defaultValue={it.pack_qty ?? ""}
              onBlur={(e) => { const x = A(e.target.value) > 0 ? A(e.target.value) : null; if (x !== (it.pack_qty == null ? null : A(it.pack_qty))) saveDef(it, "pack_qty", x); }} /> {it.unit}</div> : lock ? (
          multiLines(it)) : (
          <div className="qm">
            <input className="qx" inputMode="decimal" placeholder="—" value={v.qty}
              onChange={(e) => setD(it.id, "qty", e.target.value.replace(/[^0-9.]/g, ""))} onBlur={() => draft[it.id] && commit(it)} />
            {unitBtn(it, unitOf(it))}×
            <input className={"qx" + (off ? " off" : "")} inputMode="decimal" placeholder={l ? fmt(lp, 2) : "ราคา"}
              value={v.am ? (price != null ? String(Math.round(price * 100) / 100) : "") : v.price}
              onChange={(e) => setDraft((x) => ({ ...x, [it.id]: { ...x[it.id], price: e.target.value.replace(/[^0-9.]/g, ""), am: false } }))} onBlur={() => draft[it.id] && commit(it)} />=
            <input className="qx qtot" inputMode="decimal" placeholder="รวม" aria-label={`ยอดรวม ${it.name}`}
              value={v.am ? v.amt : tot != null ? String(tot) : ""}
              onChange={(e) => setDraft((x) => ({ ...x, [it.id]: { ...x[it.id], amt: e.target.value.replace(/[^0-9.]/g, ""), am: true } }))} onBlur={() => draft[it.id] && commit(it)} />
          </div>)}
      </div>);
  };

  return (
    <div className="card">
      <div className="bar" style={{ alignItems: "center", flexWrap: "wrap" }}><BizChips list={BIZ_BUY} biz={biz} setBiz={setBiz} />
        <span className="muted small" style={{ marginLeft: "auto" }}>{data.purchases.filter(inP).length} รายการ</span></div>
      {biz && <p className="small muted" style={{ margin: "2px 0 6px" }}>แสดงเฉพาะของ{BIZ_BUY.find(([k]) => k === biz)[1]} · ลงรายการใหม่ คชจ.ของ เป็น{BIZ_BUY.find(([k]) => k === biz)[1]}ให้เอง · พิมพ์ค้นหา = หาทุกรายการ</p>}
      {diffs.length > 0 && <p className="qwarn">⚠ ราคาต่างจากครั้งก่อนเกิน 10% · <span className="nw">{diffs.length} รายการ</span></p>}
      <div className="qtools">
        {/* 19 ธ.ค. 2569 บอสหนึ่ง "แก้เลย": เอาปุ่ม คืนราคาครั้งก่อน · ล้างจำนวน · + ลงบิล ออก (บิลเก่ายังแก้/ใส่สินค้าได้ใน BillCard) */}
        <SearchBox placeholder="หาของ... พิมพ์ 2-3 ตัวอักษร" value={q} onChange={setQ} style={{ flex: "1 1 220px" }} />
        <div className="segbar" role="group" aria-label="การจัดเรียง">
          <button type="button" className={!byVendor ? "on" : ""} onClick={() => setVendorMode(false)}>ตามหมวด</button>
          <button type="button" className={byVendor ? "on" : ""} onClick={() => setVendorMode(true)}>ตามร้านที่ซื้อ</button>
        </div>
      </div>
      {err && <p className="red small">{err}</p>}
      {!items.length && <p className="muted">ยังไม่มีรายการของ — กด "+ เพิ่มของใหม่" ในหมวด หรือใช้ช่อง "ซื้อของใหม่ / ซื้อครั้งเดียว" ด้านล่าง</p>}
      {byVendor ? vendorGroups.map(([vn, list]) => {
        const key = "v:" + vn, isOpen = qs ? true : open[key] ?? false;
        const sum = vn === NOVEND ? 0 : data.purchases.filter((p) => inP(p) && (p.vendor_name || "").trim() === vn).reduce((t, p) => t + A(p.amount), 0);
        return (
          <div key={key} className={"qc" + (isOpen ? " open" : "")}>
            <div className="qh" onClick={() => setOpen((o) => ({ ...o, [key]: !isOpen }))}>
              <span className="qa">{isOpen ? "▾" : "▸"}</span><span className="qct">{vn}</span>
              <span className="muted small">{list.length} รายการ</span><span className="qsum">{sum ? fmt(sum, 2) : "—"}</span></div>
            {isOpen && <div className="qr">{list.map((it) => renderRow(it, true))}</div>}
          </div>);
      }) : <>
      {groups.filter(([, , cats]) => !(qs || biz) || cats.some((c) => items.some((i) => (i.category || "") === c && shown(i)))).map(([g, sub, cats]) => (
        <div key={g}>
          <div className="qg">{g}{sub && <small>{sub}</small>}</div>
          {cats.map((c) => {
            const list = items.filter((i) => (i.category || "") === c && shown(i));
            if ((qs || biz) && !list.length) return null;
            const sum = data.purchases.filter((p) => inP(p) && (data.itemById[p.item_id]?.category || "") === c).reduce((t, p) => t + A(p.amount), 0);
            const isOpen = qs ? true : open[c] ?? false;
            return (
              <div key={c || "-"} className={"qc" + (isOpen ? " open" : "")}>
                <div className="qh" onClick={() => setOpen((o) => ({ ...o, [c]: !isOpen }))}>
                  <span className="qa">{isOpen ? "▾" : "▸"}</span><span className="qct">{c || "ไม่มีหมวด"}</span>
                  <span className="muted small">{list.length} รายการ</span><span className="qsum">{sum ? fmt(sum, 2) : "—"}</span></div>
                {isOpen && <div className="qr">
                  {editCat === c && <p className="warn small">แก้ค่าปกติของหมวดนี้: แก้ชื่อ / เลือก คชจ.ของ / ใช้เงิน / VAT ที่ใช้บ่อย — บันทึกทันที <button className="link" onClick={() => setEditCat(null)}>เสร็จ</button></p>}
                  {subGroups(list).map(([k, t, l]) => <Fragment key={k}>{t && <div className="qsub">{t}<span className="muted small"> {l.length}</span></div>}{l.map((it) => renderRow(it))}</Fragment>)}
                  <div className="qadd"><button className="link" onClick={() => openForm(c)}>+ เพิ่มของใหม่<span className="lg">ในหมวดนี้</span></button>
                    <button className="link" onClick={() => setEditCat(editCat === c ? null : c)}>{editCat === c ? "เสร็จ" : <>แก้รายการของ<span className="lg">ในหมวดนี้</span></>}</button></div>
                </div>}
              </div>);
          })}
        </div>))}
      </>}
    </div>
  );
}

/* ── ยอดซื้อวันนี้ แยกตาม คชจ.ของ × ใช้เงิน ── */
function BuySummary({ data }) {
  if (!data.purchases.length) return null;
  const by = {}, cols = QPAY.map(([k]) => k);
  for (const p of data.purchases) { const r = (by[p.for_loc] = by[p.for_loc] || {}); r[p.paid_from] = r2((r[p.paid_from] || 0) + A(p.amount)); }
  let all = 0;
  return (
    <div className="card"><h2>ยอดซื้อวันนี้ แยกตาม คชจ.ของ</h2>
      <div className="scroll"><table className="grid">
        <thead><tr><th>คชจ.ของ</th>{QPAY.map(([k, t]) => <th key={k}>{t}</th>)}<th>รวม</th></tr></thead>
        <tbody>{QLOC.filter(([k]) => by[k]).map(([k, t]) => { const s = cols.reduce((a, c) => a + (by[k][c] || 0), 0); all += s;
          return <tr key={k}><td>{t}</td>{cols.map((c) => <td key={c} className="r">{by[k][c] ? fmt(by[k][c], 2) : "—"}</td>)}<td className="r b">{fmt(s, 2)}</td></tr>; })}</tbody>
        <tfoot><tr><td>รวม</td>{cols.map((c) => <td key={c}></td>)}<td className="r">{fmt(all, 2)}</td></tr></tfoot>
      </table></div>
      <p className="small muted">คชจ.ของคลังกลาง = เข้าสต๊อกก่อน ร้านกดเบิกทีหลัง · ของร้านไหน = เป็นต้นทุนร้านนั้นทันที</p>
    </div>);
}

/* ── เมนูซื้อของ ── */
const EMPTY = { id: null, name: "", cat: "", unit: "", tier2: false, qty: "", price: "", total: "", last: "total",
  forLoc: "main", paidFrom: "pool", paidEnt: "", inv: false, vatEnt: "", vendor: "", note: "", paidNow: "", nowFrom: "pool", nowEnt: "LS", billId: null, origAmt: 0,
  inner: "", pack: "", byPack: true };   // หน่วยซื้อ (28 พ.ย.): สินค้าใหม่ หน่วย = ที่ซื้อมา (แพ็ค) · inner/pack = ข้างในมีกี่อะไร (12 ขวด) · byPack = กรอกเป็นหน่วยซื้อ
const billLeft = (data, b) => r2(A(b.amount) - (data.billSum[b.id] || 0));
const dm = (d) => `${d.slice(8)}/${d.slice(5, 7)}`;
const dmy = (d) => `${d.slice(8)}/${d.slice(5, 7)}/${(Number(d.slice(0, 4)) + 543) % 100}`;   // 03/12/69

function BuyTab({ data, reload, setMsg, billId, setBillId, setDate }) {
  const [f, setF] = useState(EMPTY), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const [formOpen, setFormOpen] = useState(false), [billReq, setBillReq] = useState(0);
  const formRef = React.useRef(null);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const showForm = () => { setFormOpen(true); setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); };
  const openForm = (cat) => { setErr(""); setF({ ...EMPTY, cat: cat || "" }); showForm(); };
  // เลือกบิลที่จะใส่สินค้า → ใส่ร้านที่ซื้อ/จ่ายจาก/ใบกำกับ ตามบิลให้
  useEffect(() => {
    const b = billId && data.bills.find((x) => x.id === billId);
    if (b) { setF({ ...EMPTY, billId, vendor: b.vendor_name || "", paidFrom: b.paid_from, paidEnt: b.paid_entity || "LS", inv: b.has_tax_invoice, vatEnt: b.vat_entity || "" }); showForm(); }
  }, [billId]);
  const bill = f.billId ? data.bills.find((x) => x.id === f.billId) : null;
  const left = bill ? r2(billLeft(data, bill) + A(f.origAmt)) : 0;   // แก้รายการเดิมในบิล = คืนยอดเดิมก่อน
  const startBill = (b) => { setErr(""); setBillId(b.id); if (b.bill_date !== data.date) setDate(b.bill_date); showForm(); };
  const endBill = () => { setBillId(null); setF(EMPTY); };
  const known = data.items.find((i) => i.name === f.name.trim());
  // พิมพ์ชื่อสินค้าที่มีอยู่ → ใส่หมวด/หน่วยให้
  const onName = (v) => {
    const it = data.items.find((i) => i.name === v.trim());
    setF((x) => ({ ...x, name: v, ...(it ? { cat: it.category || "", unit: it.unit || "", tier2: it.tier === 2, byPack: true } : {}) }));
  };
  // หน่วยซื้อ: สินค้าเดิมใช้ค่าที่ตั้งไว้ · สินค้าใหม่ใช้ช่องในฟอร์ม · เก็บลงคลังเป็นหน่วยเล็กเสมอ
  const n4 = (x) => Math.round(x * 10000) / 10000;
  // สินค้าใหม่: ช่องหน่วย = หน่วยที่ซื้อมา (แพ็ค) · ใส่ "ข้างในมี 12 ขวด" → สินค้าเก็บเป็นขวด หน่วยซื้อ = แพ็ค
  const inner = f.inner.trim(), sameU = !known && !!inner && inner === f.unit.trim();
  const pkUnit = known ? known.buy_unit || "" : inner ? f.unit.trim() : "", pkQty = known ? A(known.pack_qty) : A(f.pack);
  const packOK = !!pkUnit && pkQty > 1 && !sameU, usePack = packOK && f.byPack, fct = usePack ? pkQty : 1;
  const unitTxt = (known ? known.unit : packOK ? inner : f.unit.trim()) || "หน่วย", inUnit = usePack ? pkUnit : unitTxt;
  // ใส่ราคาต่อหน่วยหรือราคารวมก็ได้ อีกช่องคำนวณให้ (จำนวน/ราคา เป็นหน่วยที่กรอก)
  const qty = A(f.qty);
  const total = f.last === "price" ? r2(qty * A(f.price)) : A(f.total);
  const price = f.last === "price" ? A(f.price) : qty ? r2(A(f.total) / qty) : 0;
  const baseQty = n4(qty * fct), basePrice = f.last === "price" ? n4(A(f.price) / fct) : baseQty ? n4(A(f.total) / baseQty) : 0;
  const vat = f.inv ? r2(total * 7 / 107) : 0;
  const hoF = homeOnlyCat(data, known ? known.category : f.cat);
  useEffect(() => { if (hoF && f.forLoc !== "home") setF((x) => ({ ...x, forLoc: "home" })); }, [hoF, f.forLoc]);
  const forEnt = LOC_ENT[f.forLoc];
  const giverF = f.paidFrom === IC ? icGiver(f.forLoc, f.paidEnt) : null;   // เอาจากร้านอื่น: ร้านที่ให้ของ

  const save = async () => {
    setErr("");
    const name = f.name.trim();
    if (!name) return setErr("ใส่ชื่อรายการ");
    if (!(qty > 0)) return setErr("ใส่จำนวน");
    if (!(total >= 0)) return setErr("ใส่ราคา");
    if (!known && !f.cat) return setErr("สินค้าใหม่ ต้องเลือกหมวด");
    if (!known && !f.unit.trim()) return setErr("สินค้าใหม่ ต้องใส่หน่วย");
    if (!known && sameU) return setErr("ข้างในต้องเป็นหน่วยเล็กกว่า เช่น แพ็ค มี 12 ขวด (ไม่ใช่ แพ็ค มี 12 แพ็ค)");
    if (!known && (inner || f.pack) && !packOK) return setErr("ข้างในมีกี่ชิ้น: ใส่ทั้งจำนวน (มากกว่า 1) และหน่วย เช่น 12 ขวด — หรือเว้นว่างทั้งสองช่อง");
    if (bill && total > left + 0.004) return setErr(`เกินยอดบิล — บิลนี้เหลือให้ใส่อีก ${fmt(left, 2)} บาท`);
    setBusy(true);
    try {
      let itemId = known?.id;
      if (!itemId) {
        itemId = chk(await supabase.from("inv_items").insert({ name, unit: packOK ? inner : f.unit.trim(), category: f.cat, tier: f.tier2 ? 2 : 1,
          buy_unit: packOK ? pkUnit : null, pack_qty: packOK ? pkQty : null,
          /* 6 ธ.ค. 2569 บอสหนึ่ง "แก้เลย": จำค่าที่เลือกตอนซื้อครั้งแรกเป็นค่าปกติของสินค้า (คชจ.ของ / จ่ายจาก / ร้านที่ซื้อ)
             เดิมไม่ใส่ → def_for_loc = main ของไปอยู่กลุ่ม "ใช้หลายร้าน" */
          def_for_loc: f.forLoc || "main",
          ...(f.paidFrom && f.paidFrom !== IC ? { def_paid_from: f.paidFrom, def_paid_entity: noEnt(f.paidFrom) || isMe(f.paidEnt) ? null : (f.paidEnt || null), def_vendor_name: f.vendor.trim() || null } : {}) })
          .select("id").single()).id;
      }
      const moveTo = f.id && !f.billId && f.date && /^\d{4}-\d{2}-\d{2}$/.test(f.date) ? f.date : null;   // แก้วันที่ซื้อ (เฉพาะรายการเดี่ยวที่ไม่อยู่ในบิล)
      if (icErr(f.forLoc, f.paidFrom)) throw new Error(icErr(f.forLoc, f.paidFrom));
      const isIc = f.paidFrom === IC;
      const row = { purchase_date: moveTo || (bill ? bill.bill_date : data.date), item_id: itemId, qty: baseQty, unit_price: basePrice, amount: total, has_tax_invoice: isIc ? false : f.inv, vat_entity: !isIc && f.inv && f.vatEnt ? f.vatEnt : null,
        for_loc: f.forLoc, paid_from: f.paidFrom, paid_entity: isIc ? giverF : noEnt(f.paidFrom) ? null : f.paidFrom === "transfer" ? (isMe(trAcc(f.forLoc, f.paidEnt)) ? null : trAcc(f.forLoc, f.paidEnt)) : (f.paidEnt && !isMe(f.paidEnt) ? f.paidEnt : LOC_ENT[f.forLoc] || "LS"),
        personal_bank_id: isIc ? null : pbankOf(f.paidFrom, trAcc(f.forLoc, f.paidEnt)),
        vendor_name: isIc ? ENT_NAME[giverF] : f.vendor.trim() || null, note: f.note.trim() || null, bill_id: f.billId || null };
      const now = f.paidFrom === "credit" && !f.id && !bill ? A(f.paidNow) : 0;
      if (now > total) throw new Error("จ่ายไปแล้วมากกว่ายอดซื้อ");
      if (f.id) chk(await supabase.from("inv_purchases").update(row).eq("id", f.id));
      else {
        const id = chk(await supabase.from("inv_purchases").insert(row).select("id").single()).id;
        // ซื้อเชื่อแต่จ่ายบางส่วนตอนซื้อ → บันทึกการจ่ายวันเดียวกัน
        if (now > 0) chk(await supabase.from("inv_purchase_payments").insert({ purchase_id: id, pay_date: data.date, amount: now,
          paid_from: f.nowFrom, paid_entity: f.nowFrom === "pool" ? null : f.nowEnt, note: "จ่ายตอนซื้อ" }));
      }
      const done = bill && r2(left - total) <= 0.004;
      setMsg(done ? "บิลครบยอดแล้ว" : f.id ? (moveTo && moveTo !== data.date ? `ย้ายไปวันที่ ${moveTo.slice(8)}/${moveTo.slice(5, 7)} แล้ว` : "แก้รายการแล้ว") : "บันทึกแล้ว");
      if (done) { setBillId(null); setF(EMPTY); }
      else setF({ ...EMPTY, cat: f.cat, forLoc: f.forLoc, paidFrom: f.paidFrom, paidEnt: f.paidEnt, vendor: f.vendor, inv: bill ? f.inv : false, vatEnt: bill ? f.vatEnt : "",
        nowFrom: f.nowFrom, nowEnt: f.nowEnt, billId: f.billId });
      await reload();
    } catch (e) { setErr(errText(e)); }
    setBusy(false);
  };
  const edit = (p) => {
    const it = data.itemById[p.item_id] || {};
    setF({ id: p.id, date: p.purchase_date, name: it.name || "", cat: it.category || "", unit: it.unit || "", tier2: it.tier === 2, qty: String(p.qty),
      price: String(p.unit_price ?? ""), total: String(p.amount), last: "total", forLoc: p.for_loc, paidFrom: p.paid_from,
      paidEnt: p.paid_entity || (p.paid_from === "transfer" ? meVal(p) : "LS"), inv: p.has_tax_invoice, vatEnt: p.vat_entity || "", vendor: p.vendor_name || "", note: p.note || "", paidNow: "", nowFrom: "pool", nowEnt: "LS",
      billId: p.bill_id || null, origAmt: p.bill_id ? A(p.amount) : 0, inner: "", pack: "", byPack: false });   // แก้รายการเดิม = กรอกเป็นหน่วยเล็ก
    showForm();
  };
  const del = async (p) => {
    const it = data.itemById[p.item_id];
    if (!window.confirm(`ลบ "${it?.name}" ${fmt(p.qty)} ${it?.unit || ""} ${fmt(p.amount, 2)} บาท ?`)) return;
    try { chk(await supabase.from("inv_purchases").delete().eq("id", p.id)); setMsg("ลบแล้ว"); await reload(); }
    catch (e) { window.alert(errText(e)); }
  };

  const [sortBy, setSortBy] = useState(() => { try { return localStorage.getItem("wh-buy-sort") || "cat"; } catch (e) { return "cat"; } });
  const pickSort = (v) => { setSortBy(v); try { localStorage.setItem("wh-buy-sort", v); } catch (e) { /* ไม่เป็นไร */ } };
  const catIdx = Object.fromEntries(data.allCats.map((c, i) => [c.name, i]));
  const locIdx = Object.fromEntries(LOCS.map(([k], i) => [k, i]));
  const nm = (p) => (data.itemById[p.item_id]?.name || "");
  const byName = (x, y) => nm(x).localeCompare(nm(y), "th") || x.created_at.localeCompare(y.created_at);
  const byTime = (x, y) => x.created_at.localeCompare(y.created_at);
  const SORTS = {
    cat: (x, y) => (catIdx[data.itemById[x.item_id]?.category] ?? 999) - (catIdx[data.itemById[y.item_id]?.category] ?? 999) || byName(x, y),
    time: byTime,
    name: byName,
    vendor: (x, y) => (!x.vendor_name - !y.vendor_name) || (x.vendor_name || "").localeCompare(y.vendor_name || "", "th") || byName(x, y),
    loc: (x, y) => (locIdx[x.for_loc] ?? 99) - (locIdx[y.for_loc] ?? 99) || byName(x, y),
    amount: (x, y) => A(y.amount) - A(x.amount) || byName(x, y),
    qty: (x, y) => A(y.qty) - A(x.qty) || byName(x, y),
  };
  const rows = [...data.purchases].sort(SORTS[sortBy] || SORTS.cat);
  const sum = rows.reduce((t, p) => t + A(p.amount), 0), sumVat = rows.reduce((t, p) => t + A(p.vat_amount), 0);
  return (
    <>
      <BillCard data={data} reload={reload} setMsg={setMsg} startBill={startBill} activeId={f.billId} newReq={billReq} />
      <QuickBuy data={data} reload={reload} setMsg={setMsg} openForm={openForm} editP={edit} />
      <div ref={formRef} className="card" style={bill ? { outline: "2px solid var(--accent, #2563eb)" } : null}>
        {!(formOpen || f.id || bill) ? (
          <button className="link" style={{ padding: 0, fontWeight: 600 }} onClick={() => openForm("")}>▸ ซื้อของใหม่ / ซื้อครั้งเดียว <span className="muted small">(กรอกทีละรายการ)</span></button>
        ) : <>
        <div className="bar"><h2 style={{ margin: 0 }}>{f.id ? "แก้รายการซื้อ" : bill ? "ใส่สินค้าในบิล" : "ซื้อของใหม่ / ซื้อครั้งเดียว"}</h2>
          {!f.id && !bill && <button className="link" style={{ marginLeft: "auto" }} onClick={() => { setFormOpen(false); setF(EMPTY); }}>ปิด</button>}</div>
        {bill && <p className="warn small">บิล {dm(bill.bill_date)}{bill.vendor_name ? " · " + bill.vendor_name : ""} ยอด <b>{fmt(bill.amount, 2)}</b> บาท
          · เหลือให้ใส่อีก <b>{fmt(left, 2)}</b> บาท{total ? <> → หลังบันทึกเหลือ <b>{fmt(r2(left - total), 2)}</b></> : null}
          <button className="link" onClick={endBill}>เลิกใส่บิลนี้</button></p>}
        <div className="row">
          {/* บอสหนึ่ง 13 พ.ย.: หมวดมาก่อนรายการ · เลือกหมวดแล้ว รายชื่อสินค้าที่เด้งขึ้นจะเหลือเฉพาะหมวดนั้น */}
          <label style={{ flex: "1 1 230px" }}>หมวด
            <select value={f.cat} disabled={!!known} onChange={(e) => set("cat", e.target.value)} style={{ width: "100%" }}>
              <option value="">— เลือกหมวด —</option>
              {data.cats.map((c) => <option key={c.name}>{c.name}</option>)}
              {f.cat && !data.cats.some((c) => c.name === f.cat) && <option>{f.cat}</option>}
            </select>
          </label>
          <label style={{ flex: "1 1 220px" }}>รายการ
            <Suggest options={data.items.filter((i) => i.is_active && (!f.cat || known || i.category === f.cat)).map((i) => i.name)} value={f.name} onChange={onName} placeholder="พิมพ์ชื่อ (ชื่อใหม่ = เพิ่มสินค้าใหม่)" />
          </label>
          <label>{known ? "หน่วย" : "หน่วยที่ซื้อมา"}<input value={f.unit} disabled={!!known} onChange={(e) => set("unit", e.target.value)} style={{ width: "6em" }} /></label>
        </div>
        {f.name.trim() && !known && <p className="warn small">สินค้าใหม่ — จะเพิ่มเข้ารายการสินค้าตอนบันทึก
          <label className="chk" style={{ margin: "6px 0 0" }}><input type="checkbox" checked={f.tier2} onChange={(e) => set("tier2", e.target.checked)} /> นับสิ้นเดือน (ของเล็ก ไม่ต้องเบิกทุกครั้ง)</label>
          <span style={{ display: "block", margin: "10px 0 2px", fontWeight: 600 }}>ร้านเบิกเป็นชิ้นย่อยไหม? <span className="small muted" style={{ fontWeight: 400 }}>(เช่น ซื้อเป็นแพ็ค แต่ร้านเบิกเป็นขวด · ถ้าไม่ใช่ เว้นว่างไว้)</span></span>
          <span className="row" style={{ margin: 0, alignItems: "center", gap: 6 }}>ข้างใน 1 <b>{f.unit.trim() || "(ใส่หน่วยที่ซื้อมาด้านบน)"}</b> มี
            <Num value={f.pack} onChange={(v) => set("pack", v)} ph="เช่น 12" w="5em" />
            <input value={f.inner} placeholder="เช่น ขวด" aria-label="หน่วยข้างใน" onChange={(e) => set("inner", e.target.value)} style={{ width: "6em" }} /></span>
          {sameU && <span className="red small" style={{ display: "block", marginTop: 4 }}>ข้างในต้องเป็นหน่วยเล็กกว่า เช่น แพ็ค มี 12 ขวด</span>}
          {packOK && <span className="small" style={{ display: "block", marginTop: 4 }}>✓ ในคลังจะนับเป็น <b>{inner}</b> · ร้านเบิกเป็น{inner}</span>}</p>}
        {packOK && <div className="row" style={{ alignItems: "center", gap: 6 }}>กรอกเป็น
          <button type="button" className={usePack ? "sm" : "ghost sm"} onClick={() => set("byPack", true)}>{pkUnit}</button>
          <button type="button" className={usePack ? "ghost sm" : "sm"} onClick={() => set("byPack", false)}>{unitTxt}</button>
          <span className="small muted">1 {pkUnit} = {fmt(pkQty)} {unitTxt}</span></div>}
        <div className="row">
          <label>จำนวน ({inUnit})<Num value={f.qty} onChange={(v) => set("qty", v)} w="6em" /></label>
          <label>ราคา/{inUnit}<Num value={f.last === "price" ? f.price : price ? String(price) : ""} onChange={(v) => setF((x) => ({ ...x, price: v, last: "price" }))} /></label>
          <label>ราคารวม<Num value={f.last === "total" ? f.total : total ? String(total) : ""} onChange={(v) => setF((x) => ({ ...x, total: v, last: "total" }))} /></label>
        </div>
        <div className="row">
          <label>สำหรับ
            <select value={hoF ? "home" : f.forLoc} disabled={hoF} onChange={(e) => set("forLoc", e.target.value)}>{(hoF ? HOME_OPT : LOCS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </label>
          <label>จ่ายจาก
            <select value={f.paidFrom} disabled={!!bill} onChange={(e) => set("paidFrom", e.target.value)}>{payOpts(PAID, data, known?.id, f.paidFrom).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </label>
          {f.paidFrom === "transfer" && <label>จากบัญชี
            <select value={trAcc(f.forLoc, f.paidEnt)} disabled={!!bill} onChange={(e) => set("paidEnt", e.target.value)}>{trAccs(trAcc(f.forLoc, f.paidEnt)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </label>}
          {!noEnt(f.paidFrom) && f.paidFrom !== IC && f.paidFrom !== "transfer" && <label>ของร้าน
            <select value={f.paidEnt && !isMe(f.paidEnt) ? f.paidEnt : LOC_ENT[f.forLoc] || "LS"} disabled={!!bill} onChange={(e) => set("paidEnt", e.target.value)}>{ENTS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </label>}
          {f.paidFrom === IC && <label>เอาจากร้าน
            <select value={giverF} onChange={(e) => set("paidEnt", e.target.value)}>{ENTS.filter(([k]) => k !== LOC_ENT[f.forLoc]).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </label>}
          {f.paidFrom !== IC && <label className="chk" style={{ paddingBottom: 12 }}><input type="checkbox" checked={f.inv} disabled={!!bill} onChange={(e) => set("inv", e.target.checked)} /> มีใบกำกับภาษี</label>}
          {f.inv && f.paidFrom !== IC && <label>ใบกำกับในนาม<select value={f.vatEnt} disabled={!!bill} onChange={(e) => set("vatEnt", e.target.value)}>
            {VAT_ENTS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
        </div>
        {f.paidFrom === "credit" && !f.id && !bill && <div className="row">
          <label>จ่ายไปแล้วตอนซื้อ (บาท)<Num value={f.paidNow} onChange={(v) => set("paidNow", v)} ph="0 = ยังไม่จ่าย" w="8em" /></label>
          {A(f.paidNow) > 0 && <label>จ่ายจาก<select value={f.nowFrom} onChange={(e) => set("nowFrom", e.target.value)}>{PAY_FROM.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
          {A(f.paidNow) > 0 && f.nowFrom !== "pool" && <label>ของร้าน<select value={f.nowEnt} onChange={(e) => set("nowEnt", e.target.value)}>{ENTS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
        </div>}
        {f.paidFrom === IC && (LOC_ENT[f.forLoc]
          ? <p className="small muted">{LOC_NAME[f.forLoc]}เอาของจาก{ENT_NAME[giverF]} (ใส่ราคาทุน): {LOC_NAME[f.forLoc]}ลงต้นทุนและตั้งหนี้ค้างจ่าย · {ENT_NAME[giverF]}ลดต้นทุนและตั้งลูกหนี้ · ไม่มีใบกำกับ · จ่ายคืนที่เมนู "หนี้ระหว่างร้าน"</p>
          : <p className="red small">"{IC_NAME}" ต้องเลือก "สำหรับ" เป็นร้าน (ไม่ใช่คลังกลาง/บ้าน)</p>)}
        {f.paidFrom === "credit" && <p className="small muted">ซื้อเชื่อ: ยอดที่ยังไม่จ่ายขึ้นใน "หนี้ค่าของค้างจ่าย" ด้านล่าง กดจ่ายเมื่อจ่ายจริง{total && !f.id ? <> · ค้าง <b>{fmt(r2(total - A(f.paidNow)), 2)}</b> บาท</> : null}</p>}
        <div className="row">
          {f.paidFrom !== IC && <label style={{ flex: "1 1 160px" }}>ร้านที่ซื้อ<Suggest options={data.vendors || []} value={f.vendor} disabled={!!bill} onChange={(v) => set("vendor", v)} style={{ width: "100%" }} /></label>}
          {f.id && !f.billId && <label>วันที่ซื้อ<input type="date" value={f.date || data.date} onChange={(e) => e.target.value && set("date", e.target.value)} /></label>}
          <label style={{ flex: "1 1 160px" }}>หมายเหตุ<input value={f.note} onChange={(e) => set("note", e.target.value)} style={{ width: "100%" }} /></label>
        </div>
        <p className="small muted">
          {total ? <>รวม <b>{fmt(total, 2)}</b> บาท{vat ? <> · VAT ซื้อ {fmt(vat, 2)}</> : null} · </> : null}
          {usePack && qty > 0 ? <>เข้าคลัง <b>{fmt(baseQty)} {unitTxt}</b>{basePrice ? ` (${fmt(basePrice, 2)}/${unitTxt})` : ""} · </> : null}
          {f.forLoc === "main" ? "เข้าสต๊อกคลังกลาง แล้วร้านกดเบิก" : f.forLoc === "home" ? "เป็นรายจ่ายบ้าน (ไม่ลงบัญชีร้านไหน · ถ้าจ่ายจากเงินร้าน = ถอนจากร้านนั้น)" : `เป็นต้นทุนของ${LOC_NAME[f.forLoc]}ทันที`}
        </p>
        {err && <p className="red">{err}</p>}
        <div className="row">
          <button disabled={busy} onClick={save}>{busy ? "กำลังบันทึก…" : f.id ? "บันทึกที่แก้" : "บันทึก"}</button>
          {f.id && <button className="ghost" onClick={endBill}>ยกเลิกแก้</button>}
        </div>
        </>}
      </div>

      <div className="card">
        <div className="bar" style={{ margin: 0, flexWrap: "wrap" }}><h2 style={{ margin: 0 }}>ของที่ซื้อวันนี้ ({rows.length} รายการ)</h2>
          <label className="small" style={{ marginLeft: "auto" }}>เรียงตาม{" "}
            <select value={sortBy} onChange={(e) => pickSort(e.target.value)}>
              <option value="cat">หมวด</option><option value="time">เวลาที่ลง</option><option value="name">ชื่อสินค้า</option><option value="vendor">ร้านที่ซื้อ</option>
              <option value="loc">สำหรับ</option><option value="amount">ราคารวม (มาก→น้อย)</option><option value="qty">จำนวน (มาก→น้อย)</option>
            </select></label></div>
        {!rows.length ? <p className="muted">ยังไม่มีรายการ</p> : (
          <div className="scroll"><table className="grid">
            <thead><tr><th>รายการ</th><th>จำนวน</th><th>รวม</th><th>สำหรับ</th><th>จ่ายจาก</th><th></th></tr></thead>
            <tbody>{rows.map((p) => {
              const it = data.itemById[p.item_id] || {};
              return (
                <tr key={p.id} style={f.id === p.id ? { background: "var(--warn)" } : null}>
                  <td>{it.name}<div className="small muted">{it.category}{p.vendor_name ? " · " + p.vendor_name : ""}{p.has_tax_invoice ? " · ใบกำกับ" + (p.vat_entity ? ` (${VAT_ENT_NAME[p.vat_entity]})` : "") : ""}{p.note ? " · " + p.note : ""}</div>{p.bill_id && <span className="tag">ในบิล</span>}</td>
                  <td className="r">{fmt(p.qty)} {it.unit}</td>
                  <td className="r">{fmt(p.amount, 2)}{A(p.vat_amount) ? <div className="small muted">VAT {fmt(p.vat_amount, 2)}</div> : null}</td>
                  <td className="nw">{LOC_NAME[p.for_loc]}</td>
                  <td className="nw">{paidTxt(p)}
                    {p.paid_from === "credit" && <div className="small muted">ค้าง {fmt(r2(A(p.amount) - (data.paidBy[p.id] || 0)), 2)}</div>}</td>
                  <td className="nw"><button className="link" onClick={() => edit(p)}>แก้</button><button className="link red" onClick={() => del(p)}>ลบ</button></td>
                </tr>);
            })}</tbody>
            <tfoot><tr><td>รวม</td><td></td><td className="r">{fmt(sum, 2)}{sumVat ? <div className="small">VAT {fmt(sumVat, 2)}</div> : null}</td><td colSpan={3}></td></tr></tfoot>
          </table></div>)}
      </div>
      <BuySummary data={data} />
      <DebtCard data={data} reload={reload} setMsg={setMsg} />
    </>
  );
}

/* ช่องพิมพ์ + รายการให้เลือกของแอปเอง (เลื่อนดูได้) แทน datalist ที่ iPad แสดงแค่ 3 รายการบนแถบคีย์บอร์ด */
function Suggest({ value, options, onChange, className, inputClassName, style, placeholder, disabled, onBlur }) {
  const [open, setOpen] = useState(false);
  const q = (value || "").trim().toLowerCase();
  const list = options.filter((o) => !q || o.toLowerCase().includes(q)).slice(0, 80);
  const exact = list.length === 1 && list[0] === (value || "").trim();
  return (
    <span className={"sg-wrap " + (className || "")} style={style}>
      <input className={inputClassName} value={value} placeholder={placeholder} disabled={disabled} onFocus={() => setOpen(true)} onBlur={(e) => { setOpen(false); if (onBlur) onBlur(e); }}
        onChange={(e) => { setOpen(true); onChange(e.target.value); }} style={{ width: "100%" }} />
      {open && !disabled && list.length > 0 && !exact && <div className="sg-list">
        {list.map((o) => <div key={o} className="sg-opt" onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange(o); setOpen(false); }}>{o}</div>)}
      </div>}
    </span>
  );
}

/* ── บิลยอดเงินก่อน รายละเอียดสินค้าทีหลัง (แบบ ก: บิลไม่ลงบัญชีเอง ลงตามรายการที่ใส่) ── */
const BILL0 = { id: null, amt: "", vendor: "", from: "pool", ent: "LS", inv: false, vatEnt: "", note: "", lines: [] };
/* ลงบิลพร้อมสินค้าในหน้าเดียว (2 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 12:55) — แถวสินค้า: ชื่อ · จำนวน · หน่วย (แตะสลับหน่วยซื้อ) · ราคา/หน่วย · รวม · คชจ.ของ
   ราคาเริ่ม = ราคาครั้งก่อน (หรือราคาตั้งต้น) · ยอดบิลว่าง = ผลรวมสินค้า · ใส่สินค้าไม่ครบยอดได้ (บิลขึ้น "ยังขาด" ใส่ต่อแบบเดิม) */
const LINE0 = { name: "", qty: "", pk: true, price: "", total: "", last: "price", loc: "" };
/* ชื่อสินค้าใกล้เคียง (กันสร้างซ้ำจากสะกดผิด): ตัดช่องว่าง/วรรณยุกต์ แล้วเทียบ เท่ากัน · ครอบกัน · ต่างกันไม่เกิน 2 ตัวอักษร */
const normName = (x) => (x || "").toLowerCase().replace(/[\s\u0e48-\u0e4c\u0e47]/g, "");
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
function similarItems(items, name) {
  const n = normName(name);
  if (n.length < 2) return [];
  return items.filter((i) => { const x = normName(i.name); return x === n || (n.length >= 3 && (x.includes(n) || n.includes(x))) || lev(x, n) <= (n.length >= 5 ? 2 : 1); }).slice(0, 5);
}

function BillCard({ data, reload, setMsg, startBill, activeId, newReq }) {
  const [b, setB] = useState(null), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const boxRef = React.useRef(null);
  // ปุ่ม "+ ลงบิล" อยู่ในการ์ดซื้อของวันนี้ → เปิดฟอร์มบิลที่นี่
  useEffect(() => { if (newReq) { setErr(""); setB({ ...BILL0, lines: [{ ...LINE0 }] }); setTimeout(() => boxRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); } }, [newReq]);
  const n4 = (x) => Math.round(x * 10000) / 10000;
  const itemOf = (l) => data.items.find((i) => i.is_active && !i.is_produced && i.name === l.name.trim());
  const pkOf = (it) => !!(it && it.buy_unit && A(it.pack_qty) > 1);
  const facOf = (it, l) => (pkOf(it) && l.pk ? A(it.pack_qty) : 1);
  const lastP = (it, l) => { const x = it && data.lastBy[it.id]; return x && A(x.unit_price) > 0 ? r2(A(x.unit_price) * facOf(it, l)) : ""; };
  const lineCalc = (l) => { const it = itemOf(l), q = A(l.qty);
    const price = l.last === "total" ? (q ? A(l.total) / q : 0) : A(l.price);
    const total = l.last === "total" ? A(l.total) : r2(q * A(l.price));
    return { it, q, price, total, f: facOf(it, l) }; };
  const setL = (i, patch) => setB((x) => ({ ...x, lines: x.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  const onLineName = (i, v) => {
    const it = data.items.find((x) => x.is_active && !x.is_produced && x.name === v.trim());
    setB((x) => ({ ...x, lines: x.lines.map((l, j) => { if (j !== i) return l;
      const n = { ...l, name: v };
      if (it) { n.pk = true; n.loc = it.def_for_loc || "main"; n.last = "price"; n.price = String(lastP(it, n)); }
      return n; }) }));
  };
  const flipUnit = (i) => setB((x) => ({ ...x, lines: x.lines.map((l, j) => { if (j !== i) return l;
    const n = { ...l, pk: !l.pk }; n.last = "price"; n.price = String(lastP(itemOf(n), n)); return n; }) }));
  const createItem = async (i) => {
    const l = b.lines[i], nm = l.name.trim(), spec = l.nw || {};
    if (!nm || !spec.cat || !(spec.unit || "").trim()) return setErr("สินค้าใหม่: เลือกหมวด และใส่หน่วย");
    if (data.items.some((x) => normName(x.name) === normName(nm))) return setErr("มีสินค้าชื่อนี้แล้ว (ชื่อซ้ำกัน) — เลือกจากรายการ");
    const loc = spec.loc || "main";
    if (!window.confirm(`สร้างสินค้าใหม่ ?\nชื่อ: ${nm}\nหมวด: ${spec.cat}\nหน่วย: ${spec.unit.trim()}\nคชจ.ของ: ${LOC_NAME[loc] || "ใช้หลายร้าน"}`)) return;
    setErr("");
    try {
      chk(await supabase.from("inv_items").insert({ name: nm, unit: spec.unit.trim(), category: spec.cat, tier: 1, def_for_loc: loc }));
      await reload();
      setL(i, { nw: null, loc, pk: true, last: "price", price: "" });
      setMsg("เพิ่มสินค้าใหม่แล้ว: " + nm);
    } catch (e) { setErr(errText(e)); }
  };
  const billItemNames = data.items.filter((i) => i.is_active && !i.is_produced).map((i) => i.name);
  const lines = b?.lines || [];
  const calcs = lines.map(lineCalc);
  const linesSum = r2(calcs.reduce((t, c) => t + (c.it && c.q > 0 ? c.total : 0), 0));
  const rows = data.bills.map((x) => ({ x, left: billLeft(data, x) }));
  const open = rows.filter((r) => r.left > 0.004 || r.left < -0.004).sort((a, c) => a.x.bill_date.localeCompare(c.x.bill_date));
  const doneToday = rows.filter((r) => Math.abs(r.left) <= 0.004 && r.x.bill_date === data.date);
  const save = async () => {
    setErr("");
    const used = lines.map((l, i) => ({ l, c: calcs[i] })).filter(({ l }) => l.name.trim() || A(l.qty));
    for (const { l, c } of used) {
      if (!c.it) return setErr(`"${l.name.trim() || "?"}" ไม่มีในรายการสินค้า — เลือกจากรายชื่อ (สินค้าใหม่: บันทึกบิลแล้วกด "ใส่สินค้า")`);
      if (!(c.q > 0)) return setErr(`${c.it.name}: ใส่จำนวน`);
      if (!(c.total > 0)) return setErr(`${c.it.name}: ใส่ราคา`);
    }
    const amt = b.amt === "" && used.length ? linesSum : A(b.amt);
    if (!(amt > 0)) return setErr("ใส่ยอดเงินในบิล");
    if (linesSum > amt + 0.004) return setErr(`สินค้ารวม ${fmt(linesSum, 2)} เกินยอดบิล ${fmt(amt, 2)} บาท`);
    if (b.id && amt + 0.004 < (data.billSum[b.id] || 0)) return setErr(`ยอดบิลต่ำกว่าสินค้าที่ใส่ไปแล้ว (${fmt(data.billSum[b.id], 2)})`);
    setBusy(true);
    try {
      const row = { amount: amt, vendor_name: b.vendor.trim() || null, paid_from: b.from, paid_entity: noEnt(b.from) ? null : b.ent,
        has_tax_invoice: b.inv, vat_entity: b.inv && b.vatEnt ? b.vatEnt : null, note: b.note.trim() || null };
      if (b.id) {
        if (data.billSum[b.id]) { const o = data.bills.find((x) => x.id === b.id);   // มีสินค้าแล้ว: เปลี่ยนได้แค่ยอดกับหมายเหตุ
          Object.assign(row, { vendor_name: o.vendor_name, paid_from: o.paid_from, paid_entity: o.paid_entity, has_tax_invoice: o.has_tax_invoice, vat_entity: o.vat_entity }); }
        chk(await supabase.from("inv_bills").update({ ...row, updated_at: new Date().toISOString() }).eq("id", b.id));
      } else {
        const billId = chk(await supabase.from("inv_bills").insert({ ...row, bill_date: data.date }).select("id").single()).id;
        if (used.length) {
          const prs = used.map(({ l, c }) => ({ purchase_date: data.date, item_id: c.it.id, qty: n4(c.q * c.f), unit_price: n4(c.price / c.f), amount: r2(c.total),
            has_tax_invoice: row.has_tax_invoice, vat_entity: row.vat_entity, for_loc: l.loc || c.it.def_for_loc || "main",
            paid_from: row.paid_from, paid_entity: row.paid_entity, vendor_name: row.vendor_name, bill_id: billId }));
          const { error } = await supabase.from("inv_purchases").insert(prs);
          if (error) { await supabase.from("inv_bills").delete().eq("id", billId); throw error; }
        }
      }
      const full = !b.id && used.length && Math.abs(amt - linesSum) <= 0.004;
      setB(null); setMsg(b.id ? "แก้บิลแล้ว" : full ? "ลงบิลพร้อมสินค้าแล้ว — ครบยอด" : used.length ? "ลงบิลแล้ว — สินค้ายังไม่ครบยอด กด \"ใส่สินค้า\" ใส่ต่อได้" : "ลงบิลแล้ว — กด \"ใส่สินค้า\" เมื่อพร้อม"); await reload();
    } catch (e) { setErr(errText(e)); }
    setBusy(false);
  };
  const del = async (x) => {
    const n = data.billSum[x.id] ? " (สินค้าที่ใส่ไปแล้วยังอยู่ แค่ไม่ผูกกับบิล)" : "";
    if (!window.confirm(`ลบบิล ${dm(x.bill_date)} ${x.vendor_name || ""} ${fmt(x.amount, 2)} บาท ?${n}`)) return;
    try { chk(await supabase.from("inv_bills").delete().eq("id", x.id)); setMsg("ลบบิลแล้ว"); await reload(); }
    catch (e) { window.alert(errText(e)); }
  };
  const edit = (x) => { setErr(""); setB({ id: x.id, amt: String(x.amount), vendor: x.vendor_name || "", from: x.paid_from, ent: x.paid_entity || "LS", inv: x.has_tax_invoice, vatEnt: x.vat_entity || "", note: x.note || "" }); };
  const locked = b?.id && data.billSum[b.id];
  const Row = ({ x, left }) => (
    <tr style={activeId === x.id ? { background: "var(--warn)" } : null}>
      <td className="nw">{dm(x.bill_date)}</td>
      <td>{x.vendor_name || "—"}<div className="small muted">{payName(x.paid_from, x.paid_entity)}{x.has_tax_invoice ? " · ใบกำกับ" + (x.vat_entity ? ` (${VAT_ENT_NAME[x.vat_entity]})` : "") : ""}{x.note ? " · " + x.note : ""}</div></td>
      <td className="r">{fmt(x.amount, 2)}</td>
      <td className={"r b" + (left > 0.004 ? " red" : left < -0.004 ? " red" : "")}>{Math.abs(left) <= 0.004 ? "ครบ" : left < 0 ? "เกิน " + fmt(-left, 2) : fmt(left, 2)}</td>
      <td className="nw">{left > 0.004 && <button className="link" onClick={() => startBill(x)}>ใส่สินค้า</button>}
        <button className="link" onClick={() => edit(x)}>แก้</button><button className="link red" onClick={() => del(x)}>ลบ</button></td>
    </tr>);
  // 6 ธ.ค. 2569 บอสหนึ่ง: บิลที่ใส่ของครบแล้วไม่ต้องแสดง (ของอยู่ในรายการซื้อของข้างล่างแล้ว · บิลเป็นแค่ตัวช่วยจำ ไม่ลงบัญชี)
  if (!b && !open.length) return null;   // ไม่มีบิลค้าง = ไม่ต้องมีกล่อง
  return (
    <div className="card" ref={boxRef}>
      <div className="bar" style={{ margin: 0, flexWrap: "nowrap" }}><span>บิลรอใส่รายละเอียด {open.length ? <span className="tag">{open.length} บิล</span> : null}</span></div>
      {b && <div style={{ background: "var(--warn)", padding: 8, borderRadius: "var(--r-input)", margin: "8px 0" }}>
        <div className="row">
          <label>ยอดเงินในบิล (บาท)<Num value={b.amt} ph={!b.id && linesSum ? fmt(linesSum, 2) : ""} onChange={(v) => setB({ ...b, amt: v })} w="8em" /></label>
          <label style={{ flex: "1 1 140px" }}>ร้านที่ซื้อ<Suggest options={data.vendors || []} value={b.vendor} disabled={locked} onChange={(v) => setB({ ...b, vendor: v })} style={{ width: "100%" }} /></label>
        </div>
        <div className="row">
          <label>จ่ายจาก<select value={b.from} disabled={locked} onChange={(e) => setB({ ...b, from: e.target.value })}>{PAID_BILL.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          {!noEnt(b.from) && <label>ของร้าน<select value={b.ent} disabled={locked} onChange={(e) => setB({ ...b, ent: e.target.value })}>{ENTS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
          <label className="chk" style={{ paddingBottom: 12 }}><input type="checkbox" checked={b.inv} disabled={locked} onChange={(e) => setB({ ...b, inv: e.target.checked })} /> มีใบกำกับภาษี</label>
          {b.inv && <label>ใบกำกับในนาม<select value={b.vatEnt} disabled={locked} onChange={(e) => setB({ ...b, vatEnt: e.target.value })}>
            {VAT_ENTS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
          <label style={{ flex: "1 1 120px" }}>หมายเหตุ<input value={b.note} onChange={(e) => setB({ ...b, note: e.target.value })} style={{ width: "100%" }} /></label>
        </div>
        {!b.id && <div className="bl-box">
          <div className="small b">สินค้าในบิล</div>
          {lines.map((l, i) => { const c = calcs[i], it = c.it, unit = it ? (pkOf(it) && l.pk ? it.buy_unit : it.unit) : "หน่วย";
            return (
              <div key={i} className="bl-row">
                <Suggest className="bl-name" options={billItemNames} placeholder="พิมพ์ชื่อสินค้า" value={l.name} onChange={(v) => onLineName(i, v)} />
                <span className="bl-nums qm">
                  <input className="qx" inputMode="decimal" placeholder="จำนวน" value={l.qty} onChange={(e) => setL(i, { qty: e.target.value.replace(/[^0-9.]/g, "") })} />
                  {pkOf(it) ? <button type="button" className="qu sw" onClick={() => flipUnit(i)}>{unit}</button> : <span className="qu">{unit}</span>}×
                  <input className="qx" inputMode="decimal" placeholder="ราคา" value={l.last === "total" ? (c.q ? String(r2(c.price)) : "") : l.price}
                    onChange={(e) => setL(i, { price: e.target.value.replace(/[^0-9.]/g, ""), last: "price" })} />=
                  <input className="qx qtot" inputMode="decimal" placeholder="รวม" value={l.last === "total" ? l.total : c.q && l.price !== "" ? String(c.total) : ""}
                    onChange={(e) => setL(i, { total: e.target.value.replace(/[^0-9.]/g, ""), last: "total" })} />
                  {it && (homeOnlyCat(data, it.category)
                    ? <select className="qs" aria-label="คชจ.ของ" value="home" disabled>{HOME_OPT.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
                    : <select className="qs" aria-label="คชจ.ของ" value={l.loc || it.def_for_loc || "main"} onChange={(e) => setL(i, { loc: e.target.value })}>
                    {QLOC.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>)}
                  <button type="button" className="link red" aria-label="ลบแถว" onClick={() => setB((x) => ({ ...x, lines: x.lines.filter((_, j) => j !== i) }))}>✕</button>
                </span>
                {it && pkOf(it) && <div className="small muted">1 {it.buy_unit} = {fmt(it.pack_qty)} {it.unit}{data.lastBy[it.id] ? "" : " · ยังไม่มีราคาครั้งก่อน"}</div>}
                {!it && l.name.trim().length >= 2 && (() => { const sim = similarItems(data.items.filter((x) => x.is_active && !x.is_produced), l.name), sp = l.nw || { cat: "", unit: "", loc: "main" };
                  return <div className="nw-box">
                    {sim.length > 0 && <div className="small red">มีสินค้าชื่อใกล้เคียง — ใช่ตัวนี้ไหม? {sim.map((x) => <button key={x.id} type="button" className="link" onClick={() => onLineName(i, x.name)}>{x.name}</button>)}</div>}
                    <div className="small b">ไม่มี "{l.name.trim()}" ในรายการ — สร้างเป็นสินค้าใหม่</div>
                    <div className="row">
                      <label>หมวด<select value={sp.cat} onChange={(e) => setL(i, { nw: { ...sp, cat: e.target.value } })}><option value="">— เลือก —</option>{data.cats.map((c) => <option key={c.name}>{c.name}</option>)}</select></label>
                      <label>หน่วย<input value={sp.unit} placeholder="ถุง" onChange={(e) => setL(i, { nw: { ...sp, unit: e.target.value } })} style={{ width: "5em" }} /></label>
                      <label>คชจ.ของ<select value={homeOnlyCat(data, sp.cat) ? "home" : sp.loc} disabled={homeOnlyCat(data, sp.cat)} onChange={(e) => setL(i, { nw: { ...sp, loc: e.target.value } })}>{(homeOnlyCat(data, sp.cat) ? HOME_OPT : QLOC).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
                      <button type="button" onClick={() => createItem(i)}>สร้างสินค้า</button>
                    </div>
                  </div>; })()}
              </div>); })}
          <button type="button" className="link" onClick={() => setB((x) => ({ ...x, lines: [...x.lines, { ...LINE0 }] }))}>+ เพิ่มสินค้า</button>
          {lines.length > 0 && <p className="small">สินค้ารวม <b>{fmt(linesSum, 2)}</b> บาท{b.amt === "" ? " · ยอดบิลใช้ยอดนี้" : Math.abs(A(b.amt) - linesSum) > 0.004
            ? <span className="red"> · ต่างจากยอดบิล {fmt(r2(A(b.amt) - linesSum), 2)} บาท</span> : " · ตรงยอดบิล"}</p>}
        </div>}
        <p className="small muted">{b.id ? "" : `บิลลงวันที่ ${dm(data.date)} · `}{!b.id && linesSum > 0 ? "สินค้าในบิลลงบัญชีทันทีที่บันทึก" : "ยังไม่ลงบัญชีจนกว่าจะใส่สินค้า"} (เงินออกจากลิ้นชักจะขึ้นหน้าร้านตอนใส่สินค้า){locked ? " · บิลนี้มีสินค้าแล้ว แก้ได้แค่ยอดและหมายเหตุ" : ""}</p>
        {err && <p className="red">{err}</p>}
        <div className="row"><button disabled={busy} onClick={save}>{busy ? "กำลังบันทึก…" : b.id ? "บันทึกที่แก้" : "บันทึกบิล"}</button><button className="ghost" onClick={() => setB(null)}>ยกเลิก</button></div>
      </div>}
      {!open.length ? null : (
        <div className="scroll"><table className="grid">
          <thead><tr><th>วันที่</th><th>ร้านที่ซื้อ</th><th>ยอดบิล</th><th>ยังขาด</th><th></th></tr></thead>
          <tbody>{open.map((r) => <Row key={r.x.id} {...r} />)}</tbody>
        </table></div>)}
    </div>
  );
}

/* ── หนี้ค่าของค้างจ่าย (ซื้อเชื่อ) — ทุกวันที่ · จ่ายลงวันที่ที่เลือกบนหน้า ── */
function DebtCard({ data, reload, setMsg }) {
  const [pay, setPay] = useState(null), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const open = data.credits.map((p) => ({ p, it: data.itemById[p.item_id] || {}, left: r2(A(p.amount) - (data.paidBy[p.id] || 0)) }))
    .filter((x) => x.left > 0.004).sort((a, b) => a.p.purchase_date.localeCompare(b.p.purchase_date));
  const total = r2(open.reduce((t, x) => t + x.left, 0));
  const today = data.payments.filter((y) => y.pay_date === data.date).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const save = async () => {
    setErr("");
    const amt = A(pay.amt), x = open.find((o) => o.p.id === pay.id);
    if (!(amt > 0)) return setErr("ใส่จำนวนเงิน");
    if (x && amt > x.left + 0.004) return setErr(`เกินยอดค้าง (${fmt(x.left, 2)})`);
    setBusy(true);
    try {
      chk(await supabase.from("inv_purchase_payments").insert({ purchase_id: pay.id, pay_date: data.date, amount: amt,
        paid_from: pay.from, paid_entity: pay.from === "pool" ? null : pay.ent, note: pay.note.trim() || null }));
      setPay(null); setMsg("บันทึกจ่ายหนี้แล้ว"); await reload();
    } catch (e) { setErr(errText(e)); }
    setBusy(false);
  };
  const del = async (y) => {
    const p = data.credits.find((c) => c.id === y.purchase_id), it = data.itemById[p?.item_id];
    if (!window.confirm(`ลบการจ่ายหนี้ "${it?.name || ""}" ${fmt(y.amount, 2)} บาท ? (ยอดจะกลับไปค้าง)`)) return;
    try { chk(await supabase.from("inv_purchase_payments").delete().eq("id", y.id)); setMsg("ลบแล้ว"); await reload(); }
    catch (e) { window.alert(errText(e)); }
  };
  if (!open.length && !today.length) return null;
  return (
    <div className="card">
      <h2>หนี้ค่าของค้างจ่าย {total ? <span className="tag">รวม {fmt(total, 2)} บาท</span> : null}</h2>
      {!open.length ? <p className="muted">ไม่มียอดค้าง</p> : (
        <div className="scroll"><table className="grid">
          <thead><tr><th>วันที่ซื้อ</th><th>รายการ</th><th>ยอดซื้อ</th><th>ค้าง</th><th></th></tr></thead>
          <tbody>{open.map(({ p, it, left }) => (
            <React.Fragment key={p.id}>
              <tr><td className="nw">{p.purchase_date.slice(8)}/{p.purchase_date.slice(5, 7)}</td>
                <td>{it.name} {fmt(p.qty)} {it.unit}<div className="small muted">{LOC_NAME[p.for_loc]}{p.vendor_name ? " · " + p.vendor_name : ""}</div></td>
                <td className="r">{fmt(p.amount, 2)}</td><td className="r b red">{fmt(left, 2)}</td>
                <td><button className="link" onClick={() => { setErr(""); setPay({ id: p.id, amt: String(left), from: "pool", ent: LOC_ENT[p.for_loc] || "LS", note: "" }); }}>จ่าย</button></td></tr>
              {pay?.id === p.id && <tr><td colSpan={5} style={{ background: "var(--warn)" }}>
                <div className="row">
                  <label>จ่ายวันที่ {data.date.slice(8)}/{data.date.slice(5, 7)} (บาท)<Num value={pay.amt} onChange={(v) => setPay({ ...pay, amt: v })} w="7em" /></label>
                  <label>จ่ายจาก<select value={pay.from} onChange={(e) => setPay({ ...pay, from: e.target.value })}>{PAY_FROM.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                  {pay.from !== "pool" && <label>ของร้าน<select value={pay.ent} onChange={(e) => setPay({ ...pay, ent: e.target.value })}>{ENTS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
                  <label style={{ flex: "1 1 120px" }}>หมายเหตุ<input value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} style={{ width: "100%" }} /></label>
                </div>
                {err && <p className="red">{err}</p>}
                <div className="row"><button disabled={busy} onClick={save}>{busy ? "กำลังบันทึก…" : "บันทึกจ่าย"}</button><button className="ghost" onClick={() => setPay(null)}>ยกเลิก</button></div>
              </td></tr>}
            </React.Fragment>))}</tbody>
        </table></div>)}
      {today.length > 0 && <>
        <h3>จ่ายหนี้วันนี้</h3>
        <table className="grid"><tbody>{today.map((y) => { const p = data.credits.find((c) => c.id === y.purchase_id) || {}, it = data.itemById[p.item_id] || {};
          return <tr key={y.id}><td>{it.name}<div className="small muted">ซื้อ {p.purchase_date?.slice(8)}/{p.purchase_date?.slice(5, 7)}{y.note ? " · " + y.note : ""}</div></td>
            <td className="r">{fmt(y.amount, 2)}</td><td className="nw">{payName(y.paid_from, y.paid_entity)}</td>
            <td><button className="link red" onClick={() => del(y)}>ลบ</button></td></tr>; })}</tbody></table>
      </>}
      <p className="small muted">จ่ายจากลิ้นชัก/บัญชีร้าน = ลงบัญชีเงินออกจากร้านนั้นให้อัตโนมัติ (ขึ้นในหน้าร้านแบบดูอย่างเดียว) · กองกลางจ่าย = ไม่ลงบัญชีร้าน</p>
    </div>
  );
}

/* ── เมนู "หนี้ระหว่างร้าน" (3 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 13:53) ──
   ยอดหนี้ทุกคู่ ณ สิ้นวันที่เลือก (ฟังก์ชัน ic_balances: owed = เจ้าหนี้ในสมุดร้านที่ค้าง · mirror = ลูกหนี้ในสมุดร้านที่ให้ ควรเท่ากัน)
   จ่ายคืน = inv_ic_payments → ฐานข้อมูลลงใบ IP- (ร้านที่ค้าง) / IR- (ร้านที่ได้คืน) ให้เอง · จ่ายบางส่วนได้ · ลบได้ */
const ENT_LOCS = Object.fromEntries(ENTS.map(([k]) => [k, Object.keys(LOC_ENT).filter((l) => LOC_ENT[l] === k)]));
/* ── ตารางค่าแรงรายเดือน (8 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 00:51 ตามตัวอย่างที่ลองแล้ว)
   แถว = วัน · คอลัมน์ = พนักงานรายวันของร้าน · แตะช่อง = การ์ด (ลากย้ายได้): ไม่มา / มา·จ่ายแล้ว / มา·ฝากไว้ / มา·หักเบิก
   ข้อมูล: staff_attendance (deferred = ฝากไว้ · advance_deducted = หักเบิก) · รับเงิน = staff_wage_payments (ไม่เกินยอดฝาก)
           + ส่วนที่เกิน = staff_advances (เบิกล่วงหน้า ลูกหนี้ 1032) · ยอดคงค้าง บวก = ร้านค้างจ่าย ลบ = พนักงานติดร้าน
   ลงบัญชีที่หน้าร้านเหมือนเดิม: ร้านลาบ/ก๋วยเตี๋ยว → ตั้ง cash_counts.is_closed = false ให้หน้าร้านลงบัญชีใหม่ตอนเปิดวันนั้น
                                ซัน/เกด → ลงตอนปิดยอด/บันทึกเช็คชื่อ · วันที่ล็อก/ปิดยอดแล้ว แก้ไม่ได้ (ต้องปลดล็อกที่หน้าร้าน)
   โรงลูกชิ้น (8 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 18:08): ย้ายมากรอกที่ตารางนี้ เลิกใช้ค่าแรงหน้า FT · เริ่มนับ 1 ธ.ค. ยอดยกมา 0
     ไม่มีหน้าปิดยอด → ฐานข้อมูลลงบัญชีให้เองทุกครั้งที่บันทึก (trigger ft_wage_post → ft_post_wage_day ใบ FT-YYMMDD-W/X/Y) */
const WG_SHOPS = [["NS", "ร้านก๋วยเตี๋ยว"], ["LS", "ร้านลาบ"], ["GBS", "ซัน"], ["GBK", "เกด"], ["FT", "โรงลูกชิ้น"]];
const WG_WD = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
const wgThDate = (d) => `${Number(d.slice(8))} ${["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."][Number(d.slice(5, 7)) - 1]} ${Number(d.slice(0, 4)) + 543}`;
const WG_CSS = `
.wg-tools{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:8px 0}
.text-zoom{display:inline-flex;align-items:center;flex-wrap:nowrap;min-width:max-content;font-size:16px}
.text-zoom button{background:transparent;border:0;box-shadow:none;border-radius:6px;padding:0 8px;min-height:44px;min-width:44px;color:inherit;font:inherit;white-space:nowrap;cursor:pointer}
.text-zoom button:active{background:#edf1f5}
.text-zoom span{min-width:3em;text-align:center;font-variant-numeric:tabular-nums}
.wg-wrap{--mzf:max(calc(13.5px * min(1, var(--mz,1) / .5)), calc(15px * var(--mz,1)));--mzs:max(calc(10.5px * min(1, var(--mz,1) / .5)), calc(12px * var(--mz,1)))}
.wg-wrap.wg-wrap table{font-size:var(--mzf)}
.wg-wrap.wg-wrap thead th{padding:calc(6px * var(--mz,1)) calc(8px * var(--mz,1))}
.wg-wrap.wg-wrap thead th small,.wg-wrap.wg-wrap td.d small{font-size:var(--mzs)}
.wg-wrap.wg-wrap .d,.wg-wrap.wg-wrap td.t{padding-left:calc(10px * var(--mz,1));padding-right:calc(10px * var(--mz,1))}
.wg-wrap.wg-wrap .wg-c{min-width:calc(74px * var(--mz,1));min-height:calc(52px * var(--mz,1));padding:calc(4px * var(--mz,1));font-size:inherit}
.wg-wrap.wg-wrap .wg-t{font-size:var(--mzs)}
.wg-wrap.wg-wrap tfoot td{padding:calc(6px * var(--mz,1)) calc(8px * var(--mz,1))}
.wg-mon{display:flex;align-items:center;gap:4px}.wg-mon b{padding:0 6px}
.wg-legend{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:13px;color:var(--muted);margin:4px 0 8px}
.wg-legend i{font-style:normal;font-weight:600;padding:0 5px;border-radius:5px;margin-right:3px}
.wg-wrap{overflow:auto;border:1px solid var(--line);border-radius:12px;background:#fff;max-height:calc(70vh / var(--pz,1))}
.wg-wrap table{border-collapse:separate;border-spacing:0;font-size:15px;width:max-content;min-width:100%}
.wg-wrap th,.wg-wrap td{border-bottom:1px solid var(--line);border-right:1px solid var(--line);padding:0;text-align:center;white-space:nowrap}
.wg-wrap thead th{position:sticky;top:0;background:var(--field);z-index:2;padding:6px 8px;font-weight:600}
.wg-wrap thead th small{display:block;font-weight:400;color:var(--muted);font-size:13px}
.wg-wrap th.off,.wg-wrap th.off small{color:var(--faint)}
.wg-wrap .d{position:sticky;left:0;background:#fff;z-index:1;text-align:left;padding:0 10px;font-weight:600}
.wg-wrap thead th.d{z-index:3;background:var(--field)}
.wg-wrap td.d small{color:var(--muted);font-weight:400;font-size:13px;margin-left:4px}
.wg-c{display:flex;flex-direction:column;align-items:center;justify-content:center;width:100%;min-width:74px;min-height:52px;border:0;border-radius:0;background:none;color:var(--ink);padding:4px}
.wg-c .n{font-variant-numeric:tabular-nums;font-weight:600}.wg-c .no{color:var(--faint)}
.wg-c.dep{background:#FFF0E0}.wg-c.dep .n{color:#B8560B}
.wg-c.ded{background:#FCE8E6}
.wg-c.cur{outline:3px solid #1F5FA8;outline-offset:-3px}
.wg-c.lk{cursor:not-allowed}
.wg-t{font-size:12px;border-radius:5px;padding:0 5px;margin-top:2px;font-weight:600}
.wg-t.p{color:#1F5FA8;background:#E7F0FB}.wg-t.a{color:var(--red);background:#FCE8E6}
.wg-wrap tr.fut td{background:#FAFAF8}.wg-wrap tr.fut .wg-c{opacity:.5}
.wg-wrap tr.today td.d{color:var(--green)}
.wg-wrap td.t{padding:0 10px;text-align:right;font-variant-numeric:tabular-nums}
.wg-wrap tfoot td{background:var(--field);padding:6px 8px;text-align:right;font-weight:600;font-variant-numeric:tabular-nums}
.wg-wrap tfoot tr:last-child td{color:#B8560B}.wg-wrap tfoot td.neg{color:var(--red)!important}
.wg-sum{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-top:10px}
.wg-sum div{border:1px solid var(--line);border-radius:12px;padding:8px 12px;background:#fff}
.wg-sum span{color:var(--muted);font-size:14px}.wg-sum b{display:block;font-size:22px;font-variant-numeric:tabular-nums}
.wg-sheet{position:fixed;inset:0;display:flex;align-items:flex-end;justify-content:center;z-index:20;pointer-events:none}
.wg-box{pointer-events:auto;background:#fff;width:min(520px,100%);max-height:88vh;overflow:auto;border-radius:16px;border:1px solid var(--line);box-shadow:0 8px 34px rgba(0,0,0,.28);padding:16px 16px calc(16px + env(safe-area-inset-bottom))}
.wg-box h2{margin:0 0 2px;font-size:20px}.wg-box .sub{color:var(--muted);font-size:14px;margin-bottom:10px}
.wg-grip{display:flex;align-items:center;justify-content:center;gap:8px;margin:-10px -16px 8px;padding:10px 0 6px;cursor:grab;touch-action:none;color:var(--faint);font-size:12px;user-select:none;-webkit-user-select:none}
.wg-grip::before{content:"";width:44px;height:5px;border-radius:3px;background:var(--input-line)}
.wg-opts{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:10px}
.wg-opts button{min-height:48px;border:1px solid var(--input-line);background:#fff;color:var(--ink);border-radius:10px}
.wg-opts button.on{background:var(--ink);color:#fff;border-color:var(--ink)}
.wg-opts button.on.dp{background:#B8560B;border-color:#B8560B}.wg-opts button.on.dd{background:var(--red);border-color:var(--red)}
.wg-opts button:disabled{opacity:.35}
.wg-row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:8px 0}
.wg-row input{width:8em;font-size:16px;min-height:44px;text-align:right}
.wg-owed{border-radius:8px;padding:8px 10px;font-size:15px;margin:8px 0;background:#FFF0E0;color:#B8560B}.wg-owed.debt{background:#FCE8E6;color:var(--red)}
.wg-hint{font-size:14px;color:var(--muted);margin:-4px 0 6px}
.wg-acts{display:flex;gap:8px;margin-top:12px}.wg-acts button{flex:1;min-height:48px}
.wg-emp{display:grid;grid-template-columns:auto minmax(0,1fr) 6.5em auto;gap:8px;align-items:center;padding:8px 0;border-bottom:1px solid var(--line)}
.wg-emp .nm{font-weight:600}.wg-emp .nm small{display:block;font-weight:400;color:var(--muted);font-size:13px}.wg-emp.off .nm{color:var(--faint)}
.wg-emp input{font-size:16px;min-height:44px;text-align:right;width:100%}
.wg-btns{display:flex;gap:6px}.wg-btns button{min-height:44px;padding:0 12px;white-space:nowrap}
.wg-btns .sure{background:var(--red);color:#fff;border-color:var(--red)}
.wg-add{display:grid;grid-template-columns:minmax(0,1fr) 6.5em auto;gap:8px;margin-top:12px}.wg-add input{font-size:16px;min-height:44px;width:100%}
.wg-warn{background:#FCE8E6;color:var(--red);border-radius:8px;padding:8px 10px;font-size:14px;margin:6px 0}
@media(max-width:480px){.wg-emp{grid-template-columns:auto minmax(0,1fr) 6em}.wg-emp .wg-btns{grid-column:1/-1}}
.wg-mv{display:flex;gap:4px;min-width:72px}.wg-mv button{width:34px;height:34px;min-height:0;padding:0;font-size:13px;line-height:1}.wg-mv button:disabled{opacity:.3}
`;
/* การ์ดลากย้ายได้ · จำตำแหน่งในเครื่องนี้ · แตะแถบสองครั้ง = กลับที่เดิม */
const WgNum = ({ value, onChange, onBlur, disabled, placeholder }) => (
  <input className="num" inputMode="decimal" placeholder={placeholder || ""} value={value} disabled={disabled} onBlur={onBlur}
    onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, ""))} />
);
function DragBox({ id, children }) {
  const key = "wage-card-pos:" + id;
  const [pos, setPos] = useState(() => { try { return JSON.parse(localStorage.getItem(key) || "null") || [0, 0]; } catch { return [0, 0]; } });
  const ref = React.useRef(null), drag = React.useRef(null);
  const down = (ev) => { drag.current = { sx: ev.clientX, sy: ev.clientY, ox: pos[0], oy: pos[1] }; ev.currentTarget.setPointerCapture(ev.pointerId); };
  const move = (ev) => {
    const g = drag.current; if (!g || !ref.current) return;
    const r = ref.current.getBoundingClientRect(), bx = r.left - pos[0], by = r.top - pos[1];
    const x = Math.min(Math.max(g.ox + ev.clientX - g.sx, -bx), window.innerWidth - r.width - bx);
    const y = Math.min(Math.max(g.oy + ev.clientY - g.sy, -by), window.innerHeight - 60 - by);
    setPos([x, y]);
  };
  const up = () => { if (!drag.current) return; drag.current = null; try { localStorage.setItem(key, JSON.stringify(pos)); } catch { /* ไม่จำก็ได้ */ } };
  const reset = () => { setPos([0, 0]); try { localStorage.removeItem(key); } catch { /* */ } };
  return (
    <div className="wg-sheet"><div className="wg-box" ref={ref} style={{ transform: `translate(${pos[0]}px,${pos[1]}px)` }} role="dialog">
      <div className="wg-grip" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={reset}>ลากย้าย</div>
      {children}
    </div></div>
  );
}
/* ย่อ–ขยายตาราง (14 ธ.ค. 2569 บอสหนึ่ง "ทำเหมือนหน้าโรงลูกชิ้น") — ปุ่ม − % + คืนขนาด + จีบสองนิ้วบนตาราง
   ยกมาจาก ft-src/lib/table-pinch.ts · ตัวหนังสือไม่เล็กกว่า 13.5px จนถึง 50% */
const clampZoom = (v) => Math.max(0.3, Math.min(1.6, Math.round(v * 100) / 100));
function bindTablePinch(el, getZoom, setZoom) {
  const dist = (t) => (t.length === 2 ? Math.hypot(t[1].clientX - t[0].clientX, t[1].clientY - t[0].clientY) : 0);
  let d0 = 0, z0 = 1, frame = 0, pending = 1, suppressUntil = 0;
  const flush = () => { frame = 0; setZoom(pending); };
  const stop = () => { d0 = 0; if (frame) { cancelAnimationFrame(frame); flush(); } };
  const start = (e) => { if (e.touches.length !== 2) return; d0 = dist(e.touches); z0 = getZoom(); suppressUntil = Date.now() + 500; e.preventDefault(); };
  const move = (e) => { if (e.touches.length !== 2) { stop(); return; } if (!d0) { start(e); return; } e.preventDefault(); suppressUntil = Date.now() + 500;
    pending = clampZoom(z0 * dist(e.touches) / d0); if (!frame) frame = requestAnimationFrame(flush); };
  const end = () => { if (d0) suppressUntil = Date.now() + 500; stop(); };
  const gesture = (e) => e.preventDefault();
  const click = (e) => { if (Date.now() < suppressUntil) { e.preventDefault(); e.stopPropagation(); } };
  el.addEventListener("touchstart", start, { passive: false }); el.addEventListener("touchmove", move, { passive: false });
  el.addEventListener("touchend", end); el.addEventListener("touchcancel", end);
  el.addEventListener("gesturestart", gesture, { passive: false }); el.addEventListener("gesturechange", gesture, { passive: false });
  el.addEventListener("click", click, true);
  return () => { if (frame) cancelAnimationFrame(frame); el.removeEventListener("touchstart", start); el.removeEventListener("touchmove", move);
    el.removeEventListener("touchend", end); el.removeEventListener("touchcancel", end); el.removeEventListener("gesturestart", gesture);
    el.removeEventListener("gesturechange", gesture); el.removeEventListener("click", click, true); };
}
function useTableZoom(key) {
  const [zoom, setZoomState] = useState(() => { try { const v = Number(localStorage.getItem(key)); return v ? clampZoom(v) : 1; } catch { return 1; } });
  const zr = useRef(zoom); zr.current = zoom;
  const setZoom = useCallback((f) => setZoomState((z) => { const n = clampZoom(typeof f === "function" ? f(z) : f); try { localStorage.setItem(key, String(n)); } catch { /* เก็บไม่ได้ก็ไม่เป็นไร */ } return n; }), [key]);
  const [el, setEl] = useState(null);
  useEffect(() => { if (!el) return undefined; return bindTablePinch(el, () => zr.current, (n) => setZoom(n)); }, [el, setZoom]);
  return { zoom, setZoom, ref: setEl, style: { "--mz": String(zoom) } };
}
function ZoomControls({ zoom, setZoom }) {
  return <div className="text-zoom" role="group" aria-label="ขนาดตาราง">
    <button type="button" aria-label="ย่อตาราง" onClick={() => setZoom((n) => n - 0.1)}>−</button><span>{Math.round(zoom * 100)}%</span>
    <button type="button" aria-label="ขยายตาราง" onClick={() => setZoom((n) => n + 0.1)}>+</button><button type="button" onClick={() => setZoom(1)}>คืนขนาด</button></div>;
}

function WageGrid({ date, setMsg }) {
  const tz = useTableZoom("wh-wg-zoom");
  const [ent, setEnt] = useState(() => initialParam("wg", WG_SHOPS.map(([k]) => k), "NS")), [ym, setYm] = useState(date.slice(0, 7));
  const [d, setD] = useState(null), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const [cur, setCur] = useState(null), [mng, setMng] = useState(false);
  const from = ym + "-01", to = monthEnd(from), nDays = Number(to.slice(8)), today = todayTH();
  const load = useCallback(async () => {
    setErr("");
    try {
      const E = (q) => q.eq("entity", ent);
      const [emps, att, pays, advs, cash, defB, payB, advB, dedB, used] = await Promise.all([
        fetchAll("employees", "id,name,rate,pay_type,is_active,sort_order", E),
        fetchAll("staff_attendance", "id,employee_id,work_date,amount,deferred,advance_deducted", (q) => E(q).gte("work_date", from).lte("work_date", to)),
        fetchAll("staff_wage_payments", "id,employee_id,pay_date,amount", (q) => E(q).gte("pay_date", from).lte("pay_date", to)),
        fetchAll("staff_advances", "id,employee_id,advance_date,amount,payment_method,settled_period", (q) => E(q).gte("advance_date", from).lte("advance_date", to)),
        fetchAll("cash_counts", "id,count_date,is_closed,is_locked", (q) => E(q).gte("count_date", from).lte("count_date", to)),
        fetchAll("staff_attendance", "id,employee_id,amount", (q) => E(q).eq("deferred", true).lt("work_date", from)),
        fetchAll("staff_wage_payments", "id,employee_id,amount", (q) => E(q).lt("pay_date", from)),
        fetchAll("staff_advances", "id,employee_id,amount", (q) => E(q).lt("advance_date", from)),
        fetchAll("staff_attendance", "id,employee_id,advance_deducted", (q) => E(q).gt("advance_deducted", 0).lt("work_date", from)),
        fetchAll("staff_attendance", "id,employee_id", (q) => E(q).lt("work_date", from)),
      ]);
      const open = {}, add = (id, v) => { open[id] = r2((open[id] || 0) + v); };
      defB.forEach((a) => add(a.employee_id, A(a.amount))); payB.forEach((p) => add(p.employee_id, -A(p.amount)));
      advB.forEach((a) => add(a.employee_id, -A(a.amount))); dedB.forEach((a) => add(a.employee_id, A(a.advance_deducted)));
      setD({ emps: emps.filter((e) => e.pay_type !== "monthly"), att, pays, advs, cash, open, usedBefore: new Set(used.map((u) => u.employee_id)) });
    } catch (e) { setErr(errText(e)); }
  }, [ent, from, to]);
  useEffect(() => { setD(null); setCur(null); load(); }, [load]);
  const dayOf = (i) => `${ym}-${String(i).padStart(2, "0")}`;
  /* ช่อง: s = no/paid/dep/ded · a ค่าแรง · x หักเบิก · p รับเงินวันนี้ (ที่ฝาก + เบิก) */
  const cells = useMemo(() => {
    if (!d) return {};
    const m = {}, get = (e, dt) => m[e + "|" + dt] || (m[e + "|" + dt] = { s: "no", a: 0, x: 0, p: 0, att: null, pays: [], advs: [] });
    for (const a of d.att) { const c = get(a.employee_id, a.work_date); c.att = a; c.a = A(a.amount);
      c.x = a.deferred ? 0 : Math.min(A(a.advance_deducted), c.a); c.s = a.deferred ? "dep" : c.x > 0 ? "ded" : "paid"; }
    for (const p of d.pays) { const c = get(p.employee_id, p.pay_date); c.pays.push(p); c.p = r2(c.p + A(p.amount)); }
    for (const a of d.advs) { const c = get(a.employee_id, a.advance_date); c.advs.push(a); c.p = r2(c.p + A(a.amount)); }
    return m;
  }, [d]);
  const cell = (e, dt) => cells[e + "|" + dt] || { s: "no", a: 0, x: 0, p: 0, att: null, pays: [], advs: [] };
  const earnIn = (c) => (c.s === "dep" ? c.a : c.s === "ded" ? c.x : 0);
  const bal = (e, i) => { let t = d.open[e] || 0; for (let k = 1; k <= i; k++) { const c = cell(e, dayOf(k)); t += earnIn(c) - c.p; } return r2(t); };
  const split = (e, i) => { const c = cell(e, dayOf(i)), before = Math.max(bal(e, i - 1) + earnIn(c), 0), recv = Math.min(c.p, before); return { recv, adv: r2(c.p - recv) }; };
  const locked = (dt) => { const c = d?.cash.find((x) => x.count_date === dt); return !!c && (ent === "GBS" || ent === "GBK" ? c.is_closed : c.is_locked); };
  const hasMonth = (id) => d.att.some((a) => a.employee_id === id) || d.pays.some((p) => p.employee_id === id) || d.advs.some((a) => a.employee_id === id);
  const shopName = Object.fromEntries(WG_SHOPS)[ent];
  const stepMonth = (n) => { const [y, m] = ym.split("-").map(Number), t = new Date(Date.UTC(y, m - 1 + n, 1)); setYm(t.toISOString().slice(0, 7)); };

  /* ── บันทึก 1 ช่อง ── */
  const saveCell = async (e, i, f) => {
    const dt = dayOf(i), c = cell(e, dt);
    if (ent === "FT" && dt < "2026-12-01") return setMsg("ค่าแรงโรงลูกชิ้นเริ่มนับ 1 ธ.ค. 2569 — ก่อนหน้านั้นอยู่ในระบบเดิมหน้า FT");
    if (locked(dt)) return setMsg(`${shopName}${ent.startsWith("GB") ? "ปิดยอด" : "ล็อก"}วันที่ ${wgThDate(dt)} แล้ว — ไปหน้า${shopName} กด "ปลดล็อก" ก่อน`);
    const pChanged = Math.abs(f.p - c.p) > 0.004;
    if (pChanged && c.advs.some((a) => a.payment_method === "transfer" || a.settled_period))
      return setMsg("วันนี้มีเงินเบิกที่ลงจากหน้าร้าน (โอน/ปิดยอดเดือนแล้ว) — แก้ยอดรับเงินที่หน้าร้าน");
    setBusy(true);
    try {
      const key = (q) => q.eq("entity", ent).eq("employee_id", e);
      if (f.s === "no") { if (c.att) chk(await key(supabase.from("staff_attendance").delete()).eq("work_date", dt)); }
      else chk(await supabase.from("staff_attendance").upsert({ entity: ent, work_date: dt, employee_id: e, amount: f.a, deferred: f.s === "dep",
        advance_deducted: f.s === "ded" ? f.x : 0, updated_at: new Date().toISOString() }, { onConflict: "entity,work_date,employee_id" }));
      if (pChanged) {
        if (c.pays.length) chk(await key(supabase.from("staff_wage_payments").delete()).eq("pay_date", dt));
        if (c.advs.length) chk(await supabase.from("staff_advances").delete().in("id", c.advs.map((a) => a.id)));
        const inNew = f.s === "dep" ? f.a : f.s === "ded" ? f.x : 0, avail = Math.max(bal(e, i - 1) + inNew, 0);
        const recv = r2(Math.min(f.p, avail)), adv = r2(f.p - recv);
        if (recv > 0) chk(await supabase.from("staff_wage_payments").insert({ entity: ent, pay_date: dt, employee_id: e, amount: recv, note: "ตารางค่าแรง" }));
        if (adv > 0) chk(await supabase.from("staff_advances").insert({ entity: ent, advance_date: dt, employee_id: e, amount: adv, payment_method: "cash", note: "ตารางค่าแรง" }));
      }
      // ร้านลาบ/ก๋วยเตี๋ยว: ให้หน้าร้านลงบัญชีวันนั้นใหม่ (ขึ้นในรายการ "ยังไม่ลงบัญชี")
      if (ent === "LS" || ent === "NS") chk(await supabase.from("cash_counts").update({ is_closed: false }).eq("entity", ent).eq("count_date", dt).eq("is_locked", false));
      setCur(null); setMsg(ent === "LS" || ent === "NS" ? `บันทึกแล้ว — เปิดหน้า${shopName}วันที่ ${wgThDate(dt)} เพื่อลงบัญชีใหม่` : ent === "FT" ? "บันทึกแล้ว — ลงบัญชีโรงลูกชิ้นให้แล้ว" : "บันทึกแล้ว — ลงบัญชีตอนปิดยอดหน้า" + shopName);
      await load();
    } catch (er) { setMsg("บันทึกไม่ได้: " + errText(er)); }
    setBusy(false);
  };

  if (!d) return (
    <div className="card"><style>{WG_CSS}</style>
      <WgHead {...{ ent, setEnt, ym, stepMonth }} />
      {err ? <p className="red">โหลดไม่ได้: {err}</p> : <p className="muted">กำลังโหลด…</p>}
    </div>);

  const cols = d.emps.filter((x) => x.is_active || hasMonth(x.id)).sort((a, b) => (b.is_active - a.is_active) || empOrder(a, b)); // 15 ธ.ค. 2569: ลำดับตาม ▲▼
  const totals = cols.map((x) => { let days = 0, earn = 0; for (let i = 1; i <= nDays; i++) { const c = cell(x.id, dayOf(i)); if (c.s !== "no") { days++; earn += c.a; } } return { days, earn: r2(earn), owed: bal(x.id, nDays) }; });
  const E = r2(totals.reduce((t, x) => t + x.earn, 0)), O = r2(totals.filter((x) => x.owed > 0).reduce((t, x) => t + x.owed, 0)), X = r2(-totals.filter((x) => x.owed < 0).reduce((t, x) => t + x.owed, 0));
  return (
    <div className="card"><style>{WG_CSS}</style>
      <WgHead {...{ ent, setEnt, ym, stepMonth }} />
      <div className="wg-tools"><button className="ghost" onClick={() => setMng(true)}>จัดการพนักงาน</button>
        <span className="small muted">{shopName} · ทำงานอยู่ {d.emps.filter((x) => x.is_active).length} คน</span>
        {cols.length > 0 && <span style={{ marginLeft: "auto" }}><ZoomControls zoom={tz.zoom} setZoom={tz.setZoom} /></span>}</div>
      <div className="wg-legend">
        <span><i style={{ background: "var(--field)" }}>400</i>มา·จ่ายแล้ว</span><span><i style={{ color: "#B8560B", background: "#FFF0E0" }}>400</i>มา·ฝากไว้</span>
        <span><i style={{ color: "#1F5FA8", background: "#E7F0FB" }}>+รับ</i>รับเงินที่ฝากไว้</span><span><i style={{ color: "var(--red)", background: "#FCE8E6" }}>เบิก</i>เบิกล่วงหน้า</span>
        <span><i style={{ color: "var(--red)", background: "#FCE8E6" }}>หัก</i>หักคืนเงินเบิก</span><span><i style={{ color: "var(--faint)" }}>–</i>ไม่มา</span>
      </div>
      {!cols.length ? <p className="muted">{shopName}ยังไม่มีพนักงาน — กด "จัดการพนักงาน" เพื่อเพิ่ม</p> : (
        <div className="wg-wrap" ref={tz.ref} style={tz.style}><table>
          <thead><tr><th className="d">วันที่</th>{cols.map((x) => <th key={x.id} className={x.is_active ? "" : "off"}>{x.name}<small>{x.is_active ? fmt(A(x.rate)) + "/วัน" : "เลิกจ้าง"}</small></th>)}<th>ค่าแรงวันนี้</th><th>ออกจากลิ้นชัก</th><th>ฝาก<small>วันนี้</small></th></tr></thead>
          <tbody>{Array.from({ length: nDays }, (_, k) => k + 1).map((i) => {
            const dt = dayOf(i), lk = locked(dt); let tot = 0, cash = 0;
            const tds = cols.map((x) => { const c = cell(x.id, dt); if (c.s !== "no") tot += c.a;
              cash += (c.s === "paid" ? c.a : c.s === "ded" ? c.a - c.x : 0) + c.p;
              const { recv, adv } = split(x.id, i), isCur = cur && cur.e === x.id && cur.i === i;
              return <td key={x.id}><button className={`wg-c ${c.s}${isCur ? " cur" : ""}${lk ? " lk" : ""}`} onClick={() => setCur({ e: x.id, i })} aria-label={`${x.name} ${wgThDate(dt)}`}>
                {c.s === "no" ? <span className="no">–</span> : <span className="n">{fmt(c.a)}</span>}
                {c.s === "ded" && <span className="wg-t a">หัก {fmt(c.x)}</span>}{recv > 0 && <span className="wg-t p">+รับ {fmt(recv)}</span>}{adv > 0 && <span className="wg-t a">เบิก {fmt(adv)}</span>}
              </button></td>; });
            return <tr key={i} className={dt > today ? "fut" : dt === today ? "today" : ""}><td className="d">{i}<small>{WG_WD[new Date(Date.parse(dt + "T00:00:00Z")).getUTCDay()]}{lk ? " 🔒" : ""}</small></td>{tds}
              <td className="t">{tot ? fmt(r2(tot)) : ""}</td><td className="t">{cash ? fmt(r2(cash)) : ""}</td>
              {/* 14 ธ.ค. 2569: ฝากวันนี้ = ฝากเพิ่ม − รับเงินฝากคืน (ไม่นับเงินเบิกล่วงหน้า) */}
              {(() => { const dep = r2(cols.reduce((t, x) => { const c = cell(x.id, dt); return t + (c.s === "dep" ? c.a : 0) - split(x.id, i).recv; }, 0));
                return <td className={"t" + (dep < 0 ? " neg" : "")}>{dep ? fmt(dep) : ""}</td>; })()}</tr>; })}</tbody>
          <tfoot>
            <tr><td className="d">วันทำงาน</td>{totals.map((t, k) => <td key={k}>{t.days}</td>)}<td></td><td></td><td></td></tr>
            <tr><td className="d">ค่าแรงที่ได้</td>{totals.map((t, k) => <td key={k}>{fmt(t.earn)}</td>)}<td></td><td></td><td></td></tr>
            <tr><td className="d">ยังค้างจ่าย</td>{totals.map((t, k) => t.owed < 0 ? <td key={k} className="neg">ติดร้าน {fmt(-t.owed)}</td> : <td key={k}>{t.owed ? fmt(t.owed) : "–"}</td>)}<td></td><td></td><td></td></tr>
          </tfoot></table></div>)}
      <div className="wg-sum"><div><span>ค่าแรงทั้งเดือน ({shopName})</span><b>{fmt(E)}</b></div><div><span>ร้านยังค้างจ่าย (ฝากไว้)</span><b style={{ color: "#B8560B" }}>{fmt(O)}</b></div>
        <div><span>พนักงานติดร้าน (เบิก)</span><b className="red">{fmt(X)}</b></div></div>
      <p className="muted small">แตะช่องเพื่อเช็คชื่อ · จ่ายแล้ว = ออกจากลิ้นชักร้านวันนั้น · ฝากไว้ = ค้างจ่ายพนักงาน · รับเงิน = ออกจากลิ้นชักวันที่รับ (ส่วนที่เกินยอดฝาก = เบิกล่วงหน้า ตั้งเป็นลูกหนี้พนักงาน ไม่ใช่ค่าใช้จ่าย) · หักเบิก = ค่าแรงไปลดหนี้เบิก ส่วนที่เหลือจ่ายเงินสด · วันที่มี 🔒 ร้านล็อก/ปิดยอดแล้ว ต้องปลดล็อกที่หน้าร้านก่อน · พนักงานรายเดือนไม่อยู่ในตารางนี้</p>
      {cur && <WgCell key={cur.e + "|" + cur.i} emp={d.emps.find((x) => x.id === cur.e)} i={cur.i} dt={dayOf(cur.i)} c={cell(cur.e, dayOf(cur.i))} before={bal(cur.e, cur.i - 1)}
        shopName={shopName} lk={locked(dayOf(cur.i))} busy={busy} onClose={() => setCur(null)} onSave={(f) => saveCell(cur.e, cur.i, f)} />}
      {mng && <WgEmps ent={ent} shopName={shopName} d={d} hasMonth={hasMonth} bal={(id) => bal(id, nDays)} setMsg={setMsg} reload={load} onClose={() => setMng(false)} />}
    </div>
  );
}
function WgHead({ ent, setEnt, ym, stepMonth }) {
  const [y, m] = ym.split("-").map(Number);
  return (<>
    <h2>ตารางค่าแรง</h2>
    <div className="wg-tools">
      <div className="seg" style={{ marginLeft: 0, flexWrap: "wrap" }}>{WG_SHOPS.map(([k, n]) => <button key={k} className={ent === k ? "on" : ""} onClick={() => setEnt(k)}>{n}</button>)}</div>
      <div className="wg-mon"><button className="ghost sm" onClick={() => stepMonth(-1)} aria-label="เดือนก่อน">‹</button>
        <b>{["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"][m - 1]} {y + 543}</b>
        <button className="ghost sm" onClick={() => stepMonth(1)} aria-label="เดือนถัดไป">›</button></div>
    </div>
  </>);
}
/* การ์ดเช็คชื่อ 1 ช่อง (แบบเก่าที่บอสเลือก: 4 ปุ่ม) */
function WgCell({ emp, dt, c, before, shopName, lk, busy, onClose, onSave }) {
  const debt = before < 0;
  const [st, setSt] = useState(() => (c.s === "no" && debt ? "ded" : c.s));
  const [a, setA] = useState(() => String(c.s === "no" ? A(emp.rate) : c.a));
  const [x, setX] = useState(() => String(c.s === "ded" ? c.x : Math.min(A(emp.rate), Math.max(-before, 0))));
  const [p, setP] = useState(() => (c.p ? String(c.p) : ""));
  const dedOff = !debt && c.s !== "ded";
  const av = A(a), xv = Math.min(A(x), av), pv = A(p);
  const avail = Math.max(before + (st === "dep" ? av : st === "ded" ? xv : 0), 0);
  const save = () => {
    if (st !== "no" && !(av > 0)) return;
    onSave({ s: st, a: st === "no" ? 0 : av, x: st === "ded" ? xv : 0, p: pv });
  };
  return (
    <DragBox id="cell">
      <h2>{emp.name} · {wgThDate(dt)}</h2>
      <div className="sub">{shopName} · ค่าจ้างปกติ {fmt(A(emp.rate))} บาท/วัน</div>
      {lk && <div className="wg-warn">{shopName}{shopName === "ซัน" || shopName === "เกด" ? "ปิดยอด" : "ล็อก"}วันนี้แล้ว — ดูได้อย่างเดียว ต้องปลดล็อกที่หน้าร้านก่อน</div>}
      <div className="wg-opts">
        {[["no", "ไม่มา", ""], ["paid", "มา · จ่ายแล้ว", ""], ["dep", "มา · ฝากไว้", "dp"], ["ded", "มา · หักเบิก", "dd"]].map(([k, l, cl]) =>
          <button key={k} className={(st === k ? "on " : "") + cl} disabled={lk || (k === "ded" && dedOff)} onClick={() => setSt(k)}>{l}</button>)}
      </div>
      <div className="wg-row"><label>ค่าแรงวันนี้</label><WgNum value={a} onChange={setA} disabled={lk || st === "no"} /></div>
      <div className={"wg-owed" + (debt ? " debt" : "")}>{before > 0 ? `ฝากค้างไว้ก่อนวันนี้ ${fmt(before)} บาท` : debt ? `ติดร้าน (เบิกค้าง) ${fmt(-before)} บาท` : "ไม่มียอดฝากค้าง ไม่มีเบิกค้าง"}</div>
      {st === "ded" && <>
        <div className="wg-row"><label>หักคืนเงินเบิกวันนี้</label><WgNum value={x} onChange={setX} disabled={lk} /></div>
        <div className="wg-hint">จ่ายเงินสดวันนี้ {fmt(r2(av - xv))} บาท · หลังหักเหลือติดร้าน {fmt(Math.max(-(before + xv), 0))} บาท</div>
      </>}
      <div className="wg-row"><label>รับเงินวันนี้ (เบิกเงินที่ฝากไว้/เบิกล่วงหน้า)</label><WgNum value={p} onChange={setP} disabled={lk} /></div>
      <div className="wg-hint">{pv > avail ? `รับเงินที่ฝาก ${fmt(avail)} + เบิกล่วงหน้า ${fmt(r2(pv - avail))} บาท (ตั้งเป็นลูกหนี้พนักงาน)` : pv ? `รับเงินที่ฝาก ${fmt(pv)} บาท` : `รับได้จากยอดฝาก ${fmt(avail)} บาท · ใส่เกินนี้ = เบิกล่วงหน้า`}</div>
      <div className="wg-acts"><button className="ghost" onClick={onClose}>{lk ? "ปิด" : "ยกเลิก"}</button>{!lk && <button disabled={busy || (st !== "no" && !(av > 0))} onClick={save}>{busy ? "กำลังบันทึก…" : "บันทึก"}</button>}</div>
    </DragBox>
  );
}
/* จัดการพนักงาน: เพิ่ม · แก้ค่าจ้าง (มีผลวันที่ยังไม่เช็คชื่อ) · เลิกจ้าง/จ้างกลับ · ลบ (เฉพาะคนที่ไม่เคยมีประวัติ) */
function WgEmps({ ent, shopName, d, hasMonth, bal, setMsg, reload, onClose }) {
  const [sure, setSure] = useState(null), [nw, setNw] = useState({ name: "", rate: "" }), [w, setW] = useState(""), [rates, setRates] = useState({});
  const list = [...d.emps].sort((a, b) => (b.is_active - a.is_active) || empOrder(a, b));
  const act = list.filter((x) => x.is_active), [mv, setMv] = useState(false);
  // ▲▼ ย้ายแถว (คนที่ทำงานอยู่): สลับแล้วเขียนลำดับใหม่ 10, 20, 30 … เฉพาะคนที่เปลี่ยน
  const move = async (i, dir) => {
    const j = i + dir; if (mv || j < 0 || j >= act.length) return;
    const arr = [...act]; [arr[i], arr[j]] = [arr[j], arr[i]];
    setMv(true);
    try { for (let n = 0; n < arr.length; n++) if (arr[n].sort_order !== (n + 1) * 10) chk(await supabase.from("employees").update({ sort_order: (n + 1) * 10 }).eq("id", arr[n].id)); await reload(); }
    catch (er) { setW(errText(er)); }
    setMv(false);
  };
  const run = async (fn) => { try { await fn(); setSure(null); setW(""); await reload(); } catch (er) { setW(errText(er)); } };
  const used = async (id) => {
    if (d.usedBefore.has(id) || hasMonth(id)) return true;
    const n = await Promise.all(["staff_attendance", "staff_wage_payments", "staff_advances"].map((t) =>
      supabase.from(t).select("id", { count: "exact", head: true }).eq("employee_id", id).then(({ count, error }) => { if (error) throw error; return count || 0; })));
    return n.some((x) => x > 0);
  };
  const tap = async (k, x) => {
    if (k === "on") return run(async () => chk(await supabase.from("employees").update({ is_active: true }).eq("id", x.id)));
    const id = k + ":" + x.id;
    if (sure !== id) {
      setSure(id); const b = bal(x.id);
      if (k === "off") setW(b > 0 ? `${x.name}ยังมีเงินฝากค้าง ${fmt(b)} บาท — จ่ายให้ก่อน หรือแตะ "ยืนยันเลิกจ้าง" อีกครั้ง` : b < 0 ? `${x.name}ยังติดร้าน ${fmt(-b)} บาท (เงินเบิก) — แตะ "ยืนยันเลิกจ้าง" อีกครั้งถ้าจะเลิกจ้างเลย` : `แตะ "ยืนยันเลิกจ้าง" อีกครั้ง`);
      else { if (await used(x.id)) { setSure(null); setW(`${x.name}มีประวัติแล้ว ลบไม่ได้ — ใช้ "เลิกจ้าง" แทน`); } else setW(`ลบ ${x.name} ถาวร? แตะ "ยืนยันลบ" อีกครั้ง`); }
      return;
    }
    if (k === "off") return run(async () => chk(await supabase.from("employees").update({ is_active: false }).eq("id", x.id)));
    if (k === "del") return run(async () => chk(await supabase.from("employees").delete().eq("id", x.id)));
  };
  const saveRate = (x) => { const v = A(rates[x.id]); if (!(v > 0) || v === A(x.rate)) return; run(async () => chk(await supabase.from("employees").update({ rate: v }).eq("id", x.id))); };
  const add = () => {
    const name = nw.name.trim(), rate = A(nw.rate);
    if (!name || !(rate > 0)) return setW("ใส่ชื่อและค่าจ้างต่อวันก่อน");
    if (d.emps.some((x) => x.name === name)) return setW(`มีชื่อ ${name} ใน${shopName}แล้ว`);
    run(async () => { chk(await supabase.from("employees").insert({ entity: ent, name, pay_type: "daily", rate, is_active: true })); setNw({ name: "", rate: "" }); setMsg(`เพิ่ม ${name} แล้ว`); });
  };
  return (
    <DragBox id="emps">
      <h2>พนักงาน{shopName}</h2>
      <div className="sub">แก้ค่าจ้างแล้วมีผลกับวันที่ยังไม่ได้เช็คชื่อ · วันที่ลงไปแล้วคงค่าแรงเดิม</div>
      {!list.length && <p className="muted">ยังไม่มีพนักงาน</p>}
      {list.map((x) => { const b = bal(x.id), s = b > 0 ? `ฝากค้าง ${fmt(b)}` : b < 0 ? `ติดร้าน ${fmt(-b)}` : "";
        const ai = act.indexOf(x);
        return <div key={x.id} className={"wg-emp" + (x.is_active ? "" : " off")}>
          <div className="wg-mv">{ai >= 0 && <><button className="ghost" aria-label={"เลื่อนขึ้น " + x.name} disabled={mv || ai === 0} onClick={() => move(ai, -1)}>▲</button>
            <button className="ghost" aria-label={"เลื่อนลง " + x.name} disabled={mv || ai === act.length - 1} onClick={() => move(ai, 1)}>▼</button></>}</div>
          <div className="nm">{x.name}<small>{x.is_active ? "ทำงานอยู่" : "เลิกจ้างแล้ว"}{s ? " · " + s : ""}</small></div>
          <WgNum value={rates[x.id] ?? String(A(x.rate))} onChange={(v) => setRates({ ...rates, [x.id]: v })} onBlur={() => saveRate(x)} disabled={!x.is_active} />
          <div className="wg-btns">{x.is_active ? <button className={"ghost" + (sure === "off:" + x.id ? " sure" : "")} onClick={() => tap("off", x)}>{sure === "off:" + x.id ? "ยืนยันเลิกจ้าง" : "เลิกจ้าง"}</button>
            : <button className="ghost" onClick={() => tap("on", x)}>จ้างกลับ</button>}
            <button className={"ghost red" + (sure === "del:" + x.id ? " sure" : "")} onClick={() => tap("del", x)}>{sure === "del:" + x.id ? "ยืนยันลบ" : "ลบ"}</button></div>
        </div>; })}
      {w && <div className="wg-warn">{w}</div>}
      <div className="wg-add"><input placeholder="ชื่อพนักงานใหม่" value={nw.name} onChange={(e) => setNw({ ...nw, name: e.target.value })} />
        <WgNum value={nw.rate} onChange={(v) => setNw({ ...nw, rate: v })} placeholder="ค่าจ้าง/วัน" /><button onClick={add}>เพิ่ม</button></div>
      <p className="muted small">ลบได้เฉพาะคนที่ยังไม่เคยมีวันทำงาน · มีประวัติแล้วให้ "เลิกจ้าง" (ประวัติยังอยู่ จ้างกลับได้)</p>
      <div className="wg-acts"><button onClick={onClose}>เสร็จ</button></div>
    </DragBox>
  );
}

/* ── เมนู ค่าแรง (6 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 23:00): สรุปค่าแรงทุกร้าน ดูอย่างเดียว · กรอกที่หน้าร้านแต่ละร้าน
   ทุกร้านรวมโรงลูกชิ้น (ตั้งแต่ 8 ธ.ค. 2569) = staff_attendance (+ ฝากไว้ − staff_wage_payments − เบิก + หักเบิก) · ดึงทีละ 1,000 แถว + นับเทียบ */
function WageTab({ date, setMsg }) {
  const from = monthStart(date), to = monthEnd(date), ym = date.slice(0, 7);
  const [d, setD] = useState(null), [err, setErr] = useState("");
  useEffect(() => {
    let live = true; setD(null); setErr("");
    (async () => {
      const [emps, att, defAll, payAll, advAll, dedAll] = await Promise.all([
        fetchAll("employees", "id,entity,name,is_active"),
        fetchAll("staff_attendance", "id,entity,employee_id,amount", (q) => q.gte("work_date", from).lte("work_date", to)),
        fetchAll("staff_attendance", "id,employee_id,amount", (q) => q.eq("deferred", true).lte("work_date", date)),
        fetchAll("staff_wage_payments", "id,employee_id,amount", (q) => q.lte("pay_date", date)),
        fetchAll("staff_advances", "id,employee_id,amount", (q) => q.lte("advance_date", date)),
        fetchAll("staff_attendance", "id,employee_id,advance_deducted", (q) => q.gt("advance_deducted", 0).lte("work_date", date)),
      ]);
      const P = {}; // คน: { name, ent, days, wage, owed }
      const get = (id, name, ent) => P[id] || (P[id] = { id, name, ent, days: 0, wage: 0, owed: 0 });
      const eById = Object.fromEntries(emps.map((e) => [e.id, e]));
      for (const a of att) { const e = eById[a.employee_id]; if (!e) continue; const x = get(e.id, e.name, a.entity); x.days += 1; x.wage = r2(x.wage + A(a.amount)); }
      for (const a of defAll) { const e = eById[a.employee_id]; if (e) { const x = get(e.id, e.name, e.entity); x.owed = r2(x.owed + A(a.amount)); } }
      for (const p of payAll) { const e = eById[p.employee_id]; if (e) { const x = get(e.id, e.name, e.entity); x.owed = r2(x.owed - A(p.amount)); } }
      // 8 ธ.ค. 2569: เบิกล่วงหน้า (ลบ) · หักเบิกจากค่าแรง (บวก) — ติดลบ = พนักงานติดร้าน
      for (const p of advAll) { const e = eById[p.employee_id]; if (e) { const x = get(e.id, e.name, e.entity); x.owed = r2(x.owed - A(p.amount)); } }
      for (const p of dedAll) { const e = eById[p.employee_id]; if (e) { const x = get(e.id, e.name, e.entity); x.owed = r2(x.owed + A(p.advance_deducted)); } }
      const people = Object.values(P).filter((x) => x.days || x.wage || Math.abs(x.owed) > 0.004);
      if (live) setD(people);
    })().catch((e) => { if (live) setErr(errText(e)); });
    return () => { live = false; };
  }, [date]);
  if (err) return <p className="red pad">โหลดค่าแรงไม่ได้: {err}</p>;
  if (!d) return <p className="muted pad">กำลังโหลด…</p>;
  const order = ENTS.map(([k]) => k);
  const shops = ENTS.map(([k, n]) => { const xs = d.filter((x) => x.ent === k);
    return { k, n, people: xs.filter((x) => x.days).length, days: xs.reduce((s, x) => s + x.days, 0), wage: r2(xs.reduce((s, x) => s + x.wage, 0)), owed: r2(xs.reduce((s, x) => s + x.owed, 0)) }; });
  const T = shops.reduce((t, x) => ({ days: t.days + x.days, wage: r2(t.wage + x.wage), owed: r2(t.owed + x.owed) }), { days: 0, wage: 0, owed: 0 });
  const people = [...d].sort((a, b) => order.indexOf(a.ent) - order.indexOf(b.ent) || b.wage - a.wage || a.name.localeCompare(b.name, "th"));
  return (
    <>
      <WageGrid date={date} setMsg={setMsg} />
      <div className="card">
        <h2>สรุปค่าแรงทุกร้าน เดือน {ym} <span className="tag">ดูอย่างเดียว</span></h2>
        <div className="scroll"><table className="grid"><thead><tr><th>ร้าน</th><th>คน</th><th>วันคนทำงาน</th><th>ค่าแรงเดือนนี้</th><th>ฝากไว้ค้างจ่าย</th></tr></thead>
          <tbody>{shops.map((x) => (
            <tr key={x.k} className={x.days || x.owed ? "" : "muted"}><td className="nw">{x.n}</td><td className="r">{x.people || ""}</td><td className="r">{x.days || ""}</td>
              <td className="r">{x.wage ? fmt(x.wage, 2) : "—"}</td><td className={"r " + (x.owed > 0.004 ? "red b" : "")}>{Math.abs(x.owed) > 0.004 ? fmt(x.owed, 2) : ""}</td></tr>))}</tbody>
          <tfoot><tr><td>รวม</td><td></td><td className="r">{T.days || ""}</td><td className="r b">{fmt(T.wage, 2)}</td><td className={"r " + (T.owed > 0.004 ? "red b" : "")}>{Math.abs(T.owed) > 0.004 ? fmt(T.owed, 2) : ""}</td></tr></tfoot></table></div>
        <p className="muted small">ค่าแรงเดือนนี้ = ทั้งเดือน {ym} · ฝากไว้ค้างจ่าย = ยอดค้างสะสมถึงวันที่ {date.slice(8)}/{date.slice(5, 7)} · โรงลูกชิ้นนับตั้งแต่ 1 ธ.ค. 2569 (ระบบค่าแรงหน้า FT เดิมเลิกใช้แล้ว)</p>
      </div>
      <div className="card">
        <h2>รายคน</h2>
        {!people.length ? <p className="muted">เดือนนี้ยังไม่มีการเช็คชื่อ</p> : (
          <div className="scroll"><table className="grid"><thead><tr><th>ชื่อ</th><th>ร้าน</th><th>มา (วัน)</th><th>ค่าแรง</th><th>ค้างจ่าย</th></tr></thead>
            <tbody>{people.map((x) => (
              <tr key={x.id}><td className="nw">{x.name}</td><td className="nw">{ENT_NAME[x.ent]}</td><td className="r">{x.days || ""}</td><td className="r">{x.wage ? fmt(x.wage, 2) : ""}</td>
                <td className={"r " + (x.owed > 0.004 ? "red b" : "")}>{Math.abs(x.owed) > 0.004 ? fmt(x.owed, 2) : ""}</td></tr>))}</tbody></table></div>)}
        <p className="muted small">ค้างจ่าย ติดลบ = พนักงานติดร้าน (เบิกล่วงหน้า) · กรอกได้ที่ตารางค่าแรงด้านบน หรือหน้าร้านแต่ละร้านเหมือนเดิม (โรงลูกชิ้น: กรอกที่ตารางด้านบนเท่านั้น)</p>
      </div>
    </>
  );
}

function IcTab({ date, setMsg }) {
  const [d, setD] = useState(null), [err, setErr] = useState(""), [pay, setPay] = useState(null), [busy, setBusy] = useState(false);
  const [pair, setPair] = useState(null), [items, setItems] = useState(null);
  const load = useCallback(async () => {
    setErr("");
    try {
      const [bal, pays, ents, its] = await Promise.all([
        supabase.rpc("ic_balances", { p_to: date }).then(chk),
        fetchAll("inv_ic_payments", "*", (q) => q, "pay_date"),
        fetchAll("inv_entity_accounts", "entity,bank_account", (q) => q, "entity"),
        fetchAll("inv_items", "id,name,unit"),
      ]);
      setD({ bal, pays: pays.sort((a, b) => b.pay_date.localeCompare(a.pay_date) || b.created_at.localeCompare(a.created_at)),
        bank: Object.fromEntries(ents.map((e) => [e.entity, !!e.bank_account])), itemById: Object.fromEntries(its.map((i) => [i.id, i])) });
    } catch (e) { setErr(errText(e)); }
  }, [date]);
  useEffect(() => { setD(null); load(); }, [load]);
  // รายการของที่ร้านลูกหนี้เอาจากร้านเจ้าหนี้ (ทุกวัน · ทีละ 1,000 แถว)
  useEffect(() => {
    if (!pair) return setItems(null);
    setItems(null);
    let live = true;
    (async () => {
      const ps = await fetchAll("inv_purchases", "id,purchase_date,item_id,qty,amount,note",
        (q) => q.eq("paid_from", IC).eq("paid_entity", pair.creditor).in("for_loc", ENT_LOCS[pair.debtor]).lte("purchase_date", date));
      const rows = ps.map((p) => { const it = d?.itemById[p.item_id] || {};
        return { id: p.id, date: p.purchase_date, label: `${it.name || ""} ${fmt(p.qty)} ${it.unit || ""}`, note: p.note, amount: A(p.amount) }; });
      // ลูกชิ้นจากโรงลูกชิ้น (ใบ FP- ในสมุดร้านที่ค้าง ลงจากหน้าขาย FT ราคาส่ง — 3 ธ.ค. 2569)
      if (pair.creditor === "FT") {
        const js = await fetchAll("journal_entries", "id,entry_date,description,journal_lines(account_code,debit,credit)",
          (q) => q.eq("entity", pair.debtor).like("voucher_no", "FP-%").lte("entry_date", date));
        for (const j of js) {
          const amt = r2((j.journal_lines || []).filter((l) => /^210\d-/.test(l.account_code)).reduce((t, l) => t + A(l.credit) - A(l.debit), 0));
          const m = /^(.*?)\s*\(ราคาส่ง[^)]*\):\s*(.*)$/.exec(j.description || "");
          rows.push({ id: j.id, date: j.entry_date, label: m ? m[2] : j.description, note: (m ? m[1] : "") + " · ราคาส่ง", amount: amt });
        }
      }
      if (live) setItems(rows.sort((a, b) => b.date.localeCompare(a.date)));
    })().catch((e) => setErr(errText(e)));
    return () => { live = false; };
  }, [pair, date, d]);
  if (err) return <p className="red pad">{err} <button className="link" onClick={load}>ลองใหม่</button></p>;
  if (!d) return <p className="muted pad">กำลังโหลด…</p>;
  const rows = d.bal.filter((b) => Math.abs(A(b.owed)) > 0.004 || Math.abs(A(b.mirror)) > 0.004)
    .sort((a, b) => A(b.owed) - A(a.owed));
  const viaOpts = (ent) => [["cash", "เงินสด"], ...(d.bank[ent] ? [["bank", "ธนาคาร"]] : [])];
  const save = async () => {
    setErr("");
    const amt = A(pay.amt), row = rows.find((b) => b.debtor === pay.debtor && b.creditor === pay.creditor);
    if (!(amt > 0)) return window.alert("ใส่จำนวนเงิน");
    if (row && amt > A(row.owed) + 0.004) return window.alert(`เกินยอดค้าง (${fmt(row.owed, 2)} บาท)`);
    setBusy(true);
    try {
      chk(await supabase.from("inv_ic_payments").insert({ pay_date: date, payer: pay.debtor, payee: pay.creditor, amount: r2(amt),
        payer_via: pay.out, payee_via: pay.in, note: pay.note.trim() || null }));
      setPay(null); setMsg("บันทึกจ่ายคืนแล้ว"); await load();
    } catch (e) { window.alert(errText(e)); }
    setBusy(false);
  };
  const del = async (y) => {
    if (!window.confirm(`ลบการจ่ายคืน ${ENT_NAME[y.payer]} → ${ENT_NAME[y.payee]} ${fmt(y.amount, 2)} บาท (${dm(y.pay_date)}) ? ยอดหนี้จะกลับไปค้าง`)) return;
    try { chk(await supabase.from("inv_ic_payments").delete().eq("id", y.id)); setMsg("ลบแล้ว"); await load(); }
    catch (e) { window.alert(errText(e)); }
  };
  const VIA = { cash: "เงินสด", bank: "ธนาคาร" };
  return (
    <>
      <div className="card">
        <h2>หนี้ระหว่างร้าน <span className="muted small">ณ สิ้นวัน {dm(date)}</span></h2>
        {!rows.length ? <p className="muted">ไม่มีหนี้ค้างระหว่างร้าน</p> : (
          <div className="scroll"><table className="grid">
            <thead><tr><th>ร้านที่ค้าง</th><th>ค้างร้าน</th><th>ยอดค้าง</th><th></th></tr></thead>
            <tbody>{rows.map((b) => { const k = b.debtor + ">" + b.creditor, odd = Math.abs(A(b.owed) - A(b.mirror)) > 0.004, open = pay && pay.debtor === b.debtor && pay.creditor === b.creditor;
              return (
                <React.Fragment key={k}>
                  <tr><td>{ENT_NAME[b.debtor]}</td><td>{ENT_NAME[b.creditor]}</td>
                    <td className="r b">{fmt(b.owed, 2)}{odd && <div className="small red">ฝั่ง{ENT_NAME[b.creditor]}บันทึกลูกหนี้ {fmt(b.mirror, 2)} — ไม่ตรงกัน</div>}</td>
                    <td className="nw">{A(b.owed) > 0.004 && <button className="link" onClick={() => setPay({ debtor: b.debtor, creditor: b.creditor, amt: String(r2(A(b.owed))), out: "cash", in: "cash", note: "" })}>จ่ายคืน</button>}
                      <button className="link" onClick={() => setPair(pair && pair.debtor === b.debtor && pair.creditor === b.creditor ? null : { debtor: b.debtor, creditor: b.creditor })}>ของที่เอาไป</button></td></tr>
                  {open && <tr><td colSpan={4} style={{ background: "var(--warn)" }}>
                    <div className="row">
                      <label>จ่ายคืนวันที่ {dm(date)} (บาท)<Num value={pay.amt} onChange={(v) => setPay({ ...pay, amt: v })} w="8em" /></label>
                      <label>{ENT_NAME[b.debtor]}จ่ายจาก<select value={pay.out} onChange={(e) => setPay({ ...pay, out: e.target.value })}>{viaOpts(b.debtor).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                      <label>{ENT_NAME[b.creditor]}รับเข้า<select value={pay.in} onChange={(e) => setPay({ ...pay, in: e.target.value })}>{viaOpts(b.creditor).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                      <label style={{ flex: "1 1 120px" }}>หมายเหตุ<input value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} style={{ width: "100%" }} /></label>
                    </div>
                    <div className="row"><button disabled={busy} onClick={save}>{busy ? "กำลังบันทึก…" : "บันทึกจ่ายคืน"}</button><button className="ghost" onClick={() => setPay(null)}>ยกเลิก</button></div>
                  </td></tr>}
                </React.Fragment>); })}</tbody>
          </table></div>)}
        <p className="small muted">ยอดค้างมาจากของที่ลงด้วย "ใช้เงิน: เอาจากร้านอื่น" (คิดราคาทุน) หักที่จ่ายคืนแล้ว · จ่ายคืนแล้วระบบลงเงินออกจากร้านที่ค้าง และเงินเข้าร้านที่ได้คืนให้เอง (ขึ้นในหน้ารายวันของร้านนั้น) · จ่ายบางส่วนได้</p>
      </div>
      {pair && <div className="card">
        <div className="bar"><h2 style={{ margin: 0 }}>{ENT_NAME[pair.debtor]}เอาของจาก{ENT_NAME[pair.creditor]}</h2>
          <button className="link" style={{ marginLeft: "auto" }} onClick={() => setPair(null)}>ปิด</button></div>
        {!items ? <p className="muted">กำลังโหลด…</p> : !items.length ? <p className="muted">ยังไม่มีรายการ (ยอดอาจมาจากการลงบัญชีแบบเดิม)</p> : (
          <div className="scroll"><table className="grid">
            <thead><tr><th>วันที่</th><th>รายการ</th><th>ยอด</th></tr></thead>
            <tbody>{items.map((p) => <tr key={p.id}><td className="nw">{dm(p.date)}</td><td>{p.label}{p.note ? <div className="small muted">{p.note}</div> : null}</td>
              <td className={"r" + (p.amount < 0 ? " red" : "")}>{fmt(p.amount, 2)}</td></tr>)}</tbody>
            <tfoot><tr><td colSpan={2}>รวม {items.length} รายการ</td><td className="r">{fmt(items.reduce((t, p) => t + A(p.amount), 0), 2)}</td></tr></tfoot>
          </table></div>)}
        {items && (() => { // ตรวจ: ของที่เอาไป − จ่ายคืนแล้ว ต้องเท่ากับยอดค้าง
          const got = r2(items.reduce((t, p) => t + A(p.amount), 0));
          const paid = r2(d.pays.filter((y) => y.payer === pair.debtor && y.payee === pair.creditor && y.pay_date <= date).reduce((t, y) => t + A(y.amount), 0));
          const b = d.bal.find((x) => x.debtor === pair.debtor && x.creditor === pair.creditor), owed = A(b?.owed);
          const ok = Math.abs(r2(got - paid) - owed) < 0.005;
          return <p className={"small " + (ok ? "muted" : "red")}>ของที่เอาไป {fmt(got, 2)} − จ่ายคืนแล้ว {fmt(paid, 2)} = {fmt(r2(got - paid), 2)}
            {ok ? " ตรงกับยอดค้าง" : ` — ไม่ตรงกับยอดค้าง ${fmt(owed, 2)} (ส่วนต่างอาจมาจากการลงบัญชีแบบเดิม/ใบปรับยอด)`}</p>; })()}
        <p className="small muted">แก้/ลบรายการที่เมนูซื้อของ (วันที่ของรายการนั้น){pair.creditor === "FT" ? " · ลูกชิ้นแก้ที่หน้าขายโรงลูกชิ้น" : ""}</p>
      </div>}
      <div className="card">
        <h2>ประวัติจ่ายคืน</h2>
        {!d.pays.length ? <p className="muted">ยังไม่มีการจ่ายคืน</p> : (
          <div className="scroll"><table className="grid">
            <thead><tr><th>วันที่</th><th>ใครจ่ายใคร</th><th>ยอด</th><th>จ่ายจาก → รับเข้า</th><th></th></tr></thead>
            <tbody>{d.pays.map((y) => <tr key={y.id}><td className="nw">{dm(y.pay_date)}</td>
              <td>{ENT_NAME[y.payer]} → {ENT_NAME[y.payee]}{y.note ? <div className="small muted">{y.note}</div> : null}</td>
              <td className="r">{fmt(y.amount, 2)}</td><td className="nw">{VIA[y.payer_via]} → {VIA[y.payee_via]}</td>
              <td><button className="link red" onClick={() => del(y)}>ลบ</button></td></tr>)}</tbody>
          </table></div>)}
      </div>
    </>
  );
}

/* ── เมนูสต๊อก (27 พ.ย. 2569 บอสหนึ่ง "แก้เลย"): รายการของในคลังกลาง · แตะชื่อ → เลือกร้าน + จำนวน → ย้าย / ของเสีย ──
   ย้ายไปร้าน = ร้านนั้นใช้ไปแล้ว (ต้นทุนร้านตามราคาเฉลี่ย) เหมือนการเบิกเดิม (inv_moves kind draw) */
const MOVE_TO = [["ls", "ร้านลาบ"], ["ns", "ก๋วยเตี๋ยว"], ["factory", "โรงลูกชิ้น"], ["gbs", "ซัน"], ["gbk", "เกด"], ["home", "บ้าน"]];
// 19 ธ.ค. 2569 บอสหนึ่ง "ก" แก้เลย: ย้ายจากร้านอื่น (เดิมต้องลงหน้ารายจ่าย "เอาจากร้านอื่น") → inv_purchases paid_from ic คิดราคาทุนเฉลี่ย ตั้งหนี้ระหว่างร้าน คลังกลางไม่ลด
const MOVE_FROM = [["main", "คลังกลาง"], ["ls", "ร้านลาบ"], ["ns", "ก๋วยเตี๋ยว"], ["factory", "โรงลูกชิ้น"], ["gbs", "ซัน"], ["gbk", "เกด"]];
const moveToFor = (from) => (from === "main" ? MOVE_TO : MOVE_TO.filter(([k]) => k !== from && LOC_ENT[k]));
/* ── ประวัติสินค้า (8 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 15:47) — ปุ่ม "ดูประวัติ" ในหน้าสต๊อก
   ทุกรายการของสินค้านี้ในเดือนที่เลือก เรียงวันที่: ซื้อ (ทุกที่ รวมซื้อให้ร้านตรง) · ย้าย · ของเสีย · ปรับยอด/นับ · ผลิต
   รายการล่าสุดอยู่บนสุด ยกมาต้นเดือนอยู่ล่างสุด (23 ธ.ค. 2569) · ยอดยกมาต้นเดือน + คงเหลือคลังกลางหลังแต่ละรายการ (คิดแบบเดียวกับ inv_main_stock) · ดึงทีละ 1,000 แถว + นับเทียบ (fetchAll) */
const HIST_KIND = { draw: "ย้าย", return: "คืน", transfer: "ส่งต่อ", adjust: "ปรับยอด/นับ", produce: "ผลิต", waste: "ของเสีย", use: "ใช้ทำของ", sale: "ขาย" };
/* เลือกหน่วยที่แสดง (23 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 12:56 · inv_items.show_pack sql/65): หน่วยซื้อ (ถุง/ลัง) หรือหน่วยเล็ก (กก./ขวด)
   แค่การแสดงผล ข้อมูลเก็บเป็นหน่วยเล็กเสมอ · จำต่อสินค้าในฐานข้อมูล (ทุกเครื่องเห็นตรงกัน) · f = ตัวหาร/ตัวคูณ, u = ชื่อหน่วย */
const canPack = (it) => !!(it && it.buy_unit && A(it.pack_qty) > 1);
const viewOf = (it, pk = it?.show_pack) => (canPack(it) && pk ? { f: A(it.pack_qty), u: it.buy_unit, pk: true } : { f: 1, u: it?.unit || "", pk: false });
const qv = (it, q, pk) => fmt(A(q) / viewOf(it, pk).f);
async function setView(it, pk) {   // เปลี่ยนหน้าจอทันที แล้วค่อยบันทึก · บันทึกไม่ได้ = กลับค่าเดิม
  const old = it.show_pack; it.show_pack = pk;
  try { chk(await supabase.from("inv_items").update({ show_pack: pk }).eq("id", it.id)); }
  catch (e) { it.show_pack = old; window.alert("บันทึกหน่วยที่แสดงไม่ได้: " + errText(e)); }
}
/* หน่วยที่แตะสลับได้ หน้าสต๊อก (23 ธ.ค. 2569 บอสหนึ่ง "ก แก้เลย" 16:06): แตะตรงไหนก็เปลี่ยนทั้งการ์ด แบบเดียวกับหน้ารายจ่าย */
function UnitTap({ it, u, onTap }) {
  return canPack(it) && onTap ? <button type="button" className="qu sw" title={`แตะเพื่อสลับ ${it.buy_unit}/${it.unit}`} onClick={onTap}>{u}</button> : <>{u}</>;
}
const locName = (k) => (k ? LOC_NAME[k] || (k === "s1" ? "ส.1" : k) : "");
/* ของเหลือ + ประวัติล่าสุด ใต้ชื่อสินค้าหน้ารายจ่าย (22 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 19:33)
   ซื้อ/ย้าย/ของเสีย/ปรับยอด 5 รายการล่าสุด ถึงวันที่เลือก · "ดูประวัติทั้งหมด" = ตารางรายเดือน ItemHistory */
const PEEK_N = 5, USED_LOC = ["ls", "ns", "factory"];   // ซื้อให้ร้านพวกนี้ตรง = นับว่าใช้หมดวันนั้น (ไม่มียอดเหลือ เว้นแต่นับของเหลือที่ร้าน)
function ItemPeek({ it, data, q, pk }) {
  const [h, setH] = useState(null), [err, setErr] = useState(""), [all, setAll] = useState(false);
  const vw = viewOf(it, pk);
  const noStock = serviceCat(data, it.category) || homeOnlyCat(data, it.category);
  useEffect(() => {
    let live = true; setErr("");
    const top = (t, col, d) => supabase.from(t).select(col).eq("item_id", it.id).lte(d, data.date).order(d, { ascending: false }).order("created_at", { ascending: false }).limit(PEEK_N);
    Promise.all([
      top("inv_purchases", "id,purchase_date,qty,unit_price,amount,for_loc,paid_from,paid_entity,vendor_name,note,created_at", "purchase_date"),
      top("inv_moves", "id,move_date,kind,qty,from_loc,to_loc,source,note,created_at,amount,customer", "move_date"),
    ]).then(([p, m]) => { if (!live) return;
      setH([...chk(p).map((x) => ({ id: "p" + x.id, d: x.purchase_date, t: x.created_at || "", x, buy: true })), ...chk(m).map((x) => ({ id: "m" + x.id, d: x.move_date, t: x.created_at || "", x }))]
        .sort((a, b) => b.d.localeCompare(a.d) || b.t.localeCompare(a.t)).slice(0, PEEK_N));
    }).catch((e) => live && setErr(errText(e)));
    return () => { live = false; };
  }, [it.id, data]);
  const s = q || {}, inMain = !!data.stockById[it.id], places = STOCK_COLS.filter(([k]) => s[k] || (k === "main" && inMain));
  const used = (h || []).some((e) => e.buy && USED_LOC.includes(e.x.for_loc) && !s[e.x.for_loc]);
  const line = (e) => { const x = e.x;
    if (e.buy) return x.paid_from === IC ? ["ย้าย", `${ENT_NAME[x.paid_entity] || x.paid_entity} → ${locName(x.for_loc)}`] : ["ซื้อ", `${x.vendor_name ? x.vendor_name + " → " : "ให้"}${locName(x.for_loc)}`];
    return [x.source === "make" && x.kind === "produce" ? "ทำเอง" : HIST_KIND[x.kind] || x.kind, x.from_loc && x.to_loc ? `${locName(x.from_loc)} → ${locName(x.to_loc)}` : x.kind === "sale" ? `${x.customer || "ลูกค้า"} · ${fmt(x.amount, 2)} บ.` : locName(x.to_loc || x.from_loc)]; };
  return (
    <div className="qpeek">
      {!noStock && <div className="qpk-s"><span className="muted">เหลือในสต๊อก</span> {places.length ? places.map(([k, n], i) => <Fragment key={k}>{i > 0 && " · "}<b className={s[k] > 0 ? "" : "red"}>{n} {s[k] ? `${fmt(s[k] / vw.f)} ${vw.u}` : "หมด"}</b>
        {data.gbClosed && k in data.gbClosed && !data.gbClosed[k] && <span className="red small"> (ยังไม่ปิดยอด)</span>}</Fragment>) : <b>ไม่มีสต๊อก</b>}
        {used && <span className="small muted"> · ที่ซื้อให้ร้านตรง นับว่าใช้หมดแล้ว</span>}</div>}
      {err ? <p className="red small">โหลดประวัติไม่ได้: {err}</p> : !h ? <p className="muted small">กำลังโหลดประวัติ…</p> : !h.length ? <p className="muted small">ยังไม่มีประวัติซื้อ/ย้าย</p> : !all && (
        <table className="qpk-t"><tbody>{h.map((e) => { const [k, t] = line(e), minus = e.x.kind === "waste" || e.x.kind === "sale" || (e.x.kind === "adjust" && e.x.from_loc && !e.x.to_loc); return (
          <tr key={e.id}><td className="nw muted">{dTH(e.d)}</td><td className={"nw b" + (k === "ซื้อ" ? "" : k === "ของเสีย" ? " red" : " mv")}>{k}</td><td>{t}{e.x.note ? <div className="small muted">{e.x.note}</div> : null}</td>
            <td className="r nw"><b>{minus ? "−" : ""}{fmt(A(e.x.qty) / vw.f)}</b> {vw.u}</td><td className="r nw muted">{e.buy && e.x.unit_price != null ? "× " + fmt(A(e.x.unit_price) * vw.f, 2) : ""}</td><td className="r nw">{e.buy ? fmt(e.x.amount, 2) : ""}</td></tr>); })}</tbody></table>)}
      {h && h.length > 0 && <button type="button" className="link small" onClick={() => setAll(!all)}>{all ? "ปิดประวัติทั้งหมด" : "ดูประวัติทั้งหมด"}</button>}
      {all && <ItemHistory item={it} date={data.date} pk={pk} />}
    </div>);
}
function ItemHistory({ item, date, pk, onUnit }) {
  const vw = viewOf(item, pk);
  const [mon, setMon] = useState(monthStart(date)), [h, setH] = useState(null), [err, setErr] = useState("");
  const shift = (n) => { const [y, m] = mon.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); setMon(d.toISOString().slice(0, 10)); };
  useEffect(() => {
    let live = true; setH(null); setErr("");
    const end = monthEnd(mon);
    Promise.all([
      fetchAll("inv_purchases", "id,purchase_date,qty,unit_price,amount,vat_amount,for_loc,paid_from,paid_entity,vendor_name,note,created_at", (q) => q.eq("item_id", item.id).lte("purchase_date", end)),
      fetchAll("inv_moves", "id,move_date,kind,qty,from_loc,to_loc,source,note,created_at,amount,customer", (q) => q.eq("item_id", item.id).lte("move_date", end)),
    ]).then(([ps, ms]) => {
      if (!live) return;
      const ev = [
        ...ps.map((p) => ({ id: "p" + p.id, d: p.purchase_date, t: p.created_at, kind: "buy", qty: A(p.qty), main: p.for_loc === "main" ? A(p.qty) : 0, p })),
        ...ms.map((m) => ({ id: "m" + m.id, d: m.move_date, t: m.created_at, kind: m.kind, qty: A(m.qty),
          main: (m.to_loc === "main" ? A(m.qty) : 0) - (m.from_loc === "main" ? A(m.qty) : 0), m })),
      ].sort((a, b) => (a.d + (a.t || "")).localeCompare(b.d + (b.t || "")));
      let bal = 0; const rows = [];
      for (const e of ev) { bal = r2(bal + e.main); if (e.d >= mon) rows.push({ ...e, bal }); }
      const open = r2(ev.filter((e) => e.d < mon).reduce((t, e) => t + e.main, 0));
      setH({ open, rows });
    }).catch((e) => live && setErr(errText(e)));
    return () => { live = false; };
  }, [item.id, mon]);
  const [y, m] = mon.split("-").map(Number);
  const TH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  const dd = (d) => `${+d.slice(8)} ${TH[+d.slice(5, 7) - 1]}`;
  const what = (e) => {
    if (e.kind === "buy") { const p = e.p;
      if (p.paid_from === IC) return <>ย้าย {ENT_NAME[p.paid_entity] || p.paid_entity} → {locName(p.for_loc)} <span className="small muted">(ตั้งหนี้ระหว่างร้าน)</span><div className="small muted">ราคาทุน {fmt(A(p.unit_price) * vw.f, 2)}/{vw.u} = {fmt(p.amount, 2)} บ.{p.note ? " · " + p.note : ""}</div></>;
      return <>ซื้อ{p.vendor_name ? " จาก" + p.vendor_name : ""} · ให้{locName(p.for_loc)}<div className="small muted">{fmt(A(p.unit_price) * vw.f, 2)}/{vw.u} = {fmt(p.amount, 2)} บ.{p.note ? " · " + p.note : ""}</div></>; }
    const x = e.m, k = x.source === "make" && x.kind === "produce" ? "ทำเอง" : HIST_KIND[x.kind] || x.kind;
    const path = x.kind === "sale" ? `${x.customer || "ลูกค้า"} · ${fmt(x.amount, 2)} บ.` : x.kind === "waste" ? `จาก${locName(x.from_loc)}` : x.from_loc && x.to_loc ? `${locName(x.from_loc)} → ${locName(x.to_loc)}` : x.to_loc ? `ที่${locName(x.to_loc)}` : `ที่${locName(x.from_loc)}`;
    return <>{x.kind === "waste" ? <span className="red">{k}</span> : k} {path}{x.note ? <div className="small muted">{x.note}</div> : null}</>;
  };
  const sign = (e) => (e.kind === "adjust" && e.m.from_loc && !e.m.to_loc ? "−" : e.main < 0 ? "−" : e.main > 0 ? "+" : "");
  return (
    <div style={{ flexBasis: "100%", marginTop: 6 }}>
      <div className="bar" style={{ gap: 6 }}>
        <button type="button" className="ghost sm" onClick={() => shift(-1)}>‹</button>
        <b>ประวัติ {item.name} · {TH[m - 1]} {y + 543}</b>
        <button type="button" className="ghost sm" onClick={() => shift(1)}>›</button>
      </div>
      {err ? <p className="red">โหลดประวัติไม่ได้: {err}</p> : !h ? <p className="muted small">กำลังโหลด…</p> : (
        <div className="scroll"><table className="grid">
          <thead><tr><th>วันที่</th><th style={{ textAlign: "left" }}>รายการ</th><th>จำนวน</th><th>คงเหลือคลังกลาง</th></tr></thead>
          <tbody>
            {!h.rows.length ? <tr><td colSpan={4} className="muted">เดือนนี้ไม่มีรายการ</td></tr> : [...h.rows].reverse().map((e) => (
              <tr key={e.id}>
                <td className="nw">{dd(e.d)}</td>
                <td>{what(e)}</td>
                <td className="r nw">{e.main ? sign(e) : ""}{fmt(e.qty / vw.f)} <UnitTap it={item} u={vw.u} onTap={onUnit} /></td>
                <td className="r">{e.main ? <b className={e.bal < 0 ? "red" : ""}>{fmt(e.bal / vw.f)}</b> : <span className="muted">{fmt(e.bal / vw.f)}</span>}</td>
              </tr>))}
            <tr><td></td><td className="muted">ยกมาต้นเดือน</td><td></td><td className="r"><b>{fmt(h.open / vw.f)}</b></td></tr>
          </tbody>
        </table></div>)}
      <p className="small muted" style={{ margin: "4px 0" }}>ตัวเลขจาง = รายการที่ไม่ผ่านคลังกลาง (เช่น ซื้อให้ร้านตรง ย้ายระหว่างร้าน) ยอดคลังกลางไม่เปลี่ยน</p>
    </div>);
}

/* ── ทำของ (16 ธ.ค. 2569 บอสหนึ่ง เลือก ข "แก้เลย") — เช่น แม่อ้อยทำโอเลี้ยง/เก๊กฮวย/กระเจี๊ยบ จากน้ำตาล เกลือ น้ำดื่มในคลังกลาง
   ฐานข้อมูล wh_make_save: วัตถุดิบออกจากคลังกลาง (ไม่ลงบัญชี) → สินค้าที่ได้เข้าคลังกลาง ราคาทุน = มูลค่าวัตถุดิบ ÷ จำนวน
   → เก็บไว้ที่ร้าน = ย้ายไปร้านทันที (ต้นทุนร้านตามราคาทุนของที่ทำครั้งนี้) · จำสูตร = วัตถุดิบชุดล่าสุดของสินค้านั้น */
const MAKE_TO = [["ns", "ร้านก๋วยเตี๋ยว"], ["ls", "ร้านลาบ"], ["main", "คลังกลาง"]];
function ItemPick({ data, value, onPick, exclude, ph, text, onText }) {
  const it = value ? data.itemById[value] : null;
  const [q0, setQ0] = useState("");
  const q = onText ? text || "" : q0, setQ = onText || setQ0;   // 21 ธ.ค.: ส่ง text/onText มา = ชื่อที่พิมพ์ค้างอยู่ในร่าง ไม่หายตอนสลับแท็บ
  if (it) return (
    <span className="mkpick on"><b>{it.name}</b> <button type="button" className="link" onClick={() => { setQ(""); onPick(null); }}>เปลี่ยน</button></span>);
  const qs = q.trim();
  const hits = qs ? data.items.filter((i) => i.is_active !== false && i.name.includes(qs) && !(exclude || []).includes(i.id)).slice(0, 8) : [];
  return (
    <span className="mkpick">
      <input placeholder={ph || "พิมพ์ชื่อสินค้า…"} value={q} onChange={(e) => setQ(e.target.value)} />
      {hits.length > 0 && <span className="mkhits">{hits.map((i) => (
        <button key={i.id} type="button" className="chip" onClick={() => { setQ(""); onPick(i.id); }}>{i.name}</button>))}</span>}
      {qs && !hits.length && <span className="small muted"> ไม่พบ</span>}
    </span>);
}
const emptyMake = () => ({ id: null, item: null, qty: "", to: "ns", maker: "", note: "", inputs: [{ item: null, qty: "" }] });
/* 21 ธ.ค. 2569 บอสหนึ่ง "แก้เลย": จำร่างฟอร์มทำของในเครื่อง (localStorage "wh-make-draft") — สลับแท็บ/ปิดหน้าแล้วกลับมายังอยู่
   ลบร่างเมื่อบันทึกสำเร็จ หรือกด ยกเลิก/ปิด · ร่างรายการแก้ (มี id) ไม่จำ */
const MAKE_DRAFT = "wh-make-draft";
const loadMakeDraft = () => { try { const d = JSON.parse(localStorage.getItem(MAKE_DRAFT) || "null"); return d && !d.id && Array.isArray(d.inputs) ? d : null; } catch { return null; } };
function MakeCard({ data, reload, setMsg }) {
  const [f, setF] = useState(loadMakeDraft), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [hint, setHint] = useState("");
  useEffect(() => {
    try { if (!f) localStorage.removeItem(MAKE_DRAFT); else if (!f.id) localStorage.setItem(MAKE_DRAFT, JSON.stringify(f)); } catch { /* เครื่องไม่ให้จำ */ }
  }, [f]);
  const avg = (id) => A(data.stockById[id]?.avg_cost);
  const have = (id) => A(data.stockById[id]?.qty);
  const lines = f ? f.inputs.filter((x) => x.item && A(x.qty) > 0) : [];
  const total = r2(lines.reduce((t, x) => t + A(x.qty) * avg(x.item), 0));
  const per = f && A(f.qty) > 0 ? total / A(f.qty) : 0;
  const setIn = (i, v) => setF((o) => ({ ...o, inputs: o.inputs.map((x, j) => (j === i ? { ...x, ...v } : x)) }));
  // เลือกสินค้าที่ทำ → ใส่สูตรครั้งล่าสุด (วัตถุดิบ + ที่เก็บ + คนทำ) ให้ แก้ได้
  const pickProduct = async (id) => {
    setHint(""); setErr("");
    setF((o) => ({ ...o, item: id }));
    if (!id || f?.id) return;
    try {
      const last = chk(await supabase.from("inv_makes").select("id,make_date,qty,to_loc,maker").eq("item_id", id)
        .order("make_date", { ascending: false }).order("created_at", { ascending: false }).limit(1));
      if (!last.length) return setHint("ยังไม่เคยทำสินค้านี้ — ใส่วัตถุดิบครั้งแรก ครั้งหน้าระบบจะจำให้");
      const L = last[0];
      const ins = chk(await supabase.from("inv_moves").select("item_id,qty").eq("make_id", L.id).eq("kind", "use"));
      setF((o) => (o && o.item === id ? { ...o, to: L.to_loc, maker: o.maker || L.maker || "",
        inputs: ins.length ? [...ins.map((m) => ({ item: m.item_id, qty: String(A(m.qty)) })), { item: null, qty: "" }] : o.inputs } : o));
      setHint(`ใส่วัตถุดิบตามครั้งล่าสุด (${dm(L.make_date)} ได้ ${fmt(L.qty)} ${data.itemById[id]?.unit || ""}) แก้จำนวนได้`);
    } catch (e) { setErr(errText(e)); }
  };
  const openNew = () => { setErr(""); setHint(""); setF(f && !f.id ? null : emptyMake()); };
  const openEdit = async (mk) => {
    setErr(""); setHint("");
    try {
      const ins = chk(await supabase.from("inv_moves").select("item_id,qty").eq("make_id", mk.id).eq("kind", "use"));
      setF({ id: mk.id, item: mk.item_id, qty: String(A(mk.qty)), to: mk.to_loc, maker: mk.maker || "", note: mk.note || "",
        inputs: [...ins.map((m) => ({ item: m.item_id, qty: String(A(m.qty)) })), { item: null, qty: "" }] });
    } catch (e) { setErr(errText(e)); }
  };
  const save = async () => {
    setErr("");
    if (!f.item) return setErr("เลือกสินค้าที่ทำ");
    if (!(A(f.qty) > 0)) return setErr("ใส่จำนวนที่ทำได้");
    if (f.inputs.some((x) => x.item && !(A(x.qty) > 0))) return setErr("ใส่จำนวนวัตถุดิบให้ครบ (หรือกด ✕ เอาแถวออก)");
    if (!lines.length && !window.confirm("ไม่ได้ใส่วัตถุดิบ — ต้นทุนของที่ทำจะเป็น 0 บาท บันทึกเลยไหม?")) return;
    setBusy(true);
    try {
      const it = data.itemById[f.item];
      chk(await supabase.rpc("wh_make_save", { p: { id: f.id, date: data.date, item_id: f.item, qty: A(f.qty), to_loc: f.to, maker: f.maker, note: f.note,
        inputs: lines.map((x) => ({ item_id: x.item, qty: A(x.qty) })) } }));
      setMsg(`${f.id ? "แก้" : "บันทึก"}ทำ${it?.name} ${fmt(A(f.qty))} ${it?.unit || ""} แล้ว`);
      setF(null); setHint(""); await reload();
    } catch (e) { setErr(errText(e)); }
    setBusy(false);
  };
  const del = async (mk) => {
    const it = data.itemById[mk.item_id];
    if (!window.confirm(`ลบรายการทำ${it?.name} ${fmt(mk.qty)} ${it?.unit || ""} ? (วัตถุดิบจะกลับเข้าคลังกลาง)`)) return;
    try { chk(await supabase.rpc("wh_make_delete", { p_id: mk.id })); if (f?.id === mk.id) setF(null); setMsg("ลบแล้ว"); await reload(); }
    catch (e) { window.alert(errText(e)); }
  };
  const mkCost = (mk) => { const p = data.moves.find((m) => m.make_id === mk.id && m.kind === "produce"); return p ? r2(A(p.qty) * (A(p.unit_cost) + A(p.unit_vat))) : null; };
  const pu = f?.item ? data.itemById[f.item]?.unit || "" : "";
  const makes = data.makes || [];
  return (
    <div className="card mkcard">
      <div className="bar"><h2 style={{ margin: 0 }}>🥤 ทำของ{makes.length ? ` วันนี้ (${makes.length})` : ""}</h2>
        <button type="button" className={f && !f.id ? "ghost" : ""} style={{ marginLeft: "auto" }} onClick={openNew}>{f && !f.id ? "ปิด" : "+ ทำของ"}</button></div>
      {f && <div className="mkform">
        {f.id && <p className="warn small" style={{ margin: "4px 0" }}>กำลังแก้รายการทำของวันนี้</p>}
        <div className="mkrow"><span className="mkl">สินค้าที่ทำ</span><ItemPick data={data} value={f.item} onPick={pickProduct} exclude={f.inputs.map((x) => x.item)} ph="เช่น โอเลี้ยง"
          text={f.itemQ} onText={(v) => setF((o) => ({ ...o, itemQ: v }))} /></div>
        <label className="mkrow"><span className="mkl">ได้</span><input className="num" inputMode="decimal" placeholder="—" value={f.qty}
          onChange={(e) => setF({ ...f, qty: e.target.value.replace(/[^0-9.]/g, "") })} /> <span className="qu">{pu}</span></label>
        <div className="mkrow"><span className="mkl">เก็บไว้ที่</span><div className="segbar" role="group" aria-label="เก็บไว้ที่">{MAKE_TO.map(([k, t]) => (
          <button key={k} type="button" className={f.to === k ? "on" : ""} onClick={() => setF({ ...f, to: k })}>{t}</button>))}</div></div>
        <label className="mkrow"><span className="mkl">คนทำ</span><input value={f.maker} placeholder="เช่น แม่อ้อย" onChange={(e) => setF({ ...f, maker: e.target.value })} /></label>
        {hint && <p className="small muted" style={{ margin: "2px 0" }}>{hint}</p>}
        <div className="sthead" style={{ marginTop: 8 }}>วัตถุดิบ (ตัดจากคลังกลาง)</div>
        {f.inputs.map((x, i) => {
          const u = x.item ? data.itemById[x.item]?.unit || "" : "", c = x.item && A(x.qty) > 0 ? r2(A(x.qty) * avg(x.item)) : null;
          return (
            <div key={i} className="mkin">
              <ItemPick data={data} value={x.item} onPick={(id) => setIn(i, { item: id })} exclude={[f.item, ...f.inputs.map((y) => y.item)]} ph="+ เพิ่มวัตถุดิบ…"
                text={x.q} onText={(v) => setIn(i, { q: v })} />
              {x.item && <>
                <input className="num" inputMode="decimal" placeholder="—" value={x.qty} onChange={(e) => setIn(i, { qty: e.target.value.replace(/[^0-9.]/g, "") })} />
                <span className="qu">{u}</span>
                <span className="small muted">{c != null ? `≈ ${fmt(c, 2)} บ.` : ""} · มี {fmt(have(x.item))}</span>
                {A(x.qty) > have(x.item) && <b className="red small">เกินที่มี</b>}
                <button type="button" className="link red" onClick={() => setF((o) => ({ ...o, inputs: o.inputs.filter((_, j) => j !== i) }))}>✕</button>
              </>}
            </div>);
        })}
        {f.inputs.every((x) => x.item) && <button type="button" className="link" onClick={() => setF((o) => ({ ...o, inputs: [...o.inputs, { item: null, qty: "" }] }))}>+ เพิ่มวัตถุดิบ</button>}
        <p style={{ margin: "8px 0 2px" }}>ต้นทุนรวม ≈ <b>{fmt(total, 2)}</b> บาท{A(f.qty) > 0 && <> · ต่อ{pu || "หน่วย"} ≈ <b>{fmt(per, 2)}</b> บาท</>}</p>
        <p className="small muted" style={{ margin: 0 }}>ราคาวัตถุดิบ = ราคาเฉลี่ยคลังกลาง ไม่รวม VAT · {f.to === "main" ? "ของที่ทำเข้าคลังกลาง ยังไม่เป็นต้นทุนร้านไหน" : `ของที่ทำเป็นต้นทุนของ${LOC_NAME[f.to]}ทันที (เหมือนย้ายของ)`}</p>
        <label className="mkrow"><span className="mkl">หมายเหตุ</span><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
        <div className="sta">
          <button disabled={busy} onClick={save}>{busy ? "กำลังบันทึก…" : f.id ? "บันทึกที่แก้" : "บันทึก"}</button>
          <button className="ghost" onClick={() => { setF(null); setErr(""); setHint(""); }}>ยกเลิก</button>
        </div>
      </div>}
      {err && <p className="red">{err}</p>}
      {makes.length > 0 && <div className="scroll"><table className="grid">
        <thead><tr><th>ทำ</th><th>ได้</th><th>เก็บที่</th><th>ต้นทุน</th><th></th></tr></thead>
        <tbody>{makes.map((mk) => { const it = data.itemById[mk.item_id] || {}, c = mkCost(mk);
          return (<tr key={mk.id} style={f?.id === mk.id ? { background: "var(--warn)" } : null}>
            <td>{it.name}{mk.maker || mk.note ? <div className="small muted">{[mk.maker && "โดย" + mk.maker, mk.note].filter(Boolean).join(" · ")}</div> : null}</td>
            <td className="r nw">{fmt(mk.qty)} {it.unit}</td>
            <td className="nw">{LOC_NAME[mk.to_loc] || mk.to_loc}</td>
            <td className="r">{c != null ? fmt(c, 2) : ""}{c != null && A(mk.qty) ? <div className="small muted">{fmt(c / A(mk.qty), 2)}/{it.unit}</div> : null}</td>
            <td className="nw"><button className="link" onClick={() => openEdit(mk)}>แก้</button><button className="link red" onClick={() => del(mk)}>ลบ</button></td>
          </tr>); })}</tbody>
      </table></div>}
    </div>);
}

/* 22 ธ.ค. 2569 บอสหนึ่ง "แก้เลย": เตือนของใกล้หมด (inv_items.min_qty · sql/57) — ว่าง = ไม่เตือน · 0 = เตือนเมื่อหมด · เทียบยอดคลังกลางเท่านั้น */
const hasMin = (it) => it.min_qty != null && it.min_qty !== "";
const isLow = (data, it) => { if (!hasMin(it) || it.is_active === false) return false; const q = A(data.stockById[it.id]?.qty); return q <= 0 || q < A(it.min_qty); };
function MinSet({ it, reload, setMsg }) {
  const cur = hasMin(it) ? String(A(it.min_qty)) : "";
  const [v, setV] = useState(cur), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  useEffect(() => { setV(cur); }, [cur]);
  const save = async () => {
    const n = v.trim() === "" ? null : Number(v);
    if (n != null && !Number.isFinite(n)) return setErr("ใส่ตัวเลข");
    setBusy(true); setErr("");
    try {
      chk(await supabase.from("inv_items").update({ min_qty: n, updated_at: new Date().toISOString() }).eq("id", it.id));
      setMsg(n == null ? `เลิกเตือน ${it.name} แล้ว` : `ตั้งเตือน ${it.name} แล้ว`); await reload();
    } catch (e) { setErr(errText(e)); }
    setBusy(false);
  };
  return (
    <div className="stmin">เตือนเมื่อคลังกลางเหลือต่ำกว่า
      <input inputMode="decimal" placeholder="ไม่เตือน" aria-label={"เตือนเมื่อเหลือต่ำกว่า " + it.name} value={v} onChange={(e) => setV(e.target.value.replace(/[^0-9.]/g, ""))} />
      <span className="qu">{it.unit}</span>
      {v !== cur && <button type="button" className="ghost" disabled={busy} onClick={save}>{busy ? "กำลังบันทึก…" : "ตั้งเตือน"}</button>}
      {err && <span className="red">{err}</span>}
    </div>);
}
function StockTab({ data, reload, setMsg }) {
  const [op, setOp] = useState(null);   // { id, to, qty, note, editId }
  const [hist, setHist] = useState(null);   // id สินค้าที่เปิดดูประวัติ
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [all, setAll] = useState(false), [q, setQ] = useState("");
  const [, tick] = useState(0);
  const qs = q.trim();
  // หน่วยในช่องจำนวนตามที่เลือก (op.pk) → เก็บเป็นหน่วยเล็ก
  const n4 = (x) => Math.round(x * 10000) / 10000;
  const pickU = (it, k) => { setOp((o) => (o && o.id === it.id ? { ...o, pk: k, qty: "", price: "" } : o)); setView(it, k).then(() => tick((n) => n + 1)); };
  const [lowOn, setLowOn] = useState(false);   // 22 ธ.ค.: ดูเฉพาะใกล้หมด
  const allRows = data.items.map((it) => ({ it, s: data.stockById[it.id] }));
  const rows = allRows.filter(({ it, s }) => s && (all || A(s.qty) !== 0) && (!qs || it.name.includes(qs)));
  /* 5 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 13:56: กรองตามร้าน + ในหมวดจัดกลุ่มย่อยตามร้าน ("คชจ.ของ" ค่าปกติ) แบบหน้าซื้อของ
     ร้านเดียว → กลุ่มร้านนั้น · คลังกลาง/ไม่ได้ตั้ง = "ใช้หลายร้าน" · หมวดที่มีกลุ่มเดียวไม่ต้องมีหัวข้อย่อย */
  const SUB = ["ls", "ns", "factory", "gbs", "gbk", "home", "main"];
  const locOf = (it) => (SUB.includes(it.def_for_loc) ? it.def_for_loc : "main");
  const subName = (k) => (k === "main" ? "ใช้หลายร้าน" : QLOC.find(([x]) => x === k)[1]);
  // 15 ธ.ค. 2569: ปุ่มกิจการ (ใช้ร่วมหน้ารายจ่าย) แทนปุ่มกรองเดิม · ร้าน = สต๊อกที่ร้านนั้น + ของในคลังกลางสำหรับร้านนั้น
  const [biz, setBiz] = useBiz(BIZ_STOCK);
  const loc = biz && biz !== "main" ? biz : "";
  const lowRows = allRows.filter(({ it }) => isLow(data, it) && (!loc || locOf(it) === loc));
  const low = lowOn && lowRows.length > 0;
  const shownRows = low ? lowRows.filter(({ it }) => !qs || it.name.includes(qs)) : loc ? rows.filter(({ it }) => locOf(it) === loc) : rows;
  const cats = [...new Set(shownRows.map(({ it }) => it.category || ""))];
  const totalVal = r2(rows.reduce((t, { s }) => t + A(s.value), 0));

  const openRow = (it) => { setErr(""); setOp((o) => (o && o.id === it.id && !o.editId ? null : { id: it.id, from: "main", to: o?.to && o.to !== "waste" && o.to !== "sale" ? o.to : "ls", qty: "", note: "", editId: null, pk: viewOf(it).pk })); };
  const save = async (waste) => {
    setErr("");
    const it = data.itemById[op.id], to = waste ? "waste" : op.to, ov = viewOf(it, op.pk), qty = n4(A(op.qty) * ov.f), said = `${fmt(A(op.qty))} ${ov.u}`;
    if (!(qty > 0)) return setErr("ใส่จำนวน");
    const from = op.editId || waste ? "main" : op.from || "main";
    if (from !== "main") {
      const pr = icCost(it);
      if (!LOC_ENT[to] || to === from) return setErr("เลือกร้านที่ย้ายไป (ต้องเป็นคนละร้าน)");
      if (!(pr > 0)) return setErr("สินค้านี้ยังไม่มีราคาทุน — ลงที่หน้ารายจ่าย \"เอาจากร้านอื่น\" แทน");
      setBusy(true);
      try {
        chk(await supabase.from("inv_purchases").insert({ purchase_date: data.date, item_id: op.id, qty, unit_price: pr, amount: r2(qty * pr), has_tax_invoice: false,
          for_loc: to, paid_from: IC, paid_entity: LOC_ENT[from], vendor_name: ENT_NAME[LOC_ENT[from]], note: op.note.trim() || null }));
        setMsg(`ย้าย ${it?.name} ${said} จาก${LOC_NAME[from]}ไป${LOC_NAME[to]} แล้ว (ตั้งหนี้ระหว่างร้าน)`);
        setOp(null); await reload();
      } catch (e) { setErr(errText(e)); }
      return setBusy(false);
    }
    setBusy(true);
    try {
      const row = { move_date: data.date, kind: waste ? "waste" : "draw", item_id: op.id, qty, from_loc: "main", to_loc: waste ? null : to, source: "wh", note: op.note.trim() || null };
      if (op.editId) chk(await supabase.from("inv_moves").update(row).eq("id", op.editId));
      else chk(await supabase.from("inv_moves").insert(row));
      setMsg(op.editId ? "แก้แล้ว" : waste ? `บันทึกของเสีย ${it?.name} แล้ว` : `ย้าย ${it?.name} ${said} ไป${LOC_NAME[to]} แล้ว`);
      setOp(null); await reload();
    } catch (e) { setErr(errText(e)); }
    setBusy(false);
  };
  /* 30 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 14:17 (DB 73): ขายจากคลังกลางให้ลูกค้าตรง = ยอดขายของคลังกลาง (กิจการ WH) ไม่ใช่ของร้านไหน
     ราคาต่อหน่วยที่แสดง (รวม VAT) · amount = ยอดรวม · เงินสด = เข้ากองกลาง · โอนเข้าบัญชีร้าน = เงินกองกลางเข้าบัญชีร้าน ไม่นับเป็นยอดขายร้าน */
  const saleAmt = (o) => (o.keep && o.keep.qty === o.qty && o.keep.price === o.price ? o.keep.amt : r2(A(o.qty) * A(o.price)));   // แก้แค่ชื่อ/ที่รับเงิน ยอดเดิมไม่เพี้ยน
  const startSale = () => { setErr(""); setOp((o) => ({ ...o, to: "sale", from: "main", price: "", customer: "", pay: "pool" })); };
  const saveSale = async () => {
    setErr("");
    const it = data.itemById[op.id], ov = viewOf(it, op.pk), qty = n4(A(op.qty) * ov.f), amt = saleAmt(op);
    if (!(qty > 0)) return setErr("ใส่จำนวน");
    if (!(amt > 0)) return setErr("ใส่ราคาขาย");
    setBusy(true);
    try {
      const row = { move_date: data.date, kind: "sale", item_id: op.id, qty, from_loc: "main", to_loc: null, source: "wh-sale", amount: amt,
        sale_to: isMe(op.pay) ? "ME" : op.pay, personal_bank_id: meId(op.pay), customer: op.customer.trim() || null, note: op.note.trim() || null };
      if (op.editId) chk(await supabase.from("inv_moves").update(row).eq("id", op.editId));
      else chk(await supabase.from("inv_moves").insert(row));
      setMsg(op.editId ? "แก้แล้ว" : `ขาย ${it?.name} ${fmt(A(op.qty))} ${ov.u} = ${fmt(amt, 2)} บาท แล้ว`);
      setOp(null); await reload();
    } catch (e) { setErr(errText(e)); }
    setBusy(false);
  };
  const editSale = (m) => { setErr(""); const mi = data.itemById[m.item_id], mv = viewOf(mi), even = Math.abs(r2(A(m.qty) / mv.f) * mv.f - A(m.qty)) < 1e-6, f = even ? mv.f : 1;
    const qty = String(even ? r2(A(m.qty) / f) : A(m.qty)), price = String(n4(A(m.amount) / (A(m.qty) / f)));
    setOp({ id: m.item_id, from: "main", to: "sale", qty, price, customer: m.customer || "", pay: m.sale_to === "ME" ? (m.personal_bank_id ? "ME:" + m.personal_bank_id : ME) : m.sale_to, pk: even && mv.pk, note: m.note || "", editId: m.id, keep: { qty, price, amt: A(m.amount) } });
    window.scrollTo({ top: 0, behavior: "smooth" }); };
  const saleTo = (m) => (m.sale_to === "pool" ? "เงินสด กองกลาง" : (trAccs(m.personal_bank_id ? "ME:" + m.personal_bank_id : m.sale_to).find(([k]) => k === (m.personal_bank_id ? "ME:" + m.personal_bank_id : m.sale_to)) || [, "โอน"])[1]);
  const edit = (m) => { setErr(""); const mi = data.itemById[m.item_id], mv = viewOf(mi), even = Number.isInteger(n4(A(m.qty) / mv.f * 100)) && Math.abs(r2(A(m.qty) / mv.f) * mv.f - A(m.qty)) < 1e-6;   // หารไม่ลงตัว = แก้เป็นหน่วยเล็ก กันเศษเพี้ยน
    setOp({ id: m.item_id, to: m.kind === "waste" ? "waste" : m.to_loc, qty: String(even ? r2(A(m.qty) / mv.f) : m.qty), pk: even && mv.pk, note: m.note || "", editId: m.id }); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const del = async (m) => {
    const it = data.itemById[m.item_id];
    if (!window.confirm(`ลบ${m.kind === "waste" ? "ของเสีย" : m.kind === "sale" ? "การขาย" : "การย้าย"} "${it?.name}" ${qv(it, m.qty)} ${viewOf(it).u}${m.to_loc ? " ไป" + (LOC_NAME[m.to_loc] || "") : ""} ? (ของจะกลับเข้าคลัง)`)) return;
    try { chk(await supabase.from("inv_moves").delete().eq("id", m.id)); setMsg("ลบแล้ว"); await reload(); }
    catch (e) { window.alert(errText(e)); }
  };
  const sales = data.moves.filter((m) => m.kind === "sale").sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")));
  const draws = data.moves.filter((m) => !m.make_id && m.kind !== "sale").sort((a, b) => a.created_at.localeCompare(b.created_at));   // ทำของ แสดงในการ์ด "ทำของ"
  // ราคาทุนตอนย้ายจากร้านอื่น = ราคาเฉลี่ยคลังกลาง (ไม่รวม VAT) · ไม่มี → ราคาซื้อครั้งก่อน
  const icCost = (it) => { const a = A(data.stockById[it?.id]?.avg_cost); return r2(a > 0 ? a : A(data.lastBy[it?.id]?.unit_price)); };
  const icMoves = data.purchases.filter((p) => p.paid_from === IC && stockItem(data, p.item_id)).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const delIc = async (p) => {
    const it = data.itemById[p.item_id];
    if (!window.confirm(`ลบการย้าย "${it?.name}" ${qv(it, p.qty)} ${viewOf(it).u} จาก${ENT_NAME[p.paid_entity] || ""}ไป${LOC_NAME[p.for_loc] || ""} ? (หนี้ระหว่างร้านรายการนี้จะหายไปด้วย)`)) return;
    try { chk(await supabase.from("inv_purchases").delete().eq("id", p.id)); setMsg("ลบแล้ว"); await reload(); }
    catch (e) { window.alert(errText(e)); }
  };
  // แถวที่กำลังแก้ แต่ของหมดแล้ว (ไม่อยู่ในรายการ) → แสดงไว้บนสุด
  const editOnly = op?.editId && !shownRows.some(({ it }) => it.id === op.id) ? data.itemById[op.id] : null;

  /* 5 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 14:07: แตะชื่อแล้วแสดง "ซื้อล่าสุด วันที่ · จำนวน" (การซื้อครั้งล่าสุดครั้งเดียว จาก inv_last_prices)
     15:08: ต่อท้ายหน่วยซื้อ "(1 ลัง = 12 ถุง)" ถ้าตั้ง buy_unit + pack_qty ไว้ */
  const TH_M = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  const lastBuy = (it) => { const x = data.lastBy[it.id]; if (!x || !x.purchase_date) return null;
    const [y, m, d] = x.purchase_date.split("-");
    return <span className="small muted" style={{ marginLeft: 10 }}>ซื้อล่าสุด {+d} {TH_M[+m - 1]} {+y + 543} · {qv(it, x.qty)} {viewOf(it).u}{it.buy_unit && A(it.pack_qty) > 1 ? ` (1 ${it.buy_unit} = ${fmt(it.pack_qty)} ${it.unit})` : ""}</span>; };
  const renderRow = (it, s) => {
    const on = op && op.id === it.id, w = on ? viewOf(it, op.pk) : viewOf(it), oq = on ? n4(A(op.qty) * w.f) : 0;   // oq = จำนวนที่พิมพ์ เป็นหน่วยเล็ก
    const cost = on && oq > 0 && s ? r2(oq * A(s.avg_cost)) : null;
    const isWaste = on && op.to === "waste", isSale = on && op.to === "sale", fromShop = on && !op.editId && !isWaste && op.from && op.from !== "main";
    // 19 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 15:42: ยอดของร้านต้นทาง ณ สิ้นวัน (inv_loc_stock) · ร้านลาบ/ก๋วยเตี๋ยว นับเฉพาะของที่ตั้งนับทุกวัน
    const fl = on ? op.from || "main" : "main";
    const hasQ = fl === "main" ? A(s?.qty) : A(data.locStock.find((x) => x.item_id === it.id && x.location === fl)?.qty);
    const noCount = (fl === "ls" || fl === "ns") && it.shop_count !== "daily";
    const notClosed = data.gbClosed && fl in data.gbClosed && !data.gbClosed[fl];
    const over = on && !isWaste && !isSale && !op.editId && !noCount && oq > 0 && oq > hasQ;
    const pickFrom = (k) => { const ok = moveToFor(k).some(([x]) => x === op.to); setOp({ ...op, from: k, to: ok ? op.to : (moveToFor(k)[0] || ["ls"])[0] }); };
    return (
      <div key={it.id} className={"qi st" + (on ? " on" : "")}>
        <div className="qn" role="button" aria-expanded={!!on} onClick={() => openRow(it)}>
          <b>{it.name}</b>{it.tier === 2 && <span className="tag">นับสิ้นเดือน</span>}
          {isLow(data, it) && <span className="tag low">{A(s?.qty) <= 0 ? "หมด" : "ใกล้หมด"} · ขั้นต่ำ {fmt(A(it.min_qty) / w.f)}{canPack(it) ? " " + w.u : ""}</span>}
          {on && lastBuy(it)}
          <span className="qmore">{on ? "▴" : "⋯"}</span></div>
        <div className="sq"><b className={A(s?.qty) < 0 ? "red" : ""}>{s ? fmt(A(s.qty) / w.f) : "0"}</b> {on && canPack(it) ? <UnitTap it={it} u={w.u} onTap={() => pickU(it, !w.pk)} /> : <span className="qu">{w.u}</span>}
          {s && A(s.value) ? <small className="muted"> · {fmt(s.value, 0)} บ.</small> : null}</div>
        {on && <div className="qopt sto">
          {op.editId && <p className="warn small" style={{ flexBasis: "100%", margin: "4px 0" }}>กำลังแก้รายการ{isWaste ? "ของเสีย" : isSale ? "ขาย" : "ย้าย"}วันนี้</p>}
          {isSale && <p className="b" style={{ flexBasis: "100%", margin: "4px 0" }}>ขายจากคลังกลาง <span className="small muted">· ยอดขายเป็นของคลังกลาง</span></p>}
          {!isWaste && !isSale && !op.editId && <div className="stto">ย้ายจาก <div className="segbar" role="group" aria-label="ย้ายจาก">{MOVE_FROM.map(([k, t]) => (
            <button key={k} type="button" className={(op.from || "main") === k ? "on" : ""} onClick={() => pickFrom(k)}>{t}</button>))}</div>
            <span className="small stfrom">{noCount ? <span className="muted">{LOC_NAME[fl]}: ไม่ได้นับสต๊อก</span>
              : <>{fl === "main" ? "คลังกลาง" : LOC_NAME[fl]}{hasQ ? <>มี <b className={hasQ < 0 ? "red" : ""}>{fmt(hasQ / w.f)}</b> {w.u}</> : <span className="red">ไม่มี</span>}
                {notClosed && <span className="red"> (ยังไม่ปิดยอด)</span>}{over && <b className="red"> · เกินที่มี ({fmt(hasQ / w.f)})</b>}</>}</span></div>}
          {!isWaste && !isSale && <div className="stto">ย้ายไป <div className="segbar" role="group" aria-label="ย้ายไป">{moveToFor(fromShop ? op.from : "main").map(([k, t]) => (
            <button key={k} type="button" className={op.to === k ? "on" : ""} onClick={() => setOp({ ...op, to: k })}>{t}</button>))}</div></div>}
          <label className="stq">จำนวน<input inputMode="decimal" placeholder="—" value={op.qty} autoFocus
            onChange={(e) => setOp({ ...op, qty: e.target.value.replace(/[^0-9.]/g, "") })} />{canPack(it) ? null : <span className="qu">{it.unit}</span>}</label>
          {canPack(it) && <span className="stu"><UnitTap it={it} u={w.u} onTap={() => pickU(it, !w.pk)} />{w.pk && oq > 0 && <span className="small muted"> = {fmt(oq)} {it.unit}</span>}</span>}
          {isSale && <><label className="stq">ราคาต่อ{w.u}<input id="sale-price" inputMode="decimal" placeholder="—" value={op.price} onChange={(e) => { setErr(""); setOp({ ...op, price: e.target.value.replace(/[^0-9.]/g, "") }); }} /><span className="qu">บาท</span></label>
            <label className="stn">รับเงิน<select id="sale-pay" value={op.pay} onChange={(e) => setOp({ ...op, pay: e.target.value })}>
              <option value="pool">เงินสด เข้ากองกลาง</option>{trAccs(op.pay).map(([k, t]) => <option key={k} value={k}>โอนเข้า{t}</option>)}</select></label>
            <label className="stn">ลูกค้า<input id="sale-cust" placeholder="ไม่ใส่ก็ได้" value={op.customer} onChange={(e) => setOp({ ...op, customer: e.target.value })} /></label></>}
          <label className="stn">หมายเหตุ<input value={op.note} onChange={(e) => setOp({ ...op, note: e.target.value })} /></label>
          <div className="sta">
            {isSale && <button disabled={busy} onClick={saveSale}>{busy ? "กำลังบันทึก…" : op.editId ? "บันทึกที่แก้" : "บันทึกขาย"}</button>}
            {!isSale && (!op.editId || !isWaste) && <button disabled={busy} onClick={() => save(false)}>{busy ? "กำลังบันทึก…" : op.editId ? "บันทึกที่แก้" : "ย้าย"}</button>}
            {!isSale && !op.editId && !fromShop && <button className="ghost" disabled={busy} onClick={startSale}>ขาย</button>}
            {!isSale && (!op.editId || isWaste) && !fromShop && <button className="ghost red" disabled={busy} onClick={() => save(true)}>{op.editId ? "บันทึกของเสียที่แก้" : "ของเสีย"}</button>}
            <button className="ghost" onClick={() => setOp(null)}>ยกเลิก</button>
            <button type="button" className="ghost" onClick={() => setHist(hist === it.id ? null : it.id)}>{hist === it.id ? "ปิดประวัติ" : "ดูประวัติ"}</button>
          </div>
          {fromShop && oq > 0 && <p className="small muted" style={{ flexBasis: "100%", margin: "2px 0" }}>{icCost(it) > 0
            ? <>{LOC_NAME[op.to]}ค้าง{LOC_NAME[op.from]} {fmt(r2(oq * icCost(it)), 2)} บาท (ราคาทุน {fmt(icCost(it) * w.f, 2)}/{w.u}) · ตั้งหนี้ระหว่างร้านให้เอง · คลังกลางไม่ลด</>
            : <span className="red">สินค้านี้ยังไม่มีราคาทุน</span>}</p>}
          {isSale && cost != null && saleAmt(op) > 0 && <p className="small" id="sale-sum" style={{ flexBasis: "100%", margin: "2px 0" }}>ยอดขาย <b>{fmt(saleAmt(op), 2)}</b> · ต้นทุน {fmt(cost, 2)} · {saleAmt(op) < cost ? <b className="red">ขาดทุน {fmt(r2(cost - saleAmt(op)), 2)}</b> : <>กำไร <b>{fmt(r2(saleAmt(op) - cost), 2)}</b></>} บาท <span className="muted">(ก่อนหัก VAT ขาย {fmt(r2(saleAmt(op) * 7 / 107), 2)})</span></p>}
          {isSale && !op.editId && oq > A(s?.qty) && <p className="red b" style={{ flexBasis: "100%", margin: 0 }}>เกินที่มี ({fmt(A(s?.qty) / w.f)} {w.u})</p>}
          {cost != null && !fromShop && !isSale && <p className="small muted" style={{ flexBasis: "100%", margin: "2px 0" }}>{isWaste
            ? <>ของเสีย: ตัดออกจากคลังกลาง ไม่เป็นต้นทุนของร้านไหน · ประมาณ {fmt(cost, 2)} บาท</>
            : <>ต้นทุนของ{LOC_NAME[op.to]} ประมาณ {fmt(cost, 2)} บาท (ราคาเฉลี่ย {fmt(A(s.avg_cost) * w.f, 2)}/{w.u} ไม่รวม VAT){oq > A(s.qty) && op.editId ? <b className="red"> · เกินที่มี ({fmt(A(s.qty) / w.f)})</b> : null}</>}</p>}
          {err && <p className="red" style={{ flexBasis: "100%", margin: 0 }}>{err}</p>}
          {!op.editId && <MinSet it={it} reload={reload} setMsg={setMsg} />}
          {hist === it.id && <ItemHistory item={it} date={data.date} pk={w.pk} onUnit={() => pickU(it, !w.pk)} />}
        </div>}
      </div>);
  };

  return (
    <>
      <div className="card"><BizChips list={BIZ_STOCK} biz={biz} setBiz={setBiz} /></div>
      {lowRows.length > 0 && <div className="lowbar" role="status">
        <span><b>ของใกล้หมด {lowRows.length} รายการ</b>{" "}<span className="small">{lowRows.slice(0, 4).map(({ it }) => it.name).join(" · ")}{lowRows.length > 4 ? ` และอีก ${lowRows.length - 4}` : ""}</span></span>
        <button type="button" className="ghost" onClick={() => { setLowOn(!low); if (!low) { setQ(""); setTimeout(() => document.getElementById("wh-stock-card")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); } }}>{low ? "ดูทั้งหมด" : "ดูเฉพาะใกล้หมด"}</button>
      </div>}
      <MakeCard data={data} reload={reload} setMsg={setMsg} />
      {!biz && <LocStockTable data={data} />}
      {loc && <ShopStock data={data} loc={loc} reload={reload} />}
      <div className="card" id="wh-stock-card">
        <div className="bar"><h2 style={{ margin: 0 }}>{low ? "ของใกล้หมด" : loc ? `ของในคลังกลางสำหรับ${subName(loc)}` : "สต๊อกคลังกลาง"}</h2>
          <span className="muted small" style={{ marginLeft: "auto" }}>{loc || low ? `${shownRows.length} รายการ` : `${rows.length} รายการ · มูลค่า ${fmt(totalVal, 0)} บาท`}</span></div>
        <div className="row" style={{ alignItems: "center" }}>
          <SearchBox placeholder="หาของ..." value={q} onChange={setQ} style={{ flex: "1 1 200px" }} />
          <label className="chk"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> แสดงที่หมดแล้ว</label>
          {low && <button type="button" className="ghost" onClick={() => setLowOn(false)}>ดูทั้งหมด</button>}
        </div>
        <p className="small muted">แตะชื่อสินค้า → เลือกร้าน ใส่จำนวน → กด "ย้าย" (ร้านนั้นใช้ไป เป็นต้นทุนของร้าน) หรือ "ขาย" (ลูกค้ามาซื้อจากคลังกลางตรง) หรือ "ของเสีย" · ร้านเอาของจากร้านอื่น เลือก "ย้ายจาก" เป็นร้านนั้น (ตั้งหนี้ระหว่างร้าน คลังกลางไม่ลด) · ตั้งเตือนของใกล้หมดได้ในช่องล่างสุดของแต่ละรายการ</p>
        {editOnly && renderRow(editOnly, data.stockById[editOnly.id])}
        {!shownRows.length ? <p className="muted">{qs ? "ไม่พบ" : "ยังไม่มีของในคลังกลาง — ของที่ซื้อแบบ คชจ.ของ คลังกลาง จะมาอยู่ที่นี่"}</p> :
          cats.map((c) => { const inCat = shownRows.filter(({ it }) => (it.category || "") === c);
            const ks = SUB.filter((k) => inCat.some(({ it }) => locOf(it) === k));
            return <div key={c}><div className="sthead">{c || "ไม่มีหมวด"}</div>
              {ks.map((k) => <Fragment key={k}>{ks.length > 1 && <div className="qsub">{subName(k)}<span className="muted small"> {inCat.filter(({ it }) => locOf(it) === k).length}</span></div>}
                {inCat.filter(({ it }) => locOf(it) === k).map(({ it, s }) => renderRow(it, s))}</Fragment>)}</div>; })}
      </div>

      <div className="card">
        <h2>ย้าย / ของเสีย วันนี้ ({draws.length + icMoves.length} รายการ)</h2>
        {!draws.length && !icMoves.length ? <p className="muted">ยังไม่มีการย้ายของ</p> : (
          <div className="scroll"><table className="grid">
            <thead><tr><th>สินค้า</th><th>จำนวน</th><th>ไป</th><th>ต้นทุน</th><th></th></tr></thead>
            <tbody>{draws.map((m) => {
              const it = data.itemById[m.item_id] || {}, out = m.from_loc === "main";
              return (
                <tr key={m.id} style={op?.editId === m.id ? { background: "var(--warn)" } : null}>
                  <td>{it.name}{m.note ? <div className="small muted">{m.note}</div> : null}</td>
                  <td className="r">{out ? "" : "คืน "}{qv(it, m.qty)} {viewOf(it).u}</td>
                  <td className="nw">{m.kind === "waste" ? <span className="red">ของเสีย</span> : out ? LOC_NAME[m.to_loc] : "จาก" + (LOC_NAME[m.from_loc] || "ผลิต")}</td>
                  <td className="r">{fmt(r2(A(m.qty) * (A(m.unit_cost) + A(m.unit_vat))), 2)}{A(m.unit_vat) ? <div className="small muted">รวม VAT {fmt(r2(A(m.qty) * A(m.unit_vat)), 2)}</div> : null}</td>
                  <td className="nw">{out && (m.kind === "draw" || m.kind === "waste") && <button className="link" onClick={() => edit(m)}>แก้</button>}<button className="link red" onClick={() => del(m)}>ลบ</button></td>
                </tr>);
            })}
            {icMoves.map((p) => { const it = data.itemById[p.item_id] || {};
              return (<tr key={p.id}><td>{it.name}{p.note ? <div className="small muted">{p.note}</div> : null}</td>
                <td className="r">{qv(it, p.qty)} {viewOf(it).u}</td>
                <td className="nw">{ENT_NAME[p.paid_entity] || p.paid_entity} → {LOC_NAME[p.for_loc]}<div className="small muted">ตั้งหนี้ระหว่างร้าน</div></td>
                <td className="r">{fmt(p.amount, 2)}</td>
                <td className="nw"><button className="link red" onClick={() => delIc(p)}>ลบ</button></td></tr>); })}</tbody>
          </table></div>)}
      </div>

      {sales.length > 0 && <div className="card" id="wh-sales">
        <h2>ขายจากคลังกลาง วันนี้ ({sales.length} รายการ)</h2>
        <div className="scroll"><table className="grid">
          <thead><tr><th>สินค้า</th><th>จำนวน</th><th>ราคา</th><th>ยอดขาย</th><th>ต้นทุน</th><th style={{ textAlign: "left" }}>รับเงิน</th><th></th></tr></thead>
          <tbody>{sales.map((m) => { const it = data.itemById[m.item_id] || {}, v = viewOf(it); return (
            <tr key={m.id} style={op?.editId === m.id ? { background: "var(--warn)" } : null}>
              <td>{it.name}{m.customer || m.note ? <div className="small muted">{[m.customer, m.note].filter(Boolean).join(" · ")}</div> : null}</td>
              <td className="r nw">{qv(it, m.qty)} {v.u}</td><td className="r">{fmt(A(m.amount) / (A(m.qty) / v.f), 2)}</td><td className="r b">{fmt(m.amount, 2)}</td>
              <td className="r">{fmt(r2(A(m.qty) * (A(m.unit_cost) + A(m.unit_vat))), 2)}</td><td className="small">{saleTo(m)}</td>
              <td className="nw"><button className="link" onClick={() => editSale(m)}>แก้</button><button className="link red" onClick={() => del(m)}>ลบ</button></td></tr>); })}</tbody>
          <tfoot><tr><td>รวม</td><td></td><td></td><td className="r">{fmt(r2(sales.reduce((t, m) => t + A(m.amount), 0)), 2)}</td><td className="r">{fmt(r2(sales.reduce((t, m) => t + A(m.qty) * (A(m.unit_cost) + A(m.unit_vat)), 0)), 2)}</td><td></td><td></td></tr></tfoot>
        </table></div>
        <p className="small muted">ยอดขายรวม VAT · เป็นยอดขายของคลังกลาง (แถว "คลังกลาง (ขายตรง)" หน้าภาพรวม) · เงินที่โอนเข้าบัญชีร้านไม่นับเป็นยอดขายของร้านนั้น</p>
      </div>}

      {!loc && <StockTable data={data} all={all} setAll={setAll} />}
    </>
  );
}

/* ── ตารางสต๊อก: คงเหลือคลังกลาง + ของที่ออกไปแต่ละที่ในเดือนนี้ (เบิก − คืน) + ของเสีย ── */
function monthFlow(data) {
  const f = {};
  for (const m of data.monthMoves) {
    const q = A(m.qty), v = r2(q * (A(m.unit_cost) + A(m.unit_vat)));
    let col, sg;
    if (m.from_loc === "main") { col = m.kind === "waste" ? "waste" : m.kind === "sale" ? "sale" : m.kind === "use" ? "make" : m.to_loc; sg = 1; }
    else if (m.to_loc === "main") { col = m.from_loc; sg = -1; }
    if (!col) continue;
    const x = (f[m.item_id] ||= {});
    x[col] = r2((x[col] || 0) + sg * q);
    x["v_" + col] = r2((x["v_" + col] || 0) + sg * v);
  }
  return f;
}
function StockTable({ data, all, setAll }) {
  const flow = monthFlow(data);
  const rows = data.items.map((it) => ({ it, s: data.stockById[it.id], f: flow[it.id] || {} }))
    .filter(({ s, f }) => (s && (all || A(s.qty) !== 0)) || Object.keys(f).length);
  const tot = (k) => r2(rows.reduce((t, r) => t + A(r.f["v_" + k]), 0));
  const totalVal = r2(rows.reduce((t, { s }) => t + A(s?.value), 0));
  const ym = data.date.slice(0, 7);
  return (
    <div className="card">
      <div className="bar"><h2 style={{ margin: 0 }}>รายละเอียดสต๊อก และของที่ออกไปแต่ละร้านเดือนนี้</h2>
        <label className="chk" style={{ marginLeft: "auto" }}><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> แสดงที่หมดแล้ว</label></div>
      {!rows.length ? <p className="muted">ยังไม่มีของในคลังกลาง</p> : (
        <div className="scroll"><table className="grid">
          <thead>
            <tr><th rowSpan={2}>สินค้า</th><th colSpan={3}>คลังกลางตอนนี้</th><th colSpan={FLOW_COLS.length}>ออกไปเดือน {ym.slice(5)}/{ym.slice(0, 4)} (เบิก − คืน)</th></tr>
            <tr><th>คงเหลือ</th><th>ราคาเฉลี่ย</th><th>มูลค่า</th>{FLOW_COLS.map(([k, v]) => <th key={k} className={k === "waste" ? "red" : ""}>{v}</th>)}</tr>
          </thead>
          <tbody>{rows.map(({ it, s, f }) => (
            <tr key={it.id}><td>{it.name} <span className="small muted">{viewOf(it).u}</span>{it.tier === 2 && <span className="tag">นับสิ้นเดือน</span>}</td>
              <td className={"r b" + (A(s?.qty) < 0 ? " red" : "")}>{s ? qv(it, s.qty) : ""}</td><td className="r">{s ? fmt(A(s.avg_cost) * viewOf(it).f, 2) : ""}</td><td className="r">{s ? fmt(s.value, 2) : ""}</td>
              {FLOW_COLS.map(([k]) => <td key={k} className={"r" + (k === "waste" && f[k] ? " red" : "")}>{f[k] ? qv(it, f[k]) : ""}</td>)}</tr>))}</tbody>
          <tfoot><tr><td>มูลค่ารวม (บาท)</td><td></td><td></td><td className="r">{fmt(totalVal, 2)}</td>{FLOW_COLS.map(([k]) => <td key={k} className="r">{tot(k) ? fmt(tot(k), 2) : ""}</td>)}</tr></tfoot>
        </table></div>)}
      <p className="small muted">คงเหลือ/ราคาเฉลี่ย/มูลค่า ไม่รวม VAT ซื้อ · ช่อง "ออกไป" = ที่เบิกจากคลังกลางเดือนนี้ (มูลค่าแถวล่างรวม VAT ที่แบ่งให้ร้าน) — ของที่เบิกถือว่าร้านใช้ไปแล้ว สต๊อกหน้าร้าน/โรงงานดูที่หน้าของแต่ละร้าน</p>
    </div>
  );
}

/* ── สต๊อกที่ร้านเดียว ณ สิ้นวัน (inv_loc_stock) — 15 ธ.ค. 2569 ── */
function ShopStock({ data, loc, reload }) {
  const name = LOC_NAME[loc], rows = locStockRows(data).filter(({ q }) => q[loc]);
  const notClosed = data.gbClosed && loc in data.gbClosed && !data.gbClosed[loc];
  return (<>
    <div className="card">
      <h2>สต๊อกที่{name} ณ สิ้นวันที่ {dm(data.date)}{notClosed && <span className="small red"> · ยังไม่ปิดยอด</span>}</h2>
      {rows.length ? <div className="scroll"><table className="grid"><thead><tr><th>สินค้า</th><th>คงเหลือ</th></tr></thead>
        <tbody>{rows.map(({ it, q }) => <tr key={it.id}><td>{it.name}</td><td className={"r" + (q[loc] < 0 ? " red b" : "")}>{qv(it, q[loc])} <span className="small muted">{viewOf(it).u}</span></td></tr>)}</tbody></table></div>
        : <p className="muted">{loc === "ls" || loc === "ns" ? `${name}ยังไม่ได้นับของเหลือ — ของที่ย้ายมาจากคลังกลางนับว่าใช้หมดแล้วตั้งแต่ตอนย้าย` : "ไม่มีของคงเหลือ"}</p>}
      {(loc === "gbs" || loc === "gbk") && <p className="small muted">จากยอดนับตอนปิดร้าน + ของที่ย้ายหลังจากนั้น</p>}
      {(loc === "ls" || loc === "ns") && rows.length > 0 && <p className="small muted">ของที่เคยนับ = ยอดนับล่าสุด + ของเข้า/ออกหลังจากนั้น · ของที่ยังไม่เคยนับ ที่ย้ายจากคลังกลางนับว่าใช้หมดแล้ว</p>}
    </div>
    {/* การ์ด "นับสิ้นเดือน" เอาออก 18 ธ.ค. 2569 (บอสหนึ่ง "แก้เลย") — เลิกนับสิ้นเดือน ของที่ย้ายไปร้านถือว่าใช้หมด */}
    </>);
}

/* ── สต๊อกทุกที่ ณ สิ้นวันที่เลือก (inv_loc_stock) ── */
const STOCK_COLS = [["main", "คลังกลาง"], ["factory", "โรงลูกชิ้น"], ["gbs", "ซัน"], ["gbk", "เกด"], ["ns", "ก๋วยเตี๋ยว"], ["ls", "ร้านลาบ"]];
function locStockRows(data) {
  const by = {};
  for (const s of data.locStock) (by[s.item_id] ||= {})[s.location] = A(s.qty);
  return data.items.filter((it) => by[it.id]).map((it) => ({ it, q: by[it.id] }));
}
function LocStockTable({ data }) {
  const rows = locStockRows(data);
  return (
    <div className="card">
      <h2>สต๊อกทุกที่ ณ สิ้นวันที่ {dm(data.date)}</h2>
      {!rows.length ? <p className="muted">ไม่มีของคงเหลือ</p> : (
        <div className="scroll"><table className="grid">
          <thead><tr><th>สินค้า</th>{STOCK_COLS.map(([k, v]) => <th key={k}>{v}{data.gbClosed && k in data.gbClosed && !data.gbClosed[k] && <div className="small red">ยังไม่ปิดยอด</div>}</th>)}</tr></thead>
          <tbody>{rows.map(({ it, q }) => (
            <tr key={it.id}><td>{it.name} <span className="small muted">{viewOf(it).u}</span></td>
              {STOCK_COLS.map(([k]) => <td key={k} className={"r" + (q[k] < 0 ? " red b" : "")}>{q[k] ? qv(it, q[k]) : ""}</td>)}</tr>))}</tbody>
        </table></div>)}
      <p className="small muted">นับจากการซื้อเข้าคลังกลาง + การย้ายของทุกหน้า (ลูกชิ้นปิ้ง · FT · คลังกลาง) ถึงสิ้นวันที่เลือก · ซัน/เกด = ของเหลือที่นับตอนปิดยอดล่าสุด + ของเข้า/ออกหลังจากนั้น (วันที่ "ยังไม่ปิดยอด" ยังไม่หักที่ขายไป) · ของที่เบิกจากคลังกลางไปร้านถือว่าใช้แล้ว ไม่ขึ้นเป็นสต๊อกร้าน · ตัวแดง = ติดลบ (ย้ายออกมากกว่าที่มี ควรเช็ค)</p>
    </div>
  );
}

/* ── ส่งออก CSV (เปิดได้ทั้ง Numbers และ Excel) — ดึงทีละ 1,000 แถว + นับเทียบ ผ่าน fetchAll ── */
const csvCell = (v) => { const t = v == null ? "" : String(v); return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
function downloadCsv(name, head, rows) {
  const text = "﻿" + [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
const LOC_ALL = { ...LOC_NAME, main: "คลังกลาง" };
const KIND_NAME = { draw: "เบิก", waste: "ของเสีย", transfer: "ย้าย", return: "คืน", produce: "ผลิต", adjust: "ปรับยอดนับ", use: "ใช้ทำของ", purchase: "ซื้อ", sale: "ขาย" };
async function exportCsv(kind, data) {
  const from = monthStart(data.date), to = monthEnd(data.date), ym = data.date.slice(0, 7);
  const it = (id) => data.itemById[id] || {};
  if (kind === "buy") {
    const rows = await fetchAll("inv_purchases", "*", (q) => q.gte("purchase_date", from).lte("purchase_date", to));
    rows.sort((a, b) => a.purchase_date.localeCompare(b.purchase_date) || a.created_at.localeCompare(b.created_at));
    const bill = Object.fromEntries(data.bills.map((b) => [b.id, `${dm(b.bill_date)} ${b.vendor_name || ""} ${b.amount}`.trim()]));
    downloadCsv(`ซื้อของ-${ym}.csv`, ["วันที่", "รายการ", "หมวด", "จำนวน", "หน่วย", "ราคา/หน่วย", "ราคารวม", "VAT ซื้อ", "สำหรับ", "จ่ายจาก", "ของร้าน", "ใบกำกับ", "ร้านที่ซื้อ", "บิล", "หมายเหตุ"],
      rows.map((p) => [p.purchase_date, it(p.item_id).name, it(p.item_id).category, p.qty, it(p.item_id).unit, p.unit_price, p.amount, p.vat_amount,
        LOC_ALL[p.for_loc], PAID_NAME[p.paid_from], ENT_NAME[p.paid_entity] || "", p.has_tax_invoice ? "มี" : "", p.vendor_name, p.bill_id ? bill[p.bill_id] || "" : "", p.note]));
    return rows.length;
  }
  if (kind === "move") {
    const rows = await fetchAll("inv_moves", "*", (q) => q.gte("move_date", from).lte("move_date", to));
    rows.sort((a, b) => a.move_date.localeCompare(b.move_date) || a.created_at.localeCompare(b.created_at));
    downloadCsv(`ย้ายของ-เบิก-ของเสีย-${ym}.csv`, ["วันที่", "ประเภท", "รายการ", "จำนวน", "หน่วย", "จาก", "ไป", "ต้นทุน/หน่วย", "VAT/หน่วย", "ต้นทุนรวม", "ลงจากหน้า", "หมายเหตุ", "ยอดขาย (รวม VAT)", "ลูกค้า"],
      rows.map((m) => [m.move_date, KIND_NAME[m.kind] || m.kind, it(m.item_id).name, m.qty, it(m.item_id).unit, LOC_ALL[m.from_loc] || "", LOC_ALL[m.to_loc] || "",
        m.unit_cost ?? "", m.unit_vat ?? "", m.unit_cost != null ? r2(A(m.qty) * (A(m.unit_cost) + A(m.unit_vat))) : "", m.source, m.note, m.kind === "sale" ? m.amount : "", m.customer || ""]));
    return rows.length;
  }
  if (kind === "pay") {
    const rows = await fetchAll("inv_purchase_payments", "*", (q) => q.gte("pay_date", from).lte("pay_date", to));
    rows.sort((a, b) => a.pay_date.localeCompare(b.pay_date));
    const pur = Object.fromEntries(data.credits.map((p) => [p.id, p]));
    downloadCsv(`จ่ายหนี้ซื้อเชื่อ-${ym}.csv`, ["วันที่จ่าย", "รายการ", "วันที่ซื้อ", "ร้านที่ซื้อ", "จำนวนเงิน", "จ่ายจาก", "ของร้าน", "หมายเหตุ"],
      rows.map((y) => { const p = pur[y.purchase_id] || {}; return [y.pay_date, it(p.item_id).name, p.purchase_date, p.vendor_name, y.amount, PAID_NAME[y.paid_from], ENT_NAME[y.paid_entity] || "", y.note]; }));
    return rows.length;
  }
  const rows = locStockRows(data);
  downloadCsv(`สต๊อก-${data.date}.csv`, ["รายการ", "หมวด", "หน่วย", ...STOCK_COLS.map(([, v]) => v), "ราคาเฉลี่ยคลังกลาง (ตอนนี้)", "มูลค่าคลังกลาง (ตอนนี้)"],
    rows.map(({ it: i, q }) => [i.name, i.category, i.unit, ...STOCK_COLS.map(([k]) => q[k] || ""), data.stockById[i.id]?.avg_cost ?? "", data.stockById[i.id]?.value ?? ""]));
  return rows.length;
}
function ExportCard({ data }) {
  const [busy, setBusy] = useState(""), [note, setNote] = useState("");
  const ym = data.date.slice(0, 7);
  const go = async (k) => {
    setBusy(k); setNote("");
    try { const n = await exportCsv(k, data); setNote(`ส่งออกแล้ว ${n} แถว (ครบตามที่นับได้)`); }
    catch (e) { setNote("ส่งออกไม่สำเร็จ: " + errText(e)); }
    setBusy("");
  };
  const B = ({ k, t }) => <button className="ghost" disabled={!!busy} onClick={() => go(k)}>{busy === k ? "กำลังดึง…" : t}</button>;
  return (
    <div className="card">
      <h2>ส่งออกไฟล์ (CSV) เดือน {ym.slice(5)}/{ym.slice(0, 4)}</h2>
      <div className="row"><B k="buy" t="ซื้อของ" /><B k="move" t="ย้ายของ/เบิก/ของเสีย" /><B k="pay" t="จ่ายหนี้ซื้อเชื่อ" /><B k="stock" t={`สต๊อก ณ ${dm(data.date)}`} /></div>
      {note && <p className={"small" + (note.startsWith("ส่งออกไม่") ? " red" : "")}>{note}</p>}
      <p className="small muted">เปิดได้ทั้ง Numbers และ Excel · เดือนตามวันที่ด้านบน · ดึงทีละ 1,000 แถวและนับเทียบ ถ้าไม่ครบจะไม่สร้างไฟล์</p>
    </div>
  );
}

/* ── เมนูภาพรวม: ทุกกิจการเดือนที่เลือก (จากสมุดบัญชี) + คลังกลาง ── */
function OverviewTab({ data, setTab, setMsg }) {
  const [ov, setOv] = useState(null), [err, setErr] = useState(""), [ic, setIc] = useState({}), [vat, setVat] = useState({});
  // 11 ธ.ค. 2569: ติ๊ก "ตัดยอดระหว่างร้านออก" (จำไว้ในเครื่อง)
  const [icOn, setIcOn] = useState(() => { try { return localStorage.getItem("wh-ov-ic") === "1"; } catch { return false; } });
  const toggleIc = (v) => { setIcOn(v); try { localStorage.setItem("wh-ov-ic", v ? "1" : "0"); } catch {} };
  const from = monthStart(data.date), to = monthEnd(data.date);
  useEffect(() => {
    let live = true; setOv(null); setErr(""); setIc({}); setVat({});
    // 21 ธ.ค. 2569 บอสหนึ่ง "แบบใหม่": VAT ซื้อ/ขายของเดือน จาก wh_vat_status (ตั้ง VAT ขายใหม่ก่อน) → เรียกก่อน wh_overview ให้ยอดขายตรงใบ VA ล่าสุด
    supabase.rpc("wh_vat_status", { p_period: from.slice(0, 7) }).then((v) => Promise.all([v,
      supabase.rpc("wh_overview", { p_from: from, p_to: to }), supabase.rpc("wh_overview_ic", { p_from: from, p_to: to })])).then(([v, a, b]) => {
      if (!live) return;
      if (v.error || a.error || b.error) return setErr(errText(v.error || a.error || b.error));
      setVat(Object.fromEntries((v.data || []).map((r) => [r.entity, { o: r2(A(r.out_month)), i: r2(A(r.in_month)) }])));
      setOv(a.data || []); setIc(Object.fromEntries((b.data || []).map((r) => [r.entity, { s: r2(A(r.ic_sales)), c: r2(A(r.ic_cost)) }])));
    });
    return () => { live = false; };
  }, [from, to, data]);
  const by = Object.fromEntries((ov || []).map((r) => [r.entity, r]));
  const rows = ENT_ORDER.map(([e, n]) => {
    const r = by[e];
    if (!r) return { e, n, none: true };
    // ต้นทุนรวม VAT ซื้อ · VAT ต้องจ่าย = VAT ขาย − VAT ซื้อ (เดือนนี้) · กำไรหลังหัก VAT = กำไรก่อนหัก − VAT ต้องจ่าย
    const v = vat[e] || { o: 0, i: 0 };
    const sales = r2(A(r.sales) + A(r.vat_out)), cost = r2(A(r.cost) + v.i), exp = r2(A(r.expense));
    const profit = r2(sales - cost - exp), vdue = r2(v.o - v.i);
    return { e, n, sales, cost, exp, profit, vdue, after: r2(profit - vdue) };
  });
  const T = rows.filter((r) => !r.none).reduce((t, r) => ({ sales: t.sales + r.sales, cost: t.cost + r.cost, exp: t.exp + r.exp, profit: t.profit + r.profit,
    vdue: t.vdue + r.vdue, after: t.after + r.after }), { sales: 0, cost: 0, exp: 0, profit: 0, vdue: 0, after: 0 });
  const icS = r2(Object.values(ic).reduce((t, x) => t + x.s, 0)), icC = r2(Object.values(ic).reduce((t, x) => t + x.c, 0));
  const icShow = icOn && (icS || icC);
  const Sub = ({ t, s, c }) => <tr className="muted small"><td style={{ paddingLeft: "1.2em" }}>↳ {t}</td><td className="r">{s != null ? fmt(s, 2) : ""}</td><td className="r">{c != null ? fmt(c, 2) : ""}</td><td></td><td></td><td></td><td></td></tr>;
  const flow = monthFlow(data);
  const stockVal = r2(data.stock.reduce((t, s) => t + A(s.value), 0));
  const debt = r2(data.credits.reduce((t, p) => t + Math.max(0, A(p.amount) - (data.paidBy[p.id] || 0)), 0));
  let drawVal = 0, wasteVal = 0;
  for (const f of Object.values(flow)) for (const [k, v] of Object.entries(f)) if (k.startsWith("v_")) { if (k === "v_waste") wasteVal += v; else if (k !== "v_sale") drawVal += v; }
  const openBills = data.bills.filter((b) => billLeft(data, b) > 0.004).length;
  const ym = data.date.slice(0, 7), lowN = data.items.filter((it) => isLow(data, it)).length;
  const Stat = ({ t, v, sub, red }) => <div className="stat"><small>{t}</small><b className={red ? "red" : ""}>{v}</b>{sub && <small className="muted">{sub}</small>}</div>;
  return (
    <>
      <div className="card">
        <h2>คลังกลาง</h2>
        <div className="stats flat">
          <Stat t="มูลค่าของในคลังตอนนี้" v={fmt(stockVal, 2)} sub="ไม่รวม VAT" />
          {lowN > 0 && <Stat t="ของใกล้หมด" v={`${lowN} รายการ`} sub={<button type="button" className="link" onClick={() => setTab("stock")}>ดูในแท็บสต๊อก</button>} red />}
          <Stat t="หนี้ค่าของค้างจ่าย" v={fmt(debt, 2)} sub="ซื้อเชื่อที่ยังไม่จ่าย" red={debt > 0} />
          {openBills > 0 && <Stat t="บิลรอใส่รายละเอียด" v={`${openBills} บิล`} sub="กดเมนูซื้อของ" red />}
          <Stat t={`เบิกออกเดือน ${ym.slice(5)}`} v={fmt(r2(drawVal), 2)} sub="เป็นต้นทุนร้านแล้ว" />
          <Stat t={`ของเสียเดือน ${ym.slice(5)}`} v={fmt(r2(wasteVal), 2)} red={wasteVal > 0} />
        </div>
      </div>
      <div className="card">
        <div className="hrow"><h2>ทุกกิจการ เดือน {ym.slice(5)}/{ym.slice(0, 4)}</h2>
        <label className="chk" style={{ margin: 0 }}><input type="checkbox" checked={icOn} onChange={(x) => toggleIc(x.target.checked)} /> ตัดยอดระหว่างร้านออก</label></div>
        {err ? <p className="red">โหลดไม่ได้: {err}</p> : !ov ? <p className="muted">กำลังโหลด…</p> : (
          <div className="scroll"><table className="grid">
            <thead><tr><th>กิจการ</th><th>ยอดขาย (รวม VAT)</th><th>ต้นทุน<div className="small muted">รวม VAT ซื้อ</div></th><th>ค่าใช้จ่าย</th><th>กำไรก่อนหัก VAT</th>
              <th>VAT ต้องจ่าย<div className="small muted">ขาย − ซื้อ</div></th><th>กำไรหลังหัก VAT</th></tr></thead>
            <tbody>{rows.map((r) => r.none ? (
              <tr key={r.e} className="muted"><td>{r.n}</td><td colSpan={6}>ยังไม่มีรายการเดือนนี้</td></tr>
            ) : (
              <Fragment key={r.e}><tr><td>{r.n}</td><td className="r">{fmt(r.sales, 2)}</td><td className="r">{fmt(r.cost, 2)}</td><td className="r">{fmt(r.exp, 2)}</td>
                <td className={"r" + (r.profit < 0 ? " red" : "")}>{fmt(r.profit, 2)}</td><td className="r">{fmt(r.vdue, 2)}</td>
                <td className={"r b" + (r.after < 0 ? " red" : "")}>{fmt(r.after, 2)}</td></tr>
                {icShow && ic[r.e]?.s ? <><Sub t="ขายให้ร้านในเครือ" s={ic[r.e].s} /><Sub t="ขายลูกค้าข้างนอก" s={r2(r.sales - ic[r.e].s)} /></> : null}
                {icShow && ic[r.e]?.c ? <><Sub t="ต้นทุนจากร้านในเครือ" c={ic[r.e].c} /><Sub t="ต้นทุนข้างนอก" c={r2(r.cost - ic[r.e].c)} /></> : null}
              </Fragment>))}
              {icShow && <tr className="muted"><td>หักยอดระหว่างร้าน</td><td className="r">{fmt(-icS, 2)}</td><td className="r">{fmt(-icC, 2)}</td><td></td><td className="r">{Math.abs(icS - icC) > 0.004 ? fmt(r2(icC - icS), 2) : ""}</td><td></td><td className="r">{Math.abs(icS - icC) > 0.004 ? fmt(r2(icC - icS), 2) : ""}</td></tr>}</tbody>
            <tfoot><tr><td>{icShow ? "รวม (ยอดจริง)" : "รวม"}</td><td className="r">{fmt(r2(T.sales - (icShow ? icS : 0)), 2)}</td><td className="r">{fmt(r2(T.cost - (icShow ? icC : 0)), 2)}</td><td className="r">{fmt(r2(T.exp), 2)}</td><td className="r">{fmt(r2(T.profit + (icShow ? icC - icS : 0)), 2)}</td>
              <td className="r">{fmt(r2(T.vdue), 2)}</td><td className="r b">{fmt(r2(T.after + (icShow ? icC - icS : 0)), 2)}</td></tr></tfoot>
          </table></div>)}
        <p className="small muted">จากสมุดบัญชีของแต่ละร้าน (ลงจากหน้าร้าน + หน้าคลังกลาง) · ต้นทุนรวม VAT ซื้อ · VAT ต้องจ่าย = VAT ขาย − VAT ซื้อของเดือนนี้ (VAT ในบัญชีเริ่ม ธ.ค. 69 · โรงลูกชิ้นไม่คิด VAT ของที่ส่งร้านในชื่อเดียวกัน) · คลังกลาง (ขายตรง) = ของที่กดปุ่ม "ขาย" หน้าสต๊อก · ยังไม่หักภาษีเงินได้
          · โรงลูกชิ้นยังไม่มีต้นทุนก่อน พ.ย. 69 · ลูกชิ้นปิ้งยังไม่หักต้นทุนลูกชิ้น · ไม่แสดงเงินคงเหลือ เพราะบัญชียังไม่มียอดเงินตั้งต้น</p>
      </div>
      <SalesChart supabase={supabase} date={data.date} stamp={data} errText={errText} />
      <BuyCats supabase={supabase} from={from} to={to} stamp={data} errText={errText} />
      <ExportCard data={data} />
    </>
  );
}

/* ── เมนูสินค้า ── */
/* ── หัวข้อและหมวด (19 พ.ย. 2569 บอสหนึ่ง: เพิ่ม/แก้ไข/เปลี่ยนชื่อ/ย้ายตำแหน่ง ได้เอง) ──
   หัวข้อ = inv_cat_groups · หมวด = inv_categories (group_id, sort_order)
   เปลี่ยนชื่อหมวด = ฟังก์ชัน inv_rename_category (ย้ายสินค้า + คู่บัญชีตามไปเอง)
   เพิ่มหมวด = inv_add_category: ใช้บัญชีเหมือนหมวดเดิม หรือสร้างบรรทัดบัญชีใหม่ทุกร้าน
   ลบได้เฉพาะที่ว่าง · มีของแล้ว = ซ่อน */
function CatManager({ data, reload, setMsg }) {
  const [edit, setEdit] = useState(null), [err, setErr] = useState(""), [busy, setBusy] = useState(false), [showHidden, setShowHidden] = useState(false);
  const [ng, setNg] = useState({ name: "", note: "" });
  const [nc, setNc] = useState({ name: "", group: "", mode: "like", like: "", acc: "", food: true });
  const groups = data.groups.filter((g) => showHidden || g.is_active);
  const cats = data.allCats.filter((c) => showHidden || c.is_active);
  const itemCount = (name) => data.items.filter((i) => i.category === name).length;
  const run = async (fn, ok) => {
    setBusy(true); setErr("");
    try { await fn(); if (ok) setMsg(ok); await reload(); } catch (e) { setErr(errText(e)); }
    setBusy(false);
  };
  // ย้ายขึ้น/ลง: เรียงใหม่ทั้งชุดเป็น 10, 20, 30 … แล้วบันทึกเฉพาะที่เปลี่ยน
  const move = (table, list, i, d, key) => run(async () => {
    const j = i + d; if (j < 0 || j >= list.length) return;
    const arr = [...list]; [arr[i], arr[j]] = [arr[j], arr[i]];
    for (let k = 0; k < arr.length; k++) { const so = (k + 1) * 10;
      if (arr[k].sort_order !== so) chk(await supabase.from(table).update({ sort_order: so }).eq(key, arr[k][key])); }
  });
  const catsIn = (gid) => cats.filter((c) => (gid ? c.group_id === gid : !c.group_id || !data.groups.some((g) => g.id === c.group_id)));

  const saveGroup = (g) => run(async () => {
    if (!edit.name.trim()) throw new Error("ใส่ชื่อหัวข้อ");
    chk(await supabase.from("inv_cat_groups").update({ name: edit.name.trim(), note: edit.note.trim() || null }).eq("id", g.id)); setEdit(null);
  }, "บันทึกหัวข้อแล้ว");
  const renameCat = (c) => run(async () => {
    const n = edit.name.trim(); if (n === c.name) { setEdit(null); return; }
    chk(await supabase.rpc("inv_rename_category", { p_old: c.name, p_new: n })); setEdit(null);
  }, "เปลี่ยนชื่อหมวดแล้ว");
  const delGroup = (g) => { if (catsIn(g.id).length) return setErr("ย้ายหรือลบหมวดในหัวข้อนี้ก่อน หรือใช้ปุ่มซ่อน");
    if (window.confirm(`ลบหัวข้อ "${g.name}" ?`)) run(async () => chk(await supabase.from("inv_cat_groups").delete().eq("id", g.id)), "ลบหัวข้อแล้ว"); };
  const delCat = (c) => { if (itemCount(c.name)) return setErr(`หมวด "${c.name}" มีสินค้าอยู่ ${itemCount(c.name)} รายการ — ใช้ปุ่มซ่อนแทน`);
    if (window.confirm(`ลบหมวด "${c.name}" ?`)) run(async () => {
      chk(await supabase.from("inv_category_accounts").delete().eq("category", c.name));
      chk(await supabase.from("inv_categories").delete().eq("name", c.name)); }, "ลบหมวดแล้ว"); };
  const addGroup = () => run(async () => {
    if (!ng.name.trim()) throw new Error("ใส่ชื่อหัวข้อ");
    const so = Math.max(0, ...data.groups.map((g) => g.sort_order || 0)) + 10;
    chk(await supabase.from("inv_cat_groups").insert({ name: ng.name.trim(), note: ng.note.trim() || null, sort_order: so })); setNg({ name: "", note: "" });
  }, "เพิ่มหัวข้อแล้ว");
  // 7 ธ.ค. 2569: หัวข้อของบ้าน (home_only) ไม่ลงบัญชีร้าน → ไม่ถามบรรทัดบัญชี ไม่สร้าง/คัดลอกบรรทัดบัญชี
  const ncHome = !!data.groups.find((g) => String(g.id) === String(nc.group))?.home_only;
  const addCat = () => run(async () => {
    if (!nc.name.trim()) throw new Error("ใส่ชื่อหมวด");
    if (!ncHome && nc.mode === "like" && !nc.like) throw new Error("เลือกหมวดที่จะลงบัญชีเหมือนกัน");
    if (!ncHome && nc.mode === "new" && !nc.acc.trim()) throw new Error("ใส่ชื่อบรรทัดบัญชีใหม่");
    const code = chk(await supabase.rpc("inv_add_category", { p_name: nc.name.trim(), p_group: nc.group || null,
      p_like: !ncHome && nc.mode === "like" ? nc.like : null, p_acc_name: !ncHome && nc.mode === "new" ? nc.acc.trim() : null, p_food: nc.food }));
    setNc({ name: "", group: nc.group, mode: "like", like: "", acc: "", food: true });
    if (code) setMsg(`เพิ่มหมวดแล้ว · สร้างบรรทัดบัญชี ${code} ให้ทุกร้าน`);
  }, nc.mode === "new" && !ncHome ? null : "เพิ่มหมวดแล้ว");

  const Arrows = ({ onUp, onDown, first, last }) => (
    <span className="nw"><button className="ghost sm arr" disabled={busy || first} onClick={onUp} aria-label="ย้ายขึ้น">▲</button>
      <button className="ghost sm arr" disabled={busy || last} onClick={onDown} aria-label="ย้ายลง">▼</button></span>);
  const catRow = (c, i, list) => {
    const editing = edit?.cat === c.name;
    return (
      <div key={c.name} className={"cm-cat" + (c.is_active ? "" : " cm-hid")}>
        <Arrows first={i === 0} last={i === list.length - 1} onUp={() => move("inv_categories", list, i, -1, "name")} onDown={() => move("inv_categories", list, i, 1, "name")} />
        {editing ? <>
          <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} style={{ flex: "1 1 160px" }} autoFocus />
          <button className="sm" disabled={busy} onClick={() => renameCat(c)}>บันทึก</button><button className="link" onClick={() => setEdit(null)}>ยกเลิก</button>
        </> : <>
          <span className="cm-name">{c.name}<small className="muted"> · {itemCount(c.name)} รายการ{c.is_active ? "" : " · ซ่อนอยู่"}</small></span>
          <select className="cm-sel" value={c.group_id || ""} disabled={busy} title="ย้ายไปหัวข้อ"
            onChange={(e) => run(async () => chk(await supabase.from("inv_categories").update({ group_id: e.target.value || null, sort_order: 9999 }).eq("name", c.name)), "ย้ายหมวดแล้ว")}>
            <option value="">— ไม่มีหัวข้อ —</option>{data.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select>
          <button className="link" onClick={() => { setErr(""); setEdit({ cat: c.name, name: c.name }); }}>เปลี่ยนชื่อ</button>
          <button className="link" disabled={busy} onClick={() => run(async () => chk(await supabase.from("inv_categories").update({ is_active: !c.is_active }).eq("name", c.name)), c.is_active ? "ซ่อนหมวดแล้ว" : "แสดงหมวดแล้ว")}>{c.is_active ? "ซ่อน" : "แสดง"}</button>
          {!itemCount(c.name) && <button className="link red" onClick={() => delCat(c)}>ลบ</button>}
        </>}
      </div>);
  };

  return (
    <div className="card">
      <div className="bar"><h2 style={{ margin: 0 }}>หัวข้อและหมวด</h2>
        <label className="chk small" style={{ marginLeft: "auto" }}><input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /> แสดงที่ซ่อน</label></div>
      <p className="small muted">ลำดับที่นี่ = ลำดับในหน้าซื้อของ · ▲▼ ย้ายขึ้นลง · เปลี่ยนชื่อหมวดแล้วสินค้าในหมวดย้ายตามเอง · ลบได้เฉพาะที่ว่าง (มีของแล้วใช้ "ซ่อน")</p>
      {err && <p className="red">{err}</p>}
      {groups.map((g, gi) => {
        const editing = edit?.group === g.id, list = catsIn(g.id);
        return (
          <div key={g.id} className={"cm-grp" + (g.is_active ? "" : " cm-hid")}>
            <div className="cm-gh">
              <Arrows first={gi === 0} last={gi === groups.length - 1} onUp={() => move("inv_cat_groups", groups, gi, -1, "id")} onDown={() => move("inv_cat_groups", groups, gi, 1, "id")} />
              {editing ? <>
                <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="ชื่อหัวข้อ" style={{ flex: "1 1 180px" }} autoFocus />
                <input value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} placeholder="คำอธิบาย (ตัวเล็กสีเทา)" style={{ flex: "1 1 180px" }} />
                <button className="sm" disabled={busy} onClick={() => saveGroup(g)}>บันทึก</button><button className="link" onClick={() => setEdit(null)}>ยกเลิก</button>
              </> : <>
                <b className="cm-name">{g.name}{g.note && <small className="muted"> · {g.note}</small>}{g.is_active ? "" : <small className="muted"> · ซ่อนอยู่</small>}</b>
                <button className="link" onClick={() => { setErr(""); setEdit({ group: g.id, name: g.name, note: g.note || "" }); }}>แก้ชื่อ</button>
                <button className="link" disabled={busy} onClick={() => run(async () => chk(await supabase.from("inv_cat_groups").update({ is_active: !g.is_active }).eq("id", g.id)), g.is_active ? "ซ่อนหัวข้อแล้ว" : "แสดงหัวข้อแล้ว")}>{g.is_active ? "ซ่อน" : "แสดง"}</button>
                {!list.length && <button className="link red" onClick={() => delGroup(g)}>ลบ</button>}
              </>}
            </div>
            {list.map((c, i) => catRow(c, i, list))}
            {!list.length && <p className="small muted" style={{ margin: "4px 0 8px 12px" }}>ยังไม่มีหมวด</p>}
          </div>);
      })}
      {catsIn(null).length > 0 && <div className="cm-grp"><div className="cm-gh"><b className="cm-name muted">ไม่มีหัวข้อ</b></div>{catsIn(null).map((c, i, l) => catRow(c, i, l))}</div>}

      <h3>เพิ่มหัวข้อ</h3>
      <div className="row">
        <label style={{ flex: "1 1 180px" }}>ชื่อหัวข้อ<input value={ng.name} onChange={(e) => setNg({ ...ng, name: e.target.value })} style={{ width: "100%" }} /></label>
        <label style={{ flex: "1 1 180px" }}>คำอธิบาย<input value={ng.note} onChange={(e) => setNg({ ...ng, note: e.target.value })} style={{ width: "100%" }} /></label>
        <button disabled={busy} onClick={addGroup} style={{ marginBottom: 8 }}>เพิ่มหัวข้อ</button>
      </div>

      <h3>เพิ่มหมวด</h3>
      <div className="row">
        <label style={{ flex: "1 1 180px" }}>ชื่อหมวด<input value={nc.name} placeholder="เช่น ค่าไข่"
          onChange={(e) => { const v = e.target.value; setNc((x) => ({ ...x, name: v, acc: !x.acc || x.acc === "ต้นทุน" + x.name.replace(/^ค่า/, "") ? "ต้นทุน" + v.replace(/^ค่า/, "") : x.acc })); }} style={{ width: "100%" }} /></label>
        <label>อยู่ในหัวข้อ<select value={nc.group} onChange={(e) => setNc({ ...nc, group: e.target.value })}>
          <option value="">— ไม่มีหัวข้อ —</option>{data.groups.filter((g) => g.is_active).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
      </div>
      {ncHome ? <p className="small muted" style={{ margin: "8px 0 4px" }}>หมวดของบ้าน ไม่ลงบัญชีร้าน</p> : <>
      <p className="small" style={{ margin: "8px 0 4px" }}>เงินที่ซื้อของในหมวดนี้ ไปรวมที่บรรทัดไหนในรายงานกำไร-ขาดทุน</p>
      <label className="chk"><input type="radio" checked={nc.mode === "like"} onChange={() => setNc({ ...nc, mode: "like" })} /> ใช้บรรทัดเดียวกับหมวด
        <select value={nc.like} disabled={nc.mode !== "like"} onChange={(e) => setNc({ ...nc, like: e.target.value })} style={{ display: "inline-block", margin: "0 0 0 6px" }}>
          <option value="">— เลือกหมวด —</option>{data.cats.map((c) => <option key={c.name}>{c.name}</option>)}</select></label>
      <label className="chk"><input type="radio" checked={nc.mode === "new"} onChange={() => setNc({ ...nc, mode: "new" })} /> สร้างบรรทัดใหม่ชื่อ
        <input value={nc.acc} disabled={nc.mode !== "new"} onChange={(e) => setNc({ ...nc, acc: e.target.value })} placeholder="เช่น ต้นทุนไข่" style={{ display: "inline-block", width: "11em", margin: "0 0 0 6px" }} /></label>
      {nc.mode === "new" && <div className="row" style={{ marginLeft: 28 }}>
        <label className="chk"><input type="radio" checked={nc.food} onChange={() => setNc({ ...nc, food: true })} /> ต้นทุนวัตถุดิบอาหาร</label>
        <label className="chk"><input type="radio" checked={!nc.food} onChange={() => setNc({ ...nc, food: false })} /> ค่าใช้จ่ายอื่น</label>
        <span className="small muted" style={{ paddingBottom: 10 }}>สร้างให้ทุกร้าน (ร้านลาบ ก๋วยเตี๋ยว โรงลูกชิ้น ซัน เกด)</span></div>}
      </>}
      <button disabled={busy} onClick={addCat} style={{ marginTop: 8 }}>เพิ่มหมวด</button>
    </div>
  );
}

/* นับของเหลือที่ร้านลาบ/ก๋วยเตี๋ยว (inv_items.shop_count · 15 ธ.ค. 2569) */
const SHOP_COUNT = [["none", "ไม่นับ"], ["daily", "ทุกวัน"]];   // เลิก "สิ้นเดือน" 18 ธ.ค. 2569
function ItemsTab({ data, reload, setMsg }) {
  const [edits, setEdits] = useState({}), [q, setQ] = useState(""), [busy, setBusy] = useState(false);
  const [nw, setNw] = useState({ name: "", cat: "", unit: "", tier2: false }), [err, setErr] = useState("");
  const val = (it, k) => (edits[it.id]?.[k] ?? it[k]);
  const setE = (id, k, v) => setEdits((e) => ({ ...e, [id]: { ...e[id], [k]: v } }));
  const dirty = Object.keys(edits);
  const list = data.items.filter((i) => !q || i.name.includes(q) || (i.category || "").includes(q));

  const saveAll = async () => {
    setBusy(true); setErr("");
    try {
      for (const id of dirty) {
        const e = edits[id], it = data.itemById[id], row = {};
        if ("name" in e) {
          const nm = (e.name || "").trim();
          if (!nm) throw new Error("ชื่อสินค้าว่างไม่ได้");
          if (data.items.some((x) => x.id !== id && x.name === nm)) throw new Error(`มีสินค้าชื่อ "${nm}" อยู่แล้ว`);
          e.name = nm;
        }
        for (const k of ["name", "category", "unit", "buy_unit", "pack_qty", "start_price", "tier", "shop_count", "min_qty", "is_active"]) if (k in e && e[k] !== it[k]) row[k] = e[k];
        if (Object.keys(row).length) chk(await supabase.from("inv_items").update({ ...row, updated_at: new Date().toISOString() }).eq("id", id));
      }
      setEdits({}); setMsg("บันทึกสินค้าแล้ว"); await reload();
    } catch (e) { setErr(errText(e)); }
    setBusy(false);
  };
  const delItem = async (it) => {
    setErr("");
    if (edits[it.id]) return window.alert("แถวนี้มีการแก้ที่ยังไม่บันทึก — กดบันทึกหรือยกเลิกก่อน");
    setBusy(true); await deleteItem(it, reload, setMsg); setBusy(false);
  };
  const add = async () => {
    setErr("");
    if (!nw.name.trim() || !nw.cat || !nw.unit.trim()) return setErr("ใส่ชื่อ หมวด และหน่วย");
    if (data.items.some((i) => i.name === nw.name.trim())) return setErr("มีสินค้าชื่อนี้แล้ว");
    try {
      chk(await supabase.from("inv_items").insert({ name: nw.name.trim(), category: nw.cat, unit: nw.unit.trim(), tier: nw.tier2 ? 2 : 1 }));
      setNw({ name: "", cat: "", unit: "", tier2: false }); setMsg("เพิ่มสินค้าแล้ว"); await reload();
    } catch (e) { setErr(errText(e)); }
  };

  return (
    <>
      <CatManager data={data} reload={reload} setMsg={setMsg} />
      <div className="card">
        <div className="bar"><h2 style={{ margin: 0 }}>สินค้า ({data.items.length})</h2>
          <SearchBox placeholder="ค้นหา" value={q} onChange={setQ} style={{ marginLeft: "auto", width: "12em" }} /></div>
        <div className="scroll"><table className="grid">
          <thead><tr><th>ชื่อ</th><th style={{ textAlign: "left" }}>หมวด</th><th style={{ textAlign: "left" }}>หน่วย</th><th style={{ textAlign: "left" }}>ซื้อเป็น (ละกี่หน่วย)</th><th>ราคาตั้งต้น/หน่วย</th><th>เตือนเมื่อ<br /><span className="small muted">เหลือต่ำกว่า</span></th><th>นับสิ้นเดือน</th><th>นับที่ร้าน<br /><span className="small muted">ลาบ/ก๋วยเตี๋ยว</span></th><th>ใช้อยู่</th><th></th></tr></thead>
          <tbody>{list.map((it) => (
            <tr key={it.id} style={edits[it.id] ? { background: "var(--warn)" } : null}>
              <td><input value={val(it, "name") || ""} onChange={(e) => setE(it.id, "name", e.target.value)} style={{ minWidth: "10em", width: "100%" }} />{it.is_produced && <span className="tag">ผลิตเอง</span>}</td>
              <td><select value={val(it, "category") || ""} onChange={(e) => setE(it.id, "category", e.target.value)}>
                <option value="">—</option>{data.cats.map((c) => <option key={c.name}>{c.name}</option>)}
                {it.category && !data.cats.some((c) => c.name === it.category) && <option>{it.category}</option>}</select></td>
              <td><input value={val(it, "unit") || ""} onChange={(e) => setE(it.id, "unit", e.target.value)} style={{ width: "5em" }} /></td>
              <td className="nw"><input placeholder="ลัง" value={val(it, "buy_unit") || ""} onChange={(e) => setE(it.id, "buy_unit", e.target.value.trim() || null)} style={{ width: "4.5em" }} />
                {" "}<input inputMode="decimal" placeholder="12" value={val(it, "pack_qty") ?? ""} onChange={(e) => setE(it.id, "pack_qty", A(e.target.value) > 0 ? A(e.target.value) : null)} style={{ width: "3.5em" }} /></td>
              <td className="r nw"><input inputMode="decimal" placeholder="—" value={val(it, "start_price") ?? ""}
                onChange={(e) => { const x = e.target.value.replace(/[^0-9.]/g, ""); setE(it.id, "start_price", x === "" ? null : x); }} style={{ width: "5em" }} />
                {data.lastBy[it.id] && !data.lastBy[it.id].start && <div className="small muted">ซื้อล่าสุด {fmt(A(data.lastBy[it.id].unit_price), 2)}</div>}</td>
              <td className="r"><input inputMode="decimal" placeholder="—" aria-label={"เตือนเมื่อเหลือต่ำกว่า " + it.name} value={val(it, "min_qty") ?? ""}
                onChange={(e) => { const x = e.target.value.replace(/[^0-9.]/g, ""); setE(it.id, "min_qty", x === "" ? null : x); }} style={{ width: "4em" }} /></td>
              <td className="r"><input type="checkbox" checked={val(it, "tier") === 2} onChange={(e) => setE(it.id, "tier", e.target.checked ? 2 : 1)} /></td>
              <td><select aria-label={"นับที่ร้าน " + it.name} value={val(it, "shop_count") || "none"} onChange={(e) => setE(it.id, "shop_count", e.target.value)}>
                {SHOP_COUNT.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></td>
              <td className="r"><input type="checkbox" checked={!!val(it, "is_active")} onChange={(e) => setE(it.id, "is_active", e.target.checked)} /></td>
              <td><button className="link red" disabled={busy} onClick={() => delItem(it)}>ลบ</button></td>
            </tr>))}</tbody>
        </table></div>
        {dirty.length > 0 && <div className="row"><button disabled={busy} onClick={saveAll}>บันทึก {dirty.length} รายการ</button>
          <button className="ghost" onClick={() => setEdits({})}>ยกเลิก</button></div>}
        <p className="small muted">หน่วย = หน่วยเล็กที่ใช้ในคลังและตอนเบิก (เช่น ขวด, ถุง) · ซื้อเป็น = หน่วยตอนซื้อ + จำนวนหน่วยเล็กต่อ 1 หน่วยซื้อ (เช่น ลัง 24) — หน้าซื้อของกรอกเป็นลังได้ ระบบแปลงเป็นขวดให้</p>
        <p className="small muted">ราคาตั้งต้น = ราคาต่อ 1 หน่วยเล็ก ใช้ใส่ให้ในหน้าซื้อของเฉพาะสินค้าที่ยังไม่เคยซื้อ · ซื้อแล้วระบบใช้ราคาซื้อล่าสุดเอง</p>
        <p className="small muted">เตือนเมื่อเหลือต่ำกว่า = จำนวนในคลังกลาง (หน่วยเล็ก) ต่ำกว่านี้จะขึ้นแถบแดงในแท็บสต๊อก · เว้นว่าง = ไม่เตือน · 0 = เตือนเมื่อหมด</p>
        <p className="small muted">นับที่ร้าน = นับของเหลือที่ร้านลาบ/ร้านก๋วยเตี๋ยว: ทุกวัน = การ์ด "นับของเหลือ" หน้าร้าน · ไม่นับ = ย้ายไปร้านแล้วถือว่าใช้หมด</p>
        <p className="small muted">หมวดใช้เลือกบัญชีต้นทุนของแต่ละร้าน (หมวดที่ร้านนั้นไม่มีคู่บัญชี = ลงเบ็ดเตล็ด)</p>
      </div>
      <div className="card">
        <h2>เพิ่มสินค้าใหม่</h2>
        <div className="row">
          <label style={{ flex: "1 1 180px" }}>ชื่อ<input value={nw.name} onChange={(e) => setNw({ ...nw, name: e.target.value })} style={{ width: "100%" }} /></label>
          <label>หมวด<select value={nw.cat} onChange={(e) => setNw({ ...nw, cat: e.target.value })}><option value="">— เลือก —</option>{data.cats.map((c) => <option key={c.name}>{c.name}</option>)}</select></label>
          <label>หน่วย<input value={nw.unit} onChange={(e) => setNw({ ...nw, unit: e.target.value })} style={{ width: "6em" }} /></label>
        </div>
        <label className="chk"><input type="checkbox" checked={nw.tier2} onChange={(e) => setNw({ ...nw, tier2: e.target.checked })} /> นับสิ้นเดือน</label>
        {err && <p className="red">{err}</p>}
        <button onClick={add}>เพิ่มสินค้า</button>
      </div>
    </>
  );
}

/* ── เมนู คชจ.คงที่ ──
   28 พ.ย. 2569 เฟส 1: ค่าเช่า ไฟ น้ำ POS อินเทอร์เน็ต ทุกร้าน → monthly_expenses
   29 พ.ย.: iPad/คอม = ตาราง ประเภท × ร้าน · มือถือ = ปุ่มเลือกร้าน · "ใช้ยอดเดือนก่อน" · สด/โอน แตะป้าย · ✓
   30 พ.ย. (บอสหนึ่ง เลือกแบบ ข "แก้เลย"): บันทึกแล้วลงสมุดบัญชีทันที (RPC wh_post_monthly → ใบ ME-YYMM วันสิ้นเดือน ใบเดียวต่อร้าน
   เหมือนปุ่ม "ปิดยอด" หน้าร้าน) · เพิ่ม ค่าโฆษณา (6340) · ค่า Subscribe (6350 = ผลรวมรายการย่อย fixed_subs) · คอลัมน์ "บ้าน"
   (home_fixed + Subscribe บ้าน — ไม่ลงบัญชีกิจการไหน) · เดือนที่หน้าร้านปิดยอดแล้ว (is_closed) แก้ไม่ได้ที่นี่ */
const FIXED_BASE = [["6110", "ค่าเช่า"], ["6120", "ค่าไฟ"], ["6130", "ค่าน้ำ"], ["6310", "ค่า POS"], ["6320", "ค่าเน็ต/โทรศัพท์"], ["6340", "ค่าโฆษณา"], ["6350", "ค่า Subscribe"], ["6360", "ค่าทำบัญชี"],
  // 14 ธ.ค. 2569 (บอสหนึ่ง "แก้เลย"): หัวข้อ "ภาษี / ค่าธรรมเนียม" เริ่มที่ FIXED_TAX_FROM (sql/36_garbage_taxes.sql)
  ["6370", "ภาษีสรรพสามิต"], ["6371", "ภาษีป้าย"], ["6372", "ภาษีที่ดินและสิ่งปลูกสร้าง"], ["6373", "ค่าต่อใบอนุญาต (อย. ฯลฯ)"], ["6374", "ค่าประกันสังคม"], ["6390", "ค่าปรับ"], ["7010", "ภาษีบุคคลธรรมดา"]];
const FIXED_TAX_FROM = "6370", FIXED_TAX_TITLE = "ภาษี / ค่าธรรมเนียม";
const isTaxBase = (b) => b >= FIXED_TAX_FROM;   // ทุกแถวตั้งแต่ภาษีสรรพสามิตลงไป = รายการย่อยของแถว "ภาษี / ค่าธรรมเนียม"
// 22 ธ.ค. 2569: จำ ซ่อน/ไม่ซ่อน ล่าสุดของเครื่องนี้ (localStorage "wh-fx-sub" / "wh-fx-tax" = "1" กาง · "0" ซ่อน · ไม่มี = ยังไม่เคยกด)
const loadOpen = (k) => { try { const v = localStorage.getItem(k); return v === "1" ? true : v === "0" ? false : null; } catch { return null; } };
const keepOpen = (k, v) => { try { localStorage.setItem(k, v ? "1" : "0"); } catch { /* เครื่องไม่ให้จำ */ } };
const SUB_BASE = "6350";
const FIXED_ENTS = [["LS", "ร้านลาบ"], ["NS", "ก๋วยเตี๋ยว"], ["FT", "โรงลูกชิ้น"], ["GBS", "ซัน"], ["GBK", "เกด"]];
const HOME = "HOME";
const FIXED_COLS = [...FIXED_ENTS, [HOME, "บ้าน"]];
const HOME_KIND = { 6110: "rent", 6120: "elec", 6130: "water", 6320: "net", 6360: "acct", 7010: "pit" };
// 6 ธ.ค. 2569: ไม่ได้จ่ายทุกเดือน — ไม่บังคับ ✓ และไม่เติมจาก "ใช้ยอดเดือนก่อน" (ภาษีสรรพสามิต/บุคคลธรรมดา)
const FIXED_OPTIONAL = new Set([SUB_BASE, "6340", "6360", "6370", "6371", "6372", "6373", "6374", "6390", "7010"]);
const NO_COPY = new Set(["6370", "6371", "6372", "6373", "6390", "7010", "pit"]);   // ประกันสังคม (6374) เติมจากเดือนก่อนได้
// จ่ายจากไหน (DB 62): "cash" · "pool" · "LS"/"NS"/"FT"/"GBK" = บัญชีร้าน · "ME:<id>" = บัญชีส่วนตัว · ว่าง = บัญชีร้านตัวเอง (ซันใช้บัญชีโรงงาน · บ้านแบบเก่า = ไม่รู้บัญชี)
const NO_ACC = { pay_entity: null, personal_bank_id: null };
const fixPay = (c, row) => { const m = row?.payment_method || "cash"; if (m !== "transfer") return m; if (row.personal_bank_id) return "ME:" + row.personal_bank_id; return row.pay_entity || (c === HOME ? ME : c === "GBS" ? "FT" : c); };
const fixPatch = (v) => (v === "cash" || v === "pool" ? { payment_method: v, pay_date: null, ...NO_ACC } : { payment_method: "transfer", ...NO_ACC, ...(isMe(v) ? { personal_bank_id: meId(v) } : { pay_entity: v }) });
const FIX_SHORT = { LS: "ลาบ", NS: "ก๋วยเตี๋ยว", FT: "โรงงาน", GBK: "เกด" };
const fixPayShort = (v) => (v === "cash" ? "สด" : v === "pool" ? "กองกลาง" : "โอน·" + (FIX_SHORT[v] || (PBANKS.find((b) => b.id === meId(v))?.name || "ส่วนตัว").replace(/^บัญชี\s*/, "")));
const prevPeriod = (p) => { const [y, m] = p.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; };

function FixedTab({ date, setMsg }) {
  const period = date.slice(0, 7), pPeriod = prevPeriod(period);
  const [d, setD] = useState(null), [err, setErr] = useState("");
  const [draft, setDraft] = useState({}), [busy, setBusy] = useState(false);
  const [wide, setWide] = useState(() => window.innerWidth >= 720), [ent, setEnt] = useState("NS");
  const [newSub, setNewSub] = useState({ name: "", owner: "NS", amt: "" });
  // 30 พ.ย. 17:11: รายการย่อย Subscribe อยู่ใต้แถวในตาราง · subOpen null = เครื่องนี้ยังไม่เคยกด (กางถ้ายังกรอกไม่ครบ) · addOpen = เปิดช่องเพิ่มรายการ
  const [subOpen, setSubOpen] = useState(() => loadOpen("wh-fx-sub")), [taxOpen, setTaxOpen] = useState(() => loadOpen("wh-fx-tax") ?? false), [addOpen, setAddOpen] = useState(false);
  useEffect(() => { setAddOpen(false); }, [period]);
  useEffect(() => { const f = () => setWide(window.innerWidth >= 720); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []);
  const load = useCallback(async () => {
    setErr("");
    try {
      const codes = FIXED_ENTS.flatMap(([e]) => FIXED_BASE.map(([b]) => `${b}-${e}`));
      const cols = "id,entity,account_code,amount,payment_method,is_closed,pay_date,pay_entity,personal_bank_id", hcols = "id,kind,amount,payment_method,pay_date,pay_entity,personal_bank_id";
      const [accs, rows, prev, subs, sa, saP, hm, hmP] = await Promise.all([
        fetchAll("accounts", "code,name,entity", (q) => q.in("code", codes), "code"),
        fetchAll("monthly_expenses", cols, (q) => q.eq("period", period)),
        fetchAll("monthly_expenses", cols, (q) => q.eq("period", pPeriod)),
        fetchAll("fixed_subs", "id,owner,name,default_amount,sort_order", (q) => q.eq("is_active", true), "sort_order"),
        fetchAll("fixed_sub_amounts", "id,sub_id,amount", (q) => q.eq("period", period)),
        fetchAll("fixed_sub_amounts", "id,sub_id,amount", (q) => q.eq("period", pPeriod)),
        fetchAll("home_fixed", hcols, (q) => q.eq("period", period)),
        fetchAll("home_fixed", hcols, (q) => q.eq("period", pPeriod)),
      ]);
      const by = (list, k) => Object.fromEntries(list.map((r) => [k(r), r]));
      setD({ has: new Set(accs.map((a) => a.code)), rowMap: by(rows, (r) => `${r.entity}|${r.account_code}`), prev,
        prevMap: by(prev, (r) => `${r.entity}|${r.account_code}`), subs, subAmt: by(sa, (r) => r.sub_id), subPrev: by(saP, (r) => r.sub_id),
        home: by(hm, (r) => r.kind), homePrev: by(hmP, (r) => r.kind) });
      setDraft({});
    } catch (e) { setErr(errText(e)); }
  }, [period, pPeriod]);
  useEffect(() => { load(); }, [load]);

  const post = async (e) => chk(await supabase.rpc("wh_post_monthly", { p_ent: e, p_period: period }));
  const now = () => new Date().toISOString();
  // เขียนแถว monthly_expenses (มีแล้วแก้ · ไม่มีเพิ่ม) — ยังไม่ลงบัญชี
  const writeMonthly = async (e, code, patch) => {
    const cur = d.rowMap[`${e}|${code}`];
    if (cur && cur.is_closed) return false;
    // 22 ธ.ค. 2569 (DB 60): จ่ายโอน = ต้องมีวันที่โอน (ค่าเริ่ม = วันที่เลือกอยู่บนหน้า) · สด = ไม่มี
    const how = patch.payment_method || cur?.payment_method || (code.startsWith(SUB_BASE) ? "transfer" : "cash");
    if (how !== "transfer") patch = { ...patch, pay_date: null, ...NO_ACC };
    else if (!("pay_date" in patch) && !cur?.pay_date) patch = { ...patch, pay_date: date };
    if (cur) chk(await supabase.from("monthly_expenses").update({ ...patch, updated_at: now() }).eq("entity", e).eq("period", period).eq("account_code", code));
    else chk(await supabase.from("monthly_expenses").insert({ entity: e, period, account_code: code, amount: patch.amount ?? 0,
      payment_method: patch.payment_method || (code.startsWith(SUB_BASE) ? "transfer" : "cash"), has_tax_invoice: false, is_closed: false, pay_date: patch.pay_date ?? null,
      pay_entity: patch.pay_entity ?? null, personal_bank_id: patch.personal_bank_id ?? null, updated_at: now() }));
    return true;
  };
  const run = async (fn, ok = "บันทึกแล้ว") => {
    setBusy(true); setErr("");
    try { await fn(); setMsg(ok); await load(); } catch (x) { setErr(errText(x)); await load(); }
    setBusy(false);
  };
  // บันทึก 1 ช่องของร้าน → ลงบัญชีร้านนั้นทันที
  const saveEnt = (e, code, patch) => run(async () => { if (await writeMonthly(e, code, patch)) await post(e); }, "บันทึกและลงบัญชีแล้ว");
  const postHome = async () => chk(await supabase.rpc("wh_post_home_fixed", { p_period: period }));   // โอนจากบัญชีร้าน = ลงใบร้านจ่ายแทน
  const saveHome = (kind, patch) => run(async () => {
    const cur = d.home[kind];
    if (patch.payment_method === "transfer" && !cur?.pay_date) patch = { ...patch, pay_date: date };
    if (cur) chk(await supabase.from("home_fixed").update({ ...patch, updated_at: now() }).eq("period", period).eq("kind", kind));
    else chk(await supabase.from("home_fixed").insert({ period, kind, amount: patch.amount ?? 0, payment_method: patch.payment_method || "cash", updated_at: now() }));
    await postHome();
  });
  // ยอด Subscribe ของร้าน = ผลรวมรายการย่อย → เขียน 6350-ร้าน แล้วลงบัญชี
  const syncSubs = async (owner, amtById) => {
    if (owner === HOME) return;
    const code = `${SUB_BASE}-${owner}`;
    if (!d.has.has(code)) return;
    const sum = r2(d.subs.filter((s) => s.owner === owner).reduce((t, s) => t + A(amtById[s.id] ?? d.subAmt[s.id]?.amount), 0));
    const cur = d.rowMap[`${owner}|${code}`];
    if (!cur && !sum) return;
    if (await writeMonthly(owner, code, { amount: sum })) await post(owner);
  };
  const saveSub = (s, amount) => run(async () => {
    chk(await supabase.from("fixed_sub_amounts").upsert({ sub_id: s.id, period, amount, updated_at: now() }, { onConflict: "sub_id,period" }));
    await syncSubs(s.owner, { [s.id]: amount });
  }, s.owner === HOME ? "บันทึกแล้ว" : "บันทึกและลงบัญชีแล้ว");
  const addSub = () => run(async () => {
    const name = newSub.name.trim();
    if (!name) throw new Error("ใส่ชื่อรายการ เช่น Spotify");
    const maxSort = Math.max(0, ...d.subs.filter((s) => s.owner === newSub.owner).map((s) => s.sort_order || 0));
    chk(await supabase.from("fixed_subs").insert({ owner: newSub.owner, name, default_amount: A(newSub.amt), sort_order: maxSort + 1 }));
    setNewSub((x) => ({ ...x, name: "", amt: "" })); setAddOpen(false); setSubOpen(true);
  }, "เพิ่มรายการแล้ว");
  const hideSub = (s) => {
    if (!window.confirm(`เลิกใช้ "${s.name}" ? (ยอดเดือนนี้ของรายการนี้จะถูกลบ เดือนก่อนๆ ไม่เปลี่ยน)`)) return;
    run(async () => {
      chk(await supabase.from("fixed_sub_amounts").delete().eq("sub_id", s.id).eq("period", period));
      chk(await supabase.from("fixed_subs").update({ is_active: false }).eq("id", s.id));
      d.subs = d.subs.filter((x) => x.id !== s.id);
      await syncSubs(s.owner, { [s.id]: 0 });
    }, "เลิกใช้รายการแล้ว");
  };
  // ใช้ยอดเดือนก่อน: เติมเฉพาะช่องที่ยังว่าง (ไม่ทับ) · Subscribe ไม่มีเดือนก่อน = ใช้ยอดปกติ · onlyCol = เฉพาะคอลัมน์นั้น (มือถือ)
  const copyPrev = (onlyCol) => run(async () => {
    let n = 0; const touched = new Set();
    for (const p of d.prev) {
      if (onlyCol && p.entity !== onlyCol) continue;
      if (!(A(p.amount) > 0) || !d.has.has(p.account_code) || p.account_code.startsWith(SUB_BASE) || NO_COPY.has(p.account_code.slice(0, 4)) || d.rowMap[`${p.entity}|${p.account_code}`]) continue;
      if (await writeMonthly(p.entity, p.account_code, { amount: A(p.amount), payment_method: p.payment_method, pay_entity: p.pay_entity ?? null, personal_bank_id: p.personal_bank_id ?? null })) { n++; touched.add(p.entity); }
    }
    let hn = 0;
    if (!onlyCol || onlyCol === HOME) for (const [kind, p] of Object.entries(d.homePrev)) {
      if (!(A(p.amount) > 0) || d.home[kind] || NO_COPY.has(kind)) continue;
      chk(await supabase.from("home_fixed").insert({ period, kind, amount: A(p.amount), payment_method: p.payment_method, pay_entity: p.pay_entity ?? null, personal_bank_id: p.personal_bank_id ?? null,
        pay_date: p.payment_method === "transfer" ? date : null, updated_at: now() })); n++; hn++;
    }
    if (hn) await postHome();
    const fill = {};
    for (const s of d.subs) {
      if (onlyCol && s.owner !== onlyCol) continue;
      if (d.subAmt[s.id]) continue;
      const amt = A(d.subPrev[s.id]?.amount) || A(s.default_amount);
      if (!amt) continue;
      chk(await supabase.from("fixed_sub_amounts").insert({ sub_id: s.id, period, amount: amt, updated_at: now() }));
      (fill[s.owner] = fill[s.owner] || {})[s.id] = amt; n++;
    }
    for (const [owner, m] of Object.entries(fill)) { await syncSubs(owner, m); touched.delete(owner); }
    for (const e of touched) await post(e);
    if (!n) throw new Error("ไม่มีช่องว่างที่เดือนก่อนมียอด");
  }, "เติมยอดเดือนก่อนแล้ว");

  if (!d) return err ? <p className="red pad">{err}</p> : <p className="muted pad">กำลังโหลด…</p>;
  const codeOf = (e, b) => `${b}-${e}`;
  const subsOf = (c) => d.subs.filter((s) => s.owner === c);
  const subSum = (c) => r2(subsOf(c).reduce((t, s) => t + A(d.subAmt[s.id]?.amount), 0));
  const avail = (c, b) => (c === HOME ? !!HOME_KIND[b] || b === SUB_BASE : d.has.has(codeOf(c, b)));
  const amountOf = (c, b) => (c === HOME ? (b === SUB_BASE ? subSum(HOME) : A(d.home[HOME_KIND[b]]?.amount)) : A(d.rowMap[`${c}|${codeOf(c, b)}`]?.amount));
  const colTotal = (c) => r2(FIXED_BASE.reduce((s, [b]) => s + (avail(c, b) ? amountOf(c, b) : 0), 0));
  const colDone = (c) => FIXED_BASE.every(([b]) => !avail(c, b) || FIXED_OPTIONAL.has(b) || amountOf(c, b) > 0);
  const shopTotal = r2(FIXED_ENTS.reduce((s, [e]) => s + colTotal(e), 0));
  const subOwners = [...FIXED_ENTS.filter(([e]) => d.has.has(codeOf(e, SUB_BASE))), [HOME, "บ้าน"]];

  const amountInput = (key, cur, prevAmt, locked, onSave, big, ph) => {
    const shown = draft[key] !== undefined ? draft[key] : cur != null ? String(cur) : "";
    // 22 ธ.ค. 2569: ไม่ได้แก้อยู่ = โชว์แบบมีลูกน้ำ ทศนิยม 2 ตำแหน่ง ให้หลักตรงกัน · แตะแล้วเป็นเลขดิบ
    return <input className={"num" + (cur != null && !A(cur) ? " zero" : "")} inputMode="decimal" disabled={locked || busy} value={draft[key] === undefined && A(cur) > 0 ? fmt(A(cur), 2) : shown}
      onFocus={() => setDraft((x) => (x[key] === undefined ? { ...x, [key]: cur == null || !A(cur) ? "" : String(A(cur)) } : x))}
      placeholder={ph || (prevAmt > 0 ? `${wide && !big ? "ก่อน" : "เดือนก่อน"} ${fmt(prevAmt)}` : "–")}
      onChange={(ev) => setDraft((x) => ({ ...x, [key]: ev.target.value.replace(/[^0-9.]/g, "") }))}
      onBlur={() => {
        const raw = draft[key]; if (raw === undefined) return;
        setDraft((x) => { const n = { ...x }; delete n[key]; return n; });
        if ((cur == null || !A(cur)) && String(raw).trim() === "") return;
        if (cur != null && A(raw) === A(cur)) return;
        onSave(A(raw));
      }} />;
  };
  // ป้ายจ่ายจากไหน (22 ธ.ค. 2569 DB 62): ป้ายเล็ก มีช่องเลือกของเครื่องซ้อนอยู่ข้างบน แตะครั้งเดียวได้รายการเลย
  const payChip = (c, row, locked, save) => { const v = fixPay(c, row);
    return <span className={"fxpay" + (v === "cash" ? " cash" : "") + (v !== "cash" && v !== "pool" ? " on" : "")}><span>{fixPayShort(v)}</span>
      <select aria-label={"จ่ายจาก " + (FIXED_COLS.find(([k]) => k === c) || [])[1]} value={v} disabled={locked || busy} onChange={(ev) => save(fixPatch(ev.target.value))}>
        {c === HOME ? <option value="cash">เงินสด / กองกลาง</option> : <><option value="cash">เงินสดร้านนี้</option><option value="pool">กองกลาง</option></>}
        <optgroup label="โอนจาก">{trAccs(v === "cash" || v === "pool" ? undefined : v).filter(([k]) => k !== ME || v === ME).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</optgroup></select></span>; };

  // วันที่โอนจริง — การ์ดยอดโอนหน้าร้านนับเงินออกวันนั้น
  const payDate = (c, b, row) => row && row.payment_method === "transfer" && A(row.amount) > 0 ? (
    <label className="fxpd small muted"><span>{row.pay_date ? dm(row.pay_date) : "ใส่วันที่"}</span><input type="date" aria-label="โอนวันที่" onClick={(ev) => { try { ev.currentTarget.showPicker(); } catch { /* เครื่องเปิดปฏิทินเอง */ } }} value={row.pay_date || ""} disabled={busy || row.is_closed}
      onChange={(ev) => { if (!ev.target.value) return; if (c === HOME) saveHome(HOME_KIND[b], { pay_date: ev.target.value }); else saveEnt(c, codeOf(c, b), { pay_date: ev.target.value }); }} /></label>) : null;
  const cell = (c, b) => {
    if (!avail(c, b)) return null;   // กิจการนี้ไม่มีรายการนี้ = เว้นว่าง
    const key = `${c}|${b}`;
    if (b === SUB_BASE) {   // ผลรวมรายการย่อย (แก้ที่รายการย่อย)
      const sum = subSum(c), row = c === HOME ? null : d.rowMap[`${c}|${codeOf(c, b)}`];
      return <span className="fxc fxsub"><span className="fxsv">{sum ? fmt(sum, 2) : <span className="muted">{subsOf(c).length ? "–" : ""}</span>}</span>
        <span className="fxm">{sum > 0 && <span className="fxok">✓</span>}
          {row && sum > 0 && payChip(c, row, row.is_closed, (x) => saveEnt(c, codeOf(c, b), x))}</span>{payDate(c, b, row)}</span>;
    }
    if (c === HOME) {
      const kind = HOME_KIND[b], cur = d.home[kind], filled = A(cur?.amount) > 0;
      return <span className="fxc">{amountInput(key, cur ? cur.amount : null, A(d.homePrev[kind]?.amount), false, (v) => saveHome(kind, { amount: v }))}
        <span className="fxm">{filled && <span className="fxok">✓</span>}
          {filled && payChip(c, cur, false, (x) => saveHome(kind, x))}</span>{payDate(c, b, cur)}</span>;
    }
    const code = codeOf(c, b), cur = d.rowMap[`${c}|${code}`], pv = d.prevMap[`${c}|${code}`], locked = !!(cur && cur.is_closed), filled = A(cur?.amount) > 0;
    return <span className="fxc">{amountInput(key, cur ? cur.amount : null, A(pv?.amount), locked, (v) => saveEnt(c, code, { amount: v }))}
      <span className="fxm">{filled && <span className="fxok">✓</span>}
        {filled && payChip(c, cur, locked, (x) => saveEnt(c, code, x))}
        {locked && <span className="small muted">ปิดยอดแล้ว</span>}</span>{payDate(c, b, cur)}</span>;
  };
  // ช่องกรอกรายการย่อย Subscribe 1 รายการ (✓ + ✕ เลิกใช้)
  const subLocked = (c) => c !== HOME && !!d.rowMap[`${c}|${codeOf(c, SUB_BASE)}`]?.is_closed;
  const subCell = (s) => {
    const locked = subLocked(s.owner);
    return <span className="fxc">{amountInput(`sub|${s.id}`, d.subAmt[s.id] ? d.subAmt[s.id].amount : null, 0, locked, (v) => saveSub(s, v), !wide,
      A(d.subPrev[s.id]?.amount) > 0 ? `${wide ? "ก่อน" : "เดือนก่อน"} ${fmt(d.subPrev[s.id].amount)}` : A(s.default_amount) > 0 ? `ปกติ ${fmt(s.default_amount)}` : "0")}
      <span className="fxm">{A(d.subAmt[s.id]?.amount) > 0 && <span className="fxok">✓</span>}
        {!locked && <button type="button" className="fxx" disabled={busy} onClick={() => hideSub(s)} title={`เลิกใช้ ${s.name}`} aria-label={`เลิกใช้ ${s.name}`}>✕</button>}</span></span>;
  };
  const subList = (c) => subsOf(c).map((s) => <div className="fxr fxsr" key={s.id}><span>{s.name}</span>{subCell(s)}</div>);
  const missingSub = subOwners.some(([c]) => subsOf(c).some((s) => !(A(d.subAmt[s.id]?.amount) > 0)));
  const isSubOpen = subOpen ?? missingSub;
  const addForm = (fixedOwner) => addOpen ? (
    <div className="row fxadd">
      <input autoFocus placeholder="ชื่อรายการ เช่น Spotify" value={newSub.name} onChange={(e) => setNewSub((x) => ({ ...x, name: e.target.value }))} />
      {!fixedOwner && <select value={newSub.owner} onChange={(e) => setNewSub((x) => ({ ...x, owner: e.target.value }))}>
        {subOwners.map(([o, n]) => <option key={o} value={o}>{n}</option>)}</select>}
      <input className="num" inputMode="decimal" placeholder="ยอดปกติ" value={newSub.amt} style={{ width: "6em" }}
        onChange={(e) => setNewSub((x) => ({ ...x, amt: e.target.value.replace(/[^0-9.]/g, "") }))} />
      <button type="button" className="sm" disabled={busy} onClick={() => { if (fixedOwner) newSub.owner = fixedOwner; addSub(); }}>เพิ่ม</button>
      <button type="button" className="ghost sm" onClick={() => setAddOpen(false)}>ยกเลิก</button>
    </div>) : <button type="button" className="link small fxaddbtn" onClick={() => setAddOpen(true)}>+ เพิ่มรายการ</button>;
  const toggle = (label, on, set, key) => <button type="button" className="fxtog" onClick={() => { set(!on); keepOpen(key, !on); }} aria-expanded={on}>
    {label}<span className="qa">{on ? "▴" : "▾"}</span></button>;
  const subToggle = (label) => toggle(label, isSubOpen, setSubOpen, "wh-fx-sub");
  const taxToggle = () => toggle(FIXED_TAX_TITLE, taxOpen, setTaxOpen, "wh-fx-tax");
  const taxCell = (c) => { const has = FIXED_BASE.some(([b]) => isTaxBase(b) && avail(c, b)), sum = r2(FIXED_BASE.reduce((t, [b]) => t + (isTaxBase(b) && avail(c, b) ? amountOf(c, b) : 0), 0));
    return <span className="fxc fxsub"><span className="fxsv">{sum ? fmt(sum, 2) : <span className="muted">{has ? "–" : ""}</span>}</span></span>; };
  const canCopy = true;
  const firstTax = FIXED_BASE.find(([b]) => isTaxBase(b) && avail(ent, b))?.[0];   // มือถือ: แถวภาษีแรกที่กิจการนี้มี (บ้านมีแค่ภาษีบุคคลธรรมดา)

  return (<>
    <div className="card fx">
      <div className="bar"><h2 style={{ margin: 0 }}>คชจ.คงที่ เดือน {period}</h2>
        <span className="muted small" style={{ marginLeft: "auto" }}>รวมร้าน <b>{fmt(shopTotal, 2)}</b> · บ้าน <b>{fmt(colTotal(HOME), 2)}</b> บาท</span></div>
      <p className="small muted" style={{ margin: "4px 0 10px" }}>กรอกแล้วกดออกจากช่อง = บันทึกและลงบัญชีร้านนั้นทันที · แตะป้าย "สด" เพื่อเลือกว่าจ่ายจากไหน · บ้านไม่เป็นค่าใช้จ่ายของร้านไหน</p>
      {err && <p className="red">{err}</p>}
      {wide ? (
        <>
          <div className="fxwrap"><table className="fxt">
            <thead><tr><th></th>{FIXED_COLS.map(([c, n]) => <th key={c} className={c === HOME ? "fxhome" : ""}>{n}{colDone(c) ? " ✓" : ""}</th>)}</tr></thead>
            <tbody>
              {FIXED_BASE.map(([b, label]) => (
                <React.Fragment key={b}>
                  {b === FIXED_TAX_FROM && <tr className="fxtax"><th>{taxToggle()}</th>{FIXED_COLS.map(([c]) => <td key={c} className={c === HOME ? "fxhome" : ""}>{taxCell(c)}</td>)}</tr>}
                  {(!isTaxBase(b) || taxOpen) && <tr className={isTaxBase(b) ? "fxsubrow fxtaxrow" : ""}><th>{b === SUB_BASE ? subToggle(label) : label}</th>
                    {FIXED_COLS.map(([c]) => <td key={c} className={c === HOME ? "fxhome" : ""}>{cell(c, b)}</td>)}</tr>}
                  {b === SUB_BASE && isSubOpen && <>
                    {subOwners.flatMap(([c]) => subsOf(c)).map((s) => (
                      <tr key={s.id} className="fxsubrow"><th>{s.name}</th>
                        {FIXED_COLS.map(([c]) => <td key={c} className={c === HOME ? "fxhome" : ""}>{c === s.owner ? subCell(s) : null}</td>)}</tr>))}
                    <tr className="fxsubrow"><th colSpan={FIXED_COLS.length + 1} style={{ textAlign: "left" }}>{addForm(null)}</th></tr>
                  </>}
                </React.Fragment>))}
              <tr className="fxsum"><th>รวม</th>{FIXED_COLS.map(([c]) => <td key={c} className={c === HOME ? "fxhome" : ""}>{fmt(colTotal(c), 2)}</td>)}</tr>
            </tbody>
          </table></div>
          <button type="button" className="ghost sm" style={{ marginTop: 12 }} disabled={busy || !canCopy} onClick={() => copyPrev()}>
            ใช้ยอดเดือนก่อน (เติมช่องที่ยังว่าง ทุกร้าน + บ้าน)</button>
        </>
      ) : (
        <>
          <div className="segbar" role="group" aria-label="เลือกกิจการ">
            {FIXED_COLS.map(([c, n]) => <button key={c} type="button" className={ent === c ? "on" : ""} onClick={() => setEnt(c)}>{n}{colDone(c) ? " ✓" : ""}</button>)}
          </div>
          <div className="bar" style={{ marginTop: 12 }}><b>{FIXED_COLS.find(([c]) => c === ent)[1]}</b>
            <span style={{ marginLeft: "auto" }}>รวม <b>{fmt(colTotal(ent), 2)}</b></span></div>
          {FIXED_BASE.filter(([b]) => avail(ent, b)).map(([b, label]) => (
            <React.Fragment key={b}>
              {b === firstTax && <div className="fxr fxtax"><span>{taxToggle()}</span>{taxCell(ent)}</div>}
              {(!isTaxBase(b) || taxOpen) && <div className={"fxr" + (isTaxBase(b) ? " fxsr" : "")}><span>{b === SUB_BASE ? subToggle(label) : label}</span>{cell(ent, b)}</div>}
              {b === SUB_BASE && isSubOpen && <div className="fxsubm">{subList(ent)}{addForm(ent)}</div>}
            </React.Fragment>))}
          <button type="button" className="ghost sm" style={{ marginTop: 12, width: "100%" }} disabled={busy} onClick={() => copyPrev(ent)}>
            ใช้ยอดเดือนก่อน ({FIXED_COLS.find(([c]) => c === ent)[1]})</button>
        </>
      )}
    </div>
    <VatCard period={period} date={date} setMsg={setMsg} />
  </>);
}

/* ── จ่าย VAT (ภ.พ.30) — 6 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" (sql/23_vat.sql) ──
   ร้านลาบ/ก๋วยเตี๋ยว/FT: เปิดกล่องนี้ = ตั้ง VAT ขายสิ้นเดือนใหม่ (ใบ VA ยอดขาย×7/107, ตั้งแต่ ธ.ค. 69) · ซัน/เกด แยก VAT ตอนปิดยอดอยู่แล้ว
   ต้องจ่าย = ภาษีขาย − ภาษีซื้อ สะสม ณ สิ้นเดือน (หลังหักเดือนที่จ่ายแล้ว) · จ่ายไม่ตรง → ส่วนต่างลง 6380 ปรับปรุง VAT
   21 ธ.ค. 2569 บอสหนึ่งเลือก "แบบใหม่" (sql/56_vat_group.sql): แยกตามชื่อผู้เสียภาษี — ก๋วยเตี๋ยว+โรงลูกชิ้น+ซัน+เกด ยื่นใบเดียว
   (เงินออกจากร้านก๋วยเตี๋ยว ร้านอื่นในกลุ่มค้างร้านก๋วยเตี๋ยว) · ร้านลาบยื่นแยก · โรงลูกชิ้นคิด VAT ขายเฉพาะขายข้างนอก */
const VAT_GROUPS = [["NS", "ชื่อร้านก๋วยเตี๋ยว", [["NS", "ก๋วยเตี๋ยว"], ["FT", "โรงลูกชิ้น"], ["GBS", "ซัน"], ["GBK", "เกด"], ["WH", "คลังกลาง"]]],
  ["LS", "ชื่อร้านลาบ", [["LS", "ร้านลาบ"]]]];
function VatCard({ period, date, setMsg }) {
  const [rows, setRows] = useState(null), [err, setErr] = useState(""), [pay, setPay] = useState(null), [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setErr("");
    try { const { data, error } = await supabase.rpc("wh_vat_status", { p_period: period }); if (error) throw error; setRows(data || []); }
    catch (e) { setErr(errText(e)); }
  }, [period]);
  useEffect(() => { setRows(null); setPay(null); load(); }, [load]);
  const by = Object.fromEntries((rows || []).map((r) => [r.entity, r]));
  const due = (r) => r2(Math.max(0, A(r.out_bal) - A(r.in_bal)));
  const carry = (r) => r2(Math.max(0, A(r.in_bal) - A(r.out_bal)));
  const sum = (ms, f) => r2(ms.reduce((t, [e]) => t + (by[e] ? f(by[e]) : 0), 0));
  const save = async (gdue) => {
    if (!(A(pay.amt) >= 0) || pay.amt === "") return setErr("ใส่ยอดที่จ่าย (จ่าย 0 ได้)");
    setBusy(true); setErr("");
    try {
      chk(await supabase.rpc("wh_vat_pay_group", { p_ent: pay.e, p_period: period, p_date: pay.date, p_amount: A(pay.amt), p_method: pay.method, p_note: pay.note }));
      setPay(null); setMsg("บันทึกจ่าย VAT และลงบัญชีแล้ว"); await load();
    } catch (e) { setErr(errText(e)); }
    setBusy(false);
  };
  const del = async (head, name) => {
    if (!window.confirm(`ลบการจ่าย VAT ${name} เดือน ${period} ? (ใบบัญชีจ่าย VAT จะถูกลบ)`)) return;
    setBusy(true); setErr("");
    try { chk(await supabase.rpc("wh_vat_unpay_group", { p_ent: head, p_period: period })); setMsg("ลบแล้ว"); await load(); }
    catch (e) { setErr(errText(e)); }
    setBusy(false);
  };
  return (
    <div className="card" id="vat-card">
      <h2>VAT (ภ.พ.30) เดือน {period}</h2>
      {err && <p className="red">{err}</p>}
      {!rows ? <p className="muted">กำลังคำนวณ…</p> : (
        <div className="scroll"><table className="grid">
          <thead><tr><th>ผู้เสียภาษี</th><th>VAT ขาย<div className="small muted">เดือนนี้</div></th><th>VAT ซื้อ<div className="small muted">เดือนนี้</div></th>
            <th>ต้องจ่าย<div className="small muted">สะสม</div></th><th>จ่ายแล้ว</th><th></th></tr></thead>
          <tbody>{VAT_GROUPS.map(([head, gname, ms]) => {
            const h = by[head]; if (!h) return null;
            const gdue = sum(ms, due), gcarry = sum(ms, carry), multi = ms.length > 1;
            const later = ms.some(([e]) => by[e]?.later_paid);
            const open = pay && pay.e === head;
            return (
              <React.Fragment key={head}>
                <tr className="vat-head"><td className="b">{gname}{multi && <div className="small muted">ยื่นรวม {ms.map(([, n]) => n).join(" · ")}</div>}</td>
                  <td className="r">{fmt(sum(ms, (r) => A(r.out_month)), 2)}</td><td className="r">{fmt(sum(ms, (r) => A(r.in_month)), 2)}</td>
                  <td className={"r b" + (gdue > 0 && h.paid == null ? " red" : "")}>{fmt(gdue, 2)}
                    {gcarry > 0 && <div className="small muted">เครดิตยกไป {fmt(gcarry, 2)}</div>}</td>
                  <td className="r">{h.paid != null ? <>{fmt(h.paid, 2)}<div className="small muted">{dm(h.pay_date)}{h.payment_method === "transfer" ? " · โอน" : " · สด"}</div></> : "—"}</td>
                  <td className="nw">{later ? <span className="small muted">จ่ายเดือนหลังแล้ว</span> : <>
                    <button className="link" disabled={busy} onClick={() => { setErr(""); setPay(open ? null : { e: head, amt: String(h.paid != null ? A(h.paid) : gdue), date: h.pay_date || date, method: h.payment_method || "transfer", note: h.note || "" }); }}>{h.paid != null ? "แก้" : "จ่าย"}</button>
                    {h.paid != null && <button className="link red" disabled={busy} onClick={() => del(head, gname)}>ลบ</button>}</>}</td></tr>
                {multi && ms.map(([e, n]) => { const r = by[e]; if (!r) return null; return (
                  <tr key={e} className="muted small"><td style={{ paddingLeft: "1.2em" }}>↳ {n}{e === "FT" && <div className="small">ไม่รวมที่ส่งร้านในเครือ</div>}</td>
                    <td className="r">{fmt(r.out_month, 2)}</td><td className="r">{fmt(r.in_month, 2)}</td><td className="r">{fmt(due(r), 2)}</td><td></td><td></td></tr>); })}
                {open && <tr><td colSpan={6} style={{ background: "var(--warn)" }}>
                  <div className="row">
                    <label>วันที่จ่าย<input type="date" value={pay.date} onChange={(ev) => setPay({ ...pay, date: ev.target.value })} /></label>
                    <label>จ่ายจริง (บาท)<Num value={pay.amt} onChange={(v) => setPay({ ...pay, amt: v })} w="7em" /></label>
                    <label>จ่ายจาก<select value={pay.method} onChange={(ev) => setPay({ ...pay, method: ev.target.value })}>
                      <option value="transfer">เงินโอน (บัญชี{multi ? "ร้านก๋วยเตี๋ยว" : "ร้าน"})</option><option value="cash">เงินสด (ลิ้นชัก{multi ? "ร้านก๋วยเตี๋ยว" : "ร้าน"})</option></select></label>
                    <label style={{ flex: "1 1 120px" }}>หมายเหตุ<input value={pay.note} onChange={(ev) => setPay({ ...pay, note: ev.target.value })} style={{ width: "100%" }} /></label>
                  </div>
                  {A(pay.amt) !== gdue && pay.amt !== "" && <p className="small muted">ต่างจากที่ระบบคิด {fmt(r2(A(pay.amt) - gdue), 2)} บาท → ลงบัญชี "ปรับปรุง VAT" ของร้าน{multi ? "ก๋วยเตี๋ยว" : "นี้"} (เช่น ค่าปรับ/เงินเพิ่ม หรือ VAT ซื้อที่ระบบไม่มี)</p>}
                  {multi && <p className="small muted">เงินออกจากร้านก๋วยเตี๋ยว · ส่วนของโรงลูกชิ้น/ซัน/เกด ขึ้นเป็นหนี้ระหว่างร้าน (ค้างร้านก๋วยเตี๋ยว) · ส่วนของคลังกลาง (ของที่ขายตรง) ถือเป็นเงินกองกลาง ไม่ตั้งหนี้</p>}
                  <div className="row"><button disabled={busy} onClick={() => save(gdue)}>{busy ? "กำลังบันทึก…" : "บันทึกจ่าย VAT"}</button>
                    <button className="ghost" onClick={() => setPay(null)}>ยกเลิก</button></div>
                </td></tr>}
              </React.Fragment>);
          })}</tbody>
        </table></div>)}
      <p className="small muted">แยกตามชื่อผู้เสียภาษี: ก๋วยเตี๋ยว โรงลูกชิ้น ซัน เกด และของที่ขายจากคลังกลาง ชื่อเดียวกัน ยื่นใบเดียว · ร้านลาบยื่นแยก ·
        VAT ขาย = ยอดขายรวม VAT × 7/107 (ตั้งให้อัตโนมัติทุกครั้งที่เปิดกล่องนี้ ตั้งแต่ ธ.ค. 69) · โรงลูกชิ้นรวมค่าส่งที่เก็บจากลูกค้าด้วย แต่ไม่คิด VAT ของที่ส่งร้านในชื่อเดียวกัน (ก๋วยเตี๋ยว/ส.1/ซัน/เกด) ·
        VAT ซื้อ = จากใบกำกับที่จดในหน้าซื้อของ · ยื่นจริงต่างจากระบบ → ส่วนต่างลง "ปรับปรุง VAT" ให้เอง</p>
    </div>
  );
}

/* ── แท็บ "บ้าน" (30 พ.ย. 2569 บอสหนึ่ง "แก้เลย"): สรุปรายจ่ายบ้านรายเดือน — ดูอย่างเดียว ──
   1) เบิกจากคลังกลาง (inv_moves main→home ลบที่คืน home→main) มูลค่าตามทุน (unit_cost + unit_vat)
   2) ซื้อให้บ้านโดยตรง (inv_purchases for_loc = home) · 3) คชจ.คงที่บ้าน (home_fixed + Subscribe บ้าน)
   ไม่ลงบัญชีกิจการไหน · ลิงก์แท็บ = wh/?view=home */
const IS_HOME = initialParam("view", ["home"], "") === "home";
const HOME_KIND_NAME = { rent: "ค่าเช่า", elec: "ค่าไฟ", water: "ค่าน้ำ", net: "ค่าเน็ต/โทรศัพท์", acct: "ค่าทำบัญชี", pit: "ภาษีบุคคลธรรมดา" };

function HomePage({ date }) {
  const period = date.slice(0, 7);
  const [d, setD] = useState(null), [err, setErr] = useState(""), [open, setOpen] = useState({});
  useEffect(() => {
    let live = true; setD(null); setErr("");
    (async () => {
      const from = period + "-01", to = (() => { const [y, m] = period.split("-").map(Number); return `${period}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`; })();
      const [mvOut, mvBack, pur, hf, subs, sa] = await Promise.all([
        fetchAll("inv_moves", "id,move_date,item_id,qty,unit_cost,unit_vat,note", (q) => q.eq("to_loc", "home").gte("move_date", from).lte("move_date", to), "move_date"),
        fetchAll("inv_moves", "id,move_date,item_id,qty,unit_cost,unit_vat,note", (q) => q.eq("from_loc", "home").gte("move_date", from).lte("move_date", to), "move_date"),
        fetchAll("inv_purchases", "id,purchase_date,item_id,qty,amount,vendor_name,note", (q) => q.eq("for_loc", "home").gte("purchase_date", from).lte("purchase_date", to), "purchase_date"),
        fetchAll("home_fixed", "kind,amount,payment_method", (q) => q.eq("period", period)),
        fetchAll("fixed_subs", "id,name,sort_order", (q) => q.eq("owner", "HOME"), "sort_order"),
        fetchAll("fixed_sub_amounts", "sub_id,amount", (q) => q.eq("period", period)),
      ]);
      const ids = [...new Set([...mvOut, ...mvBack, ...pur].map((r) => r.item_id))];
      const [items, allCats, hgroups] = await Promise.all([
        ids.length ? fetchAll("inv_items", "id,name,unit,category", (q) => q.in("id", ids)) : [],
        fetchAll("inv_categories", "name,sort_order,group_id", (q) => q, "name"),
        fetchAll("inv_cat_groups", "id", (q) => q.eq("home_only", true)),
      ]);
      const hg = new Set(hgroups.map((g) => g.id));
      if (live) setD({ mvOut, mvBack, pur, hf, subs, sa, item: Object.fromEntries(items.map((i) => [i.id, i])),
        hcats: allCats.filter((c) => hg.has(c.group_id)).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)).map((c) => c.name) });
    })().catch((e) => live && setErr(errText(e)));
    return () => { live = false; };
  }, [period]);

  if (err) return <p className="red pad">{err}</p>;
  if (!d) return <p className="muted pad">กำลังโหลด…</p>;
  const val = (m) => r2(A(m.qty) * (A(m.unit_cost) + A(m.unit_vat)));
  const draws = [...d.mvOut.map((m) => ({ ...m, v: val(m), q: A(m.qty) })), ...d.mvBack.map((m) => ({ ...m, v: -val(m), q: -A(m.qty), back: true }))];
  const purs = d.pur.map((p) => ({ ...p, v: A(p.amount), q: A(p.qty) }));
  const saBy = Object.fromEntries(d.sa.map((r) => [r.sub_id, A(r.amount)]));
  const fixedRows = [...d.hf.filter((r) => A(r.amount) > 0).map((r) => [HOME_KIND_NAME[r.kind] || r.kind, A(r.amount)]),
    ...d.subs.filter((s) => saBy[s.id] > 0).map((s) => [s.name, saBy[s.id]])];
  const sum = (list) => r2(list.reduce((t, x) => t + x, 0));
  const tDraw = sum(draws.map((x) => x.v)), tPur = sum(purs.map((x) => x.v)), tFix = sum(fixedRows.map((x) => x[1])), grand = r2(tDraw + tPur + tFix);
  // รวมตามหมวด (เบิก + ซื้อ)
  const byCat = {};
  for (const x of [...draws, ...purs]) { const c = d.item[x.item_id]?.category || "ไม่มีหมวด"; byCat[c] = r2((byCat[c] || 0) + x.v); }
  if (tFix) byCat["คชจ.คงที่ (เช่า ไฟ น้ำ เน็ต Subscribe)"] = tFix;
  // สรุปรายคน × หมวด (ซื้อในหมวดค่าใช้จ่ายบ้าน) — ชื่อคน = ชื่อสินค้าตัดวงเล็บท้าย · ไม่ตรงรายชื่อ = แถว "อื่นๆ"
  const pc = {}, pcRows = {};
  for (const x of purs) { const it = d.item[x.item_id]; if (!it || !d.hcats.includes(it.category)) continue;
    const who = HOME_PEOPLE.includes(homeShort(it.name)) ? homeShort(it.name) : "อื่นๆ", k = who + "|" + it.category;
    pc[k] = r2((pc[k] || 0) + x.v); (pcRows[k] = pcRows[k] || []).push(x); }
  const pcWho = [...HOME_PEOPLE, ...(Object.keys(pc).some((k) => k.startsWith("อื่นๆ|")) ? ["อื่นๆ"] : [])];
  const pcCell = (w, c) => pc[w + "|" + c] || 0;
  const pcRowT = (w) => r2(d.hcats.reduce((t, c) => t + pcCell(w, c), 0)), pcColT = (c) => r2(pcWho.reduce((t, w) => t + pcCell(w, c), 0));
  const pcAll = r2(pcWho.reduce((t, w) => t + pcRowT(w), 0));
  const shortCat = (c) => c.replace(/^ค่า/, "");
  const thD = (s) => { const [, m, dd] = s.split("-"); return `${+dd}/${+m}`; };
  const section = (key, title, total, rows, render) => (
    <div className="qc open" style={{ marginTop: 10 }}>
      <div className="qh" onClick={() => setOpen((o) => ({ ...o, [key]: !o[key] }))}>
        <span className="qa">{open[key] ? "▾" : "▸"}</span><span className="qct">{title}</span>
        <span className="muted small">{rows.length} รายการ</span><span className="qsum">{total ? fmt(total, 2) : "—"}</span></div>
      {open[key] && <div className="qr">{rows.length ? <table className="grid"><tbody>{rows.map(render)}</tbody></table> : <p className="small muted pad">ไม่มีรายการ</p>}</div>}
    </div>);
  return (
    <div className="card">
      <div className="bar"><h2 style={{ margin: 0 }}>รายจ่ายบ้าน เดือน {period}</h2>
        <span style={{ marginLeft: "auto" }}>รวม <b>{fmt(grand, 2)}</b> บาท</span></div>
      <p className="small muted" style={{ margin: "4px 0 6px" }}>ดูอย่างเดียว · กรอกที่คลังกลาง: เบิกไป "บ้าน" (หน้าสต๊อก) · ซื้อของ คชจ.ของ "บ้าน" · คชจ.คงที่ คอลัมน์บ้าน · ไม่ลงบัญชีร้านไหน</p>
      <h3 className="fxh3">สรุปรายคน (ซื้อในหมวดค่าใช้จ่ายบ้าน)</h3>
      <div style={{ overflowX: "auto" }}><table className="grid hpc"><thead><tr><th>คน</th>{d.hcats.map((c) => <th key={c} className="r">{shortCat(c)}</th>)}<th className="r">รวม</th></tr></thead>
        <tbody>{pcWho.map((w) => <tr key={w}><td className="nw">{w === "บ้าน" ? "บ้าน (ใช้ร่วม)" : w}</td>
          {d.hcats.map((c) => { const v = pcCell(w, c), k = w + "|" + c;
            return <td key={c} className="r">{v ? <button className="link" onClick={() => setOpen((o) => ({ ...o, pc: o.pc === k ? null : k }))}>{fmt(v, 2)}</button> : <span className="muted">—</span>}</td>; })}
          <td className="r"><b>{pcRowT(w) ? fmt(pcRowT(w), 2) : "—"}</b></td></tr>)}</tbody>
        <tfoot><tr><td>รวม</td>{d.hcats.map((c) => <td key={c} className="r">{pcColT(c) ? fmt(pcColT(c), 2) : "—"}</td>)}<td className="r">{fmt(pcAll, 2)}</td></tr></tfoot></table></div>
      {open.pc && pcRows[open.pc] && <div className="qr" style={{ marginTop: 6 }}><p className="small" style={{ margin: "4px 0" }}><b>{open.pc.split("|")[0]} · {open.pc.split("|")[1]}</b> <button className="link" onClick={() => setOpen((o) => ({ ...o, pc: null }))}>ปิด</button></p>
        <table className="grid"><tbody>{pcRows[open.pc].map((x) => <tr key={x.id}><td className="nw">{thD(x.purchase_date)}</td><td>{x.note || d.item[x.item_id]?.name}{x.vendor_name && <span className="small muted"> · {x.vendor_name}</span>}</td><td className="r">{fmt(x.v, 2)}</td></tr>)}</tbody></table></div>}
      <p className="small muted" style={{ margin: "4px 0 0" }}>แตะตัวเลขเพื่อดูรายการ · ไม่รวมของที่เบิกจากคลังกลางและคชจ.คงที่ (ดูด้านล่าง)</p>
      {section("draw", "เบิกจากคลังกลาง (มูลค่าตามทุน)", tDraw, draws, (x) => { const it = d.item[x.item_id];
        return <tr key={x.id + (x.back ? "b" : "")}><td className="nw">{thD(x.move_date)}</td><td>{it?.name || "?"}{x.back && <span className="small muted"> (คืนคลัง)</span>}
          {x.note && <span className="small muted"> · {x.note}</span>}</td><td className="r nw">{fmt(x.q)} {it?.unit || ""}</td><td className="r">{fmt(x.v, 2)}</td></tr>; })}
      {section("buy", "ซื้อให้บ้านโดยตรง", tPur, purs, (x) => { const it = d.item[x.item_id];
        return <tr key={x.id}><td className="nw">{thD(x.purchase_date)}</td><td>{it?.name || "?"}{x.vendor_name && <span className="small muted"> · {x.vendor_name}</span>}</td>
          <td className="r nw">{fmt(x.q)} {it?.unit || ""}</td><td className="r">{fmt(x.v, 2)}</td></tr>; })}
      {section("fix", "คชจ.คงที่บ้าน", tFix, fixedRows, ([n, v]) => <tr key={n}><td>{n}</td><td className="r">{fmt(v, 2)}</td></tr>)}
      <h3 className="fxh3">แยกตามหมวด</h3>
      <table className="grid"><tbody>
        {Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([c, v]) => <tr key={c}><td>{c}</td><td className="r">{fmt(v, 2)}</td></tr>)}
        {!Object.keys(byCat).length && <tr><td className="muted">ยังไม่มีรายจ่ายบ้านเดือนนี้</td></tr>}
      </tbody><tfoot><tr><td>รวม</td><td className="r">{fmt(grand, 2)}</td></tr></tfoot></table>
    </div>);
}

/* ── เมนู "บัญชีธนาคาร" (19 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 11:54 · DB 50) ──
   การ์ดบัญชีละใบ: ยอดตามระบบ (ยอดตั้งต้น + สมุดบัญชีตั้งแต่วันตั้งต้น) · ยอดที่จดล่าสุด · ส่วนต่าง
   แตะ "ดูประวัติ" = เงินเข้า-ออกรายวันแบบสมุดบัญชีธนาคาร + ลิงก์ "แก้" ไปหน้าที่ลงรายการนั้น (แก้รายการที่หน้าเดิมที่เดียว)
   แก้ในแท็บนี้ได้: ชื่อธนาคาร · เลขบัญชี 4 ตัวท้าย · ยอดตั้งต้น (เลือกวันได้ ตั้งต้น 1 ธ.ค.) · ยอดที่จดของบัญชี Grab/ไทยช่วยไทย
   ยอดที่จดของบัญชีลูกค้าโอน (1020) มาจากการ์ดยอดโอนหน้าร้าน → แก้ที่หน้าร้าน (ยอดนี้ใช้คิดยอดขายเงินโอน) */
const BANK_KIND = { "1020": "บัญชีลูกค้าโอน", "1021": "บัญชี Grab", "1022": "บัญชีไทยช่วยไทย" };
const BANK_SHOP = { LS: "", NS: "ns/", GBS: "gb/?ent=GBS", GBK: "gb/?ent=GBK", FT: "ft/" };
const BANK_ENT_ORDER = ["LS", "NS", "GBS", "GBK", "FT"];
const BANK_OPEN_DEF = "2026-12-01";
const bankEnt = (code) => String(code).split("-")[1] || "";
/* บัญชีส่วนตัว (DB 55): code = "P:<id>" · ไม่อยู่ในผังบัญชี — สมุดมาจาก pbank_lines (รายจ่ายโอนส่วนตัว · ถอนจากบัญชีร้าน · รายการที่ลงเอง) */
const isPB = (code) => String(code).startsWith("P:");
const pbId = (code) => String(code).slice(2);
const PB_NAMES = {};
const bankTitle = (code) => { if (isPB(code)) return "บัญชีส่วนตัว · " + (PB_NAMES[pbId(code)] || ""); const k = String(code).slice(0, 4), e = bankEnt(code);
  return (ENT_NAME[e] || e) + " · " + (k === "1020" && e === "FT" ? "บัญชีโรงงาน" : k === "1020" && (e === "GBS" || e === "GBK") ? "บัญชีธนาคาร" : BANK_KIND[k] || "บัญชีธนาคาร"); };
const isCardAcc = (code) => String(code).startsWith("1020-") && code !== "1020-FT";
const PB_SHOP = { LS: "", NS: "ns/", GBK: "gb/?ent=GBK", GBS: "gb/?ent=GBS" };   // 1020-FT ไม่มีการ์ดหน้าร้าน → จดยอดเองในแท็บนี้
const sgn = (n) => (n > 0 ? "+" : "") + fmt(n, 2);
/* ลิงก์ "แก้" ของรายการในประวัติ (path ไม่รวมโฟลเดอร์หลัก) · null = ไม่มีที่แก้ (ใบลงมือ) */
function bankEditPath(r) {
  if (r.src_kind === "purchase" && r.source_id) return "wh/?tab=buy&find=" + r.source_id;
  if (r.src_kind === "shop") return PB_SHOP[r.entity] ?? null;
  if (r.src_kind === "icpay") return "wh/?tab=ic";
  if (r.src_kind === "whsale") return "wh/?tab=stock";   // ขายจากคลังกลาง (DB 73)
  if (r.src_kind === "fixed") return "wh/?tab=fixed";
  if (String(r.voucher_no || "").startsWith("IC-")) return null;
  if (r.source_type === "gb_tr_ft") return BANK_SHOP.GBS;   // ลูกค้าซันโอนเข้าบัญชีโรงงาน → แก้ที่หน้าซัน
  return BANK_SHOP[r.entity] ?? null;
}
// คชจ.คงที่: เดือนที่กรอกอาจไม่ตรงเดือนที่โอน → เปิดเดือนที่กรอก
const fixedDate = (r) => { const m = r.src_kind === "fixed" && /(\d{4}-\d{2}):/.exec(r.description || ""); return m && !r.entry_date.startsWith(m[1]) ? m[1] + "-01" : r.entry_date; };
const bankLabel = (r) => (r.description === "บันทึกรายได้ประจำวัน" ? (A(r.amt) >= 0 ? "ยอดขายเงินโอน (ลูกค้าโอนเข้า)" : "ปรับยอดขายเงินโอน") : r.description || r.voucher_no || "รายการ");
/* ดึงประวัติทีละ 1,000 แถวจนครบ + นับเทียบกับจำนวนจริง (ถ้าฐานข้อมูลบอกจำนวนมา) */
async function fetchBankLedger(code, from, to) {
  const out = []; let total = null;
  for (let i = 0; ; i += 1000) {
    const { data, error, count } = await (isPB(code) ? supabase.rpc("pbank_lines", { p_id: pbId(code), p_from: from, p_to: to }, { count: "exact" })
      : supabase.rpc("bank_ledger", { p_code: code, p_from: from, p_to: to }, { count: "exact" }))
      .order("entry_date").order("created_at").order("line_id").range(i, i + 999);
    if (error) throw error;
    if (typeof count === "number") total = count;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  if (total != null && out.length !== total) throw new Error(`ดึงประวัติไม่ครบ (${out.length}/${total}) ลองโหลดใหม่`);
  return out;
}

function BankTab({ date, setMsg }) {
  const [d, setD] = useState(null), [err, setErr] = useState(""), [edit, setEdit] = useState(null), [sel, setSel] = useState(null), [busy, setBusy] = useState(false);
  const [move, setMove] = useState(null), [histTick, setHistTick] = useState(0);   // บัญชีที่เปิดการ์ด "ลงรายการ" อยู่ (ทีละบัญชี)
  const [newPB, setNewPB] = useState(null);   // ช่องชื่อบัญชีส่วนตัวใหม่ (null = ปิด)
  const load = useCallback(async () => {
    setErr("");
    try {
      const [sum, opens, pb] = await Promise.all([
        supabase.rpc("bank_summary", { p_to: date }).then(chk),
        fetchAll("cash_counts", "entity,count_date,bank_open", (q) => q.not("bank_open", "is", null), "count_date"),
        supabase.rpc("pbank_summary", { p_to: date }).then(chk),
      ]);
      const sug = {};   // ยอดธนาคารตั้งต้นที่เคยกรอกในการ์ดยอดโอน (ครั้งแรก) → ปุ่มใช้ยอดนี้
      for (const o of opens) if (!sug["1020-" + o.entity]) sug["1020-" + o.entity] = { date: o.count_date, v: A(o.bank_open) };
      for (const b of pb || []) PB_NAMES[b.id] = b.name;
      setD({ sum: sum || [], sug, pb: (pb || []).map((b) => ({ ...b, code: "P:" + b.id })) });
    } catch (e) { setErr(errText(e)); }
  }, [date]);
  useEffect(() => { setD(null); load(); }, [load]);
  if (err) return <p className="red pad">{err} <button className="link" onClick={load}>ลองใหม่</button></p>;
  if (!d) return <p className="muted pad">กำลังโหลด…</p>;
  const shopAccs = [...d.sum].sort((a, b) => BANK_ENT_ORDER.indexOf(bankEnt(a.code)) - BANK_ENT_ORDER.indexOf(bankEnt(b.code)) || a.code.localeCompare(b.code));
  const pbAccs = d.pb;   // ที่ปิดแล้วยังโชว์ (ป้าย "ปิดแล้ว") เผื่อเปิดใหม่ — ซ่อนเฉพาะในตัวเลือกหน้ารายจ่าย/หน้าร้าน
  const accs = [...shopAccs, ...pbAccs];
  const addPB = async () => {
    const name = (newPB || "").trim();
    if (!name) return window.alert("ใส่ชื่อบัญชี");
    setBusy(true);
    try { chk(await supabase.from("personal_banks").insert({ name, sort: d.pb.length ? Math.max(...d.pb.map((b) => b.sort || 0)) + 1 : 0 })); setMsg("เพิ่มบัญชีส่วนตัวแล้ว — ใส่ยอดตั้งต้นที่ \"แก้ข้อมูลบัญชี\""); setNewPB(null); await load(); }
    catch (e) { window.alert(errText(e)); }
    setBusy(false);
  };
  const startEdit = (a) => setEdit({ code: a.code, name: a.name || "", active: a.is_active !== false, bank_name: a.bank_name || "", last4: a.last4 || "", note: a.note || "",
    open_date: a.open_date || BANK_OPEN_DEF, open_balance: a.open_balance != null ? String(A(a.open_balance)) : "" });
  const save = async () => {
    const l4 = edit.last4.trim();
    if (l4 && !/^\d{4}$/.test(l4)) return window.alert("เลขบัญชี 4 ตัวท้าย ใส่ตัวเลข 4 ตัว");
    const hasOpen = edit.open_balance.trim() !== "";
    if (hasOpen && !edit.open_date) return window.alert("เลือกวันที่ของยอดตั้งต้น");
    setBusy(true);
    try {
      const upd = { bank_name: edit.bank_name.trim() || null, last4: l4 || null, note: edit.note.trim() || null,
        open_date: hasOpen ? edit.open_date : null, open_balance: hasOpen ? r2(A(edit.open_balance)) : null, updated_at: new Date().toISOString() };
      if (isPB(edit.code)) {
        if (!edit.name.trim()) { setBusy(false); return window.alert("ใส่ชื่อบัญชี"); }
        chk(await supabase.from("personal_banks").update({ ...upd, name: edit.name.trim(), is_active: edit.active }).eq("id", pbId(edit.code)));
      } else chk(await supabase.from("bank_accounts").update(upd).eq("code", edit.code));
      setEdit(null); setMsg("บันทึกข้อมูลบัญชีแล้ว"); await load();
    } catch (e) { window.alert(errText(e)); }
    setBusy(false);
  };
  const openMove = (a) => { if (isPB(a.code)) { setMove(null); setSel(sel === a.code ? null : a.code); } else setMove(move === a.code ? null : a.code); };
  const selAcc = sel && accs.find((a) => a.code === sel);
  return (
    <>
      <div className="card">
        <h2>บัญชีธนาคาร <span className="muted small">ณ สิ้นวัน {dm(date)}</span></h2>
        <div className="bkgrid">
          {accs.map((a) => {
            const diff = a.rec_balance != null && a.sys_at_rec != null ? r2(A(a.rec_balance) - A(a.sys_at_rec)) : null, on = sel === a.code;
            return (
              <Fragment key={a.code}>
              <div className={"bkcard" + (on ? " on" : "")} data-code={a.code}>
                <div className="b">{isPB(a.code) ? "บัญชีส่วนตัว · " + a.name : bankTitle(a.code)}{isPB(a.code) && a.is_active === false && <span className="muted small"> (ปิดแล้ว)</span>}</div>
                <div className="small muted">{[a.bank_name, a.last4 ? "xxx-" + a.last4 : ""].filter(Boolean).join(" ") || "ยังไม่ใส่ชื่อธนาคาร"}</div>
                {a.open_date == null
                  ? <p className="small red bk-noopen">ยังไม่ใส่ยอดตั้งต้น — ระบบยังคิดยอดคงเหลือไม่ได้</p>
                  : <div className="bkbal"><span className="small muted">ยอดตามระบบ</span><b className="bk-sys">{fmt(a.sys_balance, 2)}</b></div>}
                <div className="small">{a.rec_date ? <>จดล่าสุด {dm(a.rec_date)}: <b className="bk-rec">{fmt(a.rec_balance, 2)}</b></> : <span className="muted">ยังไม่มียอดที่จด</span>}</div>
                {diff != null && Math.abs(diff) > 0.004 && <div className="small red bk-diff">ไม่ตรงกับระบบ (ณ {dm(a.rec_date)}) ต่าง {sgn(diff)}</div>}
                {diff != null && Math.abs(diff) <= 0.004 && <div className="small muted bk-ok">ตรงกับระบบ ✓</div>}
                <div className="bar" style={{ marginTop: 6, marginBottom: 0 }}>
                  {a.is_active !== false && <button className={"sm bk-move" + (move === a.code ? " ghost" : "")} onClick={() => openMove(a)}>{move === a.code ? "ซ่อน" : "+ ลงรายการ"}</button>}
                  <button className="link" onClick={() => setSel(on ? null : a.code)}>{on ? "ปิดประวัติ" : "ดูประวัติ"}</button>
                  <button className="link" onClick={() => startEdit(a)}>แก้ข้อมูลบัญชี</button>
                </div>
                {edit && edit.code === a.code && (
                  <div className="bkedit">
                    {isPB(a.code) && <label>ชื่อบัญชี<input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>}
                    <label>ชื่อธนาคาร<input value={edit.bank_name} onChange={(e) => setEdit({ ...edit, bank_name: e.target.value })} placeholder="เช่น กสิกร" /></label>
                    <label>เลขบัญชี 4 ตัวท้าย<input inputMode="numeric" maxLength={4} value={edit.last4} onChange={(e) => setEdit({ ...edit, last4: e.target.value.replace(/\D/g, "") })} style={{ width: "6em" }} /></label>
                    <label>ยอดตั้งต้น ณ ต้นวันที่<input type="date" value={edit.open_date} onChange={(e) => setEdit({ ...edit, open_date: e.target.value })} /></label>
                    <label>ยอดตั้งต้น (บาท)<Num value={edit.open_balance} onChange={(v) => setEdit({ ...edit, open_balance: v })} w="9em" ph="ว่าง = ยังไม่ใส่" /></label>
                    {d.sug[a.code] && <button className="link bk-sug" onClick={() => setEdit({ ...edit, open_date: d.sug[a.code].date, open_balance: String(d.sug[a.code].v) })}>
                      ใช้ยอดตั้งต้นจากการ์ดยอดโอน {dm(d.sug[a.code].date)} = {fmt(d.sug[a.code].v, 2)}</button>}
                    <label style={{ flex: "1 1 100%" }}>หมายเหตุ<input value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} style={{ width: "100%" }} /></label>
                    {isPB(a.code) && <label className="chk"><input type="checkbox" checked={!edit.active} onChange={(e) => setEdit({ ...edit, active: !e.target.checked })} /> ปิดบัญชีนี้ (ซ่อน ไม่ให้เลือกในหน้ารายจ่าย/หน้าร้าน)</label>}
                    <p className="small muted" style={{ margin: 0 }}>ยอดตั้งต้น = ยอดในธนาคารตอนเริ่มวันนั้น (ก่อนรายการของวันนั้น) · ระบบเอาไปบวกลบกับรายการตั้งแต่วันนั้น</p>
                    <div className="bar"><button disabled={busy} onClick={save}>{busy ? "กำลังบันทึก…" : "บันทึก"}</button><button className="ghost" onClick={() => setEdit(null)}>ยกเลิก</button></div>
                  </div>)}
              </div>
              {move === a.code && <BankMoveForm acc={a} accs={accs} date={date} onClose={() => setMove(null)}
                onChanged={async (t, close) => { setMsg(t); if (close) setMove(null); setHistTick((x) => x + 1); await load(); }} />}
              </Fragment>);
          })}
        </div>
        <div className="bar" style={{ marginTop: 8 }}>{newPB == null ? <button className="ghost" id="pb-add" onClick={() => setNewPB("")}>+ เพิ่มบัญชีส่วนตัว</button>
          : <><label>ชื่อบัญชีส่วนตัว<input id="pb-name" value={newPB} placeholder="เช่น กสิกร หนึ่ง (ไม่ต้องใส่เลขบัญชี)" onChange={(e) => setNewPB(e.target.value)} style={{ width: "16em" }} /></label>
            <button id="pb-save" disabled={busy} onClick={addPB}>{busy ? "กำลังบันทึก…" : "เพิ่ม"}</button><button className="ghost" onClick={() => setNewPB(null)}>ยกเลิก</button></>}</div>
        <p className="small muted">ยอดตามระบบ = ยอดตั้งต้น + เงินเข้า − เงินออกที่ลงในระบบตั้งแต่วันตั้งต้น · ยอดที่จด: บัญชีลูกค้าโอนมาจากการ์ดยอดโอนตอนปิดร้าน · บัญชี Grab/ไทยช่วยไทย/ส่วนตัว จดได้ในประวัติของบัญชีนั้น (ไม่บังคับ)
          · บัญชีส่วนตัว: ไม่กระทบกำไร/บัญชีของร้าน · เงินออก = ค่าของที่ "โอนจากบัญชีส่วนตัว" · เงินเข้า = ถอนเงินจากบัญชีร้านเข้าบัญชีนี้ · รายการอื่นลงเองในประวัติ</p>
      </div>
      {selAcc && <BankHistory key={selAcc.code + ":" + histTick} acc={selAcc} date={date} setMsg={setMsg} onChanged={load} onClose={() => setSel(null)} />}
    </>
  );
}

/* ── การ์ด "ลงรายการ" ของบัญชีร้าน (22 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 14:45 · DB 61) ──
   ถอนออก (ใส่ยอดที่เหลือไว้ ระบบคิดยอดถอน) · Grab/ไทยช่วยไทยโอนเข้า (เลือกช่วงวันขาย ส่วนต่างค้างไว้) · โอนไปบัญชีอื่น · เติมเงินเข้า · ค่าธรรมเนียม/ดอกเบี้ย · ตัดยอดค้าง
   บันทึกผ่าน rpc bank_move_save (ลงใบบัญชีให้) · แก้ = ลบแล้วลงใหม่ */
const BM_NAME = { out: "ถอนออก", in: "เติมเงินเข้า", xfer: "โอนไปบัญชีอื่น", fee: "ค่าธรรมเนียม", interest: "ดอกเบี้ย", recv: "โอนเข้า", writeoff: "ตัดยอดค้าง" };
function BankMoveForm({ acc, accs, date, onClose, onChanged }) {
  const who = acc.code.startsWith("1021-") ? "Grab" : acc.code.startsWith("1022-") ? "ไทยช่วยไทย" : null, ent = bankEnt(acc.code);
  const [kind, setKind] = useState(who ? "recv" : "out");
  const y = addDays(date, -1);
  const [f, setF] = useState({ date, amt: "", have: "", left: "", to: "", pb: "", note: "", from: y, until: y });
  const [info, setInfo] = useState(null), [list, setList] = useState([]), [busy, setBusy] = useState(false), [tick, setTick] = useState(0), [err, setErr] = useState("");
  const up = (x) => setF((o) => ({ ...o, ...x }));
  const pbs = accs.filter((a) => isPB(a.code) && a.is_active !== false), shops = accs.filter((a) => !isPB(a.code) && a.code !== acc.code);
  // ยอดในบัญชี ณ วันที่เลือก (ตามระบบ) — แก้เองได้ถ้าแอปธนาคารไม่ตรง
  const [sysBal, setSysBal] = useState(null);
  useEffect(() => {
    let live = true; setSysBal(null);
    if (!f.date) return;
    supabase.rpc("bank_summary", { p_to: f.date }).then(chk).then((rows) => { if (!live) return; const a = (rows || []).find((x) => x.code === acc.code); const v = a && a.sys_balance != null ? A(a.sys_balance) : null;
      setSysBal(v); setF((o) => { const have = v == null ? "" : String(v); return { ...o, have, amt: o.left !== "" && v != null ? String(r2(v - A(o.left))) : o.amt }; }); }).catch((e) => live && setErr(errText(e)));
    return () => { live = false; };
  }, [f.date, acc.code]);
  useEffect(() => {
    let live = true; setInfo(null);
    if (!who || !f.from || !f.until || f.from > f.until) return;
    supabase.rpc("bank_recv_info", { p_code: acc.code, p_from: f.from, p_to: f.until }).then(chk).then((r) => live && setInfo((r || [])[0] || null)).catch((e) => live && setErr(errText(e)));
    return () => { live = false; };
  }, [f.from, f.until, acc.code, tick]);
  const m0 = (f.date || date).slice(0, 7) + "-01";
  useEffect(() => {
    let live = true;
    const cols = "id,code,to_code,move_date,kind,amount,note,sales_from,sales_to", q = (x) => x.gte("move_date", m0).lte("move_date", monthEnd(m0));
    Promise.all([fetchAll("bank_moves", cols, (x) => q(x.eq("code", acc.code)), "move_date"), fetchAll("bank_moves", cols, (x) => q(x.eq("to_code", acc.code)), "move_date")])
      .then(([a, b]) => live && setList([...a, ...b].sort((x, z) => (x.move_date < z.move_date ? 1 : -1)))).catch((e) => live && setErr(errText(e)));
    return () => { live = false; };
  }, [m0, acc.code, tick]);
  const setHave = (v) => up({ have: v, ...(f.left !== "" ? { amt: String(r2(A(v) - A(f.left))) } : {}) });
  const setLeft = (v) => up({ left: v, amt: v === "" ? "" : String(r2(A(f.have) - A(v))) });
  const amt = r2(A(f.amt)), due = info ? r2(A(info.due)) : null, diff = info ? r2(A(info.sales) - A(info.got) - amt) : null;
  const isOut = kind === "out" || kind === "xfer" || kind === "fee";
  const save = async () => {
    setErr("");
    const a = kind === "writeoff" ? r2(due < 0 ? -Math.abs(amt) : amt) : amt;
    if (!f.date) return setErr("ใส่วันที่");
    if (!a || (kind !== "writeoff" && a < 0)) return setErr(kind === "out" && f.left !== "" ? "ยอดที่เหลือไว้มากกว่ายอดที่มีอยู่" : "ใส่ยอดเงิน");
    if (kind === "xfer" && !f.to) return setErr("เลือกบัญชีปลายทาง");
    if (kind === "recv" && (!f.from || !f.until || f.from > f.until)) return setErr("เลือกช่วงวันขายให้ถูก (วันเริ่มต้องไม่เกินวันสิ้นสุด)");
    if (isOut && f.have !== "" && a > A(f.have) && !window.confirm(`ถอน/โอน ${fmt(a, 2)} มากกว่ายอดที่มีอยู่ ${fmt(A(f.have), 2)} — บัญชีจะติดลบ บันทึกต่อไหม ?`)) return;
    if (kind === "recv" && info && A(info.got) > 0 && !window.confirm(`ช่วงวันขายนี้ลงรับไว้แล้ว ${fmt(A(info.got), 2)} บาท บันทึกเพิ่มไหม ?`)) return;
    setBusy(true);
    try {
      chk(await supabase.rpc("bank_move_save", { p_code: acc.code, p_date: f.date, p_kind: kind, p_amount: a, p_to_code: kind === "xfer" ? f.to : null,
        p_pbank: (kind === "out" || kind === "in") && f.pb ? pbId(f.pb) : null, p_from: kind === "recv" ? f.from : null, p_to: kind === "recv" ? f.until : null, p_note: f.note.trim() || null }));
      await onChanged("ลงรายการแล้ว", true);
    } catch (e) { setErr(errText(e)); setBusy(false); }
  };
  const del = async (m) => {
    if (!window.confirm(`ลบ ${BM_NAME[m.kind]} ${dm(m.move_date)} ${fmt(Math.abs(A(m.amount)), 2)} บาท ? (ใบบัญชีจะถูกลบด้วย)`)) return;
    setBusy(true); setErr("");
    try { chk(await supabase.rpc("bank_move_delete", { p_id: m.id })); setTick((t) => t + 1); await onChanged("ลบแล้ว", false); } catch (e) { setErr(errText(e)); }
    setBusy(false);
  };
  const kinds = [...(who ? [["recv", who + " โอนเข้า"]] : []), ["out", "ถอนออก"], ["xfer", "โอนไปบัญชีอื่น"], ...(who ? [] : [["in", "เติมเงินเข้า"]]), ["fee", "ค่าธรรมเนียม"], ["interest", "ดอกเบี้ย"], ...(who ? [["writeoff", "ตัดยอดค้าง"]] : [])];
  const xEnt = kind === "xfer" && f.to && bankEnt(f.to) !== ent;
  return (
    <div className="bkmove" data-code={acc.code}>
      <h3>ลงรายการ · {bankTitle(acc.code)}</h3>
      <div className="segbar">{kinds.map(([k, l]) => <button key={k} type="button" className={kind === k ? "on" : ""} onClick={() => { setKind(k); setErr(""); up({ amt: "", left: "" }); }}>{l}</button>)}</div>
      <div className="bmg">
        <label>{kind === "recv" ? "วันที่เงินเข้า" : "วันที่"}<input type="date" value={f.date} onChange={(e) => up({ date: e.target.value })} /></label>
        {(kind === "out" || kind === "in") && <label>{kind === "out" ? "เงินไปที่" : "เงินมาจาก"}<select className="bm-pb" value={f.pb} onChange={(e) => up({ pb: e.target.value })}>
          <option value="">{kind === "out" ? "เงินสด เข้ากองกลาง" : "กองกลาง"}</option>{pbs.map((p) => <option key={p.code} value={p.code}>บัญชีส่วนตัว · {p.name}</option>)}</select></label>}
        {kind === "xfer" && <label>โอนไปที่<select className="bm-to" value={f.to} onChange={(e) => up({ to: e.target.value })}><option value="">เลือกบัญชี</option>
          {shops.map((p) => <option key={p.code} value={p.code}>{bankTitle(p.code)}</option>)}</select></label>}
        {kind !== "out" && <label>{kind === "recv" ? "ยอดที่เข้าบัญชี" : "ยอดเงิน"}<Num value={f.amt} onChange={(v) => up({ amt: v })} ph="0" /></label>}
      </div>
      {kind === "out" && <div className="bmg">
        <label className="bm-have">มีอยู่ในบัญชี<Num value={f.have} onChange={setHave} ph="ดูจากแอปธนาคาร" /></label>
        <label className="bm-left">เหลือไว้ในบัญชี<Num value={f.left} onChange={setLeft} ph="0" /></label>
        <label className="bm-amt">หรือใส่ยอดถอนเอง<Num value={f.amt} onChange={(v) => up({ amt: v, left: "" })} ph="0" /></label></div>}
      {kind === "recv" && <div className="bmg">
        <label className="bm-from">เป็นยอดขายวันที่<input type="date" value={f.from} onChange={(e) => up({ from: e.target.value, ...(f.until < e.target.value ? { until: e.target.value } : {}) })} /></label>
        <label className="bm-until">ถึงวันที่ (วันเดียว ใส่วันเดิม)<input type="date" value={f.until} onChange={(e) => up({ until: e.target.value })} /></label></div>}
      <div className="bmg"><label style={{ flexBasis: "100%" }}>หมายเหตุ<input value={f.note} onChange={(e) => up({ note: e.target.value })} /></label></div>
      {kind === "out" && f.amt !== "" && <div className="bmres"><span>{f.left !== "" ? `มีอยู่ ${fmt(A(f.have), 2)} − เหลือไว้ ${fmt(A(f.left), 2)}` : f.have !== "" ? `เหลือในบัญชี ${fmt(r2(A(f.have) - amt), 2)}` : ""}</span><span className={amt < 0 ? "red" : ""}>ถอน <b>{fmt(amt, 2)}</b></span></div>}
      {kind === "recv" && info && <div className="bmres"><span>ยอดขาย {who} ช่วงนี้ {fmt(A(info.sales), 2)}{A(info.got) > 0 ? ` · ลงรับแล้ว ${fmt(A(info.got), 2)}` : ""}{amt ? ` · เข้าจริง ${fmt(amt, 2)}` : ""}</span>
        {amt !== 0 && <span className={diff === 0 ? "green" : "red"}>{diff === 0 ? "ตรงกัน ✓" : <>{diff > 0 ? "ขาด " : "เกิน "}<b>{fmt(Math.abs(diff), 2)}</b></>}</span>}</div>}
      {who && due != null && <p className="small muted">{who} ค้างรับทั้งหมดตอนนี้ {fmt(due, 2)} บาท{kind === "recv" ? " · ส่วนที่ขาดค้างไว้ในยอดนี้ ถ้าไม่ได้แล้วค่อยกด \"ตัดยอดค้าง\"" : kind === "writeoff" ? (due < 0 ? " · เข้าเกิน ตัดเป็นรายได้อื่น" : " · ตัดเป็นค่าใช้จ่ายเบ็ดเตล็ด ไม่กระทบยอดธนาคาร") : ""}</p>}
      {xEnt && <p className="small warn">คนละร้าน — ระบบตั้งหนี้: {ENT_NAME[bankEnt(f.to)] || bankEnt(f.to)}ค้าง{ENT_NAME[ent] || ent} · ถ้าเป็นการคืนหนี้ ให้ลงที่แท็บ "หนี้ระหว่างร้าน" แทน</p>}
      {err && <p className="red small bm-err">{err}</p>}
      <div className="bar" style={{ margin: "10px 0 0" }}><button className="bm-save" disabled={busy} onClick={save}>{busy ? "กำลังบันทึก…" : "บันทึก"}</button><button className="ghost" onClick={onClose}>ยกเลิก</button></div>
      {list.length > 0 && <div className="bmlist"><h3>ลงไว้เดือนนี้</h3>{list.map((m) => <div key={m.id}><span>{dm(m.move_date)} · {m.kind === "recv" ? (who || "") + " โอนเข้า" : m.to_code === acc.code ? "รับโอนจาก " + bankTitle(m.code) : BM_NAME[m.kind]}{m.to_code && m.to_code !== acc.code ? " → " + bankTitle(m.to_code) : ""}
        {m.sales_from && <span className="muted small"> ขาย {dm(m.sales_from)}{m.sales_to !== m.sales_from ? "–" + dm(m.sales_to) : ""}</span>}{m.note && <span className="muted small"> · {m.note}</span>}</span>
        <span className="nw">{fmt(A(m.amount), 2)} <button className="link red small" disabled={busy} onClick={() => del(m)}>ลบ</button></span></div>)}</div>}
    </div>);
}

function BankHistory({ acc, date, setMsg, onChanged, onClose }) {
  const [mon, setMon] = useState(monthStart(date)), [h, setH] = useState(null), [err, setErr] = useState(""), [flt, setFlt] = useState("all");
  const [snap, setSnap] = useState({ date, bal: "", note: "" }), [busy, setBusy] = useState(false), [tick, setTick] = useState(0);
  const shift = (n) => { const [y, m] = mon.split("-").map(Number); setMon(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10)); };
  const card = isCardAcc(acc.code), ent = bankEnt(acc.code), pb = isPB(acc.code);
  const [mv, setMv] = useState({ date, dir: "out", amt: "", note: "" });
  useEffect(() => {
    let live = true; setH(null); setErr("");
    const end = monthEnd(mon), od = acc.open_date;
    (async () => {
      const start = od && od > mon ? od : mon;
      const [rows, recs, before] = await Promise.all([
        fetchBankLedger(acc.code, mon, end),
        (pb ? supabase.rpc("pbank_recorded", { p_id: pbId(acc.code), p_from: mon, p_to: end }) : supabase.rpc("bank_recorded", { p_code: acc.code, p_from: mon, p_to: end })).then(chk),
        od && od <= end ? (pb ? supabase.rpc("pbank_moved_before", { p_id: pbId(acc.code), p_from: od, p_date: start })
          : supabase.rpc("bank_moved_before", { p_code: acc.code, p_from: od, p_date: start })).then(chk) : Promise.resolve(null),
      ]);
      if (!live) return;
      const carry = od && od <= end ? r2(A(acc.open_balance) + A(before)) : null;
      setH({ rows: rows.filter((r) => r.entry_date >= mon && r.entry_date <= end), recs: (recs || []).filter((x) => x.rec_date >= mon && x.rec_date <= end), carry, start });
    })().catch((e) => live && setErr(errText(e)));
    return () => { live = false; };
  }, [acc.code, acc.open_date, acc.open_balance, mon, tick]);
  const saveSnap = async () => {
    if (snap.bal === "" || !snap.date) return window.alert("ใส่วันที่และยอดธนาคาร");
    setBusy(true);
    try {
      if (pb) chk(await supabase.from("personal_bank_snaps").upsert({ bank_id: pbId(acc.code), snap_date: snap.date, balance: r2(A(snap.bal)), note: snap.note.trim() || null }, { onConflict: "bank_id,snap_date" }));
      else chk(await supabase.from("bank_snapshots").upsert({ code: acc.code, snap_date: snap.date, balance: r2(A(snap.bal)), note: snap.note.trim() || null }, { onConflict: "code,snap_date" }));
      setMsg("จดยอดธนาคารแล้ว"); setSnap({ ...snap, bal: "", note: "" }); setTick((t) => t + 1); onChanged();
    } catch (e) { window.alert(errText(e)); }
    setBusy(false);
  };
  const delSnap = async (x) => {
    if (!window.confirm(`ลบยอดที่จด ${dm(x.rec_date)} ${fmt(x.balance, 2)} บาท ?`)) return;
    try { chk(await (pb ? supabase.from("personal_bank_snaps").delete().eq("bank_id", pbId(acc.code)) : supabase.from("bank_snapshots").delete().eq("code", acc.code)).eq("snap_date", x.rec_date)); setMsg("ลบแล้ว"); setTick((t) => t + 1); onChanged(); }
    catch (e) { window.alert(errText(e)); }
  };
  // บัญชีส่วนตัว: ลงรายการเข้า/ออกเอง (personal_bank_moves บวก = เข้า)
  const delBM = async (r) => {
    if (!window.confirm(`ลบรายการ ${dm(r.entry_date)} "${r.description}" ${fmt(Math.abs(A(r.amt)), 2)} บาท ? (ใบบัญชีจะถูกลบด้วย)`)) return;
    try { chk(await supabase.rpc("bank_move_delete", { p_id: r.source_id })); setMsg("ลบแล้ว"); setTick((t) => t + 1); onChanged(); }
    catch (e) { window.alert(errText(e)); }
  };
  const saveMv = async () => {
    if (!(A(mv.amt) > 0) || !mv.date) return window.alert("ใส่วันที่และยอดเงิน");
    setBusy(true);
    try {
      chk(await supabase.from("personal_bank_moves").insert({ bank_id: pbId(acc.code), move_date: mv.date, amount: r2(mv.dir === "in" ? A(mv.amt) : -A(mv.amt)), note: mv.note.trim() || null }));
      setMsg("ลงรายการแล้ว"); setMv({ ...mv, amt: "", note: "" }); setTick((t) => t + 1); onChanged();
    } catch (e) { window.alert(errText(e)); }
    setBusy(false);
  };
  const delMv = async (r) => {
    if (!window.confirm(`ลบรายการ ${dm(r.entry_date)} "${r.description}" ${fmt(Math.abs(A(r.amt)), 2)} บาท ?`)) return;
    try { chk(await supabase.from("personal_bank_moves").delete().eq("id", r.source_id)); setMsg("ลบแล้ว"); setTick((t) => t + 1); onChanged(); }
    catch (e) { window.alert(errText(e)); }
  };
  // จัดกลุ่มรายวัน + ยอดคงเหลือหลังแต่ละรายการ (เฉพาะตั้งแต่วันตั้งต้น)
  let view = null;
  if (h) {
    const days = {}, bal = { v: h.carry };
    const dayOf = (k) => (days[k] ||= { date: k, rows: [], rec: null, endBal: null });
    for (const r of h.rows) {
      const inBal = h.carry != null && r.entry_date >= h.start;
      if (inBal) bal.v = r2(bal.v + A(r.amt));
      dayOf(r.entry_date).rows.push({ ...r, bal: inBal ? bal.v : null });
    }
    for (const x of h.recs) dayOf(x.rec_date).rec = x;
    // ยอดสิ้นวันตามระบบ (รวมวันที่มีแต่ยอดที่จด)
    const keys = Object.keys(days).sort(); let run = h.carry;
    for (const k of keys) {
      const dd = days[k]; if (h.carry != null && k >= h.start) { for (const r of dd.rows) run = r.bal; dd.endBal = run; }
    }
    const tin = r2(h.rows.filter((r) => A(r.amt) > 0).reduce((t, r) => t + A(r.amt), 0)), tout = r2(h.rows.filter((r) => A(r.amt) < 0).reduce((t, r) => t - A(r.amt), 0));
    view = { keys: keys.reverse(), days, tin, tout };
  }
  const show = (r) => flt === "all" || (flt === "in" ? A(r.amt) > 0 : A(r.amt) < 0);
  const ym = (s) => `${Number(s.slice(5, 7))}/${Number(s.slice(0, 4)) + 543}`;
  return (
    <div className="card bkhist">
      <div className="bar"><h2 style={{ margin: 0 }}>ประวัติ {bankTitle(acc.code)}</h2><button className="link" style={{ marginLeft: "auto" }} onClick={onClose}>ปิด</button></div>
      <div className="bar">
        <button className="link" onClick={() => shift(-1)} aria-label="เดือนก่อน">‹</button><b className="bk-mon">เดือน {ym(mon)}</b><button className="link" onClick={() => shift(1)} aria-label="เดือนถัดไป">›</button>
        <div className="seg">{[["all", "ทั้งหมด"], ["in", "เงินเข้า"], ["out", "เงินออก"]].map(([k, l]) => <button key={k} className={flt === k ? "on" : ""} onClick={() => setFlt(k)}>{l}</button>)}</div>
      </div>
      {pb && (
        <div className="row bkmv">
          <label>ลงรายการเอง วันที่<input type="date" value={mv.date} onChange={(e) => setMv({ ...mv, date: e.target.value })} /></label>
          <div className="seg" role="group" aria-label="เงินเข้าหรือออก">{[["in", "เงินเข้า"], ["out", "เงินออก"]].map(([k, l]) =>
            <button key={k} type="button" className={mv.dir === k ? "on" : ""} onClick={() => setMv({ ...mv, dir: k })}>{l}</button>)}</div>
          <label>ยอด (บาท)<Num value={mv.amt} onChange={(v) => setMv({ ...mv, amt: v })} w="8em" /></label>
          <label style={{ flex: "1 1 120px" }}>รายการ/หมายเหตุ<input value={mv.note} placeholder="เช่น ถอนเงินสด จ่ายบัตร เงินเข้า" onChange={(e) => setMv({ ...mv, note: e.target.value })} style={{ width: "100%" }} /></label>
          <button disabled={busy} onClick={saveMv}>{busy ? "กำลังบันทึก…" : "+ ลงรายการ"}</button>
        </div>)}
      {!card && (
        <div className="row bksnap">
          <label>จดยอดธนาคาร วันที่<input type="date" value={snap.date} onChange={(e) => setSnap({ ...snap, date: e.target.value })} /></label>
          <label>ยอดในธนาคารสิ้นวัน (บาท)<Num value={snap.bal} onChange={(v) => setSnap({ ...snap, bal: v })} w="9em" /></label>
          <label style={{ flex: "1 1 120px" }}>หมายเหตุ<input value={snap.note} onChange={(e) => setSnap({ ...snap, note: e.target.value })} style={{ width: "100%" }} /></label>
          <button disabled={busy} onClick={saveSnap}>{busy ? "กำลังบันทึก…" : "บันทึกยอด"}</button>
        </div>)}
      {card && <p className="small muted">ยอดที่จดของบัญชีนี้มาจากการ์ด "ยอดโอนวันนี้" ตอนปิดร้าน — แก้ที่หน้าร้านวันนั้น</p>}
      {err ? <p className="red">{err} <button className="link" onClick={() => setTick((t) => t + 1)}>ลองใหม่</button></p> : !view ? <p className="muted">กำลังโหลด…</p> : (
        <>
          <p className="small">
            {h.carry != null ? <>ยอดยกมา{h.start > mon ? ` (ยอดตั้งต้น ${dm(h.start)})` : "ต้นเดือน"} <b className="bk-carry">{fmt(h.carry, 2)}</b> · </> : <span className="red">ยังไม่ใส่ยอดตั้งต้น — ไม่มียอดคงเหลือ · </span>}
            เงินเข้า <b className="bk-tin">{fmt(view.tin, 2)}</b> · เงินออก <b className="bk-tout">{fmt(view.tout, 2)}</b>
          </p>
          {!view.keys.length ? <p className="muted">เดือนนี้ไม่มีรายการ</p> : (
            <div className="scroll"><table className="grid bktable">
              <thead><tr><th>วันที่</th><th style={{ textAlign: "left" }}>รายการ</th><th>เงินเข้า</th><th>เงินออก</th><th>คงเหลือ</th><th></th></tr></thead>
              <tbody>{view.keys.map((k) => { const dd = view.days[k], rs = dd.rows.filter(show), rec = dd.rec;
                const diff = rec && dd.endBal != null ? r2(A(rec.balance) - dd.endBal) : null;
                return (
                  <Fragment key={k}>
                    {rs.map((r) => { const p = bankEditPath(r), amt = A(r.amt);
                      return <tr key={r.line_id} className="bkrow">
                        <td className="nw">{dm(r.entry_date)}</td>
                        <td>{bankLabel(r)}<div className="small muted">{r.voucher_no}{r.entity && r.entity !== ent ? (r.voucher_no ? " · " : "") + (ENT_NAME[r.entity] || r.entity) : ""}</div></td>
                        <td className="r">{amt > 0 ? fmt(amt, 2) : ""}</td><td className="r">{amt < 0 ? fmt(-amt, 2) : ""}</td>
                        <td className="r muted">{r.bal != null ? fmt(r.bal, 2) : "—"}</td>
                        <td className="nw">{r.src_kind === "manual" ? <button className="link red small" onClick={() => delMv(r)}>ลบ</button>
                          : r.src_kind === "bankmove" ? <button className="link red small bm-del" onClick={() => delBM(r)}>ลบ</button>
                          : p != null ? <a className="link" href={siteLink(p, fixedDate(r))}>แก้</a> : <span className="small muted">ลงมือ</span>}</td>
                      </tr>; })}
                    {(rec || (dd.endBal != null && rs.length > 0)) && <tr className="bkday">
                      <td className="nw small muted">{dm(k)}</td>
                      <td colSpan={3} className="small">{rec ? <>จดยอดธนาคาร <b>{fmt(rec.balance, 2)}</b>{diff != null && (Math.abs(diff) > 0.004
                        ? <span className="red bk-ddiff"> · ไม่ตรงกับระบบ ต่าง {sgn(diff)}</span> : <span className="muted"> · ตรงกับระบบ ✓</span>)}</> : <span className="muted">สิ้นวัน</span>}</td>
                      <td className="r b">{dd.endBal != null ? fmt(dd.endBal, 2) : ""}</td>
                      <td className="nw">{rec && (rec.src === "card" ? <a className="link small" href={siteLink(BANK_SHOP[ent] ?? "", k)}>แก้ที่หน้าร้าน</a>
                        : <button className="link red small" onClick={() => delSnap(rec)}>ลบยอด</button>)}</td>
                    </tr>}
                  </Fragment>); })}</tbody>
            </table></div>)}
          <p className="small muted">เรียงวันล่าสุดก่อน · แต่ละบรรทัดแก้ได้ที่ลิงก์ "แก้" (พาไปหน้าที่ลงรายการนั้น) · "ลงมือ" = ใบบัญชีที่ลงเองครั้งเดียว ไม่มีหน้าแก้ · ยอดขายเงินโอนเป็นยอดรวมวันละบรรทัด</p>
        </>)}
    </div>
  );
}

function App() {
  const [session, setSession] = useState(undefined);
  const [date, setDate] = useState(() => initialDate(todayTH())), [tab, setTab] = useState(() => initialParam("tab", ["ov", "buy", "fixed", "wage", "stock", "ic", "bank", "items"], "ov"));   // ?tab= (8 ธ.ค. 2569 ลิงก์จากหน้า FT)
  const [data, setData] = useState(null), [msg, setMsg] = useState(""), [err, setErr] = useState("");
  const [billId, setBillId] = useState(null);   // บิลที่กำลังใส่สินค้า (อยู่รอดตอนเปลี่ยนวันที่)
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  // ก่อนโหลด: รอเช็ค/ต่ออายุล็อกอินให้เสร็จ (แท็บเปิดค้างข้ามคืน) · พลาดครั้งแรก ลองใหม่เองอีก 1 ครั้ง
  const reload = useCallback(async () => {
    setErr("");
    for (let i = 0; i < 2; i++) {
      try { await supabase.auth.getSession(); setData(await loadAll(date)); return; }
      catch (e) { if (i) setErr(errText(e)); else await new Promise((r) => setTimeout(r, 800)); }
    }
  }, [date]);
  useEffect(() => { if (session && !IS_HOME) { setData(null); reload(); } }, [session, date]);
  useEffect(() => { if (msg) { const t = setTimeout(() => setMsg(""), 4000); return () => clearTimeout(t); } }, [msg]);
  if (session === undefined) return <p className="muted pad">กำลังโหลด…</p>;
  if (!session) return <Login />;
  if (IS_HOME) return (
    <>
      <SiteNav current="home" date={date} />
      <div className="tabrow"><nav className="tabs"><button className="on">รายจ่ายบ้าน</button></nav>
        <div className="datepill">
          <button onClick={() => setDate(addDays(date, -1))} aria-label="วันก่อน">‹</button>
          <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          <button onClick={() => setDate(addDays(date, 1))} aria-label="วันถัดไป">›</button>
        </div></div>
      <HomePage date={date} />
      <p className="muted small pad">ผู้ใช้: {session.user.email} · <button className="link" onClick={() => supabase.auth.signOut()}>ออกจากระบบ</button></p>
    </>);
  const TABS = [["ov", "ภาพรวม"], ["buy", "รายจ่าย"], ["fixed", "คชจ.คงที่"], ["wage", "ค่าแรง"], ["stock", "สต๊อก"], ["ic", "หนี้ระหว่างร้าน"], ["bank", "บัญชีธนาคาร"], ["items", "สินค้า"]];
  const p = { data, reload, setMsg, setTab, billId, setBillId, setDate };
  return (
    <>
      {/* 21 ธ.ค. 2569 บอสหนึ่ง "แก้เลย": วันที่ขึ้นไปแถวแท็บกิจการ (ไม่มีกรอบ) · สำรองข้อมูลอยู่ล่างสุด · ภาพรวมไม่มีการ์ดลงงานวันนี้ (ซ้ำเมนู) */}
      <SiteNav current="wh" page={tab} date={date} right={<div className="datepill navdate">
          <button onClick={() => setDate(addDays(date, -1))} aria-label="วันก่อน">‹</button>
          <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          <button onClick={() => setDate(addDays(date, 1))} aria-label="วันถัดไป">›</button>
        </div>} />
      <div className="tabrow">
        <nav className="tabs">{TABS.map(([k, l]) => <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>)}</nav>
      </div>
      {msg && <div className="toast">{msg}</div>}
      {err && <p className="red pad">โหลดข้อมูลไม่ได้: {err} <button className="link" onClick={() => location.reload()}>รีเฟรช</button></p>}
      {!data ? (!err && <p className="muted pad">กำลังโหลด…</p>) : (
        tab === "ov" ? <OverviewTab {...p} /> : tab === "buy" ? <BuyTab {...p} /> : tab === "fixed" ? <FixedTab date={date} setMsg={setMsg} /> : tab === "wage" ? <WageTab date={date} setMsg={setMsg} /> : tab === "stock" ? <StockTab {...p} /> : tab === "ic" ? <IcTab date={date} setMsg={setMsg} /> : tab === "bank" ? <BankTab date={date} setMsg={setMsg} /> : <ItemsTab {...p} />)}
      <p className="muted small pad"><a className="link" href={backupLink()}>สำรองข้อมูล (ทุกกิจการ)</a> · ผู้ใช้: {session.user.email} · <button className="link" onClick={() => supabase.auth.signOut()}>ออกจากระบบ</button></p>
    </>
  );
}

createRoot(document.getElementById("app")).render(<App />);
