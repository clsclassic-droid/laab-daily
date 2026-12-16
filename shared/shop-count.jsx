// นับของเหลือที่ร้านลาบ/ร้านก๋วยเตี๋ยว (15 ธ.ค. 2569 บอสหนึ่ง เลือก ข "แก้เลย") — ใช้ร่วม 2 ที่:
//   · หน้าร้านลาบ/ก๋วยเตี๋ยว: การ์ด "นับของเหลือ" (mode daily = ของที่ตั้ง "นับทุกวัน")
//   · หน้าคลังกลาง สต๊อก ปุ่มร้านลาบ/ก๋วยเตี๋ยว: การ์ด "นับสิ้นเดือน" (mode monthly)
// ข้อมูล: shop_count_rows(loc, date) · บันทึก shop_count_save(loc, date, rows) → ลงใบ SC-YYMMDD ปรับต้นทุนตามของคงเหลือ (sql/39)
// ยกมา (นับครั้งก่อน) + รับเข้า (ย้าย/ซื้อ/เอาจากร้านอื่น หลังนับครั้งก่อน) = ควรเหลือ → ใส่ยอดนับ → ใช้/ขายไป = ควรเหลือ − นับได้
import React, { useCallback, useEffect, useMemo, useState } from "react";

const CSS = `.shc table{width:100%;border-collapse:collapse;font-size:14px}
.shc th{font-weight:600;font-size:12.5px;color:var(--soft,#666);text-align:right;padding:4px 4px;white-space:nowrap}
.shc th:first-child,.shc td:first-child{text-align:left}
.shc td{padding:5px 4px;text-align:right;border-top:1px solid var(--line,#eee);vertical-align:middle}
.shc td.nm{white-space:normal;line-height:1.25}
.shc .cat td{border-top:0;padding-top:10px;font-weight:600;font-size:12.5px;color:var(--soft,#666);text-align:left}
.shc input.cnt{width:4.6em;text-align:right;font-size:16px;padding:6px 6px;box-sizing:border-box}
.shc .dim{color:var(--muted,#999)} .shc .neg{color:#c0392b;font-weight:600} .shc .chg{background:var(--warn,#fff6d6)}
.shc .tools{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:6px 0}
.shc .tools label{display:flex;gap:6px;align-items:center;font-size:13.5px}
.shc .sum{display:flex;justify-content:space-between;margin-top:8px;font-size:14px}
.shc .msg{font-size:13.5px;margin:6px 0}`;
if (typeof document !== "undefined" && !document.getElementById("shc-css")) {
  const st = document.createElement("style"); st.id = "shc-css"; st.textContent = CSS; document.head.appendChild(st);
}

const A = (v) => { const n = parseFloat(String(v ?? "").replace(/,/g, "")); return isFinite(n) ? n : 0; };
const r3 = (n) => Math.round(n * 1000) / 1000;
const f = (n, d = 0) => (n == null ? "" : Number(n).toLocaleString("th-TH", { minimumFractionDigits: d, maximumFractionDigits: d || 3 }));
const dShort = (d) => { const m = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."]; return d ? `${+d.slice(8)} ${m[+d.slice(5, 7) - 1]}` : ""; };
const errText = (e) => String(e?.message || e?.details || e || "").replace(/^.*?ERROR:\s*/, "").trim() || "บันทึกไม่สำเร็จ";

/* ดึง shop_count_rows ทีละ 1,000 แถวจนหมด */
async function fetchRows(supabase, loc, date) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.rpc("shop_count_rows", { p_loc: loc, p_date: date }).order("name").range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if ((data || []).length < 1000) break;
  }
  return out;
}

/* ดึงตารางทีละ 1,000 แถวจนหมด (mk = () => query ใหม่ทุกรอบ) */
async function fetchAll(mk) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await mk().range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if ((data || []).length < 1000) break;
  }
  return out;
}

/* แก้ยอดนับวันนี้ → ใบ SC ของ "วันนับถัดไป" ของสินค้านั้นเปลี่ยนตาม (ยกมาเปลี่ยน)
   คืนวันที่ล็อกแล้วที่จะเปลี่ยน [{date, names[]}] (16 ธ.ค. 2569 บอสหนึ่ง เลือก 2 "แก้เลย": เตือนก่อนบันทึก) */
export async function lockedAffected(supabase, loc, date, items) {
  if (!items.length) return [];
  const ids = items.map((r) => r.item_id), nm = Object.fromEntries(items.map((r) => [r.item_id, r.name]));
  const later = await fetchAll(() => supabase.from("shop_counts").select("item_id,count_date")
    .eq("location", loc).gt("count_date", date).in("item_id", ids).order("count_date").order("item_id"));
  const next = {};
  for (const c of later) if (!next[c.item_id] || c.count_date < next[c.item_id]) next[c.item_id] = c.count_date;
  const days = [...new Set(Object.values(next))];
  if (!days.length) return [];
  const ent = loc === "ns" ? "NS" : "LS";
  const lk = await fetchAll(() => supabase.from("cash_counts").select("count_date,is_locked")
    .eq("entity", ent).in("count_date", days).order("count_date"));
  const locked = new Set(lk.filter((c) => c.is_locked).map((c) => c.count_date));
  return days.filter((d) => locked.has(d)).sort()
    .map((d) => ({ date: d, names: ids.filter((i) => next[i] === d).map((i) => nm[i]) }));
}

export default function ShopCount({ supabase, loc, date, mode = "daily", locked = false, title, onSaved, className = "card" }) {
  const [rows, setRows] = useState(null), [draft, setDraft] = useState({}), [err, setErr] = useState(""), [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false), [all, setAll] = useState(false);
  const load = useCallback(async () => {
    setErr("");
    try { const r = await fetchRows(supabase, loc, date); setRows(r); setDraft({}); }
    catch (e) { setErr(errText(e)); setRows([]); }
  }, [supabase, loc, date]);
  useEffect(() => { setRows(null); setMsg(""); load(); }, [load]);

  const list = useMemo(() => (rows || [])
    .filter((r) => (r.mode === mode && (all || r.seen)) || (r.qty != null && r.mode === mode) || (r.qty != null && r.mode === "none" && mode === "daily"))
    .sort((a, b) => String(a.category || "").localeCompare(String(b.category || ""), "th") || String(a.name).localeCompare(String(b.name), "th")),
  [rows, mode, all]);
  const hidden = (rows || []).filter((r) => r.mode === mode && !r.seen && r.qty == null).length;
  const val = (r) => (r.item_id in draft ? draft[r.item_id] : r.qty == null ? "" : String(r.qty));
  const changed = list.filter((r) => r.item_id in draft && (draft[r.item_id] === "" ? r.qty != null : r.qty == null || A(draft[r.item_id]) !== A(r.qty)));
  const counted = list.filter((r) => val(r) !== "");
  const value = counted.reduce((s, r) => s + A(val(r)) * A(r.unit_cost), 0);

  const save = async () => {
    setBusy(true); setErr(""); setMsg("");
    try {
      const p = changed.map((r) => ({ item_id: r.item_id, qty: draft[r.item_id] === "" ? null : A(draft[r.item_id]) }));
      const hit = await lockedAffected(supabase, loc, date, changed);
      if (hit.length && !window.confirm("แก้ยอดนับนี้แล้ว วันที่ล็อกแล้วต่อไปนี้จะเปลี่ยนตาม (ยกมา/ใช้ไป ต้นทุน กำไร):\n\n"
        + hit.map((h) => `• ${dShort(h.date)} — ${h.names.join(", ")}`).join("\n") + "\n\nบันทึกต่อไหม?")) {
        setMsg("ยังไม่ได้บันทึก"); setBusy(false); return;
      }
      const { error } = await supabase.rpc("shop_count_save", { p_loc: loc, p_date: date, p_rows: p });
      if (error) throw error;
      setMsg(`บันทึกยอดนับ ${p.length} รายการแล้ว`); await load(); onSaved && onSaved();
    } catch (e) { setErr(errText(e)); }
    setBusy(false);
  };

  let lastCat = null;
  return (
    <div className={"shc " + className}>
      {title}
      {rows == null ? <p className="msg dim">กำลังโหลด…</p> : <>
        {locked && <p className="msg dim">🔒 วันนี้ล็อกแล้ว — ปลดล็อกก่อนถึงจะแก้ยอดนับได้</p>}
        {list.length === 0 ? <p className="msg dim">ยังไม่มีของที่ตั้ง "{mode === "daily" ? "นับทุกวัน" : "นับสิ้นเดือน"}" ที่ร้านนี้ (ตั้งที่หน้าคลังกลาง เมนูสินค้า)</p> :
          <table><thead><tr><th>รายการ</th><th>ยกมา</th><th>รับเข้า</th><th>ควรเหลือ</th><th>นับได้</th><th>{mode === "daily" ? "ขาย/ใช้ไป" : "ใช้ไป"}</th></tr></thead>
            <tbody>{list.map((r) => {
              const exp = r3(A(r.prev_qty) + A(r.recv)), v = val(r), used = v === "" ? null : r3(exp - A(v));
              const head = r.category !== lastCat ? (lastCat = r.category, <tr className="cat" key={"c" + r.item_id}><td colSpan={6}>{r.category || "อื่นๆ"}</td></tr>) : null;
              return <React.Fragment key={r.item_id}>{head}
                <tr className={r.item_id in draft ? "chg" : ""}>
                  <td className="nm">{r.name} <span className="dim">({r.unit})</span></td>
                  <td>{r.prev_date ? <>{f(r.prev_qty)}<div className="dim" style={{ fontSize: 11.5 }}>{dShort(r.prev_date)}</div></> : <span className="dim">—</span>}</td>
                  <td>{A(r.recv) ? f(r.recv) : <span className="dim">0</span>}</td>
                  <td>{r.prev_date ? f(exp) : <span className="dim">{f(exp)}</span>}</td>
                  <td><input className="cnt" inputMode="decimal" disabled={locked || busy} placeholder="—" aria-label={"นับได้ " + r.name}
                    value={v} onChange={(e) => { const x = e.target.value.replace(/[^0-9.]/g, ""); setDraft((d) => ({ ...d, [r.item_id]: x })); }} /></td>
                  <td>{used == null ? "" : !r.prev_date ? <span className="dim">ตั้งต้น</span> : <span className={used < 0 ? "neg" : ""}>{f(used)}</span>}</td>
                </tr></React.Fragment>;
            })}</tbody></table>}
        <div className="tools">
          {hidden > 0 || all ? <label><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> แสดงของที่ร้านนี้ยังไม่เคยมี ({hidden})</label> : null}
          {changed.length > 0 && !locked && <>
            <button type="button" disabled={busy} onClick={save}>{busy ? "กำลังบันทึก…" : `บันทึกยอดนับ (${changed.length})`}</button>
            <button type="button" className="ghost" disabled={busy} onClick={() => setDraft({})}>ยกเลิก</button></>}
        </div>
        {counted.length > 0 && <div className="sum"><span>มูลค่าของเหลือที่นับ ({counted.length} รายการ · ราคาทุนเฉลี่ย)</span><b>{f(value, 2)}</b></div>}
        {err && <p className="msg" style={{ color: "#c0392b" }}>{err}</p>}
        {msg && <p className="msg" style={{ color: "var(--ok,#2e7d32)" }}>{msg}</p>}
        <p className="msg dim" style={{ fontSize: 12.5 }}>
          ควรเหลือ = ยกมา (นับครั้งก่อน) + รับเข้า (ย้ายจากคลังกลาง · ซื้อให้ร้าน · เอาจากร้านอื่น หักที่ให้ร้านอื่น) · ใช้ไปติดลบ = นับได้มากกว่าที่ควรเหลือ (เช็คว่าลืมลงรับเข้าไหม)
          · นับครั้งแรก = ตั้งต้น · บันทึกแล้วระบบปรับต้นทุนวันนี้ตามมูลค่าของเหลือให้เอง (ใบ SC) · ลบตัวเลขออกแล้วบันทึก = ยกเลิกยอดนับนั้น
        </p>
      </>}
    </div>
  );
}
