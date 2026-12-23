// แถบเมนูกิจการ ใช้ร่วมทุกหน้า (คลังกลาง · ร้านลาบ · FT · ลูกชิ้นปิ้ง) — บอสหนึ่งตกลง 13 พ.ย. 2569 01:40 (เรียงคลังกลางก่อน · แบบ ข วันที่ตามไปด้วย)
// 13 พ.ย. 11:46 บอสวาดให้ดู → แท็บแบบแฟ้มเอกสาร (1ข: มีแค่เส้นใต้แท็บ เนื้อหาเต็มจอ · 2ก: สำรองข้อมูลเป็นลิงก์เล็กด้านขวา)
// ใช้: <SiteNav current="wh|ls|ft|gbs|gbk|ns|home" date="YYYY-MM-DD" pageBg="#FBFAF6" />  · pageBg = สีพื้นส่วนที่อยู่ใต้แถบ (แท็บที่เปิดจะกลืนกับพื้นนี้)
// หน้าที่รับวันที่: initialDate() อ่าน ?d= จากลิงก์ · FT: ft-build/build.sh คัดไฟล์นี้ไปไว้ที่ src/site-nav.jsx ตอน build
import React, { useEffect, useLayoutEffect } from "react";
import { setPageZoomKey } from "./page-zoom.js";   // จีบสองนิ้วย่อทั้งหน้า (22 ธ.ค. 2569)

const TABS = [
  ["wh", "คลังกลาง", "wh/"],
  ["ls", "ร้านลาบ", ""],
  ["ft", "โรงลูกชิ้น", "ft/"],
  ["gbs", "ซัน", "gb/?ent=GBS"],
  ["gbk", "เกด", "gb/?ent=GBK"],
  ["ns", "ก๋วยเตี๋ยว", "ns/"],   // 13 พ.ย. 2569 หน้าร้านก๋วยเตี๋ยว (ใช้หน้าร้านลาบเป็นแม่แบบ)
  ["home", "บ้าน", "wh/?view=home"],   // 30 พ.ย. 2569 รายจ่ายบ้าน (หน้าเดียวกับคลังกลาง ?view=home · ไม่ลงบัญชี)
];
const BACKUP = "backup/";   // 21 ธ.ค. 2569 บอสหนึ่ง: ลิงก์สำรองข้อมูลย้ายไปล่างสุดของหน้าคลังกลางที่เดียว (สำรองทุกกิจการอยู่แล้ว) — แถบนี้ไม่มีแล้ว
const LINE = "#B3AC9C", TAB_BG = "#E9E4D6", INK = "#1E2A24", SOFT = "#56665D", SLANT = 14;
const SHAPE = `polygon(${SLANT}px 0, 100% 0, 100% 100%, 0 100%)`;   // ขอบซ้ายเฉียงแบบแฟ้ม ขอบขวาตรง
const okDate = (d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d));

// โฟลเดอร์หลักของเว็บ เช่น /laab-daily/
function siteBase() {
  const p = window.location.pathname, i = p.indexOf("/laab-daily/");
  return i >= 0 ? p.slice(0, i + 12) : "/";
}
export const backupLink = () => siteBase() + BACKUP;
export function siteLink(path, date) {
  if (!okDate(date) || path.startsWith("backup")) return siteBase() + path;
  return siteBase() + path + (path.includes("?") ? "&" : "?") + "d=" + date;
}
// วันที่ที่ส่งมากับลิงก์ (?d=) ถ้าไม่มี/ผิด ใช้ค่าที่ให้มา (ปกติ = วันนี้)
export function initialDate(fallback) {
  try { const d = new URLSearchParams(window.location.search).get("d"); return okDate(d) ? d : fallback; } catch { return fallback; }
}
export function initialParam(name, allowed, fallback) {
  try { const v = new URLSearchParams(window.location.search).get(name); return allowed.includes(v) ? v : fallback; } catch { return fallback; }
}

// โลโก้ลูกชิ้นตราดาวเทียม หน้าชื่อแท็บโรงลูกชิ้น (23 ธ.ค. 2569 บอสหนึ่ง "แก้เลย": ย้ายจากหัวหน้าโรงลูกชิ้น) · รูป lucide "satellite"
const FtLogo = () => (
  <span aria-hidden="true" data-logo="ft" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", flex: "0 0 auto", width: 22, height: 22,
    marginRight: 5, borderRadius: 6, background: "#A8383B", color: "#fff" }}>
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m13.5 6.5-3.148-3.148a1.205 1.205 0 0 0-1.704 0L6.352 5.648a1.205 1.205 0 0 0 0 1.704L9.5 10.5" /><path d="M16.5 7.5 19 5" />
      <path d="m17.5 10.5 3.148 3.148a1.205 1.205 0 0 1 0 1.704l-2.296 2.296a1.205 1.205 0 0 1-1.704 0L13.5 14.5" /><path d="M9 21a6 6 0 0 0-6-6" />
      <path d="M9.352 10.648a1.205 1.205 0 0 0 0 1.704l2.296 2.296a1.205 1.205 0 0 0 1.704 0l4.296-4.296a1.205 1.205 0 0 0 0-1.704l-2.296-2.296a1.205 1.205 0 0 0-1.704 0z" />
    </svg>
  </span>
);

// ช่องว่างซ้าย/ขวาของแถบ มีเส้นล่าง (เส้นใต้แท็บต่อกันตลอดแถว)
const Filler = ({ grow, children }) => (
  <span style={{ flex: grow ? "1 0 auto" : children ? "0 0 auto" : "0 0 10px", alignSelf: "stretch", display: "flex", alignItems: "center",
    justifyContent: "flex-start", paddingRight: children ? 6 : 0,
    borderBottom: "1px solid " + LINE, boxSizing: "border-box" }}>{children}</span>
);

// วันที่ ‹ › ไม่มีกรอบ สำหรับวางปลายแถวแท็บ (21 ธ.ค. 2569 บอสหนึ่ง "แก้เลย": หน้าซัน/เกด และร้านลาบ/ก๋วยเตี๋ยว เหมือนคลังกลาง)
export function NavDate({ date, onShift, onPick }) {
  const b = { background: "none", border: 0, color: INK, fontSize: 22, padding: "0 8px", minHeight: 44, cursor: "pointer", fontFamily: "var(--font, inherit)" };
  return (
    <span style={{ display: "inline-flex", alignItems: "center", margin: "0 0 2px 2px" }}>
      <button type="button" style={b} onClick={() => onShift(-1)} aria-label="วันก่อนหน้า">‹</button>
      <input type="date" value={date} onChange={(e) => e.target.value && onPick(e.target.value)}
        style={{ border: 0, background: "none", minHeight: 44, padding: "6px 2px", fontSize: 16, fontWeight: 600, color: INK,
          maxWidth: "8.8em", textAlign: "center", fontFamily: "var(--font, inherit)", width: "auto" }} />
      <button type="button" style={b} onClick={() => onShift(1)} aria-label="วันถัดไป">›</button>
    </span>);
}

// right = ของที่วางหน้าสุดของแถว (ชื่อเดิม right — 21 ธ.ค. 19:31 ย้ายไปซ้ายบน: วันที่ ‹ › ไม่มีกรอบ) · มี right → แท็บแคบลงเล็กน้อยให้พอดี iPad
// page = ชื่อเมนูในหน้า (จำขนาดย่อแยกต่อเมนู)
export default function SiteNav({ current, date, pageBg = "#FBFAF6", right = null, page = "" }) {
  useLayoutEffect(() => { setPageZoomKey(current + ":" + page); }, [current, page]);
  // เก็บวันที่ (และ ent ของลูกชิ้นปิ้ง) ไว้ในที่อยู่เว็บ → รีเฟรชแล้วอยู่วันเดิม
  useEffect(() => {
    if (!okDate(date)) return;
    try {
      const u = new URL(window.location.href);
      u.searchParams.set("d", date);
      if (current === "gbs" || current === "gbk") u.searchParams.set("ent", current.toUpperCase());
      window.history.replaceState(window.history.state, "", u.toString());
    } catch { /* ไม่เป็นไร */ }
  }, [date, current]);
  return (
    <nav aria-label="กิจการ" style={{ display: "flex", alignItems: "flex-end", overflowX: "auto", overflowY: "hidden", scrollbarWidth: "none",
      WebkitOverflowScrolling: "touch", padding: "10px 0 0", margin: 0, background: pageBg, fontFamily: "inherit", position: "relative", zIndex: 5 }}>
      {/* 21 ธ.ค. 2569 19:31 บอสหนึ่ง "แก้เลย": วันที่ย้ายไปหน้าสุดของแถว (ซ้ายบน) — มือถือแถวแท็บล้นจอ วันที่ท้ายแถวตกขอบขวาจนมองไม่เห็น */}
      <Filler>{right}</Filler>
      {TABS.map(([k, name, path], i) => {
        const on = k === current;
        return (
          <a key={k} href={siteLink(path, date)} aria-current={on ? "page" : undefined}
            style={{ position: "relative", flex: "0 0 auto", display: "inline-flex", alignItems: "center", boxSizing: "border-box",
              minHeight: on ? 48 : 44, padding: right ? `0 11px 0 ${SLANT + (k === "ft" ? 4 : 10)}px` : `0 20px 0 ${SLANT + 12}px`, marginLeft: i ? -(SLANT - 4) : 0, zIndex: on ? 3 : 1,
              fontSize: 16, lineHeight: 1.2, whiteSpace: "nowrap", textDecoration: "none", color: on ? INK : SOFT, fontWeight: on ? 700 : 500 }}>
            {/* ชั้นนอก = สีเส้นขอบ · ชั้นใน = สีแท็บ หดเข้า 1px · แท็บที่เปิดไม่มีเส้นล่าง → กลืนเป็นผืนเดียวกับหน้า */}
            <span aria-hidden="true" style={{ position: "absolute", inset: 0, background: LINE, clipPath: SHAPE, zIndex: -1 }} />
            <span aria-hidden="true" style={{ position: "absolute", top: 1, right: 1, left: 1, bottom: on ? 0 : 1,
              background: on ? pageBg : TAB_BG, clipPath: SHAPE, zIndex: -1 }} />
            {k === "ft" && <FtLogo />}
            {name}
          </a>
        );
      })}
      <Filler grow />
    </nav>
  );
}
