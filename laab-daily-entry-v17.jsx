import React, { useState, useMemo, useRef, useEffect, useCallback } from "react";
import { supabase, ENTITY } from "./supabaseClient.js";
import PwInput from "./shared/pw-input.jsx";
import SiteNav, { NavDate, initialDate, siteLink } from "./shared/site-nav.jsx";
import SearchBox from "./shared/search-box.jsx";
import { fetchBankExtras, fetchBankMoves, sumExtras } from "./shared/bank-extra.js";   // 22 ธ.ค. 2569 (DB 60)
import { BANK_ITEM_TYPES, groupBankBills, bankAdj, bankAdjLines, billLabel, whFindPath } from "./shared/bank-calc.js";   // 19 ธ.ค. 2569
import ShopCount from "./shared/shop-count.jsx";   // นับของเหลือที่ร้าน (15 ธ.ค. 2569)
import { queueSave, savesIdle } from "./shared/save-queue.js";   // บันทึกตามลำดับ ค่าล่าสุดเป็นตัวสุดท้าย (25 ธ.ค. 2569)
import WageSave, { wageSig, wageAny, wageSavedAt } from "./shared/wage-save.jsx";   // ปุ่มบอกสถานะ (25 ธ.ค. 2569)
import { FONT } from "./shared/tokens.js";   // ชุดสีกลาง (บอสหนึ่งเลือก 1ก 13 พ.ย. 16:59)

/* หน้านี้ใช้ได้ 2 ร้าน (13 พ.ย. 2569 บอสหนึ่งเลือก ก): ร้านลาบ LS (หน้าแรก) · ร้านก๋วยเตี๋ยว NS (ns/) — ENTITY มาจาก window.LAAB_ENTITY
   รหัสบัญชีทุกตัวต่อท้ายด้วยรหัสร้าน (SFX) เช่น 1010-LS / 1010-NS */
const SFX = "-" + ENTITY;
const IS_NS = ENTITY === "NS";
const SHOP = IS_NS ? "ร้านก๋วยเตี๋ยว" : "ร้านอีสาน/ลาบ";
const HOME = IS_NS ? "../" : "./";   // ลิงก์ไปหน้าอื่นในเว็บ (หน้า NS อยู่ในโฟลเดอร์ ns/)

/* ═══════════════════════════════════════════════════════════
   หน้าจอบันทึกรายวัน ร้านลาบ (LS) — v15 (ต่อ Supabase)
   ตรงตามผังบัญชี laab_coa.xlsx และกฎแปลงรายการ

   หลักการใหญ่: อะไรที่บอสหนึ่งพิมพ์เอง ระบบห้ามแตะ
   ข้อมูลทั้งหมดเก็บใน Supabase (ฐานข้อมูลกลาง) แทน localStorage
   ต้องต่อเน็ตตอนใช้งาน — พนักงาน 3 คนใช้พร้อมกันได้ ข้อมูลซิงค์กัน
   ═══════════════════════════════════════════════════════════ */

/* ── วิธีจ่าย → บัญชีที่เครดิต (กฎข้อ 7-9, 13) ── */
const PAY = {
  cash:     { label: "สด",        code: `1010${SFX}`, out: true  },
  transfer: { label: "โอน",       code: `1020${SFX}`, out: false },
  credit:   { label: "เชื่อ",     code: `2010${SFX}`, out: false },
  ...(IS_NS ? {} : { ns: { label: "ก๋วยเตี๋ยว", code: `2100${SFX}`, out: false } }),   // ซื้อค้างร้านก๋วยเตี๋ยว — มีแต่ร้านลาบ
};
const PAY_KEYS = Object.keys(PAY);
const NS = "ร้านก๋วยเตี๋ยว";

/* แปลงวิธีจ่ายระหว่างโค้ดหน้าจอ (cash/transfer/credit/ns) ↔ ค่าที่เก็บใน Supabase (…/intercompany) */
const PAY2DB = { cash: "cash", transfer: "transfer", credit: "credit", ns: "intercompany" };
const DB2PAY = { cash: "cash", transfer: "transfer", credit: "credit", intercompany: "ns" };

/* ── 17 หมวด จัดเป็น 4 กลุ่ม (ปรับ 30 ส.ค. 2569 จากตารางรายจ่ายจริง — ยกเลิกหมวด "จิปาถะ" รวม) ── */
const CATS = {
  meat:   { label: "ค่าเนื้อ",             code: `5010${SFX}`, name: "ต้นทุนเนื้อสัตว์",              grp: "food",  box: "food" },
  veg:    { label: "ค่าผัก",               code: `5020${SFX}`, name: "ต้นทุนผัก",                     grp: "food",  box: "food" },
  market: { label: "ค่าเครื่องปรุง/ของแห้ง", code: `5030${SFX}`, name: "ต้นทุนเครื่องปรุง/ของแห้ง",     grp: "food",  box: "food" },
  rice:   { label: "ค่าข้าว/แป้ง",         code: `5050${SFX}`, name: "ต้นทุนข้าว/แป้ง",               grp: "food",  box: "food" },

  bev:    { label: "ค่าเครื่องดื่ม (ไม่มีแอลกอฮอล์)", code: `5040${SFX}`, name: "ต้นทุนเครื่องดื่ม(ไม่มีแอลกอฮอล์)", grp: "bev", box: "bev" },
  beer:   { label: "ค่าเครื่องดื่มแอลกอฮอล์", code: `5060${SFX}`, name: "ต้นทุนเครื่องดื่มแอลกอฮอล์",    grp: "bev",   box: "bev" },
  ice:    { label: "ค่าน้ำแข็ง",           code: `5070${SFX}`, name: "ต้นทุนน้ำแข็ง",                  grp: "bev",   box: "bev" },

  bag:    { label: "ถุง/กล่อง",            code: `6210${SFX}`, name: "ค่าถุงพลาสติก/กล่องใส่อาหาร",   grp: "ops",   box: "pack" },
  cup:    { label: "แก้ว/ชาม",             code: `6220${SFX}`, name: "ค่าแก้ว/ชาม",                   grp: "ops",   box: "pack" },
  straw:  { label: "หลอด/ช้อน/ตะเกียบ",    code: `6230${SFX}`, name: "ค่าหลอด/ช้อน/ตะเกียบ",         grp: "ops",   box: "pack" },
  tissue: { label: "ทิชชู",                code: `6240${SFX}`, name: "ค่าทิชชู/กระดาษเช็ดปาก",        grp: "ops",   box: "pack" },
  clean:  { label: "น้ำยาล้างจาน/ของใช้",  code: `6250${SFX}`, name: "ค่าน้ำยาล้างจาน/ทำความสะอาด",   grp: "ops",  box: "pack" },

  wage:   { label: "ค่าแรงคนงาน",          code: `6010${SFX}`, name: "ค่าแรงคนงาน",                   grp: "labor", box: "daily" },
  meal:   { label: "ค่าข้าวพนักงาน",       code: `6020${SFX}`, name: "ค่าข้าวพนักงาน",                grp: "labor", box: "daily" },
  fuel:   { label: "ค่าน้ำมัน/ขนส่ง",      code: `6510${SFX}`, name: "ค่าขนส่ง/ค่าน้ำมัน",            grp: "ops",   box: "daily" },
  gas:    { label: "ค่าแก๊ส",              code: `6140${SFX}`, name: "ค่าแก๊ส",                       grp: "ops",   box: "daily" },
  rentEq: { label: "ค่าเช่าอุปกรณ์/เต็น",  code: `6115${SFX}`, name: "ค่าเช่าอุปกรณ์/เต็น",           grp: "ops",   box: "daily" },
  misc:   { label: "ค่าใช้จ่ายเบ็ดเตล็ด",  code: `6900${SFX}`, name: "ค่าใช้จ่ายเบ็ดเตล็ด",           grp: "ops",   box: "daily" },
  /* ร้านก๋วยเตี๋ยว: ลูกชิ้นที่เอาจากเกดไปขาย Grab จ่ายเงินสดให้เกด (ฝั่งเกดนับเป็นยอดขายจากจำนวนไม้อยู่แล้ว ไม่ลงซ้ำ) */
  ...(IS_NS ? { gbk: { label: "ลูกชิ้น Grab (จ่ายเกด)", code: `5080${SFX}`, name: "ต้นทุนลูกชิ้น (ซื้อจากเกดขาย Grab)", grp: "food", box: "food" } } : {}),
};
const CAT_BY_CODE = Object.fromEntries(Object.entries(CATS).map(([k, v]) => [v.code, k]));

/* ── 9 บัญชีค่าใช้จ่ายรายเดือน (นอกเหนือรายวัน) — ปิดยอดเป็นก้อนตอนสิ้นเดือน ── */
const MONTHLY_ACCS = [
  { code: `6110${SFX}`, label: "ค่าเช่าร้าน" },
  { code: `6120${SFX}`, label: "ค่าไฟฟ้า" },
  { code: `6130${SFX}`, label: "ค่าน้ำประปา" },
  { code: `6310${SFX}`, label: "ค่าบริการเครื่อง POS" },
  { code: `6320${SFX}`, label: "ค่าอินเทอร์เน็ต/โทรศัพท์" },
  { code: `6410${SFX}`, label: "ค่าซ่อมแซมและบำรุงรักษา" },
  { code: `6030${SFX}`, label: "ค่าสวัสดิการพนักงาน" },
  { code: `6340${SFX}`, label: "ค่าการตลาด/โฆษณา" },
  /* 30 พ.ย. 2569: ค่า Subscribe (มีบัญชีเฉพาะร้านก๋วยเตี๋ยว) — ยอด = ผลรวมรายการย่อยที่กรอกในคลังกลาง เมนู คชจ.คงที่ */
  ...(ENTITY === "NS" ? [{ code: `6350${SFX}`, label: "ค่า Subscribe (iCloud, ChatGPT ฯลฯ)" }] : []),
  /* 6 ธ.ค. 2569: กรอกที่ คชจ.คงที่ (คลังกลาง) — ต้องอยู่ในรายการนี้ด้วย ไม่งั้นกด "ปิดยอด" หน้าร้านแล้วยอดหายจากใบ ME */
  { code: `6360${SFX}`, label: "ค่าทำบัญชี" },
  { code: `6370${SFX}`, label: "ภาษีสรรพสามิต" },
  /* 14 ธ.ค. 2569: หัวข้อ "ภาษี / ค่าธรรมเนียม" ใน คชจ.คงที่ (sql/36_garbage_taxes.sql) — เหตุผลเดียวกับข้างบน */
  { code: `6371${SFX}`, label: "ภาษีป้าย" },
  { code: `6372${SFX}`, label: "ภาษีที่ดินและสิ่งปลูกสร้าง" },
  { code: `6373${SFX}`, label: "ค่าต่อใบอนุญาต (อย. ฯลฯ)" },
  { code: `6374${SFX}`, label: "ค่าประกันสังคม" },
  { code: `6390${SFX}`, label: "ค่าปรับ" },
];

/* ── สรุปรายเดือนตาม cost_group (แทนที่ชีต "กำไรก่อนภาษี" ใน Excel เดิม) ── */
const COST_GROUP_LABEL = {
  food: "ต้นทุนอาหาร/เครื่องดื่ม",
  labor: "ค่าแรง",
  occupancy: "ค่าเช่า/สถานที่",
  marketing: "การตลาด/โฆษณา",
  transport: "ค่าขนส่ง/น้ำมัน",
  waste_misc: "ค่าใช้จ่ายทั่วไป (น้ำ/ไฟ/POS/เน็ต/ซ่อมแซม/เบ็ดเตล็ด)",
  platform_fee: "ค่าคอมมิชชั่นแพลตฟอร์ม",
};
const COST_GROUP_ORDER = ["food", "labor", "occupancy", "marketing", "transport", "waste_misc", "platform_fee"];
const OPEX_GROUPS = COST_GROUP_ORDER.filter((g) => g !== "food" && g !== "labor");

const BOXES = [
  { key: "food",  title: "วัตถุดิบอาหาร — ซื้อทุกวัน",  hint: "เนื้อ ผัก เครื่องปรุง ข้าว/แป้ง" },
  { key: "bev",   title: "เครื่องดื่ม/น้ำแข็ง",          hint: "เครื่องดื่ม แอลกอฮอล์ น้ำแข็ง" },
  { key: "pack",  title: "บรรจุภัณฑ์และของใช้",         hint: "ซื้อเป็นครั้ง ไม่ใช่ทุกวัน" },
  { key: "daily", title: "ค่าใช้จ่ายดำเนินงาน",         hint: "ค่าแรง ค่าข้าวพนักงาน ค่าน้ำมัน ค่าแก๊ส ค่าเช่าอุปกรณ์ เบ็ดเตล็ด" },
];
const catsIn = (box) => Object.keys(CATS).filter((c) => CATS[c].box === box);
/* ตั้งแต่ 1 ธ.ค. 2569 ซื้อของกรอกที่หน้าคลังกลางที่เดียว → หมวดซื้อของหน้าร้านดูอย่างเดียว
   (ค่าแรง/ข้าวพนักงาน/น้ำมัน/แก๊ส/เช่าอุปกรณ์/เบ็ดเตล็ด และ "ลูกชิ้น Grab จ่ายเกด" ยังกรอกได้ · วันก่อน 1 ธ.ค. ไม่เปลี่ยน) */
const WH_ONLY_FROM = "2026-12-01";
/* 19 ธ.ค. 2569 (บอสหนึ่ง ก2 ข1 "แก้เลย"): ร้านลาบ/ก๋วยเตี๋ยว มี 3 บัญชีธนาคาร — ลูกค้าโอน 1020 · Grab 1021 · ไทยช่วยไทย 1022
   Grab/ไทยช่วยไทยโอนเข้า ลงบัญชีของตัวเองตั้งแต่ 1 ธ.ค. 2569 (ก่อนหน้านั้นคง 1020) · ถอนเข้าลิ้นชัก/ถอนออก เลือกบัญชีได้ */
const BANK_SPLIT_FROM = "2026-12-01";
/* ยอด Grab ตามรอบร้าน 16:00–04:00 (20 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 03:39 · DB 52) — ตั้งแต่รอบร้าน 19 ธ.ค. 2569
   อีเมล Grab = ยอดทั้งวันตามปฏิทิน · ตอนปิดร้านจดยอด "วันนี้" ในแอป Grab (= หลังเที่ยงคืนของรอบนี้) · ทั้งคู่หลังหักค่าคอม
   ยอด Grab รอบร้าน D = อีเมล(D) − หลังเที่ยงคืน(D−1) + หลังเที่ยงคืน(D) · วันก่อนเริ่มใช้ หลังเที่ยงคืน = 0 */
const GRAB_SPLIT_FROM = "2026-12-19";
const BANK_ACCS = [["main", "บัญชีลูกค้าโอน", "1020"], ["grab", "บัญชี Grab", "1021"], ["thai", "บัญชีไทยช่วยไทย", "1022"]];
const bankAcc = (from) => (BANK_ACCS.find((b) => b[0] === from) || BANK_ACCS[0])[2];
const WH_ONLY_BOXES = ["food", "bev", "pack"];
/* 18 ธ.ค. 2569 บอสหนึ่ง "แก้เลย": ตั้งแต่ 1 ธ.ค. น้ำมัน/แก๊ส/เช่าอุปกรณ์/เบ็ดเตล็ด ก็ลงที่หน้ารายจ่ายคลังกลางที่เดียว (ไม่มีใครกรอกที่ร้านเลย) */
/* 18 ธ.ค. 2569 เย็น "แก้เลย": ค่าข้าวพนักงานก็ย้ายไปหมวดใหม่หน้ารายจ่ายคลังกลาง (wh-src/sql/44) */
const WH_ONLY_DAILY = ["meal", "fuel", "gas", "rentEq", "misc"];
const isWhOnlyCat = (c, d) => d >= WH_ONLY_FROM && c !== "gbk" && (WH_ONLY_BOXES.includes(CATS[c].box) || WH_ONLY_DAILY.includes(c));

const ACC = {
  [`1010${SFX}`]: "เงินสดในร้าน",
  [`1020${SFX}`]: "เงินฝากธนาคาร",
  [`1030${SFX}`]: "ลูกหนี้ Grab",
  [`1031${SFX}`]: "ลูกหนี้ไทยช่วยไทย",
  [`1032${SFX}`]: "ลูกหนี้พนักงาน (เงินเบิกล่วงหน้า)",
  [`2010${SFX}`]: "เจ้าหนี้การค้า",
  [`2100${SFX}`]: "เจ้าหนี้ระหว่างกิจการ (ร้านก๋วยเตี๋ยว)",
  [`4010${SFX}`]: "รายได้ขาย-เงินสด",
  [`4020${SFX}`]: "รายได้ขาย-เงินโอน",
  [`4030${SFX}`]: "รายได้ขาย-Grab",
  [`4040${SFX}`]: "รายได้ขาย-ไทยช่วยไทย",
  [`6330${SFX}`]: "ค่าคอมมิชชั่นแพลตฟอร์ม",
  [`3020${SFX}`]: IS_NS ? "ส่งเงินเข้ากองกลาง/ถอนใช้ส่วนตัว" : "ถอนใช้ส่วนตัว/ส่งเข้ากองกลาง",
};
const accName = (c) => ACC[c] || Object.values(CATS).find((x) => x.code === c)?.name || MONTHLY_ACCS.find((x) => x.code === c)?.label || c;

/* ═══════════ helper (คำนวณ — เหมือนเดิมทุกจุด ไม่เปลี่ยน) ═══════════ */
const A = (x) => { const n = Number(x); return Number.isFinite(n) ? n : 0; };
const r2 = (n) => Math.round(n * 100) / 100;
const s2 = (n) => String(r2(n));
const has = (v) => v !== "" && v !== null && v !== undefined && v !== "-";
const money = (n) => {
  const v = r2(n);
  return v.toLocaleString("th-TH", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
};
const dec = (n) => r2(n).toLocaleString("th-TH", { maximumFractionDigits: 2 });
const pct = (n, d) => (d > 0 ? ((n / d) * 100).toFixed(1) + "%" : "—");
const numStr = (s) => {
  let v = String(s).replace(/[^0-9.\-]/g, "");
  const neg = v.startsWith("-");
  v = v.replace(/-/g, "");
  const i = v.indexOf(".");
  if (i !== -1) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/\./g, "").slice(0, 2);
  return (neg ? "-" : "") + v;
};

const THMON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const parts = (d) => { const [y, m, dd] = String(d).split("-").map(Number); return { y: y + 543, m, d: dd }; };
const thDate = (d) => { const p = parts(d); return `${p.d} ${THMON[p.m - 1]} ${p.y}`; };
const addDaysStr = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);   // 18 ธ.ค. 2569
const jeNo = (d) => { const p = parts(d); return `RJ-${String(p.y).slice(2)}${String(p.m).padStart(2, "0")}${String(p.d).padStart(2, "0")}`; };
const todayISO = () => {
  const t = new Date();
  const y = t.getFullYear();
  const m = String(t.getMonth() + 1).padStart(2, "0");
  const d = String(t.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};
const shiftDateISO = (d, n) => {
  const [y, m, dd] = String(d).split("-").map(Number);
  const dt = new Date(y, m - 1, dd + n);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
};
const daysBetween = (fromISO, toISO) => {
  const out = [];
  let d = fromISO;
  let guard = 0;
  while (d <= toISO && guard < 3660) { out.push(d); d = shiftDateISO(d, 1); guard++; }
  return out;
};

/* ── เดือน (period = "YYYY-MM") สำหรับปิดยอดค่าแรงรายเดือน ── */
const monthOf = (d) => String(d).slice(0, 7);
const monthEnd = (period) => {
  const [y, m] = period.split("-").map(Number);
  return `${period}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
};
const thMonth = (period) => { const [y, m] = period.split("-").map(Number); return `${THMON[m - 1]} ${y + 543}`; };
const prNo = (period) => { const [y, m] = period.split("-").map(Number); return `PR-${String(y + 543).slice(2)}${String(m).padStart(2, "0")}`; };
const meNo = (period) => { const [y, m] = period.split("-").map(Number); return `ME-${String(y + 543).slice(2)}${String(m).padStart(2, "0")}`; };
const shiftMonth = (period, n) => {
  const [y, m] = period.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

const TKEY = { qty: "tq", rate: "tr", amt: "ta" };
const blankRow = (vendor) => ({ qty: "", rate: "", amt: "", tq: false, tr: false, ta: false, vendor, pay: "" });
const freshDay = () => ({ rows: {}, rev: { cash: "", transfer: "", grab: "", thai: "" }, cashOpen: "", cashCount: "", cashOut: "", cashOutTo: "pool", grabIn: "", thaiIn: "", bankWd: "", bankOpen: "", bankClose: "", bankPays: {}, bankItems: [], bankOut: "", bankWdFrom: "main", bankOutFrom: "main", bankOutTo: "", grabAfter: "", grabEmail: "", closed: false, locked: false });

/* หัวใจของ v15 — ระบบแก้ได้เฉพาะช่องที่ตัวเองเป็นเจ้าของ (เหมือนเดิม ไม่เปลี่ยน) */
const recalc = (r) => {
  if (!r.ta) {
    r.amt = has(r.qty) && has(r.rate) ? s2(A(r.qty) * A(r.rate)) : "";
  } else if (!r.tr) {
    if (has(r.qty) && A(r.qty) !== 0) r.rate = s2(A(r.amt) / A(r.qty));
  }
  return r;
};
const isConflict = (r) =>
  r.tq && r.tr && r.ta && has(r.qty) && has(r.rate) && has(r.amt) &&
  Math.abs(A(r.qty) * A(r.rate) - A(r.amt)) > 0.005;

const THRESHOLD = 0.10;

/* ═══════════════════════════════════════════════════════════
   ═══════════ ชั้นเก็บข้อมูล — Supabase ═══════════
   แทนที่ localStorage เดิมทั้งหมด ต้องต่อเน็ตเวลาใช้งาน
   ═══════════════════════════════════════════════════════════ */
const REV_CHANNEL_DB = { cash: "cash", transfer: "transfer", grab: "grab", thai: "thaichuaithai" };
const REV_CHANNEL_APP = { cash: "cash", transfer: "transfer", grab: "grab", thaichuaithai: "thai" };

async function fetchCatalog() {
  const { data, error } = await supabase.from("items")
    .select("id,account_code,name,unit,default_vendor_name,is_active,sort_order")
    .eq("entity", ENTITY)
    .order("sort_order", { ascending: true, nullsFirst: false })
    .order("name");
  if (error) throw error;
  return data.map((r) => ({
    id: r.id,
    name: r.name,
    cat: CAT_BY_CODE[r.account_code] || "meat",
    unit: r.unit,
    vendor: r.default_vendor_name || "—",
    off: !r.is_active,
    ord: r.sort_order,
  }));
}

async function fetchVendors() {
  const { data, error } = await supabase.from("stores").select("name,default_payment_method").eq("entity", ENTITY);
  if (error) throw error;
  const v = {};
  data.forEach((r) => { v[r.name] = DB2PAY[r.default_payment_method] || "cash"; });
  return v;
}

async function fetchGrabPct() {
  const { data, error } = await supabase.from("settings").select("grab_commission_pct").eq("entity", ENTITY).maybeSingle();
  if (error) throw error;
  return data ? String(data.grab_commission_pct) : "10";
}

async function fetchDay(date) {
  await savesIdle();
  const [pr, sr, cr] = await Promise.all([
    supabase.from("daily_purchases")
      .select("item_id,qty,unit_price,amount,qty_manual,price_manual,amount_manual,vendor_name,payment_method_override")
      .eq("entity", ENTITY).eq("purchase_date", date),
    supabase.from("daily_sales").select("channel,amount").eq("entity", ENTITY).eq("sale_date", date),
    supabase.from("cash_counts").select("opening_cash,counted_cash,is_closed,is_locked,cash_out,cash_out_to,grab_in,thai_in,bank_withdraw,bank_open,bank_close,bank_other,bank_other_note,bank_pays,bank_items,bank_out,bank_withdraw_from,bank_out_from,bank_out_to,grab_after,grab_email")
      .eq("entity", ENTITY).eq("count_date", date).maybeSingle(),
  ]);
  if (pr.error) throw pr.error;
  if (sr.error) throw sr.error;
  if (cr.error) throw cr.error;

  const rows = {};
  (pr.data || []).forEach((p) => {
    rows[p.item_id] = {
      qty: p.qty != null ? String(p.qty) : "",
      rate: p.unit_price != null ? String(p.unit_price) : "",
      amt: p.amount != null ? String(p.amount) : "",
      tq: !!p.qty_manual, tr: !!p.price_manual, ta: !!p.amount_manual,
      vendor: p.vendor_name || "—",
      pay: p.payment_method_override ? (DB2PAY[p.payment_method_override] || "") : "",
    };
  });
  const rev = { cash: "", transfer: "", grab: "", thai: "" };
  (sr.data || []).forEach((s) => {
    const k = REV_CHANNEL_APP[s.channel];
    if (k) rev[k] = s.amount != null ? String(s.amount) : "";
  });
  const cash = cr.data;
  return {
    rows, rev,
    cashOpen: cash && cash.opening_cash != null ? String(cash.opening_cash) : "",
    cashCount: cash && cash.counted_cash != null ? String(cash.counted_cash) : "",
    cashOut: cash && A(cash.cash_out) ? String(cash.cash_out) : "",
    cashOutTo: (cash && cash.cash_out_to) || "pool",
    grabIn: cash && A(cash.grab_in) ? String(cash.grab_in) : "",
    thaiIn: cash && A(cash.thai_in) ? String(cash.thai_in) : "",
    bankWd: cash && A(cash.bank_withdraw) ? String(cash.bank_withdraw) : "",
    /* ยอดโอนคิดจากยอดธนาคาร (18 ธ.ค. 2569 DB 45) */
    bankOpen: cash && cash.bank_open != null ? String(cash.bank_open) : "",
    bankClose: cash && cash.bank_close != null ? String(cash.bank_close) : "",
    /* 19 ธ.ค. 2569 DB 47: โอนจ่ายจริงต่อร้านค้า + รายการธนาคารอื่นๆ (bank_other เดิมยังไม่มีใครกรอก → แปลงเป็นรายการ "อื่นๆ") */
    bankPays: Object.fromEntries(Object.entries((cash && cash.bank_pays) || {}).map(([k, v]) => [k, String(v)])),
    bankItems: ((cash && cash.bank_items) || []).length ? cash.bank_items.map((x) => ({ t: x.t || "other", amt: String(x.amt ?? ""), note: x.note || "" }))
      : cash && A(cash.bank_other) ? [{ t: "other", amt: String(cash.bank_other), note: cash.bank_other_note || "" }] : [],
    bankOut: cash && A(cash.bank_out) ? String(cash.bank_out) : "",
    bankWdFrom: (cash && cash.bank_withdraw_from) || "main",   // 19 ธ.ค. 2569 DB 46: ถอนจากบัญชีไหน
    bankOutFrom: (cash && cash.bank_out_from) || "main",
    bankOutTo: (cash && cash.bank_out_to) || "",   // 20 ธ.ค. 2569 DB 55: ถอนออกไปบัญชีส่วนตัวไหน (ว่าง = เงินสดเข้ากองกลาง)
    grabAfter: cash && cash.grab_after != null ? String(cash.grab_after) : "",   // 20 ธ.ค. 2569 DB 52
    grabEmail: cash && cash.grab_email != null ? String(cash.grab_email) : "",
    closed: !!(cash && cash.is_closed),
    locked: !!(cash && cash.is_locked),   // 6 ธ.ค. 2569: ล็อกวัน (กรอกเงินนับจริงแล้ว)
  };
}

async function fetchPrevOf(date, catalog) {
  const { data, error } = await supabase.rpc("get_prev_purchases", { p_entity: ENTITY, p_date: date });
  if (error) throw error;
  const byItem = {};
  (data || []).forEach((r) => { byItem[r.item_id] = r; });
  const map = {};
  catalog.forEach((it) => {
    const r = byItem[it.id];
    map[it.id] = r
      ? { rate: String(r.unit_price), qty: String(r.qty || ""), vendor: r.vendor_name || it.vendor,
          pay: r.payment_method_override ? (DB2PAY[r.payment_method_override] || "") : "", when: r.purchase_date }
      : { rate: "", qty: "", vendor: it.vendor, pay: "", when: null };
  });
  return map;
}

async function fetchVendorHistoryDB(itemId) {
  const { data, error } = await supabase.from("daily_purchases")
    .select("vendor_name, unit_price, purchase_date")
    .eq("entity", ENTITY).eq("item_id", itemId)
    .not("unit_price", "is", null).not("vendor_name", "is", null)
    .order("purchase_date", { ascending: false });
  if (error) throw error;
  const seen = new Set(); const out = [];
  for (const r of (data || [])) {
    const v = r.vendor_name;
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push({ vendor: v, price: Number(r.unit_price), when: r.purchase_date });
    if (out.length >= 6) break;
  }
  return out;
}

async function fetchPrevCash(date) {
  const { data, error } = await supabase.from("cash_counts").select("counted_cash,count_date")
    .eq("entity", ENTITY).lt("count_date", date).not("counted_cash", "is", null)
    .order("count_date", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return data ? { v: String(data.counted_cash), when: data.count_date } : null;
}

/* ยอดธนาคารตอนปิดร้านครั้งล่าสุดก่อนวันนี้ (18 ธ.ค. 2569) — ใช้เป็นยอดตั้งต้นของวันนี้ */
async function fetchPrevBank(date) {
  const { data, error } = await supabase.from("cash_counts").select("bank_close,count_date")
    .eq("entity", ENTITY).lt("count_date", date).not("bank_close", "is", null)
    .order("count_date", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return data ? { v: A(data.bank_close), when: data.count_date } : null;
}

/* Grab หลังเที่ยงคืนของรอบร้านเมื่อวาน (20 ธ.ค. 2569) — ก่อนวันเริ่มใช้ = 0 · ยังไม่จด = null */
async function fetchPrevGrab(date) {
  const p = addDaysStr(date, -1);
  const { data, error } = await supabase.from("cash_counts").select("grab_after").eq("entity", ENTITY).eq("count_date", p).maybeSingle();
  if (error) throw error;
  const v = data && data.grab_after != null ? A(data.grab_after) : null;
  /* 20 ธ.ค. 2569 19:38 บอสหนึ่ง "แก้เลย": วันก่อนเริ่มใช้ ถ้ามียอดหลังเที่ยงคืนเก็บไว้ (เช่น 18 ธ.ค. = 2,680.75) ใช้ตัวนั้น · ไม่มี = 0 เหมือนเดิม */
  if (p < GRAB_SPLIT_FROM) return v != null ? { d: p, v, start: false } : { d: p, v: 0, start: true };
  return { d: p, v, start: false };
}

async function fetchSavedDatesSummary() {
  /* ดึงทีละหน้า (fetchAllRows) — Supabase ส่งกลับครั้งละไม่เกิน 1000 แถว ถ้าดึงครั้งเดียววันเก่าๆ จะหายจากรายการ */
  const [prData, srData, crData] = await Promise.all([
    fetchAllRows(() => supabase.from("daily_purchases").select("purchase_date,amount").eq("entity", ENTITY).order("purchase_date").order("id")),
    fetchAllRows(() => supabase.from("daily_sales").select("sale_date,amount").eq("entity", ENTITY).order("sale_date").order("id")),
    fetchAllRows(() => supabase.from("cash_counts").select("count_date,is_closed").eq("entity", ENTITY).order("count_date").order("id")),
  ]);
  const pr = { data: prData }, sr = { data: srData }, cr = { data: crData };
  const map = {};
  const get = (d) => (map[d] || (map[d] = { d, inn: 0, outn: 0, closed: false }));
  (pr.data || []).forEach((r) => { get(r.purchase_date).outn += A(r.amount); });
  (sr.data || []).forEach((r) => { get(r.sale_date).inn += A(r.amount); });
  (cr.data || []).forEach((r) => { get(r.count_date).closed = !!r.is_closed; });
  return Object.values(map).sort((a, b) => (a.d < b.d ? 1 : -1));
}

/* ใบสำคัญที่ลงวันที่เดียวกันได้ แต่ไม่ได้มาจากหน้าบันทึกรายวัน — ห้ามลบ/เขียนทับจากหน้ารายวัน */
const NON_DAY_SOURCES = "(payroll,monthly_expense,ap_payment,wh_purchase,wh_pay,wh_draw,shop_count,wage_ic,vat_accrual,vat_payment,bank_move,monthly_pay,wh_sale_in)";   // vat_* = ตั้ง/จ่าย VAT จากหน้าคลังกลาง (21 ธ.ค. 2569: เดิมหน้ารายวันลบใบจ่าย VAT ของก๋วยเตี๋ยว 15 ธ.ค. ทิ้ง)
//   // wage_ic = ลิ้นชักร้านนี้จ่ายค่าแรงแทนร้านอื่น (DB 49 · 19 ธ.ค. 2569) // wh_* = จากหน้าซื้อของ/คลังกลาง (ลบวันร้านลาบต้องไม่ลบ) · shop_count = ใบปรับต้นทุนจากการนับของเหลือ (15 ธ.ค. 2569)
/* ใบปรับยอดที่ลงมือ (เลขใบขึ้นต้น IC-) ห้ามหน้ารายวันลบ/เขียนทับ ไม่ว่า source_type อะไร */
const MANUAL_VOUCHER = "IC-%";

async function deleteDayDB(date) {
  await savesIdle();
  await Promise.all([
    supabase.from("daily_purchases").delete().eq("entity", ENTITY).eq("purchase_date", date),
    supabase.from("daily_sales").delete().eq("entity", ENTITY).eq("sale_date", date),
    supabase.from("cash_counts").delete().eq("entity", ENTITY).eq("count_date", date),
    supabase.from("staff_attendance").delete().eq("entity", ENTITY).eq("work_date", date),
    supabase.from("staff_advances").delete().eq("entity", ENTITY).eq("advance_date", date),
    supabase.from("staff_wage_payments").delete().eq("entity", ENTITY).eq("pay_date", date),
    /* ใบที่ไม่ใช่ข้อมูลของ "วัน" ไม่ลบไปพร้อมกัน — ค่าแรงรายเดือน (PR) / ค่าใช้จ่ายรายเดือน (ME) ที่ลงวันสิ้นเดือน
       จัดการที่หน้าปิดยอดของมันเอง · ใบจ่ายชำระเจ้าหนี้ (PV) จัดการที่หน้าเจ้าหนี้ */
    supabase.from("journal_entries").delete().eq("entity", ENTITY).eq("entry_date", date).not("source_type", "in", NON_DAY_SOURCES).not("voucher_no", "like", MANUAL_VOUCHER),
  ]);
}

/* ── เผื่อกดลบผิด: ก่อนลบจริงให้ดึงข้อมูลทั้งวันมาเก็บไว้ก่อน แล้วค่อยลบ ── */
async function fetchDayRaw(date) {
  await savesIdle();
  const [pr, sr, cr, jer, ar, adv, wp] = await Promise.all([
    supabase.from("daily_purchases").select("*").eq("entity", ENTITY).eq("purchase_date", date),
    supabase.from("daily_sales").select("*").eq("entity", ENTITY).eq("sale_date", date),
    supabase.from("cash_counts").select("*").eq("entity", ENTITY).eq("count_date", date),
    supabase.from("journal_entries").select("*, journal_lines(*)").eq("entity", ENTITY).eq("entry_date", date).not("source_type", "in", NON_DAY_SOURCES).not("voucher_no", "like", MANUAL_VOUCHER),
    supabase.from("staff_attendance").select("*").eq("entity", ENTITY).eq("work_date", date),
    supabase.from("staff_advances").select("*").eq("entity", ENTITY).eq("advance_date", date),
    supabase.from("staff_wage_payments").select("*").eq("entity", ENTITY).eq("pay_date", date),
  ]);
  if (wp.error) throw wp.error;
  if (pr.error) throw pr.error;
  if (sr.error) throw sr.error;
  if (cr.error) throw cr.error;
  if (jer.error) throw jer.error;
  if (ar.error) throw ar.error;
  if (adv.error) throw adv.error;
  return {
    purchases: pr.data || [], sales: sr.data || [], cash: cr.data || [], journals: jer.data || [],
    attendance: ar.data || [], advances: adv.data || [], wagePays: wp.data || [],
  };
}

/* กู้คืนข้อมูลที่เพิ่งลบไป (เลิกทำ) — เขียนแถวเดิมกลับเข้าไปด้วย id เดิม
   ใส่ journal_entries/journal_lines ก่อน กันกรณีตารางอื่นอ้างอิง journal_entry_id อยู่ */
async function restoreDayDB(snapshot) {
  const { purchases, sales, cash, journals, attendance = [], advances = [], wagePays = [] } = snapshot;
  for (const je of journals) {
    const { journal_lines, ...entry } = je;
    const { error: e1 } = await supabase.from("journal_entries").insert(entry);
    if (e1) throw e1;
    if (journal_lines && journal_lines.length) {
      const { error: e2 } = await supabase.from("journal_lines").insert(journal_lines);
      if (e2) throw e2;
    }
  }
  if (purchases.length) { const { error } = await supabase.from("daily_purchases").insert(purchases); if (error) throw error; }
  if (sales.length) { const { error } = await supabase.from("daily_sales").insert(sales); if (error) throw error; }
  if (cash.length) { const { error } = await supabase.from("cash_counts").insert(cash); if (error) throw error; }
  if (attendance.length) { const { error } = await supabase.from("staff_attendance").insert(attendance); if (error) throw error; }
  if (advances.length) { const { error } = await supabase.from("staff_advances").insert(advances); if (error) throw error; }
  if (wagePays.length) { const { error } = await supabase.from("staff_wage_payments").insert(wagePays); if (error) throw error; }
}

async function saveRowDB(date, itemId, r) {
  const payload = {
    entity: ENTITY, purchase_date: date, item_id: itemId,
    qty: has(r.qty) ? A(r.qty) : null,
    unit_price: has(r.rate) ? A(r.rate) : null,
    amount: has(r.amt) ? A(r.amt) : null,
    qty_manual: !!r.tq, price_manual: !!r.tr, amount_manual: !!r.ta,
    vendor_name: r.vendor || "—",
    payment_method_override: r.pay ? PAY2DB[r.pay] : null,
    updated_at: new Date().toISOString(),
  };
  await queueSave(`row|${date}|${itemId}`, payload, async (v) => {
    const { error } = await supabase.from("daily_purchases").upsert(v, { onConflict: "entity,purchase_date,item_id" });
    if (error) throw error;
  });
}

async function saveRevDB(date, channel, amount, grabPct) {
  const payload = { entity: ENTITY, sale_date: date, channel: REV_CHANNEL_DB[channel], amount: A(amount) };
  if (channel === "grab") {
    payload.commission_pct = A(grabPct);
    payload.commission_amount = r2(A(amount) * A(grabPct) / 100);
  }
  await queueSave(`rev|${date}|${channel}`, payload, async (v) => {
    const { error } = await supabase.from("daily_sales").upsert(v, { onConflict: "entity,sale_date,channel" });
    if (error) throw error;
  });
}

async function saveCashDB(date, patch) {
  const payload = { entity: ENTITY, count_date: date, ...patch };
  if ("opening_cash" in payload && payload.opening_cash == null) payload.opening_cash = 0;   // ช่องว่าง = 0 (คอลัมน์ห้ามว่าง — เดิมบันทึกไม่ผ่าน เลขเก่าค้าง · 25 ธ.ค. 2569)
  await queueSave(`cash|${date}`, payload, async (v) => {
    const { error } = await supabase.from("cash_counts").upsert(v, { onConflict: "entity,count_date" });
    if (error) throw error;
  }, (old, cur) => ({ ...old, ...cur }));
}

async function upsertItemDB(it) {
  const account_code = CATS[it.cat].code;
  const payload = { entity: ENTITY, account_code, name: it.name, unit: it.unit, default_vendor_name: it.vendor, is_active: !it.off };
  if (typeof it.id === "string" && it.id.includes("-")) {
    const { error } = await supabase.from("items").update(payload).eq("id", it.id);
    if (error) throw error;
    return it.id;
  }
  const { data, error } = await supabase.from("items")
    .insert({ ...payload, sort_order: it.ord == null ? null : it.ord }).select("id").single();
  if (error) throw error;
  return data.id;
}

/* บันทึกลำดับรายการในหมวด — pairs = [[id, ลำดับที่], ...] */
async function saveItemOrderDB(pairs) {
  const results = await Promise.all(pairs.map(([id, o]) =>
    supabase.from("items").update({ sort_order: o }).eq("id", id).eq("entity", ENTITY)));
  const bad = results.find((r) => r.error);
  if (bad) throw bad.error;
}

async function deleteItemDB(id) {
  const { data: rows, error: eSel } = await supabase.from("daily_purchases")
    .select("id,qty,amount").eq("item_id", id);
  if (eSel) throw eSel;
  const hasReal = (rows || []).some((r) => (r.qty !== null && Number(r.qty) !== 0) || (r.amount !== null && Number(r.amount) !== 0));
  if (hasReal) throw new Error('ลบไม่ได้: รายการนี้มีประวัติการซื้อจริงอยู่ — ใช้ "เอาออก" ซ่อนแทน');
  if (rows && rows.length) {
    const { error: eDel1 } = await supabase.from("daily_purchases").delete().eq("item_id", id);
    if (eDel1) throw eDel1;
  }
  const { error: eDel2 } = await supabase.from("items").delete().eq("id", id);
  if (eDel2) throw eDel2;
}

async function upsertVendorDB(name, payKey) {
  const { error } = await supabase.from("stores")
    .upsert({ entity: ENTITY, name, default_payment_method: PAY2DB[payKey] || "cash" }, { onConflict: "entity,name" });
  if (error) throw error;
}

/* ── VAT: ร้านค้าที่จดทะเบียนภาษีมูลค่าเพิ่ม (ออกใบกำกับภาษีได้) ── */
async function fetchVendorVatList() {
  const { data, error } = await supabase.from("stores")
    .select("name,is_vat_registered").eq("entity", ENTITY).order("name");
  if (error) throw error;
  return (data || []).map((r) => ({ name: r.name, vat: !!r.is_vat_registered }));
}
async function setVendorVatDB(name, vat) {
  const { error } = await supabase.from("stores")
    .update({ is_vat_registered: vat }).eq("entity", ENTITY).eq("name", name);
  if (error) throw error;
}

async function setGrabPctDB(pct) {
  const { error } = await supabase.from("settings")
    .upsert({ entity: ENTITY, grab_commission_pct: A(pct) }, { onConflict: "entity" });
  if (error) throw error;
}

/* ═══════════════════════════════════════════════════════════
   ═══════════ พนักงาน · ค่าแรง · เงินเบิกล่วงหน้า ═══════════
   คนรายวัน  : เช็คชื่อ → ลงค่าแรงและจ่ายสดวันนั้นเลย
   คนรายเดือน: ไม่ต้องเช็คชื่อ → ลงค่าแรงตอนปิดยอดสิ้นเดือน
   เงินเบิกล่วงหน้า: ยังไม่ใช่ค่าแรง เก็บเป็นลูกหนี้ 1032 จนกว่าจะหักคืน
     (คนรายวัน: "มา·หักเบิก" ตารางค่าแรงหน้าคลังกลาง · คนรายเดือน: ตอนปิดยอดสิ้นเดือน)
   ═══════════════════════════════════════════════════════════ */
async function fetchEmployees() {
  const { data, error } = await supabase.from("employees")
    .select("id,name,pay_type,rate,is_active,sort_order").eq("entity", ENTITY).order("name");
  if (error) throw error;
  return (data || []).sort(empOrder);
}
/* ลำดับพนักงาน (15 ธ.ค. 2569 บอสหนึ่ง) — sort_order ก่อน (ปุ่ม ▲▼ ในจัดการพนักงาน) · ยังไม่มีลำดับ = ท้าย เรียงชื่อ */
function empOrder(a, b) {
  const x = a.sort_order ?? 1e9, y = b.sort_order ?? 1e9;
  return x - y || String(a.name || "").localeCompare(String(b.name || ""), "th");
}
// สลับคน i กับ i+dir แล้วเขียนลำดับใหม่ (10, 20, 30 …) เฉพาะคนที่เปลี่ยน · คืนรายชื่อเรียงใหม่
async function moveEmployeeDB(list, i, dir) {
  const j = i + dir;
  if (j < 0 || j >= list.length) return list;
  const arr = [...list]; [arr[i], arr[j]] = [arr[j], arr[i]];
  const out = arr.map((e, k) => ({ ...e, sort_order: (k + 1) * 10 }));
  const ch = out.filter((e, k) => arr[k].sort_order !== e.sort_order);
  for (const e of ch) {
    const { error } = await supabase.from("employees").update({ sort_order: e.sort_order }).eq("id", e.id);
    if (error) throw error;
  }
  return out;
}

async function upsertEmployeeDB(e) {
  const payload = { entity: ENTITY, name: e.name, pay_type: e.pay_type, rate: A(e.rate), is_active: e.is_active !== false };
  if (e.id) {
    const { error } = await supabase.from("employees").update(payload).eq("id", e.id);
    if (error) throw error;
    return e.id;
  }
  const { data, error } = await supabase.from("employees").insert(payload).select("id").single();
  if (error) throw error;
  return data.id;
}

async function fetchAttendance(date) {
  const { data, error } = await supabase.from("staff_attendance")
    .select("employee_id,amount").eq("entity", ENTITY).eq("work_date", date);
  if (error) throw error;
  const m = {};
  (data || []).forEach((r) => { m[r.employee_id] = r.amount != null ? String(r.amount) : ""; });
  return m;
}

async function saveAttendanceDB(date, employeeId, amount) {
  const { error } = await supabase.from("staff_attendance").upsert(
    { entity: ENTITY, work_date: date, employee_id: employeeId, amount: A(amount), updated_at: new Date().toISOString() },
    { onConflict: "entity,work_date,employee_id" });
  if (error) throw error;
}

/* ค่าแรงฝากไว้ (6 ธ.ค. 2569 บอสหนึ่ง "ตกลง"): บางวันจ่าย บางวันฝากไว้แล้วมารับวันหลัง
   ฝากไว้ = ค่าแรงยังเป็นรายจ่ายวันนั้น แต่ไม่ออกจากลิ้นชัก → ค้างจ่าย 2020 · มารับ (staff_wage_payments) = Dr 2020 / Cr 1010 */
async function fetchAttDeferred(date) {
  const { data, error } = await supabase.from("staff_attendance")
    .select("employee_id,deferred").eq("entity", ENTITY).eq("work_date", date);
  if (error) throw error;
  const m = {};
  (data || []).forEach((r) => { if (r.deferred) m[r.employee_id] = true; });
  return m;
}
/* ใช้ upsert (ใส่ยอดด้วย) ไม่ใช่ update — กันกรณีกดฝากไว้เร็วกว่าแถวเช็คชื่อจะบันทึกเสร็จ */
async function setAttDeferredDB(date, employeeId, amount, deferred) {
  const { error } = await supabase.from("staff_attendance").upsert(
    { entity: ENTITY, work_date: date, employee_id: employeeId, amount: A(amount), deferred, updated_at: new Date().toISOString() },
    { onConflict: "entity,work_date,employee_id" });
  if (error) throw error;
}
/* หักเบิก (8 ธ.ค. 2569 ตารางค่าแรงหน้าคลังกลาง): ค่าแรงวันนี้ส่วนที่หักคืนเงินเบิกล่วงหน้า — ไม่ออกลิ้นชัก · Dr 6010 / Cr 1032 */
async function fetchAttDed(date) {
  const { data, error } = await supabase.from("staff_attendance")
    .select("employee_id,advance_deducted").eq("entity", ENTITY).eq("work_date", date).gt("advance_deducted", 0);
  if (error) throw error;
  const m = {};
  (data || []).forEach((r) => { m[r.employee_id] = A(r.advance_deducted); });
  return m;
}
async function fetchWagePayOnDate(date) {
  const { data, error } = await supabase.from("staff_wage_payments")
    .select("id,employee_id,amount,note,is_offset").eq("entity", ENTITY).eq("pay_date", date).order("created_at");
  if (error) throw error;
  return data || [];
}
/* ยอดฝากค้างของแต่ละคน ถึงวันที่เลือก (ฝากทั้งหมด − มารับแล้ว) · ดึงทีละ 1,000 แถว + นับเทียบ */
async function fetchWageOwed(date) {
  const cnt = async (t, f) => { const { count, error } = await f(supabase.from(t).select("id", { count: "exact", head: true })); if (error) throw error; return count || 0; };
  const fa = (q) => q.eq("entity", ENTITY).eq("deferred", true).lte("work_date", date);
  const fp = (q) => q.eq("entity", ENTITY).lte("pay_date", date);
  const [a, p, na, np] = await Promise.all([
    fetchAllRows(() => fa(supabase.from("staff_attendance").select("id,employee_id,amount")).order("id")),
    fetchAllRows(() => fp(supabase.from("staff_wage_payments").select("id,employee_id,amount")).order("id")),
    cnt("staff_attendance", fa), cnt("staff_wage_payments", fp),
  ]);
  if (a.length !== na || p.length !== np) throw new Error(`ดึงยอดค่าแรงฝากไม่ครบ (${a.length}/${na}, ${p.length}/${np}) ลองโหลดใหม่`);
  const m = {};
  a.forEach((r) => { m[r.employee_id] = r2((m[r.employee_id] || 0) + A(r.amount)); });
  p.forEach((r) => { m[r.employee_id] = r2((m[r.employee_id] || 0) - A(r.amount)); });
  return m;
}
async function addWagePayDB(date, employeeId, amount) {
  const { data, error } = await supabase.from("staff_wage_payments")
    .insert({ entity: ENTITY, pay_date: date, employee_id: employeeId, amount: A(amount) }).select("id,employee_id,amount").single();
  if (error) throw error;
  return data;
}
async function removeWagePayDB(id) {
  const { error } = await supabase.from("staff_wage_payments").delete().eq("id", id);
  if (error) throw error;
}

async function removeAttendanceDB(date, employeeId) {
  const { error } = await supabase.from("staff_attendance").delete()
    .eq("entity", ENTITY).eq("work_date", date).eq("employee_id", employeeId);
  if (error) throw error;
}

/* ค่าแรงรายวันที่เช็คชื่อไว้ทั้งเดือน (ใช้โชว์ตอนปิดยอดเดือน — จ่ายไปแล้วรายวัน ไม่ลงซ้ำ) */
async function fetchAttendanceMonth(period) {
  const { data, error } = await supabase.from("staff_attendance")
    .select("employee_id,amount").eq("entity", ENTITY)
    .gte("work_date", period + "-01").lte("work_date", monthEnd(period));
  if (error) throw error;
  const m = {};
  (data || []).forEach((r) => { m[r.employee_id] = r2((m[r.employee_id] || 0) + A(r.amount)); });
  return m;
}

async function fetchAdvancesOnDate(date) {
  const { data, error } = await supabase.from("staff_advances")
    .select("id,employee_id,amount,payment_method,note,is_offset")
    .eq("entity", ENTITY).eq("advance_date", date).order("created_at");
  if (error) throw error;
  return data || [];
}

/* เงินเบิกที่ยังไม่ได้หักคืน (ทุกวัน ทุกเดือน) — ใช้เตือนและตั้งยอดหักตอนปิดเดือน */
async function fetchOpenAdvances() {
  const { data, error } = await supabase.from("staff_advances")
    .select("id,employee_id,advance_date,amount")
    .eq("entity", ENTITY).is("settled_period", null).order("advance_date");
  if (error) throw error;
  return data || [];
}

/* ยอดค้างเบิกจริงต่อคน (12 ธ.ค. 2569 บอสหนึ่ง "แก้เลย") = เบิกทั้งหมด − หักรายวัน (มา·หักเบิก) − หักตอนปิดเดือนที่ปิดแล้ว
   คิดแบบเดียวกับตารางค่าแรงหน้าคลังกลาง · ดึงทีละ 1,000 แถว + นับเทียบจำนวนจริง */
async function fetchAllCounted(table, cols, filter, tries = 2) {
  // นับด้วยคอลัมน์ชุดเดียวกัน เพื่อให้กรองข้ามตาราง (!inner) ได้ · จำนวนไม่ตรง (มีคนบันทึกระหว่างโหลด) → โหลดใหม่ 1 ครั้ง (24 ธ.ค. 2569)
  const { count, error } = await filter(supabase.from(table).select(cols, { count: "exact", head: true }));
  if (error) throw error;
  if (typeof count !== "number") throw new Error(`นับแถว ${table} ไม่ได้`);
  const out = [];
  for (let from = 0; from < count; from += 1000) {
    const { data, error: e2 } = await filter(supabase.from(table).select(cols)).order("id").range(from, from + 999);
    if (e2) throw e2;
    out.push(...(data || []));
  }
  if (out.length !== count) {
    if (tries > 1) return fetchAllCounted(table, cols, filter, tries - 1);
    throw new Error(`โหลด ${table} ไม่ครบ (${out.length}/${count})`);
  }
  return out;
}
async function fetchAdvState() {
  const [open, all, att, pay] = await Promise.all([
    fetchOpenAdvances(),
    fetchAllCounted("staff_advances", "id,employee_id,amount", (q) => q.eq("entity", ENTITY)),
    fetchAllCounted("staff_attendance", "id,employee_id,advance_deducted", (q) => q.eq("entity", ENTITY).gt("advance_deducted", 0)),
    fetchAllCounted("payroll_months", "id,employee_id,advance_deducted", (q) => q.eq("entity", ENTITY).eq("is_closed", true).gt("advance_deducted", 0)),
  ]);
  const bal = {};
  const add = (id, v) => { bal[id] = r2((bal[id] || 0) + v); };
  all.forEach((a) => add(a.employee_id, A(a.amount)));
  att.forEach((a) => add(a.employee_id, -A(a.advance_deducted)));
  pay.forEach((a) => add(a.employee_id, -A(a.advance_deducted)));
  return { open, bal };
}

/* ข้อมูลการ์ดค่าแรง (14 ธ.ค. 2569 บอสหนึ่ง "แก้เลย") — เช็คชื่อวันนี้ + ยอดฝาก/ค้างเบิกสะสมถึงวันนี้
   ยอดฝาก = ค่าแรงที่ฝาก − จ่ายที่ฝาก · ค้างเบิก = เบิก − หักเบิกจากค่าแรง − หักตอนปิดเดือน (ระบบเดิม)
   ดึงทีละ 1,000 แถว + นับเทียบจำนวนจริง (fetchAllCounted) */
async function fetchWageCardDay(date) {
  const [att, defAll, payAll, advAll, dedAll, pmAll, washAll] = await Promise.all([
    supabase.from("staff_attendance").select("id,employee_id,amount,extra_amount,deduct_amount,wash_amount,note,deferred,advance_deducted,updated_at")
      .eq("entity", ENTITY).eq("work_date", date).then((r) => { if (r.error) throw r.error; return r.data || []; }),
    fetchAllCounted("staff_attendance", "id,employee_id,amount", (q) => q.eq("entity", ENTITY).eq("deferred", true).lte("work_date", date)),
    fetchAllCounted("staff_wage_payments", "id,employee_id,amount", (q) => q.eq("entity", ENTITY).lte("pay_date", date)),
    fetchAllCounted("staff_advances", "id,employee_id,amount", (q) => q.eq("entity", ENTITY).lte("advance_date", date)),
    fetchAllCounted("staff_attendance", "id,employee_id,advance_deducted", (q) => q.eq("entity", ENTITY).gt("advance_deducted", 0).lte("work_date", date)),
    fetchAllCounted("payroll_months", "id,employee_id,advance_deducted", (q) => q.eq("entity", ENTITY).eq("is_closed", true).gt("advance_deducted", 0)),
    /* ค่าล้างถ้วย (ร้านก๋วยเตี๋ยว) — คนล้างล่าสุดก่อนวันนี้ ใช้ตั้งค่าเริ่มต้น */
    IS_NS ? fetchAllCounted("staff_attendance", "id,employee_id,work_date,wash_amount", (q) => q.eq("entity", ENTITY).gt("wash_amount", 0).lt("work_date", date)) : Promise.resolve([]),
  ]);
  const lastWash = washAll.reduce((b, r) => (!b || r.work_date > b.work_date ? r : b), null);
  const depOwed = {}, advOwed = {};
  const add = (m, id, v) => { m[id] = r2((m[id] || 0) + v); };
  defAll.forEach((a) => add(depOwed, a.employee_id, A(a.amount)));
  payAll.forEach((p) => add(depOwed, p.employee_id, -A(p.amount)));
  advAll.forEach((a) => add(advOwed, a.employee_id, A(a.amount)));
  dedAll.forEach((a) => add(advOwed, a.employee_id, -A(a.advance_deducted)));
  pmAll.forEach((a) => add(advOwed, a.employee_id, -A(a.advance_deducted)));
  return { att, depOwed, advOwed, lastWash, prev: await fetchWagePrevDay(date) };
}
/* "เหมือนเมื่อวาน" (15 ธ.ค. 2569 บอสหนึ่ง "แก้เลย") — วันล่าสุดก่อนวันนี้ที่มีเช็คชื่อ (ย้อนไม่เกิน 31 วัน)
   คืน { date, att, paid: { employee_id: ยอดที่จ่ายวันนั้น (แบบเดียวกับช่อง "จ่าย" ของการ์ด) } } หรือ null */
async function fetchWagePrevDay(date) {
  const from = new Date(Date.parse(date + "T00:00:00Z") - 31 * 864e5).toISOString().slice(0, 10);
  const ds = await fetchAllCounted("staff_attendance", "id,work_date", (q) => q.eq("entity", ENTITY).lt("work_date", date).gte("work_date", from));
  const d = ds.reduce((m, r) => (r.work_date > m ? r.work_date : m), "");
  if (!d) return null;
  const one = (t, col, sel) => supabase.from(t).select(sel).eq("entity", ENTITY).eq(col, d).then((r) => { if (r.error) throw r.error; return r.data || []; });
  const [att, pays, advs] = await Promise.all([
    one("staff_attendance", "work_date", "employee_id,amount,extra_amount,deduct_amount,wash_amount,note,deferred,advance_deducted"),
    one("staff_wage_payments", "pay_date", "employee_id,amount,note,is_offset"),
    one("staff_advances", "advance_date", "employee_id,amount,note,is_offset"),
  ]);
  const ck = (l, id) => l.filter((v) => v.employee_id === id && wIsCk(v) && !v.is_offset).reduce((t, v) => t + A(v.amount), 0);
  const paid = {};
  for (const a of att) { const T = A(a.amount), ded = Math.min(A(a.advance_deducted), T);
    paid[a.employee_id] = a.deferred ? r2(ck(pays, a.employee_id)) : r2(T - ded + ck(pays, a.employee_id) + ck(advs, a.employee_id)); }
  return { date: d, att, paid };
}

async function addAdvanceDB(date, employeeId, amount, method) {
  const { data, error } = await supabase.from("staff_advances")
    .insert({ entity: ENTITY, advance_date: date, employee_id: employeeId, amount: A(amount), payment_method: method || "cash" })
    .select("id,employee_id,amount,payment_method").single();
  if (error) throw error;
  return data;
}

async function removeAdvanceDB(id) {
  const { error } = await supabase.from("staff_advances").delete().eq("id", id);
  if (error) throw error;
}

async function fetchPayrollMonth(period) {
  const { data, error } = await supabase.from("payroll_months")
    .select("employee_id,wage_amount,advance_deducted,net_paid,payment_method,is_closed")
    .eq("entity", ENTITY).eq("period", period);
  if (error) throw error;
  const m = {};
  (data || []).forEach((r) => { m[r.employee_id] = r; });
  return m;
}

async function savePayrollRowDB(period, employeeId, row) {
  const { error } = await supabase.from("payroll_months").upsert({
    entity: ENTITY, period, employee_id: employeeId,
    wage_amount: A(row.wage), advance_deducted: A(row.ded), net_paid: r2(A(row.wage) - A(row.ded)),
    payment_method: row.method || "cash", is_closed: !!row.closed,
    updated_at: new Date().toISOString(),
  }, { onConflict: "entity,period,employee_id" });
  if (error) throw error;
}

/* ปิดยอดค่าแรงเดือน — เขียนใบสำคัญ PR-YYMM ลงวันสุดท้ายของเดือน แล้วตัดเงินเบิกที่หักคืนแล้ว */
async function closePayrollDB(period, rows, journal) {
  const dateEnd = monthEnd(period);
  const { error: eDel } = await supabase.from("journal_entries").delete()
    .eq("entity", ENTITY).eq("entry_date", dateEnd).eq("source_type", "payroll");
  if (eDel) throw eDel;
  if (journal && journal.lines.length) {
    const { data: entry, error: e1 } = await supabase.from("journal_entries")
      .insert({ entity: ENTITY, entry_date: dateEnd, voucher_no: journal.no, description: journal.title, source_type: "payroll" })
      .select("id").single();
    if (e1) throw e1;
    const { error: e2 } = await supabase.from("journal_lines")
      .insert(journal.lines.map((l) => ({ entry_id: entry.id, account_code: l.code, debit: l.dr, credit: l.cr })));
    if (e2) throw e2;
  }
  for (const r of rows) {
    await savePayrollRowDB(period, r.id, { ...r, closed: true });
    if (r.advIds && r.advIds.length) {
      const { error } = await supabase.from("staff_advances").update({ settled_period: period }).in("id", r.advIds);
      if (error) throw error;
    }
  }
}

/* ── ค่าใช้จ่ายรายเดือน (9 บัญชี นอกเหนือรายวัน) — ปิดยอดเป็นก้อนตอนสิ้นเดือน เหมือนค่าแรง ── */
async function fetchMonthlyExpenses(period) {
  const { data, error } = await supabase.from("monthly_expenses")
    .select("account_code,amount,payment_method,is_closed,has_tax_invoice,pay_entity,personal_bank_id")
    .eq("entity", ENTITY).eq("period", period);
  if (error) throw error;
  const m = {};
  (data || []).forEach((r) => { m[r.account_code] = r; });
  return m;
}

/* ปิดยอดค่าใช้จ่ายรายเดือน — เขียนใบสำคัญ ME-YYMM ลงวันสุดท้ายของเดือน */
async function closeMonthlyExpensesDB(period, rows, journal) {
  const dateEnd = monthEnd(period);
  /* 22 ธ.ค. 2569 (DB 62): จ่ายจากกองกลาง/บัญชีร้านอื่น/บัญชีส่วนตัว ลงใบได้ที่คลังกลางเท่านั้น — ปิดยอดจากหน้านี้จะลงผิดบัญชี */
  const cur = Object.values(await fetchMonthlyExpenses(period));
  if (cur.some((r) => A(r.amount) > 0 && (r.payment_method === "pool" || r.personal_bank_id || (r.pay_entity && r.pay_entity !== ENTITY)))) throw new Error("เดือนนี้มีค่าใช้จ่ายที่จ่ายจากกองกลางหรือบัญชีอื่น — ระบบลงบัญชีให้แล้วที่คลังกลาง เมนู คชจ.คงที่ ไม่ต้องปิดยอดที่หน้านี้");
  /* เคลียร์ journal_entry_id เดิมใน monthly_expenses ก่อน ป้องกันลบใบสำคัญเก่าไม่ได้เพราะติด foreign key */
  const { error: eClear } = await supabase.from("monthly_expenses")
    .update({ journal_entry_id: null })
    .eq("entity", ENTITY).eq("period", period);
  if (eClear) throw eClear;
  const { error: eDel } = await supabase.from("journal_entries").delete()
    .eq("entity", ENTITY).eq("entry_date", dateEnd).eq("source_type", "monthly_expense");
  if (eDel) throw eDel;
  let entryId = null;
  if (journal && journal.lines.length) {
    const { data: entry, error: e1 } = await supabase.from("journal_entries")
      .insert({ entity: ENTITY, entry_date: dateEnd, voucher_no: journal.no, description: journal.title, source_type: "monthly_expense" })
      .select("id").single();
    if (e1) throw e1;
    entryId = entry.id;
    const { error: e2 } = await supabase.from("journal_lines")
      .insert(journal.lines.map((l) => ({ entry_id: entry.id, account_code: l.code, debit: l.dr, credit: l.cr })));
    if (e2) throw e2;
  }
  for (const [code, r] of Object.entries(rows)) {
    const { error } = await supabase.from("monthly_expenses").upsert({
      entity: ENTITY, period, account_code: code, amount: A(r.amount), payment_method: r.method || "cash",
      has_tax_invoice: !!r.hasInvoice,
      is_closed: true, journal_entry_id: entryId, updated_at: new Date().toISOString(),
    }, { onConflict: "entity,period,account_code" });
    if (error) throw error;
  }
}

/* เปิดแก้ไขค่าใช้จ่ายรายเดือนที่ปิดยอดไปแล้ว — ปลดล็อคให้แก้ตัวเลขใหม่ได้ (กด "ปิดยอด" ซ้ำหลังแก้เสร็จ) */
async function reopenMonthlyExpensesDB(period) {
  const { error } = await supabase.from("monthly_expenses").update({ is_closed: false })
    .eq("entity", ENTITY).eq("period", period);
  if (error) throw error;
}

/* 6 ธ.ค. 2569: บัญชี 4990 = VAT ขายที่ตั้งสิ้นเดือน (ใบ VA จากคลังกลาง) — ยอดขายในหน้านี้ยังเป็นยอดรวม VAT เหมือนเดิม */
const isVatAdj = (code) => typeof code === "string" && code.startsWith("4990");

/* ── สรุปรายเดือน — ดึงสดจาก journal_lines ตาม cost_group ของบัญชี (ไม่ต้องกรอกซ้ำที่ไหน) ── */
async function fetchMonthlySummary(period) {
  const start = period + "-01";
  const end = monthEnd(period);
  // 24 ธ.ค. 2569: เดือนละเกิน 1,000 แถวแล้ว (ธ.ค. ลาบ 1,291 · ก๋วยเตี๋ยว 1,504) → ดึงทีละ 1,000 + นับเทียบ
  const data = await fetchAllCounted("journal_lines", "id,debit,credit,account_code,accounts(cost_group,account_type),journal_entries!inner(entry_date,entity)",
    (q) => q.eq("journal_entries.entity", ENTITY).gte("journal_entries.entry_date", start).lte("journal_entries.entry_date", end));
  let revenue = 0;
  const groups = {};
  data.forEach((r) => {
    const acc = r.accounts;
    if (!acc) return;
    if (acc.account_type === "revenue") {
      if (isVatAdj(r.account_code)) return; // 6 ธ.ค. 2569: ใบ VA (VAT ขายหักรายได้) — หน้านี้คิด VAT แยกเอง ไม่หักซ้ำ
      revenue += A(r.credit) - A(r.debit);
    } else if (acc.account_type === "expense") {
      if (r.account_code === "7010") return; // ภาษีเงินได้นิติบุคคล — แยกหักตอนคำนวณกำไรสุทธิ ไม่รวมในค่าใช้จ่ายดำเนินงาน
      const g = acc.cost_group || "waste_misc";
      groups[g] = r2((groups[g] || 0) + A(r.debit) - A(r.credit));
    }
  });
  return { revenue: r2(revenue), groups };
}

/* ── แดชบอร์ด — ยอดขาย/รายจ่าย แนวโน้ม ── */
const CHANNELS = [
  { key: "cash", label: "เงินสด", color: "#2A5A78" },
  { key: "transfer", label: "เงินโอน", color: "#8A6A1F" },
  { key: "grab", label: "เงินแกร๊ป", color: "#7A4E8C" },
  { key: "thaichuaithai", label: "ไทยช่วยไทย", color: "#1F7A4D" },
];

async function fetchDashboardDaily(fromDate, toDate) {
  const [salesRows, purchRows, laborRows] = await Promise.all([   // ทีละ 1,000 แถว + นับเทียบ (24 ธ.ค. 2569)
    fetchAllCounted("daily_sales", "id,sale_date,channel,amount,commission_amount",
      (q) => q.eq("entity", ENTITY).gte("sale_date", fromDate).lte("sale_date", toDate)),
    // ดึงหมวด (cost_group) ของแต่ละรายการซื้อผ่าน items → accounts เพื่อแบ่งกราฟรายจ่ายรายวันเป็นหมวดๆ
    fetchAllCounted("daily_purchases", "id,purchase_date,amount,items(account_code,accounts(cost_group))",
      (q) => q.eq("entity", ENTITY).gte("purchase_date", fromDate).lte("purchase_date", toDate)),
    fetchAllCounted("staff_attendance", "id,work_date,amount",
      (q) => q.eq("entity", ENTITY).gte("work_date", fromDate).lte("work_date", toDate)),
  ]);

  const salesByDate = {};
  const commByDate = {}; // ค่าคอม Grab ที่บันทึกไว้ตอนปิดยอดแต่ละวัน (ใช้คิดกำไรรายวัน)
  salesRows.forEach((r) => {
    const d = salesByDate[r.sale_date] || (salesByDate[r.sale_date] = {});
    d[r.channel] = (d[r.channel] || 0) + A(r.amount);
    if (A(r.commission_amount)) commByDate[r.sale_date] = (commByDate[r.sale_date] || 0) + A(r.commission_amount);
  });
  const purchByDate = {};
  const purchGroupByDate = {};
  purchRows.forEach((r) => {
    purchByDate[r.purchase_date] = (purchByDate[r.purchase_date] || 0) + A(r.amount);
    const cg = (r.items && r.items.accounts && r.items.accounts.cost_group) || "waste_misc";
    const g = purchGroupByDate[r.purchase_date] || (purchGroupByDate[r.purchase_date] = {});
    g[cg] = (g[cg] || 0) + A(r.amount);
  });
  // รายจ่ายจากหน้าซื้อของ/คลังกลาง (ใบบัญชี wh_*) — บัญชีค่าใช้จ่ายเท่านั้น ดึงทีละ 1,000 แถว
  const whRows = await fetchAllCounted("journal_lines", "id,debit,credit,accounts!inner(cost_group,account_type),journal_entries!inner(entry_date,entity,source_type)",
    (q) => q.eq("journal_entries.entity", ENTITY).in("journal_entries.source_type", ["wh_purchase", "wh_draw", "shop_count"])   // + ปรับต้นทุนตามของเหลือที่นับ (15 ธ.ค. 2569)
      .eq("accounts.account_type", "expense").gte("journal_entries.entry_date", fromDate).lte("journal_entries.entry_date", toDate));
  whRows.forEach((r) => {
    const d = r.journal_entries.entry_date, v = A(r.debit) - A(r.credit);
    purchByDate[d] = (purchByDate[d] || 0) + v;
    const cg = r.accounts.cost_group || "waste_misc";
    const g = purchGroupByDate[d] || (purchGroupByDate[d] = {});
    g[cg] = (g[cg] || 0) + v;
  });
  const laborByDate = {};
  laborRows.forEach((r) => {
    laborByDate[r.work_date] = (laborByDate[r.work_date] || 0) + A(r.amount);
  });
  return { salesByDate, commByDate, purchByDate, purchGroupByDate, laborByDate };
}

async function fetchAccountTotal(period, code) {
  const start = period + "-01";
  const end = monthEnd(period);
  const data = await fetchAllCounted("journal_lines", "id,debit,credit,journal_entries!inner(entry_date,entity)",
    (q) => q.eq("account_code", code).eq("journal_entries.entity", ENTITY).gte("journal_entries.entry_date", start).lte("journal_entries.entry_date", end));
  return data.reduce((s, r) => s + (A(r.debit) - A(r.credit)), 0);
}

async function fetchDashboardMonthly(periods) {
  const [results, deps, taxes] = await Promise.all([
    Promise.all(periods.map((p) => fetchMonthlySummary(p))),
    Promise.all(periods.map((p) => fetchAccountTotal(p, `6420${SFX}`))),
    Promise.all(periods.map((p) => fetchAccountTotal(p, "7010"))),
  ]);
  return periods.map((p, i) => {
    const s = results[i];
    const expense = COST_GROUP_ORDER.reduce((sum, g) => sum + (s.groups[g] || 0), 0);
    const profit = r2(s.revenue - expense);
    const foodCost = s.groups.food || 0;
    const depreciation = r2(deps[i] || 0);
    const tax = r2(taxes[i] || 0);
    const ebitda = r2(profit + depreciation);
    const netProfitAfterTax = r2(profit - tax);
    return { period: p, revenue: s.revenue, expense, profit, foodCost, depreciation, tax, ebitda, netProfitAfterTax };
  });
}

/* ── แนวโน้มกำไรตั้งแต่เริ่มธุรกิจ — เดือนแรก = วันที่เก่าสุดในสมุดรายวัน · กำไรหลังหัก VAT = กำไร − (VAT ขาย − VAT ซื้อ) หักทุกเดือน ── */
async function fetchProfitHistory() {
  const { data, error } = await supabase.from("journal_entries").select("entry_date")
    .eq("entity", ENTITY).order("entry_date", { ascending: true }).limit(1);
  if (error) throw error;
  const cur = monthOf(todayISO());
  const first = data && data[0] ? monthOf(data[0].entry_date) : cur;
  const periods = [];
  for (let p = first; p <= cur && periods.length < 240; p = shiftMonth(p, 1)) periods.push(p);
  const vendors = await fetchVendorVatList();
  const vatSet = new Set(vendors.filter((v) => v.vat).map((v) => v.name));
  const [monthly, vats] = await Promise.all([
    fetchDashboardMonthly(periods),
    Promise.all(periods.map((p) => fetchVatSummary(p, vatSet))),
  ]);
  let cum = 0;
  return monthly.map((m, i) => {
    const vat = vats[i].netVat;
    const profitAfterVat = r2(m.netProfitAfterTax - vats[i].profitVat);
    cum = r2(cum + profitAfterVat);
    return { period: m.period, revenue: m.revenue, expense: m.expense, vat, profitAfterVat, cum, runAvg: r2(cum / (i + 1)), partial: m.period === cur };
  });
}

/* ── VAT รายเดือน (ประมาณการ) — VAT ขาย = ยอดขายจากบัญชี×7/107 (ตรวจสอบกับตารางยอดขายรายวันด้วย), VAT ซื้อ = เฉพาะยอดที่มีใบกำกับภาษี ── */
async function fetchVatSummary(period, vatVendorSet) {
  const start = period + "-01";
  const end = monthEnd(period);
  const [journalRows, salesRows, purchRows, mexpRes, whVatRes] = await Promise.all([
    // ทีละ 1,000 แถว + นับเทียบ (24 ธ.ค. 2569)
    fetchAllCounted("journal_lines", "id,debit,credit,account_code,accounts(account_type),journal_entries!inner(entry_date,entity)",
      (q) => q.eq("journal_entries.entity", ENTITY).gte("journal_entries.entry_date", start).lte("journal_entries.entry_date", end)),
    fetchAllCounted("daily_sales", "id,amount", (q) => q.eq("entity", ENTITY).gte("sale_date", start).lte("sale_date", end)),
    fetchAllCounted("daily_purchases", "id,amount,vendor_name", (q) => q.eq("entity", ENTITY).gte("purchase_date", start).lte("purchase_date", end)),
    supabase.from("monthly_expenses").select("amount,has_tax_invoice").eq("entity", ENTITY).eq("period", period),
    // VAT ซื้อจากหน้าซื้อของ/คลังกลาง (ซื้อให้ร้านนี้ + ส่วนแบ่งตามที่เบิก + ใบกำกับในนามร้านนี้)
    // 6 ธ.ค. 2569: ทั้งร้านลาบ/ก๋วยเตี๋ยวลงส่วนนี้แยกในบัญชี VAT ซื้อ (1150) แล้ว ต้นทุนไม่รวม VAT
    supabase.rpc("wh_vat_in", { p_ent: ENTITY, p_from: start, p_to: end }),
  ]);
  if (whVatRes.error) throw whVatRes.error;
  if (mexpRes.error) throw mexpRes.error;
  // ยอดขายจริง = ยอดตามบัญชี (journal_lines บัญชีรายได้) เหมือนกับตาราง "แนวโน้มรายเดือน" — ไม่ใช้ตาราง daily_sales
  // เป็นตัวหลัก เพราะเดือนที่นำเข้าข้อมูลเก่าจาก Excel จะไม่มีแถวในตาราง daily_sales เลย ทำให้ VAT ขายออกมาเป็น 0 ผิดพลาด
  const revenue = journalRows.reduce((s, r) => {
    const acc = r.accounts;
    if (!acc || acc.account_type !== "revenue" || isVatAdj(r.account_code)) return s;
    return s + A(r.credit) - A(r.debit);
  }, 0);
  const dailySalesTotal = salesRows.reduce((s, r) => s + A(r.amount), 0);
  // ตรวจสอบว่ายอดขายจากบัญชี ตรงกับผลรวมตาราง daily_sales หรือไม่ (ต่างกันเกิน 1 บาท ถือว่าไม่ตรง — เตือนไว้ อย่านำไปยื่นโดยไม่เช็ค)
  const revenueMismatch = Math.abs(r2(revenue) - r2(dailySalesTotal)) > 1;
  const purchVatBase = purchRows.reduce((s, r) => s + (r.vendor_name && vatVendorSet.has(r.vendor_name) ? A(r.amount) : 0), 0);
  const mexpVatBase = (mexpRes.data || []).reduce((s, r) => s + (r.has_tax_invoice ? A(r.amount) : 0), 0);
  const outputVat = r2(revenue * 7 / 107);
  const whVat = A(whVatRes.data);
  const inputVat = r2((purchVatBase + mexpVatBase) * 7 / 107 + whVat);
  const netVat = r2(outputVat - inputVat);
  // หักจากกำไร: VAT ซื้อจากคลังกลางไม่ได้อยู่ในต้นทุนแล้ว (แยกไปบัญชี VAT ซื้อ) จึงไม่คืนซ้ำ — คืนเฉพาะ VAT ที่ยังรวมอยู่ในต้นทุน
  const profitVat = r2(netVat + whVat);
  return { period, revenue: r2(revenue), dailySalesTotal: r2(dailySalesTotal), revenueMismatch, outputVat, inputVat, netVat, profitVat };
}

/* ═══════════════════════════════════════════════════════════
   ═══════════ เจ้าหนี้รายร้าน + บันทึกจ่ายชำระ (เพิ่ม 1 ต.ค. 69) ═══════════
   ยอดค้าง = ยอดซื้อเชื่อ/ค้างจ่ายร้านในเครือ (จาก daily_purchases ทุกวัน) − ยอดที่จ่ายแล้ว (vendor_payments)
   จ่ายชำระ → ใบสำคัญ PV-YYMMDD-n : เดบิต 2010/2100  เครดิต 1010 (สด) / 1020 (โอน)
   ═══════════════════════════════════════════════════════════ */
const AP_ACC = { credit: `2010${SFX}`, intercompany: `2100${SFX}` };
const pvNo = (d, n) => { const p = parts(d); return `PV-${String(p.y).slice(2)}${String(p.m).padStart(2, "0")}${String(p.d).padStart(2, "0")}-${n}`; };

/* Supabase ส่งกลับได้ครั้งละไม่เกิน 1000 แถว — ดึงทีละหน้าจนครบ (ข้อมูลซื้อของเกิน 1000 แถวแล้วในไม่กี่เดือน) */
async function fetchAllRows(makeQuery) {
  const out = [];
  const size = 1000;
  for (let from = 0; from < 200000; from += size) {
    const { data, error } = await makeQuery().range(from, from + size - 1);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < size) break;
  }
  return out;
}

/* วันที่มีข้อมูลรายวัน (ยอดขาย/ซื้อของ) แต่ยังไม่มีใบบัญชีรายวันเลย — ใช้เตือนด้านบน + ลงบัญชีให้อัตโนมัติเมื่อเปิดวันนั้น
   ดูย้อนหลัง 120 วัน · ดึงทีละ 1,000 แถว (6 ธ.ค. 2569) */
async function fetchUnpostedDays() {
  const t = new Date(); t.setDate(t.getDate() - 120);
  const from = t.getFullYear() + "-" + String(t.getMonth() + 1).padStart(2, "0") + "-" + String(t.getDate()).padStart(2, "0");
  const [sr, pr, jr] = await Promise.all([
    fetchAllRows(() => supabase.from("daily_sales").select("sale_date,amount").eq("entity", ENTITY).gte("sale_date", from).order("sale_date").order("id")),
    fetchAllRows(() => supabase.from("daily_purchases").select("purchase_date,amount").eq("entity", ENTITY).gte("purchase_date", from).order("purchase_date").order("id")),
    fetchAllRows(() => supabase.from("journal_entries").select("entry_date").eq("entity", ENTITY).gte("entry_date", from)
      .not("source_type", "in", NON_DAY_SOURCES).not("voucher_no", "like", MANUAL_VOUCHER).order("entry_date").order("id")),
  ]);
  const posted = new Set(jr.map((r) => r.entry_date));
  const days = new Set();
  sr.forEach((r) => { if (A(r.amount) !== 0) days.add(r.sale_date); });
  pr.forEach((r) => { if (A(r.amount) !== 0) days.add(r.purchase_date); });
  return [...days].filter((d) => !posted.has(d) && d <= todayISO()).sort();
}
/* ── ตัวเตือนวันที่ยังไม่ปิดยอด (8 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 15:47) — แบบหน้าซัน/เกด
   ตั้งแต่ 1 ธ.ค. 2569 ถึงเมื่อวาน · นับเฉพาะวันที่มียอดขาย/รายจ่าย/ลงค่าแรง แต่ยังไม่ได้กรอก "นับเงินได้จริง" (cash_counts.is_locked) · ดึงทีละ 1,000 แถว */
const UNCLOSED_FROM = "2026-12-01";
async function fetchUnclosedDays() {
  const t = new Date(); t.setDate(t.getDate() - 1);
  const to = t.getFullYear() + "-" + String(t.getMonth() + 1).padStart(2, "0") + "-" + String(t.getDate()).padStart(2, "0");
  if (to < UNCLOSED_FROM) return [];
  const [sr, pr, ar, cr] = await Promise.all([
    fetchAllRows(() => supabase.from("daily_sales").select("sale_date,amount").eq("entity", ENTITY).gte("sale_date", UNCLOSED_FROM).lte("sale_date", to).order("sale_date").order("id")),
    fetchAllRows(() => supabase.from("daily_purchases").select("purchase_date,amount").eq("entity", ENTITY).gte("purchase_date", UNCLOSED_FROM).lte("purchase_date", to).order("purchase_date").order("id")),
    fetchAllRows(() => supabase.from("staff_attendance").select("work_date").eq("entity", ENTITY).gte("work_date", UNCLOSED_FROM).lte("work_date", to).order("work_date").order("id")),
    fetchAllRows(() => supabase.from("cash_counts").select("count_date,is_locked").eq("entity", ENTITY).gte("count_date", UNCLOSED_FROM).lte("count_date", to).order("count_date").order("id")),
  ]);
  const days = new Set();
  sr.forEach((r) => { if (A(r.amount) !== 0) days.add(r.sale_date); });
  pr.forEach((r) => { if (A(r.amount) !== 0) days.add(r.purchase_date); });
  ar.forEach((r) => days.add(r.work_date));
  const locked = new Set(cr.filter((r) => r.is_locked).map((r) => r.count_date));
  return [...days].filter((d) => !locked.has(d)).sort();
}
/* หน้าตาใบบัญชีแบบเทียบกันได้ (เลขใบ + บรรทัด รหัส/เดบิต/เครดิต ปัดทศนิยม 2 ตำแหน่ง เรียงแล้ว)
   ใช้เทียบ "ใบบนหน้าจอ" กับ "ใบจริงในฐานข้อมูล" ตอนเปิดวัน (14 ธ.ค. 2569 — กันใบค้าง เช่น RJ-691212-A) */
const normJournalSig = (js) => JSON.stringify(js.map((j) => [j.no,
  j.lines.map((l) => [l.code, r2(A(l.dr)), r2(A(l.cr))]).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))])
  .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)));
/* ใบรายวันที่ลงแล้วของวันนั้น → { posted: มีใบไหม, sig: หน้าตาใบ } */
async function fetchDayPosted(d) {
  const { data, error } = await supabase.from("journal_entries").select("id,voucher_no")
    .eq("entity", ENTITY).eq("entry_date", d).not("source_type", "in", NON_DAY_SOURCES).not("voucher_no", "like", MANUAL_VOUCHER);
  if (error) throw error;
  const es = data || [];
  let lines = [];
  for (let i = 0; i < es.length; i += 200) {   // ใบต่อวันมีไม่กี่ใบ แต่แบ่งไว้กันรายการ in() ยาวเกิน
    const { data: ls, error: lErr } = await supabase.from("journal_lines").select("entry_id,account_code,debit,credit")
      .in("entry_id", es.slice(i, i + 200).map((e) => e.id));
    if (lErr) throw lErr;
    lines = lines.concat(ls || []);
  }
  const js = es.map((e) => ({ no: e.voucher_no,
    lines: lines.filter((l) => l.entry_id === e.id).map((l) => ({ code: l.account_code, dr: l.debit, cr: l.credit })) }));
  return { posted: es.length > 0, sig: normJournalSig(js) };
}

async function fetchPayables() {
  const [storesRes, purchases, payments, ledger] = await Promise.all([
    supabase.from("stores").select("name,default_payment_method").eq("entity", ENTITY),
    fetchAllRows(() => supabase.from("daily_purchases")
      .select("id,purchase_date,vendor_name,payment_method_override,amount")
      .eq("entity", ENTITY).not("amount", "is", null).order("purchase_date").order("id")),
    fetchAllRows(() => supabase.from("vendor_payments")
      .select("id,payment_date,vendor_name,account_code,amount,payment_method,voucher_no,note,journal_entry_id,created_at")
      .eq("entity", ENTITY).order("payment_date").order("created_at")),
    fetchAllRows(() => supabase.from("journal_lines")
      .select("account_code,debit,credit,journal_entries!inner(entity)")
      .eq("journal_entries.entity", ENTITY).in("account_code", [`2010${SFX}`, `2100${SFX}`]).order("id")),
  ]);
  if (storesRes.error) throw storesRes.error;
  const storePm = {};
  (storesRes.data || []).forEach((s) => { storePm[s.name] = s.default_payment_method || "cash"; });

  /* แยกรายร้าน + บัญชี (ร้านเดียวอาจมีทั้งเชื่อและค้างจ่ายในเครือ จึงแยกเป็นคนละแถว) */
  const map = {};
  const get = (vendor, acc) => {
    const k = vendor + "|" + acc;
    return map[k] || (map[k] = { key: k, vendor, account: acc, billsByDate: {}, payments: [], billed: 0, paid: 0 });
  };
  purchases.forEach((p) => {
    const vendor = p.vendor_name && p.vendor_name !== "—" ? p.vendor_name : "ไม่ระบุร้าน";
    const pm = p.payment_method_override || storePm[p.vendor_name] || "cash";
    const acc = AP_ACC[pm];
    if (!acc || !A(p.amount)) return;
    const g = get(vendor, acc);
    g.billsByDate[p.purchase_date] = r2((g.billsByDate[p.purchase_date] || 0) + A(p.amount));
    g.billed = r2(g.billed + A(p.amount));
  });
  payments.forEach((p) => {
    const g = get(p.vendor_name, p.account_code);
    g.payments.push(p);
    g.paid = r2(g.paid + A(p.amount));
  });

  const rows = Object.values(map).map((g) => {
    /* ตัดจ่ายบิลเก่าสุดก่อน (FIFO) เพื่อหาว่าบิลไหนยังค้าง และค้างมาตั้งแต่วันไหน */
    let left = g.paid;
    const bills = Object.keys(g.billsByDate).sort().map((d) => {
      const amt = g.billsByDate[d];
      const cover = Math.min(amt, Math.max(0, left));
      left = r2(left - cover);
      return { date: d, amount: amt, unpaid: r2(amt - cover) };
    });
    const unpaidBills = bills.filter((b) => b.unpaid > 0.005);
    return {
      ...g,
      balance: r2(g.billed - g.paid),
      oldest: unpaidBills.length ? unpaidBills[0].date : null,
      unpaidBills,
    };
  }).sort((a, b) => b.balance - a.balance || a.vendor.localeCompare(b.vendor, "th"));

  const ledgerBalance = r2(ledger.reduce((s, l) => s + A(l.credit) - A(l.debit), 0));
  return { rows, ledgerBalance };
}

/* บันทึกจ่ายชำระเจ้าหนี้ — เขียนใบสำคัญก่อน แล้วค่อยเขียนรายการจ่าย (ถ้าขั้นที่ 2 พลาด ลบใบสำคัญทิ้ง ไม่ให้ค้างครึ่งๆ กลางๆ) */
async function addVendorPaymentDB({ date, vendor, account, amount, method, note }) {
  const amt = r2(A(amount));
  if (!(amt > 0)) throw new Error("ยอดจ่ายต้องมากกว่า 0");
  const { count, error: eCnt } = await supabase.from("vendor_payments")
    .select("id", { count: "exact", head: true }).eq("entity", ENTITY).eq("payment_date", date);
  if (eCnt) throw eCnt;
  const no = pvNo(date, (count || 0) + 1);
  const { data: entry, error: e1 } = await supabase.from("journal_entries")
    .insert({ entity: ENTITY, entry_date: date, voucher_no: no, description: `จ่ายชำระเจ้าหนี้ — ${vendor}`, source_type: "ap_payment" })
    .select("id").single();
  if (e1) throw e1;
  try {
    const cashAcc = method === "transfer" ? `1020${SFX}` : `1010${SFX}`;
    const { error: e2 } = await supabase.from("journal_lines").insert([
      { entry_id: entry.id, account_code: account, debit: amt, credit: 0, memo: vendor },
      { entry_id: entry.id, account_code: cashAcc, debit: 0, credit: amt, memo: vendor },
    ]);
    if (e2) throw e2;
    const { error: e3 } = await supabase.from("vendor_payments").insert({
      entity: ENTITY, payment_date: date, vendor_name: vendor, account_code: account, amount: amt,
      payment_method: method === "transfer" ? "transfer" : "cash", voucher_no: no, note: note || null, journal_entry_id: entry.id,
    });
    if (e3) throw e3;
  } catch (e) {
    await supabase.from("journal_entries").delete().eq("id", entry.id);
    throw e;
  }
  return no;
}

/* ลบรายการจ่าย (กรณีบันทึกผิด) — ลบใบสำคัญที่ผูกไว้ด้วย บรรทัดบัญชีถูกลบตามอัตโนมัติ */
async function deleteVendorPaymentDB(p) {
  const { error: e1 } = await supabase.from("vendor_payments").delete().eq("id", p.id);
  if (e1) throw e1;
  if (p.journal_entry_id) {
    const { error: e2 } = await supabase.from("journal_entries").delete().eq("id", p.journal_entry_id);
    if (e2) throw e2;
  }
}

/* จ่ายเจ้าหนี้ในวันที่เลือก — ใช้หักเงินสดในลิ้นชักหน้าบันทึกรายวัน */
/* รายการจากหน้าซื้อของ/คลังกลาง (wh/) ของวันที่เลือก — ดูอย่างเดียว แก้ที่หน้าคลังกลาง
   wh_purchase = ซื้อให้ร้านลาบ · wh_draw = เบิก/คืนคลังกลาง · wh_pay = ลิ้นชัก/บัญชีร้านลาบจ่ายแทนของคลังกลาง/ร้านอื่น */
const WH_SOURCES = ["wh_purchase", "wh_draw", "wh_pay", "wage_ic"];
async function fetchWhOnDate(date) {
  const { data, error } = await supabase.from("journal_entries")
    .select("id,voucher_no,description,source_type,source_id,journal_lines(account_code,debit,credit)")
    .eq("entity", ENTITY).eq("entry_date", date).in("source_type", WH_SOURCES).order("voucher_no");
  if (error) throw error;
  const rows = data || [];
  /* หมวดจริงของสินค้า (inv_items.category) ของรายการซื้อ — ใช้ตั้งชื่อกลุ่มเมื่อรหัสบัญชีไม่ตรงหมวดของหน้าร้านลาบ (เช่น อุปกรณ์) */
  const ids = rows.filter((e) => e.source_type === "wh_purchase" && e.source_id).map((e) => e.source_id);
  if (ids.length) {
    try {
      const { data: ps } = await supabase.from("inv_purchases").select("id,inv_items(category)").in("id", ids);
      const cat = Object.fromEntries((ps || []).map((x) => [x.id, x.inv_items?.category || null]));
      rows.forEach((e) => { if (e.source_type === "wh_purchase") e.itemCat = cat[e.source_id] || null; });
    } catch (_) { /* ไม่มีหมวดก็ขึ้น "อื่นๆ" ตามเดิม */ }
  }
  return rows;
}
/* แยกรายการคลังกลางเป็น ต้นทุน (ตามหมวดของหน้าร้านลาบ) + เงินสดที่ออกจากลิ้นชัก */
const CODE_GRP = Object.fromEntries(Object.values(CATS).map((c) => [c.code, c.grp]));
function whSplit(entries) {
  return entries.map((e) => {
    const L = e.journal_lines || [];
    const costLines = e.source_type === "wh_pay" ? [] : L.filter((l) => /^[56]/.test(l.account_code));
    const cost = r2(costLines.reduce((s, l) => s + A(l.debit) - A(l.credit), 0));
    const grp = costLines.length ? (CODE_GRP[costLines[0].account_code] || "ops") : null;
    const cash = r2(L.filter((l) => l.account_code === PAY.cash.code).reduce((s, l) => s + A(l.credit) - A(l.debit), 0));
    const bank = r2(L.filter((l) => l.account_code === PAY.transfer.code).reduce((s, l) => s + A(l.credit) - A(l.debit), 0));
    const codes = {};   // ต้นทุนแยกตามรหัสบัญชี → ใช้โชว์ในหัวหมวดของหน้าร้าน (27 พ.ย. 2569)
    for (const l of costLines) codes[l.account_code] = r2((codes[l.account_code] || 0) + A(l.debit) - A(l.credit));
    const ic = L.some((l) => /^(114\d|210\d)-/.test(l.account_code));   // เอาของข้ามร้าน/หนี้ระหว่างร้าน (บัญชี 114x ลูกหนี้ · 210x เจ้าหนี้ — 3 ธ.ค. 2569)
    return { id: e.id, no: e.voucher_no, title: e.description, type: e.source_type, sid: e.source_id || null, cost, grp, cash, bank, codes, itemCat: e.itemCat || null, ic };
  });
}

/* จัดรายการคลังกลางเป็นกลุ่ม: เบิกจากคลังกลาง → หมวดของที่ซื้อ (ตามลำดับ CATS) → จ่ายแทน/อื่นๆ — แสดงยอดรวมต่อกลุ่ม */
const whAmt = (w) => (w.type === "wh_pay" || w.type === "wage_ic" ? (w.cash || w.bank) : w.cost);
function whGroups(list) {
  const catKeys = Object.keys(CATS);
  const catOf = (w) => catKeys.find((k) => w.codes && A(w.codes[CATS[k].code]) !== 0);
  const info = (w) => {
    if (w.type === "wh_draw") return { key: "0draw", label: "เบิกจากคลังกลาง" };
    if (w.type === "wh_pay" && /^I[PR]-/.test(w.no || "")) return { key: "9icpay", label: "จ่ายคืน/รับคืน หนี้ระหว่างร้าน" };
    if (w.type === "wage_ic") return { key: "9wage", label: "จ่ายค่าแรงแทนร้านอื่น (ค้างรับ)" };
    if (w.type === "wh_pay") return { key: "9pay", label: "จ่ายแทน (เงินสด/โอน)" };
    if (/^FP-/.test(w.no || "")) return { key: "7ic", label: "สินค้าระหว่างกิจการ" };   // ลูกชิ้นจากโรงลูกชิ้น ราคาส่ง (3 ธ.ค. 2569)
    const c = catOf(w);
    if (c) return { key: "1" + String(catKeys.indexOf(c)).padStart(3, "0"), label: CATS[c].label };
    return w.itemCat ? { key: "2" + w.itemCat, label: w.itemCat } : { key: "8other", label: "อื่นๆ" };
  };
  const m = new Map();
  for (const w of list) { const i = info(w); if (!m.has(i.key)) m.set(i.key, { ...i, rows: [], sum: 0 }); const g = m.get(i.key); g.rows.push(w); g.sum = r2(g.sum + A(whAmt(w))); }
  return [...m.values()].sort((a, b) => a.key.localeCompare(b.key));
}
async function fetchApPaymentsOnDate(date) {
  const { data, error } = await supabase.from("vendor_payments")
    .select("id,vendor_name,amount,payment_method,voucher_no").eq("entity", ENTITY).eq("payment_date", date).order("created_at");
  if (error) throw error;
  return data || [];
}

/* บันทึกสมุดรายวัน (journal_entries/journal_lines) ตอนกด "ปิดยอดวันนี้" — ลบของเดิมวันนั้นแล้วเขียนใหม่ เพื่อให้ตรงกับหน้าจอเสมอ */
async function saveJournalsDB(date, journals) {
  /* ลบเฉพาะใบสำคัญของ "รายวัน" — ใบที่ลงวันเดียวกันแต่มาจากหน้าอื่นต้องไม่ถูกลบทิ้ง:
     ค่าแรงรายเดือน (payroll) และค่าใช้จ่ายรายเดือน (monthly_expense) ลงวันสุดท้ายของเดือน,
     ใบจ่ายชำระเจ้าหนี้ (ap_payment) บันทึกจากหน้าเจ้าหนี้ */
  await supabase.from("journal_entries").delete()
    .eq("entity", ENTITY).eq("entry_date", date).not("source_type", "in", NON_DAY_SOURCES).not("voucher_no", "like", MANUAL_VOUCHER);
  for (const j of journals) {
    const sourceType = j.no.endsWith("-A") ? "sales"
      : /-[FM]$/.test(j.no) ? "staff_advance"
      : j.no.endsWith("-G") ? "cash_out"
      : /-[HIJ]$/.test(j.no) ? "cash_adjustment"
      : j.no.endsWith("-K") ? "wage_deferred"
      : /-[LZ]$/.test(j.no) ? "wage_payout"
      : /ค้างจ่ายร้านก๋วยเตี๋ยว|ก๋วยเตี๋ยว/.test(j.title) ? "received_from_ns"
      : /ซื้อเชื่อ/.test(j.title) ? "purchase_credit"
      : /จ่ายโอน/.test(j.title) ? "purchase_transfer"
      : "purchase_cash";
    const { data: entry, error: eErr } = await supabase.from("journal_entries")
      .insert({ entity: ENTITY, entry_date: date, voucher_no: j.no, description: j.title, source_type: sourceType })
      .select("id").single();
    if (eErr) throw eErr;
    const lines = j.lines.map((l) => ({ entry_id: entry.id, account_code: l.code, debit: l.dr, credit: l.cr }));
    const { error: lErr } = await supabase.from("journal_lines").insert(lines);
    if (lErr) throw lErr;
  }
}

/* ═══════════════════════════════════════════════════════════ */
function LoadingScreen({ text }) {
  return (
    <div style={{ fontFamily: FONT, color: "#56665D", padding: "40px 20px", textAlign: "center", fontSize: 15 }}>
      {text}
    </div>
  );
}

function LoginScreen() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr("");
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) setErr(error.message === "Invalid login credentials" ? "อีเมลหรือรหัสผ่านไม่ถูกต้อง" : error.message);
    setBusy(false);
  };

  return (
    <div style={{ maxWidth: 340, margin: "60px auto", fontFamily: FONT, color: "#1E2A24" }}>
      <h1 style={{ fontSize: 19, marginBottom: 4 }}>ร้านอีสาน/ลาบ</h1>
      <p style={{ fontSize: 14, color: "#56665D", marginTop: 0, marginBottom: 20 }}>เข้าสู่ระบบเพื่อบันทึกรายวัน · {SHOP}</p>
      <form onSubmit={submit}>
        <label style={{ display: "block", fontSize: 13.5, marginBottom: 4 }}>อีเมล</label>
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
          style={{ width: "100%", padding: 9, marginBottom: 12, border: "1px solid #C9D3CB", borderRadius: "var(--r-input)", fontSize: 14, boxSizing: "border-box" }} />
        <label style={{ display: "block", fontSize: 13.5, marginBottom: 4 }}>รหัสผ่าน</label>
        <PwInput required value={password} onChange={(e) => setPassword(e.target.value)} boxStyle={{ marginBottom: 14 }}
          style={{ width: "100%", padding: 9, border: "1px solid #C9D3CB", borderRadius: "var(--r-input)", fontSize: 14, boxSizing: "border-box" }} />
        {err && <p style={{ color: "#B3261E", fontSize: 14, marginTop: -6, marginBottom: 12 }}>{err}</p>}
        <button type="submit" disabled={busy}
          style={{ width: "100%", padding: 11, border: "none", borderRadius: "var(--r-btn)", background: "#1E2A24", color: "#FBFAF6", fontSize: 14.5, fontWeight: 600, cursor: "pointer" }}>
          {busy ? "กำลังเข้าสู่ระบบ…" : "เข้าสู่ระบบ"}
        </button>
      </form>
      <p style={{ fontSize: 13, color: "#56665D", marginTop: 18, lineHeight: 1.6 }}>
        ยังไม่มีบัญชี — ให้บอสหนึ่งสร้างให้ผ่าน Supabase Dashboard (Authentication → Users → Add user)
      </p>
    </div>
  );
}

/* ดรอปดาวน์แนะนำร้านค้าแบบของเราเอง — ไม่ใช่ของเบราว์เซอร์
   ค้างอยู่จนกว่าจะคลิกเลือกหรือคลิกที่อื่น ไม่ปิดเองเร็วๆ */
function VendorPicker({ value, onChange, onCommit, className, ariaLabel, options }) {
  const [openState, setOpenState] = useState(false);
  const [rect, setRect] = useState(null);
  const inputRef = useRef(null);
  const q = value.trim();
  const list = (q ? options.filter((v) => v.includes(q)) : options).slice(0, 8);

  const openNow = () => {
    if (inputRef.current) {
      const r = inputRef.current.getBoundingClientRect();
      setRect({ top: r.bottom, left: r.left, width: r.width });
    }
    setOpenState(true);
  };

  return (
    <React.Fragment>
      <input ref={inputRef} className={className} aria-label={ariaLabel} value={value}
        onChange={(e) => { onChange(e.target.value); openNow(); }}
        onFocus={openNow}
        onBlur={() => { setOpenState(false); onCommit && onCommit(value); }} />
      {openState && list.length > 0 && rect && (
        <div className="vdrop" style={{ position: "fixed", top: rect.top + 2, left: rect.left, width: Math.max(rect.width, 140) }}>
          {list.map((v) => (
            <div key={v} className="vopt"
              onMouseDown={(e) => { e.preventDefault(); onChange(v); onCommit && onCommit(v); setOpenState(false); }}>
              {v}
            </div>
          ))}
        </div>
      )}
    </React.Fragment>
  );
}

/* ── ชิ้นส่วนกราฟ (SVG ธรรมดา ไม่พึ่งไลบรารีเพิ่ม) ── */
function ChartLegend({ series }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginTop: 6 }}>
      {series.map((s) => (
        <span key={s.key} style={{ fontSize: 13, display: "inline-flex", alignItems: "center", gap: 5 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: s.color, display: "inline-block" }} />
          {s.label}
        </span>
      ))}
    </div>
  );
}

function StackedBarChart({ rows, series, height = 190, formatValue }) {
  const width = 700, padL = 46, padB = 22, padT = 20, padR = 10;
  const chartW = width - padL - padR, chartH = height - padT - padB;
  const totals = rows.map((r) => series.reduce((s, sr) => s + A(r[sr.key]), 0));
  const max = Math.max(1, ...totals);
  const barW = rows.length ? chartW / rows.length : chartW;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: "auto", display: "block" }}>
      {[0, 0.25, 0.5, 0.75, 1].map((f) => {
        const y = padT + chartH * (1 - f);
        return (
          <g key={f}>
            <line x1={padL} x2={width - padR} y1={y} y2={y} stroke="#E3E9E0" strokeWidth={1} />
            <text x={padL - 6} y={y + 3} textAnchor="end" fontSize={9} fill="#56665D" fontFamily={FONT}>
              {formatValue ? formatValue(max * f) : Math.round(max * f)}
            </text>
          </g>
        );
      })}
      {rows.map((r, i) => {
        let yOffset = 0;
        const x = padL + i * barW + barW * 0.18;
        const bw = Math.max(1, barW * 0.64);
        const total = A(totals[i]);
        return (
          <g key={i}>
            {series.map((sr) => {
              const v = A(r[sr.key]);
              const h = max > 0 ? (v / max) * chartH : 0;
              const y = padT + chartH - yOffset - h;
              yOffset += h;
              return h > 0.4 ? <rect key={sr.key} x={x} y={y} width={bw} height={h} fill={sr.color} /> : null;
            })}
            {total > 0 && (
              <text x={x + bw / 2} y={padT + chartH - yOffset - 4} textAnchor="middle" fontSize={8}
                fill="#3A453E" fontFamily={FONT}>
                {formatValue ? formatValue(total) : Math.round(total)}
              </text>
            )}
            {r.tick && (
              <text x={x + bw / 2} y={height - 5} textAnchor="middle" fontSize={8.5} fill="#56665D" fontFamily={FONT}>
                {r.tick}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/* กราฟกำไรรายวัน — แท่งเหนือเส้น 0 = กำไร (เขียว), ใต้เส้น 0 = ขาดทุน (แดง) · แตะ/คลิกแท่งเพื่อเลือกวัน */
function ProfitBarChart({ rows, height = 200, formatValue, selected, onSelect }) {
  const width = 700, padL = 46, padB = 22, padT = 18, padR = 10;
  const chartW = width - padL - padR, chartH = height - padT - padB;
  const vals = rows.map((r) => A(r.profit));
  const maxPos = Math.max(0, ...vals), maxNeg = Math.max(0, ...vals.map((v) => -v));
  const span = Math.max(1, maxPos + maxNeg);
  const zeroY = padT + chartH * (maxPos / span);
  const yOf = (v) => zeroY - (v / span) * chartH;
  const barW = rows.length ? chartW / rows.length : chartW;
  const ticks = maxNeg > 0 ? [maxPos, 0, -maxNeg] : [maxPos, maxPos / 2, 0];
  const fmt = (v) => (v < 0 ? "−" : "") + (formatValue ? formatValue(Math.abs(v)) : Math.round(Math.abs(v)));
  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: "auto", display: "block", touchAction: "manipulation" }}>
      {ticks.map((t, k) => (
        <g key={k}>
          <line x1={padL} x2={width - padR} y1={yOf(t)} y2={yOf(t)} stroke={t === 0 ? "#9AA79F" : "#E3E9E0"} strokeWidth={1} />
          <text x={padL - 6} y={yOf(t) + 3} textAnchor="end" fontSize={9} fill="#56665D" fontFamily={FONT}>{fmt(t)}</text>
        </g>
      ))}
      {rows.map((r, i) => {
        const v = A(r.profit);
        const x = padL + i * barW + barW * 0.18;
        const bw = Math.max(1, barW * 0.64);
        const y = v >= 0 ? yOf(v) : zeroY;
        const h = Math.abs(yOf(v) - zeroY);
        const isSel = selected === r.date;
        return (
          <g key={r.date} onClick={() => onSelect && onSelect(isSel ? null : r.date)} style={{ cursor: "pointer" }}>
            <rect x={padL + i * barW} y={padT} width={barW} height={chartH} fill={isSel ? "#EEF2EC" : "transparent"} />
            {h > 0.4 && <rect x={x} y={y} width={bw} height={h} fill={v >= 0 ? "#1F7A4D" : "#B3261E"} opacity={selected && !isSel ? 0.55 : 1} />}
            {r.hasData && (
              <text x={x + bw / 2} y={v >= 0 ? y - 4 : y + h + 9} textAnchor="middle" fontSize={8}
                fill={v >= 0 ? "#3A453E" : "#B3261E"} fontFamily={FONT}>{fmt(v)}</text>
            )}
            {r.tick && (
              <text x={x + bw / 2} y={height - 5} textAnchor="middle" fontSize={8.5} fill="#56665D" fontFamily={FONT}>{r.tick}</text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/* กราฟแนวโน้มกำไรรายเดือน — แท่ง = กำไรหลังหัก VAT (เขียว/แดง), เส้น = ค่าเฉลี่ยสะสมตั้งแต่เริ่มธุรกิจ
   ป้ายแกนนอนแสดงทุกเดือน · เดือนที่ยังไม่จบ: แท่งจาง + เส้นช่วงสุดท้ายเป็นเส้นประ */
function ProfitTrendChart({ rows, height = 230, formatValue }) {
  const width = 700, padL = 50, padB = rows.length > 18 ? 34 : 24, padT = 20, padR = 12;
  const chartW = width - padL - padR, chartH = height - padT - padB;
  const all = rows.flatMap((r) => [A(r.profitAfterVat), A(r.runAvg)]);
  const maxPos = Math.max(1, ...all), maxNeg = Math.max(0, ...all.map((v) => -v));
  const span = maxPos + maxNeg;
  const zeroY = padT + chartH * (maxPos / span);
  const yOf = (v) => zeroY - (v / span) * chartH;
  const slot = rows.length ? chartW / rows.length : chartW;
  const cx = (i) => padL + i * slot + slot / 2;
  const fmt = (v) => (v < 0 ? "−" : "") + (formatValue ? formatValue(Math.abs(v)) : Math.round(Math.abs(v)));
  const ticks = maxNeg > 0 ? [maxPos, maxPos / 2, 0, -maxNeg] : [maxPos, maxPos * 0.75, maxPos / 2, maxPos / 4, 0];
  const rotate = rows.length > 18;
  const pts = rows.map((r, i) => [cx(i), yOf(A(r.runAvg))]);
  const lastFull = rows.length && rows[rows.length - 1].partial ? rows.length - 1 : rows.length;
  const solid = pts.slice(0, Math.max(lastFull, 1)).map((p) => p.join(",")).join(" ");
  const dashed = lastFull < rows.length && lastFull > 0 ? [pts[lastFull - 1], pts[lastFull]].map((p) => p.join(",")).join(" ") : "";
  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: "auto", display: "block" }}>
      {ticks.map((t, k) => (
        <g key={k}>
          <line x1={padL} x2={width - padR} y1={yOf(t)} y2={yOf(t)} stroke={t === 0 ? "#9AA79F" : "#E3E9E0"} strokeWidth={1} />
          <text x={padL - 6} y={yOf(t) + 3} textAnchor="end" fontSize={9} fill="#56665D" fontFamily={FONT}>{fmt(t)}</text>
        </g>
      ))}
      {rows.map((r, i) => {
        const v = A(r.profitAfterVat);
        const bw = Math.max(2, slot * 0.58);
        const x = cx(i) - bw / 2;
        const y = v >= 0 ? yOf(v) : zeroY;
        const h = Math.abs(yOf(v) - zeroY);
        const [yy, mm] = r.period.split("-").map(Number);
        const label = THMON[mm - 1] + ((mm === 1 && i > 0) || (i === 0 && rows.length > 12) ? " " + String((yy + 543) % 100).padStart(2, "0") : "") + (r.partial ? "*" : "");
        return (
          <g key={r.period}>
            {h > 0.4 && <rect x={x} y={y} width={bw} height={h} fill={v >= 0 ? "#1F7A4D" : "#B3261E"} opacity={r.partial ? 0.45 : 1}>
              <title>{`${thMonth(r.period)}: ${money(v)}`}</title></rect>}
            <text x={cx(i)} y={v >= 0 ? y - 4 : y + h + 10} textAnchor="middle" fontSize={8.5}
              fill={v >= 0 ? "#3A453E" : "#B3261E"} fontFamily={FONT}>{fmt(v)}</text>
            <text x={cx(i)} y={height - (rotate ? 8 : 6)} textAnchor={rotate ? "end" : "middle"} fontSize={9.5} fill="#4A5A50" fontFamily={FONT}
              transform={rotate ? `rotate(-40 ${cx(i)} ${height - 8})` : undefined}>{label}</text>
          </g>
        );
      })}
      {solid && <polyline points={solid} fill="none" stroke="#C07A1A" strokeWidth={2.2} strokeLinejoin="round" />}
      {dashed && <polyline points={dashed} fill="none" stroke="#C07A1A" strokeWidth={2.2} strokeDasharray="5 4" />}
      {pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={2.8} fill="#fff" stroke="#C07A1A" strokeWidth={1.6} />)}
    </svg>
  );
}

function LineChart({ rows, series, height = 180, formatValue }) {
  const width = 700, padL = 50, padB = 24, padT = 10, padR = 10;
  const chartW = width - padL - padR, chartH = height - padT - padB;
  const allVals = rows.flatMap((r) => series.map((s) => A(r[s.key])));
  const max = Math.max(1, ...allVals);
  const stepX = rows.length > 1 ? chartW / (rows.length - 1) : 0;
  const pathFor = (key) => rows.map((r, i) => {
    const x = padL + i * stepX;
    const y = padT + chartH - (A(r[key]) / max) * chartH;
    return `${i === 0 ? "M" : "L"}${x},${y}`;
  }).join(" ");
  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: "auto", display: "block" }}>
      {[0, 0.5, 1].map((f) => {
        const y = padT + chartH * (1 - f);
        return (
          <g key={f}>
            <line x1={padL} x2={width - padR} y1={y} y2={y} stroke="#E3E9E0" strokeWidth={1} />
            <text x={padL - 6} y={y + 3} textAnchor="end" fontSize={9} fill="#56665D" fontFamily={FONT}>
              {formatValue ? formatValue(max * f) : Math.round(max * f)}
            </text>
          </g>
        );
      })}
      {series.map((s) => <path key={s.key} d={pathFor(s.key)} fill="none" stroke={s.color} strokeWidth={2} />)}
      {series.map((s) => rows.map((r, i) => {
        const x = padL + i * stepX;
        const y = padT + chartH - (A(r[s.key]) / max) * chartH;
        return <circle key={s.key + i} cx={x} cy={y} r={2.6} fill={s.color} />;
      }))}
      {rows.map((r, i) => {
        const x = padL + i * stepX;
        return (
          <text key={i} x={x} y={height - 4} textAnchor="middle" fontSize={9} fill="#56665D" fontFamily={FONT}>
            {r.label}
          </text>
        );
      })}
    </svg>
  );
}

/* ── ส่วนบนสุดของแดชบอร์ด: สรุปรายเดือน (การ์ด 3 ใบ + กราฟเทียบเดือนที่แล้ว) ──
   ใช้ตัวเลขชุดเดียวกับ "แนวโน้มรายเดือน" (fetchMonthlySummary จาก journal_lines) ตัวเลขจึงตรงกันทุกจุด
   รายรับ = ยอดขายเต็ม (Grab ก่อนหักค่าคอม) · ค่าใช้จ่าย = ทุกกลุ่มรวมค่าคอม Grab · คงเหลือ = กำไรจากการดำเนินงาน */
const CMP_CUR = "#2A5A78";   // เดือนที่เลือก
const CMP_PREV = "#A9C0CF";  // เดือนก่อนหน้า (สีเดียวกันแต่อ่อนกว่า)

function MonthSummary() {
  const today = todayISO();
  const [period, setPeriod] = useState(monthOf(today));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [autoMoved, setAutoMoved] = useState(false); // ต้นเดือนที่ยังไม่มีข้อมูล → ข้ามไปโชว์เดือนที่แล้วให้ก่อน (ครั้งเดียว)
  const triedAutoRef = useRef(false);
  const prevPeriod = shiftMonth(period, -1);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true); setErr("");
      try {
        const vendors = await fetchVendorVatList();
        const vatSet = new Set(vendors.filter((v) => v.vat).map((v) => v.name));
        const [cur, prev, curVat, prevVat] = await Promise.all([
          fetchMonthlySummary(period), fetchMonthlySummary(prevPeriod),
          fetchVatSummary(period, vatSet), fetchVatSummary(prevPeriod, vatSet),
        ]);
        cur.vat = curVat; prev.vat = prevVat;
        const empty = Math.abs(cur.revenue) < 0.005 && Object.values(cur.groups).every((v) => Math.abs(v) < 0.005);
        if (alive && empty && !triedAutoRef.current && period === monthOf(todayISO())) {
          triedAutoRef.current = true;
          setAutoMoved(true);
          setPeriod(prevPeriod);
          return;
        }
        triedAutoRef.current = true;
        if (alive) setData({ cur, prev });
      } catch (e) {
        if (alive) setErr(String((e && e.message) || e));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [period]); // eslint-disable-line

  const totalExp = (s) => r2(COST_GROUP_ORDER.reduce((sum, g) => sum + (s.groups[g] || 0), 0));
  const isCurMonth = period === monthOf(today);

  /* goodWhenUp: รายรับ/กำไรขึ้น = ดี (เขียว) · ค่าใช้จ่ายขึ้น = ไม่ดี (แดง) */
  const Delta = ({ cur, prev, goodWhenUp }) => {
    const diff = r2(cur - prev);
    if (Math.abs(diff) < 0.005) return <span className="kdelta">เท่ากับ {thMonth(prevPeriod)}</span>;
    const up = diff > 0;
    const good = up === goodWhenUp;
    const pctTxt = prev > 0 ? ` (${up ? "+" : "−"}${Math.abs((diff / prev) * 100).toFixed(1)}%)` : "";
    return (
      <span className="kdelta" style={{ color: good ? "var(--ok)" : "var(--margin)" }}>
        {up ? "▲" : "▼"} {money(Math.abs(diff))}{pctTxt} จาก {thMonth(prevPeriod)}
      </span>
    );
  };

  let body;
  if (err) body = <p style={{ fontSize: 14, color: "var(--margin)" }}>โหลดข้อมูลไม่สำเร็จ: {err}</p>;
  else if (loading || !data) body = <p style={{ fontSize: 14, color: "var(--soft)" }}>กำลังโหลด…</p>;
  else if (Math.abs(data.cur.revenue) < 0.005 && Object.values(data.cur.groups).every((v) => Math.abs(v) < 0.005)) {
    body = (
      <p style={{ fontSize: 13, color: "var(--soft)", padding: "8px 0" }}>
        {thMonth(period)} ยังไม่มีข้อมูลที่ลงบัญชีแล้ว — ตัวเลขจะขึ้นเมื่อกรอกยอดในหน้าบันทึกรายวัน (ลงบัญชีให้อัตโนมัติ)
      </p>
    );
  }
  else {
    const c = data.cur, p = data.prev;
    const cExp = totalExp(c), pExp = totalExp(p);
    const cVat = c.vat ? c.vat.netVat : 0, pVat = p.vat ? p.vat.netVat : 0;
    const cProfit = r2(c.revenue - cExp - (c.vat ? c.vat.profitVat : 0)), pProfit = r2(p.revenue - pExp - (p.vat ? p.vat.profitVat : 0));
    const bars = [
      { key: "rev", label: "รายรับ (ยอดขาย)", cur: c.revenue, prev: p.revenue },
      ...COST_GROUP_ORDER.map((g) => ({ key: g, label: COST_GROUP_LABEL[g], cur: c.groups[g] || 0, prev: p.groups[g] || 0 })),
      { key: "vat", label: "VAT 7% ต้องนำส่ง", cur: cVat, prev: pVat },
    ].filter((b) => Math.abs(b.cur) > 0.005 || Math.abs(b.prev) > 0.005);
    const max = Math.max(1, ...bars.flatMap((b) => [b.cur, b.prev]));
    const w = (v) => `${Math.max(0, (v / max) * 100)}%`;
    body = (
      <>
        <div className="kpis">
          <div className="kpi">
            <span className="kk">รายรับ</span>
            <span className="kn">{money(c.revenue)}</span>
            <Delta cur={c.revenue} prev={p.revenue} goodWhenUp />
          </div>
          <div className="kpi">
            <span className="kk">ค่าใช้จ่าย</span>
            <span className="kn">{money(cExp)}</span>
            <Delta cur={cExp} prev={pExp} goodWhenUp={false} />
          </div>
          <div className="kpi">
            <span className="kk">VAT 7% ต้องนำส่ง</span>
            <span className="kn">{cVat < 0 ? "−" : ""}{money(Math.abs(cVat))}</span>
            <Delta cur={cVat} prev={pVat} goodWhenUp={false} />
            {c.vat && (
              <span className="kdelta" style={{ color: "var(--soft)" }}>
                VAT ขาย {money(c.vat.outputVat)} − VAT ซื้อ (มีใบกำกับ) {money(c.vat.inputVat)}
              </span>
            )}
          </div>
          <div className="kpi">
            <span className="kk">กำไรหลังหัก VAT</span>
            <span className="kn" style={{ color: cProfit >= 0 ? "var(--ok)" : "var(--margin)" }}>
              {cProfit < 0 ? "−" : ""}{money(Math.abs(cProfit))}
            </span>
            <Delta cur={cProfit} prev={pProfit} goodWhenUp />
          </div>
        </div>

        <p className="eyebrow" style={{ marginTop: 16 }}><span>เทียบ {thMonth(period)} กับ {thMonth(prevPeriod)} — แยกตามกลุ่ม</span></p>
        <div style={{ display: "flex", gap: 14, fontSize: 13, marginBottom: 8 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><span className="mcsw" style={{ background: CMP_CUR }} />{thMonth(period)}</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><span className="mcsw" style={{ background: CMP_PREV }} />{thMonth(prevPeriod)}</span>
        </div>
        {bars.length === 0 ? (
          <p style={{ fontSize: 14, color: "var(--soft)" }}>ยังไม่มีข้อมูลในสองเดือนนี้</p>
        ) : bars.map((b) => (
          <div className={`mcrow${b.key === "rev" ? " mcrev" : ""}`} key={b.key}>
            <span className="mclabel">{b.label}</span>
            <div className="mcbars">
              <div className="mcline" title={`${thMonth(period)}: ${money(b.cur)} บาท`}>
                <div className="mcbar" style={{ width: w(b.cur), background: CMP_CUR }} />
                <span className="mcval">{money(b.cur)}</span>
              </div>
              <div className="mcline" title={`${thMonth(prevPeriod)}: ${money(b.prev)} บาท`}>
                <div className="mcbar" style={{ width: w(b.prev), background: CMP_PREV }} />
                <span className="mcval soft">{money(b.prev)}</span>
              </div>
            </div>
          </div>
        ))}
        <p className="foot">
          ดึงสดจากสมุดบัญชี (เฉพาะวันที่กด "ปิดยอด" แล้ว และค่าใช้จ่ายรายเดือน/ค่าแรงที่ปิดยอดแล้ว) ·
          กำไร = รายรับ − ค่าใช้จ่าย − VAT ต้องนำส่ง (VAT ขาย ×7/107 − VAT ซื้อที่มีใบกำกับ · ยังไม่หักภาษีเงินได้)
          {isCurMonth && <> · <b>{thMonth(period)} ยังไม่จบเดือน</b> (ข้อมูลถึงวันที่ {Number(today.slice(8, 10))}) เทียบกับ {thMonth(prevPeriod)} ทั้งเดือน — ค่าเช่า/ไฟ/น้ำ มักยังไม่ได้ลงจนกว่าจะปิดยอดสิ้นเดือน</>}
        </p>
      </>
    );
  }

  return (
    <div className="card">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
        <p className="eyebrow" style={{ margin: 0 }}><span>สรุปรายเดือน</span></p>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <button className="navb" onClick={() => setPeriod(shiftMonth(period, -1))} aria-label="เดือนก่อนหน้า">‹ {thMonth(prevPeriod)}</button>
          <span style={{ fontWeight: 600, fontSize: 14, minWidth: 82, textAlign: "center" }}>{thMonth(period)}</span>
          <button className="navb" disabled={isCurMonth} style={isCurMonth ? { opacity: 0.35, cursor: "default" } : undefined}
            onClick={() => !isCurMonth && setPeriod(shiftMonth(period, 1))} aria-label="เดือนถัดไป">{thMonth(shiftMonth(period, 1))} ›</button>
        </div>
      </div>
      {autoMoved && period === shiftMonth(monthOf(today), -1) && (
        <p style={{ fontSize: 13.5, color: "var(--wait)", margin: "0 0 10px" }}>
          {thMonth(monthOf(today))} ยังไม่มีข้อมูลที่ปิดยอดแล้ว — แสดง {thMonth(period)} ให้ก่อน (กด › เพื่อดูเดือนนี้)
        </p>
      )}
      {body}
    </div>
  );
}

/* ── หน้าเจ้าหนี้รายร้าน ── */
function Payables() {
  const today = todayISO();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [openKey, setOpenKey] = useState(null);   // แถวที่กดดูรายละเอียด
  const [payKey, setPayKey] = useState(null);     // แถวที่กำลังกรอกบันทึกจ่าย
  const [form, setForm] = useState({ date: today, amount: "", method: "cash", note: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [showPaid, setShowPaid] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    try { setData(await fetchPayables()); }
    catch (e) { setErr(String((e && e.message) || e)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const startPay = (r) => {
    setPayKey(r.key); setOpenKey(r.key); setMsg("");
    setForm({ date: today, amount: s2(r.balance), method: "cash", note: "" });
  };

  const submitPay = async (r) => {
    const amt = r2(A(form.amount));
    if (!(amt > 0)) { setMsg("ใส่ยอดจ่ายก่อน"); return; }
    if (amt > r.balance + 0.005) { setMsg(`ยอดจ่ายเกินยอดค้าง (${money(r.balance)})`); return; }
    if (!form.date) { setMsg("เลือกวันที่จ่ายก่อน"); return; }
    setBusy(true); setMsg("");
    try {
      const no = await addVendorPaymentDB({ date: form.date, vendor: r.vendor, account: r.account, amount: amt, method: form.method, note: form.note.trim() });
      setPayKey(null);
      setMsg(`✓ บันทึกจ่าย ${r.vendor} ${money(amt)} บาท แล้ว (ใบสำคัญ ${no})`);
      await load();
    } catch (e) {
      setMsg("บันทึกไม่สำเร็จ: " + String((e && e.message) || e));
    } finally {
      setBusy(false);
    }
  };

  const removePay = async (p) => {
    if (!window.confirm(`ลบรายการจ่าย ${p.vendor_name} ${money(A(p.amount))} บาท (${p.voucher_no || ""})? ใบสำคัญที่ผูกไว้จะถูกลบด้วย และยอดค้างจะกลับมาเท่าเดิม`)) return;
    setBusy(true); setMsg("");
    try { await deleteVendorPaymentDB(p); setMsg("✓ ลบรายการจ่ายแล้ว"); await load(); }
    catch (e) { setMsg("ลบไม่สำเร็จ: " + String((e && e.message) || e)); }
    finally { setBusy(false); }
  };

  if (loading && !data) return <div className="card"><p style={{ fontSize: 13, color: "var(--soft)", margin: 0 }}>กำลังโหลดยอดเจ้าหนี้…</p></div>;
  if (err) return <div className="card"><p style={{ fontSize: 13, color: "var(--margin)", margin: 0 }}>โหลดข้อมูลไม่สำเร็จ: {err}</p></div>;

  const owing = data.rows.filter((r) => r.balance > 0.005);
  const settled = data.rows.filter((r) => r.balance <= 0.005);
  const total = r2(owing.reduce((s, r) => s + r.balance, 0));
  const ledgerDiff = r2(total - data.ledgerBalance);
  const daysAgo = (d) => Math.round((new Date(today + "T00:00:00") - new Date(d + "T00:00:00")) / 86400000);

  /* ฟังก์ชันวาดแถว (ไม่ใช่คอมโพเนนต์ย่อย — กันช่องกรอกหลุดโฟกัสตอนพิมพ์) */
  const renderRow = (r) => {
    const isOpen = openKey === r.key;
    const paying = payKey === r.key;
    return (
      <div className="aprow-wrap" key={r.key}>
        <div className="aprow">
          <button className="aplink" onClick={() => setOpenKey(isOpen ? null : r.key)}>
            {isOpen ? "▾" : "▸"} {r.vendor}
            {r.account === `2100${SFX}` && <span className="aptag">ร้านในเครือ</span>}
          </button>
          <span className="apamt">{money(r.balance)}</span>
          <span className="apold">
            {r.oldest ? <>ตั้งแต่ {thDate(r.oldest)}<em> · {daysAgo(r.oldest)} วัน</em></> : "จ่ายครบแล้ว"}
          </span>
          <span>
            {r.balance > 0.005 && !paying && <button className="navb" onClick={() => startPay(r)}>บันทึกจ่าย</button>}
          </span>
        </div>

        {paying && (
          <div className="apform">
            <label>วันที่จ่าย<input className="dateinput" type="date" value={form.date} max={today}
              onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} /></label>
            <label>ยอดจ่าย (บาท)<input inputMode="decimal" value={form.amount}
              onChange={(e) => setForm((f) => ({ ...f, amount: numStr(e.target.value) }))} /></label>
            <label>วิธีจ่าย
              <select value={form.method} onChange={(e) => setForm((f) => ({ ...f, method: e.target.value }))}>
                <option value="cash">เงินสด (ออกจากลิ้นชัก)</option>
                <option value="transfer">โอน</option>
              </select>
            </label>
            <label className="apnote">หมายเหตุ (ถ้ามี)<input value={form.note} placeholder="เช่น จ่ายรอบสิ้นเดือน"
              onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} /></label>
            <div className="apbtns">
              <button className="navb active" disabled={busy} onClick={() => submitPay(r)}>{busy ? "กำลังบันทึก…" : "ยืนยันจ่าย"}</button>
              <button className="navb" disabled={busy} onClick={() => setPayKey(null)}>ยกเลิก</button>
            </div>
            {form.method === "cash" && (
              <p className="aphint">จ่ายเงินสด → ยอด "ควรมีในลิ้นชัก" ของวันที่ {form.date ? thDate(form.date) : "—"} จะลดลงตามยอดนี้ (ถ้าวันนั้นนับเงินไปแล้ว ให้กลับไปเช็คยอดนับเงินอีกครั้ง)</p>
            )}
          </div>
        )}

        {isOpen && (
          <div className="apdetail">
            <div className="apsub">บิลที่ยังค้าง ({r.unpaidBills.length} วัน)</div>
            <div className="apscroll">
            {r.unpaidBills.length === 0 ? <div className="apline soft">— ไม่มี —</div> : r.unpaidBills.map((b) => (
              <div className="apline" key={b.date}>
                <span>{thDate(b.date)}</span>
                <span>ซื้อ {money(b.amount)}</span>
                <span style={{ fontWeight: 600 }}>{b.unpaid < b.amount - 0.005 ? `ค้างอีก ${money(b.unpaid)}` : `ค้าง ${money(b.unpaid)}`}</span>
              </div>
            ))}
            </div>
            <div className="apsub" style={{ marginTop: 10 }}>ประวัติการจ่าย ({r.payments.length} ครั้ง · รวม {money(r.paid)})</div>
            {r.payments.length === 0 ? <div className="apline soft">— ยังไม่เคยจ่าย —</div> : [...r.payments].reverse().map((p) => (
              <div className="apline" key={p.id}>
                <span>{thDate(p.payment_date)} <em className="soft">{p.voucher_no}</em></span>
                <span>{p.payment_method === "cash" ? "เงินสด" : "โอน"}{p.note ? ` · ${p.note}` : ""}</span>
                <span style={{ fontWeight: 600 }}>{money(A(p.amount))}
                  <button className="apdel" disabled={busy} onClick={() => removePay(p)} title="ลบรายการจ่ายนี้ (กรณีบันทึกผิด)">ลบ</button>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="card">
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <p className="eyebrow" style={{ margin: 0 }}><span>ยอดค้างเจ้าหนี้รายร้าน</span></p>
        <button className="navb" onClick={load} disabled={loading}>{loading ? "กำลังโหลด…" : "โหลดใหม่"}</button>
      </div>
      <div className="aptotal">
        <span>ยอดค้างรวม</span>
        <span className="n">{money(total)}</span>
        <span className="soft">{owing.length} ร้าน</span>
      </div>
      {msg && (
        <div className={`alertbar ${msg.startsWith("✓") ? "info" : "red"}`} style={{ cursor: "pointer" }} onClick={() => setMsg("")}>{msg}</div>
      )}

      <div className="aprow aphead"><span>ร้าน</span><span className="apamt">ค้างจ่าย</span><span>ค้างนานสุด</span><span /></div>
      {owing.length === 0 ? (
        <p style={{ fontSize: 13, color: "var(--soft)", padding: "10px 0" }}>ไม่มียอดค้างจ่าย 🎉</p>
      ) : owing.map(renderRow)}

      {settled.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <button className="aplink soft" onClick={() => setShowPaid((v) => !v)}>
            {showPaid ? "▾" : "▸"} ร้านที่จ่ายครบแล้ว ({settled.length})
          </button>
          {showPaid && settled.map(renderRow)}
        </div>
      )}

      {Math.abs(ledgerDiff) > 1 && (
        <div className="alertbar amber" style={{ marginTop: 14, fontWeight: 400 }}>
          ⚠ ยอดรวมรายร้าน ({money(total)}) ต่างจากยอดในสมุดบัญชี ({money(data.ledgerBalance)}) อยู่ {money(Math.abs(ledgerDiff))} บาท —
          ส่วนใหญ่เกิดจากมีวันที่ซื้อเชื่อ/รับของจากร้านก๋วยเตี๋ยว แต่ยังไม่ได้ลงบัญชี (เปิดวันนั้นในหน้าบันทึกรายวัน ระบบจะลงบัญชีให้เอง)
        </div>
      )}
      <p className="foot">
        ยอดค้าง = ยอดซื้อที่วิธีจ่ายเป็น "เชื่อ" (2010{SFX}) หรือ "ก๋วยเตี๋ยว" (2100{SFX}) ทุกวัน − ยอดที่บันทึกจ่ายแล้ว ·
        การจ่ายตัดบิลเก่าสุดก่อนเสมอ · กด "บันทึกจ่าย" แล้วระบบออกใบสำคัญ <b>PV-ปปดดวว-ลำดับ</b> ให้เอง
        (เดบิต เจ้าหนี้ · เครดิต เงินสด 1010 หรือ ธนาคาร 1020) · ถ้าบันทึกผิด กดชื่อร้าน → ลบรายการจ่ายนั้นได้
      </p>
    </div>
  );
}

/* ── หน้าแดชบอร์ด ── */
function Dashboard() {
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [monthlyTrend, setMonthlyTrend] = useState(null);
  const [catCompare, setCatCompare] = useState(null);

  const [rangeMode, setRangeMode] = useState("30d"); // "30d" | "range" | "month"
  const [rangeFrom, setRangeFrom] = useState("");
  const [rangeTo, setRangeTo] = useState("");
  const [rangeMonth, setRangeMonth] = useState("");
  const [rangeDaily, setRangeDaily] = useState(null);
  const [rangeLoading, setRangeLoading] = useState(true);
  const [rangeErr, setRangeErr] = useState("");

  const [profitSel, setProfitSel] = useState(null); // วันที่ที่แตะเลือกในกราฟกำไรรายวัน

  const [hist, setHist] = useState(null); // แนวโน้มกำไรรายเดือนตั้งแต่เริ่มธุรกิจ
  const [histErr, setHistErr] = useState("");
  const [histRange, setHistRange] = useState("ytd"); // "6m" | "ytd" | "all"
  useEffect(() => {
    (async () => {
      try { setHist(await fetchProfitHistory()); }
      catch (e) { setHistErr(String((e && e.message) || e)); }
    })();
  }, []);

  const [vendorVatList, setVendorVatList] = useState(null);
  const [vatTrend, setVatTrend] = useState(null);
  const [vatLoading, setVatLoading] = useState(true);
  const [vatErr, setVatErr] = useState("");

  useEffect(() => {
    (async () => {
      setLoading(true); setErr("");
      try {
        const today = todayISO();
        const curPeriod = monthOf(today);
        const prevPeriod = shiftMonth(curPeriod, -1);
        const periods = [];
        for (let i = 5; i >= 0; i--) periods.push(shiftMonth(curPeriod, -i));

        const [mTrend, curSum, prevSum] = await Promise.all([
          fetchDashboardMonthly(periods),
          fetchMonthlySummary(curPeriod),
          fetchMonthlySummary(prevPeriod),
        ]);
        setMonthlyTrend(mTrend);
        setCatCompare({ curPeriod, prevPeriod, cur: curSum, prev: prevSum });
      } catch (e) {
        setErr(String((e && e.message) || e));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const today = todayISO();
  const from30 = shiftDateISO(today, -29);
  const effFrom = rangeMode === "month" ? (rangeMonth || monthOf(today)) + "-01" : rangeMode === "range" ? (rangeFrom || from30) : from30;
  const effTo = rangeMode === "month" ? monthEnd(rangeMonth || monthOf(today)) : rangeMode === "range" ? (rangeTo || today) : today;

  useEffect(() => {
    let alive = true;
    (async () => {
      setRangeLoading(true); setRangeErr("");
      try {
        const d = await fetchDashboardDaily(effFrom, effTo);
        if (alive) setRangeDaily(d);
      } catch (e) {
        if (alive) setRangeErr(String((e && e.message) || e));
      } finally {
        if (alive) setRangeLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [effFrom, effTo]);

  useEffect(() => {
    (async () => {
      setVatLoading(true); setVatErr("");
      try {
        const list = await fetchVendorVatList();
        const vatSet = new Set(list.filter((v) => v.vat).map((v) => v.name));
        const curPeriod = monthOf(todayISO());
        const periods = [];
        for (let i = 5; i >= 0; i--) periods.push(shiftMonth(curPeriod, -i));
        const trend = await Promise.all(periods.map((p) => fetchVatSummary(p, vatSet)));
        setVendorVatList(list);
        setVatTrend(trend);
      } catch (e) {
        setVatErr(String((e && e.message) || e));
      } finally {
        setVatLoading(false);
      }
    })();
  }, []);

  const toggleVendorVat = async (name, cur) => {
    const next = !cur;
    setVendorVatList((list) => list.map((v) => (v.name === name ? { ...v, vat: next } : v)));
    try {
      await setVendorVatDB(name, next);
    } catch (e) {
      setVatErr(String((e && e.message) || e));
    }
  };

  if (loading) return <><MonthSummary /><div className="card"><p style={{ fontSize: 13, color: "var(--soft)", margin: 0 }}>กำลังโหลดข้อมูลแดชบอร์ด…</p></div></>;
  if (err) return <><MonthSummary /><div className="card"><p style={{ fontSize: 13, color: "var(--margin)", margin: 0 }}>โหลดข้อมูลไม่สำเร็จ: {err}</p></div></>;

  const rangeDays = daysBetween(effFrom, effTo);
  const rangeLabel = rangeMode === "30d" ? "30 วันล่าสุด" : rangeMode === "month" ? thMonth(rangeMonth || monthOf(today)) : `${thDate(effFrom)} – ${thDate(effTo)}`;

  // ตัดวันที่ไม่มีข้อมูลเลย (ทุกช่องทาง/รายการ = 0) ที่หัว-ท้ายช่วงออกจากกราฟ เพื่อไม่ให้เสียพื้นที่กราฟไปกับวันว่าง
  // (ตารางรายวันด้านล่างกราฟยังคงแสดงครบทุกวันเหมือนเดิม ไม่ตัด)
  const trimZeroEdges = (rows, keys) => {
    const sum = (r) => keys.reduce((s, k) => s + A(r[k]), 0);
    let start = 0, end = rows.length - 1;
    while (start <= end && sum(rows[start]) === 0) start++;
    while (end >= start && sum(rows[end]) === 0) end--;
    return start > end ? [] : rows.slice(start, end + 1);
  };

  const salesByDay = rangeDays.map((d) => {
    const s = (rangeDaily && rangeDaily.salesByDate[d]) || {};
    return { date: d, cash: A(s.cash), transfer: A(s.transfer), grab: A(s.grab), thaichuaithai: A(s.thaichuaithai) };
  });
  const expByDay = rangeDays.map((d) => {
    const g = (rangeDaily && rangeDaily.purchGroupByDate[d]) || {};
    // ค่าแรง = ค่าจ้างจากตารางเข้างาน + รายการซื้อที่จัดหมวดเป็น labor เอง (เช่น ค่าข้าวพนักงาน)
    return {
      date: d,
      food: A(g.food),
      transport: A(g.transport),
      waste_misc: A(g.waste_misc),
      labor: A(rangeDaily && rangeDaily.laborByDate[d]) + A(g.labor),
    };
  });

  /* กำไรรายวัน = ยอดขาย − VAT ขาย (ยอดขาย×7/107 เพราะราคารวม VAT แล้ว) − ค่าคอม Grab − ซื้อของทุกหมวด − ค่าแรงเช็คชื่อ
     ยังไม่หักค่าใช้จ่ายรายเดือน (ค่าเช่า ไฟ น้ำ ฯลฯ) และยังไม่คืน VAT ซื้อ — สองอย่างนี้ดูที่ตารางรายเดือน */
  const profitByDay = rangeDays.map((d) => {
    const s = (rangeDaily && rangeDaily.salesByDate[d]) || {};
    const sales = r2(CHANNELS.reduce((sum, c) => sum + A(s[c.key]), 0));
    const vat = r2(sales * 7 / 107);
    const comm = r2(A(rangeDaily && rangeDaily.commByDate && rangeDaily.commByDate[d]));
    const purch = r2(A(rangeDaily && rangeDaily.purchByDate[d]));
    const labor = r2(A(rangeDaily && rangeDaily.laborByDate[d]));
    const profit = r2(sales - vat - comm - purch - labor);
    return { date: d, sales, vat, comm, purch, labor, profit, hasData: sales > 0 || purch > 0 || labor > 0 };
  });
  const profitTrimmedRaw = (() => {
    let a = 0, b = profitByDay.length - 1;
    while (a <= b && !profitByDay[a].hasData) a++;
    while (b >= a && !profitByDay[b].hasData) b--;
    return a > b ? [] : profitByDay.slice(a, b + 1);
  })();
  const tickEveryProfit = Math.max(1, Math.ceil(profitTrimmedRaw.length / 10));
  const profitRows = profitTrimmedRaw.map((r, i) => ({ ...r, tick: i % tickEveryProfit === 0 ? String(Number(r.date.slice(8, 10))) : "" }));
  const profitSum = profitByDay.reduce((acc, r) => ({
    sales: acc.sales + r.sales, vat: acc.vat + r.vat, comm: acc.comm + r.comm, purch: acc.purch + r.purch, labor: acc.labor + r.labor, profit: acc.profit + r.profit,
    plus: acc.plus + (r.hasData && r.profit >= 0 ? 1 : 0), minus: acc.minus + (r.hasData && r.profit < 0 ? 1 : 0),
  }), { sales: 0, vat: 0, comm: 0, purch: 0, labor: 0, profit: 0, plus: 0, minus: 0 });
  const profitPick = profitSel ? profitByDay.find((r) => r.date === profitSel) : null;
  const signMoney = (v) => (v < 0 ? "−" : "") + money(Math.abs(v));

  const salesTrimmed = rangeDaily ? trimZeroEdges(salesByDay, ["cash", "transfer", "grab", "thaichuaithai"]) : [];
  const expTrimmed = rangeDaily ? trimZeroEdges(expByDay, ["food", "transport", "waste_misc", "labor"]) : [];
  const tickEverySales = Math.max(1, Math.ceil(salesTrimmed.length / 10));
  const tickEveryExp = Math.max(1, Math.ceil(expTrimmed.length / 10));

  const salesRows = salesTrimmed.map((r, i) => ({
    ...r, tick: i % tickEverySales === 0 ? String(Number(r.date.slice(8, 10))) : "",
  }));
  const expRows = expTrimmed.map((r, i) => ({
    ...r, tick: i % tickEveryExp === 0 ? String(Number(r.date.slice(8, 10))) : "",
  }));

  const channelTotals = { cash: 0, transfer: 0, grab: 0, thaichuaithai: 0 };
  if (rangeDaily) {
    rangeDays.forEach((d) => {
      const v = rangeDaily.salesByDate[d];
      if (v) CHANNELS.forEach((c) => { channelTotals[c.key] += A(v[c.key]); });
    });
  }
  const channelTotal = CHANNELS.reduce((s, c) => s + channelTotals[c.key], 0);
  const monthlyRows = monthlyTrend.map((m) => ({ ...m, label: thMonth(m.period).split(" ")[0] }));
  const fmtK = (v) => (v >= 1000 ? Math.round(v / 1000) + "k" : Math.round(v));
  const vatByPeriod = {};
  (vatTrend || []).forEach((v) => { vatByPeriod[v.period] = v; });
  const expSeries = [
    { key: "food", label: "ต้นทุนอาหาร/เครื่องดื่ม", color: "#B3261E" },
    { key: "labor", label: "ค่าแรง", color: "#2A5A78" },
    { key: "transport", label: "ค่าขนส่ง/น้ำมัน", color: "#8A6A1F" },
    { key: "waste_misc", label: "ของใช้สิ้นเปลือง/บรรจุภัณฑ์", color: "#7A4E8C" },
  ];
  const trendSeries = [{ key: "revenue", label: "ยอดขาย", color: "#1F7A4D" }, { key: "expense", label: "รายจ่ายรวม", color: "#B3261E" }];

  const RangePicker = (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginBottom: 12 }}>
      <button className={`navb${rangeMode === "30d" ? " active" : ""}`} onClick={() => setRangeMode("30d")}>30 วันล่าสุด</button>
      <button className={`navb${rangeMode === "range" ? " active" : ""}`} onClick={() => setRangeMode("range")}>ช่วงวันที่</button>
      <button className={`navb${rangeMode === "month" ? " active" : ""}`} onClick={() => setRangeMode("month")}>รายเดือน</button>
      {rangeMode === "range" && (
        <>
          <input className="dateinput" type="date" value={rangeFrom || from30} onChange={(e) => setRangeFrom(e.target.value)} />
          <span style={{ fontSize: 13.5, color: "var(--soft)" }}>ถึง</span>
          <input className="dateinput" type="date" value={rangeTo || today} onChange={(e) => setRangeTo(e.target.value)} />
        </>
      )}
      {rangeMode === "month" && (
        <input className="dateinput" type="month" value={rangeMonth || monthOf(today)} onChange={(e) => setRangeMonth(e.target.value)} />
      )}
    </div>
  );

  const curYear = today.slice(0, 4);
  const histRows = !hist ? [] : histRange === "6m" ? hist.slice(-6) : histRange === "ytd" ? hist.filter((r) => r.period.startsWith(curYear)) : hist;
  const histLast = hist && hist.length ? hist[hist.length - 1] : null;
  const histFull = hist ? hist.filter((r) => !r.partial) : [];
  const histLastFull = histFull.length ? histFull[histFull.length - 1] : null;
  const histBest = histFull.length ? histFull.reduce((b, r) => (r.profitAfterVat > b.profitAfterVat ? r : b)) : null;
  const histSignMoney = (v) => (v < 0 ? "−" : "") + money(Math.abs(v));

  return (
    <>
      <MonthSummary />
      <div className="card">
        <p className="eyebrow"><span>แนวโน้มกำไรหลังหัก VAT — รายเดือน</span></p>
        {histErr ? (
          <p style={{ fontSize: 14, color: "var(--margin)" }}>โหลดข้อมูลไม่สำเร็จ: {histErr}</p>
        ) : !hist ? (
          <p style={{ fontSize: 14, color: "var(--soft)" }}>กำลังโหลด…</p>
        ) : (
          <>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
              <button className={`navb${histRange === "6m" ? " active" : ""}`} onClick={() => setHistRange("6m")}>6 เดือน</button>
              <button className={`navb${histRange === "ytd" ? " active" : ""}`} onClick={() => setHistRange("ytd")}>ตั้งแต่ ม.ค. ปีนี้</button>
              <button className={`navb${histRange === "all" ? " active" : ""}`} onClick={() => setHistRange("all")}>ทั้งหมดตั้งแต่เริ่ม</button>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 22, marginBottom: 10 }}>
              <div><div style={{ fontSize: 13, color: "var(--soft)" }}>กำไรสะสมตั้งแต่ {thMonth(hist[0].period)}</div>
                <div style={{ fontSize: 22, fontWeight: 700, fontFamily: FONT, color: histLast.cum >= 0 ? "var(--ok)" : "var(--margin)" }}>{histSignMoney(histLast.cum)}</div></div>
              {histLastFull && <div><div style={{ fontSize: 13, color: "var(--soft)" }}>ค่าเฉลี่ยสะสม/เดือน (ถึง {thMonth(histLastFull.period)})</div>
                <div style={{ fontSize: 22, fontWeight: 700, fontFamily: FONT, color: "#C07A1A" }}>{histSignMoney(histLastFull.runAvg)}</div></div>}
              {histBest && <div><div style={{ fontSize: 13, color: "var(--soft)" }}>เดือนที่ดีที่สุด</div>
                <div style={{ fontSize: 22, fontWeight: 700 }}>{thMonth(histBest.period)} <span style={{ fontSize: 14, fontFamily: FONT, color: "var(--ok)" }}>{money(histBest.profitAfterVat)}</span></div></div>}
            </div>
            <ProfitTrendChart rows={histRows} formatValue={fmtK} />
            <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginTop: 6, fontSize: 13 }}>
              <span><span style={{ width: 10, height: 10, borderRadius: 2, background: "#1F7A4D", display: "inline-block", marginRight: 5 }} />กำไรหลังหัก VAT</span>
              <span><span style={{ width: 10, height: 10, borderRadius: 2, background: "#B3261E", display: "inline-block", marginRight: 5 }} />ขาดทุน</span>
              <span><span style={{ width: 16, height: 3, background: "#C07A1A", display: "inline-block", marginRight: 5, verticalAlign: "middle" }} />ค่าเฉลี่ยสะสมตั้งแต่เริ่มธุรกิจ</span>
              {histLast.partial && <span style={{ color: "var(--soft)" }}>* = ยังไม่จบเดือน</span>}
            </div>
            <div style={{ overflowX: "auto", marginTop: 14 }}>
              <div style={{ minWidth: 700 }}>
                <div className="histrow prhead">
                  <span>เดือน</span><span>ยอดขาย</span><span>รายจ่าย</span><span>VAT ต้องนำส่ง</span><span>กำไรหลังหัก VAT</span><span>กำไรสะสม</span><span>ค่าเฉลี่ยสะสม</span>
                </div>
                {histRows.map((r) => (
                  <div className="histrow" key={r.period} style={r.partial ? { color: "var(--soft)" } : undefined}>
                    <span className="prname">{thMonth(r.period)}{r.partial ? " *" : ""}</span>
                    <span>{money(r.revenue)}</span>
                    <span>{money(r.expense)}</span>
                    <span>{money(r.vat)}</span>
                    <span style={{ fontWeight: 600, color: r.profitAfterVat >= 0 ? "var(--ok)" : "var(--margin)" }}>{histSignMoney(r.profitAfterVat)}</span>
                    <span>{histSignMoney(r.cum)}</span>
                    <span style={{ color: "#C07A1A" }}>{histSignMoney(r.runAvg)}</span>
                  </div>
                ))}
              </div>
            </div>
            <p className="foot" style={{ marginTop: 10 }}><b>กำไรหลังหัก VAT</b> = ยอดขาย − รายจ่าย − ภาษีเงินได้ที่ลงบัญชี − VAT ต้องนำส่ง (VAT ขาย ยอดขาย×7/107 − VAT ซื้อจากร้านที่ติ๊ก "จด VAT" และค่าใช้จ่ายที่ติ๊ก "มีใบกำกับภาษี") · หัก VAT ทุกเดือนตั้งแต่เดือนแรก · <b>ค่าเฉลี่ยสะสม</b> = กำไรสะสมตั้งแต่เริ่มธุรกิจ ÷ จำนวนเดือนถึงเดือนนั้น (นับตั้งแต่ {thMonth(hist[0].period)} เสมอ ไม่ว่าเลือกช่วงไหน) · เดือนที่มี * ยังไม่จบ ค่าเช่า/ไฟ/น้ำมักยังไม่ได้ลง ตัวเลขจะลดลงอีกตอนปิดยอดสิ้นเดือน</p>
          </>
        )}
      </div>
      <div className="card">
        <p className="eyebrow"><span>ยอดขาย — {rangeLabel}</span></p>
        {RangePicker}
        {rangeLoading ? (
          <p style={{ fontSize: 14, color: "var(--soft)" }}>กำลังโหลด…</p>
        ) : rangeErr ? (
          <p style={{ fontSize: 14, color: "var(--margin)" }}>โหลดข้อมูลไม่สำเร็จ: {rangeErr}</p>
        ) : (
          <>
            <StackedBarChart rows={salesRows} series={CHANNELS} formatValue={fmtK} />
            <ChartLegend series={CHANNELS} />
            <p className="eyebrow" style={{ marginTop: 18 }}><span>สรุปช่องทาง — {rangeLabel}</span></p>
            <div style={{ display: "flex", height: 22, borderRadius: "var(--r-input)", overflow: "hidden", marginTop: 4, background: "var(--field)" }}>
              {CHANNELS.filter((c) => channelTotals[c.key] > 0).map((c) => (
                <div key={c.key} style={{ width: `${channelTotal > 0 ? (channelTotals[c.key] / channelTotal) * 100 : 0}%`, background: c.color }} title={c.label} />
              ))}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginTop: 10 }}>
              {CHANNELS.map((c) => (
                <span key={c.key} style={{ fontSize: 13.5 }}>
                  <span style={{ color: c.color }}>●</span> {c.label} {money(channelTotals[c.key])} ({channelTotal > 0 ? pct(channelTotals[c.key], channelTotal) : "0.0%"})
                </span>
              ))}
            </div>
            <p className="eyebrow" style={{ marginTop: 18 }}><span>ยอดขายรายวัน</span></p>
            <div style={{ maxHeight: 320, overflowY: "auto", marginTop: 6 }}>
              <div className="prrow prhead" style={{ position: "sticky", top: 0, background: "#fff", zIndex: 1 }}>
                <span>วันที่</span><span>เงินสด</span><span>โอน</span><span>แกร๊ป</span><span>ไทยช่วยไทย</span><span>รวม</span>
              </div>
              {rangeDays.map((d) => {
                const s = (rangeDaily && rangeDaily.salesByDate[d]) || {};
                const tot = CHANNELS.reduce((sum, c) => sum + A(s[c.key]), 0);
                return (
                  <div className="prrow" key={d}>
                    <span className="prname">{thDate(d)}</span>
                    <span>{money(A(s.cash))}</span>
                    <span>{money(A(s.transfer))}</span>
                    <span>{money(A(s.grab))}</span>
                    <span>{money(A(s.thaichuaithai))}</span>
                    <span style={{ fontWeight: 600 }}>{money(tot)}</span>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      <div className="card">
        <p className="eyebrow"><span>กำไรรายวัน — {rangeLabel}</span></p>
        <p style={{ fontSize: 13.5, color: "var(--soft)", margin: "0 0 10px" }}>เลือกช่วงวันที่ได้จากปุ่มในการ์ดยอดขายด้านบน · แตะแท่งเพื่อดูรายละเอียดของวันนั้น</p>
        {rangeLoading ? (
          <p style={{ fontSize: 14, color: "var(--soft)" }}>กำลังโหลด…</p>
        ) : rangeErr ? (
          <p style={{ fontSize: 14, color: "var(--margin)" }}>โหลดข้อมูลไม่สำเร็จ: {rangeErr}</p>
        ) : (
          <>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 18, marginBottom: 10 }}>
              <div><div style={{ fontSize: 13, color: "var(--soft)" }}>กำไรรวมช่วงนี้</div>
                <div style={{ fontSize: 22, fontWeight: 700, fontFamily: FONT, color: profitSum.profit >= 0 ? "var(--ok)" : "var(--margin)" }}>{signMoney(r2(profitSum.profit))}</div></div>
              <div><div style={{ fontSize: 13, color: "var(--soft)" }}>วันที่กำไร</div>
                <div style={{ fontSize: 22, fontWeight: 700, color: "var(--ok)" }}>{profitSum.plus} วัน</div></div>
              <div><div style={{ fontSize: 13, color: "var(--soft)" }}>วันที่ขาดทุน</div>
                <div style={{ fontSize: 22, fontWeight: 700, color: profitSum.minus ? "var(--margin)" : "var(--soft)" }}>{profitSum.minus} วัน</div></div>
            </div>
            <ProfitBarChart rows={profitRows} formatValue={fmtK} selected={profitSel} onSelect={setProfitSel} />
            <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginTop: 6, fontSize: 13 }}>
              <span><span style={{ width: 10, height: 10, borderRadius: 2, background: "#1F7A4D", display: "inline-block", marginRight: 5 }} />กำไร</span>
              <span><span style={{ width: 10, height: 10, borderRadius: 2, background: "#B3261E", display: "inline-block", marginRight: 5 }} />ขาดทุน</span>
            </div>
            {profitPick && (
              <div style={{ marginTop: 12, padding: "10px 14px", border: "1px solid var(--line, #DCE3D8)", borderRadius: 6, background: "#FAFBF8", fontSize: 13.5, lineHeight: 1.75 }}>
                <b>{thDate(profitPick.date)}</b>
                <div style={{ display: "grid", gridTemplateColumns: "1fr auto", columnGap: 16, fontFamily: FONT }}>
                  <span style={{ fontFamily: FONT }}>ยอดขาย</span><span style={{ textAlign: "right" }}>{money(profitPick.sales)}</span>
                  <span style={{ fontFamily: FONT }}>− VAT ขาย (7/107)</span><span style={{ textAlign: "right" }}>{money(profitPick.vat)}</span>
                  <span style={{ fontFamily: FONT }}>− ค่าคอม Grab</span><span style={{ textAlign: "right" }}>{money(profitPick.comm)}</span>
                  <span style={{ fontFamily: FONT }}>− ซื้อของ (ทุกหมวด)</span><span style={{ textAlign: "right" }}>{money(profitPick.purch)}</span>
                  <span style={{ fontFamily: FONT }}>− ค่าแรง (เช็คชื่อ)</span><span style={{ textAlign: "right" }}>{money(profitPick.labor)}</span>
                  <span style={{ fontFamily: FONT, fontWeight: 700, borderTop: "1px solid #CBD5C6" }}>= กำไร</span>
                  <span style={{ textAlign: "right", fontWeight: 700, borderTop: "1px solid #CBD5C6", color: profitPick.profit >= 0 ? "var(--ok)" : "var(--margin)" }}>{signMoney(profitPick.profit)}</span>
                </div>
                {profitPick.sales === 0 && profitPick.hasData && (
                  <div style={{ fontSize: 13.5, color: "var(--margin)", marginTop: 4 }}>วันนี้ยังไม่มียอดขายในระบบ (ร้านปิด หรือยังไม่ได้กดปิดยอด)</div>
                )}
              </div>
            )}
            <p className="eyebrow" style={{ marginTop: 18 }}><span>กำไรรายวัน (ตาราง)</span></p>
            <div style={{ overflowX: "auto" }}>
              <div style={{ minWidth: 640, maxHeight: 320, overflowY: "auto", marginTop: 6 }}>
                <div className="profitrow prhead" style={{ position: "sticky", top: 0, background: "#fff", zIndex: 1 }}>
                  <span>วันที่</span><span>ยอดขาย</span><span>VAT ขาย</span><span>ค่าคอม Grab</span><span>ซื้อของ</span><span>ค่าแรง</span><span>กำไร</span>
                </div>
                {profitByDay.map((r) => (
                  <div className="profitrow" key={r.date} onClick={() => setProfitSel(r.date === profitSel ? null : r.date)}
                    style={{ cursor: "pointer", background: r.date === profitSel ? "#EEF2EC" : undefined }}>
                    <span className="prname">{thDate(r.date)}</span>
                    <span>{money(r.sales)}</span>
                    <span>{money(r.vat)}</span>
                    <span>{money(r.comm)}</span>
                    <span>{money(r.purch)}</span>
                    <span>{money(r.labor)}</span>
                    <span style={{ fontWeight: 600, color: !r.hasData ? "var(--soft)" : r.profit >= 0 ? "var(--ok)" : "var(--margin)" }}>{r.hasData ? signMoney(r.profit) : "—"}</span>
                  </div>
                ))}
                <div className="profitrow prhead" style={{ position: "sticky", bottom: 0, background: "#fff" }}>
                  <span>รวม</span><span>{money(r2(profitSum.sales))}</span><span>{money(r2(profitSum.vat))}</span><span>{money(r2(profitSum.comm))}</span>
                  <span>{money(r2(profitSum.purch))}</span><span>{money(r2(profitSum.labor))}</span>
                  <span style={{ color: profitSum.profit >= 0 ? "var(--ok)" : "var(--margin)" }}>{signMoney(r2(profitSum.profit))}</span>
                </div>
              </div>
            </div>
            <p className="foot" style={{ marginTop: 10 }}><b>กำไรรายวัน</b> = ยอดขาย − VAT ขาย (ยอดขาย×7/107 เพราะราคาขายรวม VAT แล้ว) − ค่าคอม Grab − ซื้อของทุกหมวด − ค่าแรงจากการเช็คชื่อ · <b>ยังไม่หักค่าใช้จ่ายรายเดือน</b> (ค่าเช่า ไฟ น้ำ POS ฯลฯ) และ<b>ยังไม่คืน VAT ซื้อ</b> จากร้านที่ออกใบกำกับภาษี — สองอย่างนี้ดูที่ตาราง "แนวโน้มรายเดือน" และการ์ด VAT ด้านล่าง · ไม่หักภาษีเงินได้ (คิดเป็นรายปี) · วันที่ยังไม่กดปิดยอดอาจยังไม่มียอดขาย ทำให้ดูเหมือนขาดทุน</p>
          </>
        )}
      </div>

      <div className="card">
        <p className="eyebrow"><span>แนวโน้มรายเดือน — ยอดขาย vs รายจ่าย (6 เดือน)</span></p>
        <LineChart rows={monthlyRows} series={trendSeries} formatValue={fmtK} />
        <ChartLegend series={trendSeries} />
        <div style={{ overflowX: "auto", marginTop: 14 }}>
          <div style={{ minWidth: 1070 }}>
            <div className="trendrow prhead">
              <span>เดือน</span><span>ยอดขาย</span><span>รายจ่ายรวม</span><span>กำไร</span><span>Gross Margin</span><span>EBITDA</span><span>ภาษี</span><span>ค่าเสื่อมราคา</span><span>กำไรสุทธิ</span><span>VAT ต้องนำส่ง</span><span>กำไรหลังหัก VAT</span>
            </div>
            {monthlyTrend.map((m) => {
              const v = vatByPeriod[m.period];
              const profitAfterVat = v ? r2(m.netProfitAfterTax - v.profitVat) : null;
              return (
                <div className="trendrow" key={m.period}>
                  <span className="prname">{thMonth(m.period)}</span>
                  <span>{money(m.revenue)}</span>
                  <span>{money(m.expense)}</span>
                  <span style={{ color: m.profit >= 0 ? "var(--ok)" : "var(--margin)" }}>{money(m.profit)}</span>
                  <span>{m.revenue > 0 ? pct(m.revenue - m.foodCost, m.revenue) : "—"}</span>
                  <span style={{ color: m.ebitda >= 0 ? "var(--ok)" : "var(--margin)" }}>{money(m.ebitda)}</span>
                  <span>{money(m.tax)}</span>
                  <span>{money(m.depreciation)}</span>
                  <span style={{ fontWeight: 600, color: m.netProfitAfterTax >= 0 ? "var(--ok)" : "var(--margin)" }}>{money(m.netProfitAfterTax)}</span>
                  <span style={{ color: v ? (v.netVat > 0 ? "var(--margin)" : "var(--ok)") : undefined }}>
                    {v ? (v.netVat < 0 ? `เครดิต ${money(Math.abs(v.netVat))}` : money(v.netVat)) : "…"}
                  </span>
                  <span style={{ fontWeight: 600, color: profitAfterVat === null ? undefined : profitAfterVat >= 0 ? "var(--ok)" : "var(--margin)" }}>
                    {profitAfterVat === null ? "…" : money(profitAfterVat)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
        <p className="foot">Gross Margin = (ยอดขาย − ต้นทุนอาหาร/เครื่องดื่ม) ÷ ยอดขาย · EBITDA = กำไร + บวกค่าเสื่อมราคากลับ · <b>กำไรสุทธิ</b> = กำไร − ภาษีเงินได้ (ยังเป็น 0 เพราะยังไม่เคยลงบัญชีภาษีเงินได้หรือค่าเสื่อมราคาเลย) · <b>กำไรหลังหัก VAT</b> = กำไรสุทธิ − VAT ที่ต้องนำส่งเดือนนั้น (เป็นคนละภาษีกับภาษีเงินได้ — ดูรายละเอียดที่การ์ด VAT ด้านล่าง) · ตัวเลขทั้งสองคอลัมน์นี้ดูใกล้กันในหลายเดือนเพราะข้อมูลยังไม่ครบ (ภาษีเงินได้ = 0 เสมอ, VAT = 0 ในเดือนที่นำเข้าข้อมูลเก่าจาก Excel) ไม่ใช่เพราะเป็นตัวเดียวกัน</p>
      </div>

      <div className="card">
        <p className="eyebrow"><span>รายจ่ายรายวัน — {rangeLabel} (แยกตามหมวด)</span></p>
        {rangeLoading ? (
          <p style={{ fontSize: 14, color: "var(--soft)" }}>กำลังโหลด…</p>
        ) : rangeErr ? (
          <p style={{ fontSize: 14, color: "var(--margin)" }}>โหลดข้อมูลไม่สำเร็จ: {rangeErr}</p>
        ) : (
          <>
            <StackedBarChart rows={expRows} series={expSeries} formatValue={fmtK} />
            <ChartLegend series={expSeries} />
            <p className="foot" style={{ marginTop: 10 }}>แบ่งหมวดตามบัญชีของแต่ละรายการที่ซื้อ (เหมือนตาราง "หมวดรายจ่าย" ด้านล่าง) · ไม่รวมค่าใช้จ่ายรายเดือนคงที่ (ค่าเช่า ค่าไฟ ค่าน้ำ POS ฯลฯ) เพราะลงบัญชีเป็นก้อนตอนปิดยอดสิ้นเดือนเท่านั้น ไม่มีตัวเลขรายวัน</p>
            <p className="eyebrow" style={{ marginTop: 14 }}><span>รายจ่ายรายวัน (ตาราง)</span></p>
            <div style={{ maxHeight: 320, overflowY: "auto", marginTop: 6 }}>
              <div className="prrow prhead" style={{ position: "sticky", top: 0, background: "#fff", zIndex: 1 }}>
                <span>วันที่</span><span>อาหาร/เครื่องดื่ม</span><span>ค่าแรง</span><span>ขนส่ง/น้ำมัน</span><span>ของใช้สิ้นเปลือง</span><span>รวม</span>
              </div>
              {rangeDays.map((d) => {
                const g = (rangeDaily && rangeDaily.purchGroupByDate[d]) || {};
                const food = A(g.food);
                const transport = A(g.transport);
                const wasteMisc = A(g.waste_misc);
                const labor = A(rangeDaily && rangeDaily.laborByDate[d]) + A(g.labor);
                const tot = food + labor + transport + wasteMisc;
                return (
                  <div className="prrow" key={d}>
                    <span className="prname">{thDate(d)}</span>
                    <span>{money(food)}</span>
                    <span>{money(labor)}</span>
                    <span>{money(transport)}</span>
                    <span>{money(wasteMisc)}</span>
                    <span style={{ fontWeight: 600 }}>{money(tot)}</span>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {catCompare && (
        <div className="card">
          <p className="eyebrow"><span>หมวดรายจ่าย — {thMonth(catCompare.curPeriod)} เทียบ {thMonth(catCompare.prevPeriod)}</span></p>
          <div className="prrow prhead"><span>หมวด</span><span>{thMonth(catCompare.curPeriod)}</span><span>{thMonth(catCompare.prevPeriod)}</span><span>เปลี่ยนแปลง</span></div>
          {COST_GROUP_ORDER.map((g) => {
            const cur = catCompare.cur.groups[g] || 0;
            const prev = catCompare.prev.groups[g] || 0;
            const diff = r2(cur - prev);
            return (
              <div className="prrow" key={g}>
                <span className="prname">{COST_GROUP_LABEL[g]}</span>
                <span>{money(cur)}</span>
                <span>{money(prev)}</span>
                <span style={{ color: diff > 0 ? "var(--margin)" : diff < 0 ? "var(--ok)" : undefined }}>
                  {diff === 0 ? "—" : `${diff > 0 ? "▲" : "▼"} ${money(Math.abs(diff))}`}
                </span>
              </div>
            );
          })}
        </div>
      )}

      <div className="card">
        <p className="eyebrow"><span>VAT ที่ต้องยื่น ภ.พ.30 รายเดือน (ประมาณการ)</span></p>
        {vatLoading ? (
          <p style={{ fontSize: 14, color: "var(--soft)" }}>กำลังโหลด…</p>
        ) : vatErr ? (
          <p style={{ fontSize: 14, color: "var(--margin)" }}>โหลดข้อมูลไม่สำเร็จ: {vatErr}</p>
        ) : (
          <>
            <div className="prrow prhead"><span>เดือน</span><span>VAT ขาย</span><span>VAT ซื้อ</span><span>ต้องนำส่ง</span></div>
            {vatTrend.map((v) => (
              <div className="prrow" key={v.period}>
                <span className="prname">
                  {thMonth(v.period)}
                  {v.revenueMismatch && (
                    <span title={`ยอดขายตามบัญชี ${money(v.revenue)} แต่ยอดในตารางขายรายวัน (daily_sales) รวมได้ ${money(v.dailySalesTotal)} — ไม่ตรงกัน เดือนนี้อาจเป็นข้อมูลนำเข้าเก่า ควรตรวจสอบก่อนยื่นจริง`}
                      style={{ color: "var(--margin)", marginLeft: 4, cursor: "help" }}>⚠</span>
                  )}
                </span>
                <span>{money(v.outputVat)}</span>
                <span>{money(v.inputVat)}</span>
                <span style={{ fontWeight: 600, color: v.netVat > 0 ? "var(--margin)" : "var(--ok)" }}>
                  {v.netVat < 0 ? `เครดิต ${money(Math.abs(v.netVat))}` : money(v.netVat)}
                </span>
              </div>
            ))}
            <p className="foot">
              ประมาณการจากข้อมูลในระบบเท่านั้น — VAT ขาย = ยอดขายตามบัญชี×7/107, VAT ซื้อ = เฉพาะยอดซื้อจากร้านที่ติ๊ก "จด VAT" ด้านล่าง บวกค่าใช้จ่ายรายเดือนที่ติ๊ก "มีใบกำกับภาษี" (แก้ได้ที่หน้า "ค่าใช้จ่ายรายเดือน") · เครื่องหมาย <b style={{ color: "var(--margin)" }}>⚠</b> = ยอดขายตามบัญชีกับยอดรวมตารางขายรายวันไม่ตรงกัน (มักเป็นเดือนที่นำเข้าข้อมูลเก่าแบบไม่แยกรายวัน) ชี้ที่เครื่องหมายเพื่อดูตัวเลขทั้งสองฝั่ง · ก่อนยื่นจริงทุกเดือน ควรให้นักบัญชี/สำนักงานบัญชีตรวจสอบตัวเลขอีกครั้งเสมอ
            </p>
            <p className="eyebrow" style={{ marginTop: 16 }}><span>ร้านค้าที่จด VAT (ออกใบกำกับภาษีได้)</span></p>
            <div style={{ maxHeight: 220, overflowY: "auto", marginTop: 6 }}>
              {!vendorVatList || vendorVatList.length === 0 ? (
                <p className="foot" style={{ marginTop: 0 }}>ยังไม่มีร้านค้าในระบบ</p>
              ) : vendorVatList.map((v) => (
                <label key={v.name} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 0", fontSize: 14, borderBottom: "1px solid var(--rule)" }}>
                  <input type="checkbox" checked={v.vat} onChange={() => toggleVendorVat(v.name, v.vat)} />
                  {v.name}
                </label>
              ))}
            </div>
          </>
        )}
      </div>
    </>
  );
}

/* ═══════════ การ์ดค่าแรง (14 ธ.ค. 2569 บอสหนึ่ง "แก้เลย") ═══════════
   แบบเดียวกับการ์ดโรงลูกชิ้น / ซัน-เกด (gb-src/main.jsx WageCard) · พนักงานทุกคนเป็นรายวัน
   ติ๊กมา → ค่าแรง + พิเศษ − หัก · "จ่าย" ขึ้นยอดให้เอง แก้ได้ · ปุ่ม "ฝาก" = จ่าย 0 · ไม่ติ๊กมา = ช่อง "รับเงิน"
   จ่ายเกิน/รับเงิน = หักยอดฝากก่อน ที่เหลือเป็นค้างเบิก (staff_advances) · จ่ายขาด = หักค้างเบิกก่อน (advance_deducted) ที่เหลือฝาก (deferred)
   มีทั้งยอดฝากและค้างเบิก → คู่หักลบ (is_offset: จ่าย +X / เบิก −X ไม่ใช่เงินสด → ใบ -Z Dr 2020 / Cr 1032)
   เงินออกจากลิ้นชักร้าน · ใบบัญชีรายวันลงอัตโนมัติจากตัวเลขบนหน้า (journals) */
const WCK = "เช็คชื่อ", wIsCk = (x) => String((x && x.note) || "").startsWith(WCK);
const WBal = ({ b }) => b > 0.004 ? <b className="wbal dep">รวมฝาก {dec(b)}</b>
  : b < -0.004 ? <b className="wbal adv">ค้างเบิก {dec(-b)}</b> : <span className="wbal zero">คงเหลือ 0</span>;
const WInp = ({ value, onChange, label, ph, left, disabled }) => (
  <input className={`winp${left ? " left" : ""}`} inputMode={left ? undefined : "decimal"} aria-label={label} placeholder={ph}
    value={value} disabled={disabled} onChange={(e) => onChange(left ? e.target.value : e.target.value.replace(/[^\d.]/g, ""))} />
);

function WageCardLaab({ date, employees, wd, pays, advs, closed, onSaved, onError, onEmployee, onReorder, wash: washOn }) {
  const att = (wd && wd.att) || [];
  const [draft, setDraft] = useState({});
  /* คนล้างถ้วยวันนี้ (14 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" — ร้านก๋วยเตี๋ยว) · ค่าเริ่มต้น = ที่บันทึกวันนี้ / คนล้างล่าสุด */
  const [orig, setOrig] = useState("");   // ลายเซ็นของที่บันทึกไว้จริง (เทียบว่ามีการแก้ไหม)
  const [washWho, setWashWho] = useState("");
  const [washAmt, setWashAmt] = useState("100");
  const [busy, setBusy] = useState(false);
  const [mng, setMng] = useState(false);
  const [nw, setNw] = useState({ name: "", rate: "" });
  const [rates, setRates] = useState({});
  const empSig = employees.map((e) => `${e.id}:${A(e.rate)}:${e.is_active ? 1 : 0}`).sort().join("|");
  useEffect(() => {
    const dr = {};
    for (const e of employees) {
      const a = att.find((t) => t.employee_id === e.id);
      const mine = (l) => l.filter((v) => v.employee_id === e.id && wIsCk(v) && !v.is_offset).reduce((t, v) => t + A(v.amount), 0);
      const ckP = r2(mine(pays)), ckA = r2(mine(advs));
      if (!a) { const P0 = r2(ckP + ckA); dr[e.id] = { on: false, w: A(e.rate), x: "", h: "", p: P0 ? String(P0) : "", note: "", tc: false }; continue; }
      const T = A(a.amount), X = A(a.extra_amount), H = A(a.deduct_amount), Wa = A(a.wash_amount), ded = Math.min(A(a.advance_deducted), T);
      const P = a.deferred ? ckP : r2(T - ded + ckP + ckA);
      dr[e.id] = { on: true, w: r2(T - X - Wa + H), x: X ? String(X) : "", h: H ? String(H) : "", p: String(P), note: a.note || "", tc: false };
    }
    setDraft(dr);
    const wt = washOn ? att.find((a) => A(a.wash_amount) > 0) : null;
    setOrig(wageSig(dr, wt ? `${wt.employee_id}:${A(wt.wash_amount)}` : ""));
    if (washOn) {
      const today = att.find((a) => A(a.wash_amount) > 0), lw = wd && wd.lastWash;
      if (today) { setWashWho(today.employee_id); setWashAmt(String(A(today.wash_amount))); }
      else if (att.length) { setWashWho(""); setWashAmt(lw ? String(A(lw.wash_amount)) : "100"); }   // บันทึกวันนี้แล้ว ไม่มีคนล้าง
      else { setWashWho(lw ? lw.employee_id : ""); setWashAmt(lw ? String(A(lw.wash_amount)) : "100"); }
    }
    setRates(Object.fromEntries(employees.map((e) => [e.id, String(A(e.rate) || "")])));
  }, [wd, pays, advs, empSig]); // eslint-disable-line — empSig: ย้ายลำดับ (▲▼) ไม่ล้างที่กรอกค้างไว้
  const shown = employees.filter((e) => e.is_active || att.some((a) => a.employee_id === e.id));
  const washOf = (id, who = washWho, amt = washAmt) => (washOn && who && who === id ? A(amt) : 0);
  const upd = (id, patch) => setDraft((dr) => {
    const d = { ...dr[id], ...patch, tc: true };
    if ("x" in patch || "h" in patch) d.p = String(Math.max(0, r2(d.w + A(d.x) - A(d.h) + washOf(id))));
    return { ...dr, [id]: d };
  });
  const tick = (e, on) => setDraft((dr) => {
    const w = (dr[e.id] && dr[e.id].w) || A(e.rate);
    return { ...dr, [e.id]: on ? { on: true, w, x: "", h: "", p: String(r2(w + washOf(e.id))), note: "", tc: true } : { ...dr[e.id], on: false, x: "", h: "", p: "", tc: true } };
  });
  /* เปลี่ยนคนล้าง/จำนวน → ยอด "จ่าย" ของคนเดิมและคนใหม่ คิดใหม่ */
  const setWash = (who, amt) => {
    const ids = [washWho, who].filter(Boolean);
    setWashWho(who); setWashAmt(amt);
    setDraft((dr) => {
      const n = { ...dr };
      ids.forEach((id) => { const d = n[id]; if (d && d.on) n[id] = { ...d, tc: true, p: String(Math.max(0, r2(d.w + A(d.x) - A(d.h) + washOf(id, who, amt)))) }; });
      return n;
    });
  };
  /* ☐ เหมือนเมื่อวาน (15 ธ.ค. 2569): กรอกการ์ดตามวันเช็คชื่อล่าสุดก่อนหน้า — ยังไม่บันทึก · เอาติ๊กออก = กลับเป็นค่าก่อนติ๊ก
     มา/ไม่มา · พิเศษ · หัก · หมายเหตุ · คนล้างถ้วย ตามวันนั้น · จ่าย: วันนั้นฝากหมด → 0 · จ่ายครบ → ค่าแรงวันนี้ · จ่ายบางส่วน → ยอดเดิม
     ไม่คัดลอก "รับเงิน" ของคนที่ไม่มา */
  const prev = wd && wd.prev;
  const [copy, setCopy] = useState(null);   // { draft, washWho, washAmt } ก่อนติ๊ก
  useEffect(() => { setCopy(null); }, [wd]);
  const copyPrev = (on) => {
    if (!on) { if (copy) { setDraft(copy.draft); setWashWho(copy.washWho); setWashAmt(copy.washAmt); } setCopy(null); return; }
    if (!prev) return;
    setCopy({ draft, washWho, washAmt });
    const pw = washOn ? prev.att.find((a) => A(a.wash_amount) > 0) : null;
    const who = pw && shown.some((e) => e.id === pw.employee_id) ? pw.employee_id : "", amt = pw ? String(A(pw.wash_amount)) : washAmt;
    if (washOn) { setWashWho(who); setWashAmt(amt); }
    const dr = { ...draft };
    for (const e of shown) {
      const a = prev.att.find((x) => x.employee_id === e.id), w = A(e.rate);
      if (!a) { dr[e.id] = { on: false, w, x: "", h: "", p: "", note: "", tc: true }; continue; }
      const X = A(a.extra_amount), H = A(a.deduct_amount), Wa = washOn && who === e.id ? A(amt) : 0;
      const T = Math.max(0, r2(w + X - H + Wa)), Ty = A(a.amount), Py = A(prev.paid[e.id]);
      const p = Py <= 0.004 ? 0 : Py >= Ty - 0.004 ? T : Py;
      dr[e.id] = { on: true, w, x: X ? String(X) : "", h: H ? String(H) : "", p: String(p), note: a.note || "", tc: true };
    }
    setDraft(dr);
  };
  const prevLabel = prev ? (() => { const [, m, dd] = prev.date.split("-"); return `${+dd} ${THMON[+m - 1]}`; })() : "";
  /* ยอดก่อนเช็คชื่อวันนี้ (ไม่นับรายการที่การ์ดนี้สร้างวันนี้ รวมคู่หักลบ) */
  const base = (id) => {
    const a = att.find((x) => x.employee_id === id);
    const ckP = pays.filter((p) => p.employee_id === id && wIsCk(p)).reduce((t, p) => t + A(p.amount), 0);
    const ckA = advs.filter((v) => v.employee_id === id && wIsCk(v)).reduce((t, v) => t + A(v.amount), 0);
    const dep = r2(A(wd && wd.depOwed[id]) - (a && a.deferred ? A(a.amount) : 0) + ckP);
    const adv = r2(A(wd && wd.advOwed[id]) - ckA + (a && !a.deferred ? Math.min(A(a.advance_deducted), A(a.amount)) : 0));
    return { dep, adv, net: r2(dep - adv) };
  };
  const plan = (id) => {
    const d = draft[id], b = base(id), X = d.on ? A(d.x) : 0, H = d.on ? A(d.h) : 0, Wa = d.on ? washOf(id) : 0, T = d.on ? r2(d.w + X + Wa - H) : 0;
    if (T < -0.004) return { err: "หักเกินค่าแรง" };
    if (d.on && String(d.p).trim() === "") return { err: "ใส่ยอดจ่าย" };
    const P = A(d.p);
    let deferred = false, ded = 0, pay = 0, adv = 0, dep1 = b.dep, adv1 = b.adv;
    if (P >= T - 0.004) {
      const E = r2(Math.max(0, P - T));
      pay = r2(Math.min(Math.max(b.dep, 0), E)); adv = r2(E - pay); dep1 = r2(b.dep - pay); adv1 = r2(b.adv + adv);
    } else {
      const S = r2(T - P), V = Math.max(b.adv, 0);
      if (V >= S - 0.004) { ded = S; adv1 = r2(b.adv - S); }
      else { deferred = true; pay = r2(P); dep1 = r2(b.dep + T - P); }
    }
    const off = dep1 > 0.004 && adv1 > 0.004 ? r2(Math.min(dep1, adv1)) : 0;
    return { T, X, H, Wa, P, deferred, ded, pay, adv, off, after: r2(b.net + T - P) };
  };
  const sumT = r2(shown.reduce((t, e) => { const d = draft[e.id]; return t + (d && d.on ? d.w + A(d.x) - A(d.h) + washOf(e.id) : 0); }, 0));
  const sumP = r2(shown.reduce((t, e) => { const d = draft[e.id]; return t + (d ? A(d.p) : 0); }, 0));
  // ฝากวันนี้ (15 ธ.ค. 2569) = ค่าแรงวันนี้ที่ยังไม่ได้รับ (มา แต่จ่ายน้อยกว่าค่าแรง และไม่ได้หักเบิก)
  const sumD = r2(shown.reduce((t, e) => { const d = draft[e.id]; if (!d || !d.on) return t; const pl = plan(e.id); return t + (!pl.err && pl.deferred ? r2(pl.T - pl.P) : 0); }, 0));
  const [mvBusy, setMvBusy] = useState(false);
  const move = async (i, dir) => {
    if (mvBusy) return; setMvBusy(true);
    try { onReorder(await moveEmployeeDB(employees, i, dir)); } catch (er) { onError(String(er.message || er)); } finally { setMvBusy(false); }
  };
  const empName = (id) => (employees.find((e) => e.id === id) || {}).name || "?";
  /* รายการที่ลงจากหน้าอื่น (ตารางค่าแรงหน้าคลังกลาง / แบบเดิม) วันนี้ — โชว์ให้เห็น แก้ที่นี่ไม่ได้ */
  const others = [
    ...pays.filter((p) => !wIsCk(p) && !p.is_offset).map((p) => `${empName(p.employee_id)} จ่ายที่ฝาก ${dec(A(p.amount))}`),
    ...advs.filter((a) => !wIsCk(a) && !a.is_offset).map((a) => `${empName(a.employee_id)} เบิก ${dec(A(a.amount))}`),
  ];
  const chk = (r) => { if (r.error) throw r.error; return r; };
  const save = async () => {
    const on = shown.filter((e) => draft[e.id] && draft[e.id].on), plans = {};
    const washChanged = (id) => { const a = att.find((x) => x.employee_id === id); return !!(draft[id] && draft[id].on && a && A(a.wash_amount) !== washOf(id)); };
    if (washOn && washWho && A(washAmt) > 0 && !(draft[washWho] && draft[washWho].on)) { onError(`${empName(washWho)} ล้างถ้วยแต่ยังไม่ได้ติ๊กมา — ติ๊กมา หรือเลือก "ไม่มีคนล้าง"`); return; }
    for (const e of shown) if (draft[e.id] && (draft[e.id].tc || washChanged(e.id))) { const pl = plan(e.id); if (pl.err) { onError(`${e.name}: ${pl.err}`); return; } plans[e.id] = pl; }
    const touched = Object.keys(plans);
    setBusy(true);
    try {
      if (touched.length) {
        chk(await supabase.from("staff_wage_payments").delete().eq("entity", ENTITY).eq("pay_date", date).in("employee_id", touched).like("note", WCK + "%"));
        chk(await supabase.from("staff_advances").delete().eq("entity", ENTITY).eq("advance_date", date).in("employee_id", touched).like("note", WCK + "%"));
      }
      chk(await supabase.from("staff_attendance").delete().eq("entity", ENTITY).eq("work_date", date));
      const now = new Date().toISOString();
      /* คนที่ไม่ได้แก้ = คงค่าเดิม (รวม "หักเบิก" ที่ลงจากตารางค่าแรงหน้าคลังกลาง) */
      const rows = on.map((e) => {
        const old = att.find((x) => x.employee_id === e.id) || {}, pl = plans[e.id], d = draft[e.id];
        return pl
          ? { entity: ENTITY, work_date: date, employee_id: e.id, amount: pl.T, extra_amount: pl.X, deduct_amount: pl.H, wash_amount: pl.Wa, note: d.note.trim() || null, deferred: pl.deferred, advance_deducted: pl.ded, updated_at: now }
          : { entity: ENTITY, work_date: date, employee_id: e.id, amount: A(old.amount), extra_amount: A(old.extra_amount), deduct_amount: A(old.deduct_amount), wash_amount: A(old.wash_amount), note: old.note ?? null, deferred: !!old.deferred, advance_deducted: A(old.advance_deducted), updated_at: now };
      });
      if (rows.length) chk(await supabase.from("staff_attendance").insert(rows));
      const py = [
        ...touched.filter((i) => plans[i].pay > 0).map((i) => ({ entity: ENTITY, pay_date: date, employee_id: i, amount: plans[i].pay, note: WCK })),
        ...touched.filter((i) => plans[i].off > 0).map((i) => ({ entity: ENTITY, pay_date: date, employee_id: i, amount: plans[i].off, note: WCK + " หักลบยอดฝากกับค้างเบิก", is_offset: true })),
      ];
      if (py.length) chk(await supabase.from("staff_wage_payments").insert(py));
      const av = [
        ...touched.filter((i) => plans[i].adv > 0).map((i) => ({ entity: ENTITY, advance_date: date, employee_id: i, amount: plans[i].adv, payment_method: "cash", note: WCK + (draft[i].on ? " (จ่ายเกินค่าแรง)" : " (รับเงินวันไม่มา)") })),
        ...touched.filter((i) => plans[i].off > 0).map((i) => ({ entity: ENTITY, advance_date: date, employee_id: i, amount: -plans[i].off, payment_method: "cash", note: WCK + " หักลบยอดฝากกับค้างเบิก", is_offset: true })),
      ];
      if (av.length) chk(await supabase.from("staff_advances").insert(av));
      await onSaved();
    } catch (er) { onError("บันทึกเช็คชื่อไม่ได้: " + String((er && er.message) || er)); }
    setBusy(false);
  };
  const addEmp = async () => {
    const name = nw.name.trim();
    if (!name) { onError("ใส่ชื่อพนักงาน"); return; }
    try { await onEmployee(null, { name, pay_type: "daily", rate: A(nw.rate), is_active: true }); setNw({ name: "", rate: "" }); }
    catch (er) { onError(String((er && er.message) || er)); }
  };
  const dis = busy || closed;
  return (
    <div className="wcard">
      {!shown.length ? <p className="enote" style={{ marginTop: 0 }}>ยังไม่มีรายชื่อพนักงาน กด "จัดการพนักงาน" ด้านล่างเพื่อเพิ่ม</p> : <>
        {prev && !closed && (
          <label className="wcopy"><input type="checkbox" checked={!!copy} disabled={busy} onChange={(ev) => copyPrev(ev.target.checked)} />
            เหมือนเมื่อวาน <span className="wk">({prevLabel}){copy ? " — ตรวจแล้วกด บันทึกเช็คชื่อ" : ""}</span></label>
        )}
        {washOn && (
          <div className="wwash">
            <span>คนล้างถ้วยวันนี้</span>
            <select aria-label="คนล้างถ้วยวันนี้" value={washWho} disabled={dis} onChange={(ev) => setWash(ev.target.value, washAmt)}>
              <option value="">ไม่มีคนล้าง</option>
              {shown.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
            <span>+</span>
            <input className="winp" inputMode="decimal" aria-label="ค่าล้างถ้วย" value={washAmt} disabled={dis}
              onChange={(ev) => setWash(washWho, ev.target.value.replace(/[^\d.]/g, ""))} />
          </div>
        )}
        {washOn && washWho && !(draft[washWho] && draft[washWho].on) && <p className="werr" style={{ marginTop: 0 }}>{empName(washWho)} ยังไม่ได้ติ๊กมา — ค่าล้างถ้วยยังไม่ถูกนับ</p>}
        {shown.map((e) => {
          const d = draft[e.id] || { on: false, w: A(e.rate), x: "", h: "", p: "", note: "", tc: false };
          const pl = draft[e.id] ? plan(e.id) : null;
          const isDep = d.on && String(d.p).trim() !== "" && A(d.p) === 0, Tn = Math.max(0, r2(d.w + A(d.x) - A(d.h)));
          const bal = pl && !pl.err ? pl.after : r2(A(wd && wd.depOwed[e.id]) - A(wd && wd.advOwed[e.id]));
          return (
            <div key={e.id} className={`wrow${d.on ? " on" : ""}`}>
              <div className="wtop">
                <input type="checkbox" aria-label={"มา " + e.name} checked={d.on} disabled={dis} onChange={(x) => tick(e, x.target.checked)} />
                <span className="wname">{e.name}</span>
                <span className="wk">{d.on ? `(${dec(d.w)}/วัน)` : "ไม่มา"}</span>
                {d.on && <button type="button" className={`wdep${isDep ? " on" : ""}`} aria-pressed={isDep} disabled={dis}
                  onClick={() => upd(e.id, { p: isDep ? String(Tn) : "0" })}>ฝาก</button>}
                <span className="wbalbox" style={{ marginLeft: d.on ? 6 : "auto" }}><WBal b={bal} /></span>
              </div>
              {d.on && <>
                {washOf(e.id) > 0 && <span className="wwtag">+ ล้างถ้วย {dec(washOf(e.id))}</span>}
                <div className="wgrid">
                  <span className="wk">ค่าแรง</span><span className="wval">{dec(d.w)}</span>
                  <span className="wk">+ พิเศษ</span><WInp label="ค่าแรงพิเศษ" ph="0" value={d.x} disabled={dis} onChange={(v) => upd(e.id, { x: v })} />
                  <span className="wk">− หัก</span><WInp label="หัก" ph="0" value={d.h} disabled={dis} onChange={(v) => upd(e.id, { h: v })} />
                  <span className="wk">จ่าย</span><WInp label="จ่าย" value={d.p} disabled={dis} onChange={(v) => upd(e.id, { p: v })} />
                </div>
                {(A(d.x) > 0 || A(d.h) > 0 || d.note) && <div className="wline"><span className="wk">หมายเหตุ</span>
                  <WInp left label="หมายเหตุ" ph="เช่น OT 2 ชม. / หยุดไม่บอก / ทำของเสียหาย" value={d.note} disabled={dis} onChange={(v) => upd(e.id, { note: v })} /></div>}
              </>}
              {!d.on && <div className="wline short"><span className="wk">รับเงิน</span>
                <WInp label="รับเงิน" ph="0" value={d.p} disabled={dis} onChange={(v) => upd(e.id, { p: v })} /></div>}
              {pl && pl.err && <p className="werr">{pl.err}</p>}
            </div>
          );
        })}
        <p className="wsum">รวมค่าแรงวันนี้ <b>{dec(sumT)}</b> · จ่ายจากลิ้นชักวันนี้ <b>{dec(sumP)}</b> · <span className="wsdep">ฝาก <b>{dec(sumD)}</b></span></p>
        {wd && <WageSave className="btn wsave" busy={busy} locked={closed} onSave={save} any={wageAny(draft)}
          saved={att.length > 0 || pays.some(wIsCk) || advs.some(wIsCk)} at={wageSavedAt(att, [...pays, ...advs].filter(wIsCk))}
          changed={wageSig(draft, washOn && washWho && A(washAmt) > 0 ? `${washWho}:${A(washAmt)}` : "") !== orig} />}
      </>}
      {others.length > 0 && <p className="enote">รายการจากหน้าคลังกลางวันนี้: {others.join(" · ")}</p>}
      <button className="newlink" onClick={() => setMng(!mng)}>{mng ? "ปิดจัดการพนักงาน" : "จัดการพนักงาน"}</button>
      {mng && (
        <div className="staffbox">
          {employees.map((e, i) => (
            <div className={`wemp${e.is_active ? "" : " off"}`} key={e.id}>
              <span className="wmv">
                <button type="button" aria-label={"เลื่อนขึ้น " + e.name} disabled={mvBusy || i === 0} onClick={() => move(i, -1)}>▲</button>
                <button type="button" aria-label={"เลื่อนลง " + e.name} disabled={mvBusy || i === employees.length - 1} onClick={() => move(i, 1)}>▼</button>
              </span>
              <span className="wemp-n">{e.name}</span>
              <input className="e-rate" inputMode="decimal" aria-label={"ค่าแรง/วัน " + e.name} value={rates[e.id] ?? ""}
                onChange={(ev) => setRates({ ...rates, [e.id]: numStr(ev.target.value) })} />
              <span className="e-unit">/วัน</span>
              {A(rates[e.id]) !== A(e.rate) && <button className="tbtn" onClick={() => onEmployee(e, { rate: A(rates[e.id]) }).catch((er) => onError(String(er.message || er)))}>บันทึก</button>}
              <button className="tbtn ghost" onClick={() => onEmployee(e, { is_active: !e.is_active }).catch((er) => onError(String(er.message || er)))}>
                {e.is_active ? "ซ่อน (ลาออก)" : "เอากลับมา"}
              </button>
            </div>
          ))}
          <div className="addrow">
            <input className="a-name" placeholder="ชื่อพนักงานใหม่" value={nw.name}
              onChange={(ev) => setNw({ ...nw, name: ev.target.value })} onKeyDown={(ev) => ev.key === "Enter" && addEmp()} />
            <input className="a-unit" inputMode="decimal" placeholder="ค่าแรง/วัน" value={nw.rate}
              onChange={(ev) => setNw({ ...nw, rate: numStr(ev.target.value) })} />
            <button className="addbtn" onClick={addEmp}>เพิ่ม</button>
          </div>
          <p className="enote">"ซ่อน" = ไม่โชว์ในการ์ด <b>ไม่ลบข้อมูลเก่า</b> — ค่าแรงที่บันทึกไปแล้วยังอยู่ครบ</p>
        </div>
      )}
    </div>
  );
}

export default function LaabEntryV15() {
  const [session, setSession] = useState(undefined); // undefined = กำลังเช็ค · null = ยังไม่ล็อกอิน · object = ล็อกอินแล้ว

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, sess) => setSession(sess));
    return () => sub.subscription.unsubscribe();
  }, []);

  if (session === undefined) return <LoadingScreen text="กำลังตรวจสอบการเข้าสู่ระบบ…" />;
  if (!session) return <LoginScreen />;
  return <LaabEntryApp userEmail={session.user.email} />;
}

/* ═══════════════════════════════════════════════════════════ */
function LaabEntryApp({ userEmail }) {
  const [bootReady, setBootReady] = useState(false);
  const [bootError, setBootError] = useState("");
  const [catalog, setCatalogState] = useState([]);
  const [vendors, setVendorsState] = useState({});
  const [grabPct, setGrabPctState] = useState("10");

  const [date, setDate] = useState(() => initialDate(todayISO()));   // ?d= จากแถบเมนูกิจการ
  const [dayLoading, setDayLoading] = useState(true);
  const [day, setDayState] = useState(freshDay());
  const [prevOf, setPrevOf] = useState({});
  const [prevCash, setPrevCash] = useState(null);
  const [prevBank, setPrevBank] = useState(null);   // ยอดธนาคารปิดร้านครั้งล่าสุดก่อนวันนี้ (18 ธ.ค. 2569)
  const [prevGrab, setPrevGrab] = useState(null);   // Grab หลังเที่ยงคืนของรอบเมื่อวาน (20 ธ.ค. 2569)

  /* ── พนักงาน · ค่าแรง · เงินเบิกล่วงหน้า ── */
  const [employees, setEmployeesState] = useState([]);
  const [att, setAttState] = useState({});        // employee_id → ยอดค่าแรงวันนี้ (string)
  const [advToday, setAdvToday] = useState([]);   // เงินเบิกที่เบิกในวันที่เลือก
  const [attDed, setAttDed] = useState({});        // employee_id → ค่าแรงวันนี้ที่หักคืนเงินเบิก (ลงจากตารางค่าแรงหน้าคลังกลาง)
  const [attDef, setAttDef] = useState({});        // employee_id → true = ค่าแรงวันนี้ฝากไว้ (ยังไม่จ่าย)
  const [wpayToday, setWpayToday] = useState([]);  // มารับค่าแรงที่ฝากไว้ วันที่เลือก
  const [wageOwed, setWageOwed] = useState({});    // ยอดฝากค้างถึงวันที่เลือก
  const [wcd, setWcd] = useState(null);            // ข้อมูลการ์ดค่าแรง (เช็คชื่อวันนี้ + ยอดฝาก/ค้างเบิกสะสม) — 14 ธ.ค. 2569
  const [payAmt, setPayAmt] = useState({});
  const [openAdv, setOpenAdv] = useState([]);     // เงินเบิกที่ยังไม่ได้ตัดใบ (ใช้ตัดใบตอนปิดเดือน)
  const [advBal, setAdvBal] = useState({});       // ยอดค้างเบิกจริงต่อคน (หลังหักรายวัน/ปิดเดือน) — 12 ธ.ค. 2569
  const applyAdv = (st) => { setOpenAdv(st.open); setAdvBal(st.bal); };
  const [apToday, setApToday] = useState([]);     // จ่ายชำระเจ้าหนี้ในวันที่เลือก (บันทึกจากหน้าเจ้าหนี้)
  const [bpOpen, setBpOpen] = useState({});   // แถวโอนจ่ายที่กางดูรายการ (19 ธ.ค. 2569)
  const [bankMoves, setBankMoves] = useState({ out: 0, grab: 0, thai: 0 });   // ลงจากแท็บบัญชีธนาคาร (ดูอย่างเดียว)
  const [bankExtra, setBankExtra] = useState([]);   // เงินเข้า-ออกบัญชีลูกค้าโอนจากหน้าอื่น: จ่าย VAT · คชจ.คงที่โอน
  const [whToday, setWhToday] = useState([]);     // รายการจากหน้าซื้อของ/คลังกลาง (ดูอย่างเดียว)
  const [view, setView] = useState("daily"); // "daily" | "dashboard" | "payables"
  const [showStaff, setShowStaff] = useState(false);
  const [showPayroll, setShowPayroll] = useState(false);
  const [payPeriod, setPayPeriod] = useState(monthOf(todayISO()));
  const [payData, setPayData] = useState(null);   // { rows, saved, attMonth }
  const [showMonthly, setShowMonthly] = useState(false);
  const [monthlyPeriod, setMonthlyPeriod] = useState(monthOf(todayISO()));
  const [monthlyData, setMonthlyData] = useState(null); // { rows: { code: {amount, method, closed} } }
  const [showSummary, setShowSummary] = useState(false);
  const [summaryPeriod, setSummaryPeriod] = useState(monthOf(todayISO()));
  const [summaryData, setSummaryData] = useState(null); // { revenue, groups }
  const [advFor, setAdvFor] = useState("");
  const [advAmt, setAdvAmt] = useState("");
  const [advPay, setAdvPay] = useState("cash");
  const [en, setEn] = useState(""); const [ep, setEp] = useState("daily"); const [er, setEr] = useState("");

  const [remoteChanged, setRemoteChanged] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [pendingSaves, setPendingSaves] = useState(0);
  /* ลงบัญชีอัตโนมัติ แทนปุ่ม "ปิดยอดวันนี้" (บอสหนึ่ง 6 ธ.ค. 2569) */
  const [loadedDate, setLoadedDate] = useState(null);
  const [postState, setPostState] = useState({ st: "idle", at: null, err: "" }); // idle | wait | saving | ok | err
  const [unposted, setUnposted] = useState([]);
  const [showCopy, setShowCopy] = useState(false);
  const [postNonce, setPostNonce] = useState(0);
  const touchedRef = useRef(false);   // ผู้ใช้แตะหน้าวันนี้แล้ว (พิมพ์/กด) — ไม่แตะ ไม่ลงบัญชีทับ
  const baseSigRef = useRef(null);    // หน้าตาใบบัญชีตอนโหลดเสร็จ / ตอนลงบัญชีล่าสุด
  const needPostRef = useRef(false);  // วันนี้มีข้อมูลแต่ยังไม่มีใบบัญชีรายวันเลย
  const dbSigRef = useRef(null);      // หน้าตาใบจริงในฐานข้อมูลตอนโหลดวัน (null = ไม่เทียบ)
  const pendingPostRef = useRef(null); // ใบที่รอลงบัญชี (รอ 2 วินาที) { d, js, sig } — เปลี่ยนวัน/ปิดหน้าก่อนครบ ต้องลงให้เสร็จ
  const refreshUnposted = useCallback(() => { fetchUnpostedDays().then(setUnposted).catch(() => {}); }, []);
  const [unclosed, setUnclosed] = useState([]);   // วันที่ยังไม่ปิดยอด (ยังไม่กรอกเงินนับจริง)
  const [undoState, setUndoState] = useState(null); // { date, snapshot } — เผื่อกดลบผิดจากหน้า "วันที่บันทึกไว้"
  const undoTimerRef = useRef(null);

  /* ── โหลดผังของ/ร้าน/ค่าคอม ครั้งแรกหลังล็อกอิน ── */
  useEffect(() => {
    (async () => {
      try {
        const [c, v, g, emp, oa] = await Promise.all([
          fetchCatalog(), fetchVendors(), fetchGrabPct(), fetchEmployees(), fetchAdvState(),
        ]);
        setCatalogState(c); setVendorsState(v); setGrabPctState(g);
        setEmployeesState(emp); applyAdv(oa);
        setBootReady(true);
      } catch (e) {
        setBootError(String((e && e.message) || e));
      }
    })();
  }, []);

  /* ── โหลดข้อมูลวันที่เลือก ── */
  const loadDay = useCallback(async (d, cat) => {
    setDayLoading(true);
    try {
      const [dd, po, pc, at, ad, ap, wh, posted, adf, wpt, wo, add, wc, pb, pg, bx, bm] = await Promise.all([
        fetchDay(d), fetchPrevOf(d, cat), fetchPrevCash(d), fetchAttendance(d), fetchAdvancesOnDate(d),
        fetchApPaymentsOnDate(d), fetchWhOnDate(d), fetchDayPosted(d), fetchAttDeferred(d), fetchWagePayOnDate(d), fetchWageOwed(d), fetchAttDed(d),
        fetchWageCardDay(d), fetchPrevBank(d), d >= GRAB_SPLIT_FROM ? fetchPrevGrab(d) : Promise.resolve(null),
        fetchBankExtras(supabase, ENTITY, d), fetchBankMoves(supabase, ENTITY, d),
      ]);
      setAttDed(add); setAttDef(adf); setWpayToday(wpt); setWageOwed(wo); setPayAmt({}); setWcd(wc);
      /* ลงบัญชีอัตโนมัติ: เริ่มนับใหม่ทุกครั้งที่โหลดวัน — ยังไม่แตะ = ไม่เขียนทับใบเดิม (กันวันข้อมูลนำเข้าเก่าโดนเขียนทับ) */
      touchedRef.current = false; baseSigRef.current = null; needPostRef.current = !posted.posted;
      /* 14 ธ.ค. 2569: วันตั้งแต่ 1 ธ.ค. 2569 — จำหน้าตาใบจริงในฐานข้อมูลไว้ ถ้าไม่ตรงกับหน้าจอ ระบบลงบัญชีใหม่ให้เอง
         (วันก่อนหน้านั้นเป็นข้อมูลนำเข้าเก่า ไม่เทียบ — ไม่แตะ = ไม่เขียนทับ เหมือนเดิม) */
      dbSigRef.current = d >= UNCLOSED_FROM ? posted.sig : null;
      setLoadedDate(d); setPostState({ st: posted.posted ? "ok" : "idle", at: null, err: "" });
      setDayState(dd); setPrevOf(po); setPrevCash(pc); setPrevBank(pb); setPrevGrab(pg); setAttState(at); setAdvToday(ad); setApToday(ap); setWhToday(whSplit(wh)); setBankExtra(bx); setBankMoves(bm);
      setRemoteChanged(false);
    } catch (e) {
      setSaveError("โหลดข้อมูลวันที่ " + d + " ไม่สำเร็จ: " + String((e && e.message) || e));
    } finally {
      setDayLoading(false);
    }
  }, []);

  useEffect(() => { if (bootReady) loadDay(date, catalog); }, [bootReady, date]); // eslint-disable-line
  useEffect(() => { if (bootReady) refreshUnposted(); }, [bootReady, refreshUnposted]);
  useEffect(() => { if (bootReady && !dayLoading) fetchUnclosedDays().then(setUnclosed).catch(() => setUnclosed([])); }, [bootReady, dayLoading, date, day.locked]);

  /* ── ฟังการเปลี่ยนแปลงจากเครื่องอื่นแบบเรียลไทม์ — ไม่เขียนทับของที่กำลังพิมพ์อยู่ แค่ขึ้นแจ้งให้กดโหลดใหม่ ── */
  useEffect(() => {
    if (!bootReady) return;
    const ch = supabase.channel("laab-ls-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "daily_purchases", filter: `entity=eq.${ENTITY}` }, () => setRemoteChanged(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "daily_sales", filter: `entity=eq.${ENTITY}` }, () => setRemoteChanged(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "cash_counts", filter: `entity=eq.${ENTITY}` }, () => setRemoteChanged(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "staff_attendance", filter: `entity=eq.${ENTITY}` }, () => setRemoteChanged(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "staff_advances", filter: `entity=eq.${ENTITY}` }, () => setRemoteChanged(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "staff_wage_payments", filter: `entity=eq.${ENTITY}` }, () => setRemoteChanged(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "vendor_payments", filter: `entity=eq.${ENTITY}` }, () => setRemoteChanged(true))
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [bootReady]);

  const savedDates = useMemo(() => [], []); // ใช้ showDays panel โหลดเองแยก (ด้านล่าง)

  const track = (p) => { setPendingSaves((n) => n + 1); p.catch((e) => setSaveError(String((e && e.message) || e))).finally(() => setPendingSaves((n) => Math.max(0, n - 1))); };

  const setRows = (fn) => setDayState((d) => ({ ...d, rows: typeof fn === "function" ? fn(d.rows) : fn }));
  const setRev = (fn) => setDayState((d) => ({ ...d, rev: typeof fn === "function" ? fn(d.rev) : fn }));
  const rev = day.rev;
  const setCashOpen = (v) => { setDayState((d) => ({ ...d, cashOpen: v, cashOpenClr: !has(v) })); track(saveCashDB(date, { opening_cash: has(v) ? A(v) : 0 })); };   // ลบให้ว่าง = 0 (ไม่ดึงยอดวันก่อนกลับมาใส่)
  /* ล็อกวัน (6 ธ.ค. 2569) — ล็อกเองเมื่อแก้ "นับเงินได้จริง" แล้วออกจากช่อง · ปลดล็อกถามยืนยันก่อน */
  const countEditedRef = useRef(false), unlockedRef = useRef(null);   // unlockedRef = วันที่เพิ่งปลดล็อก → แตะช่องนับเงินแล้วออก = ล็อกกลับ
  const [lockBusy, setLockBusy] = useState(false);
  const lockDay = () => {
    const d = date;
    setDayState((x) => ({ ...x, locked: true }));
    track(saveCashDB(d, { is_locked: true }));
  };
  const unlockDay = async () => {
    if (!window.confirm(`ปลดล็อกวันที่ ${thDate(date)} ?\nแก้เสร็จแล้วกรอก/แตะช่อง "นับเงินได้จริง" อีกครั้ง ระบบจะล็อกให้เอง`)) return;
    const d = date;
    setLockBusy(true);
    try {
      await saveCashDB(d, { is_locked: false });
      setDayState((x) => ({ ...x, locked: false }));
      unlockedRef.current = d;
    } catch (e) { setSaveError(String((e && e.message) || e)); }
    finally { setLockBusy(false); }
  };
  const setCashCount = (v) => { setDayState((d) => ({ ...d, cashCount: v })); track(saveCashDB(date, { counted_cash: has(v) ? A(v) : null })); };
  /* เอาเงินสดออกตอนปิดร้าน (เข้ากองกลาง / ฝากบัญชีร้าน) — บอสหนึ่งเลือก ก 13 พ.ย. 18:20 */
  const setCashOut = (v) => { setDayState((d) => ({ ...d, cashOut: v })); track(saveCashDB(date, { cash_out: has(v) ? A(v) : 0 })); };
  const setCashOutTo = (v) => { setDayState((d) => ({ ...d, cashOutTo: v })); track(saveCashDB(date, { cash_out_to: v })); };
  const setGrabIn = (v) => { setDayState((d) => ({ ...d, grabIn: v })); track(saveCashDB(date, { grab_in: has(v) ? A(v) : 0 })); };
  const setThaiIn = (v) => { setDayState((d) => ({ ...d, thaiIn: v })); track(saveCashDB(date, { thai_in: has(v) ? A(v) : 0 })); };
  const setBankWd = (v) => { setDayState((d) => ({ ...d, bankWd: v })); track(saveCashDB(date, { bank_withdraw: has(v) ? A(v) : 0 })); };
  /* ยอดโอนคิดจากยอดธนาคาร + ถอนเงินธนาคารออก (18 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 20:59 · DB 45) */
  /* Grab ตามรอบร้าน (20 ธ.ค. 2569) — กรอกได้แม้ล็อกวันแล้ว (อีเมลมาวันหลัง · เงิน Grab ไม่ผ่านลิ้นชัก) */
  const setGrabAfter = (v) => { touchedRef.current = true; setDayState((d) => ({ ...d, grabAfter: v })); track(saveCashDB(date, { grab_after: has(v) ? A(v) : null })); };
  const setGrabEmail = (v) => { touchedRef.current = true; setDayState((d) => ({ ...d, grabEmail: v })); track(saveCashDB(date, { grab_email: has(v) ? A(v) : null })); };
  const setBankOpen = (v) => { setDayState((d) => ({ ...d, bankOpen: v })); track(saveCashDB(date, { bank_open: has(v) ? A(v) : null })); };
  const setBankClose = (v) => { setDayState((d) => ({ ...d, bankClose: v })); track(saveCashDB(date, { bank_close: has(v) ? A(v) : null })); };
  /* 19 ธ.ค. 2569: โอนจริงต่อร้านค้า (ว่าง = เท่ายอดบิล) · รายการธนาคารอื่นๆ */
  const setBankPay = (k, v) => setDayState((d) => {
    const nx = { ...d.bankPays }; if (v === "") delete nx[k]; else nx[k] = v;
    track(saveCashDB(date, { bank_pays: Object.fromEntries(Object.entries(nx).map(([a, b]) => [a, A(b)])) }));
    return { ...d, bankPays: nx };
  });
  const setBankItems = (fn) => setDayState((d) => {
    const nx = fn(d.bankItems);
    track(saveCashDB(date, { bank_items: nx.map((x) => ({ t: x.t, amt: A(x.amt), note: x.note || "" })), bank_other: 0, bank_other_note: null }));
    return { ...d, bankItems: nx };
  });
  const setBankWdFrom = (v) => { setDayState((d) => ({ ...d, bankWdFrom: v })); track(saveCashDB(date, { bank_withdraw_from: v })); };
  const setBankOutFrom = (v) => { setDayState((d) => ({ ...d, bankOutFrom: v })); track(saveCashDB(date, { bank_out_from: v })); };
  const setBankOut = (v) => { setDayState((d) => ({ ...d, bankOut: v })); track(saveCashDB(date, { bank_out: has(v) ? A(v) : 0 })); };
  const setBankOutTo = (v) => { setDayState((d) => ({ ...d, bankOutTo: v })); track(saveCashDB(date, { bank_out_to: v || null })); };
  /* บัญชีส่วนตัว (20 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" · DB 55) — เลือกว่าเงินที่ถอนออกไปไหน · ไม่กระทบใบบัญชีร้าน (ยัง Dr 3020 Cr ธนาคาร เหมือนเดิม) */
  const [pbanks, setPbanks] = useState([]);
  useEffect(() => { supabase.from("personal_banks").select("id,name,is_active,sort").order("sort").then(({ data }) => setPbanks(data || [])); }, []);

  const setGrabPct = (v) => { setGrabPctState(v); track(setGrabPctDB(v)); };

  /* ── เช็คชื่อคนมาทำงาน (คนรายวัน) ── */
  const empById = useMemo(() => Object.fromEntries(employees.map((e) => [e.id, e])), [employees]);
  const dailyEmps = useMemo(() => employees.filter((e) => e.is_active && e.pay_type === "daily"), [employees]);
  const monthlyEmps = useMemo(() => employees.filter((e) => e.is_active && e.pay_type === "monthly"), [employees]);

  const toggleAtt = (e) => {
    const on = att[e.id] !== undefined;
    if (on) {
      setAttState((p) => { const n = { ...p }; delete n[e.id]; return n; });
      if (attDef[e.id]) { setAttDef((p) => { const n = { ...p }; delete n[e.id]; return n; }); setWageOwed((p) => ({ ...p, [e.id]: r2(A(p[e.id]) - A(att[e.id])) })); }
      track(removeAttendanceDB(date, e.id));
    } else {
      const v = s2(A(e.rate));
      setAttState((p) => ({ ...p, [e.id]: v }));
      track(saveAttendanceDB(date, e.id, v));
    }
    dirty();
  };
  const editAtt = (id, raw) => {
    const v = numStr(raw);
    if (attDef[id]) setWageOwed((p) => ({ ...p, [id]: r2(A(p[id]) - A(att[id]) + A(v)) }));
    setAttState((p) => ({ ...p, [id]: v }));
    dirty();
    track(saveAttendanceDB(date, id, v));
  };

  /* ── ค่าแรงฝากไว้ / มารับที่ฝาก ── */
  const setDeferred = (id, v) => {
    if (!!attDef[id] === v) return;
    setAttDef((p) => { const n = { ...p }; if (v) n[id] = true; else delete n[id]; return n; });
    setWageOwed((p) => ({ ...p, [id]: r2(A(p[id]) + (v ? 1 : -1) * A(att[id])) }));
    dirty();
    track(setAttDeferredDB(date, id, att[id], v));
  };
  const payDeferred = (e) => {
    const owe = A(wageOwed[e.id]), v = A(payAmt[e.id] ?? owe);
    if (!(v > 0)) return;
    if (v > owe + 0.004) { setSaveError(`${e.name} ค้างค่าแรงที่ฝากไว้แค่ ${money(owe)} บาท`); return; }
    if (!window.confirm(`จ่ายค่าแรงที่ฝากไว้ให้ ${e.name} ${money(v)} บาท จากลิ้นชักวันนี้?`)) return;
    setPayAmt((p) => { const n = { ...p }; delete n[e.id]; return n; });
    dirty();
    track((async () => {
      const row = await addWagePayDB(date, e.id, v);
      setWpayToday((p) => [...p, row]);
      setWageOwed((p) => ({ ...p, [e.id]: r2(A(p[e.id]) - v) }));
    })());
  };
  const delWagePay = (w) => {
    if (!window.confirm("ลบรายการจ่ายค่าแรงที่ฝากนี้?")) return;
    setWpayToday((p) => p.filter((x) => x.id !== w.id));
    setWageOwed((p) => ({ ...p, [w.employee_id]: r2(A(p[w.employee_id]) + A(w.amount)) }));
    dirty();
    track(removeWagePayDB(w.id));
  };

  /* ── เงินเบิกล่วงหน้า ── */
  const addAdvance = () => {
    if (!advFor || !has(advAmt) || A(advAmt) <= 0) return;
    const empId = advFor, amt = advAmt, method = advPay;
    setAdvFor(""); setAdvAmt("");
    dirty();
    track((async () => {
      const row = await addAdvanceDB(date, empId, amt, method);
      setAdvToday((p) => [...p, row]);
      applyAdv(await fetchAdvState());
    })());
  };
  const delAdvance = (id) => {
    setAdvToday((p) => p.filter((a) => a.id !== id));
    dirty();
    track((async () => { await removeAdvanceDB(id); applyAdv(await fetchAdvState()); })());
  };
  const owedBy = (empId) => Math.max(0, A(advBal[empId]));

  /* ── การ์ดค่าแรง: หลังบันทึกเช็คชื่อ โหลดข้อมูลค่าแรงวันนี้ใหม่ทั้งหมด → ใบบัญชีรายวันลงใหม่อัตโนมัติ ── */
  const reloadStaff = async () => {
    const d = date;
    const [at, adf, add, wpt, wo, ad, wc, st] = await Promise.all([
      fetchAttendance(d), fetchAttDeferred(d), fetchAttDed(d), fetchWagePayOnDate(d), fetchWageOwed(d),
      fetchAdvancesOnDate(d), fetchWageCardDay(d), fetchAdvState(),
    ]);
    touchedRef.current = true;
    setAttState(at); setAttDef(adf); setAttDed(add); setWpayToday(wpt); setWageOwed(wo); setAdvToday(ad); setWcd(wc); applyAdv(st);
    dirty();
  };
  /* เพิ่ม/แก้พนักงานจากการ์ดค่าแรง (ทุกคนเป็นรายวัน) */
  const saveEmployee = async (e, patch) => {
    if (!e) {
      const id = await upsertEmployeeDB(patch);
      setEmployeesState((p) => [...p, { ...patch, id }].sort(empOrder));
      return;
    }
    const updated = { ...e, ...patch };
    await upsertEmployeeDB(updated);
    setEmployeesState((p) => p.map((x) => (x.id === e.id ? updated : x)));
  };

  /* ── ทะเบียนพนักงาน ── */
  const addEmployee = () => {
    const name = en.trim();
    if (!name) return;
    const draft = { name, pay_type: ep, rate: A(er), is_active: true };
    setEn(""); setEr("");
    track((async () => {
      const id = await upsertEmployeeDB(draft);
      setEmployeesState((p) => [...p, { ...draft, id }].sort(empOrder));
    })());
  };
  const patchEmployee = (id, patch) => {
    const e = employees.find((x) => x.id === id);
    if (!e) return;
    const updated = { ...e, ...patch };
    setEmployeesState((p) => p.map((x) => (x.id === id ? updated : x)));
    track(upsertEmployeeDB(updated));
  };

  /* ── ปิดยอดค่าแรงรายเดือน ── */
  const openPayroll = async (period) => {
    const p = period || payPeriod;
    setPayPeriod(p); setShowPayroll(true); setPayData(null);
    try {
      const [saved, attMonth] = await Promise.all([fetchPayrollMonth(p), fetchAttendanceMonth(p)]);
      const rows = employees.filter((e) => e.is_active).map((e) => {
        const s = saved[e.id];
        const owed = owedBy(e.id);
        const wage = s ? String(s.wage_amount)
          : e.pay_type === "monthly" ? s2(A(e.rate)) : s2(attMonth[e.id] || 0);
        const ded = s ? String(s.advance_deducted) : s2(e.pay_type === "monthly" ? Math.min(owed, A(wage)) : 0);
        return { id: e.id, wage, ded, method: (s && s.payment_method) || "cash", closed: !!(s && s.is_closed) };
      });
      setPayData({ rows, attMonth });
    } catch (e) {
      setSaveError(String((e && e.message) || e));
    }
  };
  const editPay = (id, field, raw) => {
    setPayData((d) => d && ({ ...d, rows: d.rows.map((r) => (r.id === id ? { ...r, [field]: numStr(raw) } : r)) }));
  };

  /* เงินเบิกที่จะถูกตัดออกตอนปิดยอด — ตัดใบเก่าก่อน เท่าที่ยอดหักครอบคลุมเต็มใบ */
  const advIdsFor = (empId, ded) => {
    let left = A(ded); const ids = [];
    openAdv.filter((a) => a.employee_id === empId).forEach((a) => {
      if (A(a.amount) <= left + 0.005) { ids.push(a.id); left = r2(left - A(a.amount)); }
    });
    return ids;
  };

  /* หักเงินเบิกได้เฉพาะคนรายเดือน (คนรายวันรับเงินครบทุกวันแล้ว ไม่มีค่าแรงค้างให้หัก)
     ถ้าคิดยอดหักของคนรายวันเข้าไปด้วย ใบสำคัญจะไม่สมดุล */
  const payTotals = useMemo(() => {
    if (!payData) return null;
    const paid = payData.rows.filter((r) => empById[r.id] && empById[r.id].pay_type === "monthly");
    const wage = r2(paid.reduce((s, r) => s + A(r.wage), 0));
    const ded = r2(paid.reduce((s, r) => s + A(r.ded), 0));
    const cash = r2(paid.filter((r) => r.method === "cash").reduce((s, r) => s + A(r.wage) - A(r.ded), 0));
    const bank = r2(paid.filter((r) => r.method !== "cash").reduce((s, r) => s + A(r.wage) - A(r.ded), 0));
    return { wage, ded, cash, bank, net: r2(wage - ded) };
  }, [payData, empById]);

  const payJournal = useMemo(() => {
    if (!payTotals || !payTotals.wage) return null;
    const lines = [{ code: `6010${SFX}`, dr: payTotals.wage, cr: 0 }];
    if (payTotals.ded) lines.push({ code: `1032${SFX}`, dr: 0, cr: payTotals.ded });
    if (payTotals.cash) lines.push({ code: `1010${SFX}`, dr: 0, cr: payTotals.cash });
    if (payTotals.bank) lines.push({ code: `1020${SFX}`, dr: 0, cr: payTotals.bank });
    return { no: prNo(payPeriod), title: `ค่าแรงพนักงานรายเดือน ${thMonth(payPeriod)}`, lines };
  }, [payTotals, payPeriod]);

  const [payrollClosing, setPayrollClosing] = useState(false);
  const closePayroll = () => {
    if (!payData || payrollClosing) return;
    if (!window.confirm(`ปิดยอดค่าแรงเดือน ${thMonth(payPeriod)} ? เงินเบิกที่หักคืนจะถูกตัดออกจากยอดค้าง`)) return;
    const rows = payData.rows
      .filter((r) => empById[r.id] && empById[r.id].pay_type === "monthly")
      .map((r) => ({ ...r, advIds: advIdsFor(r.id, r.ded) }));
    setPayrollClosing(true);
    track((async () => {
      try {
        await closePayrollDB(payPeriod, rows, payJournal);
        applyAdv(await fetchAdvState());
        setPayData((d) => d && ({ ...d, rows: d.rows.map((r) => ({ ...r, closed: true })) }));
      } finally {
        setPayrollClosing(false);
      }
    })());
  };

  /* ── ค่าใช้จ่ายรายเดือน (หน้าจอ) ── */
  const openMonthly = async (period) => {
    const p = period || monthlyPeriod;
    setMonthlyPeriod(p); setShowMonthly(true); setMonthlyData(null);
    try {
      const saved = await fetchMonthlyExpenses(p);
      const rows = {};
      MONTHLY_ACCS.forEach((a) => {
        const s = saved[a.code];
        rows[a.code] = { amount: s ? String(s.amount) : "", method: (s && s.payment_method) || "cash", closed: !!(s && s.is_closed), hasInvoice: !!(s && s.has_tax_invoice) };
      });
      setMonthlyData({ rows });
    } catch (e) { setSaveError(String((e && e.message) || e)); }
  };
  const editMonthlyField = (code, field, raw) => {
    setMonthlyData((d) => d && ({ rows: { ...d.rows, [code]: { ...d.rows[code], [field]: field === "amount" ? numStr(raw) : raw } } }));
  };
  const monthlyTotals = useMemo(() => {
    if (!monthlyData) return null;
    const rows = MONTHLY_ACCS.map((a) => ({ ...a, ...monthlyData.rows[a.code] }));
    const cash = r2(rows.filter((r) => r.method === "cash").reduce((s, r) => s + A(r.amount), 0));
    const bank = r2(rows.filter((r) => r.method !== "cash").reduce((s, r) => s + A(r.amount), 0));
    return { rows, cash, bank, total: r2(cash + bank) };
  }, [monthlyData]);
  const monthlyJournal = useMemo(() => {
    if (!monthlyTotals || !monthlyTotals.total) return null;
    const lines = [];
    monthlyTotals.rows.forEach((r) => { if (A(r.amount) > 0) lines.push({ code: r.code, dr: A(r.amount), cr: 0 }); });
    if (monthlyTotals.cash) lines.push({ code: `1010${SFX}`, dr: 0, cr: monthlyTotals.cash });
    if (monthlyTotals.bank) lines.push({ code: `1020${SFX}`, dr: 0, cr: monthlyTotals.bank });
    return { no: meNo(monthlyPeriod), title: `ค่าใช้จ่ายรายเดือน ${thMonth(monthlyPeriod)}`, lines };
  }, [monthlyTotals, monthlyPeriod]);
  const [monthlyClosing, setMonthlyClosing] = useState(false);
  const closeMonthly = () => {
    if (!monthlyData || monthlyClosing) return;
    if (!window.confirm(`ปิดยอดค่าใช้จ่ายรายเดือน ${thMonth(monthlyPeriod)} ?`)) return;
    setMonthlyClosing(true);
    track((async () => {
      try {
        await closeMonthlyExpensesDB(monthlyPeriod, monthlyData.rows, monthlyJournal);
        setMonthlyData((d) => d && ({ rows: Object.fromEntries(Object.entries(d.rows).map(([k, v]) => [k, { ...v, closed: true }])) }));
      } finally {
        setMonthlyClosing(false);
      }
    })());
  };
  const reopenMonthly = () => {
    if (!monthlyData) return;
    if (!window.confirm(`เปิดแก้ไขค่าใช้จ่ายรายเดือน ${thMonth(monthlyPeriod)} อีกครั้ง? (ต้องกด "ปิดยอด" ใหม่หลังแก้ไขเสร็จ)`)) return;
    track((async () => {
      await reopenMonthlyExpensesDB(monthlyPeriod);
      setMonthlyData((d) => d && ({ rows: Object.fromEntries(Object.entries(d.rows).map(([k, v]) => [k, { ...v, closed: false }])) }));
    })());
  };

  /* ── สรุปรายเดือน (หน้าจอ) ── */
  const openSummary = async (period) => {
    const p = period || summaryPeriod;
    setSummaryPeriod(p); setShowSummary(true); setSummaryData(null);
    try { setSummaryData(await fetchMonthlySummary(p)); }
    catch (e) { setSaveError(String((e && e.message) || e)); }
  };

  const setCatalog = (fn) => setCatalogState((p) => (typeof fn === "function" ? fn(p) : fn));
  const setVendors = (fn) => setVendorsState((p) => (typeof fn === "function" ? fn(p) : fn));

  const cashOpen = has(day.cashOpen) ? day.cashOpen : (prevCash && !day.cashOpenClr ? prevCash.v : "");
  const cashOpenAuto = !has(day.cashOpen) && !!prevCash && !day.cashOpenClr;
  const cashCount = day.cashCount;
  const cashOut = r2(A(day.cashOut));
  const cashOutTo = day.cashOutTo || "pool";
  const grabIn = r2(A(day.grabIn));   // Grab โอนเข้าธนาคารวันนี้ (ล้างลูกหนี้ Grab)
  const thaiIn = r2(A(day.thaiIn));   // ไทยช่วยไทยโอนเข้าธนาคารวันนี้ (ล้างลูกหนี้ไทยช่วยไทย)
  const bankWd = r2(A(day.bankWd));   // ถอนเงินธนาคารเข้าลิ้นชักวันนี้
  const bankOut = r2(A(day.bankOut)); // ถอนเงินธนาคารออก เข้ากองกลาง/ใช้ส่วนตัว (18 ธ.ค. 2569)
  /* ลูกหนี้ Grab คงค้าง ณ ต้นวัน (จากบัญชี) — โชว์ช่วยกรอก */
  const [grabDue, setGrabDue] = useState(null);
  const [thaiDue, setThaiDue] = useState(null);
  useEffect(() => {
    let off = false; setGrabDue(null); setThaiDue(null);
    supabase.rpc("acct_balance_before", { p_code: `1030${SFX}`, p_date: date })
      .then(({ data, error }) => { if (!off && !error) setGrabDue(A(data)); });
    supabase.rpc("acct_balance_before", { p_code: `1031${SFX}`, p_date: date })
      .then(({ data, error }) => { if (!off && !error) setThaiDue(A(data)); });
    return () => { off = true; };
  }, [date]);

  const [open, setOpen] = useState({ meat: true, wage: true, meal: true });
  const [compare, setCompare] = useState(null); // เก็บ id ของรายการที่กำลังเทียบราคาอยู่
  const [cmpData, setCmpData] = useState([]);
  const [cmpLoading, setCmpLoading] = useState(false);
  const [newFor, setNewFor] = useState(null);
  const [nn, setNn] = useState(""); const [nu, setNu] = useState(""); const [nv, setNv] = useState("");
  const [q, setQ] = useState("");
  const [focusKey, setFocusKey] = useState(null);
  const [hi, setHi] = useState(null);
  const [copied, setCopied] = useState(false);
  const [resetNote, setResetNote] = useState("");
  const [showDays, setShowDays] = useState(false);
  const [daysSummary, setDaysSummary] = useState(null);
  const [editCat, setEditCat] = useState(null);
  const [dragId, setDragId] = useState(null);   // รายการที่กำลังลากจัดลำดับ
  const eRowRef = useRef({});                   // DOM ของแถวในโหมดแก้ไข (ใช้คำนวณตำแหน่งตอนลาก)
  const dragRef = useRef(null);

  useEffect(() => () => { const d = dragRef.current; if (d) cancelAnimationFrame(d.raf); }, []);

  const rowRef = useRef({});
  const taRef = useRef(null);
  const fileRef = useRef(null);

  /* ค่าล่าสุดของ day.rows แบบอ่านได้ทันที ไม่ต้องรอ React render — กันปัญหาบันทึกขึ้น Supabase ไม่ทัน
     ตอนพิมพ์เร็วๆ หรือมีการอัปเดตพร้อมกันหลายจุด (เดิมพึ่งพาจังหวะของ setState ซึ่งไม่การันตีว่าจะ sync เสมอ) */
  const rowsDataRef = useRef(day.rows);
  useEffect(() => { rowsDataRef.current = day.rows; }, [day.rows]);

  /* 6 ธ.ค. 2569 (บอสหนึ่ง "แก้เลย" 23:32): ล็อกวัน — กรอก "นับเงินได้จริง" แล้วออกจากช่อง = ล็อกเอง
     ล็อกแล้ว: ช่องกรอกของวันนี้แก้ไม่ได้ (ยอดขาย ซื้อของ เช็คชื่อ/ค่าแรง เบิก เงินลิ้นชัก) · หน้าอื่นที่ลงบัญชีร้านนี้วันนี้
     ฐานข้อมูลกันเอง (shop_lock_check) · ปลดล็อกที่แถบด้านบน · ลงบัญชีอัตโนมัติยังทำงานเหมือนเดิม */
  const closed = !!day.locked;

  /* แถวที่ยังไม่ถูกแตะ = ราคาเติมจากครั้งก่อน (เหมือนเดิม แค่ prevOf มาจาก Supabase แทนการสแกนในเครื่อง) */
  const R = (id) => {
    const r = day.rows[id];
    if (r) return r;
    const p = prevOf[id] || { rate: "", vendor: "—", pay: "" };
    const b = blankRow(p.vendor || "—");
    b.rate = p.rate || "";
    b.pay = p.pay || "";
    return b;
  };
  const dirty = () => { setCopied(false); setResetNote(""); };

  /* ── แก้ค่าในช่อง ── */
  const edit = (id, field, raw) => {
    const v = numStr(raw);
    const seed = R(id);
    const r = { ...(rowsDataRef.current[id] || seed), [field]: v };
    r[TKEY[field]] = v !== "";
    const rr = recalc(r);
    // ลบช่องจนว่าง (เช่น กด backspace ที่ยอดรวม) → ระหว่างยังอยู่ในช่อง ให้ว่างค้างไว้ก่อน ไม่คำนวณเติมกลับทันที
    // จะได้พิมพ์เลขใหม่ได้ · ถ้าแตะออกจากช่องแล้วยังว่าง ระบบค่อยคำนวณให้ (ดู refillOnBlur)
    if (v === "" && has(rr[field])) { rr[field] = ""; pendingRefill.current[id + ":" + field] = true; }
    rowsDataRef.current = { ...rowsDataRef.current, [id]: rr };
    setRows(() => rowsDataRef.current);
    dirty();
    track(saveRowDB(date, id, rr));
  };
  const pendingRefill = useRef({});
  const refillOnBlur = (id, field) => {
    const k = id + ":" + field;
    if (!pendingRefill.current[k]) return;
    delete pendingRefill.current[k];
    const cur = rowsDataRef.current[id];
    if (!cur || has(cur[field])) return; // พิมพ์เลขใหม่แล้ว ไม่ต้องเติม
    const rr = recalc({ ...cur });
    if (!has(rr[field])) return;
    rowsDataRef.current = { ...rowsDataRef.current, [id]: rr };
    setRows(() => rowsDataRef.current);
    track(saveRowDB(date, id, rr));
  };

  const resolve = (id, keep) => {
    const seed = R(id);
    const r = { ...(rowsDataRef.current[id] || seed) };
    if (keep === "amt") r.tr = false; else r.ta = false;
    const rr = recalc(r);
    rowsDataRef.current = { ...rowsDataRef.current, [id]: rr };
    setRows(() => rowsDataRef.current);
    dirty();
    track(saveRowDB(date, id, rr));
  };

  // เพิ่มร้านค้าใหม่เข้ารายชื่อจริงๆ ตอนพิมพ์ "เสร็จแล้ว" (blur) เท่านั้น
  // กันไม่ให้ทุกตัวอักษรที่พิมพ์ระหว่างทางกลายเป็นร้านค้าขยะในระบบ
  const ensureVendorDB = (name) => {
    const v = (name || "").trim();
    if (!v || v === "—" || vendors[v]) return;
    setVendors((p) => ({ ...p, [v]: "cash" }));
    track(upsertVendorDB(v, "cash"));
  };

  const setVend = (id, v) => {
    const name = v.trim() || "—";
    const seed = R(id);
    const saved = { ...(rowsDataRef.current[id] || seed), vendor: name };
    rowsDataRef.current = { ...rowsDataRef.current, [id]: saved };
    setRows(() => rowsDataRef.current);
    dirty();
    track(saveRowDB(date, id, saved));
  };
  const setPay = (id, v) => {
    const seed = R(id);
    const saved = { ...(rowsDataRef.current[id] || seed), pay: v };
    rowsDataRef.current = { ...rowsDataRef.current, [id]: saved };
    setRows(() => rowsDataRef.current);
    dirty();
    track(saveRowDB(date, id, saved));
  };
  const payOf = (r) => r.pay || vendors[r.vendor] || "cash";

  const show = (id, field) => {
    const v = R(id)[field];
    if (!has(v)) return "";
    if (focusKey === id + ":" + field) return v;
    return dec(A(v));
  };
  const fProps = (id, field) => ({
    onFocus: () => setFocusKey(id + ":" + field),
    onBlur: () => { setFocusKey((k) => (k === id + ":" + field ? null : k)); refillOnBlur(id, field); },
  });

  const resetRates = () => {
    const locked = catalog.filter((it) => prevOf[it.id] && prevOf[it.id].rate && R(it.id).ta && R(it.id).tq);
    const toSave = [];
    const o = { ...rowsDataRef.current };
    catalog.forEach((it) => {
      const pv = prevOf[it.id];
      const pr = pv && pv.rate;
      if (!pr) return;
      const cur = o[it.id] || R(it.id);
      if (cur.ta && cur.tq) return;
      const rr = recalc({ ...cur, rate: pr, tr: false });
      o[it.id] = rr;
      toSave.push([it.id, rr]);
    });
    rowsDataRef.current = o;
    setRows(() => o);
    dirty();
    toSave.forEach(([id, r]) => track(saveRowDB(date, id, r)));
    setResetNote(locked.length
      ? `คืนราคาครั้งก่อนแล้ว — ข้าม ${locked.length} รายการที่พิมพ์ทั้งจำนวนและยอดรวมเอง (${locked.map((x) => x.name).join(", ")}) เพราะราคาต้องคิดจากยอดที่พิมพ์`
      : "");
  };

  const clearQty = () => {
    const toSave = [];
    const o = { ...rowsDataRef.current };
    catalog.forEach((it) => {
      const cur = o[it.id] || R(it.id);
      const rr = recalc({ ...cur, qty: "", tq: false, amt: "", ta: false });
      o[it.id] = rr;
      toSave.push([it.id, rr]);
    });
    rowsDataRef.current = o;
    setRows(() => o);
    dirty();
    toSave.forEach(([id, r]) => track(saveRowDB(date, id, r)));
  };

  const addItem = () => {
    const name = nn.trim();
    if (!name || !newFor) return;
    const vendor = nv.trim() || "—";
    const unit = nu.trim() || "ชิ้น";
    const cat = newFor;
    if (!vendors[vendor]) { setVendors((p) => ({ ...p, [vendor]: "cash" })); track(upsertVendorDB(vendor, "cash")); }
    setNn(""); setNu(""); setNv(""); dirty();
    /* รอรหัสจริงจาก Supabase ก่อนค่อยเอาเข้าหน้าจอ — กันไม่ให้ใช้รหัสชั่วคราวไปกรอกจำนวน/ราคาแล้วบันทึกไม่ได้ */
    track((async () => {
      const ords = catalog.filter((x) => x.cat === cat && x.ord != null).map((x) => x.ord);
      const ord = ords.length ? Math.max(...ords) + 1 : null;
      const realId = await upsertItemDB({ cat, name, unit, vendor, off: false, ord });
      const it = { id: realId, name, cat, unit, vendor, off: false, ord };
      setCatalog((p) => [...p, it]);
      rowsDataRef.current = { ...rowsDataRef.current, [realId]: blankRow(vendor) };
      setRows(() => rowsDataRef.current);
    })());
  };

  const patchItem = (id, patch) => {
    const it = catalog.find((x) => x.id === id);
    if (!it) return;
    const updated = { ...it, ...patch };
    setCatalog((p) => p.map((x) => (x.id === id ? updated : x)));
    track(upsertItemDB(updated));
    if (patch.vendor) {
      // แก้ "ร้านประจำ" แล้วให้มีผลทันทีกับช่องกรอกซื้อของวันที่ยังไม่ได้ซื้อจริง
      // (ไม่ยุ่งกับประวัติการซื้อจริงในอดีต แค่ปรับค่าที่ใช้เดาในหน้าจอตอนนี้)
      setPrevOf((p) => ({ ...p, [id]: { ...(p[id] || {}), vendor: patch.vendor } }));
    }
  };

  /* ── ลากจัดลำดับรายการในหมวดเดียวกัน (เมาส์/นิ้ว/ลูกศรบนคีย์บอร์ด) ── */
  const applyOrder = (cat, ids) => setCatalog((p) => {
    const n = p.filter((x) => x.cat === cat).length;
    if (n !== ids.length) return p;
    const byId = new Map(p.map((x) => [x.id, x]));
    let k = 0;
    return p.map((x) => {
      if (x.cat !== cat) return x;
      const it = byId.get(ids[k]); k += 1;
      return it ? { ...it, ord: k } : x;
    });
  });

  const dragTick = () => {
    const d = dragRef.current;
    if (!d) return;
    const rectOf = (id) => { const el = eRowRef.current[id]; return el ? el.getBoundingClientRect() : null; };
    const i = d.ids.indexOf(d.id);
    let j = -1;
    if (i > 0) { const r = rectOf(d.ids[i - 1]); if (r && d.y < r.top + r.height / 2) j = i - 1; }
    if (j < 0 && i < d.ids.length - 1) { const r = rectOf(d.ids[i + 1]); if (r && d.y > r.top + r.height / 2) j = i + 1; }
    if (j >= 0) {
      const t = d.ids[i]; d.ids[i] = d.ids[j]; d.ids[j] = t;
      applyOrder(d.cat, d.ids.slice());
    }
  };

  const gripDown = (ev, it) => {
    if (ev.button != null && ev.button !== 0) return;
    ev.preventDefault();
    try { ev.currentTarget.setPointerCapture(ev.pointerId); } catch (e) { /* ไม่เป็นไร */ }
    const ids = catalog.filter((x) => x.cat === it.cat).map((x) => x.id);
    const d = { id: it.id, cat: it.cat, ids, start: ids.slice(), y: ev.clientY, raf: 0 };
    dragRef.current = d;
    setDragId(it.id);
    const loop = () => {
      if (dragRef.current !== d) return;
      const h = window.innerHeight || 800;
      if (d.y < 70 && window.scrollY > 0) window.scrollBy(0, -Math.max(4, (70 - d.y) / 4));      // ลากชิดขอบบน → เลื่อนจอขึ้น
      else if (d.y > h - 70) window.scrollBy(0, Math.max(4, (d.y - (h - 70)) / 4));              // ลากชิดขอบล่าง → เลื่อนจอลง
      dragTick();
      d.raf = requestAnimationFrame(loop);
    };
    d.raf = requestAnimationFrame(loop);
  };

  const gripMove = (ev) => {
    const d = dragRef.current;
    if (!d) return;
    d.y = ev.clientY;
    dragTick();
  };

  const gripEnd = () => {
    const d = dragRef.current;
    if (!d) return;
    cancelAnimationFrame(d.raf);
    dragRef.current = null;
    setDragId(null);
    if (d.ids.join("|") === d.start.join("|")) return;   // ไม่ได้ย้ายจริง ไม่ต้องบันทึก
    dirty();
    track(saveItemOrderDB(d.ids.map((id, i) => [id, i + 1])));
  };

  const gripKey = (ev, it) => {
    if (ev.key !== "ArrowUp" && ev.key !== "ArrowDown") return;
    ev.preventDefault();
    const ids = catalog.filter((x) => x.cat === it.cat).map((x) => x.id);
    const i = ids.indexOf(it.id);
    const j = ev.key === "ArrowUp" ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= ids.length) return;
    const t = ids[i]; ids[i] = ids[j]; ids[j] = t;
    applyOrder(it.cat, ids.slice());
    dirty();
    track(saveItemOrderDB(ids.map((id, k) => [id, k + 1])));
  };

  const deleteItem = (it) => {
    if (!window.confirm(`ลบ "${it.name}" ถาวร? กู้คืนไม่ได้`)) return;
    track((async () => {
      await deleteItemDB(it.id);
      setCatalog((p) => p.filter((x) => x.id !== it.id));
    })());
  };

  const active = useMemo(
    () => catalog.filter((it) => { const r = R(it.id); return A(r.amt) !== 0 || A(r.qty) !== 0; })
      .map((it) => ({ ...it, ...R(it.id) })),
    [catalog, day.rows, prevOf]);

  const pending = useMemo(
    () => catalog.filter((it) => { const r = R(it.id); return A(r.qty) !== 0 && !has(r.amt); }),
    [catalog, day.rows, prevOf]);

  const conflicts = useMemo(
    () => catalog.filter((it) => isConflict(R(it.id))), [catalog, day.rows, prevOf]);

  const inCat = (c) => catalog.filter((it) => it.cat === c && (!it.off || editCat === c));
  const catTotal = (c) => (c === "wage" ? wageToday : inCat(c).reduce((s, it) => s + A(R(it.id).amt), 0));
  /* ยอดจากหน้าซื้อของ/คลังกลางในหมวดนี้ (ดูอย่างเดียว · นับในรายจ่ายรวมผ่าน whCost อยู่แล้ว ไม่บวกซ้ำ) */
  const whInCat = (c) => whToday.filter((w) => A(w.codes?.[CATS[c].code]) !== 0);
  const whCatTotal = (c) => r2(whInCat(c).reduce((s, w) => s + A(w.codes[CATS[c].code]), 0));
  const catCount = (c) => (c === "wage"
    ? Object.keys(att).length
    : inCat(c).filter((it) => A(R(it.id).qty) !== 0 || A(R(it.id).amt) !== 0).length);

  const priceFlag = (it) => {
    const pv = prevOf[it.id];
    if (!pv) return null;
    const y = A(pv.rate), now = A(R(it.id).rate);
    if (!y || !now || A(R(it.id).qty) === 0) return null;
    const d = (now - y) / y;
    if (Math.abs(d) < THRESHOLD) return null;
    return { up: d > 0, y, when: pv.when, txt: (Math.abs(d) * 100).toFixed(0) };
  };
  const flaggedCats = new Set(catalog.filter(priceFlag).map((it) => it.cat));
  const flagged = catalog.filter(priceFlag).length;
  const isOpen = (c) => (open[c] === undefined ? flaggedCats.has(c) : open[c]);
  const toggle = (c) => setOpen((p) => ({ ...p, [c]: !isOpen(c) }));
  /* 17 ธ.ค. 2569 บอสหนึ่ง "แก้เลย": ตั้งแต่ 1 ธ.ค. ยุบ 2 การ์ด (ซื้อของ + จากคลังกลาง) เหลือการ์ดเดียว
     บน = หมวดที่ยังกรอกที่ร้าน · ล่าง = รายการจากคลังกลาง ยุบเป็นหมวด แตะเพื่อกาง · วันก่อน 1 ธ.ค. หน้าตาเดิม */
  const newLayout = date >= WH_ONLY_FROM;
  const [whOpen, setWhOpen] = useState({});
  const toggleWh = (k) => setWhOpen((p) => ({ ...p, [k]: !p[k] }));

  const found = q.trim() ? catalog.filter((it) => it.name.includes(q.trim())).slice(0, 8) : [];
  const goTo = (it) => { setOpen((p) => ({ ...p, [it.cat]: true })); setQ(""); setHi(it.id); };

  useEffect(() => {
    if (!hi) return;
    const el = rowRef.current[hi];
    if (el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "center" });
    const t = setTimeout(() => setHi(null), 2200);
    return () => clearTimeout(t);
  }, [hi]);

  /* ── ตัวเลขรวม (สูตรเดิมทุกตัว ไม่เปลี่ยน) ── */
  const grabGross = A(rev.grab);
  const grabComm = r2(grabGross * A(grabPct) / 100);
  const grabNet = r2(grabGross - grabComm);
  const totalIn = r2(A(rev.cash) + A(rev.transfer) + grabGross + A(rev.thai));

  /* ค่าแรงรายวันจากการเช็คชื่อ — เป็นค่าใช้จ่ายและจ่ายสดวันนั้นเลย */
  const wageToday = r2(employees.reduce((s, e) => s + A(att[e.id]), 0));
  /* ฝากไว้ = รายจ่ายวันนี้ แต่ไม่ออกลิ้นชัก (ค้างจ่าย 2020) · จ่ายที่ฝาก = ออกลิ้นชักวันนี้ ไม่ใช่รายจ่ายซ้ำ */
  const wageDef = r2(employees.reduce((s, e) => s + (attDef[e.id] && att[e.id] !== undefined ? A(att[e.id]) : 0), 0));
  const wageDed = r2(employees.reduce((s, e) => s + (!attDef[e.id] && att[e.id] !== undefined ? Math.min(A(attDed[e.id]), A(att[e.id])) : 0), 0));
  const wagePaidNow = r2(wageToday - wageDef - wageDed);
  const wagePayout = r2(wpayToday.filter((w) => !w.is_offset).reduce((s, w) => s + A(w.amount), 0));
  /* คู่หักลบ (14 ธ.ค. 2569) ยอดฝากกับค้างเบิก — ไม่ใช่เงินสด: Dr 2020 ค้างจ่ายค่าแรง / Cr 1032 ลูกหนี้พนักงาน */
  const wageOffset = r2(wpayToday.filter((w) => w.is_offset).reduce((s, w) => s + A(w.amount), 0));
  /* เงินเบิกล่วงหน้า — เงินออกจากลิ้นชักจริง แต่ยังไม่ใช่ค่าใช้จ่าย (เป็นลูกหนี้ 1032) */
  const advCash = r2(advToday.filter((a) => !a.is_offset && a.payment_method === "cash").reduce((s, a) => s + A(a.amount), 0));
  const advBank = r2(advToday.filter((a) => !a.is_offset && a.payment_method !== "cash").reduce((s, a) => s + A(a.amount), 0));
  const advTotal = r2(advCash + advBank);

  /* ของจากหน้าซื้อของ/คลังกลาง (ลงบัญชีแล้วที่หน้าคลัง) — นับเป็นรายจ่ายวันนี้ และเงินสดที่ออกจากลิ้นชัก */
  const whCost = r2(whToday.reduce((s, w) => s + w.cost, 0));
  const whCash = r2(whToday.reduce((s, w) => s + w.cash, 0));
  const totalOut = r2(active.reduce((s, l) => s + A(l.amt), 0) + wageToday + whCost);
  const byGrp = (g) => r2(active.filter((l) => CATS[l.cat].grp === g).reduce((s, l) => s + A(l.amt), 0)
    + whToday.filter((w) => w.grp === g).reduce((s, w) => s + w.cost, 0));
  const food = byGrp("food"), bevT = byGrp("bev"), labor = r2(byGrp("labor") + wageToday), ops = byGrp("ops");
  const prime = r2(food + bevT + labor);
  const nsTotal = r2(active.filter((l) => payOf(l) === "ns").reduce((s, l) => s + A(l.amt), 0));
  /* จ่ายเจ้าหนี้ด้วยเงินสดวันนี้ (บันทึกที่หน้าเจ้าหนี้) — เงินออกจากลิ้นชักจริง แต่ไม่ใช่ค่าใช้จ่ายใหม่ */
  const apCash = r2(apToday.filter((p) => p.payment_method === "cash").reduce((s, p) => s + A(p.amount), 0));
  const cashPaid = r2(active.filter((l) => PAY[payOf(l)].out).reduce((s, l) => s + A(l.amt), 0) + wagePaidNow + wagePayout + advCash + apCash + whCash);
  const profit = r2(totalIn - totalOut - grabComm);
  const cashShould = r2(A(cashOpen) + A(rev.cash) + bankWd - cashPaid - cashOut);
  const cashDiff = has(cashCount) ? r2(A(cashCount) - cashShould) : null;

  /* ── ยอดโอนวันนี้ คิดจากยอดธนาคาร (18 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 20:59) ──
     ยอดโอน = ยอดปิด − ยอดตั้งต้น − เงินเข้าที่ไม่ใช่ยอดขาย (Grab/ไทยช่วยไทย/ฝากเงินสด/อื่นๆ+) + เงินออก (ถอน/จ่ายโอน/อื่นๆ−)
     ยอดตั้งต้น = กรอกเอง (bank_open) ถ้ามี ไม่งั้น = ยอดปิดครั้งล่าสุดก่อนวันนี้ */
  const bankPaidShop = r2(active.filter((l) => payOf(l) === "transfer").reduce((s, l) => s + A(l.amt), 0));
  const whBank = r2(whToday.reduce((s, w) => s + A(w.bank), 0));
  const bankBills = groupBankBills(whToday.map((w) => ({ title: w.title, bank: w.bank, sid: w.sid, type: w.type })));
  const bAdj = bankAdj(bankBills, day.bankPays, day.bankItems);   // โอนจริง · ดอกเบี้ย · ค่าธรรมเนียม · อื่นๆ
  const apBank = r2(apToday.filter((p) => p.payment_method !== "cash").reduce((s, p) => s + A(p.amount), 0));
  const depositIn = cashOutTo === "bank" ? cashOut : 0;
  const bankStart = has(day.bankOpen) ? A(day.bankOpen) : (prevBank ? prevBank.v : null);
  const bankGap = !has(day.bankOpen) && prevBank && prevBank.when < addDaysStr(date, -1) ? prevBank.when : null;
  // 19 ธ.ค. 2569: การ์ดนี้คิดเฉพาะบัญชีลูกค้าโอน — Grab/ไทยช่วยไทยเข้าบัญชีอื่น ไม่หัก · ถอนจากบัญชีอื่นไม่นับ
  const bankWdMain = day.bankWdFrom === "grab" || day.bankWdFrom === "thai" ? 0 : bankWd;
  const bankOutMain = day.bankOutFrom === "grab" || day.bankOutFrom === "thai" ? 0 : bankOut;
  const bankOutflow = r2(bankWdMain + bankOutMain + bankPaidShop + bAdj.outflow + apBank + advBank + sumExtras(bankExtra));   // bAdj.outflow = โอนจ่ายจริง + ค่าธรรมเนียม
  const bankInflow = r2(depositIn + bAdj.inflow);   // ดอกเบี้ย + อื่นๆ (± ตามที่กรอก)
  const bankTr = bankStart !== null && has(day.bankClose) ? r2(A(day.bankClose) - bankStart - bankInflow + bankOutflow) : null;
  const bankAuto = bankTr !== null && bankTr >= 0;
  useEffect(() => {
    if (!bankAuto || closed || dayLoading || loadedDate !== date) return;
    const v = bankTr ? String(bankTr) : "";
    if (A(rev.transfer) === A(v)) return;
    touchedRef.current = true;
    setRev((p) => ({ ...p, transfer: v }));
    track(saveRevDB(date, "transfer", v, grabPct));
  }, [bankAuto, bankTr, closed, dayLoading, loadedDate, date]); // eslint-disable-line

  /* Grab ตามรอบร้าน (20 ธ.ค. 2569): อีเมล − หลังเที่ยงคืนเมื่อวาน + หลังเที่ยงคืนวันนี้ → เติมช่องเงินแกร๊ป */
  const grabSplit = date >= GRAB_SPLIT_FROM;
  const grabPrevAfter = prevGrab && prevGrab.v != null ? prevGrab.v : 0;
  const grabCalc = grabSplit && has(day.grabEmail) ? r2(A(day.grabEmail) - grabPrevAfter + A(day.grabAfter)) : null;
  useEffect(() => {
    if (grabCalc === null || dayLoading || loadedDate !== date) return;
    const v = grabCalc ? String(grabCalc) : "";
    if (A(rev.grab) === A(v)) return;
    touchedRef.current = true;
    setRev((p) => ({ ...p, grab: v }));
    track(saveRevDB(date, "grab", v, grabPct));
  }, [grabCalc, dayLoading, loadedDate, date]); // eslint-disable-line

  /* ── สมุดรายวัน (สูตรเดิมทุกจุด) ── */
  const journals = useMemo(() => {
    const no = jeNo(date), out = [];
    const revLines = [];
    if (A(rev.cash))     { revLines.push({ code: `1010${SFX}`, dr: r2(A(rev.cash)), cr: 0 }); }
    if (A(rev.transfer)) { revLines.push({ code: `1020${SFX}`, dr: r2(A(rev.transfer)), cr: 0 }); }
    if (grabGross)       { revLines.push({ code: `1030${SFX}`, dr: grabNet, cr: 0 });
                           if (grabComm) revLines.push({ code: `6330${SFX}`, dr: grabComm, cr: 0 }); }
    if (A(rev.thai))     { revLines.push({ code: `1031${SFX}`, dr: r2(A(rev.thai)), cr: 0 }); }
    if (A(rev.cash))     revLines.push({ code: `4010${SFX}`, dr: 0, cr: r2(A(rev.cash)) });
    if (A(rev.transfer)) revLines.push({ code: `4020${SFX}`, dr: 0, cr: r2(A(rev.transfer)) });
    if (grabGross)       revLines.push({ code: `4030${SFX}`, dr: 0, cr: r2(grabGross) });
    if (A(rev.thai))     revLines.push({ code: `4040${SFX}`, dr: 0, cr: r2(A(rev.thai)) });
    if (revLines.length) out.push({ no: no + "-A", title: "บันทึกรายได้ประจำวัน", lines: revLines });

    const TITLE = {
      cash: "ต้นทุนและค่าใช้จ่ายที่จ่ายเงินสด",
      transfer: "ต้นทุนและค่าใช้จ่ายที่จ่ายโอน",
      credit: "ซื้อเชื่อ (ยังไม่จ่าย)",
      ns: "รับของจากร้านก๋วยเตี๋ยว (ยังไม่จ่ายเงิน)",
    };
    PAY_KEYS.forEach((k, i) => {
      const sub = active.filter((l) => payOf(l) === k && A(l.amt) !== 0);
      const agg = {};
      sub.forEach((l) => { agg[CATS[l.cat].code] = r2((agg[CATS[l.cat].code] || 0) + A(l.amt)); });
      /* ค่าแรงรายวันจากการเช็คชื่อ — รวมเข้าใบจ่ายเงินสด */
      if (k === "cash" && wagePaidNow) agg[`6010${SFX}`] = r2((agg[`6010${SFX}`] || 0) + wagePaidNow);
      const drLines = Object.entries(agg).sort((a, b) => a[0].localeCompare(b[0]))
        .map(([code, dr]) => ({ code, dr, cr: 0 }));
      if (!drLines.length) return;
      const total = r2(drLines.reduce((s, l) => s + l.dr, 0));
      out.push({
        no: no + "-" + "BCDE"[i], title: TITLE[k],
        lines: [...drLines, { code: PAY[k].code, dr: 0, cr: total }],
      });
    });

    /* ค่าแรงฝากไว้ — รายจ่ายวันนี้ ค้างจ่ายพนักงาน (2020) · มารับที่ฝาก — ล้างค้างจ่าย เงินออกลิ้นชัก */
    if (wageDef) out.push({ no: no + "-K", title: "ค่าแรงที่ฝากไว้ (ค้างจ่าย)",
      lines: [{ code: `6010${SFX}`, dr: wageDef, cr: 0 }, { code: `2020${SFX}`, dr: 0, cr: wageDef }] });
    if (wageDed) out.push({ no: no + "-M", title: "ค่าแรงหักคืนเงินเบิกล่วงหน้า",
      lines: [{ code: `6010${SFX}`, dr: wageDed, cr: 0 }, { code: `1032${SFX}`, dr: 0, cr: wageDed }] });
    if (wagePayout) out.push({ no: no + "-L", title: "จ่ายค่าแรงที่ฝากไว้",
      lines: [{ code: `2020${SFX}`, dr: wagePayout, cr: 0 }, { code: `1010${SFX}`, dr: 0, cr: wagePayout }] });
    if (wageOffset) out.push({ no: no + "-Z", title: "หักลบยอดฝากค่าแรงกับค้างเบิก",
      lines: [{ code: `2020${SFX}`, dr: wageOffset, cr: 0 }, { code: `1032${SFX}`, dr: 0, cr: wageOffset }] });

    /* เงินเบิกล่วงหน้า — ลงเป็นลูกหนี้พนักงาน ไม่ใช่ค่าใช้จ่าย */
    if (advTotal) {
      const lines = [{ code: `1032${SFX}`, dr: advTotal, cr: 0 }];
      if (advCash) lines.push({ code: `1010${SFX}`, dr: 0, cr: advCash });
      if (advBank) lines.push({ code: `1020${SFX}`, dr: 0, cr: advBank });
      out.push({ no: no + "-F", title: "เงินเบิกล่วงหน้าพนักงาน (ยังไม่ใช่ค่าแรง)", lines });
    }
    /* เอาเงินสดออกจากลิ้นชัก — ไม่ใช่รายจ่าย: เข้ากองกลาง = ถอน/ส่งกองกลาง (3020) · ฝากบัญชีร้าน = ย้ายเงินสดเข้าธนาคาร (1020) */
    if (cashOut) {
      out.push({ no: no + "-G", title: cashOutTo === "bank" ? "เอาเงินสดออก — ฝากบัญชีร้าน" : "เอาเงินสดออก — เข้ากองกลาง",
        lines: [{ code: cashOutTo === "bank" ? `1020${SFX}` : `3020${SFX}`, dr: cashOut, cr: 0 }, { code: `1010${SFX}`, dr: 0, cr: cashOut }] });
    }
    /* Grab โอนเงินเข้าธนาคาร — ล้างลูกหนี้ Grab (ไม่ใช่รายได้ใหม่) */
    if (grabIn) {
      out.push({ no: no + "-H", title: "Grab โอนเงินเข้าธนาคาร",
        lines: [{ code: `${date >= BANK_SPLIT_FROM ? "1021" : "1020"}${SFX}`, dr: grabIn, cr: 0 }, { code: `1030${SFX}`, dr: 0, cr: grabIn }] });
    }
    /* ไทยช่วยไทยโอนเงินเข้าธนาคาร — ล้างลูกหนี้ไทยช่วยไทย */
    if (thaiIn) {
      out.push({ no: no + "-J", title: "ไทยช่วยไทยโอนเงินเข้าธนาคาร",
        lines: [{ code: `${date >= BANK_SPLIT_FROM ? "1022" : "1020"}${SFX}`, dr: thaiIn, cr: 0 }, { code: `1031${SFX}`, dr: 0, cr: thaiIn }] });
    }
    /* ถอนเงินธนาคารออก — เข้ากองกลาง/ใช้ส่วนตัว (18 ธ.ค. 2569) */
    if (bankOut) {
      out.push({ no: no + "-N", title: "ถอนเงินธนาคารออก — เข้ากองกลาง/ใช้ส่วนตัว",
        lines: [{ code: `3020${SFX}`, dr: bankOut, cr: 0 }, { code: `${bankAcc(day.bankOutFrom)}${SFX}`, dr: 0, cr: bankOut }] });
    }
    /* ส่วนลดตอนโอนจ่าย / จ่ายเกิน · ดอกเบี้ยรับ · ค่าธรรมเนียมธนาคาร (19 ธ.ค. 2569) */
    const adjL = bankAdjLines(bAdj, SFX);
    if (adjL.length) out.push({ no: no + "-O", title: "รายการธนาคาร — ส่วนลดตอนโอนจ่าย/ดอกเบี้ย/ค่าธรรมเนียม", lines: adjL });
    /* ถอนเงินธนาคารมาใส่ลิ้นชัก */
    if (bankWd) {
      out.push({ no: no + "-I", title: "ถอนเงินธนาคารเข้าลิ้นชัก",
        lines: [{ code: `1010${SFX}`, dr: bankWd, cr: 0 }, { code: `${bankAcc(day.bankWdFrom)}${SFX}`, dr: 0, cr: bankWd }] });
    }
    return out;
  }, [active, day.rows, rev, grabPct, date, vendors, wageToday, wageDef, wageDed, wagePaidNow, wagePayout, wageOffset, advTotal, advCash, advBank, cashOut, cashOutTo, grabIn, thaiIn, bankWd, bankOut, day.bankWdFrom, day.bankOutFrom, bAdj.diff, bAdj.interest, bAdj.fee]);

  const sumDr = r2(journals.reduce((s, j) => s + j.lines.reduce((a, l) => a + l.dr, 0), 0));
  const sumCr = r2(journals.reduce((s, j) => s + j.lines.reduce((a, l) => a + l.cr, 0), 0));
  const balanced = Math.abs(sumDr - sumCr) < 0.005 && sumDr > 0;

  const summary = useMemo(() => {
    const T = (a) => a.join("\t");
    const L = [];
    L.push(`${SHOP} (${ENTITY}) — ${thDate(date)}`);
    L.push("");
    L.push(T(["วันที่", "ประเภท", "หมวด", "รายการ", "ร้าน", "วิธีจ่าย", "จำนวน", "หน่วย", "ราคา/หน่วย", "ยอดรวม", "รหัสบัญชี"]));
    const d = thDate(date);
    const rv = [["cash", "เงินสด", `4010${SFX}`], ["transfer", "เงินโอน", `4020${SFX}`],
                ["grab", "เงินแกร๊ป", `4030${SFX}`], ["thai", "ไทยช่วยไทย", `4040${SFX}`]];
    rv.forEach(([k, lab, code]) => {
      if (!A(rev[k])) return;
      L.push(T([d, "รับเงิน", lab, "", "", "", "", "", "", String(r2(A(rev[k]))), code]));
    });
    if (grabComm) L.push(T([d, "รายจ่าย", "ค่าคอม Grab", `หัก ${grabPct}%`, "Grab", "หักจากยอด", "", "", "", String(grabComm), `6330${SFX}`]));
    active.forEach((l) => {
      L.push(T([d, "ซื้อของ", CATS[l.cat].label, l.name, l.vendor, PAY[payOf(l)].label,
                has(l.qty) ? String(r2(A(l.qty))) : "", l.unit,
                has(l.rate) ? String(r2(A(l.rate))) : "", String(r2(A(l.amt))), CATS[l.cat].code]));
    });
    employees.forEach((e) => {
      if (att[e.id] === undefined) return;
      L.push(T([d, "ค่าแรง", "ค่าแรงคนงาน", e.name, "", attDef[e.id] ? "ฝากไว้ (ค้างจ่าย)" : "จ่ายสด", "1", "วัน",
                String(r2(A(att[e.id]))), String(r2(A(att[e.id]))), `6010${SFX}`]));
    });
    wpayToday.filter((w) => !w.is_offset).forEach((w) => {
      const e = empById[w.employee_id];
      L.push(T([d, "จ่ายค่าแรงที่ฝาก", "ค่าแรงค้างจ่าย", (e && e.name) || "", "", "จ่ายสด", "", "", "", String(r2(A(w.amount))), `2020${SFX}`]));
    });
    advToday.filter((a) => !a.is_offset).forEach((a) => {
      const e = empById[a.employee_id];
      L.push(T([d, "เบิกล่วงหน้า", "ลูกหนี้พนักงาน", (e && e.name) || "", "",
                a.payment_method === "cash" ? "จ่ายสด" : "โอน", "", "", "", String(r2(A(a.amount))), `1032${SFX}`]));
    });
    apToday.forEach((p) => {
      L.push(T([d, "จ่ายเจ้าหนี้", p.voucher_no || "", "", p.vendor_name, p.payment_method === "cash" ? "จ่ายสด" : "โอน",
                "", "", "", String(r2(A(p.amount))), ""]));
    });
    whToday.forEach((w) => {
      L.push(T([d, "หน้าซื้อของ/คลังกลาง", w.no, w.title, "", w.cash ? "จ่ายสด" : w.bank ? "โอน" : "กองกลาง/คลัง",
                "", "", "", String(w.cost || w.cash || w.bank), ""]));
    });
    L.push("");
    L.push(`รวมรับ\t${r2(totalIn)}`);
    L.push(`รวมจ่าย\t${r2(totalOut)}`);
    L.push(`ค่าคอม Grab\t${grabComm}`);
    if (!IS_NS) L.push(`รับจากร้านก๋วยเตี๋ยว\t${nsTotal}`);
    L.push(`Prime Cost\t${prime}\t${pct(prime, totalIn)}`);
    L.push(`กำไรวันนี้ (ก่อนค่าคงที่)\t${profit}`);
    L.push("");
    L.push(`เงินสดยกมา\t${r2(A(cashOpen))}`);
    L.push(`ขายเงินสด\t${r2(A(rev.cash))}`);
    if (bankWd) L.push(`ถอนจากธนาคาร\t${bankWd}`);
    if (bankOut) L.push(`ถอนเงินธนาคารออก (เข้ากองกลาง/ใช้ส่วนตัว)\t${bankOut}`);
    L.push(`จ่ายเงินสด\t${cashPaid}`);
    if (grabIn) L.push(`Grab โอนเข้าธนาคาร\t${grabIn}`);
    if (thaiIn) L.push(`ไทยช่วยไทยโอนเข้าธนาคาร\t${thaiIn}`);
    if (cashOut) L.push(`เอาเงินสดออก (${cashOutTo === "bank" ? "ฝากบัญชีร้าน" : "เข้ากองกลาง"})\t${cashOut}`);
    L.push(`ควรมีในลิ้นชัก\t${cashShould}`);
    if (cashDiff !== null) {
      L.push(`นับได้จริง\t${r2(A(cashCount))}`);
      L.push(`ต่าง\t${cashDiff}\t${cashDiff === 0 ? "ตรงกัน" : cashDiff < 0 ? "เงินขาด" : "เงินเกิน"}`);
    }
    L.push("");
    L.push("สมุดรายวัน");
    journals.forEach((j) => {
      L.push(`${j.no}\t${j.title}`);
      j.lines.forEach((l) => L.push(T(["", l.code, accName(l.code), l.dr ? String(l.dr) : "", l.cr ? String(l.cr) : ""])));
    });
    L.push(T(["", "", "รวมทั้งสิ้น", String(sumDr), String(sumCr)]));
    return L.join("\n");
  }, [date, rev, grabPct, active, day.rows, journals, cashOpen, cashCount, cashOut, cashOutTo, grabIn, thaiIn, bankWd, bankOut, vendors, att, attDef, wpayToday, employees, advToday, empById, apToday, whToday]);

  const doCopy = async () => {
    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
    } catch (e) {
      const ta = taRef.current;
      if (ta) { ta.focus(); ta.select(); try { document.execCommand("copy"); setCopied(true); } catch (e2) { /* ผู้ใช้คัดลอกเอง */ } }
    }
    setTimeout(() => setCopied(false), 2500);
  };

  /* ── ลงบัญชีอัตโนมัติ: แก้ข้อมูลแล้วรอ 2 วินาที ลบใบรายวันเดิมของวันนั้นแล้วเขียนใหม่ตามหน้าจอ
     ลงเมื่อ (ก) ผู้ใช้แก้จนใบบัญชีเปลี่ยน หรือ (ข) วันนี้มีข้อมูลแต่ยังไม่เคยลงบัญชีเลย ── */
  const jsig = useMemo(() => JSON.stringify(journals.map((j) => [j.no, j.title, j.lines.map((l) => [l.code, l.dr, l.cr])])), [journals]);
  useEffect(() => {
    if (!bootReady || dayLoading || loadedDate !== date) return;
    if (baseSigRef.current === null) baseSigRef.current = jsig;
    const dbMismatch = dbSigRef.current !== null && normJournalSig(journals) !== dbSigRef.current;   // ใบในฐานข้อมูลไม่ตรงหน้าจอ (เช่น ใบค้าง)
    const want = (needPostRef.current && journals.length > 0) || (touchedRef.current && jsig !== baseSigRef.current) || dbMismatch;
    if (!want) { pendingPostRef.current = null; return; }
    const d = date, js = journals, sig = jsig;
    pendingPostRef.current = { d, js, sig };
    setPostState((s) => ({ ...s, st: "wait" }));
    const t = setTimeout(() => {
      if (!pendingPostRef.current || pendingPostRef.current.d !== d) return;
      pendingPostRef.current = null;
      postJournals(d, js, sig, true);
    }, 2000);
    return () => clearTimeout(t);
  }, [jsig, dayLoading, bootReady, loadedDate, date, postNonce]); // eslint-disable-line

  /* ลงบัญชี 1 วัน: ลบใบรายวันเดิมแล้วเขียนใหม่ · here = ยังอยู่หน้าวันนั้น (อัปเดตสถานะบนจอ) */
  async function postJournals(d, js, sig, here) {
    if (here) setPostState((s) => ({ ...s, st: "saving" }));
    setPendingSaves((n) => n + 1);
    try {
      await saveJournalsDB(d, js);
      await saveCashDB(d, { is_closed: js.length > 0 });
      if (here) {
        baseSigRef.current = sig; needPostRef.current = false; dbSigRef.current = null;
        setPostState({ st: "ok", at: new Date(), err: "" });
      }
      refreshUnposted();
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (here) setPostState({ st: "err", at: null, err: msg });
      else setSaveError(`ลงบัญชีวันที่ ${thDate(d)} ไม่สำเร็จ: ${msg} — เปิดวันนั้นแล้วกด "ลองอีกครั้ง"`);
    } finally {
      setPendingSaves((n) => Math.max(0, n - 1));
    }
  }
  /* 14 ธ.ค. 2569: เปลี่ยนวัน / โหลดวันใหม่ / ปิดหน้า ก่อนครบ 2 วินาที → ลงบัญชีที่ค้างรอให้เสร็จทันที (เดิมถูกยกเลิกทิ้ง ทำให้ใบเก่าค้าง) */
  const flushPendingPost = () => {
    const p = pendingPostRef.current;
    if (!p) return;
    pendingPostRef.current = null;
    postJournals(p.d, p.js, p.sig, false);
  };
  useEffect(() => () => flushPendingPost(), [date, dayLoading]); // eslint-disable-line
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") flushPendingPost(); };
    window.addEventListener("pagehide", flushPendingPost);
    document.addEventListener("visibilitychange", onHide);
    return () => { window.removeEventListener("pagehide", flushPendingPost); document.removeEventListener("visibilitychange", onHide); };
  }, []); // eslint-disable-line
  const retryPost = () => { touchedRef.current = true; baseSigRef.current = "__retry__"; setPostNonce((n) => n + 1); };

  const shiftDay = (n) => {
    const t = new Date(date + "T00:00:00");
    t.setDate(t.getDate() + n);
    const y = t.getFullYear();
    const m = String(t.getMonth() + 1).padStart(2, "0");
    const d = String(t.getDate()).padStart(2, "0");
    setDate(`${y}-${m}-${d}`);
  };

  const openDaysPanel = async () => {
    setShowDays(true);
    if (!daysSummary) {
      try { setDaysSummary(await fetchSavedDatesSummary()); }
      catch (e) { setSaveError(String((e && e.message) || e)); }
    }
  };

  const deleteDay = async (d) => {
    { const lk = await supabase.from("cash_counts").select("is_locked").eq("entity", ENTITY).eq("count_date", d).maybeSingle();
      if (lk.data && lk.data.is_locked) { window.alert(`วันที่ ${thDate(d)} ล็อกแล้ว — เปิดวันนั้นแล้วกด "ปลดล็อก" ก่อนลบ`); return; } }
    if (!window.confirm(`ลบข้อมูลวันที่ ${thDate(d)} ทั้งหมด? กดยืนยันแล้วจะมีปุ่ม "เลิกทำ" ให้กดคืนได้ในไม่กี่วินาทีถัดไป`)) return;
    try {
      const snapshot = await fetchDayRaw(d);
      if (pendingPostRef.current && pendingPostRef.current.d === d) pendingPostRef.current = null;   // ลบวันแล้ว ไม่ต้องลงบัญชีที่ค้างรอ
      await deleteDayDB(d);
      setDaysSummary((p) => p && p.filter((x) => x.d !== d));
      if (d === date) loadDay(date, catalog);
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      setUndoState({ date: d, snapshot });
      undoTimerRef.current = setTimeout(() => setUndoState(null), 20000);
    } catch (e) {
      setSaveError("ลบข้อมูลวันที่ " + d + " ไม่สำเร็จ: " + String((e && e.message) || e));
    }
  };

  const undoDelete = async () => {
    if (!undoState) return;
    const { date: d, snapshot } = undoState;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoState(null);
    try {
      await restoreDayDB(snapshot);
      setDaysSummary(null);
      if (d === date) loadDay(date, catalog);
    } catch (e) {
      setSaveError("กู้คืนข้อมูลวันที่ " + d + " ไม่สำเร็จ: " + String((e && e.message) || e));
    }
  };

  /* ── สำรอง / กู้ข้อมูล — ยังคงไว้เป็นทางสำรอง (ดาวน์โหลด/นำเข้าไฟล์ .json) ── */
  const backup = () => {
    const blob = new Blob([JSON.stringify({ catalog, vendors, grabPct, date, day }, null, 1)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `laab-${ENTITY}-สำรองข้อมูล-${date}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  /* กู้จากไฟล์สำรองรุ่นเก่า (localStorage) — นำเข้าเข้า Supabase ให้อัตโนมัติ */
  const restore = (file) => {
    const fr = new FileReader();
    fr.onload = async () => {
      try {
        const d = JSON.parse(String(fr.result));
        if (!d || !d.days) throw new Error("รูปแบบไฟล์ไม่ถูก (ต้องเป็นไฟล์สำรองจาก v15 เดิม)");
        setResetNote("กำลังนำเข้าข้อมูล…");
        const nameToId = {};
        for (const it of (d.catalog || [])) {
          const match = catalog.find((c) => c.name === it.name);
          if (match) { nameToId[it.name] = match.id; continue; }
          const id = await upsertItemDB({ cat: it.cat, name: it.name, unit: it.unit, vendor: it.vendor, off: !!it.off });
          nameToId[it.name] = id;
        }
        for (const [name, pay] of Object.entries(d.vendors || {})) await upsertVendorDB(name, pay);
        if (d.grabPct != null) await setGrabPctDB(d.grabPct);
        for (const [dt, dayObj] of Object.entries(d.days || {})) {
          for (const [oldId, r] of Object.entries(dayObj.rows || {})) {
            const oldItem = (d.catalog || []).find((c) => String(c.id) === String(oldId));
            const newId = oldItem ? nameToId[oldItem.name] : null;
            if (newId) await saveRowDB(dt, newId, r);
          }
          for (const [ch, amt] of Object.entries(dayObj.rev || {})) if (has(amt)) await saveRevDB(dt, ch, amt, d.grabPct || grabPct);
          await saveCashDB(dt, { opening_cash: has(dayObj.cashOpen) ? A(dayObj.cashOpen) : 0, counted_cash: has(dayObj.cashCount) ? A(dayObj.cashCount) : null, is_closed: !!dayObj.closed });
        }
        const [c] = await Promise.all([fetchCatalog()]);
        setCatalogState(c);
        setVendorsState(await fetchVendors());
        setGrabPctState(await fetchGrabPct());
        loadDay(date, c);
        setResetNote(`นำเข้าสำเร็จ — ${Object.keys(d.days).length} วัน`);
      } catch (e) {
        setResetNote("นำเข้าไม่สำเร็จ: " + String((e && e.message) || e));
      }
    };
    fr.readAsText(file);
  };

  const toggleCompare = (it) => {
    if (compare === it.id) { setCompare(null); return; }
    setCompare(it.id); setCmpData([]); setCmpLoading(true);
    fetchVendorHistoryDB(it.id)
      .then(setCmpData)
      .catch((e) => setSaveError(String((e && e.message) || e)))
      .finally(() => setCmpLoading(false));
  };

  /* ═══════════ แถวรายการ ═══════════ */
  const renderEdit = (it) => (
    <div className={`erow${it.off ? " off" : ""}${dragId === it.id ? " drag" : ""}`} key={it.id}
      ref={(el) => { eRowRef.current[it.id] = el; }}>
      <button type="button" className="e-grip" title="ลากเพื่อจัดลำดับ (หรือกดลูกศรขึ้น/ลงบนคีย์บอร์ด)"
        aria-label={`ลากเพื่อจัดลำดับ ${it.name}`}
        onPointerDown={(ev) => gripDown(ev, it)} onPointerMove={gripMove}
        onPointerUp={gripEnd} onPointerCancel={gripEnd}
        onKeyDown={(ev) => gripKey(ev, it)}>
        <svg width="14" height="20" viewBox="0 0 14 20" aria-hidden="true" focusable="false">
          <g fill="currentColor">
            <circle cx="4" cy="4" r="1.6" /><circle cx="10" cy="4" r="1.6" />
            <circle cx="4" cy="10" r="1.6" /><circle cx="10" cy="10" r="1.6" />
            <circle cx="4" cy="16" r="1.6" /><circle cx="10" cy="16" r="1.6" />
          </g>
        </svg>
      </button>
      <input className="e-name" value={it.name} aria-label={`แก้ชื่อ ${it.name}`}
        onChange={(e) => patchItem(it.id, { name: e.target.value })} />
      <input className="e-unit" value={it.unit} aria-label={`แก้หน่วย ${it.name}`}
        onChange={(e) => patchItem(it.id, { unit: e.target.value })} />
      <VendorPicker className="e-vend" value={it.vendor} ariaLabel={`แก้ร้านประจำ ${it.name}`}
        onChange={(v) => patchItem(it.id, { vendor: v.trim() || "—" })}
        onCommit={(v) => ensureVendorDB((v || "").trim() || "—")}
        options={Object.keys(vendors)} />
      <span className="e-actions">
        <button className="e-off" onClick={() => patchItem(it.id, { off: !it.off })}>
          {it.off ? "เอากลับมา" : "เอาออก"}
        </button>
        {it.off && (
          <button className="e-del" onClick={() => deleteItem(it)}>ลบถาวร</button>
        )}
      </span>
    </div>
  );

  const renderRow = (it) => {
    const r = R(it.id);
    const f = priceFlag(it);
    const on = A(r.qty) !== 0 || A(r.amt) !== 0;
    const waiting = A(r.qty) !== 0 && !has(r.amt);
    const conf = isConflict(r);
    const pk = payOf(r);
    const ro = isWhOnlyCat(it.cat, date) || closed;
    return (
      <React.Fragment key={it.id}>
        <div ref={(el) => { rowRef.current[it.id] = el; }}
          className={`irow${on ? " on" : ""}${waiting ? " wait" : ""}${hi === it.id ? " hi" : ""}`}>
          <span className="iname">
            {it.name}
            <button className="cmpbtn" onClick={() => toggleCompare(it)}>เทียบ</button>
            {!on && prevOf[it.id] && A(prevOf[it.id].qty) > 0 && (
            <span className="yhint">{prevOf[it.id].when ? thDate(prevOf[it.id].when) : "ครั้งก่อน"} {dec(prevOf[it.id].qty)}</span>
          )}
          </span>

          {ro ? <span className={`f-vend${pk === "ns" ? " ns" : ""}`}>{r.vendor}</span> : (
          <VendorPicker className={`f-vend${pk === "ns" ? " ns" : ""}`} value={r.vendor}
            ariaLabel={`ร้านที่ซื้อ ${it.name}`}
            onChange={(v) => setVend(it.id, v)}
            onCommit={(v) => ensureVendorDB(v)}
            options={Object.keys(vendors)} />
          )}

          <select className={`f-pay p-${pk}`} value={pk} aria-label={`วิธีจ่าย ${it.name}`} disabled={ro}
            onChange={(e) => setPay(it.id, e.target.value)}>
            {PAY_KEYS.map((k) => <option key={k} value={k}>{PAY[k].label}</option>)}
          </select>

          <input className={`f-qty${r.tq ? " typed" : ""}`} inputMode="decimal" placeholder="—"
            aria-label={`จำนวน ${it.name}`} value={show(it.id, "qty")} {...fProps(it.id, "qty")} disabled={ro}
            onChange={(e) => edit(it.id, "qty", e.target.value)} />
          <span className="iunit">{it.unit}</span>
          <span className="op ox">×</span>

          <input className={`f-rate${r.tr ? " typed" : ""}${f ? (f.up ? " flagup" : " flagdown") : ""}`}
            inputMode="decimal" aria-label={`ราคาต่อหน่วย ${it.name}`}
            value={show(it.id, "rate")} {...fProps(it.id, "rate")} disabled={ro}
            onChange={(e) => edit(it.id, "rate", e.target.value)} />
          <span className="op eq">=</span>

          <input className={`f-amt${r.ta ? " typed" : ""}`} inputMode="decimal" placeholder="—"
            aria-label={`ยอดรวม ${it.name}`} value={show(it.id, "amt")} {...fProps(it.id, "amt")} disabled={ro}
            onChange={(e) => edit(it.id, "amt", e.target.value)} />

          {waiting && <span className="rowmsg wait">ยังไม่มียอดเงิน — ใส่ราคาหรือยอดรวม</span>}
          {f && !conf && (
            <span className={`rowmsg ${f.up ? "up" : "down"}`}>
              {f.up ? "↑ แพงขึ้น" : "↓ ถูกลง"} {f.txt}% · {f.when ? thDate(f.when) : "ครั้งก่อน"} {dec(f.y)}/{it.unit}
            </span>
          )}
        </div>

        {conf && (
          <div className="conf">
            <p>⚠ <b>{it.name}</b> — {dec(A(r.qty))} {it.unit} × {dec(A(r.rate))} = {money(A(r.qty) * A(r.rate))} แต่ใส่ยอดรวมไว้ {money(A(r.amt))}</p>
            <div className="confbtns">
              <button onClick={() => resolve(it.id, "amt")}>ยอดรวม {money(A(r.amt))} ถูก → ราคาเป็น {money(A(r.amt) / (A(r.qty) || 1))}/{it.unit}</button>
              <button onClick={() => resolve(it.id, "rate")}>ราคา {dec(A(r.rate))} ถูก → ยอดเป็น {money(A(r.qty) * A(r.rate))}</button>
            </div>
          </div>
        )}

        {compare === it.id && (
          <div className="cmpbox">
            <button className="cmpclose" onClick={() => setCompare(null)} aria-label="ปิด">×</button>
            <h4>{it.name} — ราคาล่าสุดที่เคยซื้อแต่ละร้าน</h4>
            {cmpLoading ? (
              <p className="enote" style={{ margin: 0 }}>กำลังโหลด...</p>
            ) : cmpData.length === 0 ? (
              <p className="enote" style={{ margin: 0 }}>ยังไม่มีประวัติการซื้อของรายการนี้</p>
            ) : (() => {
              const best = Math.min(...cmpData.map((c) => c.price));
              return [...cmpData].sort((a, b) => a.price - b.price).map((c) => (
                <div className={`cmprow${c.price === best ? " best" : ""}`} key={c.vendor}>
                  <span>{c.vendor}{c.price === best ? " ← ถูกที่สุด" : ""}</span>
                  <span className="p">{dec(c.price)} <span className="cmpdate">({thDate(c.when)})</span></span>
                </div>
              ));
            })()}
          </div>
        )}
      </React.Fragment>
    );
  };

  if (bootError) {
    return <LoadingScreen text={"เชื่อมต่อฐานข้อมูลไม่สำเร็จ: " + bootError} />;
  }
  if (!bootReady) {
    return <LoadingScreen text="กำลังโหลดผังของและร้านค้า…" />;
  }

  /* ═══════════ หน้าจอ ═══════════ */
  return (
    <>
    {/* 21 ธ.ค. 2569 บอสหนึ่ง "แก้เลย": วันที่ ‹ › ขึ้นแถวแท็บกิจการ (แบบคลังกลาง) · หัวหน้าเหลือแค่ปุ่ม แดชบอร์ด/วันที่บันทึกไว้ ชิดขวา · ผู้ใช้/ออกจากระบบ ล่างสุด */}
    <SiteNav current={ENTITY.toLowerCase()} page={view} date={date}
      right={view === "daily" ? <NavDate date={date} onShift={shiftDay} onPick={setDate} /> : null} />
    <div className="wrap">
      <style>{`
.wrap{--paper:var(--bg);--soft:var(--muted);--rule:var(--input-line);--margin:var(--red);--ok:var(--green);
 --dr:#2A5A78;--cr:#8A6A1F;--ns:#7A4E8C;--wait:#B4740E;
 font-family:var(--font);font-variant-numeric:tabular-nums;color:var(--ink);background:var(--paper);padding:18px}
.wrap *{box-sizing:border-box}
.wrap button,.wrap input,.wrap select,.wrap textarea{font-family:inherit}
.hdr{display:flex;flex-wrap:wrap;gap:12px;align-items:baseline;justify-content:space-between;
 margin:-6px 0 12px}
.hdr h1{font-size:19px;font-weight:700;margin:0}
.hdr .sub{font-size:13.5px;color:var(--soft);margin-left:10px;font-weight:400}
.dright{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
.dtext{font-size:14px;color:var(--soft);font-weight:600}
.navb{font-family:var(--font);font-size:14px;line-height:1;padding:6px 11px;min-height:40px;border:1px solid var(--rule);
 background:#fff;color:var(--ink);border-radius:var(--r-btn);cursor:pointer}
.navb:hover{background:var(--field)}
.navb.active{background:var(--ink);color:#fff;border-color:var(--ink)}
.navb.wide{font-size:13px;font-weight:600}
.userchip{font-size:13px;color:var(--soft)}
.dayrow{display:flex;align-items:center;gap:10px;padding:6px 2px;border-bottom:1px solid #EEF2EC;font-size:14px}
.dayrow.cur{background:var(--field);font-weight:600}
.dayjump{flex:1;text-align:left;border:none;background:transparent;font-family:var(--font);
 font-size:14px;color:var(--dr);cursor:pointer;text-decoration:underline;padding:2px}
.dayv{font-family:var(--font);font-size:13px;color:var(--soft);white-space:nowrap}
.daydel{border:none;background:transparent;color:var(--margin);font-size:13px;cursor:pointer;font-family:var(--font)}
.savebox .ok2{font-size:13px;color:var(--ok);margin:0 0 8px;font-weight:600}
.dateinput{font-family:var(--font);font-size:14px;border:1px solid var(--rule);
 background:#fff;border-radius:var(--r-input);padding:6px 9px;min-height:40px;color:var(--ink)}
.cols{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(0,1fr);gap:24px}
@media(max-width:1000px){.cols{grid-template-columns:1fr;gap:18px}}
.card{background:#fff;border:1px solid var(--rule);border-radius:var(--r-card);padding:14px 15px;margin-bottom:16px}
.eyebrow{font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:var(--soft);
 font-weight:600;margin:0 0 10px;display:flex;justify-content:space-between;align-items:baseline;gap:10px}
.eyebrow .plain{letter-spacing:0;text-transform:none;font-size:13px;font-weight:400}

.askbar{border:1px solid var(--margin);background:#FBEEEC;border-radius:var(--r-card);padding:11px 13px;margin-bottom:14px}
.askbar p{margin:0 0 8px;font-size:14px;color:var(--margin);font-weight:600}
.askbar .btns{display:flex;gap:7px;flex-wrap:wrap}
.askbar button{font-family:var(--font);font-size:13.5px;font-weight:600;padding:6px 11px;
 border-radius:var(--r-input);cursor:pointer;border:1px solid var(--margin);background:#fff;color:var(--margin)}
.askbar button.go{background:var(--margin);color:#fff}

.revgrid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;align-items:start}
@media(max-width:560px){.revgrid{grid-template-columns:repeat(2,1fr)}}
.revcell label{display:block;font-size:13px;color:var(--soft);margin-bottom:3px}
.revcell input{width:100%;text-align:right;font-family:var(--font);
 font-variant-numeric:tabular-nums;font-size:14px;border:1px solid transparent;
 background:var(--field);border-radius:var(--r-input);padding:8px;color:var(--ink)}
.revcell input:focus{outline:none;border-color:var(--dr);background:#fff}
.grabline{margin-top:5px;font-size:13px;color:var(--soft);display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.grabline input{width:38px;padding:3px 4px;text-align:center;font-size:13px;background:#fff;border:1px solid var(--rule)}
.grabout{font-family:var(--font);color:var(--ns);font-weight:600}
.grand{display:flex;justify-content:space-between;align-items:baseline;padding-top:10px;margin-top:6px;
 border-top:2px solid var(--ink);font-size:14px;font-weight:700}
.grand .v{font-family:var(--font);font-size:17px}

.cashgrid{display:grid;grid-template-columns:1fr 1fr;gap:9px}
@media(max-width:480px){.cashgrid{grid-template-columns:1fr}}
.cashline{display:flex;justify-content:space-between;align-items:baseline;font-size:14px;
 padding:5px 0;border-bottom:1px solid #EEF2EC}
.cashline .v{font-family:var(--font);font-variant-numeric:tabular-nums}
.cashsum{display:flex;justify-content:space-between;align-items:baseline;margin-top:8px;padding-top:8px;
 border-top:2px solid var(--ink);font-size:14.5px;font-weight:700}
.cashsum .v{font-family:var(--font);font-size:16px}
.cashres{margin-top:9px;padding:8px 11px;border-radius:var(--r-input);font-size:14px;font-weight:600;text-align:center}
.cashres.ok{background:#EDF6F0;color:var(--ok);border:1px solid var(--ok)}
.cashres.bad{background:#FBEEEC;color:var(--margin);border:1px solid var(--margin)}

.toolbar{display:flex;gap:7px;flex-wrap:wrap;align-items:center;margin-bottom:12px}
.tbtn{font-family:var(--font);font-size:14px;font-weight:600;padding:7px 12px;min-height:40px;
 border:1px solid var(--ink);background:#fff;color:var(--ink);border-radius:var(--r-btn);cursor:pointer}
.tbtn:hover{background:var(--field)}
.tbtn.ghost{border-color:var(--rule);color:var(--soft);font-weight:400}
button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid var(--dr);outline-offset:1px}
.search{flex:1 1 150px;min-width:0;font-family:var(--font);font-size:14px;
 border:1px solid var(--rule);background:#fff;border-radius:var(--r-input);padding:7px 10px;min-height:40px;color:var(--ink)}
.search:focus{outline:none;border-color:var(--dr)}
.qbox{border:1px solid var(--dr);border-radius:var(--r-input);background:#F4F9FC;padding:6px;margin-bottom:12px}
.qres{display:flex;justify-content:space-between;gap:8px;width:100%;background:transparent;border:none;
 font-family:var(--font);font-size:14px;padding:5px 6px;cursor:pointer;color:var(--ink);
 text-align:left;border-radius:var(--r-input)}
.qres:hover{background:#fff}
.qres em{font-style:normal;color:var(--soft);font-size:13px}

.boxhead{margin:16px 0 2px;padding-bottom:5px;border-bottom:2px solid var(--ink);
 display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.boxhead:first-of-type{margin-top:4px}
.boxhead b{font-size:14px}
.boxhead em{font-style:normal;font-size:13px;color:var(--soft)}
.cgroup{border-bottom:1px solid var(--rule)}
.chead{width:100%;display:flex;justify-content:space-between;align-items:baseline;gap:10px;
 background:transparent;border:none;padding:10px 2px;cursor:pointer;text-align:left;font-family:var(--font)}
.chead:hover{background:var(--field)}
.ch-l{display:flex;align-items:baseline;gap:7px;min-width:0;flex-wrap:wrap}
.chev{font-size:11px;color:var(--soft);flex:0 0 auto}
.cname{font-size:14px;font-weight:700}
.ccode{font-family:var(--font);font-size:13px;color:var(--soft)}
.cmeta{font-size:13px;color:var(--soft)}
.whtag{font-size:12.5px;color:#6b3fa0;background:#f1ecf8;border-radius:10px;padding:1px 8px;margin-left:6px;white-space:nowrap}
.whrow{display:flex;justify-content:space-between;gap:12px;flex-basis:100%;width:100%;padding:8px 4px;border-bottom:1px dashed var(--line);color:#4a3a6a;font-size:15px}
.whrow em{font-style:normal;font-size:12.5px;color:var(--soft)}
.whrow .v{font-variant-numeric:tabular-nums;font-weight:600}
.ctot{font-family:var(--font);font-variant-numeric:tabular-nums;font-size:14px;font-weight:600;flex:0 0 auto}
.ctot.zero{color:var(--soft);font-weight:400}
.cbody{padding:0 0 10px 12px}

.irow{display:grid;
 grid-template-columns:minmax(0,1fr) 82px 56px 48px 26px 12px 54px 12px 76px;
 gap:5px;align-items:center;padding:4px 0;border-bottom:1px solid #F2F5F0;
 scroll-margin:80px;border-radius:var(--r-input)}
.irow.on{background:#F7FAF6}
.irow.wait{background:#FFF8EC}
.irow.hi{box-shadow:0 0 0 2px var(--dr);background:#F4F9FC}
.iname{font-size:14.5px;display:flex;align-items:baseline;gap:6px;flex-wrap:wrap;min-width:0}
.irow.on .iname{font-weight:600}
.yhint{font-size:13px;color:var(--soft);font-family:var(--font)}
.cmpbtn{border:none;background:transparent;color:var(--dr);cursor:pointer;font-size:13px;
 padding:6px 4px;text-decoration:underline;font-family:var(--font)}
.f-vend,.f-pay{font-family:var(--font);font-size:13px;border:1px solid transparent;
 background:transparent;color:var(--soft);border-radius:var(--r-input);padding:8px 3px;width:100%;min-width:0}
.f-vend:hover,.f-pay:hover{border-color:var(--rule);background:#fff}
.f-vend:focus,.f-pay:focus{outline:none;border-color:var(--dr);background:#fff}
.f-vend.ns{color:var(--ns);font-weight:600}
.f-pay{cursor:pointer}
.f-pay.p-ns{color:var(--ns);font-weight:600}
.f-pay.p-transfer{color:var(--dr)}
.f-pay.p-credit{color:var(--cr)}
.irow input.f-qty,.irow input.f-rate,.irow input.f-amt{width:100%;text-align:right;
 font-family:var(--font);font-variant-numeric:tabular-nums;font-size:14px;
 border:1px solid transparent;background:transparent;border-radius:var(--r-input);padding:9px 5px;color:var(--soft)}
.irow input.typed{background:var(--field);color:var(--ink);font-weight:600}
.irow.on input.f-amt{background:var(--field);color:var(--ink)}
.irow input:focus{outline:none;border-color:var(--dr);background:#fff}
.irow input::placeholder{color:#C3CCC5}
.f-rate.flagup{background:#FBEEEC!important;border-color:var(--margin);color:var(--margin)!important}
.f-rate.flagdown{background:#EDF6F0!important;border-color:var(--ok);color:var(--ok)!important}
.iunit{font-size:13px;color:var(--soft)}
.op{font-family:var(--font);font-size:13px;color:#8E9A92;text-align:center}
.rowmsg{grid-column:1/-1;font-size:13px;padding:1px 0 3px 2px}
.rowmsg.up{color:var(--margin)}.rowmsg.down{color:var(--ok)}.rowmsg.wait{color:var(--wait);font-weight:600}

.conf{margin:2px 0 8px;padding:10px 12px;border:1px solid var(--margin);border-radius:var(--r-input);background:#FBEEEC}
.conf p{margin:0 0 8px;font-size:14px;color:var(--margin)}
.confbtns{display:flex;gap:7px;flex-wrap:wrap}
.confbtns button{font-family:var(--font);font-size:13.5px;font-weight:600;padding:7px 11px;
 border:1px solid var(--margin);background:#fff;color:var(--margin);border-radius:var(--r-input);cursor:pointer;flex:1 1 200px}
.confbtns button:hover{background:var(--margin);color:#fff}

.linkrow{display:flex;gap:14px;flex-wrap:wrap}
.ehead{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;
 padding:7px 0 9px;font-size:13px;color:var(--soft);border-bottom:1px solid var(--rule);margin-bottom:6px}
.erow{display:grid;grid-template-columns:26px minmax(0,1.5fr) 62px minmax(0,1fr) 74px;gap:6px;
 align-items:center;padding:4px 0;border-bottom:1px solid #F2F5F0}
.erow.off{opacity:.45}
.erow.drag{background:#EEF4EC;box-shadow:0 3px 12px rgba(0,0,0,.2);position:relative;z-index:2;opacity:1}
.e-grip{display:flex;align-items:center;justify-content:center;width:26px;height:34px;padding:0;
 border:none;background:transparent;color:var(--soft);cursor:grab;touch-action:none;
 user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;border-radius:var(--r-input)}
.e-grip:hover{background:#EEF1EC;color:var(--ink)}
.e-grip:focus-visible{outline:2px solid var(--dr)}
.erow.drag .e-grip{cursor:grabbing;color:var(--ink)}
.erow input{font-family:var(--font);font-size:14px;border:1px solid var(--rule);
 background:#fff;border-radius:var(--r-input);padding:6px 8px;color:var(--ink);min-width:0;width:100%}
.erow input:focus{outline:none;border-color:var(--dr)}
.e-actions{display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end}
.e-off{font-family:var(--font);font-size:13px;padding:6px 4px;border:1px solid var(--rule);
 background:#fff;color:var(--margin);border-radius:var(--r-input);cursor:pointer;white-space:nowrap}
.e-off:hover{background:#FBEEEC}
.e-del{font-family:var(--font);font-size:13px;padding:6px 4px;border:1px solid #D6453D;
 background:#fff;color:#D6453D;border-radius:var(--r-input);cursor:pointer;white-space:nowrap}
.e-del:hover{background:#FBEEEC}
.enote{font-size:13px;color:var(--soft);margin:8px 0 0;line-height:1.5}
@media(max-width:680px){.erow{grid-template-columns:26px minmax(0,1fr) 56px;grid-template-areas:"gr nm nm" "gr vd un" "gr of of";gap:4px}
 .e-grip{grid-area:gr;align-self:start;height:40px}
 .e-name{grid-area:nm}.e-unit{grid-area:un}.e-vend{grid-area:vd}.e-actions{grid-area:of;justify-content:flex-start}}
.addrow{display:flex;gap:6px;flex-wrap:wrap;margin-top:9px;padding-top:9px;border-top:1px dashed var(--rule)}
.addrow input{font-family:var(--font);font-size:13.5px;border:1px solid var(--rule);
 background:#fff;border-radius:var(--r-input);padding:6px 8px;color:var(--ink);min-width:0}
.a-name{flex:1.4}.a-vend{flex:1}.a-unit{flex:0 0 58px}
.addbtn{font-family:var(--font);font-size:13.5px;font-weight:600;padding:6px 11px;min-height:40px;
 border:1px solid var(--ink);background:var(--ink);color:var(--paper);border-radius:var(--r-input);cursor:pointer}
.newlink{border:none;background:transparent;color:var(--dr);font-size:13px;cursor:pointer;
 font-family:var(--font);text-decoration:underline;padding:7px 2px}

.alertbar{margin-bottom:11px;padding:8px 11px;border-radius:var(--r-input);font-size:13.5px;font-weight:600}
.alertbar.red{border:1px solid var(--margin);background:#FBEEEC;color:var(--margin)}
.alertbar.amber{border:1px solid var(--wait);background:#FFF8EC;color:var(--wait)}
.alertbar.info{border:1px solid var(--dr);background:#F4F9FC;color:var(--dr);font-weight:400}
.alertbar.lockbar{border:1px solid var(--ink);background:#F2F2EE;color:var(--ink);display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.alertbar.lockbar .tbtn{margin-left:auto}
.lockfs{border:0;padding:0;margin:0;min-width:0}
.lockfs:disabled input,.lockfs:disabled select{opacity:.6}
.wrap .tbtn:disabled,.wrap .attdef button:disabled{opacity:.45;cursor:default}
/* ── สรุปรายเดือน (แดชบอร์ด) ── */
.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.kpi{border:1px solid var(--rule);border-radius:var(--r-card);padding:10px 12px;display:flex;flex-direction:column;gap:3px;background:var(--paper)}
.kpi .kk{font-size:13px;color:var(--soft)}
.kpi .kn{font-family:var(--font);font-size:21px;font-weight:600;color:var(--ink)}
.kdelta{font-size:13px;color:var(--soft)}
.mcsw{width:10px;height:10px;border-radius:2px;display:inline-block}
.mcrow{display:grid;grid-template-columns:minmax(0,190px) minmax(0,1fr);gap:10px;align-items:center;padding:5px 0;border-bottom:1px solid var(--field)}
.mcrow.mcrev{border-bottom:1px solid var(--rule);padding-bottom:8px;margin-bottom:3px}
.mcrow.mcrev .mclabel{font-weight:600}
.mclabel{font-size:13.5px;line-height:1.35}
.mcbars{display:flex;flex-direction:column;gap:2px}
.mcline{display:flex;align-items:center;gap:6px;min-height:12px}
.mcbar{height:10px;border-radius:0 4px 4px 0;min-width:2px}
.mcval{font-family:var(--font);font-size:13px;color:var(--ink);white-space:nowrap}
.mcval.soft{color:var(--soft)}
/* ── หน้าเจ้าหนี้ ── */
.aptotal{display:flex;align-items:baseline;gap:12px;margin:12px 0 14px;padding:10px 12px;background:var(--field);border-radius:var(--r-card);font-size:14px}
.aptotal .n{font-family:var(--font);font-size:22px;font-weight:600}
.soft{color:var(--soft)}
.aprow{display:grid;grid-template-columns:minmax(0,1.4fr) 110px minmax(0,1.2fr) 96px;gap:8px;align-items:center;padding:7px 0;border-bottom:1px solid var(--field);font-size:14px}
.aprow.aphead{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--soft);font-weight:600;border-bottom:1px solid var(--rule)}
.aprow .apamt{text-align:right;font-family:var(--font);font-weight:600}
.aprow.aphead .apamt{font-family:inherit}
.apold{font-size:13.5px}
.apold em{font-style:normal;color:var(--soft)}
.aplink{background:none;border:none;padding:0;font:inherit;font-size:14px;color:var(--ink);cursor:pointer;text-align:left}
.aplink.soft{color:var(--soft);font-size:13.5px}
.aptag{margin-left:6px;font-size:12px;padding:1px 5px;border-radius:var(--r-chip);background:#F2ECF5;color:var(--ns)}
.apform{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px 10px;padding:10px 12px;margin:4px 0 8px;background:#F4F9FC;border:1px solid var(--dr);border-radius:var(--r-card)}
.apform label{display:flex;flex-direction:column;gap:3px;font-size:13px;color:var(--soft)}
.apform input,.apform select{font-family:inherit;font-size:14px;padding:6px 7px;border:1px solid var(--rule);border-radius:var(--r-input);background:#fff;color:var(--ink)}
.apform .apnote{grid-column:1/-1}
.apbtns{grid-column:1/-1;display:flex;gap:8px}
.aphint{grid-column:1/-1;margin:0;font-size:13px;color:var(--wait)}
.apdetail{padding:6px 0 10px 18px;border-bottom:1px solid var(--field)}
.apscroll{max-height:280px;overflow-y:auto}
.apsub{font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:var(--soft);margin-bottom:3px}
.apline{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr) minmax(0,1fr);gap:8px;font-size:14px;padding:3px 0}
.apline>span:last-child{text-align:right}
.apline em{font-style:normal;font-size:13px;margin-left:4px}
.apdel{margin-left:8px;font-size:13px;padding:1px 6px;border:1px solid var(--rule);background:#fff;color:var(--margin);border-radius:var(--r-chip);cursor:pointer}
@media (max-width:640px){
 .kpis{grid-template-columns:repeat(2,minmax(0,1fr))}
 .mcrow{grid-template-columns:1fr}
 .aprow{grid-template-columns:minmax(0,1fr) 96px;row-gap:4px}
 .aprow .apold{grid-column:1/2}
 .aprow.aphead>span:nth-child(3),.aprow.aphead>span:nth-child(4){display:none}
 .apform{grid-template-columns:1fr}
 .apline{grid-template-columns:1fr 1fr}
 .apline>span:nth-child(2){display:none}
}
.cmpbox{margin:2px 0 8px;padding:10px 12px;border:1px solid var(--dr);border-radius:var(--r-input);background:#F4F9FC}
.cmpbox h4{margin:0 0 7px;font-size:14px;font-weight:700}
.cmprow{display:flex;justify-content:space-between;font-size:13.5px;padding:3px 0}
.cmprow .p{font-family:var(--font)}
.cmpdate{font-family:var(--font);color:var(--soft);font-size:13px}
.vdrop{z-index:50;background:#fff;border:1px solid var(--rule);border-radius:var(--r-input);
  box-shadow:0 4px 14px rgba(0,0,0,.12);max-height:220px;overflow:auto}
.vopt{padding:7px 9px;font-size:14px;font-family:var(--font);cursor:pointer;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vopt:hover{background:#F4F9FC}
.cmprow.best{color:var(--ok);font-weight:600}
.cmpclose{border:none;background:transparent;color:var(--soft);cursor:pointer;float:right;font-size:15px}

.metrics{border:2px solid var(--ink);border-radius:var(--r-card);overflow:hidden;margin-bottom:14px}
.metric{display:flex;justify-content:space-between;align-items:baseline;gap:10px;padding:8px 13px;
 border-bottom:1px solid var(--rule)}
.metric:last-child{border-bottom:none}
.metric .k{font-size:14px}
.metric .k em{font-style:normal;color:var(--soft);font-size:13px;margin-left:5px}
.metric .n{font-family:var(--font);font-variant-numeric:tabular-nums;font-size:14px;
 font-weight:500;white-space:nowrap}
.metric .n span{color:var(--soft);font-size:13px;margin-left:6px}
.metric.prime{background:var(--field)}
.metric.prime .k,.metric.prime .n{font-weight:700}
.metric.big{background:var(--ink);color:var(--paper);padding:11px 13px}
.metric.big .k{font-weight:700;font-size:14px}
.metric.big .n{font-size:21px;font-weight:600}
.metric.big .k em{color:#9FB3A8}
.metric.sub{background:#F7FAF6}
.metric.sub .k,.metric.sub .n{color:var(--ns)}
.good{color:var(--ok)}.warn{color:var(--margin)}
.btn{width:100%;padding:11px;border:none;border-radius:var(--r-btn);background:var(--ink);color:var(--paper);
 font-family:var(--font);font-size:14.5px;font-weight:600;cursor:pointer}
.btn:hover{opacity:.88}

.poststat{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px;padding:10px 12px;border:1px solid var(--line, #D9DDD6);border-radius:var(--r-btn);font-size:14px;color:var(--soft);background:#fff}
.poststat.ok{color:var(--ok);border-color:var(--ok);background:#F4FAF6}
.poststat.err{color:#A23B2A;border-color:#A23B2A;background:#FBF1EE}
.poststat .tbtn{min-height:40px}
.savebox{margin-top:12px;border:2px solid var(--ok);border-radius:var(--r-card);padding:12px;background:#F4FAF6}
.savebox h4{margin:0 0 4px;font-size:14px;font-weight:700;color:var(--ok)}
.savebox .warn2{font-size:13px;color:var(--margin);margin:0 0 8px;font-weight:600}
.savebox textarea{width:100%;height:120px;font-family:var(--font);font-size:13px;
 border:1px solid var(--rule);border-radius:var(--r-input);padding:7px;background:#fff;color:var(--ink);resize:vertical}
.savebox .row2{display:flex;gap:7px;margin-top:8px}
.savebox .row2 button{flex:1;font-family:var(--font);font-size:14px;font-weight:600;
 padding:8px;border-radius:var(--r-input);cursor:pointer;border:1px solid var(--ok);background:var(--ok);color:#fff}
.savebox .row2 button.ghost{background:#fff;color:var(--soft);border-color:var(--rule)}

.ledger{background:#fff;border:1px solid var(--rule);border-radius:var(--r-card);padding:16px 18px 16px 24px;
 position:relative;overflow:hidden;margin-top:16px}
.ledger::before{content:"";position:absolute;left:12px;top:0;bottom:0;width:1.5px;background:var(--margin);opacity:.5}
.lhead{display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap}
.lhead h2{font-size:14.5px;font-weight:700;margin:0}
.lnote{font-size:13px;color:var(--soft)}
.je{margin-top:15px}
.jetitle{font-size:13.5px;font-weight:600;padding-bottom:5px;border-bottom:1px solid var(--rule);
 display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}
.jeno{font-family:var(--font);font-size:13px;color:var(--soft)}
.jline,.colhead,.balbar{display:grid;grid-template-columns:66px minmax(0,1fr) 84px 84px;gap:7px}
@media(max-width:520px){.jline,.colhead,.balbar{grid-template-columns:58px minmax(0,1fr) 66px 66px;gap:4px}}
.jline{align-items:baseline;padding:4px 0;font-size:14px;border-bottom:1px solid #EEF2EC}
.jcode{font-family:var(--font);font-size:13px;color:var(--soft)}
.jname{min-width:0;overflow-wrap:anywhere}
.jname.indent{padding-left:14px;color:var(--soft)}
.jamt{text-align:right;font-family:var(--font);font-variant-numeric:tabular-nums;font-size:14px}
.jamt.d{color:var(--dr)}.jamt.c{color:var(--cr)}
.colhead{font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:var(--soft);font-weight:600;padding:8px 0 3px}
.colhead .r{text-align:right}
.balbar{margin-top:16px;padding-top:11px;border-top:2px solid var(--ink);align-items:baseline;
 grid-template-columns:minmax(0,1fr) 84px 84px}
@media(max-width:520px){.balbar{grid-template-columns:minmax(0,1fr) 66px 66px}}
.balbar .lab{font-size:14px;font-weight:700}
.seal{margin-top:10px;display:inline-flex;gap:7px;border:1.5px solid var(--ok);color:var(--ok);
 border-radius:var(--r-input);padding:5px 11px;font-size:14px;font-weight:600}
.seal.bad{border-color:var(--margin);color:var(--margin)}
.foot{margin-top:14px;font-size:13px;color:var(--soft);line-height:1.65}

/* ── พนักงาน · ค่าแรง · เงินเบิกล่วงหน้า ── */
.attrow{display:grid;grid-template-columns:minmax(0,1fr) 92px 96px;gap:8px;align-items:center;
 padding:7px 0;border-bottom:1px solid #EEF2EC}
.attname{display:flex;align-items:center;gap:9px;font-size:14.5px;min-width:0;cursor:pointer}
.attname input{width:17px;height:17px;accent-color:var(--ink);flex:none;pointer-events:none}
.attname span{overflow-wrap:anywhere}
.attrate{font-size:13px;color:var(--soft);text-align:right;font-variant-numeric:tabular-nums}
.attamt{font-family:var(--font);font-size:14px;text-align:right;padding:6px 8px;
 border:1px solid var(--rule);border-radius:var(--r-input);background:var(--field);width:100%;box-sizing:border-box}
.attamt:disabled{background:transparent;border-color:transparent;color:var(--soft)}
.attrow.on .attamt{background:#fff;color:var(--ink)}
.attrow.on{grid-template-columns:minmax(0,1fr) 92px 96px auto}
.attdef{display:inline-flex;border:1px solid var(--ink);border-radius:var(--r-input);overflow:hidden}
.attdef button{font-family:var(--font);font-size:13.5px;padding:6px 10px;min-height:40px;border:0;background:#fff;color:var(--ink);cursor:pointer}
.attdef button.on{background:var(--ink);color:#fff;font-weight:600}
@media(max-width:560px){.attrow.on{grid-template-columns:minmax(0,1fr) 80px 90px}.attrow.on .attdef{grid-column:1/-1;justify-self:end}}
.wowed{margin-top:12px;border:1px solid var(--rule);border-radius:var(--r-card);padding:9px 11px;background:var(--field)}
.wowed-h{font-size:14px;font-weight:700;margin-bottom:4px}
.wowed-r{display:grid;grid-template-columns:minmax(0,1fr) 96px auto;gap:8px;align-items:center;padding:5px 0;font-size:14.5px}
.wowed-r.paid{grid-template-columns:minmax(0,1fr) auto;color:var(--soft)}

.staffbox{border:1px solid var(--rule);border-radius:var(--r-card);padding:11px;margin-bottom:13px;background:var(--field)}
/* การ์ดค่าแรง (14 ธ.ค. 2569) — แบบเดียวกับโรงลูกชิ้น/ซัน-เกด · จอ ≥640px ช่องบรรทัดเดียว มือถือ 2 บรรทัด */
.wcard{padding-top:2px}
.wcopy{display:flex;align-items:center;gap:8px;font-size:16px;font-weight:600;margin:0 0 8px;cursor:pointer}
.wcopy input{width:20px;height:20px}
.wwash{display:flex;align-items:center;gap:8px;flex-wrap:nowrap;white-space:nowrap;padding:8px 10px;border-radius:10px;background:#E8F0FB;color:#0C447C;margin-bottom:8px;font-size:15px}
.wwash select{height:34px;font-family:var(--font);font-size:15px;flex:1;min-width:0;border:1px solid var(--rule);border-radius:var(--r-input);background:#fff}
.wwash .winp{width:56px;flex:none}
.wwtag{display:inline-block;margin-top:6px;font-size:13px;padding:2px 10px;border-radius:6px;background:#E8F0FB;color:#0C447C}
.wrow{border:1px solid var(--rule);border-radius:10px;padding:8px 12px;margin-bottom:6px;background:#fff}
.wtop{display:flex;align-items:center;gap:8px}
.wtop input[type=checkbox]{width:1.4em;height:1.4em;margin:0;flex:none}
.wname{font-weight:700;font-size:17px;color:var(--soft)}
.wrow.on .wname{color:var(--ink)}
.wk{color:#4b5563;font-size:14px;white-space:nowrap}
.wdep{margin-left:auto;height:30px;padding:0 12px;font-family:var(--font);font-size:14px;border-radius:6px;border:1px solid #d1d5db;background:#fff;color:#4b5563;cursor:pointer}
.wdep.on{border-color:#15803d;background:#dcfce7;color:#15803d;font-weight:700}
.wdep:disabled{opacity:.45;cursor:default}
.wbalbox{font-size:16px;white-space:nowrap}
.wbal.dep{color:#15803d}.wbal.adv{color:#b91c1c}.wbal.zero{color:#4b5563;font-weight:400}
.wgrid{display:grid;grid-template-columns:auto minmax(0,1fr) auto minmax(0,1fr);column-gap:8px;row-gap:4px;align-items:center;margin-top:6px;max-width:520px}
@media(min-width:640px){.wgrid{grid-template-columns:auto minmax(0,1fr) auto minmax(0,1fr) auto minmax(0,1fr) auto minmax(0,1fr);max-width:760px}}
.wval{text-align:right;font-size:16px;padding-right:2px}
.winp{border:none;border-bottom:1px solid #9ca3af;border-radius:0;background:transparent;height:30px;padding:0 2px;font-family:var(--font);font-size:16px;width:100%;min-width:0;box-sizing:border-box;text-align:right;color:var(--ink)}
.winp.left{text-align:left}
.winp:disabled{color:var(--soft);border-bottom-color:transparent}
.wline{display:flex;align-items:center;gap:8px;margin-top:6px;max-width:520px}
.wline.short{max-width:300px}
.werr{margin:4px 0 0;color:#b91c1c;font-size:14px}
.wsum{margin:6px 2px;font-size:14.5px}
.wsdep{color:#15803d}
.wmv{display:inline-flex;gap:4px}
.wmv button{width:34px;height:30px;padding:0;border:1px solid #CBD5C7;border-radius:7px;background:#fff;color:#374151;font-size:13px;line-height:1}
.wmv button:disabled{opacity:.3}
.wsave{margin:4px 0 8px}
.wemp{display:flex;flex-wrap:wrap;align-items:center;gap:7px;padding:5px 0;border-bottom:1px solid #EEF2EC}
.wemp.off{opacity:.5}
.wemp-n{flex:1 1 90px;font-size:14.5px;font-weight:600}
.wemp .e-rate{width:84px}
.emprow{display:grid;grid-template-columns:minmax(0,1fr) 92px 78px 46px auto;gap:7px;align-items:center;
 padding:5px 0;border-bottom:1px solid #EEF2EC}
.emprow.off{opacity:.5}
.e-name,.e-rate{font-family:var(--font);font-size:14px;padding:6px 8px;border:1px solid var(--rule);
 border-radius:var(--r-input);background:#fff;min-width:0;box-sizing:border-box}
.e-rate{font-family:var(--font);text-align:right}
.e-type,.prsel{font-family:var(--font);font-size:14px;padding:6px 5px;border:1px solid var(--rule);
 border-radius:var(--r-input);background:#fff;min-width:0;box-sizing:border-box}
.e-unit{font-size:13px;color:var(--soft)}

.advhead{font-size:14px;font-weight:600;margin:4px 0 7px;display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}
.advhead em{font-style:normal;font-weight:400;font-size:13px;color:var(--soft)}
.advrow{display:grid;grid-template-columns:minmax(0,1fr) 64px 88px 42px;gap:8px;align-items:center;
 padding:6px 0;border-bottom:1px solid #EEF2EC;font-size:14px}
.advname{overflow-wrap:anywhere}
.advpay{font-size:13px;color:var(--soft)}
.advamt{text-align:right;font-family:var(--font);font-variant-numeric:tabular-nums}

.owedbox{margin-top:12px;border:1px solid var(--rule);border-radius:var(--r-card);padding:10px 11px;background:var(--field)}
.owedbox b{font-size:13.5px;display:block;margin-bottom:6px}
.owedrow{display:flex;justify-content:space-between;gap:10px;font-size:14px;padding:3px 0}
.owedrow span:last-child{font-family:var(--font);font-variant-numeric:tabular-nums}
.owedrow .warn{color:var(--margin);font-weight:600}

.prrow{display:grid;grid-template-columns:minmax(0,1.3fr) 108px 92px 92px 92px 72px;gap:8px;align-items:center;
 padding:6px 0;border-bottom:1px solid #EEF2EC;font-size:14px}
.prrow.prhead{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--soft);font-weight:600}
.prrow.dim{opacity:.62}
.prrow.prtot{border-bottom:none;border-top:2px solid var(--ink);font-weight:700;padding-top:9px;
 font-family:var(--font);font-variant-numeric:tabular-nums}
.prname{overflow-wrap:anywhere}
.prtype{font-size:13px;color:var(--soft)}
.prnet{text-align:right;font-family:var(--font);font-variant-numeric:tabular-nums}
.prin{font-family:var(--font);font-size:14px;text-align:right;padding:5px 7px;width:100%;
 border:1px solid var(--rule);border-radius:var(--r-input);background:#fff;box-sizing:border-box}
.prin:disabled{background:transparent;border-color:transparent;color:var(--soft)}
.trendrow{display:grid;grid-template-columns:110px 92px 92px 84px 92px 84px 76px 100px 96px 100px 108px;gap:8px;align-items:center;
 padding:6px 0;border-bottom:1px solid #EEF2EC;font-size:14px;white-space:nowrap}
.trendrow.prhead{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--soft);font-weight:600;white-space:normal}
.histrow{display:grid;grid-template-columns:minmax(96px,1.1fr) repeat(6,minmax(84px,1fr));gap:8px;align-items:center;
 padding:6px 0;border-bottom:1px solid #EEF2EC;font-size:14px;white-space:nowrap}
.histrow>span:not(:first-child){text-align:right;font-family:var(--font);font-variant-numeric:tabular-nums}
.histrow.prhead{font-size:12px;letter-spacing:.06em;color:var(--soft);font-weight:600;white-space:normal}
.histrow.prhead>span{font-family:inherit}
.profitrow{display:grid;grid-template-columns:minmax(96px,1.2fr) repeat(6,minmax(70px,1fr));gap:8px;align-items:center;
 padding:6px 0;border-bottom:1px solid #EEF2EC;font-size:14px;white-space:nowrap}
.profitrow>span:not(:first-child){text-align:right;font-family:var(--font);font-variant-numeric:tabular-nums}
.profitrow.prhead{font-size:12px;letter-spacing:.06em;color:var(--soft);font-weight:600;white-space:normal}
.profitrow.prhead>span{font-family:inherit}
@media(max-width:640px){
  .prrow{grid-template-columns:minmax(0,1fr) 76px 76px 76px;row-gap:3px}
  .prrow>span:nth-child(2),.prrow.prhead>span:nth-child(6),.prrow>span:nth-child(6){display:none}
  .emprow{grid-template-columns:minmax(0,1fr) 84px 66px}
  .emprow .e-unit{display:none}
}

@media(max-width:680px){
 .wrap{padding:14px 12px}
 .card{padding:13px 12px}
 .cbody{padding:0 0 10px 2px}
 .irow{grid-template-columns:50px 26px 12px 52px 12px minmax(0,1fr);
  grid-template-areas:"nm nm nm nm nm nm" "vd vd vd pv pv pv" "qt un ox rt eq am";
  gap:3px 5px;padding:9px 0 8px}
 .iname{grid-area:nm;font-size:14px}
 .f-vend{grid-area:vd;font-size:13px}
 .f-pay{grid-area:pv;text-align:right;text-align-last:right;font-size:13px}
 .f-qty{grid-area:qt}
 .iunit{grid-area:un;text-align:left}
 .op.ox{grid-area:ox}
 .f-rate{grid-area:rt}
 .op.eq{grid-area:eq}
 .f-amt{grid-area:am}
 .irow input.f-qty,.irow input.f-rate,.irow input.f-amt{font-size:14px;padding:8px 6px}
 .rowmsg{grid-area:auto;grid-column:1/-1}
 .addrow{display:grid;grid-template-columns:1fr 1fr}
 .a-name,.a-vend{grid-column:1/-1}
 .addbtn{grid-column:1/-1;padding:9px}
}
      `}</style>

      <datalist id="vlist">{Object.keys(vendors).map((v) => <option key={v} value={v} />)}</datalist>

      <div className="hdr">
        <div className="dright" style={{ marginLeft: "auto" }}>
          {view !== "daily" && (
            <button className="navb" onClick={() => { setView("daily"); loadDay(date, catalog); }}>← กลับไปบันทึกประจำวัน</button>
          )}
          <button className={`navb${view === "dashboard" ? " active" : ""}`} onClick={() => setView("dashboard")}>แดชบอร์ด</button>
          {/* 18 ธ.ค. 2569 บอสหนึ่ง "แก้เลย": เอาปุ่มเจ้าหนี้ออก — หนี้ก่อน 1 ธ.ค. จ่ายคืนแล้ว (IC-691130-PAY) · หลัง 1 ธ.ค. ใช้หน้าหนี้ระหว่างร้าน */}
          {view === "daily" && (
            <React.Fragment>
              <button className="navb wide" onClick={openDaysPanel}>วันที่บันทึกไว้</button>
            </React.Fragment>
          )}
        </div>
      </div>

      {view === "daily" && (
      <React.Fragment>
      {saveError && (
        <div className="alertbar red" style={{ marginBottom: 14 }} onClick={() => setSaveError("")}>
          ⚠ บันทึกขึ้นฐานข้อมูลไม่สำเร็จ: {saveError} (กดข้อความนี้เพื่อปิด)
        </div>
      )}
      {remoteChanged && (
        <div className="alertbar info" style={{ marginBottom: 14, cursor: "pointer" }}
          onClick={() => loadDay(date, catalog)}>
          🔄 มีคนอื่นแก้ไขข้อมูลวันนี้ — กดเพื่อโหลดข้อมูลล่าสุด
        </div>
      )}
      {pendingSaves > 0 && (
        <div className="alertbar info" style={{ marginBottom: 14 }}>กำลังบันทึกขึ้นฐานข้อมูล…</div>
      )}
      {unclosed.filter((d) => !(d === date && day.locked)).length > 0 && (
        <div className="alertbar amber" style={{ marginBottom: 14, fontWeight: 400 }}>
          ⚠ ยังไม่ปิดยอด (ยังไม่กรอก "นับเงินได้จริง"):{" "}
          {unclosed.filter((d) => !(d === date && day.locked)).map((d) => (
            <button key={d} className={"tbtn ghost"} style={{ margin: "2px 4px", fontWeight: d === date ? 700 : 400 }} onClick={() => setDate(d)}>{thDate(d)}</button>
          ))}
        </div>
      )}
      {unposted.filter((d) => d !== date).length > 0 && (
        <div className="alertbar amber" style={{ marginBottom: 14, fontWeight: 400 }}>
          ⚠ มีวันที่กรอกข้อมูลแล้วแต่ยังไม่ลงบัญชี — กดวันที่เพื่อเปิด ระบบจะลงบัญชีให้เอง:{" "}
          {unposted.filter((d) => d !== date).map((d) => (
            <button key={d} className="tbtn ghost" style={{ margin: "2px 4px" }} onClick={() => setDate(d)}>{thDate(d)}</button>
          ))}
        </div>
      )}
      {undoState && (
        <div className="alertbar info" style={{ marginBottom: 14, cursor: "pointer" }} onClick={undoDelete}>
          🗑 ลบข้อมูลวันที่ {thDate(undoState.date)} แล้ว — กดข้อความนี้เพื่อเลิกทำ (ใช้ได้ไม่กี่วินาที)
        </div>
      )}

      {showDays && (
        <div className="card">
          <p className="eyebrow">
            <span>วันที่บันทึกไว้ (ในฐานข้อมูลกลาง)</span>
            <span className="plain">
              <button className="tbtn ghost" onClick={backup}>ดาวน์โหลดสำรองข้อมูล</button>{" "}
              <button className="tbtn ghost" onClick={() => fileRef.current && fileRef.current.click()}>นำเข้าจากไฟล์สำรองเก่า</button>
              <input ref={fileRef} type="file" accept=".json" style={{ display: "none" }}
                onChange={(e) => { const f = e.target.files && e.target.files[0]; if (f) restore(f); e.target.value = ""; }} />
            </span>
          </p>
          {!daysSummary ? (
            <p style={{ fontSize: 14, color: "var(--soft)", margin: 0 }}>กำลังโหลด…</p>
          ) : daysSummary.length === 0 ? (
            <p style={{ fontSize: 14, color: "var(--soft)", margin: 0 }}>ยังไม่มีวันไหนบันทึกไว้</p>
          ) : daysSummary.map((x) => (
            <div className={`dayrow${x.d === date ? " cur" : ""}`} key={x.d}>
              <button className="dayjump" onClick={() => { setDate(x.d); setShowDays(false); }}>
                {thDate(x.d)}{x.closed ? " ✓" : ""}
              </button>
              <span className="dayv">รับ {money(x.inn)}</span>
              <span className="dayv">จ่าย {money(x.outn)}</span>
              <button className="daydel" onClick={() => deleteDay(x.d)} aria-label={`ลบข้อมูล ${thDate(x.d)}`}>ลบ</button>
            </div>
          ))}
          <p className="foot" style={{ marginTop: 10 }}>
            ข้อมูลเก็บอยู่ในฐานข้อมูลกลาง (Supabase) — พนักงานทุกคนเห็นตรงกัน ต้องต่อเน็ตตอนใช้งาน
          </p>
        </div>
      )}

      {!dayLoading && closed && (
        <div className="alertbar lockbar" style={{ marginBottom: 14 }}>
          <span>🔒 วันที่ {thDate(date)} ล็อกแล้ว (นับลิ้นชักแล้ว) — แก้ไม่ได้ทั้งหน้านี้และหน้าอื่นที่ลงบัญชี{IS_NS ? "ร้านก๋วยเตี๋ยว" : "ร้านลาบ"}วันนี้</span>
          <button className="tbtn" onClick={unlockDay} disabled={lockBusy}>{lockBusy ? "กำลังปลดล็อก…" : "ปลดล็อก"}</button>
        </div>
      )}
      {dayLoading ? (
        <div className="card"><p style={{ fontSize: 13, color: "var(--soft)", margin: 0 }}>กำลังโหลดข้อมูลวันที่ {thDate(date)}…</p></div>
      ) : (
      <div className="cols" onInputCapture={() => { touchedRef.current = true; }} onChangeCapture={() => { touchedRef.current = true; }}
        onClickCapture={() => { touchedRef.current = true; }}>
        {/* ══ ซ้าย ══ */}
        <div>
          <div className="card">
            <p className="eyebrow"><span>รับเงินวันนี้</span></p>
            <fieldset className="lockfs" disabled={closed}>
            <div className="revgrid">
              {[["cash", "เงินสด"], ["transfer", "เงินโอน"], ["grab", "เงินแกร๊ป"], ["thai", "ไทยช่วยไทย"]].map(([k, l]) => (
                <div className="revcell" key={k}>
                  <label htmlFor={`r-${k}`}>{l}</label>
                  <input id={`r-${k}`} inputMode="decimal" placeholder="0"
                    readOnly={(k === "transfer" && bankAuto) || (k === "grab" && grabSplit)}
                    title={k === "transfer" && bankAuto ? "คิดจากยอดธนาคาร (การ์ดยอดโอนวันนี้)" : k === "grab" && grabSplit ? "คิดจากยอดอีเมล Grab + หลังเที่ยงคืน (ช่องข้างล่าง)" : undefined}
                    style={(k === "transfer" && bankAuto) || (k === "grab" && grabSplit) ? { background: "#F3F0E6" } : undefined}
                    value={focusKey === "rev:" + k ? rev[k] : (rev[k] === "" ? "" : dec(A(rev[k])))}
                    onFocus={() => setFocusKey("rev:" + k)}
                    onBlur={() => setFocusKey((x) => (x === "rev:" + k ? null : x))}
                    onChange={(e) => { const v = numStr(e.target.value); setRev((p) => ({ ...p, [k]: v })); dirty(); track(saveRevDB(date, k, v, grabPct)); }} />
                  {k === "transfer" && bankAuto && <div className="grabline"><span style={{ color: "var(--ok)" }}>คิดจากยอดธนาคาร</span></div>}
                  {k === "grab" && (
                    <div className="grabline">
                      <span>หัก</span>
                      <input inputMode="decimal" value={grabPct} aria-label="เปอร์เซ็นต์ค่าคอม Grab"
                        onChange={(e) => { setGrabPct(numStr(e.target.value)); dirty(); }} />
                      <span>%</span>
                      {grabGross > 0 && <span className="grabout">เข้าจริง {money(grabNet)} · คอม {money(grabComm)}</span>}
                    </div>
                  )}
                </div>
              ))}
            </div>
            </fieldset>
            {grabSplit && (() => {
              const pd = prevGrab ? prevGrab.d : addDaysStr(date, -1), nd = addDaysStr(date, 1);
              const box = (id, label, val, set, ph) => (
                <label htmlFor={id} style={{ display: "flex", alignItems: "center", gap: 8, margin: "6px 0", fontSize: 14 }}>
                  <span style={{ flex: 1 }}>{label}</span>
                  <input id={id} inputMode="decimal" placeholder={ph} style={{ width: "8em", textAlign: "right", padding: "6px 8px", fontSize: 15, border: "1px solid var(--rule)", borderRadius: 6, background: "#fff" }}
                    value={focusKey === id ? val : (val === "" ? "" : dec(A(val)))}
                    onFocus={() => setFocusKey(id)} onBlur={() => setFocusKey((x) => (x === id ? null : x))}
                    onChange={(e) => set(numStr(e.target.value))} />
                </label>);
              const warn = [];
              if (!has(day.grabEmail)) warn.push(`ยังไม่ได้กรอกยอดอีเมล Grab วันที่ ${thDate(date)}`);
              if (!has(day.grabAfter)) warn.push("ยังไม่ได้กรอก Grab หลังเที่ยงคืน (ถ้าไม่มีออเดอร์ใส่ 0)");
              if (prevGrab && !prevGrab.start && prevGrab.v === null) warn.push(`รอบ ${thDate(pd)} ยังไม่ได้กรอก Grab หลังเที่ยงคืน — ตอนนี้คิดเป็น 0`);
              return (
                <div id="grab-split" style={{ marginTop: 10, padding: "8px 10px", border: "1px solid var(--rule)", borderRadius: 8 }}>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>เงินแกร๊ป ตามรอบร้าน (16:00–ปิดร้าน) · ยอดหลังหักค่าคอม</div>
                  {box("g-email", `ยอดอีเมล Grab วันที่ ${thDate(date)} (ทั้งวัน)`, day.grabEmail, setGrabEmail, "รออีเมล")}
                  <div style={{ display: "flex", gap: 8, fontSize: 14, color: "var(--soft)", margin: "2px 0" }}>
                    <span style={{ flex: 1 }}>− หลังเที่ยงคืนของรอบ {thDate(pd)}{prevGrab && prevGrab.start ? " (ก่อนเริ่มใช้ = 0)" : ""}</span>
                    <span style={{ width: "8em", textAlign: "right" }}>{money(grabPrevAfter)}</span>
                  </div>
                  {box("g-after", `+ หลังเที่ยงคืน (00:00–ปิดร้าน ${thDate(nd)}) ดูยอด "วันนี้" ในแอป Grab ตอนปิดร้าน`, day.grabAfter, setGrabAfter, "0")}
                  <div style={{ display: "flex", gap: 8, fontSize: 14, fontWeight: 600, borderTop: "1px solid var(--rule)", paddingTop: 4 }}>
                    <span style={{ flex: 1 }}>= เงินแกร๊ปรอบนี้</span>
                    <span style={{ width: "8em", textAlign: "right" }}>{grabCalc === null ? "—" : money(grabCalc)}</span>
                  </div>
                  {warn.map((w) => <div key={w} style={{ color: "var(--red)", fontSize: 13, marginTop: 3 }}>⚠ {w}</div>)}
                  {closed && <div style={{ color: "var(--soft)", fontSize: 12, marginTop: 3 }}>ล็อกวันแล้วก็ยังกรอก 2 ช่องนี้ได้ (เงิน Grab ไม่ผ่านลิ้นชัก)</div>}
                </div>);
            })()}
            <div className="grand"><span>รวมรับ</span><span className="v">{money(totalIn)}</span></div>
          </div>

          <div className="card">
            <p className="eyebrow">
              <span>{newLayout ? "รายจ่ายวันนี้" : "ซื้อของและรายจ่ายวันนี้"}</span>
              <span className="plain">{newLayout ? money(totalOut) : `${active.length} รายการ`}</span>
            </p>

            {conflicts.length > 0 && (
              <div className="alertbar red">⚠ ตัวเลขขัดกัน {conflicts.length} รายการ — เลือกว่าเลขไหนถูกก่อน</div>
            )}
            {pending.length > 0 && (
              <div className="alertbar amber">
                ⚠ ใส่จำนวนแล้วแต่ยังไม่มียอดเงิน {pending.length} รายการ — {pending.map((p) => p.name).join(", ")}
              </div>
            )}
            {flagged > 0 && (
              <div className="alertbar red">⚠ ราคาต่างจากครั้งก่อนเกิน 10% — {flagged} รายการ</div>
            )}

            {!newLayout && <div className="toolbar">
              <button className="tbtn" onClick={resetRates} disabled={closed}>คืนราคาครั้งก่อน</button>
              <button className="tbtn ghost" onClick={clearQty} disabled={closed}>ล้างจำนวน</button>
              <SearchBox inputClassName="search" placeholder="หาของ… พิมพ์ 2-3 ตัวอักษร"
                value={q} onChange={setQ} style={{ flex: "1 1 150px" }} />
            </div>}

            {!newLayout && resetNote && <div className="alertbar info">{resetNote}</div>}

            {!newLayout && found.length > 0 && (
              <div className="qbox">
                {found.map((it) => (
                  <button className="qres" key={it.id} onClick={() => goTo(it)}>
                    <span>{it.name}</span>
                    <em>{CATS[it.cat].label} · {R(it.id).vendor}</em>
                  </button>
                ))}
              </div>
            )}

            {(newLayout ? [{ key: "shop", title: "กรอกที่ร้าน", hint: IS_NS ? "ค่าแรง ลูกชิ้น Grab" : "ค่าแรง" }] : BOXES).map((b) => (
              <div key={b.key}>
                <div className="boxhead"><b>{b.title}</b><em>{b.hint}</em></div>
                {(newLayout ? BOXES.flatMap((x) => catsIn(x.key)).filter((c) => !isWhOnlyCat(c, date)) : catsIn(b.key)).map((c) => {
                  const cnt = catCount(c), whT = c === "wage" || newLayout ? 0 : whCatTotal(c), tot = r2(catTotal(c) + whT);
                  const lock = isWhOnlyCat(c, date) || closed;
                  return (
                    <div className="cgroup" key={c}>
                      <button className="chead" onClick={() => toggle(c)} aria-expanded={isOpen(c)}>
                        <span className="ch-l">
                          <span className="chev" aria-hidden="true">{isOpen(c) ? "▾" : "▸"}</span>
                          <span className="cname">{CATS[c].label}</span>
                          <span className="ccode">{CATS[c].code}</span>
                          <span className="cmeta">{cnt > 0 ? `${cnt} รายการ` : `${inCat(c).length} รายการในหมวด`}</span>
                          {whT !== 0 && <span className="whtag">คลัง {money(whT)}</span>}
                        </span>
                        <span className={`ctot${tot ? "" : " zero"}`}>{tot ? money(tot) : "—"}</span>
                      </button>
                      {isOpen(c) && c === "wage" ? (
                        <div className="cbody">
                          <WageCardLaab date={date} employees={employees} wd={wcd} pays={wpayToday} advs={advToday} closed={closed}
                            onSaved={reloadStaff} onError={setSaveError} onEmployee={saveEmployee} onReorder={setEmployeesState} wash={IS_NS} />
                        </div>
                      ) : isOpen(c) && (
                        <div className="cbody">
                          {lock ? (
                            <>
                              <p className="enote" style={{ marginTop: 0 }}>
                                {isWhOnlyCat(c, date) ? <>ตั้งแต่ 1 ธ.ค. 2569 <b>ซื้อของกรอกที่หน้าคลังกลางที่เดียว</b> — หน้านี้ดูอย่างเดียว (ยอดจากคลังกลางขึ้นให้อัตโนมัติ)</>
                                  : <>🔒 วันนี้ล็อกแล้ว — ดูอย่างเดียว</>}
                              </p>
                              {inCat(c).filter((it) => A(R(it.id).qty) !== 0 || A(R(it.id).amt) !== 0).map(renderRow)}
                            </>
                          ) : editCat === c ? (
                            <>
                              <div className="ehead">
                                <span>แก้ชื่อของ · หน่วย · ร้านประจำ ได้เลย พิมพ์ทับได้ทันที · ลากที่จุดๆ ด้านซ้ายเพื่อจัดลำดับ</span>
                                <button className="tbtn ghost" onClick={() => setEditCat(null)}>เสร็จแล้ว</button>
                              </div>
                              {inCat(c).map(renderEdit)}
                              <p className="enote">
                                "เอาออก" = ซ่อนจากหน้ากรอก <b>ไม่ลบข้อมูลเก่า</b> — ยอดของวันที่บันทึกไปแล้วยังอยู่ครบ
                              </p>
                            </>
                          ) : inCat(c).map(renderRow)}
                          {newFor === c && !lock ? (
                            <div className="addrow">
                              <input className="a-name" placeholder="ชื่อของใหม่" value={nn}
                                onChange={(e) => setNn(e.target.value)}
                                onKeyDown={(e) => e.key === "Enter" && addItem()} />
                              <input className="a-vend" placeholder="ซื้อจากร้าน" list="vlist" value={nv}
                                onChange={(e) => setNv(e.target.value)} />
                              <input className="a-unit" placeholder="กก." value={nu} onChange={(e) => setNu(e.target.value)} />
                              <button className="addbtn" onClick={addItem}>เพิ่ม</button>
                              <button className="tbtn ghost" onClick={() => { setNewFor(null); setNn(""); setNu(""); setNv(""); }}>
                                ปิด
                              </button>
                            </div>
                          ) : (
                            <span className="linkrow">
                              {!newLayout && whInCat(c).map((w) => (
                                <span className="whrow" key={w.id}>
                                  <span>{w.title.replace(/^เบิกจากคลังกลาง\s*/, "")} <em>· จากคลังกลาง (แก้ที่หน้าคลังกลาง)</em></span>
                                  <span className="v">{money(w.codes[CATS[c].code])}</span>
                                </span>))}
                              {!lock && <button className="newlink" onClick={() => setNewFor(c)}>+ เพิ่มของใหม่ในหมวดนี้</button>}
                              {!lock && <button className="newlink" onClick={() => setEditCat(editCat === c ? null : c)}>
                                {editCat === c ? "เลิกแก้รายการ" : "แก้รายการของในหมวดนี้"}
                              </button>}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}

            {newLayout && whToday.length > 0 && (
              <div>
                <div className="boxhead"><b>จากคลังกลาง</b><em>ดูอย่างเดียว · แตะเพื่อดูรายการ</em></div>
                {whGroups(whToday).map((g) => (
                  <div className="cgroup" key={g.key}>
                    <button className="chead" onClick={() => toggleWh(g.key)} aria-expanded={!!whOpen[g.key]}>
                      <span className="ch-l">
                        <span className="chev" aria-hidden="true">{whOpen[g.key] ? "▾" : "▸"}</span>
                        <span className="cname">{g.label}</span>
                        <span className="cmeta">{g.rows.length} รายการ</span>
                      </span>
                      <span className="ctot">{money(g.sum)}</span>
                    </button>
                    {whOpen[g.key] && (
                      <div className="cbody">
                        {g.rows.map((w) => (
                          <span className="whrow" key={w.id}>
                            <span>{w.title}<em>{w.type === "wh_pay" || w.ic ? "" : w.cash ? " · จ่ายสด" : w.bank ? " · โอน" : " · กองกลาง/คลัง"}</em></span>
                            <span className="v">{money(whAmt(w))}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                {whCash !== 0 && <div className="cashline" style={{ fontSize: 13.5, color: "var(--soft)", marginTop: 8 }}><span>เงินสดออกจากลิ้นชัก (รวมในยอดจ่ายเงินสดแล้ว)</span><span className="v">{money(whCash)}</span></div>}
                <p className="foot" style={{ marginTop: 8 }}>แก้/ลบที่หน้าคลังกลาง · <a href={HOME + "wh/"}>ไปหน้าคลังกลาง</a></p>
              </div>
            )}

            <div className="grand"><span>รวมจ่าย</span><span className="v">{money(totalOut)}</span></div>
          </div>

          <div className="card">
            <p className="eyebrow">
              <span>รายงานรายเดือน</span>
              <span className="plain">
                <button className="tbtn ghost" onClick={() => openMonthly(monthOf(date))}>ค่าใช้จ่ายรายเดือน</button>{" "}
                <button className="tbtn ghost" onClick={() => openSummary(monthOf(date))}>สรุปรายเดือน</button>
              </span>
            </p>

            {showMonthly && (
              <div className="card">
                <p className="eyebrow">
                  <span>
                    <button className="tbtn ghost" onClick={() => openMonthly(shiftMonth(monthlyPeriod, -1))}>◀</button>{" "}
                    ค่าใช้จ่ายรายเดือน — {thMonth(monthlyPeriod)}{" "}
                    <button className="tbtn ghost" onClick={() => openMonthly(shiftMonth(monthlyPeriod, 1))}>▶</button>
                  </span>
                  <span className="plain"><button className="tbtn ghost" onClick={() => setShowMonthly(false)}>ปิดหน้านี้</button></span>
                </p>
                {!monthlyData ? (
                  <p style={{ fontSize: 14, color: "var(--soft)", margin: 0 }}>กำลังโหลด…</p>
                ) : (
                  <>
                    <div className="prrow prhead">
                      <span>รายการ</span><span>จำนวนเงิน</span><span>วิธีจ่าย</span><span>มีใบกำกับภาษี</span>
                    </div>
                    {MONTHLY_ACCS.map((a) => {
                      const r = monthlyData.rows[a.code] || { amount: "", method: "cash", closed: false, hasInvoice: false };
                      return (
                        <div className="prrow" key={a.code}>
                          <span className="prname">{a.label}</span>
                          <span>
                            <input className="prin" inputMode="decimal" placeholder="0" value={r.amount} disabled={r.closed}
                              onChange={(ev) => editMonthlyField(a.code, "amount", ev.target.value)} />
                          </span>
                          <span>
                            <select className="prsel" value={r.method} disabled={r.closed}
                              onChange={(ev) => editMonthlyField(a.code, "method", ev.target.value)}>
                              <option value="cash">สด</option>
                              <option value="transfer">โอน</option>
                            </select>
                          </span>
                          <span style={{ textAlign: "center" }}>
                            <input type="checkbox" checked={!!r.hasInvoice} disabled={r.closed}
                              onChange={(ev) => editMonthlyField(a.code, "hasInvoice", ev.target.checked)} />
                          </span>
                        </div>
                      );
                    })}
                    {monthlyTotals && (
                      <div className="prrow prtot">
                        <span>รวม</span><span>{money(monthlyTotals.total)}</span><span />
                      </div>
                    )}
                    {monthlyJournal && (
                      <div className="je">
                        <div className="jetitle">
                          <span className="jeno">{monthlyJournal.no}</span>
                          <span>{monthlyJournal.title} · ลงวันที่ {thDate(monthEnd(monthlyPeriod))}</span>
                        </div>
                        {monthlyJournal.lines.map((l, i) => (
                          <div className="jline" key={i}>
                            <span className="jcode">{l.code}</span>
                            <span className={`jname${l.cr ? " indent" : ""}`}>{accName(l.code)}</span>
                            <span className="jamt d">{l.dr ? money(l.dr) : ""}</span>
                            <span className="jamt c">{l.cr ? money(l.cr) : ""}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    <div style={{ marginTop: 12 }}>
                      {monthlyData && Object.values(monthlyData.rows).length && Object.values(monthlyData.rows).every((r) => r.closed) ? (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                          <span className="seal">✓ ปิดยอดเดือนนี้แล้ว</span>
                          <button className="tbtn ghost" onClick={reopenMonthly}>เปิดแก้ไข</button>
                        </span>
                      ) : (
                        <button className="btn" onClick={closeMonthly} disabled={!monthlyJournal || monthlyClosing}>
                          {monthlyClosing ? "กำลังบันทึก..." : `ปิดยอดค่าใช้จ่าย ${thMonth(monthlyPeriod)}`}
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {showSummary && (
              <div className="card">
                <p className="eyebrow">
                  <span>
                    <button className="tbtn ghost" onClick={() => openSummary(shiftMonth(summaryPeriod, -1))}>◀</button>{" "}
                    สรุปรายเดือน — {thMonth(summaryPeriod)}{" "}
                    <button className="tbtn ghost" onClick={() => openSummary(shiftMonth(summaryPeriod, 1))}>▶</button>
                  </span>
                  <span className="plain"><button className="tbtn ghost" onClick={() => setShowSummary(false)}>ปิดหน้านี้</button></span>
                </p>
                {!summaryData ? (
                  <p style={{ fontSize: 14, color: "var(--soft)", margin: 0 }}>กำลังโหลด…</p>
                ) : (
                  <>
                    <div className="prrow prhead">
                      <span>รายการ</span><span>จำนวนเงิน</span><span>% ต่อยอดขาย</span>
                    </div>
                    <div className="prrow prtot">
                      <span>ยอดขายรวม</span><span>{money(summaryData.revenue)}</span><span>100.0%</span>
                    </div>
                    <div className="prrow">
                      <span className="prname">{COST_GROUP_LABEL.food}</span>
                      <span>{money(summaryData.groups.food || 0)}</span>
                      <span>{pct(summaryData.groups.food || 0, summaryData.revenue)}</span>
                    </div>
                    <div className="prrow prtot">
                      <span>กำไรขั้นต้น (Gross Profit)</span>
                      <span>{money(summaryData.revenue - (summaryData.groups.food || 0))}</span>
                      <span>{pct(summaryData.revenue - (summaryData.groups.food || 0), summaryData.revenue)}</span>
                    </div>
                    <div className="prrow">
                      <span className="prname">{COST_GROUP_LABEL.labor}</span>
                      <span>{money(summaryData.groups.labor || 0)}</span>
                      <span>{pct(summaryData.groups.labor || 0, summaryData.revenue)}</span>
                    </div>
                    <div className="prrow prtot">
                      <span>Prime Cost (อาหาร+ค่าแรง)</span>
                      <span>{money((summaryData.groups.food || 0) + (summaryData.groups.labor || 0))}</span>
                      <span>{pct((summaryData.groups.food || 0) + (summaryData.groups.labor || 0), summaryData.revenue)}</span>
                    </div>
                    {OPEX_GROUPS.map((g) => (
                      <div className="prrow" key={g}>
                        <span className="prname">{COST_GROUP_LABEL[g]}</span>
                        <span>{money(summaryData.groups[g] || 0)}</span>
                        <span>{pct(summaryData.groups[g] || 0, summaryData.revenue)}</span>
                      </div>
                    ))}
                    <div className="prrow prtot">
                      <span>รวมค่าใช้จ่ายดำเนินงาน</span>
                      <span>{money(OPEX_GROUPS.reduce((s, g) => s + (summaryData.groups[g] || 0), 0))}</span>
                      <span>{pct(OPEX_GROUPS.reduce((s, g) => s + (summaryData.groups[g] || 0), 0), summaryData.revenue)}</span>
                    </div>
                    <div className="prrow prtot">
                      <span>กำไรจากการดำเนินงาน</span>
                      <span>{money(summaryData.revenue - COST_GROUP_ORDER.reduce((s, g) => s + (summaryData.groups[g] || 0), 0))}</span>
                      <span>{pct(summaryData.revenue - COST_GROUP_ORDER.reduce((s, g) => s + (summaryData.groups[g] || 0), 0), summaryData.revenue)}</span>
                    </div>
                    <p className="foot" style={{ marginTop: 10 }}>
                      ดึงข้อมูลสดจากสมุดบัญชีแยกประเภทใน Supabase (journal_lines) ตามวันที่จริงในเดือนนี้ — ไม่ต้องกรอกซ้ำที่ไหน
                    </p>
                  </>
                )}
              </div>
            )}
          </div>

          {!newLayout && whToday.length > 0 && (
            <div className="card">
              <p className="eyebrow"><span>จากหน้าซื้อของ / คลังกลาง</span></p>
              {whGroups(whToday).map((g) => (
                <div key={g.key}>
                  <div className="cashline" style={{ marginTop: 10, fontWeight: 600, color: "var(--soft)", fontSize: 13.5 }}>
                    <span>{g.label} · {g.rows.length} รายการ</span><span className="v">{money(g.sum)}</span>
                  </div>
                  {g.rows.map((w) => (
                    <div className="cashline" key={w.id}>
                      <span>{w.title}{w.type === "wh_pay" || w.ic ? "" : w.cash ? " · จ่ายสด" : w.bank ? " · โอน" : " · กองกลาง/คลัง"}</span>
                      <span className="v">{money(whAmt(w))}</span>
                    </div>
                  ))}
                </div>
              ))}
              {whCost !== 0 && <div className="cashsum"><span>รวมเป็นรายจ่ายวันนี้</span><span className="v">{money(whCost)}</span></div>}
              {whCash !== 0 && <div className="cashline" style={{ fontSize: 13.5, color: "var(--soft)" }}><span>เงินสดออกจากลิ้นชัก (รวมในยอดจ่ายเงินสดแล้ว)</span><span className="v">{money(whCash)}</span></div>}
              <p className="foot" style={{ marginTop: 8 }}>ดูอย่างเดียว — แก้/ลบที่หน้าคลังกลาง · <a href={HOME + "wh/"}>ไปหน้าคลังกลาง</a></p>
            </div>
          )}

          {/* นับของเหลือ (15 ธ.ค. 2569 บอสหนึ่ง "แก้เลย") — ของที่ตั้ง "นับทุกวัน" (เครื่องดื่ม) · นับก่อนกรอกเงินนับจริง (กรอกแล้ววันล็อก) */}
          <ShopCount supabase={supabase} loc={IS_NS ? "ns" : "ls"} date={date} mode="daily" locked={closed}
            title={<p className="eyebrow"><span>นับของเหลือ</span><span className="plain">นับก่อนกรอก "นับเงินได้จริง"</span></p>} />

          {/* ยอดโอนวันนี้ คิดจากยอดธนาคาร (18 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 20:59) — กรอกยอดธนาคารตอนปิดร้านครั้งเดียว */}
          <div className="card" id="bank-card">
            <p className="eyebrow"><span>ยอดโอนวันนี้ — คิดจากยอดธนาคาร</span><span className="plain">บัญชีที่ลูกค้าโอนจ่าย · ดูยอดในแอปธนาคารตอนปิดร้าน</span></p>
            <fieldset className="lockfs" disabled={closed}>
            <div className="cashgrid">
              {[["b:open", "bank-open", <>ยอดธนาคารตั้งต้น{!has(day.bankOpen) && prevBank && <em style={{ fontStyle: "normal", color: "var(--ok)" }}> · ยกมาจาก {thDate(prevBank.when)}</em>}</>, day.bankOpen, setBankOpen, prevBank ? dec(prevBank.v) : "วันแรกกรอกเอง"],
                ["b:close", "bank-close", "ยอดธนาคารตอนปิดร้าน", day.bankClose, setBankClose, "0"],
                ["b:out", "bank-out", "ถอนเงินธนาคารออก (เข้ากองกลาง/ใช้ส่วนตัว)", day.bankOut, setBankOut, "0"]].map(([fk, id, lb, val, set, ph]) => (
                <div className="revcell" key={id}>
                  <label htmlFor={id}>{lb}</label>
                  {/* 22 ธ.ค. 2569: ถอนออก ลงที่แท็บบัญชีธนาคารที่เดียว · ช่องกรอกโชว์เฉพาะวันที่เคยกรอกไว้ที่นี่ (ไว้แก้/ลบ) */}
                  {id === "bank-out" && !has(val) && focusKey !== fk ? <div className="bank-ro" style={{ minHeight: 44, display: "flex", alignItems: "center", gap: 10, fontSize: 16 }}><b style={{ fontVariantNumeric: "tabular-nums" }}>{bankMoves.out ? money(bankMoves.out) : "—"}</b>
                    <a href={siteLink("wh/?tab=bank", date)} style={{ color: "var(--ink, #1E2A24)", textDecoration: "underline", fontSize: 14 }}>ลงที่แท็บบัญชีธนาคาร</a></div> : <input id={id} inputMode="decimal" placeholder={ph}
                    value={focusKey === fk ? val : (val === "" ? "" : dec(A(val)))}
                    onFocus={() => setFocusKey(fk)}
                    onBlur={() => setFocusKey((x) => (x === fk ? null : x))}
                    onChange={(e) => { set(numStr(e.target.value)); dirty(); }} />}
                </div>
              ))}
              {bankOut !== 0 && (
                <div className="revcell">
                  <label htmlFor="bank-out-from">ถอนออกจากบัญชี</label>
                  <select id="bank-out-from" value={day.bankOutFrom} onChange={(e) => { setBankOutFrom(e.target.value); dirty(); }}
                  style={{ width: "100%", minHeight: 44, fontSize: 16, fontFamily: "inherit", borderRadius: 8, border: "1px solid var(--line, #D9D4C7)", background: "#fff", padding: "0 8px" }}>
                  {BANK_ACCS.map(([k, lb]) => <option key={k} value={k}>{lb}</option>)}
                </select>
                </div>
              )}
              {bankOut !== 0 && (
                <div className="revcell">
                  <label htmlFor="bank-out-to">เงินที่ถอนไปที่</label>
                  <select id="bank-out-to" value={day.bankOutTo} onChange={(e) => { setBankOutTo(e.target.value); dirty(); }}
                  style={{ width: "100%", minHeight: 44, fontSize: 16, fontFamily: "inherit", borderRadius: 8, border: "1px solid var(--line, #D9D4C7)", background: "#fff", padding: "0 8px" }}>
                  <option value="">เงินสด (เข้ากองกลาง)</option>
                  {pbanks.filter((b) => b.is_active || b.id === day.bankOutTo).map((b) => <option key={b.id} value={b.id}>บัญชีส่วนตัว · {b.name}</option>)}
                </select>
                </div>
              )}
              </div>
            {bankBills.length > 0 && (
              <div style={{ marginTop: 14 }} id="bank-pays">
                <p className="eyebrow"><span>โอนจ่ายจากบัญชีนี้วันนี้</span><span className="plain">ได้ส่วนลด ใส่ยอดที่โอนจริง</span></p>
                {bAdj.rows.map((b, i) => (
                  <React.Fragment key={b.key}>
                  <div className="cashline" style={{ alignItems: "center", gap: 10 }}>
                    <span role="button" className="bp-toggle" aria-expanded={!!bpOpen[b.key]} style={{ cursor: "pointer" }}
                      onClick={() => setBpOpen((o) => ({ ...o, [b.key]: !o[b.key] }))}>
                      <span style={{ color: "var(--soft)", display: "inline-block", width: 16 }}>{bpOpen[b.key] ? "▾" : "▸"}</span>{b.key}{b.n > 1 ? ` (${b.n} รายการ)` : ""}<br /><em style={{ fontStyle: "normal", color: "var(--soft)", fontSize: 13 }}>ยอดบิล {money(b.bill)}
                      {b.diff > 0 && <span style={{ color: "var(--ok)" }}> · ส่วนลด {money(b.diff)}</span>}{b.diff < 0 && <span style={{ color: "var(--red)" }}> · จ่ายเกิน {money(-b.diff)}</span>}</em></span>
                    <input className="bankpay" inputMode="decimal" placeholder={dec(b.bill)} aria-label={"โอนจริง " + b.key}
                      style={{ width: 130, minHeight: 40, fontSize: 16, textAlign: "right", borderRadius: 8, border: "1px solid var(--line, #D9D4C7)", padding: "0 8px", fontFamily: "inherit" }}
                      value={focusKey === "bp:" + i ? (day.bankPays[b.key] ?? "") : (b.has ? dec(b.paid) : "")}
                      onFocus={() => setFocusKey("bp:" + i)} onBlur={() => setFocusKey((x) => (x === "bp:" + i ? null : x))}
                      onChange={(e) => { setBankPay(b.key, numStr(e.target.value)); dirty(); }} />
                  </div>
                  {bpOpen[b.key] && (
                    <div className="bp-list" style={{ margin: "-4px 0 8px 16px", padding: "4px 10px", borderLeft: "2px solid var(--line, #D9D4C7)" }}>
                      {b.list.map((x, j) => (
                        <div key={j} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 40, fontSize: 15 }}>
                          <span style={{ flex: 1 }}>{billLabel(x.title)}</span>
                          <span style={{ fontVariantNumeric: "tabular-nums" }}>{money(x.amt)}</span>
                          <a className="bp-edit" href={siteLink(whFindPath(x), date)} style={{ minWidth: 44, minHeight: 40, display: "inline-flex", alignItems: "center", justifyContent: "flex-end", color: "var(--ink, #1E2A24)", textDecoration: "underline" }}>แก้</a>
                        </div>
                      ))}
                      <p className="foot" style={{ margin: "2px 0 4px" }}>แตะ "แก้" = เปิดหน้าคลังกลาง → รายจ่าย วันนี้ ที่รายการนั้น (ใส่ชื่อร้านที่ซื้อ / แก้ยอด ได้ที่นั่น)</p>
                    </div>
                  )}
                  </React.Fragment>
                ))}
              </div>
            )}
            <div style={{ marginTop: 14 }} id="bank-items">
              <p className="eyebrow"><span>รายการธนาคารอื่นๆ</span><span className="plain">ดอกเบี้ย · ค่าธรรมเนียม · อื่นๆ</span></p>
              {day.bankItems.map((it, i) => (
                <div key={i} className="bankitem" style={{ display: "grid", gridTemplateColumns: "minmax(150px,1.4fr) 110px 1fr 40px", gap: 8, marginBottom: 8 }}>
                  <select value={it.t} aria-label="ประเภท" onChange={(e) => { const t = e.target.value; setBankItems((xs) => xs.map((x, j) => (j === i ? { ...x, t } : x))); dirty(); }}
                    style={{ width: "100%", minHeight: 44, fontSize: 16, fontFamily: "inherit", borderRadius: 8, border: "1px solid var(--line, #D9D4C7)", background: "#fff", padding: "0 8px" }}>
                    {BANK_ITEM_TYPES.map(([k, lb]) => <option key={k} value={k}>{lb}</option>)}
                  </select>
                  <input inputMode="decimal" placeholder="0" aria-label="ยอด" value={it.amt} style={{ minHeight: 44, fontSize: 16, textAlign: "right", borderRadius: 8, border: "1px solid var(--line, #D9D4C7)", padding: "0 8px", fontFamily: "inherit" }}
                    onChange={(e) => { const amt = numStr(e.target.value); setBankItems((xs) => xs.map((x, j) => (j === i ? { ...x, amt } : x))); dirty(); }} />
                  <input placeholder="หมายเหตุ" aria-label="หมายเหตุ" value={it.note} style={{ minHeight: 44, fontSize: 16, borderRadius: 8, border: "1px solid var(--line, #D9D4C7)", padding: "0 8px", fontFamily: "inherit" }}
                    onChange={(e) => { const note = e.target.value; setBankItems((xs) => xs.map((x, j) => (j === i ? { ...x, note } : x))); dirty(); }} />
                  <button type="button" className="tbtn ghost" aria-label="ลบรายการ" onClick={() => { setBankItems((xs) => xs.filter((_, j) => j !== i)); dirty(); }}>✕</button>
                </div>
              ))}
              <button type="button" className="addbtn" id="bank-item-add" onClick={() => { setBankItems((xs) => [...xs, { t: "interest", amt: "", note: "" }]); dirty(); }}>+ เพิ่มรายการ</button>
            </div>
            </fieldset>
            {bankStart === null && <p className="foot" style={{ marginTop: 8, color: "var(--red)" }}>ยังไม่มียอดตั้งต้น — วันแรกที่ใช้ ให้กรอก "ยอดธนาคารตั้งต้น" (ยอดในบัญชีก่อนเปิดร้านวันนี้) ครั้งเดียว</p>}
            {bankGap && <p className="foot" style={{ marginTop: 8, color: "var(--red)" }}>⚠ ไม่ได้จดยอดธนาคารหลังวันที่ {thDate(bankGap)} — ยอดโอนวันนี้จะรวมของวันที่ขาดไปด้วย ถ้าไม่ใช่ ให้กรอก "ยอดธนาคารตั้งต้น" ของวันนี้เอง</p>}
            {bankTr !== null && (
              <div style={{ marginTop: 12 }}>
                <div className="cashline"><span>ยอดธนาคารตอนปิดร้าน</span><span className="v">{money(A(day.bankClose))}</span></div>
                <div className="cashline"><span>− ยอดตั้งต้น</span><span className="v">{money(bankStart)}</span></div>
                {depositIn !== 0 && <div className="cashline"><span>− ฝากเงินสดเข้าบัญชี</span><span className="v">{money(depositIn)}</span></div>}
                {bAdj.interest !== 0 && <div className="cashline"><span>− ดอกเบี้ยรับ</span><span className="v">{money(bAdj.interest)}</span></div>}
                {bAdj.other !== 0 && <div className="cashline"><span>{bAdj.other > 0 ? "− เงินเข้าอื่นๆ" : "+ เงินออกอื่นๆ"}</span><span className="v">{money(Math.abs(bAdj.other))}</span></div>}
                {bAdj.fee !== 0 && <div className="cashline"><span>+ ค่าธรรมเนียมธนาคาร</span><span className="v">{money(bAdj.fee)}</span></div>}
                {bankWdMain !== 0 && <div className="cashline"><span>+ ถอนเข้าลิ้นชัก</span><span className="v">{money(bankWdMain)}</span></div>}
                {bankOutMain !== 0 && <div className="cashline"><span>+ ถอนออก (กองกลาง/ส่วนตัว)</span><span className="v">{money(bankOutMain)}</span></div>}
                {r2(bankPaidShop + bAdj.paid + apBank) !== 0 && <div className="cashline"><span>+ โอนจ่ายค่าของจากบัญชีร้าน (ยอดโอนจริง)</span><span className="v">{money(r2(bankPaidShop + bAdj.paid + apBank))}</span></div>}
                {advBank !== 0 && <div className="cashline"><span>+ เบิกค่าแรงโอน</span><span className="v">{money(advBank)}</span></div>}
                {bankExtra.map((x, i) => <div className="cashline bankextra" key={"bx" + i}><span>{x.amt > 0 ? "+ " : "− "}{x.title}</span><span className="v">{money(Math.abs(x.amt))}</span></div>)}
                <div className="cashsum"><span>ยอดโอนวันนี้</span><span className="v">{money(bankTr)}</span></div>
                {bankAuto && closed && r2(A(rev.transfer) - bankTr) !== 0
                  ? <div className="cashres bad">⚠ ยอดโอนที่ลงบัญชีไว้ {money(A(rev.transfer))} ไม่ตรงกับที่คิดได้ {money(bankTr)} — มีรายการเข้า-ออกบัญชีเปลี่ยนหลังล็อก กด "ปลดล็อก" ระบบจะปรับให้</div>
                  : bankAuto
                  ? <p className="foot" style={{ marginTop: 6, color: "var(--ok)" }}>✓ เติมลงช่อง "เงินโอน" ให้แล้ว</p>
                  : <div className="cashres bad">⚠ ยอดติดลบ — ตรวจรายการเงินออก/ช่องอื่นๆ (ยังไม่เติมช่องเงินโอน)</div>}
              </div>
            )}
            <p className="foot" style={{ marginTop: 8 }}>ไม่ได้จดยอดธนาคาร ก็พิมพ์เงินโอนเองที่การ์ด "รับเงินวันนี้" ได้เหมือนเดิม (เว้นช่องยอดปิดร้านว่างไว้) · ส่วนลดตอนโอนจ่าย/ดอกเบี้ย ลงบัญชีรายได้อื่น/ส่วนลดรับ · ค่าธรรมเนียม/จ่ายเกิน ลงค่าใช้จ่ายเบ็ดเตล็ด · ค่าใช้จ่ายรายเดือนที่โอนจ่ายจากบัญชีนี้ ใส่รายการ "อื่นๆ" เป็นลบ · หน้าคลังกลางจ่ายโอนถือว่าจ่ายจากบัญชีนี้ ถ้าวันไหนจ่ายจากบัญชี Grab/ไทยช่วยไทย ใส่ "อื่นๆ" เป็นบวกเท่ายอดนั้น</p>
          </div>

          <div className="card">
            <p className="eyebrow"><span>ปิดร้าน — นับเงิน</span>{!closed && <span className="plain">กรอก "นับเงินได้จริง" แล้วระบบล็อกวันนี้ให้เอง</span>}</p>
            <fieldset className="lockfs" disabled={closed}>
            <div className="cashgrid">
              <div className="revcell">
                <label htmlFor="c-open">เงินสดยกมาต้นวัน{cashOpenAuto && <em style={{ fontStyle: "normal", color: "var(--ok)" }}> · ยกมาจาก {thDate(prevCash.when)}</em>}</label>
                <input id="c-open" inputMode="decimal" placeholder="0"
                  value={focusKey === "c:open" ? cashOpen : (cashOpen === "" ? "" : dec(A(cashOpen)))}
                  onFocus={() => setFocusKey("c:open")}
                  onBlur={() => setFocusKey((x) => (x === "c:open" ? null : x))}
                  onChange={(e) => { setCashOpen(numStr(e.target.value)); dirty(); }} />
              </div>
              <div className="revcell">
                <label htmlFor="c-count">นับเงินได้จริงตอนปิดร้าน</label>
                <input id="c-count" inputMode="decimal" placeholder="0"
                  value={focusKey === "c:count" ? cashCount : (cashCount === "" ? "" : dec(A(cashCount)))}
                  onFocus={() => setFocusKey("c:count")}
                  onBlur={() => { setFocusKey((x) => (x === "c:count" ? null : x)); if (countEditedRef.current || unlockedRef.current === date) { countEditedRef.current = false; unlockedRef.current = null; if (has(cashCount)) lockDay(); } }}
                  onChange={(e) => { countEditedRef.current = true; setCashCount(numStr(e.target.value)); dirty(); }} />
              </div>
              <div className="revcell">
                <label htmlFor="c-out">เอาเงินสดออก</label>
                <input id="c-out" inputMode="decimal" placeholder="0"
                  value={focusKey === "c:out" ? day.cashOut : (day.cashOut === "" ? "" : dec(A(day.cashOut)))}
                  onFocus={() => setFocusKey("c:out")}
                  onBlur={() => setFocusKey((x) => (x === "c:out" ? null : x))}
                  onChange={(e) => { setCashOut(numStr(e.target.value)); dirty(); }} />
              </div>
              <div className="revcell">
                <label htmlFor="c-outto">เอาไปไหน</label>
                <select id="c-outto" value={cashOutTo} onChange={(e) => { setCashOutTo(e.target.value); dirty(); }}
                  style={{ width: "100%", minHeight: 44, fontSize: 16, fontFamily: "inherit", borderRadius: 8, border: "1px solid var(--line, #D9D4C7)", background: "#fff", padding: "0 8px" }}>
                  <option value="pool">เข้ากองกลาง</option>
                  <option value="bank">ฝากบัญชีร้าน</option>
                </select>
              </div>
            </div>
            </fieldset>
            <p className="eyebrow" style={{ marginTop: 14 }}><span>เงินเข้า-ออกธนาคาร</span></p>
            <fieldset className="lockfs" disabled={closed}>
            <div className="cashgrid">
              <div className="revcell">
                <label htmlFor="c-grabin">Grab โอนเข้าบัญชี Grab{grabDue !== null && <em style={{ fontStyle: "normal", color: "var(--soft)" }}> · ค้างรับ {money(grabDue)}</em>}</label>
                {!has(day.grabIn) && focusKey !== "c:grabin" ? <div className="bank-ro" style={{ minHeight: 44, display: "flex", alignItems: "center", gap: 10, fontSize: 16 }}><b style={{ fontVariantNumeric: "tabular-nums" }}>{bankMoves.grab ? money(bankMoves.grab) : "—"}</b>
                    <a href={siteLink("wh/?tab=bank", date)} style={{ color: "var(--ink, #1E2A24)", textDecoration: "underline", fontSize: 14 }}>ลงที่แท็บบัญชีธนาคาร</a></div> : <input id="c-grabin" inputMode="decimal" placeholder="0"
                  value={focusKey === "c:grabin" ? day.grabIn : (day.grabIn === "" ? "" : dec(A(day.grabIn)))}
                  onFocus={() => setFocusKey("c:grabin")}
                  onBlur={() => setFocusKey((x) => (x === "c:grabin" ? null : x))}
                  onChange={(e) => { setGrabIn(numStr(e.target.value)); dirty(); }} />}
              </div>
              <div className="revcell">
                <label htmlFor="c-thaiin">ไทยช่วยไทยโอนเข้าบัญชีไทยช่วยไทย{thaiDue !== null && <em style={{ fontStyle: "normal", color: "var(--soft)" }}> · ค้างรับ {money(thaiDue)}</em>}</label>
                {!has(day.thaiIn) && focusKey !== "c:thaiin" ? <div className="bank-ro" style={{ minHeight: 44, display: "flex", alignItems: "center", gap: 10, fontSize: 16 }}><b style={{ fontVariantNumeric: "tabular-nums" }}>{bankMoves.thai ? money(bankMoves.thai) : "—"}</b>
                    <a href={siteLink("wh/?tab=bank", date)} style={{ color: "var(--ink, #1E2A24)", textDecoration: "underline", fontSize: 14 }}>ลงที่แท็บบัญชีธนาคาร</a></div> : <input id="c-thaiin" inputMode="decimal" placeholder="0"
                  value={focusKey === "c:thaiin" ? day.thaiIn : (day.thaiIn === "" ? "" : dec(A(day.thaiIn)))}
                  onFocus={() => setFocusKey("c:thaiin")}
                  onBlur={() => setFocusKey((x) => (x === "c:thaiin" ? null : x))}
                  onChange={(e) => { setThaiIn(numStr(e.target.value)); dirty(); }} />}
              </div>
              <div className="revcell">
                <label htmlFor="c-bankwd">ถอนเงินธนาคารเข้าลิ้นชัก</label>
                <input id="c-bankwd" inputMode="decimal" placeholder="0"
                  value={focusKey === "c:bankwd" ? day.bankWd : (day.bankWd === "" ? "" : dec(A(day.bankWd)))}
                  onFocus={() => setFocusKey("c:bankwd")}
                  onBlur={() => setFocusKey((x) => (x === "c:bankwd" ? null : x))}
                  onChange={(e) => { setBankWd(numStr(e.target.value)); dirty(); }} />
              </div>
              {bankWd !== 0 && (
                <div className="revcell">
                  <label htmlFor="c-bankwd-from">ถอนจากบัญชี</label>
                  <select id="c-bankwd-from" value={day.bankWdFrom} onChange={(e) => { setBankWdFrom(e.target.value); dirty(); }}
                  style={{ width: "100%", minHeight: 44, fontSize: 16, fontFamily: "inherit", borderRadius: 8, border: "1px solid var(--line, #D9D4C7)", background: "#fff", padding: "0 8px" }}>
                  {BANK_ACCS.map(([k, lb]) => <option key={k} value={k}>{lb}</option>)}
                </select>
                </div>
              )}
            </div>
            </fieldset>
            <div style={{ marginTop: 12 }}>
              <div className="cashline"><span>เงินสดยกมา</span><span className="v">{money(A(cashOpen))}</span></div>
              <div className="cashline"><span>+ ขายเงินสดวันนี้</span><span className="v">{money(A(rev.cash))}</span></div>
              {bankWd !== 0 && <div className="cashline"><span>+ ถอนจากธนาคาร</span><span className="v">{money(bankWd)}</span></div>}
              <div className="cashline"><span>− จ่ายเงินสดวันนี้</span><span className="v">{money(cashPaid)}</span></div>
              {(wageDef > 0 || wagePayout > 0) && (
                <div className="cashline" style={{ fontSize: 13.5, color: "var(--soft)" }}>
                  <span>&nbsp;&nbsp;(ค่าแรงจ่ายสด {money(wagePaidNow)}{wagePayout > 0 ? ` + จ่ายที่ฝาก ${money(wagePayout)}` : ""}{wageDef > 0 ? ` · ฝากไว้ ${money(wageDef)} ไม่หักลิ้นชัก` : ""})</span>
                  <span className="v">{money(r2(wagePaidNow + wagePayout))}</span>
                </div>
              )}
              {apCash > 0 && (
                <div className="cashline" style={{ fontSize: 13.5, color: "var(--soft)" }}>
                  <span>&nbsp;&nbsp;(รวมจ่ายเจ้าหนี้เงินสด {apToday.filter((p) => p.payment_method === "cash").map((p) => p.vendor_name).join(", ")})</span>
                  <span className="v">{money(apCash)}</span>
                </div>
              )}
              {cashOut !== 0 && <div className="cashline"><span>− เอาเงินสดออก ({cashOutTo === "bank" ? "ฝากบัญชีร้าน" : "เข้ากองกลาง"})</span><span className="v">{money(cashOut)}</span></div>}
              <div className="cashsum"><span>ควรมีในลิ้นชัก</span><span className="v">{money(cashShould)}</span></div>
            </div>
            {cashDiff !== null && (
              <div className={`cashres ${Math.abs(cashDiff) < 0.005 ? "ok" : "bad"}`}>
                {Math.abs(cashDiff) < 0.005
                  ? "✓ ตรงกัน"
                  : cashDiff < 0
                    ? `⚠ เงินขาด ${money(Math.abs(cashDiff))} บาท`
                    : `⚠ เงินเกิน ${money(cashDiff)} บาท`}
              </div>
            )}
          </div>
        </div>

        {/* ══ ขวา ══ */}
        <div>
          <div className="metrics">
            <div className="metric"><span className="k">ต้นทุนอาหาร<em>เนื้อ ผัก ของตลาด</em></span>
              <span className="n">{money(food)}<span>{pct(food, totalIn)}</span></span></div>
            <div className="metric"><span className="k">ต้นทุนเครื่องดื่ม/น้ำแข็ง</span>
              <span className="n">{money(bevT)}<span>{pct(bevT, totalIn)}</span></span></div>
            <div className="metric"><span className="k">ค่าแรง<em>รวมค่าข้าวพนักงาน</em></span>
              <span className="n">{money(labor)}<span>{pct(labor, totalIn)}</span></span></div>
            <div className="metric prime"><span className="k">Prime Cost<em>ควรต่ำกว่า 65%</em></span>
              <span className={`n ${totalIn > 0 && prime / totalIn <= 0.65 ? "good" : totalIn > 0 ? "warn" : ""}`}>
                {money(prime)}<span>{pct(prime, totalIn)}</span></span></div>
            <div className="metric"><span className="k">ค่าดำเนินงาน<em>บรรจุภัณฑ์ ของใช้ น้ำมัน แก๊ส</em></span>
              <span className="n">{money(ops)}<span>{pct(ops, totalIn)}</span></span></div>
            <div className="metric"><span className="k">ค่าคอม Grab<em>{grabPct}%</em></span>
              <span className="n">{money(grabComm)}<span>{pct(grabComm, totalIn)}</span></span></div>
            {!IS_NS && <div className="metric sub"><span className="k">รับจากร้านก๋วยเตี๋ยววันนี้<em>ยังไม่จ่าย</em></span>
              <span className="n">{money(nsTotal)}</span></div>}
            <div className="metric big"><span className="k">กำไรวันนี้<em>ยังไม่หักค่าเช่า ไฟ น้ำ</em></span>
              <span className="n">{profit < 0 ? "−" : ""}{money(Math.abs(profit))}</span></div>
            <div className="metric big" style={{ borderTop: "1px solid #3C4A43" }}>
              <span className="k">เงินสดควรมีในลิ้นชัก</span>
              <span className="n">{cashShould < 0 ? "−" : ""}{money(Math.abs(cashShould))}</span></div>
          </div>

          <div className={`poststat ${postState.st}`}>
            {postState.st === "err" ? (
              <>⚠ ลงบัญชีไม่สำเร็จ: {postState.err} <button className="tbtn ghost" onClick={retryPost}>ลองอีกครั้ง</button></>
            ) : postState.st === "wait" || postState.st === "saving" ? (
              <>กำลังลงบัญชี…</>
            ) : postState.st === "ok" ? (
              <>✓ ลงบัญชีแล้ว{postState.at ? ` ${String(postState.at.getHours()).padStart(2, "0")}:${String(postState.at.getMinutes()).padStart(2, "0")}` : ""} · {journals.length} ใบสำคัญ</>
            ) : journals.length === 0 ? (
              <>ยังไม่มีรายการ — ใส่ยอดแล้วระบบลงบัญชีให้เอง</>
            ) : (
              <>ระบบลงบัญชีให้อัตโนมัติเมื่อแก้ข้อมูล</>
            )}
            <button className="tbtn ghost" style={{ marginLeft: "auto" }} onClick={() => setShowCopy((v) => !v)}>
              {showCopy ? "ซ่อนสรุป" : "สรุปส่งนักบัญชี"}</button>
          </div>

          {showCopy && (
            <div className="savebox">
              <h4>สรุป {thDate(date)} — {active.length} รายการ · {journals.length} ใบสำคัญ</h4>
              <p className="ok2">คัดลอกด้านล่างไว้ส่งนักบัญชี หรือเก็บใน Excel ก็ได้</p>
              <textarea ref={taRef} readOnly value={summary} onFocus={(e) => e.target.select()} />
              <div className="row2">
                <button onClick={doCopy}>{copied ? "✓ คัดลอกแล้ว" : "คัดลอกข้อมูล"}</button>
                <button className="ghost" onClick={() => setShowCopy(false)}>ปิด</button>
              </div>
            </div>
          )}

          <div className="ledger">
            <div className="lhead">
              <h2>สมุดรายวันทั่วไป</h2>
              <span className="lnote">{active.length} รายการ → {journals.reduce((s, j) => s + j.lines.length, 0)} บรรทัดบัญชี</span>
            </div>
            {journals.length === 0 ? (
              <p style={{ padding: "26px 4px", textAlign: "center", color: "var(--soft)", fontSize: 13 }}>
                ใส่ยอดรับและจำนวนที่ซื้อ แล้วรายการบัญชีจะขึ้นตรงนี้
              </p>
            ) : (
              <>
                <div className="colhead"><span>รหัส</span><span>ชื่อบัญชี</span>
                  <span className="r">เดบิต</span><span className="r">เครดิต</span></div>
                {journals.map((j) => (
                  <div className="je" key={j.no}>
                    <div className="jetitle"><span className="jeno">{j.no}</span><span>{j.title}</span></div>
                    {j.lines.map((l, i) => (
                      <div className="jline" key={i}>
                        <span className="jcode">{l.code}</span>
                        <span className={`jname${l.cr ? " indent" : ""}`}>{accName(l.code)}</span>
                        <span className="jamt d">{l.dr ? money(l.dr) : ""}</span>
                        <span className="jamt c">{l.cr ? money(l.cr) : ""}</span>
                      </div>
                    ))}
                  </div>
                ))}
                <div className="balbar"><span className="lab">รวมทั้งสิ้น</span>
                  <span className="jamt d" style={{ fontWeight: 600 }}>{money(sumDr)}</span>
                  <span className="jamt c" style={{ fontWeight: 600 }}>{money(sumCr)}</span></div>
                <div className={`seal${balanced ? "" : " bad"}`}>
                  {balanced ? "✓ เดบิต = เครดิต สมดุล" : `✗ ไม่สมดุล ต่าง ${money(Math.abs(sumDr - sumCr))}`}</div>
              </>
            )}
            <p className="foot">
              <b>ช่องสีเข้ม</b> = ตัวเลขที่พิมพ์เอง ระบบไม่แตะ · <b>ช่องสีจาง</b> = ระบบคำนวณให้<br />
              ใส่ยอดรวมก่อนได้ พอใส่จำนวนทีหลัง ระบบจะหาราคาต่อหน่วยให้เอง ไม่ทับยอดที่พิมพ์<br />
              {!IS_NS && <>ของจากร้านก๋วยเตี๋ยวลงตามหมวดจริง (เนื้อ→5010 ถุง→6210) เข้าเจ้าหนี้ 2100{SFX} เคลียร์สิ้นเดือน<br /></>}
              ราคา "ครั้งก่อน" ดึงจากวันที่บันทึกไว้จริง ยิ่งใช้ยิ่งแม่น
            </p>
          </div>
        </div>
      </div>
      )}
      </React.Fragment>
      )}
      {view === "dashboard" && <Dashboard />}
      {view === "payables" && <Payables />}
      <p className="userchip" style={{ marginTop: 24 }}>ผู้ใช้: {userEmail} · <button className="navb" style={{ minHeight: 32, padding: "2px 9px" }} onClick={() => supabase.auth.signOut()}>ออกจากระบบ</button></p>
    </div>
    </>
  );
}
