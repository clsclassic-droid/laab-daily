/* ปุ่มบันทึกเช็คชื่อบอกสถานะ (25 ธ.ค. 2569 บอสหนึ่ง "แก้เลย") — ใช้ร่วมกัน: ร้านลาบ ก๋วยเตี๋ยว โรงลูกชิ้น ซัน เกด
   ยังไม่เคยบันทึก → ปุ่มเดิม + "ยังไม่ได้บันทึกวันนี้" · บันทึกแล้ว → เขียว กดไม่ได้ + วันเวลา · แก้แล้วยังไม่บันทึก → ส้ม
   สถานะดูจากข้อมูลที่บันทึกจริงในฐานข้อมูล เทียบกับที่อยู่บนหน้าจอ (แก้กลับเป็นเลขเดิม = เขียวเหมือนเดิม) */
import React from "react";
const N = (v) => Math.round((Number(String(v ?? "").replace(/,/g, "")) || 0) * 100) / 100;
const MS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
/* ลายเซ็นของการ์ดทั้งใบ — เหมือนกัน = ไม่มีอะไรเปลี่ยน · wash = คนล้างถ้วย (ก๋วยเตี๋ยว) */
export function wageSig(draft, wash = "") {
  const rows = Object.keys(draft || {}).sort().map((id) => { const d = draft[id];
    if (!d.on) return N(d.p) ? [id, 0, N(d.p), d.pool || ""] : null;
    return [id, 1, N(d.w), N(d.x), N(d.h), String(d.p).trim() === "" ? "" : N(d.p), String(d.note || "").trim(), d.pool || ""]; }).filter(Boolean);
  return JSON.stringify([rows, wash]);
}
export const wageAny = (draft) => Object.values(draft || {}).some((d) => d.on || N(d.p) > 0);
/* เวลาไทยของการบันทึกล่าสุด เช่น 20 ธ.ค. 01:17 */
export function wageSavedAt(att, extra = []) {
  const ts = [...(att || []).map((a) => a.updated_at), ...extra.map((x) => x.created_at)].map((x) => Date.parse(x)).filter(Number.isFinite);
  if (!ts.length) return "";
  const d = new Date(Math.max(...ts) + 7 * 36e5), p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCDate()} ${MS[d.getUTCMonth()]} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
export default function WageSave({ saved, changed, any, at, busy, locked, onSave, className }) {
  const st = !saved ? "new" : changed ? "edit" : "done";
  const look = st === "done" ? { background: "#dcfce7", color: "#15803d", border: "1px solid #15803d", opacity: 1, cursor: "default" }
    : st === "edit" ? { background: "#c2410c", color: "#fff", border: "1px solid #c2410c" } : {};
  const text = busy ? "กำลังบันทึก…" : st === "done" ? `✓ บันทึกแล้ว${at ? " " + at : ""}` : st === "edit" ? "มีการแก้ ยังไม่ได้บันทึก — กดบันทึก" : "บันทึกเช็คชื่อ";
  return (
    <div className="wage-save" data-state={st}>
      {st === "new" && !busy && <p style={{ margin: "4px 2px 6px", fontSize: 15, fontWeight: 600, color: "#b91c1c" }}>ยังไม่ได้บันทึกวันนี้{any ? "" : " — ติ๊กคนที่มาก่อน"}</p>}
      {!(locked && st !== "done") && <button type="button" className={className} style={look} disabled={busy || locked || st === "done" || (st === "new" && !any)} onClick={onSave}>{text}</button>}
    </div>
  );
}
