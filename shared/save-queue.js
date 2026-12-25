/* คิวบันทึกตามลำดับ (25 ธ.ค. 2569 บอสหนึ่ง "ก") — หน้าร้านลาบ/ก๋วยเตี๋ยวบันทึกทุกครั้งที่พิมพ์
   เดิมส่งพร้อมกัน ถ้าเน็ตสะดุดตัวที่ส่งก่อนอาจถึงทีหลัง เลขเก่าทับเลขใหม่
   แถวเดียวกัน (key เดียวกัน) ส่งทีละครั้ง · ระหว่างรอ เก็บเฉพาะค่าล่าสุด (merge) → ค่าล่าสุดเป็นตัวสุดท้ายเสมอ */
const slots = new Map();   // key → { active: จำนวนที่กำลังส่ง, next: { payload, run, promise, resolve, reject } | null }
const defer = () => { const d = {}; d.promise = new Promise((a, b) => { d.resolve = a; d.reject = b; }); return d; };
function start(key, s, job) {
  s.active++;
  Promise.resolve().then(() => job.run(job.payload)).then(job.resolve, job.reject).finally(() => {
    s.active--;
    if (s.active > 0) return;
    if (s.next) { const n = s.next; s.next = null; start(key, s, n); } else slots.delete(key);
  });
}
export function queueSave(key, payload, run, merge = (_old, cur) => cur) {
  let s = slots.get(key);
  if (!s) slots.set(key, (s = { active: 0, next: null }));
  if (s.active > 0) {
    if (s.next) { s.next.payload = merge(s.next.payload, payload); s.next.run = run; }
    else s.next = { payload, run, ...defer() };
    return s.next.promise;
  }
  const job = { payload, run, ...defer() };
  start(key, s, job); return job.promise;
}
/* รอให้ส่งครบก่อน (โหลดวัน/ลบวัน จะได้ไม่เจอเลขเก่า) · รอไม่เกิน ms */
export async function savesIdle(ms = 8000) {
  const end = Date.now() + ms;
  while (slots.size && Date.now() < end) await new Promise((r) => setTimeout(r, 40));
}
/* กำลังปิด/สลับหน้า: ค่าที่รอคิวอยู่ส่งออกไปเลย ไม่รอตัวก่อนหน้า (รอแล้วอาจไม่ทันได้ส่ง) */
export function flushSaves() {
  for (const [key, s] of slots) if (s.next) { const n = s.next; s.next = null; start(key, s, n); }
}
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flushSaves);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushSaves(); });
}
