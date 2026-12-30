/* เงินเข้า-ออกบัญชีลูกค้าโอน (1020) ที่ลงจากหน้าอื่น และการ์ดยอดโอนต้องนับด้วย (22 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" · DB 60)
   · ใบบัญชีของวันนั้น: จ่าย VAT (vat_payment) · เงินเดือน (payroll) — wh_purchase/wh_pay ฯลฯ นับอยู่แล้วในรายการคลังกลาง
   · คชจ.คงที่ที่จ่ายโอน: นับตาม "วันที่โอน" (monthly_expenses.pay_date) ไม่ใช่วันลงใบ (ใบลงวันสิ้นเดือนใบเดียว)
     ไม่มีวันที่โอน = นับวันสิ้นเดือน เท่ากับวันลงใบ
   คืน [{ title, amt }] — amt บวก = เงินออก · ลบ = เงินเข้า */
export const BANK_EXTRA_SOURCES = ["vat_payment", "payroll", "bank_move", "wh_sale_in"];   // wh_sale_in = เงินขายของคลังกลางโอนเข้าบัญชีร้าน (DB 73)
const NAME = { LS: "ร้านลาบ", NS: "ก๋วยเตี๋ยว", FT: "โรงลูกชิ้น", GBS: "ซัน", GBK: "เกด", HOME: "บ้าน" };
const payerOf = (r) => r.pay_entity || (r.entity === "GBS" ? "FT" : r.entity);
const N = (v) => Number(v) || 0;
const R2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
export const isMonthEnd = (d) => { const [y, m, x] = d.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate() === x; };

export async function fetchBankExtras(supabase, ent, date) {
  const acc = "1020-" + ent, cols = "entity,account_code,amount,payment_method,pay_date,period,pay_entity,personal_bank_id";
  const get = async (q) => { const { data, error } = await q; if (error) throw error; return data || []; };
  const [je, paid, noDate, home] = await Promise.all([
    get(supabase.from("journal_entries").select("id,description,source_type,journal_lines(account_code,debit,credit)")
      .eq("entity", ent).eq("entry_date", date).in("source_type", BANK_EXTRA_SOURCES)),
    get(supabase.from("monthly_expenses").select(cols).eq("pay_date", date)),
    isMonthEnd(date) ? get(supabase.from("monthly_expenses").select(cols).eq("period", date.slice(0, 7))) : [],
    get(supabase.from("home_fixed").select("kind,amount,payment_method,pay_date,period,pay_entity,personal_bank_id").eq("pay_date", date).eq("pay_entity", ent)),
  ]);
  const out = [];
  for (const e of je) {
    const amt = R2((e.journal_lines || []).filter((l) => l.account_code === acc).reduce((s, l) => s + N(l.credit) - N(l.debit), 0));
    if (amt) out.push({ title: e.description || "รายการธนาคาร", amt });
  }
  const mon = (rows, tail) => {
    const by = {};   // DB 62: นับเฉพาะที่โอนจากบัญชีร้านนี้ (รวมที่จ่ายแทนร้านอื่น/บ้าน) · บัญชีส่วนตัว/กองกลาง ไม่นับ
    for (const r of rows) if (r.payment_method === "transfer" && !r.personal_bank_id && payerOf(r) === ent && N(r.amount) > 0) {
      const k = `${r.entity === ent ? "" : `จ่ายแทน${NAME[r.entity] || r.entity} · `}คชจ.คงที่ เดือน ${r.period}${tail}`; by[k] = R2((by[k] || 0) + N(r.amount)); }
    for (const [title, amt] of Object.entries(by)) out.push({ title, amt });
  };
  mon([...paid, ...home.map((r) => ({ ...r, entity: "HOME" }))], "");
  mon(noDate.filter((r) => !r.pay_date), " (ยังไม่ใส่วันที่โอน)");
  return out;
}
/* รายการที่ลงจากแท็บบัญชีธนาคารของวันนั้น (bank_moves · DB 61) → หน้าร้านโชว์แบบดูอย่างเดียว { out, grab, thai } */
export async function fetchBankMoves(supabase, ent, date) {
  const { data, error } = await supabase.from("bank_moves").select("code,kind,amount").eq("move_date", date).in("code", ["1020-" + ent, "1021-" + ent, "1022-" + ent]);
  if (error) throw error;
  const sum = (f) => R2((data || []).filter(f).reduce((s, m) => s + N(m.amount), 0));
  return { out: sum((m) => m.kind === "out"), grab: sum((m) => m.kind === "recv" && m.code.startsWith("1021-")), thai: sum((m) => m.kind === "recv" && m.code.startsWith("1022-")) };
}
export const sumExtras = (xs) => R2((xs || []).reduce((s, x) => s + N(x.amt), 0));
