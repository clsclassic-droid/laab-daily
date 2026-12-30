// กราฟหน้าภาพรวมคลังกลาง (22 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 10:12) — ข้อมูลจาก wh_sales_series / wh_buy_cats (sql/58)
//   ยอดขายรวม VAT ไม่นับขายให้ร้านในเครือ · วันนี้ยังลงไม่ครบ → กราฟจบที่เมื่อวาน
//   รายเดือน "ทุกร้าน" เริ่มเดือนที่มียอดครบทุกร้าน (ก่อน ธ.ค. 69 มีแค่ร้านลาบ/โรงลูกชิ้น → รวมแล้วเทียบกันไม่ได้)
import React, { useEffect, useState } from "react";

const ENTS = [["", "ทุกร้าน"], ["LS", "ร้านลาบ"], ["FT", "โรงลูกชิ้น"], ["GBS", "ซัน"], ["GBK", "เกด"], ["NS", "ก๋วยเตี๋ยว"], ["WH", "คลังกลาง"]];
const M = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const WD = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const n0 = (v) => Math.round(v).toLocaleString("en-US");
const add = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const addM = (m, n) => { const x = new Date(m + "T00:00:00Z"); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); };
const yesterday = () => add(new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10), -1);
const dm = (d) => `${+d.slice(8)} ${M[+d.slice(5, 7) - 1]}`;
const range = (a, b) => (a === b ? dm(a) : a.slice(0, 7) === b.slice(0, 7) ? `${+a.slice(8)}–${dm(b)}` : `${dm(a)} – ${dm(b)}`);
const isMonthEnd = (d) => add(d, 1).slice(8) === "01";
const ls = { get: (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* เครื่องไม่ให้จำ */ } } };

export function SalesChart({ supabase, date, stamp, errText }) {
  const [rows, setRows] = useState(null), [err, setErr] = useState("");
  const [by, setBy0] = useState(() => (ls.get("wh-ov-by") === "m" ? "m" : "d")), [ent, setEnt0] = useState(() => { const v = ls.get("wh-ov-ent"); return ENTS.some(([k]) => k === v) ? v : ""; });
  const setBy = (v) => { setBy0(v); ls.set("wh-ov-by", v); }, setEnt = (v) => { setEnt0(v); ls.set("wh-ov-ent", v); };
  const y = yesterday(), end = date < y ? date : y;
  useEffect(() => {
    let live = true; setErr("");
    supabase.rpc("wh_sales_series", { p_date: end }).then(({ data, error }) => { if (!live) return; if (error) setErr(errText(error)); else setRows((data || []).map((r) => ({ ...r, sales: Number(r.sales) || 0 }))); });
    return () => { live = false; };
  }, [end, stamp]);

  const sum = (k, b) => (rows || []).reduce((t, r) => t + (r.k === k && (!b || r.bucket === b) && (!ent || r.entity === ent) ? r.sales : 0), 0);
  let bars = [], cur = 0, prev = null, title, prevName = "", note = "";
  if (by === "d") {
    bars = Array.from({ length: 7 }, (_, i) => { const d = add(end, i - 6); return { key: d, v: sum("d", d), p: sum("d", add(d, -7)), l: WD[new Date(d + "T00:00:00Z").getUTCDay()], l2: String(+d.slice(8)) }; });
    cur = bars.reduce((t, b) => t + b.v, 0); prev = bars.reduce((t, b) => t + b.p, 0);
    title = range(add(end, -6), end); prevName = `สัปดาห์ก่อน (${range(add(end, -13), add(end, -7))})`;
  } else {
    const m0 = end.slice(0, 7) + "-01", first = {};
    for (const r of rows || []) if (r.k === "m" && (!first[r.entity] || r.bucket < first[r.entity])) first[r.entity] = r.bucket;
    const from = ent ? first[ent] : Object.entries(first).filter(([e]) => e !== "WH").map(([, v]) => v).sort().pop();   // คลังกลางขายเป็นครั้งคราว ไม่ใช้ตัดสินเดือนเริ่ม
    bars = Array.from({ length: 12 }, (_, i) => addM(m0, i - 11)).filter((m) => from && m >= from)
      .map((m) => ({ key: m, v: sum("m", m), l: M[+m.slice(5, 7) - 1], l2: String(+m.slice(0, 4) + 543).slice(2), part: m === m0 && !isMonthEnd(end) }));
    cur = sum("m", m0); title = range(m0, end);
    const pm = addM(m0, -1);
    if (from && pm >= from) { prev = sum("p"); prevName = isMonthEnd(end) ? `${M[+pm.slice(5, 7) - 1]} ทั้งเดือน` : `${M[+pm.slice(5, 7) - 1]} ถึงวันที่เดียวกัน`; }
    if (!ent && from) note = `ทุกร้านเริ่มที่ ${M[+from.slice(5, 7) - 1]} ${+from.slice(0, 4) + 543} เพราะก่อนหน้านั้นมียอดไม่ครบทุกร้าน · เลือกร้านลาบหรือโรงลูกชิ้นเพื่อดูย้อนหลัง`;
  }
  const max = Math.max(1, ...bars.flatMap((b) => [b.v, b.p || 0])), dec = max < 20000 ? 1 : 0;
  const k = (v) => (v / 1000).toLocaleString("en-US", { minimumFractionDigits: v ? dec : 0, maximumFractionDigits: dec });
  const pct = prev > 0 ? Math.round((cur - prev) / prev * 100) : null;
  const h = (v) => `${Math.max(0, v) / max * 100}%`;
  return (
    <div className="card" id="sales-chart">
      <div className="hrow"><h2>ยอดขาย</h2>
        <div className="segbar" role="group" aria-label="ช่วงเวลา">{[["d", "รายวัน"], ["m", "รายเดือน"]].map(([c, t]) => <button key={c} type="button" className={by === c ? "on" : ""} aria-pressed={by === c} onClick={() => setBy(c)}>{t}</button>)}</div></div>
      <div className="segbar" role="group" aria-label="เลือกร้าน">{ENTS.map(([c, t]) => <button key={c || "all"} type="button" className={ent === c ? "on" : ""} aria-pressed={ent === c} onClick={() => setEnt(c)}>{t}</button>)}</div>
      {err ? <p className="red">โหลดไม่ได้: {err}</p> : !rows ? <p className="muted">กำลังโหลด…</p> : <>
        <div className="sc-sum"><b>{n0(cur)}</b> <span className="muted">บาท · {title}</span>
          {pct != null && <div className="muted small">{pct < 0 ? "▼ ลดลง" : pct > 0 ? "▲ เพิ่มขึ้น" : "เท่ากับ"} {pct ? `${Math.abs(pct)}% จาก ` : ""}{prevName} {n0(prev)} บาท</div>}</div>
        {by === "d" ? <div className="sc-leg small muted"><span><i className="cur" />7 วันล่าสุด</span><span><i className="prev" />วันเดียวกันสัปดาห์ก่อน</span></div>
          : bars.some((b) => b.part) && <div className="sc-leg small muted"><span><i className="cur" />เต็มเดือน</span><span><i className="part" />ยังไม่จบเดือน</span></div>}
        {!bars.length ? <p className="muted">ยังไม่มียอดขาย</p> :
          <div className="sc-plot" role="img" aria-label={"ยอดขาย (บาท) " + bars.map((b) => `${b.l} ${b.l2} ${n0(b.v)}`).join(", ")}>
            {bars.map((b) => <div className="sc-col" key={b.key}>
              <div className="sc-bars">{by === "d" && <span className="prev" style={{ height: h(b.p) }} />}
                <span className={b.part ? "part" : "cur"} style={{ height: h(b.v) }}><em>{k(b.v)}</em></span></div>
              <div className="sc-lab">{b.l}<br />{b.l2}</div></div>)}
          </div>}
        <p className="small muted">ตัวเลขบนแท่งเป็นพันบาท · รวม VAT · ไม่นับขายให้ร้านในเครือ{end !== date ? " · ถึงเมื่อวาน เพราะวันนี้ยังลงไม่ครบ" : ""}{note ? <><br />{note}</> : null}</p>
      </>}
    </div>);
}

export function BuyCats({ supabase, from, to, stamp, errText }) {
  const [rows, setRows] = useState(null), [err, setErr] = useState(""), [all, setAll] = useState(false);
  useEffect(() => {
    let live = true; setErr("");
    supabase.rpc("wh_buy_cats", { p_from: from, p_to: to }).then(({ data, error }) => { if (!live) return; if (error) setErr(errText(error)); else setRows((data || []).map((r) => ({ c: r.category, v: Number(r.amount) || 0 }))); });
    return () => { live = false; };
  }, [from, to, stamp]);
  const tot = (rows || []).reduce((t, r) => t + r.v, 0), rest = (rows || []).slice(6);
  const list = !rows ? [] : all || rest.length < 2 ? rows : [...rows.slice(0, 6), { c: `อื่นๆ ${rest.length} หมวด`, v: rest.reduce((t, r) => t + r.v, 0) }];
  return (
    <div className="card" id="buy-cats">
      <h2>ซื้อของเดือน {from.slice(5, 7)}/{from.slice(0, 4)} ไปกับอะไร</h2>
      {err ? <p className="red">โหลดไม่ได้: {err}</p> : !rows ? <p className="muted">กำลังโหลด…</p> : !rows.length ? <p className="muted">ยังไม่มีรายการซื้อเดือนนี้</p> : <>
        <p className="small muted" style={{ marginTop: 0 }}>รวม {n0(tot)} บาท · ทุกร้านและคลังกลาง · ไม่รวมของบ้าน และของที่เอาจากร้านในเครือ</p>
        {list.map((r) => { const p = tot ? r.v / tot * 100 : 0; return (
          <div className="bc-row" key={r.c}><div className="bc-t"><span>{r.c}</span><span className="muted">{n0(r.v)} · {p > 0 && p < 1 ? "<1" : Math.round(p)}%</span></div>
            <div className="bc-bar"><span style={{ width: Math.max(0, p) + "%" }} /></div></div>); })}
        {rest.length > 1 && <button type="button" className="link" onClick={() => setAll(!all)}>{all ? "ย่อ" : "ดูทุกหมวด"}</button>}
      </>}
    </div>);
}
