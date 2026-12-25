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
  not(c, op, v) {
    if (op === "is" && v === null) this.f.push((r) => r[c] != null);
    else if (op === "in") { const a = String(v).replace(/^\(|\)$/g, "").split(",").map((x) => x.trim()); this.f.push((r) => !a.includes(String(r[c]))); }
    else if (op === "like") { const q = new Q(this.t); q.like(c, v); const f = q.f[0]; this.f.push((r) => !f(r)); }
    return this; }
  upsert(p, o = {}) { this.op = "upsert"; this.p = p; this.oc = (o.onConflict || "id").split(",").map((x) => x.trim()); return this; }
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
  maybeSingle() { this.sg = true; this.ms = true; return this; }
  run() {
    const db = tables();
    const rows = this.rpc ? (g.__rpc?.[this.t] || []).slice() : (db[this.t] = db[this.t] || []);
    const hit = rows.filter((r) => this.f.every((f) => f(r)));
    if (this.op === "insert") {
      const arr = (Array.isArray(this.p) ? this.p : [this.p]).map((x) => ({ id: "t" + seq++, ...x }));
      rows.push(...arr); g.__log.push({ op: "insert", table: this.t, rows: JSON.parse(JSON.stringify(arr)) });
      return { data: this.ret ? (this.sg ? arr[0] : arr) : null, error: null };
    }
    if (this.op === "upsert") {
      const arr = Array.isArray(this.p) ? this.p : [this.p], out = [];
      for (const x of arr) {
        const ex = rows.find((r) => this.oc.every((k) => String(r[k]) === String(x[k])));
        if (ex) { Object.assign(ex, x); out.push(ex); } else { const n = { id: "t" + seq++, ...x }; rows.push(n); out.push(n); }
      }
      g.__log.push({ op: "upsert", table: this.t, rows: JSON.parse(JSON.stringify(out)) });
      return { data: this.ret ? (this.sg ? out[0] : out) : null, error: null };
    }
    if (this.op === "update") { hit.forEach((r) => Object.assign(r, this.p)); g.__log.push({ op: "update", table: this.t, patch: JSON.parse(JSON.stringify(this.p)), ids: hit.map((r) => r.id) }); return { data: this.ret ? hit : null, error: null }; }
    if (this.op === "delete") { for (const r of hit) rows.splice(rows.indexOf(r), 1); g.__log.push({ op: "delete", table: this.t, ids: hit.map((r) => r.id) }); return { data: null, error: null }; }
    const sorted = hit.slice(); for (const c of this.ord.slice().reverse()) sorted.sort((a, b) => cmp(a[c] ?? "", b[c] ?? ""));
    if (this.head) return { data: null, count: sorted.length, error: null };
    const out = (this.r ? sorted.slice(this.r[0], this.r[1] + 1) : sorted).slice(0, 1000);   // เหมือนของจริง: ตัดเหลือ 1,000 แถวโดยไม่เตือน (24 ธ.ค. 2569)
    if (this.sg) return out.length ? { data: out[0], error: null } : { data: null, error: this.ms ? null : { message: "ไม่พบแถว" } };
    return { data: out, count: this.count ? sorted.length : undefined, error: null };
  }
  /* window.__delay(op, ตาราง, ข้อมูล) → หน่วง ms (จำลองเน็ตสะดุด) · window.__fail(op, ตาราง, ข้อมูล) → ข้อความผิดพลาด (25 ธ.ค. 2569) */
  then(a, b) {
    const bad = g.__fail && g.__fail(this.op, this.t, this.p), ms = g.__delay ? g.__delay(this.op, this.t, this.p) : 0;
    if (ms) return new Promise((r) => setTimeout(r, ms)).then(() => (bad ? { data: null, error: { message: bad } } : this.run())).then(a, b);
    if (bad) return Promise.resolve({ data: null, error: { message: bad } }).then(a, b);
    try { return Promise.resolve(this.run()).then(a, b); } catch (e) { return Promise.reject(e); } }
}
const session = { access_token: "x", user: { id: "u1", email: "test@example.com" } };
export const createClient = () => ({
  from: (t) => new Q(t), rpc: (n, args) => { g.__log.push({ op: "rpc", table: "rpc:" + n, name: n, args: JSON.parse(JSON.stringify(args ?? null)) }); return new Q(n, true); },
  channel: () => { const ch = { on: () => ch, subscribe: () => ch, unsubscribe() {} }; return ch; }, removeChannel() {},
  auth: { getSession: async () => ({ data: { session } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signInWithPassword: async () => ({ error: null }), signOut: async () => ({}) },
});
