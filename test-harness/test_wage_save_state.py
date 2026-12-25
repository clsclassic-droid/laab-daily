# ทดสอบ (25 ธ.ค. 2569 บอสหนึ่ง "แก้เลย"): ปุ่มบันทึกเช็คชื่อบอกสถานะ — ยังไม่บันทึก / ✓ บันทึกแล้ว+เวลา / มีการแก้ · ร้านลาบ ก๋วยเตี๋ยว ซัน เกด โรงลูกชิ้น
import re
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-12"; PREV = "2026-12-11"
def emp(i, e, r): return {"id": i, "entity": e, "name": "คน" + i, "pay_type": "daily", "rate": r, "is_active": True}
def att(i, ent, e, d, amt, **k): return {"id": i, "entity": ent, "work_date": d, "employee_id": e, "amount": amt, "wash_amount": 0, "extra_amount": 0, "deduct_amount": 0, "deferred": False, "advance_deducted": 0, "updated_at": d + "T18:17:00+00:00", **k}
def seed(ent, saved, locked=False):
    a = [att("o1", ent, "a", PREV, 400, **({"wash_amount": 100, "amount": 500} if ent == "NS" else {}))]
    if saved: a += [att("n1", ent, "a", D, 450, extra_amount=50, note="OT"), att("n2", ent, "b", D, 300, deferred=True)]
    cc = [{"id": "c1", "entity": ent, "count_date": D, "opening_cash": 0, "counted_cash": 100, "is_locked": True, "is_closed": False}] if locked else []
    return {"employees": [emp("a", ent, 400), emp("b", ent, 300)], "staff_attendance": a, "staff_wage_payments": [], "staff_advances": [], "payroll_months": [], "journal_entries": [], "journal_lines": [],
            "cash_counts": cc, "daily_sales": [], "daily_purchases": [], "items": [], "vendors": [], "inv_items": [], "inv_moves": [], "inv_counts": [], "settings": [{"entity": ent, "grab_commission_pct": 30}]}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
PAGES = {"LS": ("/test-harness/laab.html?d=" + D, "/tmp/th/laab.js", "**/__laab.js*"), "NS": ("/test-harness/ns.html?d=" + D, "/tmp/th/laab.js", "**/__laab.js*"),
         "GBS": ("/gb/index.html?d=" + D + "&ent=GBS", "/tmp/th/gb.js", "**/gb/app.js*"), "GBK": ("/gb/index.html?d=" + D + "&ent=GBK", "/tmp/th/gb.js", "**/gb/app.js*"),
         "FT": ("/test-harness/wage.html", "/tmp/th/wage.js", "**/wage.js*")}
def opened(p, ent, sd):
    u, js, pat = PAGES[ent]; b, pg, errs = open_page(p, sd, {}, u, js, pat)
    if ent in ("LS", "NS"):
        pg.wait_for_selector("text=ค่าแรงคนงาน", timeout=15000); pg.wait_for_timeout(500)
        if not pg.locator(".wcard").count(): pg.locator("button.chead", has_text="ค่าแรงคนงาน").click()
    elif ent != "FT": pg.locator(".tabs").get_by_role("button", name="รายจ่าย", exact=True).click()
    pg.wait_for_selector(".wage-save"); pg.wait_for_timeout(500); return b, pg, errs
with sync_playwright() as p:
    for ent in PAGES:
        t = ent + ": "; laab = ent in ("LS", "NS")
        b, pg, errs = opened(p, ent, seed(ent, False)); box = pg.locator(".wage-save"); btn = box.locator("button"); st = lambda: box.get_attribute("data-state")
        chk_ = lambda n: pg.locator("input[aria-label='มา คน%s']" % n)
        check(t + "ยังไม่บันทึก: ข้อความ + กดไม่ได้จนกว่าจะติ๊ก", st() == "new" and "ยังไม่ได้บันทึกวันนี้" in box.inner_text() and btn.is_disabled(), box.inner_text())
        chk_("a").check(); chk_("b").check()
        check(t + "ติ๊กแล้ว กดได้ ปุ่มชื่อเดิม", btn.is_enabled() and btn.inner_text() == "บันทึกเช็คชื่อ" and st() == "new")
        btn.click(); pg.wait_for_timeout(2500)
        check(t + "กดแล้วเป็นเขียว มีเวลา กดซ้ำไม่ได้", st() == "done" and re.search(r"✓ บันทึกแล้ว \d+ \S+ \d\d:\d\d", btn.inner_text()) and btn.is_disabled(), (st(), btn.inner_text()))
        check(t + "ไม่มี error", not [e for e in errs if "ERR_FAILED" not in e], errs[:2]); b.close()
        # เปิดหน้าใหม่ ข้อมูลเดิมในฐาน
        b, pg, errs = opened(p, ent, seed(ent, True)); box = pg.locator(".wage-save"); btn = box.locator("button")
        chk_ = lambda n: pg.locator("input[aria-label='มา คน%s']" % n)
        check(t + "เปิดใหม่ยังเขียว เวลาไทย", st() == "done" and btn.inner_text() == "✓ บันทึกแล้ว 13 ธ.ค. 01:17", (st(), btn.inner_text()))
        css = btn.evaluate("e=>{const c=getComputedStyle(e);return [c.backgroundColor,c.color,c.opacity]}")
        check(t + "สีเขียวอ่อน อ่านชัด", css == ["rgb(220, 252, 231)", "rgb(21, 128, 61)", "1"], css)
        pg.set_viewport_size({"width": 774, "height": 1000}); btn.scroll_into_view_if_needed(); pg.screenshot(path="/tmp/th/ws_%s_done.png" % ent)
        pay = pg.locator("input[aria-label='จ่าย']").first; old = pay.input_value(); pay.fill("100")
        css = btn.evaluate("e=>[getComputedStyle(e).backgroundColor,getComputedStyle(e).color]")
        check(t + "แก้จ่าย → ส้ม กดได้", st() == "edit" and btn.is_enabled() and "มีการแก้" in btn.inner_text() and css == ["rgb(194, 65, 12)", "rgb(255, 255, 255)"], (st(), css))
        pg.screenshot(path="/tmp/th/ws_%s_edit.png" % ent)
        pay.fill(old); check(t + "แก้กลับ → เขียว", st() == "done")
        note = pg.locator("input[aria-label='หมายเหตุ']").first; note.fill("OT 2 ชม."); check(t + "แก้หมายเหตุ → ส้ม", st() == "edit"); note.fill("OT")
        chk_("b").uncheck(); check(t + "เอาติ๊กออก → ส้ม", st() == "edit")
        btn.click(); pg.wait_for_timeout(2500); n = [a for a in pg.evaluate("window.__db.staff_attendance") if a["work_date"] == D]
        check(t + "บันทึกการแก้ → เขียว เหลือ 1 คน", st() == "done" and len(n) == 1, (st(), len(n)))
        if ent == "NS":
            pg.locator("select[aria-label='คนล้างถ้วยวันนี้']").select_option("a"); check(t + "เลือกคนล้างถ้วย → ส้ม", st() == "edit")
            pg.locator("select[aria-label='คนล้างถ้วยวันนี้']").select_option(""); check(t + "เอาคนล้างออก → เขียว", st() == "done", btn.inner_text())
        check(t + "ไม่มี error (2)", not [e for e in errs if "ERR_FAILED" not in e], errs[:2]); b.close()
    b, pg, errs = opened(p, "LS", seed("LS", True, True)); box = pg.locator(".wage-save")
    check("LS วันล็อก: ยังเห็นว่าบันทึกแล้ว", "✓ บันทึกแล้ว" in box.inner_text() and box.locator("button").is_disabled(), box.inner_text()); b.close()
print("ไม่ผ่าน:" if fails else "ผ่านทั้งหมด", fails or "")
raise SystemExit(1 if fails else 0)
