import "../shared/tokens.js";
// หน้า "ลูกชิ้นปิ้ง" (ซัน = GBS, เกด = GBK) — 5 เมนู: ย้ายของ · ขาย · รายจ่าย · สรุป · สินค้า
// ข้อมูลอยู่ใน Supabase: inv_* (สินค้า/ย้ายของ/นับของ) · daily_sales · cash_counts · items+daily_purchases · journal_*
// ดึงข้อมูลทั้งตารางเป็นช่วง ทีละ 1,000 แถว + นับเทียบ (Supabase ตัดเหลือ 1,000 แถวโดยไม่เตือน)
import PwInput from "../shared/pw-input.jsx";
import SiteNav, { NavDate, initialDate, initialParam, siteLink } from "../shared/site-nav.jsx";
import React, { useEffect, useMemo, useState, useCallback } from "react";
import { createRoot } from "react-dom/client";
import { supabase } from "../supabaseClient.js";
import WageSave, { wageSig, wageAny, wageSavedAt } from "../shared/wage-save.jsx";   // ปุ่มบอกสถานะ (25 ธ.ค. 2569)
import { fetchBankExtras, sumExtras } from "../shared/bank-extra.js";   // 22 ธ.ค. 2569 (DB 60)
import { BANK_ITEM_TYPES, groupBankBills, bankAdj, bankAdjLines, billLabel, whFindPath } from "../shared/bank-calc.js";   // 19 ธ.ค. 2569

/* 18 ธ.ค. 2569: ซันมีบัญชีธนาคาร (1020-GBS) → 20 ธ.ค. 2569 (DB 53): บัญชีนั้นจริงๆ = บัญชีโรงงาน (1020-FT) ของโรงลูกชิ้น
   ซัน bank:false + trVia:"FT" = ลูกค้าซันโอนเข้าบัญชีโรงงาน · กรอกเงินโอนเอง (ไม่มีการ์ดยอดธนาคาร)
   ลงบัญชี: ซัน Dr 1143-GBS (โรงลูกชิ้นค้างซัน) · FT Dr 1020-FT / Cr 2105-FT (ใบ GBS-YYMMDD-T) · เริ่ม 20 ธ.ค. 2569 */
const SHOPS = { GBS: { name: "ซัน", loc: "gbs", bank: false, trVia: "FT", trName: "บัญชีโรงงาน" }, GBK: { name: "เกด", loc: "gbk", bank: true } };
const TR_VIA_FROM = "2026-12-20";
const hasTr = (ent) => !!(SHOPS[ent].bank || SHOPS[ent].trVia);
const WH_SOURCES = ["wh_purchase", "wh_draw", "wh_pay", "wage_ic"];   // wage_ic = ลิ้นชักร้านนี้จ่ายค่าแรงแทนร้านอื่น (DB 49)
const WH_LINK = "../wh/"; // หน้าซื้อของ/คลังกลาง
const LOC_NAME = { factory: "โรงงาน", gbs: "ซัน", gbk: "เกด", main: "คลังกลาง", ns: "ร้านก๋วยเตี๋ยว", ls: "ร้านลาบ", s1: "ส.1" };
// 8 ธ.ค. 2569: คลังกลาง (main) = ที่เก็บของซื้อมา เช่น โคขุนย่าง (ไม่เก็บที่โรงงานแล้ว) · ย้ายกับคลังกลางได้เฉพาะของที่ไม่ได้ผลิตเอง
const MOVE_LOCS = ["factory", "main", "gbs", "gbk", "ns", "s1"]; // ร้านก๋วยเตี๋ยว = ย้ายไปเก็บไว้เฉยๆ · ส.1 (7 ธ.ค. 2569) = บูธร้านก๋วยเตี๋ยว ขาย/ใช้จริง ของเหลือคืนโรงงานทุกวัน
// ส.1 กับร้านก๋วยเตี๋ยวเป็นร้านเดียวกัน → ย้ายระหว่างกันไม่ต้องบันทึก · ส.1 ย้ายได้แค่ของที่มีบิลโรงลูกชิ้น (ลูกชิ้นแพ็ค/น้ำจิ้ม)
const sameShop = (a, b) => (a === "ns" && b === "s1") || (a === "s1" && b === "ns");
// ชื่อลูกค้าที่หน้าโรงลูกชิ้น ↔ ที่ตั้ง (ร้านก๋วยเตี๋ยว = ลูกค้า "ร้านก๋วยเตี๋ยวดาวเทียม")
const LOC_CUST = { gbs: "ซัน", gbk: "เกด", ns: "ร้านก๋วยเตี๋ยวดาวเทียม", s1: "ส.1" };
const BILL_SFX = { ns: "n", s1: "1" }; // ท้ายรหัสบิลคู่ gbx-<รหัส>-<ท้าย> ของแต่ละฝั่ง (ซัน/เกด = s)
const CUST_LOC = Object.fromEntries(Object.entries(LOC_CUST).map(([l, c]) => [c, l]));
const A = (v) => { const n = parseFloat(String(v ?? "").replace(/,/g, "")); return isFinite(n) ? n : 0; };
const r2 = (n) => Math.round(n * 100) / 100;
const fmt = (n, d = 0) => (n == null ? "" : Number(n).toLocaleString("th-TH", { minimumFractionDigits: d, maximumFractionDigits: 2 }));
const todayTH = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const ymd6 = (d) => d.slice(2).replace(/-/g, "");
const timeTH = (ts) => new Date(Date.parse(ts) + 7 * 3600e3).toISOString().slice(11, 16);
const monthEnd = (ym) => { const [y, m] = ym.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };

/* ดึงทุกแถวทีละ 1,000 (เรียงตาม id) แล้วนับเทียบกับจำนวนจริง — ไม่ตรงหรือนับไม่ได้ให้ error ทันที
   filter = ฟังก์ชันใส่เงื่อนไข (ใช้ทั้งตอนนับและตอนดึง ให้ได้ชุดเดียวกัน) */
async function fetchAll(table, cols, filter = (q) => q) {
  const { count, error: ce } = await filter(supabase.from(table).select(cols, { count: "exact", head: true }));
  if (ce) throw ce;
  if (typeof count !== "number") throw new Error(`นับแถว ${table} ไม่ได้`);
  const out = [];
  for (let from = 0; from < count; from += 1000) {
    const { data, error } = await filter(supabase.from(table).select(cols)).order("id").range(from, from + 999);
    if (error) throw error;
    out.push(...data);
  }
  if (out.length !== count) throw new Error(`ดึงข้อมูล ${table} ไม่ครบ (${out.length}/${count}) ลองโหลดใหม่`);
  return out;
}
const chk = ({ data, error }) => { if (error) throw error; return data; };

/* ── โหลดข้อมูลของวันที่เลือก (ทุกร้านพร้อมกัน) ── */
async function loadDay(date) {
  const [items, saleItems, rawMoves, counts, prevCounts, sales, cash, expItems, purchases, profiles, ftBills, ftProducts, whEntries, directBuys] = await Promise.all([
    supabase.from("inv_items").select("*").order("sort_order").then(chk),
    supabase.from("inv_sale_items").select("*").in("entity", ["GBS", "GBK"]).order("sort_order").order("id").then(chk),
    supabase.from("inv_moves").select("*, ft_sales(is_voided)").eq("move_date", date).order("created_at").then(chk),
    supabase.from("inv_counts").select("*").eq("count_date", date).eq("kind", "close").then(chk),
    supabase.from("inv_counts").select("*").lt("count_date", date).eq("kind", "close").in("location", ["gbs", "gbk"])
      .order("count_date", { ascending: false }).limit(400).then(chk),
    supabase.from("daily_sales").select("*").in("entity", ["GBS", "GBK"]).eq("sale_date", date).then(chk),
    supabase.from("cash_counts").select("*").in("entity", ["GBS", "GBK"]).eq("count_date", date).then(chk),
    supabase.from("items").select("*").in("entity", ["GBS", "GBK"]).eq("is_active", true).order("sort_order").then(chk),
    supabase.from("daily_purchases").select("*").in("entity", ["GBS", "GBK"]).eq("purchase_date", date).then(chk),
    supabase.from("profiles").select("id,display_name").then(chk),
    // บิลโรงลูกชิ้นของซัน/เกดวันนี้ (เบิก = บวก · คืน = ติดลบ) — บิลนี้คือข้อมูลจริงของลูกชิ้นแพ็ค/น้ำจิ้ม
    supabase.from("ft_sales").select("id,legacy_id,created_order,created_at,created_by,note,ft_customers!inner(name),ft_sale_items(qty,product_id)")
      .eq("sale_date", date).eq("is_voided", false).in("ft_customers.name", Object.values(LOC_CUST)).then(chk),
    supabase.from("ft_products").select("id,legacy_key,name").then(chk),
    // รายการจากหน้าซื้อของ/คลังกลาง (ลงบัญชีที่หน้าคลังแล้ว) — ดูอย่างเดียว
    supabase.from("journal_entries").select("id,entity,voucher_no,description,source_type,source_id,journal_lines(account_code,debit,credit)")
      .in("entity", ["GBS", "GBK"]).eq("entry_date", date).in("source_type", WH_SOURCES).order("voucher_no").then(chk),
    // ใบซื้อคลังกลางที่ตั้ง "คชจ.ของ" เป็นซัน/เกด = ของเข้าสต๊อกร้านนั้นเลย (อ่านอย่างเดียว ไม่สร้างรายการย้าย ไม่นับต้นทุนซ้ำ)
    supabase.from("inv_purchases").select("item_id,qty,for_loc").eq("purchase_date", date).in("for_loc", ["gbs", "gbk"]).then(chk),
  ]);
  // ค่าแรง (6 ธ.ค. 2569): เช็คชื่อวันนี้ · จ่ายที่ฝากวันนี้ · ยอดฝากสะสมถึงวันนี้ (ดึงทีละ 1,000 แถว + นับเทียบ)
  const GB = ["GBS", "GBK"];
  // ยอดธนาคารปิดร้านครั้งล่าสุดก่อนวันนี้ (18 ธ.ค. 2569 DB 45) — ยอดตั้งต้นของการ์ดยอดโอน
  const prevBank = {};
  const bankExtra = { GBK: await fetchBankExtras(supabase, "GBK", date) };   // เกดร้านเดียวที่มีบัญชีธนาคารของตัวเอง
  await Promise.all(GB.map((ent) => supabase.from("cash_counts").select("bank_close,count_date").eq("entity", ent).lt("count_date", date)
    .not("bank_close", "is", null).order("count_date", { ascending: false }).limit(1).then(chk)
    .then((r) => { if (r && r[0]) prevBank[ent] = { v: A(r[0].bank_close), when: r[0].count_date }; })));
  const [employees, att, wpay, defAll, payAll, adv, advAll, dedAll] = await Promise.all([
    supabase.from("employees").select("id,entity,name,rate,is_active,sort_order").in("entity", GB).order("name").then(chk),
    supabase.from("staff_attendance").select("id,entity,employee_id,amount,extra_amount,deduct_amount,note,deferred,advance_deducted,paid_by_pool,paid_by_entity,updated_at").in("entity", GB).eq("work_date", date).then(chk),
    supabase.from("staff_wage_payments").select("id,entity,employee_id,amount,note,is_offset,paid_by_pool,paid_by_entity,created_at").in("entity", GB).eq("pay_date", date).order("created_at").then(chk),
    fetchAll("staff_attendance", "id,employee_id,amount", (q) => q.in("entity", GB).eq("deferred", true).lte("work_date", date)),
    fetchAll("staff_wage_payments", "id,employee_id,amount", (q) => q.in("entity", GB).lte("pay_date", date)),
    // เบิกล่วงหน้า / หักเบิกจากค่าแรง (8 ธ.ค. 2569 ตารางค่าแรงหน้าคลังกลาง)
    supabase.from("staff_advances").select("id,entity,employee_id,amount,payment_method,note,is_offset,paid_by_pool,paid_by_entity").in("entity", GB).eq("advance_date", date).then(chk),
    fetchAll("staff_advances", "id,employee_id,amount", (q) => q.in("entity", GB).lte("advance_date", date)),
    fetchAll("staff_attendance", "id,employee_id,advance_deducted", (q) => q.in("entity", GB).gt("advance_deducted", 0).lte("work_date", date)),
  ]);
  const owed = {};
  for (const a of defAll) owed[a.employee_id] = r2((owed[a.employee_id] || 0) + A(a.amount));
  for (const p of payAll) owed[p.employee_id] = r2((owed[p.employee_id] || 0) - A(p.amount));
  // ติดลบ = พนักงานติดเงินร้าน (เบิกล่วงหน้าเกินยอดฝาก)
  for (const a of advAll) owed[a.employee_id] = r2((owed[a.employee_id] || 0) - A(a.amount));
  for (const a of dedAll) owed[a.employee_id] = r2((owed[a.employee_id] || 0) + A(a.advance_deducted));
  // แยก ยอดฝาก (ค่าแรงที่ฝาก − จ่ายที่ฝาก) กับ ค้างเบิก (เบิก − หักคืน) ไว้ให้การ์ดค่าแรงคิดคู่หักลบ (13 ธ.ค. 2569)
  const depOwed = {}, advOwed = {};
  for (const a of defAll) depOwed[a.employee_id] = r2((depOwed[a.employee_id] || 0) + A(a.amount));
  for (const p of payAll) depOwed[p.employee_id] = r2((depOwed[p.employee_id] || 0) - A(p.amount));
  for (const a of advAll) advOwed[a.employee_id] = r2((advOwed[a.employee_id] || 0) + A(a.amount));
  for (const a of dedAll) advOwed[a.employee_id] = r2((advOwed[a.employee_id] || 0) - A(a.advance_deducted));
  // การย้ายที่ผูกกับบิลโรงลูกชิ้นที่ถูกยกเลิก (เช่น ยอดไม้จากบิลเสียบที่ยกเลิก) ไม่นับ
  const moves = rawMoves.filter((m) => !m.ft_sales?.is_voided);
  const ftUnmapped = [];
  // บิลคู่ gbx-<รหัส>-s/-n/-1 = ซัน/เกด ↔ ร้านก๋วยเตี๋ยว/ส.1 (ฝั่งติดลบ = ต้นทาง ฝั่งบวก = ปลายทาง) รวมเป็นการย้ายเดียว
  const single = [], pairs = {};
  for (const b of ftBills) {
    const loc = CUST_LOC[b.ft_customers.name], lid = String(b.legacy_id || "");
    if (loc === "ns" && !lid.startsWith("gb")) continue; // บิลร้านก๋วยเตี๋ยวที่ลงจากหน้าโรงลูกชิ้น = ร้านใช้จริง ไม่นับที่นี่
    const when = new Date(Number(b.created_order) || Date.parse(b.created_at)).toISOString();
    const px = lid.match(/^gbx-(.+)-[sn1]$/);
    b.ft_sale_items.forEach((li, n) => {
      const q = A(li.qty); if (!q) return;
      const it = items.find((i) => i.ft_product_id === li.product_id);
      if (!it) { if (loc !== "ns" && loc !== "s1") ftUnmapped.push(b); return; }
      const x = { b, n, loc, q, it, when, lid };
      if (px) (pairs[px[1] + "|" + it.id] ||= []).push(x); else single.push(x);
    });
  }
  for (const [k, xs] of Object.entries(pairs)) {
    const from = xs.find((x) => x.q < 0), to = xs.find((x) => x.q > 0);
    if (xs.length === 2 && from && to) moves.push({ id: "ftx:" + k, ftBills: xs.map((x) => x.b), move_date: date, item_id: from.it.id, qty: Math.abs(to.q),
      kind: "transfer", from_loc: from.loc, to_loc: to.loc, source: "gb-move", created_at: from.when, created_by: from.b.created_by });
    else single.push(...xs); // คู่ไม่ครบ (อีกใบถูกยกเลิก) → นับเป็นเบิก/คืนโรงงานตามบิลที่เหลือ
  }
  for (const { b, n, loc, q, it, when, lid } of single)
    moves.push({ id: `ft:${b.id}:${n}`, ftBills: [b], move_date: date, item_id: it.id, qty: Math.abs(q),
      kind: q > 0 ? "draw" : "return", from_loc: q > 0 ? "factory" : loc, to_loc: q > 0 ? loc : "factory",
      source: lid.startsWith("gb") ? "gb-move" : "ft", created_at: when, created_by: b.created_by });
  moves.sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
  // ต้นงวดของที่ยกยอดข้ามวัน = นับปิดร้านครั้งล่าสุดก่อนวันนี้
  const prev = {};
  for (const c of prevCounts) { const k = c.location + "|" + c.item_id; if (!(k in prev)) prev[k] = A(c.qty); }
  const who = Object.fromEntries(profiles.map((p) => [p.id, p.display_name]));
  return { bankExtra, date, items, saleItems, moves, counts, prev, sales, cash, expItems, purchases, who, ftProducts, ftUnmapped: [...new Set(ftUnmapped)], wh: whEntries, directIn: directBuys.map((b) => ({ item_id: b.item_id, qty: b.qty, to_loc: b.for_loc })), employees, att, wpay, owed, depOwed, advOwed, adv, prevBank };
}

/* ── รายการคลังกลางของร้านหนึ่ง: ต้นทุน (บัญชี 5/6) · VAT ซื้อ (1150) · เงินสดที่ออกจากลิ้นชัก (1010) · โอน (1020)
   wh_purchase = ซื้อให้ร้านนี้ · wh_draw = เบิก/คืนคลังกลาง · wh_pay = ลิ้นชักร้านนี้จ่ายแทนของคลังกลาง/ร้านอื่น */
function whRows(day, ent) {
  const net = (L, f) => r2(L.filter(f).reduce((t, l) => t + A(l.debit) - A(l.credit), 0));
  return (day.wh || []).filter((e) => e.entity === ent).map((e) => {
    const L = e.journal_lines || [];
    return { id: e.id, no: e.voucher_no, title: e.description, type: e.source_type, sid: e.source_id || null,
      cost: e.source_type === "wh_pay" || e.source_type === "wage_ic" ? 0 : net(L, (l) => /^[56]/.test(l.account_code)),
      vat: net(L, (l) => l.account_code === "1150-" + ent),
      cash: -net(L, (l) => l.account_code === "1010-" + ent), bank: -net(L, (l) => l.account_code === "1020-" + ent) };
  });
}
const whCash = (day, ent) => r2(whRows(day, ent).reduce((t, w) => t + w.cash, 0));

/* ── ค่าแรงของวัน: paid = จ่ายสดจากลิ้นชัก · deferred = ฝากไว้ (ค้างจ่าย 2020) · payout = มารับเงินที่ฝากวันนี้ (ออกจากลิ้นชัก ไม่ใช่รายจ่ายซ้ำ) */
function wageDay(day, ent) {
  const att = (day.att || []).filter((a) => a.entity === ent);
  // ded = ค่าแรงที่หักคืนเงินเบิก (ไม่ออกลิ้นชัก) · adv = เบิกล่วงหน้าวันนี้ (ออกลิ้นชัก เป็นลูกหนี้ 1032) — 8 ธ.ค. 2569
  const dedOf = (a) => Math.min(A(a.advance_deducted), A(a.amount));
  const ded = r2(att.filter((a) => !a.deferred).reduce((t, a) => t + dedOf(a), 0));
  const paid = r2(att.filter((a) => !a.deferred).reduce((t, a) => t + A(a.amount) - dedOf(a), 0));
  // ร้านอื่นจ่ายแทน (19 ธ.ค. 2569 DB 49 paid_by_entity · แทน "กองกลางจ่ายแทน" DB 38) — ต้นทุนร้านนี้ ไม่ออกลิ้นชักร้านนี้ · Cr เจ้าหนี้ระหว่างร้าน
  const pbOf = (x) => (x.paid_by_entity && x.paid_by_entity !== ent ? x.paid_by_entity : x.paid_by_pool ? "POOL" : null);
  const byPb = (L, f) => { const m = {}; for (const x of L) { const k = pbOf(x); if (k) m[k] = r2((m[k] || 0) + f(x)); } return m; };
  const sumM = (m) => r2(Object.values(m).reduce((t, v) => t + v, 0));
  const paidMap = byPb(att.filter((a) => !a.deferred), (a) => A(a.amount) - dedOf(a));
  const paidPool = sumM(paidMap);
  const deferred = r2(att.filter((a) => a.deferred).reduce((t, a) => t + A(a.amount), 0));
  // คู่หักลบ (is_offset: จ่ายที่ฝาก +X / เบิก −X) ไม่ใช่เงินสด → ไม่นับลิ้นชัก ลงใบ Z: Dr 2020 / Cr 1032 (13 ธ.ค. 2569)
  const wp = (day.wpay || []).filter((p) => p.entity === ent && !p.is_offset), av = (day.adv || []).filter((a) => a.entity === ent && !a.is_offset && a.payment_method !== "transfer");
  const payoutMap = byPb(wp, (p) => A(p.amount)), advMap = byPb(av, (a) => A(a.amount));
  const payout = r2(wp.reduce((t, p) => t + A(p.amount), 0)), payoutPool = sumM(payoutMap);
  const adv = r2(av.reduce((t, a) => t + A(a.amount), 0)), advPool = sumM(advMap);
  const off = r2((day.wpay || []).filter((p) => p.entity === ent && p.is_offset).reduce((t, p) => t + A(p.amount), 0));
  const pool = r2(paidPool + payoutPool + advPool);
  return { paidMap, payoutMap, advMap, paid, paidPool, ded, deferred, payout, payoutPool, adv, advPool, off, pool, total: r2(paid + ded + deferred), drawer: r2(paid + payout + adv - pool) };
}

// ยอดเงินที่จ่าย แยก ลิ้นชักร้านนี้ (Cr 1010) / ร้านอื่นจ่ายแทน (Cr เจ้าหนี้ระหว่างร้าน 210x — DB 49) / กองกลาง (ข้อมูลเก่า Cr 3010)
const IC_PAY = { LS: "2101", NS: "2102", FT: "2103", GBK: "2104", GBS: "2105" };   // เจ้าหนี้ระหว่างร้านของซัน/เกด ต่อร้านที่จ่ายแทน (inv_ic_accounts)
const PB_NAME = { LS: "ร้านลาบ", NS: "ร้านก๋วยเตี๋ยว", FT: "โรงลูกชิ้น", GBS: "ซัน", GBK: "เกด" };
const poolSplit = (tot, map, sfx) => { const pool = r2(Object.values(map || {}).reduce((t, v) => t + v, 0));
  return [...(tot - pool > 0.004 ? [{ code: "1010" + sfx, dr: 0, cr: r2(tot - pool) }] : []),
    ...Object.entries(map || {}).filter(([, v]) => v).map(([k, v]) => (k === "POOL" ? { code: "3010" + sfx, dr: 0, cr: v, memo: "กองกลางจ่ายแทน" } : { code: IC_PAY[k] + sfx, dr: 0, cr: v, memo: PB_NAME[k] + "จ่ายแทน (ค้างจ่าย)" }))]; };

/* ── คำนวณหน้าขายของร้านหนึ่ง (ใช้ทั้งหน้าจอและตอนลงบัญชี) ── */
function computeSell(day, ent, leftDraft) {
  const loc = SHOPS[ent].loc;
  const itemById = Object.fromEntries(day.items.map((i) => [i.id, i]));
  const usedIds = new Set([...day.moves.filter((m) => m.from_loc === loc || m.to_loc === loc), ...(day.directIn || []).filter((m) => m.to_loc === loc)].map((m) => m.item_id));
  const rows = day.saleItems.filter((s) => s.entity === ent && (s.is_active || usedIds.has(s.item_id))).map((s) => {
    const it = itemById[s.item_id] || {};
    const open = day.prev[loc + "|" + s.item_id] || 0; // ยกยอดทุกสินค้า: ของที่กดย้ายแล้วช่องเหลือเป็น 0 · เหลือค้าง = เก็บไว้ที่ร้าน
    const inn = [...day.moves, ...(day.directIn || [])].filter((m) => m.item_id === s.item_id && m.to_loc === loc).reduce((t, m) => t + A(m.qty), 0);
    const out = day.moves.filter((m) => m.item_id === s.item_id && m.from_loc === loc).reduce((t, m) => t + A(m.qty), 0);
    const saved = day.counts.find((c) => c.location === loc && c.item_id === s.item_id);
    const leftStr = leftDraft && s.item_id in leftDraft ? leftDraft[s.item_id] : saved ? String(saved.qty) : "";
    const left = A(leftStr);
    const sold = r2(open + inn - out - left);
    return { s, it, open, inn: r2(inn), out: r2(out), leftStr, left, sold, amount: r2(sold * A(s.price)), varCost: r2(sold * A(s.var_cost)) };
  });
  const total = r2(rows.reduce((t, r) => t + r.amount, 0));
  const varCost = r2(rows.reduce((t, r) => t + r.varCost, 0));
  return { rows, total, varCost };
}

/* ── ลงบัญชีของวันใหม่ทั้งหมด (ลบใบ gb_* ของวันนั้นแล้วเขียนใหม่ ให้ตรงกับข้อมูลเสมอ) ── */
async function postDay(day, ent) {
  const date = day.date, sfx = "-" + ent, no = (x) => `${ent}-${ymd6(date)}-${x}`;
  const loc = SHOPS[ent].loc;
  const closed = day.cash.find((c) => c.entity === ent && c.is_closed);
  const J = [];
  if (closed) {
    const cashAmt = A(day.sales.find((s) => s.entity === ent && s.channel === "cash")?.amount);
    const trAmt = A(day.sales.find((s) => s.entity === ent && s.channel === "transfer")?.amount);
    const vc = r2(cashAmt * 7 / 107), vt = r2(trAmt * 7 / 107);
    const L = [];
    if (cashAmt) L.push({ code: "1010" + sfx, dr: cashAmt, cr: 0 }, { code: "4010" + sfx, dr: 0, cr: r2(cashAmt - vc) });
    const via = SHOPS[ent].trVia && date >= TR_VIA_FROM ? SHOPS[ent].trVia : null;   // ซัน: เงินโอนเข้าบัญชีโรงงาน → ลูกหนี้โรงลูกชิ้น
    if (trAmt) L.push({ code: (via ? "1143" : "1020") + sfx, dr: trAmt, cr: 0, memo: via ? "ลูกค้าโอนเข้าบัญชีโรงงาน" : null }, { code: "4020" + sfx, dr: 0, cr: r2(trAmt - vt) });
    if (vc + vt) L.push({ code: "2200" + sfx, dr: 0, cr: r2(vc + vt) });
    if (L.length) J.push({ no: no("A"), title: `ขาย ${SHOPS[ent].name}`, type: "gb_sales", lines: L });
    const v = A(closed.variance);
    if (v) J.push({ no: no("E"), title: v < 0 ? "เงินสดขาด" : "เงินสดเกิน", type: "gb_cash_diff",
      lines: v < 0 ? [{ code: "6800" + sfx, dr: -v, cr: 0 }, { code: "1010" + sfx, dr: 0, cr: -v }]
        : [{ code: "1010" + sfx, dr: v, cr: 0 }, { code: "6800" + sfx, dr: 0, cr: v }] });
    // ถอนเงินธนาคารออก เข้ากองกลาง/ใช้ส่วนตัว (18 ธ.ค. 2569)
    const bOut = A(closed.bank_out);
    if (bOut) J.push({ no: no("N"), title: "ถอนเงินธนาคารออก — เข้ากองกลาง/ใช้ส่วนตัว", type: "gb_bank_out",
      lines: [{ code: "3020" + sfx, dr: bOut, cr: 0 }, { code: "1020" + sfx, dr: 0, cr: bOut }] });
    // ส่วนลดตอนโอนจ่าย/จ่ายเกิน · ดอกเบี้ยรับ · ค่าธรรมเนียมธนาคาร (19 ธ.ค. 2569 DB 47)
    const adjL = bankAdjLines(bankAdj(groupBankBills(whRows(day, ent)), closed.bank_pays || {}, closed.bank_items || []), sfx);
    if (adjL.length) J.push({ no: no("O"), title: "รายการธนาคาร — ส่วนลดตอนโอนจ่าย/ดอกเบี้ย/ค่าธรรมเนียม", type: "gb_bank_adj", lines: adjL });
    const varCost = computeSell(day, ent).varCost;
    if (varCost > 0) J.push({ no: no("D"), title: "ค่าผันแปร น้ำจิ้ม ไม้เสียบ ถุงใส่ของ (คิดจากไม้ที่ขาย)", type: "gb_variable",
      lines: [{ code: "6210" + sfx, dr: varCost, cr: 0 }, { code: "3010" + sfx, dr: 0, cr: varCost }] });
  }
  // รายจ่าย: จ่ายจากลิ้นชัก = เงินสดร้าน · กองกลาง/ร้านก๋วยเตี๋ยวจ่าย = ทุนเจ้าของ (ไม่ตามหนี้คืน)
  const itemAcc = Object.fromEntries(day.expItems.map((i) => [i.id, i]));
  const exL = [], cr = { cash: 0, ic: 0 };
  for (const p of day.purchases.filter((p) => p.entity === ent && A(p.amount))) {
    const it = itemAcc[p.item_id]; if (!it) continue;
    exL.push({ code: it.account_code, dr: A(p.amount), cr: 0, memo: it.name });
    cr[p.payment_method_override === "cash" ? "cash" : "ic"] += A(p.amount);
  }
  if (cr.cash) exL.push({ code: "1010" + sfx, dr: 0, cr: r2(cr.cash) });
  if (cr.ic) exL.push({ code: "3010" + sfx, dr: 0, cr: r2(cr.ic) });
  if (exL.length) J.push({ no: no("B"), title: `รายจ่าย ${SHOPS[ent].name}`, type: "gb_expense", lines: exL });
  // ค่าแรงเช็คชื่อ (6 ธ.ค. 2569): รายจ่ายวันนั้นเสมอ · จ่ายสด Cr 1010 · ฝากไว้ Cr 2020 ค้างจ่าย · มารับที่ฝาก Dr 2020 / Cr 1010
  const w = wageDay(day, ent);
  if (w.total) J.push({ no: no("W"), title: `ค่าแรง ${SHOPS[ent].name} (เช็คชื่อ)`, type: "gb_wage",
    lines: [{ code: "6010" + sfx, dr: w.total, cr: 0 }, ...poolSplit(w.paid, w.paidMap, sfx), ...(w.deferred ? [{ code: "2020" + sfx, dr: 0, cr: w.deferred, memo: "ฝากไว้" }] : []),
      ...(w.ded ? [{ code: "1032" + sfx, dr: 0, cr: w.ded, memo: "หักคืนเงินเบิก" }] : [])] });
  if (w.payout) J.push({ no: no("X"), title: `จ่ายค่าแรงที่ฝากไว้ ${SHOPS[ent].name}`, type: "gb_wage_pay",
    lines: [{ code: "2020" + sfx, dr: w.payout, cr: 0 }, ...poolSplit(w.payout, w.payoutMap, sfx)] });
  if (w.adv) J.push({ no: no("Y"), title: `เบิกค่าแรงล่วงหน้า ${SHOPS[ent].name}`, type: "gb_wage_pay",
    lines: [{ code: "1032" + sfx, dr: w.adv, cr: 0 }, ...poolSplit(w.adv, w.advMap, sfx)] });
  if (w.off) J.push({ no: no("Z"), title: `หักลบค่าแรงที่ฝากกับเงินเบิก ${SHOPS[ent].name}`, type: "gb_wage_pay",
    lines: [{ code: "2020" + sfx, dr: w.off, cr: 0 }, { code: "1032" + sfx, dr: 0, cr: w.off }] });
  // ซื้อของขายอื่น (ร้านก๋วยเตี๋ยว/กองกลางจ่าย) → ต้นทุนของขายอื่น
  const goods = r2(day.moves.filter((m) => m.kind === "purchase" && m.to_loc === loc && A(m.amount)).reduce((t, m) => t + A(m.amount), 0));
  if (goods) J.push({ no: no("C"), title: "ซื้อของขายอื่น (ร้านก๋วยเตี๋ยว/กองกลางจ่าย)", type: "gb_goods",
    lines: [{ code: "5010" + sfx, dr: goods, cr: 0 }, { code: "3010" + sfx, dr: 0, cr: goods }] });

  chk(await supabase.from("journal_entries").delete().eq("entity", ent).eq("entry_date", date).like("source_type", "gb\\_%"));
  for (const j of J) {
    const e = chk(await supabase.from("journal_entries").insert({ entity: ent, entry_date: date, voucher_no: j.no, description: j.title, source_type: j.type }).select("id").single());
    const lines = j.lines.map((l) => ({ entry_id: e.id, account_code: l.code, debit: r2(l.dr), credit: r2(l.cr), memo: l.memo || null }));
    const d = r2(lines.reduce((t, l) => t + l.debit - l.credit, 0));
    if (d !== 0) throw new Error(`ใบ ${j.no} เดบิตไม่เท่าเครดิต (${d})`);
    chk(await supabase.from("journal_lines").insert(lines));
  }
  /* ต้นทุนลูกชิ้นปิ้ง (4 ธ.ค. 2569 บอสหนึ่ง แบบ ข): ไม้ที่ขายได้ × ราคาต่อไม้ → ร้าน Dr 5005 / Cr 2103 ค้างโรงลูกชิ้น · FT Dr 114x / Cr 4060
     ฐานข้อมูลคิดราคา (gb_stick_price) และลงทั้งสองฝั่ง (gb_post_stick_cost) · ไม่ได้ปิดยอด = ลบใบ · เริ่ม 1 ธ.ค. 2569 */
  // ฝั่งโรงลูกชิ้น: เงินที่ลูกค้าซันโอนเข้าบัญชีโรงงาน (20 ธ.ค. 2569) · ลบ/เขียนใหม่ทุกครั้ง · ไม่ได้ปิดยอด = ลบ
  if (SHOPS[ent].trVia) {
    const via = SHOPS[ent].trVia, tno = no("T");
    chk(await supabase.from("journal_entries").delete().eq("entity", via).eq("entry_date", date).eq("source_type", "gb_tr_" + via.toLowerCase()).eq("voucher_no", tno));
    const viaAmt = closed && date >= TR_VIA_FROM ? A(day.sales.find((s) => s.entity === ent && s.channel === "transfer")?.amount) : 0;
    if (viaAmt) {
      const e = chk(await supabase.from("journal_entries").insert({ entity: via, entry_date: date, voucher_no: tno, description: `ลูกค้า${SHOPS[ent].name}โอนเข้า${SHOPS[ent].trName} (ค้าง${SHOPS[ent].name})`, source_type: "gb_tr_" + via.toLowerCase() }).select("id").single());
      chk(await supabase.from("journal_lines").insert([
        { entry_id: e.id, account_code: "1020-" + via, debit: viaAmt, credit: 0, memo: `ลูกค้า${SHOPS[ent].name}โอน` },
        { entry_id: e.id, account_code: IC_PAY[ent] + "-" + via, debit: 0, credit: viaAmt, memo: `ค้าง${SHOPS[ent].name}` }]));
    }
  }
  const sold = closed ? Object.fromEntries(computeSell(day, ent).rows.filter((r) => r.it.unit === "ไม้" && r.sold > 0).map((r) => [r.s.item_id, r.sold])) : {};
  chk(await supabase.rpc("gb_post_stick_cost", { p_ent: ent, p_date: date, p_sold: sold }));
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
      <h1>ลูกชิ้นปิ้ง</h1>
      <label>อีเมล<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label>รหัสผ่าน<PwInput required value={pw} onChange={(e) => setPw(e.target.value)} /></label>
      {err && <p className="red">{err}</p>}
      <button disabled={busy}>{busy ? "กำลังเข้าสู่ระบบ…" : "เข้าสู่ระบบ"}</button>
    </form>
  );
}

const Num = ({ value, onChange, ph, w, onBlur }) => (
  <input className="num" inputMode="decimal" placeholder={ph || ""} style={w ? { width: w } : null} onBlur={onBlur}
    value={value} onChange={(e) => onChange(e.target.value.replace(/[^0-9.\-]/g, ""))} />
);

/* ── บันทึกการย้ายของ 1 รอบ (จาก → ไป) ใช้ทั้งเมนูย้ายของ และปุ่ม "ย้ายของที่เหลือ" ในเมนูขาย ──
   ลูกชิ้นแพ็ค/น้ำจิ้ม ที่เบิกจากหรือคืนโรงงาน → สร้างบิลโรงลูกชิ้น (ราคา 0) ใบเดียว ไม่เก็บซ้ำในตารางย้ายของ
   คืนค่า true ถ้ามีบิลโรงลูกชิ้น */
async function recordMoves(day, items, from, to, qty, note = "", amt = "") {
  const isNew = from === "new";
  const use = to === "use"; // ร้านก๋วยเตี๋ยวใช้เอง
  const kind = isNew ? "new" : use ? "use" : to === "factory" || to === "main" ? "return" : from === "factory" || from === "main" ? "draw" : "transfer";
  if (from === "main" || to === "main") {
    const bad = items.filter((i) => A(qty[i.id]) > 0 && i.is_produced);
    if (bad.length) throw new Error("ของที่โรงงานผลิต ย้ายกับคลังกลางไม่ได้ (" + bad.map((i) => i.name).join(", ") + ")");
  }
  if (use && from !== "ns") throw new Error("\"ใช้เอง\" ใช้ได้กับร้านก๋วยเตี๋ยวเท่านั้น");
  if (sameShop(from, to)) throw new Error("ส.1 กับร้านก๋วยเตี๋ยวเป็นร้านเดียวกัน ย้ายกันไม่ต้องบันทึก");
  if (from === "s1" || to === "s1") {
    const bad = items.filter((i) => A(qty[i.id]) > 0 && !i.ft_product_id);
    if (bad.length) throw new Error("ส.1 ย้ายได้แค่ลูกชิ้นแพ็คกับน้ำจิ้ม (" + bad.map((i) => i.name).join(", ") + ")");
  }
  const rows = items.filter((i) => A(qty[i.id]) > 0).map((i) => ({
    move_date: day.date, item_id: i.id, qty: A(qty[i.id]),
    kind: isNew ? (i.is_produced ? "produce" : "purchase") : kind,
    from_loc: isNew ? null : from, to_loc: use ? null : to, source: "gb-move", note: note || null,
    amount: isNew && !i.is_produced && A(amt) ? A(amt) : null, paid_by_entity: isNew && !i.is_produced ? "NS" : null,
  }));
  if (!rows.length) throw new Error("ยังไม่ได้ใส่จำนวน");
  if (!isNew && from === to) throw new Error("ต้นทางกับปลายทางต้องไม่ใช่ที่เดียวกัน");
  const itemById = Object.fromEntries(items.map((i) => [i.id, i]));
  // ลูกชิ้นแพ็ค/น้ำจิ้ม: เบิก/คืนโรงงาน และ ซัน/เกด ↔ ร้านก๋วยเตี๋ยว = บิลโรงลูกชิ้น (ข้อมูลจริงที่เดียว)
  const viaFt = ((kind === "draw" || kind === "return") && (from === "factory" || to === "factory")) || (kind === "transfer" && ["ns", "s1"].some((l) => from === l || to === l));
  const ftRows = viaFt ? rows.filter((r) => itemById[r.item_id].ft_product_id) : [];
  const invRows = rows.filter((r) => !ftRows.includes(r));
  const stamp = Date.now();
  for (const r of invRows) r.created_at = new Date(stamp).toISOString();
  const done = []; // บิลที่สร้างแล้ว (ยกเลิกคืนถ้าขั้นต่อไปพลาด)
  const undo = async () => { for (const id of done) await supabase.rpc("ft_save_record", { r: { id, action: "cancelSale", confirm: id, reason: "บันทึกย้ายของไม่สำเร็จ ยกเลิกอัตโนมัติ" } }); };
  try {
    if (ftRows.length) {
      const keys = Object.fromEntries(day.ftProducts.map((p) => [p.id, p.legacy_key]));
      const line = (r, sign) => {
        const it = itemById[r.item_id];
        return { product: keys[it.ft_product_id], quantity: sign * r.qty, input: 0, mode: it.unit === "กก." ? "batch" : "piece" };
      };
      // เบิก = บิลบวกให้ปลายทาง · คืน = บิลติดลบของต้นทาง · ย้ายกับร้านก๋วยเตี๋ยว = บิลคู่ (ต้นทางติดลบ ปลายทางบวก)
      const u = crypto.randomUUID();
      const bills = kind === "draw" ? [["gb-" + u, to, 1]] : kind === "return" ? [["gb-" + u, from, -1]]
        : [[`gbx-${u}-${BILL_SFX[from] || "s"}`, from, -1], [`gbx-${u}-${BILL_SFX[to] || "s"}`, to, 1]];
      for (const [id, loc, sign] of bills) {
        const recItems = ftRows.map((r) => line(r, sign));
        if (recItems.some((x) => !x.product)) throw new Error("ไม่พบสินค้าที่หน้าโรงลูกชิ้น");
        const { error } = await supabase.rpc("ft_save_record", { r: {
          id, kind: "sale", date: day.date, customer: LOC_CUST[loc], items: recItems, total: 0, paid: 0,
          priceGroup: "wholesale", unitPrices: Object.fromEntries(recItems.map((x) => [x.product, 0])),
          note: ["ลงจากหน้าลูกชิ้นปิ้ง", kind === "transfer" ? `${LOC_NAME[from]} → ${LOC_NAME[to]}` : "", note].filter(Boolean).join(" · "), createdOrder: stamp } });
        if (error) throw error;
        done.push(id);
      }
    }
    if (invRows.length) chk(await supabase.from("inv_moves").insert(invRows));
  } catch (e) { await undo(); throw e; }
  return ftRows.length > 0;
}

/* ── การ์ด "ไม้ปิ้งวันนี้" (4 ธ.ค. 2569 ตามแบบที่บอสหนึ่งวาด) — เฉพาะลูกชิ้นเนื้อปิ้ง/หมูปิ้ง
   แถว = ที่ (โรงงาน ซัน เกด …) · ตัวลบ = ส่งออก ตัวบวก = รับเข้า (รวมทุกรอบของเส้นทางเดียวกัน)
   สีตัวเลข = ร้านอีกฝั่ง · โรงงานมีตัวเลขแรก = รวมส่งออกทั้งวัน (สีดำ) */
const STICK_NAMES = ["ลูกชิ้นเนื้อปิ้ง", "ลูกชิ้นหมูปิ้ง"];
const PLACE_COLOR = { factory: "#C62828", gbs: "#2E7D32", gbk: "#5E35B1", ns: "#1565C0", s1: "#EF6C00" };
function StickFlow({ day }) {
  const sticks = STICK_NAMES.map((n) => day.items.find((i) => i.name === n)).filter(Boolean);
  const ids = new Set(sticks.map((i) => i.id));
  const mv = day.moves.filter((m) => ids.has(m.item_id) && m.from_loc && m.to_loc && m.from_loc !== m.to_loc && A(m.qty));
  if (!sticks.length || !mv.length) return null;
  const order = ["factory", "gbs", "gbk", "ns"];
  const places = order.filter((l) => mv.some((m) => m.from_loc === l || m.to_loc === l));
  const sum = (f, t, id) => r2(mv.filter((m) => m.from_loc === f && m.to_loc === t && m.item_id === id).reduce((x, m) => x + A(m.qty), 0));
  const cell = (loc, id) => {
    const parts = [];
    if (loc === "factory") { const out = r2(mv.filter((m) => m.from_loc === loc && m.item_id === id).reduce((x, m) => x + A(m.qty), 0)); if (out) parts.push({ t: fmt(out), c: null }); }
    for (const o of order) { const q = sum(o, loc, id); if (q) parts.push({ t: "+" + fmt(q), c: PLACE_COLOR[o] }); }
    for (const o of order) { const q = sum(loc, o, id); if (q) parts.push({ t: "−" + fmt(q), c: PLACE_COLOR[o] }); }
    return parts.length ? parts.map((p, i) => <span key={i} style={{ marginRight: 10, whiteSpace: "nowrap", color: p.c || undefined, fontWeight: p.c ? 600 : 400 }}>{p.t}</span>) : <span className="muted">–</span>;
  };
  return (
    <div className="card">
      <h2>ไม้ปิ้งวันนี้</h2>
      <table className="grid"><thead><tr><th></th>{sticks.map((i) => <th key={i.id} style={{ textAlign: "left" }}>{i.name.replace("ลูกชิ้น", "")}</th>)}</tr></thead>
        <tbody>{places.map((l) => <tr key={l}><td className="b" style={{ color: PLACE_COLOR[l] }}>{LOC_NAME[l]}</td>{sticks.map((i) => <td key={i.id}>{cell(l, i.id)}</td>)}</tr>)}</tbody></table>
      <p className="small muted">สีตัวเลข = ร้านอีกฝั่ง (ลบ = ส่งไปให้ · บวก = ได้มาจาก) · {places.map((l) => <span key={l} style={{ color: PLACE_COLOR[l], marginRight: 8 }}>■ {LOC_NAME[l]}</span>)}</p>
    </div>
  );
}

/* ── ส.1 วันนี้ (7 ธ.ค. 2569): ส.1 คืนของเหลือโรงงานทุกวัน → ขายได้ = รับเข้า − คืน/ส่งออก
   นับบิล ส.1 ทุกใบของวัน (ลงที่หน้าโรงลูกชิ้นเอง + ที่สร้างจากหน้านี้) ── */
function S1Card({ day, items }) {
  const mv = day.moves.filter((m) => m.to_loc === "s1" || m.from_loc === "s1");
  if (!mv.length) return null;
  const sum = (id, dir) => r2(mv.filter((m) => m.item_id === id && (dir === "in" ? m.to_loc : m.from_loc) === "s1").reduce((t, m) => t + A(m.qty), 0));
  const rows = items.map((i) => ({ i, inn: sum(i.id, "in"), out: sum(i.id, "out") })).filter((r) => r.inn || r.out);
  return (
    <div className="card">
      <h2>ส.1 วันนี้</h2>
      <table className="grid"><thead><tr><th>สินค้า</th><th>รับเข้า</th><th>คืน/ส่งออก</th><th>ขายได้</th></tr></thead>
        <tbody>{rows.map(({ i, inn, out }) => <tr key={i.id}><td className="nw">{i.name}<span className="muted small"> {i.unit}</span></td>
          <td className="r">{inn ? fmt(inn) : ""}</td><td className="r">{out ? fmt(out) : ""}</td><td className={"r b " + (inn - out < 0 ? "red" : "")}>{fmt(r2(inn - out))}</td></tr>)}</tbody></table>
      <p className="small muted">ขายได้ = รับเข้า − คืน/ส่งออก (ส.1 คืนของเหลือโรงงานทุกวัน — ถ้ายังไม่ได้ลงคืน ยอดขายจะสูงเกินจริง)</p>
    </div>
  );
}

/* ── เมนูย้ายของ ── */
function MovesTab({ day, ent, reload, setMsg }) {
  const [from, setFrom] = useState("factory"), [to, setTo] = useState(SHOPS[ent]?.loc || "gbs");
  useEffect(() => { setTo(SHOPS[ent]?.loc || "gbs"); }, [ent]); // 7 ธ.ค. 2569: ช่อง "ไป" เริ่มที่ร้านที่เปิดอยู่
  const [qty, setQty] = useState({}), [amt, setAmt] = useState(""), [note, setNote] = useState(""), [busy, setBusy] = useState(false);
  const [editG, setEditG] = useState(null);   // แถวที่กำลังแก้ (4 ธ.ค. 2569) — บันทึก = ลงใหม่ก่อน แล้วลบของเดิม
  /* ล็อกเมื่อปิดยอดแล้ว (4 ธ.ค. 2569 บอสหนึ่ง "แก้เลย"): รายการที่แตะซัน/เกดที่ปิดยอดวันนี้แล้ว บันทึก/แก้/ลบไม่ได้
     เพราะยอดขาย/เงินขาดเกินลงบัญชีไปแล้ว — ต้อง "ปลดล็อก" ที่เมนูขายก่อน */
  const closedLocs = (...locs) => Object.entries(SHOPS).filter(([e, sh]) => locs.includes(sh.loc) && day.cash.some((c) => c.entity === e && c.is_closed)).map(([, sh]) => sh.name);
  const lockMsg = (names) => `${names.join(" และ ")}ปิดยอดวันนี้แล้ว — ไปที่เมนูขาย กด "ปลดล็อก" ก่อน แล้วปิดยอดใหม่หลังแก้เสร็จ`;
  const gLocked = (g) => closedLocs(g.m.from_loc, g.m.to_loc);
  // 8 ธ.ค. 2569: ไม้ปิ้งทุกตัว (หน่วย "ไม้") อยู่ในเมนูนี้เสมอ แม้ย้ายไปหมวดซื้อของ (เช่น โคขุนย่าง → หมวดค่าแคปหมู ถั่ว ขนม ของหวาน โคขุนย่าง)
  // 16 ธ.ค. 2569 (บอสหนึ่ง "แก้เลย"): + น้ำดื่ม (ขายให้ลูกค้าที่ซัน/เกด) — ย้ายได้เฉพาะ คลังกลาง ↔ ซัน/เกด
  const MAIN_EXTRA = ["น้ำดื่ม"];
  const isExtra = (i) => MAIN_EXTRA.includes(i.name) && !(i.unit === "ไม้" || ["ลูกชิ้นปิ้ง", "ลูกชิ้นแพ็ค", "น้ำจิ้ม"].includes(i.category));
  const items = day.items.filter((i) => i.is_active && (i.unit === "ไม้" || ["ลูกชิ้นปิ้ง", "ลูกชิ้นแพ็ค", "น้ำจิ้ม"].includes(i.category) || isExtra(i)));
  const isNew = from === "new";
  useEffect(() => { if ((to === "use" && from !== "ns") || sameShop(from, to)) setTo("factory"); }, [from]);
  const s1Mode = from === "s1" || to === "s1";
  const mainMode = from === "main" || to === "main", facMode = from === "factory" || to === "factory" || isNew;
  // ส.1 = ลูกชิ้นแพ็ค/น้ำจิ้ม · คลังกลาง = ของซื้อมาเท่านั้น · โรงงาน/เข้าใหม่ = ของที่โรงงานผลิต (โคขุนย่างเบิกจากคลังกลาง)
  const extraOk = mainMode && ["gbs", "gbk"].includes(from === "main" ? to : from);   // น้ำดื่ม: คลังกลาง ↔ ซัน/เกด เท่านั้น
  const formItems = (s1Mode ? items.filter((i) => i.ft_product_id) : mainMode ? items.filter((i) => !i.is_produced) : facMode ? items.filter((i) => i.is_produced) : items)
    .filter((i) => !isExtra(i) || extraOk);
  const sameDay = !editG && !isNew && from !== to && day.moves.some((m) => m.from_loc === from && m.to_loc === to);
  const save = async () => {
    const lk = closedLocs(from, to, ...(editG ? [editG.m.from_loc, editG.m.to_loc] : []));
    if (lk.length) return setMsg(lockMsg([...new Set(lk)]));
    setBusy(true);
    try {
      const ft = await recordMoves(day, formItems, from, to, qty, note, amt);
      if (editG) {   // ลงใหม่สำเร็จแล้ว → ลบรายการเดิม (ถ้าลบไม่ได้ แจ้งให้ลบเอง กันยอดซ้ำ)
        try { await removeGroup(editG); }
        catch (e) { setEditG(null); setQty({}); setAmt(""); setNote(""); await reload(); setMsg(`ลงรายการใหม่แล้ว แต่ลบรายการเดิม (${timeTH(editG.m.created_at)}) ไม่ได้: ${e.message} — กรุณากดลบแถวเดิมเอง`); setBusy(false); return; }
        setEditG(null); setQty({}); setAmt(""); setNote(""); await reload();
        setMsg("แก้รายการแล้ว"); setBusy(false); return;
      }
      setQty({}); setAmt(""); setNote("");
      setMsg(ft ? "บันทึกแล้ว · ลูกชิ้นแพ็ค/น้ำจิ้ม ขึ้นเป็นบิลที่หน้าโรงลูกชิ้นด้วย" : "บันทึกการย้ายแล้ว"); await reload();
    } catch (e) { setMsg("บันทึกไม่ได้: " + e.message); }
    setBusy(false);
  };
  const del = async (g) => {
    const bills = [...new Map(g.bills.map((b) => [b.id, b])).values()];
    const fromFt = bills.some((b) => !String(b.legacy_id || "").startsWith("gb"));
    if (editG && editG.k === g.k) return setMsg("แถวนี้กำลังแก้อยู่ — กดยกเลิกการแก้ก่อน");
    if (gLocked(g).length) return setMsg(lockMsg(gLocked(g)));
    if (!confirm(g.adj ? `ลบการปรับยอดนับนี้? สต๊อกโรงงานจะกลับไปเป็นยอดก่อนปรับ\n${g.notes.join("\n")}` : bills.length ? `ลบรายการย้ายนี้? บิลที่หน้าโรงลูกชิ้น${fromFt ? " (ลงจากหน้าโรงลูกชิ้น)" : ""} จะถูกยกเลิกด้วย` : "ลบรายการย้ายนี้?")) return;
    try { await removeGroup(g); if (g.adj) await dropCount(g); await reload(); if (g.adj) setMsg("ลบการปรับยอดนับแล้ว"); } catch (e) { setMsg(e.message); }
  };
  // ลบแถวปรับยอดนับ = ยกเลิกการนับของวันนั้น → ลบยอดนับที่จำไว้ และย้ายแถวหักคู่ (ไม้กรอกย้อนหลัง) ไปวันนับถัดไป ถ้าไม่มีก็ลบ
  async function dropCount(g) {
    for (const id of Object.keys(g.q)) {
      if (day.moves.some((m) => m.source === "gb-count" && String(m.item_id) === id && !g.ids.includes(m.id))) continue;   // วันนี้ยังมีการนับอีกครั้ง
      const next = chk(await supabase.from("inv_counts").select("count_date").eq("kind", "spot").eq("location", "factory").eq("item_id", id).gt("count_date", day.date).order("count_date").limit(1))[0];
      const offs = () => supabase.from("inv_moves");
      chk(next ? await offs().update({ move_date: next.count_date }).eq("source", "ft-skewer-adj").eq("item_id", id).eq("move_date", day.date)
        : await offs().delete().eq("source", "ft-skewer-adj").eq("item_id", id).eq("move_date", day.date));
      chk(await supabase.from("inv_counts").delete().eq("count_date", day.date).eq("location", "factory").eq("kind", "spot").eq("item_id", id));
    }
  }
  async function removeGroup(g, reason = "ลบจากหน้าลูกชิ้นปิ้ง") {
    const bills = [...new Map(g.bills.map((b) => [b.id, b])).values()];
    if (g.ids.length) chk(await supabase.from("inv_moves").delete().in("id", g.ids));
    for (const b of bills) {
      const key = b.legacy_id || b.id;
      const { error } = await supabase.rpc("ft_save_record", { r: { id: key, action: "cancelSale", confirm: key, reason } });
      if (error) throw error;
    }
  }
  const startEdit = (g) => {
    if (gLocked(g).length) return setMsg(lockMsg(gLocked(g)));
    setFrom(g.m.from_loc || "new");
    setTo(g.m.kind === "use" ? "use" : g.m.to_loc || "factory");
    setQty(Object.fromEntries(Object.entries(g.q).map(([k, v]) => [k, String(Math.abs(v))])));
    setNote(g.m.note || "");
    const a = r2(day.moves.filter((m) => g.ids.includes(m.id)).reduce((t, m) => t + A(m.amount), 0));
    setAmt(a ? String(a) : "");
    setEditG(g); setMsg("");
    try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch { window.scrollTo(0, 0); }
  };
  const cancelEdit = () => { setEditG(null); setQty({}); setAmt(""); setNote(""); };
  // รวมรายการที่บันทึกพร้อมกันเป็นแถวเดียว
  const groups = [];
  // 10 ธ.ค. 2569: แสดงเฉพาะรายการที่มีสินค้าลูกชิ้นปิ้ง (ซ่อนของคลังกลาง → ร้านก๋วยเตี๋ยว เช่น โค้ก เบียร์)
  const gbIds = new Set(items.map((i) => String(i.id)));
  for (const m of day.moves.filter((m) => gbIds.has(String(m.item_id)) && (m.source === "gb-move" || MOVE_LOCS.includes(m.from_loc) || MOVE_LOCS.includes(m.to_loc)))) {
    const adj = m.source === "gb-count";   // 24 ธ.ค. 2569: แถวที่มาจากปุ่ม "บันทึกยอดนับ และปรับสต๊อก"
    const off = m.source === "ft-skewer-adj";   // กรอก "ได้กี่ไม้" ของบิลเก่าหลังนับสต๊อกแล้ว → แถวหักคู่กัน (ดูอย่างเดียว แก้ที่บิลเสียบไม้)
    const k = m.created_at.slice(0, 19) + m.from_loc + m.to_loc + (adj ? "adj" : off ? "off" : "");
    let g = groups.find((x) => x.k === k);
    if (!g) groups.push(g = { k, m, ids: [], bills: [], q: {}, ft: false, adj, off, notes: [] });
    if (adj || off) g.notes.push(`${(items.find((i) => i.id === m.item_id)?.name || "").replace("ลูกชิ้น", "")} ${m.note || ""}`.trim());
    if (m.ftBills) { g.bills.push(...m.ftBills); if (m.source === "ft") g.ft = true; } else g.ids.push(m.id);
    g.q[m.item_id] = r2((g.q[m.item_id] || 0) + A(m.qty));
  }
  const tot = (loc, dir) => Object.fromEntries(items.map((i) => [i.id, r2(day.moves.filter((m) => m.item_id === i.id && (dir === "in" ? m.to_loc : m.from_loc) === loc).reduce((t, m) => t + A(m.qty), 0))]));
  return (
    <>
      <div className="card">
        <h2>{editG ? `กำลังแก้รายการ ${timeTH(editG.m.created_at)} ${editG.m.from_loc ? LOC_NAME[editG.m.from_loc] : "เข้าใหม่"} → ${editG.m.kind === "use" ? "ใช้เอง" : LOC_NAME[editG.m.to_loc] || "-"}` : "บันทึกการย้ายของ"}</h2>
        <div className="row">
          <label>จาก<select value={from} onChange={(e) => setFrom(e.target.value)}>
            {MOVE_LOCS.map((l) => <option key={l} value={l}>{LOC_NAME[l]}</option>)}
            <option value="new">เข้าใหม่ (ผลิต/ซื้อเข้า)</option></select></label>
          <span className="arrow">→</span>
          <label>ไป<select value={to} onChange={(e) => setTo(e.target.value)}>
            {MOVE_LOCS.filter((l) => !sameShop(from, l)).map((l) => <option key={l} value={l}>{LOC_NAME[l]}</option>)}
            {from === "ns" && <option value="use">ร้านก๋วยเตี๋ยวใช้เอง</option>}</select></label>
        </div>
        {sameDay && <p className="warn">วันนี้มีรายการ {LOC_NAME[from]} → {LOC_NAME[to]} แล้ว ถ้าเป็นรอบใหม่บันทึกต่อได้เลย (ระวังลงซ้ำ)</p>}
        <table className="grid mvq"><tbody>
          {formItems.map((i) => (
            <tr key={i.id}><td>{i.name}</td><td className="r"><Num value={qty[i.id] ?? ""} onChange={(v) => setQty({ ...qty, [i.id]: v })} w="6em" /></td><td className="muted">{i.unit}</td></tr>
          ))}
        </tbody></table>
        {isNew && <label>ค่าของ (ถ้าซื้อเข้า · ร้านก๋วยเตี๋ยวจ่าย)<Num value={amt} onChange={setAmt} ph="บาท" /></label>}
        <label>หมายเหตุ<input value={note} onChange={(e) => setNote(e.target.value)} /></label>
        {editG ? <div className="row"><button disabled={busy} onClick={save}>{busy ? "กำลังบันทึก…" : "บันทึกการแก้"}</button>
            <button className="ghost" disabled={busy} onClick={cancelEdit}>ยกเลิกการแก้</button></div>
          : <button disabled={busy} onClick={save}>บันทึก</button>}
        <p className="muted small">ลูกชิ้นแพ็ค/น้ำจิ้ม ที่เบิกหรือคืนโรงงาน = ขึ้นเป็นบิลที่หน้าโรงลูกชิ้นให้เอง (ราคา 0) · บิลซัน/เกดที่ลงจากหน้าโรงลูกชิ้นก็ขึ้นที่นี่ (ป้าย "หน้าโรงลูกชิ้น") ลงที่เดียวพอ · ไม้ปิ้งที่โรงงานได้จากช่อง "ได้กี่ไม้" ของบิลเสียบลูกชิ้นปิ้งที่หน้าโรงลูกชิ้น</p>
        {day.ftUnmapped.length > 0 && <p className="warn">บิลโรงลูกชิ้นของซัน/เกดวันนี้มีสินค้าที่ไม่มีในลูกชิ้นปิ้ง (เช่น เนื้อเอ็น) ไม่ได้นับในหน้านี้</p>}
      </div>
      <StickFlow day={day} />
      <S1Card day={day} items={items.filter((i) => i.ft_product_id)} />
      <div className="card">
        <h2>รายการวันนี้</h2>
        {!groups.length && <p className="muted">ยังไม่มี</p>}
        <div className="scroll"><table className="grid"><thead><tr><th>เวลา</th><th>จาก → ไป</th>{items.map((i) => <th key={i.id}>{i.name}</th>)}<th>คนลง</th><th></th></tr></thead>
          <tbody>{groups.map((g) => g.adj || g.off ? (
            <tr key={g.k} className="adj"><td>{timeTH(g.m.created_at)}</td><td className="nw">โรงงาน <span className="tag">{g.off ? "นับไปแล้ว" : "ปรับยอดนับ"}</span> {g.adj && <button className="link" disabled={busy} onClick={() => del(g)}>ลบ</button>}
                {g.notes.map((n, x) => <div key={x} className="muted small">{n}</div>)}</td>
              {items.map((i) => <td key={i.id} className="r">{g.q[i.id] ? (g.m.to_loc === "factory" ? "+" : "−") + fmt(g.q[i.id]) : ""}</td>)}
              <td className="muted">{day.who[g.m.created_by] || ""}</td><td></td></tr>
          ) : (
            <tr key={g.k}><td>{timeTH(g.m.created_at)}</td><td className="nw">{g.m.from_loc ? LOC_NAME[g.m.from_loc] : "เข้าใหม่"} → {g.m.kind === "use" ? "ใช้เอง" : LOC_NAME[g.m.to_loc] || "-"}{g.ft && <span className="tag">หน้าโรงลูกชิ้น</span>}{g.m.kind === "produce" && g.m.ft_sale_id && <span className="tag">เสียบไม้</span>}</td>
              {items.map((i) => <td key={i.id} className="r">{g.q[i.id] ? fmt(g.q[i.id]) : ""}</td>)}
              <td className="muted">{day.who[g.m.created_by] || ""}</td><td className="nw">{gLocked(g).length ? <span className="tag" title={lockMsg(gLocked(g))} onClick={() => setMsg(lockMsg(gLocked(g)))}>ปิดยอดแล้ว</span>
                : <><button className="link" disabled={busy} onClick={() => startEdit(g)}>แก้</button> <button className="link" disabled={busy} onClick={() => del(g)}>ลบ</button></>}</td></tr>
          ))}</tbody></table></div>
      </div>
      <div className="card">
        <h2>ยอดรวมวันนี้</h2>
        <div className="scroll"><table className="grid"><thead><tr><th></th>{items.map((i) => <th key={i.id}>{i.name}</th>)}</tr></thead>
          <tbody>{MOVE_LOCS.flatMap((l) => [["in", "รับเข้า"], ["out", "ส่งออก"]].map(([d, lab]) => {
            const t = tot(l, d);
            return <tr key={l + d}><td className="nw">{LOC_NAME[l]} {lab}</td>{items.map((i) => <td key={i.id} className="r">{t[i.id] ? fmt(t[i.id]) : ""}</td>)}</tr>;
          }))}</tbody></table></div>
      </div>
      <FactoryStock items={items.filter((i) => i.unit === "ไม้" && i.is_produced)} date={day.date} rev={day} reload={reload} setMsg={setMsg} />
    </>
  );
}

/* สต๊อกไม้ปิ้งที่โรงงาน (ยกยอดข้ามวัน) + นับจริงแล้วปรับยอด */
function FactoryStock({ items, date, rev, reload, setMsg }) {
  const [stock, setStock] = useState(null), [cnt, setCnt] = useState({});
  const load = useCallback(async () => {
    const ids = items.map((i) => i.id);
    if (!ids.length) return setStock({});
    const rows = await fetchAll("inv_moves", "id,item_id,qty,from_loc,to_loc,ft_sales(is_voided)", (q) => q.in("item_id", ids).lte("move_date", date).or("from_loc.eq.factory,to_loc.eq.factory"));
    const s = Object.fromEntries(ids.map((i) => [i, 0]));
    for (const m of rows) if (!m.ft_sales?.is_voided) s[m.item_id] = r2(s[m.item_id] + (m.to_loc === "factory" ? 1 : -1) * A(m.qty));
    setStock(s);
  }, [items.map((i) => i.id).join(), date]);
  useEffect(() => { load().catch((e) => setMsg(e.message)); }, [load, rev]);   // rev = ข้อมูลวันโหลดใหม่ (หลังลบ/แก้แถว) → ยอดในระบบเปลี่ยนตามทันที
  const adjust = async () => {
    const rows = items.filter((i) => cnt[i.id] !== undefined && cnt[i.id] !== "" && r2(A(cnt[i.id]) - stock[i.id]) !== 0)
      .map((i) => { const d = r2(A(cnt[i.id]) - stock[i.id]); return { move_date: date, item_id: i.id, kind: "adjust", qty: Math.abs(d), from_loc: d < 0 ? "factory" : null, to_loc: d > 0 ? "factory" : null, source: "gb-count", note: `นับจริง ${A(cnt[i.id])} (ระบบ ${stock[i.id]})` }; });
    const counts = items.filter((i) => cnt[i.id] !== undefined && cnt[i.id] !== "").map((i) => ({ count_date: date, location: "factory", item_id: i.id, qty: A(cnt[i.id]), kind: "spot" }));
    if (!counts.length) return setMsg("ยังไม่ได้ใส่ยอดนับ");
    try {
      chk(await supabase.from("inv_counts").upsert(counts, { onConflict: "count_date,location,item_id,kind" }));
      if (rows.length) chk(await supabase.from("inv_moves").insert(rows));
      setCnt({}); setMsg("ปรับสต๊อกตามที่นับแล้ว"); await reload(); await load();
    } catch (e) { setMsg(e.message); }
  };
  return (
    <div className="card">
      <h2>สต๊อกไม้ปิ้งที่โรงงาน (ถึงสิ้นวันนี้)</h2>
      <table className="grid"><thead><tr><th></th><th>ในระบบ</th><th>นับจริง</th><th>ส่วนต่าง</th></tr></thead><tbody>
        {items.map((i) => { const s = stock?.[i.id]; const has = cnt[i.id] !== undefined && cnt[i.id] !== "";
          return <tr key={i.id}><td>{i.name}</td><td className="r">{s == null ? "…" : fmt(s)}</td>
            <td className="r"><Num value={cnt[i.id] ?? ""} onChange={(v) => setCnt({ ...cnt, [i.id]: v })} w="6em" /></td>
            <td className={"r " + (has && A(cnt[i.id]) - s < 0 ? "red" : "")}>{has && s != null ? fmt(r2(A(cnt[i.id]) - s)) : ""}</td></tr>; })}
      </tbody></table>
      <button onClick={adjust}>บันทึกยอดนับ และปรับสต๊อก</button>
    </div>
  );
}

/* ── เมนูขาย (นับของ + รับเงิน + ปิดลิ้นชัก) ── */
function SellTab({ day, ent, reload, setMsg }) {
  const loc = SHOPS[ent].loc;
  const [left, setLeft] = useState({}), [dest, setDest] = useState({});
  const saleRow = (ch) => day.sales.find((s) => s.entity === ent && s.channel === ch);
  const cc = day.cash.find((c) => c.entity === ent);
  const [tr, setTr] = useState(""), [open, setOpen] = useState(""), [counted, setCounted] = useState(""), [busy, setBusy] = useState(false);
  // ยอดโอนคิดจากยอดธนาคาร (18 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 20:59): ตั้งต้น · ปิดร้าน · อื่นๆ ± · หมายเหตุ · ถอนออก
  // 19 ธ.ค. 2569: pays = โอนจริงต่อร้านค้า · items = รายการธนาคารอื่นๆ (แทนช่องอื่นๆ เดิม)
  const [bk, setBk] = useState({ open: "", close: "", out: "", outTo: "", pays: {}, items: [] });
  /* บัญชีส่วนตัว (20 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" · DB 55): ถอนออกแล้วเงินไปไหน (ว่าง = เงินสดเข้ากองกลาง) · ไม่กระทบใบบัญชีร้าน */
  const [pbanks, setPbanks] = useState([]);
  useEffect(() => { supabase.from("personal_banks").select("id,name,is_active,sort").order("sort").then(({ data }) => setPbanks(data || [])); }, []);
  const [bpOpen, setBpOpen] = useState({});   // แถวโอนจ่ายที่กางดูรายการ (19 ธ.ค. 2569)
  const bkSaved = () => ({ open: cc && cc.bank_open != null ? String(A(cc.bank_open)) : "", close: cc && cc.bank_close != null ? String(A(cc.bank_close)) : "",
    out: cc && A(cc.bank_out) ? String(A(cc.bank_out)) : "", outTo: (cc && cc.bank_out_to) || "",
    pays: Object.fromEntries(Object.entries((cc && cc.bank_pays) || {}).map(([k, v]) => [k, String(v)])),
    items: ((cc && cc.bank_items) || []).map((x) => ({ t: x.t || "other", amt: String(x.amt ?? ""), note: x.note || "" })) });
  // 7 ธ.ค. 2569: ตัวเลขที่พิมพ์ค้าง (ยังไม่ปิดยอด) จำไว้ในเครื่องแยกตามร้าน+วัน — สลับเมนู/ร้าน/วัน/รีเฟรช ไม่หาย · ปิดยอดแล้ว = ใช้ค่าที่บันทึกจริงและล้างที่จำไว้
  const dkey = `gb-sell-draft:${ent}:${day.date}`;
  const [draftFor, setDraftFor] = useState(null); // ค่าในช่องตอนนี้เป็นของร้าน+วันไหน (กันเขียนค่าร้านเก่าทับร้านใหม่ตอนสลับ)
  const closedNow = !!cc?.is_closed;
  useEffect(() => {
    let d = null;
    try { if (closedNow) localStorage.removeItem(dkey); else d = JSON.parse(localStorage.getItem(dkey) || "null"); } catch { d = null; }
    setTr(d && d.tr != null ? d.tr : saleRow("transfer") ? String(A(saleRow("transfer").amount)) : "");
    setOpen(d && d.open != null ? d.open : cc ? String(A(cc.opening_cash)) : "");
    setCounted(d && d.counted != null ? d.counted : cc && cc.counted_cash != null ? String(A(cc.counted_cash)) : "");
    setBk(d && d.bk ? { pays: {}, items: [], ...d.bk } : bkSaved());
    if (draftFor !== dkey) { setLeft((d && d.left) || {}); setDest((d && d.dest) || {}); setDraftFor(dkey); } // โหลดใหม่หลังย้ายของ ยอดเหลือที่พิมพ์ค้างไม่หาย
  }, [day, ent]);
  useEffect(() => {
    if (draftFor !== dkey || closedNow) return;
    try {
      const empty = !Object.keys(left).length && !Object.keys(dest).length;
      const savedTr = saleRow("transfer") ? String(A(saleRow("transfer").amount)) : "", savedOpen = cc ? String(A(cc.opening_cash)) : "",
        savedCnt = cc && cc.counted_cash != null ? String(A(cc.counted_cash)) : "";
      if (empty && tr === savedTr && open === savedOpen && counted === savedCnt && JSON.stringify(bk) === JSON.stringify(bkSaved())) localStorage.removeItem(dkey);
      else localStorage.setItem(dkey, JSON.stringify({ left, dest, tr, open, counted, bk, at: Date.now() }));
    } catch { /* เครื่องไม่ให้จำ ก็ทำงานต่อได้ */ }
  }, [left, dest, tr, open, counted, bk, draftFor, closedNow]);
  const sell = computeSell(day, ent, left);
  // ยอดโอน = ยอดปิด − ยอดตั้งต้น − เงินเข้าอื่นๆ + เงินออก (ถอนออก · จ่ายโอนที่หน้าคลังกลาง · เบิกค่าแรงโอน)
  const pb = (day.prevBank || {})[ent] || null;
  const bkStart = bk.open !== "" ? A(bk.open) : pb ? pb.v : null;
  const bkGap = bk.open === "" && pb && pb.when < addDays(day.date, -1) ? pb.when : null;
  const bkAdv = r2((day.adv || []).filter((a) => a.entity === ent && !a.is_offset && a.payment_method === "transfer").reduce((t, a) => t + A(a.amount), 0));
  const bkOut = A(bk.out);
  const bkBills = groupBankBills(whRows(day, ent));
  const bkAdj = bankAdj(bkBills, bk.pays || {}, bk.items || []);
  const bkExtra = (day.bankExtra || {})[ent] || [];   // คชจ.คงที่โอน/จ่าย VAT จากหน้าคลังกลาง
  const bankTr = bkStart !== null && bk.close !== "" ? r2(A(bk.close) - bkStart - bkAdj.inflow + bkOut + bkAdj.outflow + bkAdv + sumExtras(bkExtra)) : null;
  const bankAuto = SHOPS[ent].bank && bankTr !== null && bankTr >= 0;
  const trAmt = SHOPS[ent].bank ? (bankAuto && !closedNow ? bankTr : A(tr)) : hasTr(ent) ? A(tr) : 0;
  const bkStale = closedNow && bankAuto && r2(trAmt - bankTr) !== 0;
  const cashSales = r2(sell.total - trAmt);
  const whOut = whCash(day, ent); // จ่ายจากลิ้นชักที่หน้าซื้อของ
  const wg = wageDay(day, ent); // ค่าแรงจ่ายสด + จ่ายที่ฝาก ออกจากลิ้นชัก
  const drawerOut = r2(day.purchases.filter((p) => p.entity === ent && p.payment_method_override === "cash").reduce((t, p) => t + A(p.amount), 0) + whOut + wg.drawer);
  const expected = r2(A(open) + cashSales - drawerOut);
  const variance = counted === "" ? null : r2(A(counted) - expected);
  const neg = sell.rows.some((r) => r.sold < 0);

  const close = async () => {
    if (counted === "") return setMsg("ใส่เงินสดที่นับได้ก่อนปิดยอด");
    if (neg && !confirm("มีสินค้าที่ขายได้ติดลบ (ของเหลือมากกว่าที่รับมา) ยังจะปิดยอดไหม?")) return;
    setBusy(true);
    try {
      // 7 ธ.ค. 2569: แถวที่เลือก "ส่งไป" ค้างไว้แต่ยังไม่ได้กดปุ่มย้าย → ย้ายให้ก่อนปิดยอด (ไม่งั้นของเหลือยกไปเป็นต้นงวดพรุ่งนี้)
      const moved = new Set();
      if (toMove.length) {
        try { (await doMoveLeft()).forEach((id) => moved.add(String(id))); }
        catch (e) { setMsg("ย้ายของที่เหลือไม่ได้ ยังไม่ปิดยอด: " + e.message); setBusy(false); return; }
      }
      chk(await supabase.from("inv_counts").delete().eq("count_date", day.date).eq("location", loc).eq("kind", "close"));
      // 9 ธ.ค. 2569: บันทึกทุกแถว ช่องว่าง = 0 (เดิมข้ามช่องว่าง → ต้นงวดพรุ่งนี้ไปหยิบยอดนับเก่า เช่น โคขุนย่าง เกด 7 ธ.ค.)
      const counts = sell.rows.map((r) => ({ count_date: day.date, location: loc, item_id: r.s.item_id, qty: moved.has(String(r.s.item_id)) ? 0 : r.left, kind: "close" }));
      if (counts.length) chk(await supabase.from("inv_counts").insert(counts));
      chk(await supabase.from("daily_sales").delete().eq("entity", ent).eq("sale_date", day.date));
      const sales = [{ entity: ent, sale_date: day.date, channel: "cash", amount: cashSales }];
      if (trAmt) sales.push({ entity: ent, sale_date: day.date, channel: "transfer", amount: trAmt });
      chk(await supabase.from("daily_sales").insert(sales));
      chk(await supabase.from("cash_counts").upsert({ entity: ent, count_date: day.date, opening_cash: A(open), counted_cash: A(counted), expected_cash: expected, variance, is_closed: true,
        bank_open: bk.open !== "" ? A(bk.open) : null, bank_close: bk.close !== "" ? A(bk.close) : null, bank_out: bkOut, bank_out_to: bkOut ? bk.outTo || null : null,
        bank_pays: Object.fromEntries(Object.entries(bk.pays || {}).filter(([, v]) => v !== "").map(([k, v]) => [k, A(v)])),
        bank_items: (bk.items || []).map((x) => ({ t: x.t, amt: A(x.amt), note: x.note || "" })), bank_other: 0, bank_other_note: null }, { onConflict: "entity,count_date" }));
      const fresh = await loadDay(day.date);
      await postDay(fresh, ent);
      setMsg(`ปิดยอด ${SHOPS[ent].name} แล้ว`); await reload();
    } catch (e) { setMsg("ปิดยอดไม่ได้: " + e.message); }
    setBusy(false);
  };
  const reopen = async () => {
    if (!confirm("ปลดล็อกวันนี้? ใบบัญชีขาย/เงินขาดเกินของวันนี้จะถูกลบ จนกว่าจะแตะช่อง \"เงินสดที่นับได้\" แล้วออกจากช่อง (ปิดยอดอีกครั้ง)")) return;
    try {
      chk(await supabase.from("cash_counts").update({ is_closed: false }).eq("entity", ent).eq("count_date", day.date));
      const fresh = await loadDay(day.date); await postDay(fresh, ent); await reload();
    } catch (e) { setMsg(e.message); }
  };
  // ปุ่ม "ย้ายของที่เหลือ": ของที่เหลือแต่ละแถวส่งไปตามที่เลือก แล้วช่องเหลือกลับเป็น 0
  const DEST = [["", "เก็บไว้ที่ร้าน"], [ent === "GBS" ? "gbk" : "gbs", ent === "GBS" ? "เกด" : "ซัน"], ["factory", "โรงงาน"], ["main", "คลังกลาง"], ["ns", "ร้านก๋วยเตี๋ยว"], ["s1", "ส.1"]];
  const toMove = sell.rows.filter((r) => r.left > 0 && dest[r.s.item_id]);
  // ย้ายของตามช่อง "ส่งไป" · คืนรายการ item_id ที่ย้ายสำเร็จ (ย้ายได้บางส่วนแล้วพลาด → throw พร้อมแก้ช่องเหลือแถวที่ย้ายแล้ว)
  const doMoveLeft = async () => {
    const byTo = {};
    for (const r of toMove) (byTo[dest[r.s.item_id]] ||= {})[r.s.item_id] = r.left;
    const done = [];
    let err = null;
    try { for (const [t, q] of Object.entries(byTo)) { await recordMoves(day, day.items, loc, t, q, "ของเหลือตอนปิดร้าน"); done.push(...Object.keys(q)); } }
    catch (e) { err = new Error((done.length ? "ย้ายได้บางส่วน · " : "") + e.message); }
    // แถวที่ย้ายสำเร็จ → ช่องเหลือเป็น 0 (ไม่ให้หักซ้ำ · บันทึกนับเป็น 0 ต้นงวดพรุ่งนี้จะได้เป็น 0)
    if (done.length) {
      const l = { ...left }, d = { ...dest };
      for (const id of done) { l[id] = "0"; delete d[id]; }
      setLeft(l); setDest(d);
    }
    if (err) throw err;
    return done;
  };
  const moveLeft = async () => {
    if (!toMove.length) return setMsg("ยังไม่ได้เลือกว่าของที่เหลือจะส่งไปไหน");
    const txt = [...new Set(toMove.map((r) => dest[r.s.item_id]))].map((t) => `→ ${LOC_NAME[t]}: ` + toMove.filter((r) => dest[r.s.item_id] === t).map((r) => `${r.it.name} ${fmt(r.left)}`).join(", ")).join("\n");
    if (!confirm(`ย้ายของที่เหลือของ${SHOPS[ent].name}\n${txt}`)) return;
    setBusy(true);
    try { await doMoveLeft(); setMsg("ย้ายของที่เหลือแล้ว"); } catch (e) { setMsg("ย้ายไม่ได้: " + e.message); }
    await reload();
    setBusy(false);
  };
  const closed = cc?.is_closed;
  return (
    <>
      <div className="card">
        <h2>นับของ {SHOPS[ent].name} {closed && <span className="tag">ปิดยอดแล้ว</span>}</h2>
        <div className="scroll"><table className="grid"><thead><tr><th>สินค้า</th><th>ต้นงวด</th><th>รับเข้า</th><th>ส่งออก</th><th>เหลือ (นับ)</th>{!closed && <th>ส่งไป</th>}<th>ขายได้</th><th>ราคา</th><th>ยอดเงิน</th></tr></thead>
          <tbody>{sell.rows.map((r) => (
            <tr key={r.s.id} className={r.s.is_active ? "" : "muted"}><td className="nw">{r.it.name}<span className="muted small"> {r.it.unit}</span>{r.s.price == null && <div className="red small">กรุณาตั้งราคาขายสินค้านี้ที่ร้าน{SHOPS[ent].name}ด้วย (แท็บ "สินค้า")</div>}</td>
              <td className="r">{r.open ? fmt(r.open) : ""}</td><td className="r">{r.inn ? fmt(r.inn) : ""}</td><td className="r">{r.out ? fmt(r.out) : ""}</td>
              <td className="r cnt">{closed ? fmt(r.left) : <Num value={r.leftStr} ph="0" w="5em" onChange={(v) => setLeft({ ...left, [r.s.item_id]: v })} />}</td>
              {!closed && <td>{r.left > 0 && <select className="dest" value={dest[r.s.item_id] || ""} onChange={(e) => setDest({ ...dest, [r.s.item_id]: e.target.value })}>
                {DEST.filter(([v]) => (v !== "s1" || r.it.ft_product_id) && (v !== "factory" || r.it.is_produced) && (v !== "main" || !r.it.is_produced)).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>}</td>}
              <td className={"r b " + (r.sold < 0 ? "red" : "")}>{fmt(r.sold)}</td><td className={"r " + (r.s.price == null ? "red" : "")}>{r.s.price == null ? "ยังไม่ตั้ง" : fmt(A(r.s.price))}</td><td className="r">{fmt(r.amount)}</td></tr>
          ))}</tbody>
          <tfoot><tr><td colSpan={closed ? 7 : 8}>รวมยอดขาย</td><td className="r b">{fmt(sell.total)}</td></tr></tfoot></table></div>
        {!closed && toMove.length > 0 && <button disabled={busy} onClick={moveLeft}>ย้ายของที่เหลือ ({toMove.length} รายการ)</button>}
        <p className="muted small">ขายได้ = ต้นงวด + รับเข้า − ส่งออก − เหลือ · ใส่ "เหลือ" แล้วเลือก "ส่งไป" ต่อท้ายแถว → กดปุ่มย้ายของที่เหลือ ระบบลงเมนูย้ายของให้และเปลี่ยนช่องเหลือเป็น 0 เอง · "เก็บไว้ที่ร้าน" = ไม่ย้าย ของที่เหลือยกไปเป็นต้นงวดพรุ่งนี้ · ของอย่างเดียวกันแบ่งไปสองที่ ให้ลงที่เมนูย้ายของ</p>
      </div>
      <div className="card">
        <h2>รับเงิน และปิดลิ้นชัก</h2>
        <table className="grid kv"><tbody>
          <tr><td>ยอดขายรวม</td><td className="r">{fmt(sell.total)}</td></tr>
          {hasTr(ent) && !SHOPS[ent].bank && <tr><td>เงินโอน (เข้า{SHOPS[ent].trName || "บัญชี" + SHOPS[ent].name})</td><td className="r">{closed ? fmt(trAmt) : <Num value={tr} onChange={setTr} ph="0" />}</td></tr>}
        </tbody>
        {/* 20 ธ.ค. 2569 20:18 บอสหนึ่ง "แก้เลย": ยอดธนาคาร (ต้นงวด/ปลายงวด/ถอนออก/อื่นๆ) ย้ายจากการ์ด "ยอดโอนวันนี้" มาไว้ใต้แถวเงินโอนในการ์ดนี้ (เฉพาะร้านที่มีบัญชีธนาคาร = เกด) */}
        {hasTr(ent) && SHOPS[ent].bank && <tbody id="bank-card">
          <tr><td colSpan={2} className="b">เงินโอน (เข้า{SHOPS[ent].trName || "บัญชี" + SHOPS[ent].name}) <span className="muted small">· คิดจากยอดธนาคาร ไม่ได้จดก็เว้นว่าง แล้วพิมพ์เงินโอนเอง</span></td></tr>
            <tr><td>ยอดธนาคารต้นงวด{bk.open === "" && pb && <span className="green small"> · ยกมาจาก {pb.when}</span>}</td><td className="r">{closed ? fmt(bkStart) : <Num value={bk.open} onChange={(v) => setBk({ ...bk, open: v })} ph={pb ? fmt(pb.v) : "วันแรกกรอกเอง"} />}</td></tr>
            <tr><td>ยอดธนาคารปลายงวด <span className="muted small">· ดูแอปธนาคารตอนปิดร้าน</span></td><td className="r">{closed ? fmt(A(bk.close)) : <Num value={bk.close} onChange={(v) => setBk({ ...bk, close: v })} ph="0" />}</td></tr>
            <tr><td>+ ถอนเงินธนาคารออก <span className="muted small">· สิ้นเดือน เข้ากองกลาง/ใช้ส่วนตัว</span></td><td className="r">{closed ? fmt(bkOut) : bk.out !== "" ? <Num value={bk.out} onChange={(v) => setBk({ ...bk, out: v })} ph="0" /> : <a className="link" href={siteLink("wh/?tab=bank", day.date)}>ลงที่แท็บบัญชีธนาคาร</a>}</td></tr>
            {bkOut !== 0 && <tr><td className="muted small">เงินที่ถอนไปที่</td><td className="r">
              <select id="bank-out-to" disabled={closed} value={bk.outTo || ""} onChange={(e) => setBk({ ...bk, outTo: e.target.value })}>
                <option value="">เงินสด (เข้ากองกลาง)</option>
                {pbanks.filter((b) => b.is_active || b.id === bk.outTo).map((b) => <option key={b.id} value={b.id}>บัญชีส่วนตัว · {b.name}</option>)}</select></td></tr>}
            {bkAdj.rows.length > 0 && <tr><td colSpan={2} className="b">โอนจ่ายจากบัญชีนี้วันนี้ <span className="muted small">· ได้ส่วนลด ใส่ยอดที่โอนจริง</span></td></tr>}
            {bkAdj.rows.map((b) => (
              <React.Fragment key={"bp" + b.key}>
              <tr className="bankpay-row"><td><span role="button" className="bp-toggle" aria-expanded={!!bpOpen[b.key]} style={{ cursor: "pointer" }}
                  onClick={() => setBpOpen((o) => ({ ...o, [b.key]: !o[b.key] }))}><span className="muted">{bpOpen[b.key] ? "▾ " : "▸ "}</span>{b.key}{b.n > 1 ? ` (${b.n} รายการ)` : ""}</span> <span className="muted small">ยอดบิล {fmt(b.bill)}</span>
                {b.diff > 0 && <span className="green small"> · ส่วนลด {fmt(b.diff)}</span>}{b.diff < 0 && <span className="red small"> · จ่ายเกิน {fmt(-b.diff)}</span>}</td>
                <td className="r">{closed ? fmt(b.paid) : <Num value={(bk.pays || {})[b.key] ?? ""} onChange={(v) => setBk({ ...bk, pays: { ...(bk.pays || {}), [b.key]: v } })} ph={fmt(b.bill)} />}</td></tr>
              {bpOpen[b.key] && b.list.map((x, j) => (
                <tr key={"bpl" + b.key + j} className="bp-list"><td style={{ paddingLeft: 24 }}>{billLabel(x.title)}{" "}
                  <a className="bp-edit link" href={siteLink(whFindPath(x), day.date)}>แก้</a></td><td className="r">{fmt(x.amt)}</td></tr>
              ))}
              </React.Fragment>
            ))}
            <tr><td colSpan={2} className="b">รายการธนาคารอื่นๆ <span className="muted small">· ดอกเบี้ย · ค่าธรรมเนียม · อื่นๆ</span></td></tr>
            {(bk.items || []).map((it, i) => (
              <tr key={"bi" + i} className="bankitem-row"><td>{closed ? (BANK_ITEM_TYPES.find((x) => x[0] === it.t) || [, ""])[1] : (
                <select value={it.t} onChange={(e) => setBk({ ...bk, items: bk.items.map((x, j) => (j === i ? { ...x, t: e.target.value } : x)) })}>
                  {BANK_ITEM_TYPES.map(([k, lb]) => <option key={k} value={k}>{lb}</option>)}</select>)}
                {closed ? (it.note ? " · " + it.note : "") : <input placeholder="หมายเหตุ" value={it.note} onChange={(e) => setBk({ ...bk, items: bk.items.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)) })} />}
                {!closed && <button className="link" onClick={() => setBk({ ...bk, items: bk.items.filter((_, j) => j !== i) })}>✕</button>}</td>
                <td className="r">{closed ? fmt(A(it.amt)) : <Num value={it.amt} onChange={(v) => setBk({ ...bk, items: bk.items.map((x, j) => (j === i ? { ...x, amt: v } : x)) })} ph="0" />}</td></tr>
            ))}
            {!closed && <tr><td colSpan={2}><button className="link" id="bank-item-add" onClick={() => setBk({ ...bk, items: [...(bk.items || []), { t: "interest", amt: "", note: "" }] })}>+ เพิ่มรายการ</button></td></tr>}
            {bankTr !== null && <>
              {bkAdj.interest !== 0 && <tr><td>− ดอกเบี้ยรับ</td><td className="r">{fmt(bkAdj.interest)}</td></tr>}
              {bkAdj.other !== 0 && <tr><td>{bkAdj.other > 0 ? "− เงินเข้าอื่นๆ" : "+ เงินออกอื่นๆ"}</td><td className="r">{fmt(Math.abs(bkAdj.other))}</td></tr>}
              {bkAdj.fee !== 0 && <tr><td>+ ค่าธรรมเนียมธนาคาร</td><td className="r">{fmt(bkAdj.fee)}</td></tr>}
              {bkAdj.paid !== 0 && <tr><td>+ โอนจ่ายค่าของ (ยอดโอนจริง)</td><td className="r">{fmt(bkAdj.paid)}</td></tr>}
              {bkExtra.map((x, i) => <tr key={"bx" + i} className="bankextra"><td>{x.amt > 0 ? "+ " : "− "}{x.title}</td><td className="r">{fmt(Math.abs(x.amt))}</td></tr>)}
              {bkAdv !== 0 && <tr><td>+ เบิกค่าแรงโอน</td><td className="r">{fmt(bkAdv)}</td></tr>}
            </>}
          <tr className="bk-total"><td className="b">= เงินโอนวันนี้{!closed && !bankAuto && <span className="muted small"> (พิมพ์เอง)</span>}</td><td className={"r b " + (bankTr !== null && bankTr < 0 ? "red" : "")}>{closed || bankAuto ? fmt(trAmt) : <Num value={tr} onChange={setTr} ph="0" />}</td></tr>
          {(bkStart === null || bkGap || (bankTr !== null && bankTr < 0) || bkStale) && <tr className="bk-total"><td colSpan={2}>
            {bkStale && <p className="red small">⚠ เงินโอนที่ลงบัญชีไว้ {fmt(trAmt)} ไม่ตรงกับที่คิดได้ {fmt(bankTr)} — มีรายการเข้า-ออกบัญชีเปลี่ยนหลังล็อก กด "ปลดล็อก" แล้วปิดยอดใหม่</p>}
            {bkStart === null && <p className="red small">ยังไม่มียอดตั้งต้น — วันแรกที่ใช้ ให้กรอก "ยอดธนาคารต้นงวด" (ยอดในบัญชีก่อนเปิดร้านวันนี้) ครั้งเดียว</p>}
            {bkGap && <p className="red small">⚠ ไม่ได้จดยอดธนาคารหลังวันที่ {bkGap} — ยอดโอนวันนี้จะรวมของวันที่ขาดไปด้วย ถ้าไม่ใช่ ให้กรอก "ยอดธนาคารต้นงวด" ของวันนี้เอง</p>}
            {bankTr !== null && bankTr < 0 && <p className="red small">⚠ ยอดติดลบ — ตรวจช่องถอนออก/อื่นๆ (ยังไม่ใช้ยอดนี้ ใช้เงินโอนที่พิมพ์เอง)</p>}
          </td></tr>}
        </tbody>}
        <tbody>
          <tr><td>ขายเงินสด</td><td className="r">{fmt(cashSales)}</td></tr>
          <tr><td>เงินทอนต้นวัน</td><td className="r">{closed ? fmt(A(open)) : <Num value={open} onChange={setOpen} ph="0" />}</td></tr>
          <tr><td>จ่ายจากลิ้นชัก (เมนูรายจ่าย{wg.drawer ? " + ค่าแรง " + fmt(wg.drawer) : ""}{whOut ? " + หน้าซื้อของ " + fmt(whOut) : ""})</td><td className="r">{drawerOut ? "−" + fmt(drawerOut) : "0"}</td></tr>
          <tr><td className="b">เงินสดที่ควรมี</td><td className="r b">{fmt(expected)}</td></tr>
          <tr><td>เงินสดที่นับได้</td><td className="r">{closed ? fmt(A(counted)) : <Num value={counted} onChange={setCounted} onBlur={() => { if (counted !== "" && !busy) close(); }} />}</td></tr>
          {variance != null && <tr><td>{variance < 0 ? "เงินขาด" : variance > 0 ? "เงินเกิน" : "ตรงพอดี"}</td><td className={"r b " + (variance < 0 ? "red" : "green")}>{fmt(variance)}</td></tr>}
        </tbody></table>
        {closed ? <button className="ghost" onClick={reopen}>ปลดล็อก</button>
          : <p className="muted small">{busy ? "กำลังปิดยอด…" : "กรอก \"เงินสดที่นับได้\" แล้วแตะที่อื่น = ปิดยอดและล็อกวันนี้ — นับของเหลือให้เสร็จก่อน · แถวที่เลือก \"ส่งไป\" ไว้ ระบบย้ายให้ตอนปิดยอด"}</p>}
      </div>
    </>
  );
}

/* ── เมนูรายจ่าย ── */
function ExpenseTab({ day, ent, reload, setMsg }) {
  const loc = SHOPS[ent].loc;
  const items = day.expItems.filter((i) => i.entity === ent && !String(i.account_code).startsWith("6010")); // ค่าแรงลงที่การ์ดเช็คชื่อ
  const [draft, setDraft] = useState({}), [busy, setBusy] = useState(false);
  useEffect(() => {
    const d = {};
    for (const i of items) { const p = day.purchases.find((x) => x.entity === ent && x.item_id === i.id); d[i.id] = { amt: p ? String(A(p.amount)) : "", m: p?.payment_method_override === "cash" ? "cash" : "intercompany" }; }
    setDraft(d);
  }, [day, ent]);
  const save = async () => {
    setBusy(true);
    try {
      chk(await supabase.from("daily_purchases").delete().eq("entity", ent).eq("purchase_date", day.date));
      const rows = items.filter((i) => A(draft[i.id]?.amt)).map((i) => ({ entity: ent, purchase_date: day.date, item_id: i.id, amount: A(draft[i.id].amt), amount_manual: true, payment_method_override: draft[i.id].m, vendor_name: "—" }));
      if (rows.length) chk(await supabase.from("daily_purchases").insert(rows));
      await postDay(await loadDay(day.date), ent);
      setMsg("บันทึกรายจ่ายแล้ว"); await reload();
    } catch (e) { setMsg("บันทึกไม่ได้: " + e.message); }
    setBusy(false);
  };
  // ซื้อของขายอื่น
  const goodsItems = day.saleItems.filter((s) => s.entity === ent && s.is_active).map((s) => day.items.find((i) => i.id === s.item_id)).filter((i) => i && !i.is_produced && i.unit !== "ไม้");
  const [g, setG] = useState({ item: "", qty: "", amt: "" });
  const buys = day.moves.filter((m) => m.kind === "purchase" && m.to_loc === loc);
  const addBuy = async () => {
    if (!g.item || !A(g.qty)) return setMsg("เลือกสินค้าและใส่จำนวน");
    try {
      chk(await supabase.from("inv_moves").insert({ move_date: day.date, kind: "purchase", item_id: g.item, qty: A(g.qty), to_loc: loc, amount: A(g.amt) || null, paid_by_entity: "NS", source: "gb-expense" }));
      setG({ item: "", qty: "", amt: "" }); await postDay(await loadDay(day.date), ent); await reload();
    } catch (e) { setMsg(e.message); }
  };
  const delBuy = async (id) => { if (!confirm("ลบรายการซื้อนี้?")) return; try { chk(await supabase.from("inv_moves").delete().eq("id", id)); await postDay(await loadDay(day.date), ent); await reload(); } catch (e) { setMsg(e.message); } };
  const varCost = computeSell(day, ent).varCost;
  return (
    <>
      <div className="card">
        <h2>รายจ่าย {SHOPS[ent].name}</h2>
        <table className="grid"><thead><tr><th>รายการ</th><th>บาท</th><th>จ่ายจาก</th></tr></thead><tbody>
          {items.map((i) => (
            <tr key={i.id}><td>{i.name}</td><td className="r"><Num value={draft[i.id]?.amt ?? ""} onChange={(v) => setDraft({ ...draft, [i.id]: { ...draft[i.id], amt: v } })} w="6em" /></td>
              <td><select value={draft[i.id]?.m || "intercompany"} onChange={(e) => setDraft({ ...draft, [i.id]: { ...draft[i.id], m: e.target.value } })}>
                <option value="intercompany">กองกลาง/ร้านก๋วยเตี๋ยว</option><option value="cash">เงินในลิ้นชัก</option></select></td></tr>
          ))}
          <tr className="muted"><td>ค่าผันแปร น้ำจิ้ม ไม้เสียบ ถุงใส่ของ (อัตโนมัติ)</td><td className="r">{fmt(varCost, 2)}</td><td className="small">คิดจากไม้ที่ขายได้ ลงตอนปิดยอด</td></tr>
        </tbody></table>
        <p className="muted small">ค่าเช่า (รวมน้ำไฟ) ให้ลงครั้งเดียวที่วันสิ้นเดือน · "จ่ายจากลิ้นชัก" จะหักจากเงินสดที่ควรมีในเมนูขาย</p>
        <button disabled={busy} onClick={save}>บันทึกรายจ่าย</button>
      </div>
      <WageCard day={day} ent={ent} reload={reload} setMsg={setMsg} />
      <WhCard day={day} ent={ent} />
      <div className="card">
        <h2>ซื้อของขายอื่น (ร้านก๋วยเตี๋ยวจ่าย)</h2>
        {!goodsItems.length && <p className="muted small">ยังไม่มีสินค้าซื้อมาขายต่อ เพิ่มได้ที่เมนูสินค้า</p>}
        <div className="row">
          <select value={g.item} onChange={(e) => setG({ ...g, item: e.target.value })}><option value="">เลือกสินค้า</option>{goodsItems.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
          <Num value={g.qty} onChange={(v) => setG({ ...g, qty: v })} ph="จำนวน" w="5em" />
          <Num value={g.amt} onChange={(v) => setG({ ...g, amt: v })} ph="บาท" w="6em" />
          <button onClick={addBuy}>เพิ่ม</button>
        </div>
        <table className="grid"><tbody>{buys.map((m) => { const it = day.items.find((i) => i.id === m.item_id) || {};
          return <tr key={m.id}><td>{it.name}</td><td className="r">{fmt(A(m.qty))} {it.unit}</td><td className="r">{fmt(A(m.amount))} บาท</td><td><button className="link" onClick={() => delBuy(m.id)}>ลบ</button></td></tr>; })}</tbody></table>
        <p className="muted small">จำนวนที่ซื้อจะขึ้นเป็น "รับเข้า" ในเมนูขายให้อัตโนมัติ</p>
      </div>
    </>
  );
}

/* ── การ์ดค่าแรง (13 ธ.ค. 2569 บอสหนึ่ง "แก้เลย") — แบบเดียวกับการ์ดโรงลูกชิ้น (ft-build/overlay/app/wage-card.tsx)
   ติ๊กมา → ค่าแรง + พิเศษ − หัก · ช่อง "จ่าย" ขึ้นยอดให้เอง แก้ได้ · ปุ่ม "ฝาก" = จ่าย 0 · ไม่ติ๊กมา = ช่อง "รับเงิน"
   จ่ายเกิน/รับเงิน = หักยอดฝากก่อน ที่เหลือเป็นค้างเบิก · จ่ายขาด = หักค้างเบิกก่อน ที่เหลือเข้ายอดฝาก
   ยอดคงเหลือเดียว = ฝาก − ค้างเบิก · ถ้ามีทั้งสองอย่าง → คู่หักลบ (is_offset) · amount = ค่าแรง + พิเศษ − หัก (6010)
   เงินออกจากลิ้นชักร้าน · ลงบัญชีด้วย postDay (ใบ W/X/Y/Z) ── */
const CK = "เช็คชื่อ", isCk = (x) => String(x?.note || "").startsWith(CK);
const WUL = { border: "none", borderBottom: "1px solid #9ca3af", borderRadius: 0, background: "transparent", boxShadow: "none", height: 30, padding: "0 2px", fontSize: 16, width: "100%", minWidth: 0, boxSizing: "border-box" };
const WG = "#15803d", WR = "#b91c1c", WGR = "#4b5563";
const WInp = ({ value, onChange, label, ph, left }) => <input inputMode={left ? undefined : "decimal"} aria-label={label} placeholder={ph} value={value}
  style={{ ...WUL, textAlign: left ? "left" : "right" }} onChange={(e) => onChange(left ? e.target.value : e.target.value.replace(/[^\d.,]/g, ""))} />;
const WBal = ({ b }) => b > 0.004 ? <b style={{ color: WG }}>รวมฝาก {fmt(r2(b))}</b> : b < -0.004 ? <b style={{ color: WR }}>ค้างเบิก {fmt(r2(-b))}</b> : <span style={{ color: WGR }}>คงเหลือ 0</span>;
/* ลำดับพนักงาน (15 ธ.ค. 2569 บอสหนึ่ง) — sort_order ก่อน · ยังไม่มีลำดับ = ท้าย เรียงชื่อ */
function empOrder(a, b) { const x = a.sort_order ?? 1e9, y = b.sort_order ?? 1e9; return x - y || String(a.name || "").localeCompare(String(b.name || ""), "th"); }
const MV = { width: 34, height: 30, padding: 0, fontSize: 13, lineHeight: 1 };
function WageCard({ day, ent, reload, setMsg }) {
  const date = day.date;
  // 15 ธ.ค. 2569: เรียงตามลำดับที่ตั้งด้วย ▲▼ · ordOv = ลำดับที่เพิ่งย้าย (ไม่โหลดวันใหม่ ที่กรอกค้างไว้ไม่หาย)
  const [ordOv, setOrdOv] = useState({});
  const emps = (day.employees || []).filter((e) => e.entity === ent).map((e) => (e.id in ordOv ? { ...e, sort_order: ordOv[e.id] } : e)).sort(empOrder);
  const att = (day.att || []).filter((a) => a.entity === ent);
  const pays = (day.wpay || []).filter((p) => p.entity === ent);
  const advs = (day.adv || []).filter((a) => a.entity === ent);
  const [draft, setDraft] = useState({}), [orig, setOrig] = useState(""), [busy, setBusy] = useState(false);
  const [mng, setMng] = useState(false), [nw, setNw] = useState({ name: "", rate: "" }), [rates, setRates] = useState({});
  useEffect(() => {
    const dr = {};
    for (const e of emps) {
      const a = att.find((t) => t.employee_id === e.id);
      const mine = (l) => l.filter((v) => v.employee_id === e.id && isCk(v) && !v.is_offset).reduce((t, v) => t + A(v.amount), 0);
      const ckP = r2(mine(pays)), ckA = r2(mine(advs));
      const pool = a?.paid_by_entity || ([...pays, ...advs].find((v) => v.employee_id === e.id && isCk(v) && !v.is_offset && v.paid_by_entity) || {}).paid_by_entity || "";   // ร้านที่ลิ้นชักจ่ายแทน ("" = ร้านนี้)
      if (!a) { const P0 = r2(ckP + ckA); dr[e.id] = { on: false, w: A(e.rate), x: "", h: "", p: P0 ? String(P0) : "", note: "", pool, tc: false }; continue; }
      const T = A(a.amount), X = A(a.extra_amount), H = A(a.deduct_amount), ded = Math.min(A(a.advance_deducted), T);
      const P = a.deferred ? ckP : r2(T - ded + ckP + ckA);
      dr[e.id] = { on: true, w: r2(T - X + H), x: X ? String(X) : "", h: H ? String(H) : "", p: String(P), note: a.note || "", pool, tc: false };
    }
    setDraft(dr); setOrig(wageSig(dr)); setRates(Object.fromEntries(emps.map((e) => [e.id, String(A(e.rate) || "")])));
  }, [day, ent]);
  const shown = emps.filter((e) => e.is_active || att.some((a) => a.employee_id === e.id));
  const upd = (id, patch) => setDraft((dr) => { const d = { ...dr[id], ...patch, tc: true };
    if ("x" in patch || "h" in patch) d.p = String(Math.max(0, r2(d.w + A(d.x) - A(d.h)))); return { ...dr, [id]: d }; });
  const tick = (e, on) => setDraft((dr) => ({ ...dr, [e.id]: on ? { on: true, w: dr[e.id]?.w || A(e.rate), x: "", h: "", p: String(dr[e.id]?.w || A(e.rate)), note: "", pool: dr[e.id]?.pool || "", tc: true } : { ...dr[e.id], on: false, x: "", h: "", p: "", tc: true } }));
  /* ☐ เหมือนเมื่อวาน (15 ธ.ค. 2569 บอสหนึ่ง "แก้เลย") — แบบเดียวกับหน้าร้านลาบ/ก๋วยเตี๋ยว (laab-daily-entry-v17.jsx WageCardLaab)
     วันเช็คชื่อล่าสุดก่อนวันนี้ (ย้อน ≤ 31 วัน) · มา/ไม่มา · พิเศษ · หัก · หมายเหตุ · จ่าย: ฝากหมด → 0 · จ่ายครบ → ค่าแรงวันนี้ · บางส่วน → ยอดเดิม
     ไม่คัดลอก "รับเงิน" · ยังไม่บันทึก · เอาติ๊กออก = กลับเป็นค่าก่อนติ๊ก */
  const [prev, setPrev] = useState(null), [copy, setCopy] = useState(null);
  useEffect(() => { let live = true; setCopy(null); setPrev(null);
    (async () => {
      const from = new Date(Date.parse(date + "T00:00:00Z") - 31 * 864e5).toISOString().slice(0, 10);
      const r = await supabase.from("staff_attendance").select("work_date").eq("entity", ent).lt("work_date", date).gte("work_date", from); if (r.error) throw r.error;
      const d = (r.data || []).reduce((m, x) => (x.work_date > m ? x.work_date : m), ""); if (!d) return;
      const one = async (t, col, sel) => { const q = await supabase.from(t).select(sel).eq("entity", ent).eq(col, d); if (q.error) throw q.error; return q.data || []; };
      const [pa, pp, pv] = await Promise.all([one("staff_attendance", "work_date", "employee_id,amount,extra_amount,deduct_amount,note,deferred,advance_deducted,paid_by_pool"),
        one("staff_wage_payments", "pay_date", "employee_id,amount,note,is_offset"), one("staff_advances", "advance_date", "employee_id,amount,note,is_offset")]);
      const ck = (l, id) => l.filter((v) => v.employee_id === id && isCk(v) && !v.is_offset).reduce((t, v) => t + A(v.amount), 0), paid = {};
      for (const a of pa) { const T = A(a.amount), ded = Math.min(A(a.advance_deducted), T); paid[a.employee_id] = a.deferred ? r2(ck(pp, a.employee_id)) : r2(T - ded + ck(pp, a.employee_id) + ck(pv, a.employee_id)); }
      if (live) setPrev({ date: d, att: pa, paid });
    })().catch(() => {});
    return () => { live = false; }; }, [date, ent, day]);
  const copyPrev = (on) => {
    if (!on) { if (copy) setDraft(copy); setCopy(null); return; }
    if (!prev) return;
    setCopy(draft); const dr = { ...draft };
    for (const e of shown) { const a = prev.att.find((x) => x.employee_id === e.id), w = A(e.rate);
      if (!a) { dr[e.id] = { on: false, w, x: "", h: "", p: "", note: "", pool: "", tc: true }; continue; }
      const X = A(a.extra_amount), H = A(a.deduct_amount), T = Math.max(0, r2(w + X - H)), Ty = A(a.amount), Py = A(prev.paid[e.id]);
      dr[e.id] = { on: true, w, x: X ? String(X) : "", h: H ? String(H) : "", p: String(Py <= 0.004 ? 0 : Py >= Ty - 0.004 ? T : Py), note: a.note || "", pool: a.paid_by_entity || "", tc: true }; }
    setDraft(dr);
  };
  const TH_MS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  const prevLabel = prev ? `${+prev.date.slice(8)} ${TH_MS[+prev.date.slice(5, 7) - 1]}` : "";
  // ยอดก่อนเช็คชื่อวันนี้ (ไม่นับรายการที่เช็คชื่อวันนี้สร้าง รวมคู่หักลบ)
  const base = (id) => { const a = att.find((x) => x.employee_id === id),
      ckP = pays.filter((p) => p.employee_id === id && isCk(p)).reduce((t, p) => t + A(p.amount), 0),
      ckA = advs.filter((v) => v.employee_id === id && isCk(v)).reduce((t, v) => t + A(v.amount), 0);
    const dep = r2(A(day.depOwed?.[id]) - (a?.deferred ? A(a.amount) : 0) + ckP),
      adv = r2(A(day.advOwed?.[id]) - ckA + (a && !a.deferred ? Math.min(A(a.advance_deducted), A(a.amount)) : 0));
    return { dep, adv, net: r2(dep - adv) }; };
  // ไม่มา: ค่าแรง 0 · ยอด "รับเงิน" = จ่ายเกินทั้งก้อน
  const plan = (id) => { const d = draft[id], b = base(id), X = d.on ? A(d.x) : 0, H = d.on ? A(d.h) : 0, T = d.on ? r2(d.w + X - H) : 0;
    if (T < -0.004) return { err: "หักเกินค่าแรง" };
    if (d.on && d.p.trim() === "") return { err: "ใส่ยอดจ่าย" };
    const P = A(d.p); let deferred = false, ded = 0, pay = 0, adv = 0, dep1 = b.dep, adv1 = b.adv;
    if (P >= T - 0.004) { const E = r2(Math.max(0, P - T)); pay = r2(Math.min(Math.max(b.dep, 0), E)); adv = r2(E - pay); dep1 = r2(b.dep - pay); adv1 = r2(b.adv + adv); }
    else { const S = r2(T - P), V = Math.max(b.adv, 0);
      if (V >= S - 0.004) { ded = S; adv1 = r2(b.adv - S); }
      else { deferred = true; pay = r2(P); dep1 = r2(b.dep + T - P); } }
    const off = dep1 > 0.004 && adv1 > 0.004 ? r2(Math.min(dep1, adv1)) : 0;
    return { T, X, H, P, deferred, ded, pay, adv, off, after: r2(b.net + T - P) }; };
  const sumT = r2(shown.reduce((t, e) => { const d = draft[e.id]; return t + (d?.on ? d.w + A(d.x) - A(d.h) : 0); }, 0));
  const sumP = r2(shown.reduce((t, e) => { const d = draft[e.id]; return t + (d && !d.pool ? A(d.p) : 0); }, 0));
  const sumPool = r2(shown.reduce((t, e) => { const d = draft[e.id]; return t + (d?.pool ? A(d.p) : 0); }, 0));
  // ฝากวันนี้ (15 ธ.ค. 2569) = ค่าแรงวันนี้ที่ยังไม่ได้รับ (มา แต่จ่ายน้อยกว่าค่าแรง และไม่ได้หักเบิก)
  const sumD = r2(shown.reduce((t, e) => { const d = draft[e.id]; if (!d?.on) return t; const pl = plan(e.id); return t + (!pl.err && pl.deferred ? r2(pl.T - pl.P) : 0); }, 0));
  const empName = (id) => emps.find((e) => e.id === id)?.name || "?";
  // รายการที่ลงจากหน้าอื่น (ตารางค่าแรงหน้าคลังกลาง / แบบเดิม) วันนี้ — โชว์ไว้ให้เห็น ไม่ให้แก้ที่นี่
  const others = [...pays.filter((p) => !isCk(p) && !p.is_offset).map((p) => `${empName(p.employee_id)} จ่ายที่ฝาก ${fmt(A(p.amount))}`),
    ...advs.filter((a) => !isCk(a) && !a.is_offset).map((a) => `${empName(a.employee_id)} เบิก ${fmt(A(a.amount))}`)];
  const save = async () => {
    const on = shown.filter((e) => draft[e.id]?.on), plans = {};
    for (const e of shown) if (draft[e.id]?.tc) { const pl = plan(e.id); if (pl.err) return setMsg(`${e.name}: ${pl.err}`); plans[e.id] = pl; }
    const touched = Object.keys(plans);
    setBusy(true);
    try {
      if (touched.length) {
        chk(await supabase.from("staff_wage_payments").delete().eq("entity", ent).eq("pay_date", date).in("employee_id", touched).like("note", CK + "%"));
        chk(await supabase.from("staff_advances").delete().eq("entity", ent).eq("advance_date", date).in("employee_id", touched).like("note", CK + "%"));
      }
      chk(await supabase.from("staff_attendance").delete().eq("entity", ent).eq("work_date", date));
      const now = new Date().toISOString();
      // คนที่ไม่ได้แก้ = คงค่าเดิม (รวม "หักเบิก" ที่ลงจากตารางค่าแรงหน้าคลังกลาง)
      const rows = on.map((e) => { const old = att.find((x) => x.employee_id === e.id), pl = plans[e.id], d = draft[e.id];
        return pl ? { entity: ent, work_date: date, employee_id: e.id, amount: pl.T, extra_amount: pl.X, deduct_amount: pl.H, note: d.note.trim() || null, deferred: pl.deferred, advance_deducted: pl.ded, paid_by_entity: d.pool || null, updated_at: now }
          : { entity: ent, work_date: date, employee_id: e.id, amount: A(old?.amount), extra_amount: A(old?.extra_amount), deduct_amount: A(old?.deduct_amount), note: old?.note ?? null, deferred: !!old?.deferred, advance_deducted: A(old?.advance_deducted), paid_by_pool: !!old?.paid_by_pool, paid_by_entity: old?.paid_by_entity ?? null, updated_at: now }; });
      if (rows.length) chk(await supabase.from("staff_attendance").insert(rows));
      const py = [...touched.filter((i) => plans[i].pay > 0).map((i) => ({ entity: ent, pay_date: date, employee_id: i, amount: plans[i].pay, note: CK, paid_by_entity: draft[i]?.pool || null })),
        ...touched.filter((i) => plans[i].off > 0).map((i) => ({ entity: ent, pay_date: date, employee_id: i, amount: plans[i].off, note: CK + " หักลบยอดฝากกับค้างเบิก", is_offset: true }))];
      if (py.length) chk(await supabase.from("staff_wage_payments").insert(py));
      const av = [...touched.filter((i) => plans[i].adv > 0).map((i) => ({ entity: ent, advance_date: date, employee_id: i, amount: plans[i].adv, payment_method: "cash", note: CK + (draft[i]?.on ? " (จ่ายเกินค่าแรง)" : " (รับเงินวันไม่มา)"), paid_by_entity: draft[i]?.pool || null })),
        ...touched.filter((i) => plans[i].off > 0).map((i) => ({ entity: ent, advance_date: date, employee_id: i, amount: -plans[i].off, payment_method: "cash", note: CK + " หักลบยอดฝากกับค้างเบิก", is_offset: true }))];
      if (av.length) chk(await supabase.from("staff_advances").insert(av));
      await postDay(await loadDay(date), ent);
      setMsg("บันทึกเช็คชื่อแล้ว"); await reload();
    } catch (er) { setMsg("บันทึกไม่ได้: " + er.message); }
    setBusy(false);
  };
  const addEmp = async () => {
    if (!nw.name.trim()) return setMsg("ใส่ชื่อพนักงาน");
    try { chk(await supabase.from("employees").insert({ entity: ent, name: nw.name.trim(), pay_type: "daily", rate: A(nw.rate), is_active: true })); setNw({ name: "", rate: "" }); await reload(); } catch (er) { setMsg(er.message); }
  };
  const updEmp = async (e, patch) => { try { chk(await supabase.from("employees").update(patch).eq("id", e.id)); await reload(); } catch (er) { setMsg(er.message); } };
  // ▲▼ ย้ายแถว: สลับแล้วเขียนลำดับใหม่ 10, 20, 30 … เฉพาะคนที่เปลี่ยน
  const move = async (i, dir) => {
    const j = i + dir; if (busy || j < 0 || j >= emps.length) return;
    const arr = [...emps]; [arr[i], arr[j]] = [arr[j], arr[i]];
    setBusy(true);
    try { for (let n = 0; n < arr.length; n++) if (arr[n].sort_order !== (n + 1) * 10) chk(await supabase.from("employees").update({ sort_order: (n + 1) * 10 }).eq("id", arr[n].id));
      setOrdOv(Object.fromEntries(arr.map((e, n) => [e.id, (n + 1) * 10]))); }
    catch (er) { setMsg(er.message); }
    setBusy(false);
  };
  const k = { color: WGR, fontSize: 14, whiteSpace: "nowrap" };
  return (
    <div className="card wage-card">
      <h2>ค่าแรง (เช็คชื่อ) {SHOPS[ent].name}</h2>
      {/* จอกว้าง (iPad) = ค่าแรง · พิเศษ · หัก · จ่าย บรรทัดเดียว · มือถือ = 2 บรรทัด */}
      <style>{`.wage-grid{display:grid;grid-template-columns:auto minmax(0,1fr) auto minmax(0,1fr);column-gap:8px;row-gap:4px;align-items:center;margin-top:6px;max-width:520px}
@media (min-width:640px){.wage-grid{grid-template-columns:auto minmax(0,1fr) auto minmax(0,1fr) auto minmax(0,1fr) auto minmax(0,1fr);max-width:760px}}`}</style>
      {prev && shown.length > 0 && <label className="wage-copy" style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 16, fontWeight: 600, margin: "4px 0 8px", cursor: "pointer" }}>
        <input type="checkbox" style={{ width: "1.3em", height: "1.3em", margin: 0 }} checked={!!copy} disabled={busy} onChange={(ev) => copyPrev(ev.target.checked)} />
        เหมือนเมื่อวาน <span style={{ fontWeight: 400, fontSize: 14, color: WGR }}>({prevLabel}){copy ? " — ตรวจแล้วกด บันทึกเช็คชื่อ" : ""}</span></label>}
      {!shown.length ? <p className="muted small">ยังไม่มีรายชื่อพนักงาน กด "จัดการพนักงาน" ด้านล่างเพื่อเพิ่ม</p> : <div className="wage-cards">
        {shown.map((e) => { const d = draft[e.id] || { on: false, w: A(e.rate), x: "", h: "", p: "", note: "", tc: false }, pl = draft[e.id] ? plan(e.id) : null;
          const isDep = d.on && d.p.trim() !== "" && A(d.p) === 0, Tn = Math.max(0, r2(d.w + A(d.x) - A(d.h)));
          return <div key={e.id} className="wage-row" style={{ border: "1px solid #e5e7eb", borderRadius: 10, padding: "8px 12px", marginBottom: 6, background: "#fff" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input type="checkbox" aria-label={"มา " + e.name} style={{ width: "1.4em", height: "1.4em", margin: 0 }} checked={d.on} disabled={busy} onChange={(x) => tick(e, x.target.checked)} />
              <span className="wage-name" style={{ fontWeight: 700, fontSize: 17, color: d.on ? undefined : WGR }}>{e.name}</span>
              <span className="wage-rate" style={{ fontSize: 14, color: WGR }}>{d.on ? `(${fmt(d.w)}/วัน)` : "ไม่มา"}</span>
              {d.on && <button type="button" className="wage-dep" aria-pressed={isDep} disabled={busy} onClick={() => upd(e.id, { p: isDep ? String(Tn) : "0" })}
                style={{ marginLeft: "auto", height: 30, minHeight: 0, padding: "0 12px", fontSize: 14, borderRadius: 6, border: "1px solid " + (isDep ? WG : "#d1d5db"), background: isDep ? "#dcfce7" : "#fff", color: isDep ? WG : WGR, fontWeight: isDep ? 700 : 400 }}>ฝาก</button>}
              <span className="wage-bal" style={{ marginLeft: d.on ? 6 : "auto", fontSize: 16 }}><WBal b={pl && !pl.err ? pl.after : A(day.owed?.[e.id])} /></span>
            </div>
            {d.on && <><div className="wage-grid">
              <span style={k}>ค่าแรง</span><span style={{ textAlign: "right", fontSize: 16, paddingRight: 2 }}>{fmt(d.w)}</span>
              <span style={k}>+ พิเศษ</span><WInp label="ค่าแรงพิเศษ" ph="0" value={d.x} onChange={(v) => upd(e.id, { x: v })} />
              <span style={k}>− หัก</span><WInp label="หัก" ph="0" value={d.h} onChange={(v) => upd(e.id, { h: v })} />
              <span style={k}>จ่าย</span><WInp label="จ่าย" value={d.p} onChange={(v) => upd(e.id, { p: v })} />
            </div>
            {(A(d.x) > 0 || A(d.h) > 0 || d.note) && <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4, maxWidth: 520 }}><span style={k}>หมายเหตุ</span><WInp left label="หมายเหตุ" ph="เช่น OT 2 ชม. / หยุดไม่บอก / ทำของเสียหาย" value={d.note} onChange={(v) => upd(e.id, { note: v })} /></div>}
            </>}
            {!d.on && <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, maxWidth: 300 }}><span style={k}>รับเงิน</span><WInp label="รับเงิน" ph="0" value={d.p} onChange={(v) => upd(e.id, { p: v })} /></div>}
            {(d.on || A(d.p) > 0 || d.pool) && <label className="wage-pool" style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 6, fontSize: 14, color: d.pool ? "#92400e" : WGR, fontWeight: d.pool ? 700 : 400 }}>
              จ่ายจากลิ้นชัก <select aria-label={"จ่ายจากลิ้นชัก " + e.name} value={d.pool || ""} disabled={busy} onChange={(x) => upd(e.id, { pool: x.target.value })} style={{ minHeight: 40, fontSize: 15 }}>
                <option value="">ร้านนี้</option>{["NS", "LS", "GBS", "GBK", "FT"].filter((k) => k !== ent).map((k) => <option key={k} value={k}>{PB_NAME[k]}</option>)}</select>
              {d.pool ? ` (${PB_NAME[d.pool]}จ่าย · ${SHOPS[ent].name}ค้างคืน)` : ""}</label>}
            {pl?.err && <p className="err small" style={{ margin: "4px 0 0", color: WR }}>{pl.err}</p>}
          </div>; })}
        <p style={{ margin: "6px 2px" }}>รวมค่าแรงวันนี้ <b>{fmt(sumT)}</b> · จ่ายจากลิ้นชักวันนี้ <b>{fmt(sumP)}</b>{sumPool > 0 && <> · <span style={{ color: "#92400e" }}>ร้านอื่นจ่ายแทน <b>{fmt(sumPool)}</b></span></>} · <span style={{ color: "#15803d" }}>ฝาก <b>{fmt(sumD)}</b></span></p>
      </div>}
      {shown.length > 0 && <WageSave className="save" busy={busy} onSave={save} any={wageAny(draft)} changed={wageSig(draft) !== orig}
        saved={att.length > 0 || pays.some(isCk) || advs.some(isCk)} at={wageSavedAt(att, [...pays, ...advs].filter(isCk))} />}
      {others.length > 0 && <p className="muted small">รายการจากหน้าคลังกลางวันนี้: {others.join(" · ")}</p>}
      <button className="link" onClick={() => setMng(!mng)}>{mng ? "ปิด" : "จัดการพนักงาน"}</button>
      {mng && <>
        <table className="grid"><thead><tr><th>ลำดับ</th><th>ชื่อ</th><th>ค่าแรง/วัน</th><th></th></tr></thead><tbody>
          {emps.map((e, i) => (
            <tr key={e.id} className={e.is_active ? "" : "muted"}><td className="nw"><span style={{ display: "inline-flex", gap: 4 }}>
              <button className="sm" aria-label={"เลื่อนขึ้น " + e.name} disabled={busy || i === 0} onClick={() => move(i, -1)} style={MV}>▲</button>
              <button className="sm" aria-label={"เลื่อนลง " + e.name} disabled={busy || i === emps.length - 1} onClick={() => move(i, 1)} style={MV}>▼</button></span></td><td className="nw">{e.name}</td>
              <td className="r"><Num value={rates[e.id] ?? ""} onChange={(v) => setRates({ ...rates, [e.id]: v })} w="5em" /></td>
              <td className="nw">{A(rates[e.id]) !== A(e.rate) && <button className="sm" onClick={() => updEmp(e, { rate: A(rates[e.id]) })}>บันทึก</button>}
                <button className="link" onClick={() => updEmp(e, { is_active: !e.is_active })}>{e.is_active ? "ซ่อน (ลาออก)" : "เอากลับมา"}</button></td></tr>))}
        </tbody></table>
        <div className="row"><label>ชื่อพนักงานใหม่<input value={nw.name} onChange={(x) => setNw({ ...nw, name: x.target.value })} /></label>
          <label>ค่าแรง/วัน<Num value={nw.rate} onChange={(v) => setNw({ ...nw, rate: v })} w="6em" /></label>
          <button className="sm" onClick={addEmp}>เพิ่ม</button></div>
      </>}
    </div>
  );
}

/* ── การ์ด "จากหน้าซื้อของ / คลังกลาง" — ดูอย่างเดียว แก้/ลบที่หน้าคลังกลางที่เดียว ── */
function WhCard({ day, ent }) {
  const rows = whRows(day, ent);
  if (!rows.length) return null;
  const T = rows.reduce((t, w) => ({ cost: t.cost + w.cost, vat: t.vat + w.vat, cash: t.cash + w.cash }), { cost: 0, vat: 0, cash: 0 });
  const kind = { wh_purchase: "ซื้อให้ร้าน", wh_draw: "เบิก/คืนคลัง", wh_pay: "จ่ายแทน" };
  return (
    <div className="card">
      <h2>จากหน้าซื้อของ / คลังกลาง <span className="tag">ดูอย่างเดียว</span></h2>
      <div className="scroll"><table className="grid"><thead><tr><th>รายการ</th><th>ต้นทุน</th><th>VAT ซื้อ</th><th>จ่ายจากลิ้นชัก</th></tr></thead>
        <tbody>{rows.map((w) => (
          <tr key={w.id}><td>{w.title}<span className="muted small"> · {kind[w.type]} · {w.no}</span></td>
            <td className="r">{w.cost ? fmt(w.cost, 2) : ""}</td><td className="r">{w.vat ? fmt(w.vat, 2) : ""}</td><td className="r">{w.cash ? fmt(w.cash, 2) : ""}</td></tr>
        ))}</tbody>
        <tfoot><tr><td>รวม</td><td className="r b">{fmt(r2(T.cost), 2)}</td><td className="r">{fmt(r2(T.vat), 2)}</td><td className="r">{fmt(r2(T.cash), 2)}</td></tr></tfoot></table></div>
      <p className="muted small">ลงบัญชีให้แล้วที่หน้าซื้อของ · แก้/ลบได้ที่ <a href={WH_LINK}>หน้าคลังกลาง</a> เท่านั้น · "จ่ายจากลิ้นชัก" หักจากเงินสดที่ควรมีในเมนูขายให้แล้ว</p>
    </div>
  );
}

/* ── เมนูสรุป: วันนี้ + รายเดือน (จากบัญชีจริง) ── */
function SummaryTab({ day, ent, setMsg }) {
  const ym = day.date.slice(0, 7);
  const [rows, setRows] = useState(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const lines = await fetchAll("journal_lines", "id,debit,credit,account_code,journal_entries!inner(entry_date,entity)",
        (q) => q.eq("journal_entries.entity", ent).gte("journal_entries.entry_date", ym + "-01").lte("journal_entries.entry_date", monthEnd(ym)));
      const by = {};
      for (const l of lines) {
        const d = l.journal_entries.entry_date, c = l.account_code.slice(0, 4), x = by[d] || (by[d] = { d, sales: 0, vat: 0, cost: 0, exp: 0, diff: 0 });
        const net = A(l.credit) - A(l.debit);
        if (c[0] === "4") x.sales += net;
        else if (c === "2200") x.vat += net;
        else if (c === "6800") x.diff += net;
        else if (c[0] === "5") x.cost -= net;
        else if (c[0] === "6") x.exp -= net;
      }
      if (live) setRows(Object.values(by).sort((a, b) => (a.d < b.d ? -1 : 1)));
    })().catch((e) => setMsg(e.message));
    return () => { live = false; };
  }, [ent, ym, day]);
  const sell = computeSell(day, ent);
  let cum = 0;
  const T = (rows || []).reduce((t, r) => ({ sales: t.sales + r.sales, vat: t.vat + r.vat, cost: t.cost + r.cost, exp: t.exp + r.exp, diff: t.diff + r.diff }), { sales: 0, vat: 0, cost: 0, exp: 0, diff: 0 });
  return (
    <>
      <div className="card">
        <h2>วันนี้ {SHOPS[ent].name}</h2>
        <table className="grid kv"><tbody>
          <tr><td>ยอดขาย (รวม VAT)</td><td className="r">{fmt(sell.total)}</td></tr>
          <tr><td>VAT ในยอดขาย (×7/107)</td><td className="r">{fmt(r2(sell.total * 7 / 107), 2)}</td></tr>
          <tr><td>ไม้ปิ้งที่ขายได้</td><td className="r">{fmt(sell.rows.filter((r) => r.it.unit === "ไม้").reduce((t, r) => t + r.sold, 0))} ไม้</td></tr>
        </tbody></table>
        <p className="muted small">ตัวเลขบัญชีของวันจะครบหลังปิดยอด (กรอกเงินสดที่นับได้) · ต้นทุนลูกชิ้นปิ้งคิดตอนปิดยอด (ไม้ที่ขายได้ × ราคาต่อไม้ ค้างจ่ายโรงลูกชิ้น)</p>
      </div>
      <div className="card">
        <h2>รายเดือน {ym}</h2>
        {!rows ? <p className="muted">กำลังโหลด…</p> : (
          <div className="scroll"><table className="grid"><thead><tr><th>วันที่</th><th>ยอดขายสุทธิ</th><th>VAT</th><th>ต้นทุน</th><th>ค่าใช้จ่าย</th><th>กำไร</th><th>สะสม</th></tr></thead>
            <tbody>{rows.map((r) => { const p = r2(r.sales - r.cost - r.exp); cum = r2(cum + p);
              return <tr key={r.d}><td>{r.d.slice(8)}</td><td className="r">{fmt(r.sales)}</td><td className="r">{fmt(r.vat)}</td><td className="r">{fmt(r.cost)}</td><td className="r">{fmt(r.exp)}</td><td className={"r " + (p < 0 ? "red" : "")}>{fmt(p)}</td><td className="r">{fmt(cum)}</td></tr>; })}</tbody>
            <tfoot><tr><td>รวม</td><td className="r">{fmt(T.sales)}</td><td className="r">{fmt(T.vat)}</td><td className="r">{fmt(T.cost)}</td><td className="r">{fmt(T.exp)}</td><td className="r b">{fmt(r2(T.sales - T.cost - T.exp))}</td><td></td></tr></tfoot></table></div>)}
        {rows && <p className="small">เงินสดขาด/เกิน เดือนนี้รวม: <b className={T.diff < 0 ? "red" : ""}>{fmt(r2(T.diff))}</b> บาท (รวมอยู่ในค่าใช้จ่ายแล้ว)</p>}
        <p className="muted small">ยอดขายสุทธิ = ไม่รวม VAT · ต้นทุนรวมลูกชิ้นปิ้ง (เริ่ม 1 ธ.ค. 2569) และลูกชิ้นแพ็คจากโรงลูกชิ้น</p>
      </div>
    </>
  );
}

/* ช่องพิมพ์ + รายการให้เลือกของแอปเอง (เลื่อนดูได้) แทน datalist ที่ iPad แสดงแค่ 3 รายการบนแถบคีย์บอร์ด — ก๊อปจากหน้าคลังกลาง */
function Suggest({ value, options, onChange, placeholder }) {
  const [open, setOpen] = useState(false);
  const q = (value || "").trim().toLowerCase();
  const list = options.filter((o) => !q || o.toLowerCase().includes(q)).slice(0, 80);
  const exact = list.length === 1 && list[0] === (value || "").trim();
  return (
    <span className="sg-wrap">
      <input value={value} placeholder={placeholder} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        onChange={(e) => { setOpen(true); onChange(e.target.value); }} style={{ width: "100%" }} />
      {open && list.length > 0 && !exact && <div className="sg-list">
        {list.map((o) => <div key={o} className="sg-opt" onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange(o); setOpen(false); }}>{o}</div>)}
      </div>}
    </span>
  );
}

/* ── เมนูสินค้า/ราคา ── */
function ProductsTab({ day, ent, reload, setMsg }) {
  const list = day.saleItems.filter((s) => s.entity === ent).map((s) => ({ s, it: day.items.find((i) => i.id === s.item_id) || {} }));
  const [edit, setEdit] = useState({});
  useEffect(() => setEdit({}), [day, ent]);
  const [nw, setNw] = useState({ name: "", unit: "ชิ้น", price: "", both: true });
  const saveRow = async (s) => {
    const e = edit[s.id]; if (!e) return;
    try { chk(await supabase.from("inv_sale_items").update({ price: e.price === undefined ? s.price : A(e.price), var_cost: e.vc === undefined ? s.var_cost : A(e.vc) }).eq("id", s.id)); setMsg("บันทึกราคาแล้ว"); await reload(); } catch (x) { setMsg(x.message); }
  };
  /* จัดลำดับ ▲▼ แยกซัน/เกด (บอสหนึ่ง "แก้เลย" 6 ธ.ค. 2569 22:08) — สลับแล้วให้เลขใหม่ทั้งร้าน 10, 20, 30… บันทึกทันที */
  const [moving, setMoving] = useState(false);
  const move = async (i, dir) => {
    const j = i + dir; if (moving || j < 0 || j >= list.length) return;
    const arr = list.map((x) => x.s); [arr[i], arr[j]] = [arr[j], arr[i]];
    setMoving(true);
    try {
      const ups = arr.map((x, k) => [x, (k + 1) * 10]).filter(([x, n]) => A(x.sort_order) !== n);
      await Promise.all(ups.map(([x, n]) => supabase.from("inv_sale_items").update({ sort_order: n }).eq("id", x.id).then(chk)));
      await reload();
    } catch (x) { setMsg(x.message); }
    setMoving(false);
  };
  const toggle = async (s) => { try { chk(await supabase.from("inv_sale_items").update({ is_active: !s.is_active }).eq("id", s.id)); await reload(); } catch (x) { setMsg(x.message); } };
  const remove = async (s, it) => {
    const { count: c1 } = await supabase.from("inv_moves").select("id", { count: "exact", head: true }).eq("item_id", s.item_id);
    const { count: c2 } = await supabase.from("inv_counts").select("id", { count: "exact", head: true }).eq("item_id", s.item_id);
    if (c1 || c2) return setMsg(`ลบ "${it.name}" ไม่ได้ เพราะเคยมีการย้าย/นับแล้ว ให้ใช้ "เลิกขาย" แทน`);
    if (!confirm(`ลบ "${it.name}" ออกจากร้าน${SHOPS[ent].name}ถาวร?`)) return;
    try { chk(await supabase.from("inv_sale_items").delete().eq("id", s.id)); await reload(); } catch (x) { setMsg(x.message); }
  };
  const add = async () => {
    const name = nw.name.trim(); if (!name) return setMsg("ใส่ชื่อสินค้า");
    try {
      let it = day.items.find((i) => i.name === name);
      if (!it) it = chk(await supabase.from("inv_items").insert({ name, unit: nw.unit || "ชิ้น", tier: 1, category: "ของขายอื่น", is_produced: false, carries_over: true, sort_order: 100 }).select().single());
      const ents = nw.both ? ["GBS", "GBK"] : [ent];
      const last = (e) => Math.max(100, ...day.saleItems.filter((x) => x.entity === e).map((x) => A(x.sort_order))) + 10;   // ต่อท้ายสุด
      chk(await supabase.from("inv_sale_items").upsert(ents.map((e) => ({ entity: e, item_id: it.id, price: A(nw.price), is_active: true, sort_order: last(e) })), { onConflict: "entity,item_id" }));
      setNw({ name: "", unit: "ชิ้น", price: "", both: true }); setMsg("เพิ่มสินค้าแล้ว"); await reload();
    } catch (x) { setMsg(x.message); }
  };
  return (
    <>
      <div className="card">
        <h2>สินค้าและราคา {SHOPS[ent].name}</h2>
        <div className="scroll"><table className="grid"><thead><tr><th>ลำดับ</th><th>สินค้า</th><th>ราคา</th><th>ค่าผันแปร/หน่วย</th><th></th></tr></thead><tbody>
          {list.map(({ s, it }, i) => (
            <tr key={s.id} className={s.is_active ? "" : "muted"}>
              <td className="nw"><button className="ord" aria-label="เลื่อนขึ้น" disabled={moving || i === 0} onClick={() => move(i, -1)}>▲</button>
                <button className="ord" aria-label="เลื่อนลง" disabled={moving || i === list.length - 1} onClick={() => move(i, 1)}>▼</button></td>
              <td className="nw">{it.name} <span className="small muted">/{it.unit}</span>{!s.is_active && <span className="tag">เลิกขาย</span>}</td>
              <td className="r"><Num value={edit[s.id]?.price ?? String(A(s.price))} onChange={(v) => setEdit({ ...edit, [s.id]: { ...edit[s.id], price: v } })} w="5em" /></td>
              <td className="r"><Num value={edit[s.id]?.vc ?? String(A(s.var_cost))} onChange={(v) => setEdit({ ...edit, [s.id]: { ...edit[s.id], vc: v } })} w="5em" /></td>
              <td className="nw">{edit[s.id] && <button className="link" onClick={() => saveRow(s)}>บันทึก</button>}
                <button className="link" onClick={() => toggle(s)}>{s.is_active ? "เลิกขาย" : "ขายต่อ"}</button>
                <button className="link red" onClick={() => remove(s, it)}>ลบ</button></td></tr>
          ))}</tbody></table></div>
        <p className="muted small">กด ▲ ▼ เพื่อจัดลำดับสินค้าของร้าน{SHOPS[ent].name} (ใช้กับทุกแท็บ บันทึกทันที) · ค่าผันแปร = น้ำจิ้ม + ไม้เสียบ + ถุงใส่ของ ต่อหน่วยที่ขาย (ไม้ปิ้งตั้งไว้ 1.02 = 0.89 + 0.08 + 0.05)</p>
      </div>
      <div className="card">
        <h2>เพิ่มสินค้าซื้อมาขายต่อ</h2>
        <label>ชื่อ<Suggest options={day.items.filter((i) => i.is_active !== false && !i.is_produced).map((i) => i.name)} value={nw.name} placeholder="พิมพ์ชื่อ แล้วเลือกจากรายการสินค้าที่มี" onChange={(v) => { const ex = day.items.find((i) => i.name === v.trim()); setNw({ ...nw, name: v, unit: ex ? ex.unit : nw.unit }); }} /></label>
        <div className="row">
          <label>หน่วย<input value={nw.unit} onChange={(e) => setNw({ ...nw, unit: e.target.value })} style={{ width: "5em" }} /></label>
          <label>ราคาขาย<Num value={nw.price} onChange={(v) => setNw({ ...nw, price: v })} w="6em" /></label>
        </div>
        <label className="chk"><input type="checkbox" checked={nw.both} onChange={(e) => setNw({ ...nw, both: e.target.checked })} /> ขายทั้งซันและเกด</label>
        <button onClick={add}>เพิ่มสินค้า</button>
      </div>
    </>
  );
}

/* ── ตัวเตือนวันที่ยังไม่ปิดยอด (7 ธ.ค. 2569): ตั้งแต่ 1 ธ.ค. 2569 ถึงเมื่อวาน · นับเฉพาะวันที่ร้านมีการเคลื่อนไหว
   (ย้ายของ/บิลโรงลูกชิ้นของร้าน/ยอดขาย/รายจ่าย) แต่ยังไม่ได้กรอกเงินนับ (cash_counts.is_closed) · วันนี้ไม่นับ */
const PENDING_FROM = "2026-12-01";
async function loadPending() {
  const to = addDays(todayTH(), -1);
  if (to < PENDING_FROM) return [];
  const GB = Object.keys(SHOPS), locEnt = Object.fromEntries(GB.map((e) => [SHOPS[e].loc, e]));
  const custs = chk(await supabase.from("ft_customers").select("id,name").in("name", GB.map((e) => SHOPS[e].name)));
  const custEnt = Object.fromEntries(custs.map((c) => [c.id, GB.find((e) => SHOPS[e].name === c.name)]));
  const rng = (col) => (q) => q.gte(col, PENDING_FROM).lte(col, to);
  const [mv, bills, sales, buys, cash] = await Promise.all([
    fetchAll("inv_moves", "id,move_date,from_loc,to_loc", (q) => rng("move_date")(q).or("from_loc.in.(gbs,gbk),to_loc.in.(gbs,gbk)")),
    custs.length ? fetchAll("ft_sales", "id,sale_date,customer_id", (q) => rng("sale_date")(q).eq("is_voided", false).in("customer_id", custs.map((c) => c.id))) : [],
    fetchAll("daily_sales", "id,sale_date,entity", (q) => rng("sale_date")(q).in("entity", GB)),
    fetchAll("daily_purchases", "id,purchase_date,entity", (q) => rng("purchase_date")(q).in("entity", GB)),
    fetchAll("cash_counts", "id,count_date,entity,is_closed", (q) => rng("count_date")(q).in("entity", GB)),
  ]);
  const act = new Set();
  for (const m of mv) for (const l of [m.from_loc, m.to_loc]) if (locEnt[l]) act.add(locEnt[l] + "|" + m.move_date);
  for (const b of bills) if (custEnt[b.customer_id]) act.add(custEnt[b.customer_id] + "|" + b.sale_date);
  for (const x of sales) act.add(x.entity + "|" + x.sale_date);
  for (const x of buys) act.add(x.entity + "|" + x.purchase_date);
  const closed = new Set(cash.filter((c) => c.is_closed).map((c) => c.entity + "|" + c.count_date));
  return [...act].filter((k) => !closed.has(k)).map((k) => { const [ent, date] = k.split("|"); return { ent, date }; })
    .sort((a, b) => (a.date + a.ent < b.date + b.ent ? -1 : 1));
}
const thShort = (d) => { const [, m, dd] = d.split("-").map(Number); return `${dd} ${["ม.ค.","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.","ส.ค.","ก.ย.","ต.ค.","พ.ย.","ธ.ค."][m - 1]}`; };

function App() {
  const [session, setSession] = useState(undefined);
  const [date, setDate] = useState(() => initialDate(todayTH())), [ent, setEnt] = useState(() => initialParam("ent", ["GBS", "GBK"], "GBS")), [tab, setTab] = useState("move");
  const [day, setDay] = useState(null), [msg, setMsg] = useState(""), [err, setErr] = useState("");
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  const reload = useCallback(async () => { try { setErr(""); setDay(await loadDay(date)); } catch (e) { setErr(e.message); } }, [date]);
  useEffect(() => { if (session) { setDay(null); reload(); } }, [session, date]);
  const [pending, setPending] = useState([]);
  useEffect(() => { if (session && day) loadPending().then(setPending).catch(() => setPending([])); }, [session, day]);
  useEffect(() => { if (msg) { const t = setTimeout(() => setMsg(""), 4000); return () => clearTimeout(t); } }, [msg]);
  if (session === undefined) return <p className="muted pad">กำลังโหลด…</p>;
  if (!session) return <Login />;
  const TABS = [["move", "ย้ายของ"], ["sell", "ขาย"], ["exp", "รายจ่าย"], ["sum", "สรุป"], ["prod", "สินค้า"]];
  const p = { day, ent, reload, setMsg };
  return (
    <>
      {/* 21 ธ.ค. 2569 บอสหนึ่ง "แก้เลย": วันที่ขึ้นแถวแท็บกิจการ (แบบคลังกลาง) · เอาหัว "ลูกชิ้นปิ้ง" ออก */}
      <SiteNav current={ent.toLowerCase()} page={tab} date={date}
        right={<NavDate date={date} onShift={(n) => setDate(addDays(date, n))} onPick={setDate} />} />
      {pending.length > 0 && <div className="warn" style={{ margin: "8px 12px" }}>⚠ ยังไม่ปิดยอด: {pending.map((x, i) => <React.Fragment key={x.ent + x.date}>{i > 0 && " · "}
        <button className="link b" onClick={() => { setEnt(x.ent); setDate(x.date); setTab("sell"); }}>{SHOPS[x.ent].name} {thShort(x.date)}</button></React.Fragment>)}</div>}
      {/* 23 ธ.ค. 2569 บอสหนึ่ง "แก้เลย": ปุ่ม ซัน | เกด ย่อลง มาอยู่ขวาสุดของแถวเมนู (มือถือแถวไม่พอ → อยู่แถวบนเหมือนเดิม) */}
      <div className="tabrow">
        <nav className="tabs">{TABS.map(([k, l]) => <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>)}</nav>
        {tab !== "move" && <div className="seg shop">{Object.entries(SHOPS).map(([k, s]) => <button key={k} className={ent === k ? "on" : ""} onClick={() => setEnt(k)}>{s.name}</button>)}</div>}
      </div>
      {msg && <div className="toast">{msg}</div>}
      {err && <p className="red pad">โหลดข้อมูลไม่ได้: {err}</p>}
      {!day ? <p className="muted pad">กำลังโหลด…</p> : (
        tab === "move" ? <MovesTab {...p} /> : tab === "sell" ? <SellTab {...p} /> : tab === "exp" ? <ExpenseTab {...p} />
          : tab === "sum" ? <SummaryTab {...p} /> : <ProductsTab {...p} />)}
      <p className="muted small pad">ผู้ใช้: {session.user.email} · <button className="link" onClick={() => supabase.auth.signOut()}>ออกจากระบบ</button></p>
    </>
  );
}

createRoot(document.getElementById("app")).render(<App />);
