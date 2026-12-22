# ทดสอบ (22 ธ.ค. 2569): คชจ.คงที่ — จำ ซ่อน/ไม่ซ่อน Subscribe + ภาษี/ค่าธรรมเนียม ยุบเป็นแถวเดียว + ยอดไม่โดนตัด
import os
from playwright.sync_api import sync_playwright
from common import *
OUT = os.environ.get("OUT", "/tmp/th"); D = "2026-12-22"
E5 = ["LS", "NS", "FT", "GBS", "GBK"]
BASES = ["6110", "6120", "6130", "6310", "6320", "6340", "6350", "6360", "6370", "6371", "6372", "6373", "6374", "6390"]
me = lambda e, c, a: {"id": e + c, "entity": e, "period": "2026-12", "account_code": f"{c}-{e}", "amount": a, "payment_method": "cash", "is_closed": False, "pay_date": None}
subs = [("iCloud", "NS", 399), ("appleOne", "NS", 449), ("ChatGPT", "NS", 800), ("Netflix", "HOME", 518), ("Youtube", "HOME", 519)]
seed = {"accounts": [{"code": f"{b}-{e}", "name": b, "entity": e} for b in BASES for e in E5 if e in ("LS", "NS") or b not in ("6310", "6340", "6350")],
  "monthly_expenses": [me("NS", "6120", 2579.81), me("NS", "6130", 4262.35), me("FT", "6130", 3115.84), me("FT", "6320", 94), me("NS", "6360", 1500), me("LS", "6371", 1200)],
  "fixed_subs": [{"id": f"s{i}", "name": n, "owner": o, "default_amount": a, "sort_order": i, "is_active": True} for i, (n, o, a) in enumerate(subs)], "fixed_sub_amounts": [], "home_fixed": []}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/wh/index.html?tab=fixed&d=" + D, OUT + "/wh.js", "**/wh/app.js*")
    ready = lambda: (pg.wait_for_selector("table.fxt"), pg.wait_for_timeout(400))
    ready(); T = pg.locator("table.fxt"); sub = T.locator("button.fxtog", has_text="Subscribe"); tax = T.locator("button.fxtog", has_text="ภาษี / ค่าธรรมเนียม")
    check("ครั้งแรก: Subscribe กาง (ยังกรอกไม่ครบ) · ภาษีซ่อน", "iCloud" in T.inner_text() and "ภาษีป้าย" not in T.inner_text(), T.inner_text())
    check("แถวภาษีโชว์ผลรวม", "1,200.00" in pg.locator("tr.fxtax").inner_text(), pg.locator("tr.fxtax").inner_text())
    cut = pg.evaluate("[...document.querySelectorAll('.fxt input.num')].filter(i=>i.value&&i.scrollWidth>i.clientWidth+1).map(i=>i.value)")
    check("ยอดไม่โดนตัด", cut == [], cut)
    sub.click(); pg.wait_for_timeout(200); pg.locator(".fx").screenshot(path=OUT + "/fx_closed.png")
    pg.reload(); ready()
    check("ซ่อน Subscribe แล้วเปิดใหม่ → ยังซ่อน", "iCloud" not in T.inner_text())
    sub.click(); tax.click(); pg.wait_for_timeout(200); pg.reload(); ready()
    check("กางทั้งคู่แล้วเปิดใหม่ → ยังกาง", "iCloud" in T.inner_text() and "ภาษีป้าย" in T.inner_text())
    cut = pg.evaluate("[...document.querySelectorAll('.fxt input.num')].filter(i=>i.value&&i.scrollWidth>i.clientWidth+1).map(i=>i.value)")
    check("แถวย่อย: ยอดไม่โดนตัด", cut == [], cut)
    pg.locator(".fx").screenshot(path=OUT + "/fx_open.png")
    check("ไม่ล้นจอ iPad", pg.evaluate("document.documentElement.scrollWidth") <= 820)
    pg.set_viewport_size({"width": 390, "height": 900}); pg.wait_for_timeout(300); F = pg.locator(".fx")
    F.locator(".segbar button", has_text="บ้าน").click(); pg.wait_for_timeout(200)
    check("มือถือ บ้าน: มีแถวภาษี + ภาษีบุคคลธรรมดา", F.locator(".fxtax").count() == 1 and "ภาษีบุคคลธรรมดา" in F.inner_text(), F.inner_text())
    F.locator(".fxtax button").click(); pg.wait_for_timeout(200)
    check("มือถือ: ซ่อนได้", "ภาษีบุคคลธรรมดา" not in F.inner_text())
    check("มือถือไม่ล้นจอ", pg.evaluate("document.documentElement.scrollWidth") <= 392)
    real = [e for e in errs if "Warning:" not in e and "rpc" not in e]; check("ไม่มี error", not real, real[:4]); b.close()
print("สรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
