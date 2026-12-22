// ย่อทั้งหน้าด้วยสองนิ้ว ใช้ร่วมทุกหน้า (22 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 19:02 — "อยากให้ย่อได้ จะได้เห็นภาพรวมของแต่ละหน้า")
// เรียกจาก site-nav.jsx: setPageZoomKey("wh:fixed") = จำขนาดแยกต่อหน้า/เมนู ในเครื่องนั้น (localStorage "page-zoom")
// - จีบ = ย่อ 50–100% · ปล่อยนิ้วตอนเกิน 92% = เด้งเป็น 100% (CSS zoom ที่ #app/#root) · กางเกิน 100% ปล่อยให้เบราว์เซอร์ซูมเองตามปกติ
// - ตารางที่ย่อเองได้ (bindTablePinch) เรียก preventDefault ไปแล้ว → ที่นี่ข้าม
// - แตะช่องกรอกตอนย่ออยู่ = กลับ 100% ก่อน (พิมพ์ถนัด · กัน iPad ซูมเองเพราะตัวหนังสือเล็กกว่า 16px)
// - กล่องลอย .wg-sheet และข้อความแจ้ง .toast ขยายกลับเท่าเดิม · CSS ที่ใช้ vh ให้หารด้วย var(--pz,1)
const MIN = 0.5, SNAP = 0.92, STORE = "page-zoom";
const clamp = (v) => Math.max(MIN, Math.min(1, Math.round(v * 50) / 50));   // ขั้นละ 2% ลดการวาดหน้าใหม่ถี่เกิน
const root = () => document.getElementById("app") || document.getElementById("root");
const load = () => { try { return JSON.parse(localStorage.getItem(STORE) || "{}") || {}; } catch { return {}; } };
let key = "", z = 1, chip = null;

function save() { try { const m = load(); if (z < 1) m[key] = z; else delete m[key]; localStorage.setItem(STORE, JSON.stringify(m)); } catch { /* จำไม่ได้ก็ไม่เป็นไร */ } }
// cy = จุดบนจอ (px) ที่ต้องอยู่กับที่ตอนเปลี่ยนขนาด
function apply(next, cy) {
  const el = root(); if (!el) return;
  const old = z, y = window.scrollY; z = clamp(next);
  if (z === old && (el.style.zoom || "1") === String(z)) return;
  el.style.zoom = z < 1 ? String(z) : "";
  document.documentElement.style.setProperty("--pz", String(z));
  if (cy != null) window.scrollTo(window.scrollX, Math.max(0, (y + cy) * z / old - cy));
  if (z < 1 && !chip) {
    chip = document.createElement("button"); chip.type = "button"; chip.id = "page-zoom-chip";
    chip.addEventListener("click", () => { apply(1, window.innerHeight / 2); save(); });
  }
  if (chip) { chip.hidden = z >= 1; chip.setAttribute("aria-label", "ย่อหน้าอยู่ " + Math.round(z * 100) + "% แตะเพื่อคืนขนาด"); place(); }
}
// ปุ่มอยู่มุมขวาบนของหน้า แถวเดียวกับแท็บร้าน (22 ธ.ค. 19:33 บอสหนึ่ง: เดิมลอยมุมขวาล่างบังยอดเงิน)
// ชนแท็บสุดท้าย → ใช้ข้อความสั้น "92% ↺" · ยังชน (มือถือ) → ลอยเล็กๆ มุมขวาล่าง
function place() {
  if (!chip || chip.hidden) return;
  if (!chip.parentNode) document.body.appendChild(chip);
  const pct = Math.round(z * 100) + "%", tabs = document.querySelectorAll("nav[aria-label=กิจการ] a"), last = tabs[tabs.length - 1];
  const edge = last ? last.getBoundingClientRect().right : 0;
  for (const t of [pct + " · คืนขนาด", pct + " ↺"]) { chip.className = "top"; chip.textContent = t; if (chip.getBoundingClientRect().left > edge + 6) return; }
  chip.className = ""; chip.textContent = pct + " · คืนขนาด";
}
export function setPageZoomKey(k) { if (k === key) return; key = k; apply(Number(load()[k]) || 1); place(); }

const mid = (t) => (t[0].clientY + t[1].clientY) / 2;
const dist = (t) => Math.hypot(t[1].clientX - t[0].clientX, t[1].clientY - t[0].clientY);
const TYPED = "input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=file]),textarea,select";
const typed = (t) => { const e = t && t.closest ? t.closest(TYPED) : null; return e && !e.disabled && !e.readOnly && !e.closest(".wg-sheet") && root()?.contains(e) ? e : null; };
// กลับ 100% โดยให้ช่องที่แตะอยู่ใกล้ที่เดิมบนจอ
function restoreAt(el, cy) { apply(1); save(); const r = el.getBoundingClientRect(); window.scrollBy(0, r.top + r.height / 2 - cy); }

function bind() {
  const css = document.createElement("style"); css.id = "page-zoom-css";
  css.textContent = `.wg-sheet,.toast{zoom:calc(1 / var(--pz,1))}
#page-zoom-chip{position:fixed;right:calc(12px + env(safe-area-inset-right));bottom:calc(14px + env(safe-area-inset-bottom));z-index:15;min-height:36px;padding:0 12px;border:0;border-radius:18px;background:#1E2A24;color:#fff;white-space:nowrap;font:600 13px/1 system-ui,-apple-system,"Noto Sans Thai",sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.25);cursor:pointer}
#page-zoom-chip.top{position:absolute;top:calc(6px + env(safe-area-inset-top));right:calc(10px + env(safe-area-inset-right));bottom:auto;min-height:32px;box-shadow:none}
#page-zoom-chip[hidden]{display:none}`;
  window.addEventListener("resize", place);
  document.head.appendChild(css);
  let d0 = 0, z0 = 1, mine = false, frame = 0, want = 1, cy = 0, quiet = 0, tap = null;
  const flush = () => { frame = 0; apply(want, cy); };
  const move = (e) => {
    if (e.touches.length !== 2 || !d0) return;
    const k = dist(e.touches) / d0;
    if (!mine) {
      if (Math.abs(k - 1) < 0.03) return;
      if (k > 1) { stop(); return; }   // อยู่ 100% แล้วกางออก = ซูมปกติของเบราว์เซอร์
      mine = true;
    }
    if (e.cancelable) e.preventDefault();
    want = clamp(z0 * k); cy = mid(e.touches); quiet = Date.now() + 500;
    if (!frame) frame = requestAnimationFrame(flush);
  };
  const stop = () => {
    document.removeEventListener("touchmove", move);
    if (frame) { cancelAnimationFrame(frame); flush(); }
    if (mine) { if (z > SNAP) apply(1, cy); save(); quiet = Date.now() + 500; }
    d0 = 0; mine = false;
  };
  document.addEventListener("touchstart", (e) => {
    tap = null;
    if (e.touches.length === 1) { const el = z < 1 ? typed(e.target) : null; if (el) tap = { el, x: e.touches[0].clientX, y: e.touches[0].clientY }; return; }
    if (d0) stop();
    if (e.touches.length !== 2 || e.defaultPrevented) return;
    if ((window.visualViewport?.scale || 1) > 1.01) return;   // กำลังซูมแบบปกติอยู่ ไม่ยุ่ง
    d0 = dist(e.touches); z0 = z; if (!d0) return;
    if (z < 1) { mine = true; if (e.cancelable) e.preventDefault(); }
    document.addEventListener("touchmove", move, { passive: false });
  }, { passive: false });
  document.addEventListener("touchend", (e) => {
    if (d0) { stop(); return; }
    const t = tap, c = e.changedTouches[0]; tap = null;
    if (!t || z >= 1 || !c || Math.hypot(c.clientX - t.x, c.clientY - t.y) > 10) return;
    e.preventDefault(); restoreAt(t.el, t.y); t.el.focus({ preventScroll: true });
  }, { passive: false });
  document.addEventListener("touchcancel", () => { tap = null; if (d0) stop(); });
  document.addEventListener("gesturestart", (e) => { if (mine) e.preventDefault(); }, { passive: false });
  document.addEventListener("gesturechange", (e) => { if (mine) e.preventDefault(); }, { passive: false });
  document.addEventListener("click", (e) => { if (Date.now() < quiet) { e.preventDefault(); e.stopPropagation(); } }, true);   // จีบเสร็จ ไม่ให้นับเป็นกดปุ่ม
  // เม้าส์/คีย์บอร์ดเข้าช่องกรอก · ที่จับลากเรียงแถว (หน้าร้าน) คิดตำแหน่งเป็น px จริง → กลับ 100% ก่อน
  document.addEventListener("focusin", (e) => { const el = z < 1 ? typed(e.target) : null; if (el) { const r = el.getBoundingClientRect(); restoreAt(el, r.top + r.height / 2); } });
  document.addEventListener("pointerdown", (e) => { const g = z < 1 && e.target.closest ? e.target.closest(".e-grip") : null; if (g) { e.preventDefault(); e.stopPropagation(); restoreAt(g, e.clientY); } }, true);
}
if (typeof document !== "undefined" && !document.getElementById("page-zoom-css")) bind();
