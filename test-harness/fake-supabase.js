/* supabase-js ปลอม (ในหน่วยความจำ) ไว้ทดสอบหน้าเว็บโดยไม่แตะฐานข้อมูลจริง
   ใช้: esbuild --alias:@supabase/supabase-js=test-harness/fake-supabase.js
   ข้อมูลตั้งต้น: window.__seed = { ตาราง: [แถว...] } · rpc: window.__rpc = { ชื่อฟังก์ชัน: [แถว...] }
   ผลลัพธ์: window.__db (ข้อมูลตอนนี้) · window.__log (รายการ insert/update/delete ตามลำดับ) */
const g = typeof window !== "undefined" ? window : globalThis;
g.__db = g.__db || null; g.__log = g.__log || [];
let seq = 1;
const tables = () => (g.__db = g.__db || JSON.parse(JSON.stringify(g.__seed || {})));
const cmp = (a, b) => (typeof a === "number" || typeof b === "number" ? Number(a) - Number(b) : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
class Q {
  constructor(table, rpc) { this.t = table; this.rpc = rpc; this.f = []; this.op = "select"; this.ord = []; this.ret = false; }
  select(_c, o = {}) { if (this.op === "select") { this.head = o.head; this.count = o.count; } else this.ret = true; return this; }
  insert(p) { this.op = "insert"; this.p = p; return this; }
  update(p) { this.op = "update"; this.p = p; return this; }
  delete() { this.op = "delete"; return this; }
  eq(c, v) { this.f.push((r) => r[c] === v || String(r[c]) === String(v)); return this; }
  neq(c, v) { this.f.push((r) => String(r[c]) !== String(v)); return this; }
  lt(c, v) { this.f.push((r) => r[c] != null && cmp(r[c], v) < 0); return this; }
  lte(c, v) { this.f.push((r) => r[c] != null && cmp(r[c], v) <= 0); return this; }
  gt(c, v) { this.f.push((r) => r[c] != null && cmp(r[c], v) > 0); return this; }
  gte(c, v) { this.f.push((r) => r[c] != null && cmp(r[c], v) >= 0); return this; }
  in(c, a) { this.f.push((r) => a.map(String).includes(String(r[c]))); return this; }
  is(c, v) { this.f.push((r) => (v === null ? r[c] == null : r[c] === v)); return this; }
  not(c, op, v) { if (op === "is" && v === null) this.f.push((r) => r[c] != null); return this; }
  like(c, pat) { // แบบ Postgres: % = อะไรก็ได้ · _ = 1 ตัว · \x = ตัว x ตรงๆ
    let src = ""; for (let i = 0; i < pat.length; i++) { const ch = pat[i];
      if (ch === "\\" && i + 1 < pat.length) src += pat[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      else if (ch === "%") src += ".*"; else if (ch === "_") src += "."; else src += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
    const re = new RegExp("^" + src + "$", "s"); this.f.push((r) => re.test(String(r[c] ?? ""))); return this; }
  or() { return this; }   // ไม่จำลอง (ได้แถวเกินมาได้ — โค้ดหน้าเว็บกรองซ้ำเอง)
  order(c) { this.ord.push(c); return this; }
  range(a, b) { this.r = [a, b]; return this; }
  limit() { return this; }
  single() { this.sg = true; return this; }
  maybeSingle() { this.sg = true; return this; }
  run() {
    const db = tables();
    const rows = this.rpc ? (g.__rpc?.[this.t] || []).slice() : (db[this.t] = db[this.t] || []);
    const hit = rows.filter((r) => this.f.every((f) => f(r)));
    if (this.op === "insert") {
      const arr = (Array.isArray(this.p) ? this.p : [this.p]).map((x) => ({ id: "t" + seq++, ...x }));
      rows.push(...arr); g.__log.push({ op: "insert", table: this.t, rows: JSON.parse(JSON.stringify(arr)) });
      return { data: this.ret ? (this.sg ? arr[0] : arr) : null, error: null };
    }
    if (this.op === "update") { hit.forEach((r) => Object.assign(r, this.p)); g.__log.push({ op: "update", table: this.t, patch: JSON.parse(JSON.stringify(this.p)), ids: hit.map((r) => r.id) }); return { data: this.ret ? hit : null, error: null }; }
    if (this.op === "delete") { for (const r of hit) rows.splice(rows.indexOf(r), 1); g.__log.push({ op: "delete", table: this.t, ids: hit.map((r) => r.id) }); return { data: null, error: null }; }
    const sorted = hit.slice(); for (const c of this.ord.slice().reverse()) sorted.sort((a, b) => cmp(a[c] ?? "", b[c] ?? ""));
    if (this.head) return { data: null, count: sorted.length, error: null };
    const out = this.r ? sorted.slice(this.r[0], this.r[1] + 1) : sorted;
    if (this.sg) return out.length ? { data: out[0], error: null } : { data: null, error: { message: "ไม่พบแถว" } };
    return { data: out, count: this.count ? sorted.length : undefined, error: null };
  }
  then(a, b) { try { return Promise.resolve(this.run()).then(a, b); } catch (e) { return Promise.reject(e); } }
}
const session = { access_token: "x", user: { id: "u1", email: "test@example.com" } };
export const createClient = () => ({
  from: (t) => new Q(t), rpc: (n) => new Q(n, true),
  auth: { getSession: async () => ({ data: { session } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signInWithPassword: async () => ({ error: null }), signOut: async () => ({}) },
});
