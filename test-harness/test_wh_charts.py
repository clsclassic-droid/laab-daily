# ทดสอบ (22 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 10:12): กราฟยอดขาย รายวัน/รายเดือน + ซื้อของตามหมวด หน้าภาพรวม (ตัวเลขสมมติ)
import datetime as dt
from playwright.sync_api import sync_playwright
from common import *
D = "2026-11-20"; end = dt.date(2026, 11, 20)
ser = []
for i in range(14):
    d = (end - dt.timedelta(days=13 - i)).isoformat(); w = 1000 if i < 7 else 2000   # LS: สัปดาห์ก่อนวันละ 1,000 → 2,000
    ser += [{"k": "d", "entity": "LS", "bucket": d, "sales": w}, {"k": "d", "entity": "NS", "bucket": d, "sales": 30000}]
ser = [r for r in ser if not (r["entity"] == "LS" and r["bucket"] == "2026-11-18")]   # วันหยุด = ไม่มีแถว
for m in range(1, 12): ser.append({"k": "m", "entity": "LS", "bucket": f"2026-{m:02d}-01", "sales": 100000 * m})
ser += [{"k": "m", "entity": "NS", "bucket": "2026-10-01", "sales": 500000}, {"k": "m", "entity": "NS", "bucket": "2026-11-01", "sales": 400000},
        {"k": "p", "entity": "LS", "bucket": "2026-10-01", "sales": 2200000}, {"k": "p", "entity": "NS", "bucket": "2026-10-01", "sales": 300000}]
cats = [{"category": f"หมวด {i}", "amount": a, "n": 1} for i, a in enumerate([500, 200, 100, 80, 50, 40, 20, 8, 2])]
seed = {"inv_items": [], "inv_categories": [], "inv_cat_groups": [], "stores": [], "inv_makes": [], "inv_moves": []}
rpc = {"inv_main_stock": [], "inv_loc_stock": [], "inv_last_prices": [], "wh_vat_status": [], "wh_overview": [], "wh_overview_ic": [], "wh_sales_series": ser, "wh_buy_cats": cats}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, rpc, "/wh/index.html?tab=ov&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector("#sales-chart .sc-plot"); c = pg.locator("#sales-chart")
    btn = lambda t: (c.locator(".segbar button", has_text=t).click(), pg.wait_for_timeout(150))
    t = c.inner_text()
    check("รายวัน ทุกร้าน 7 วัน = 222,000 เทียบ 217,000", "222,000" in t and "217,000" in t and "เพิ่มขึ้น 2%" in t and "14–20 พ.ย." in t and "7–13 พ.ย." in t, t)
    check("7 แท่ง", c.locator(".sc-col").count() == 7)
    btn("ร้านลาบ"); t = c.inner_text()
    check("ร้านลาบ 12,000 เพิ่ม 71% · วันหยุดเป็น 0", "12,000" in t and "71%" in t and c.locator(".sc-bars .cur em").all_inner_texts() == ["2.0"] * 4 + ["0"] + ["2.0"] * 2, t)
    btn("รายเดือน"); t = c.inner_text()
    check("รายเดือนร้านลาบ 11 เดือน · เดือนนี้แท่งอ่อน", c.locator(".sc-col").count() == 11 and c.locator(".sc-bars .part").count() == 1 and "1,100,000" in t and "ลดลง 50%" in t and "ต.ค. ถึงวันที่เดียวกัน" in t, t)
    btn("ทุกร้าน"); t = c.inner_text()
    check("รายเดือนทุกร้าน เริ่มเดือนที่ครบทุกร้าน", c.locator(".sc-col").count() == 2 and "1,500,000" in t and "ทุกร้านเริ่มที่ ต.ค. 2569" in t, t)
    btn("เกด"); check("ร้านที่ไม่มียอด", "ยังไม่มียอดขาย" in c.inner_text()); btn("ทุกร้าน")
    k = pg.locator("#buy-cats"); t = k.inner_text()
    check("หมวด: 6 อันดับ + อื่นๆ 3 หมวด รวม 1,000", "รวม 1,000" in t and "อื่นๆ 3 หมวด" in t and k.locator(".bc-row").count() == 7 and "50%" in t and "3%" in t, t)
    k.locator("button").click(); pg.wait_for_timeout(100); check("ดูทุกหมวด 9", k.locator(".bc-row").count() == 9 and "<1%" in k.inner_text())
    pg.reload(); pg.wait_for_selector("#sales-chart .sc-plot"); check("จำรายเดือนไว้", c.locator('button[aria-pressed="true"]').first.inner_text() == "รายเดือน")
    btn("ร้านลาบ")
    for w in (390, 820):
        pg.set_viewport_size({"width": w, "height": 900}); pg.wait_for_timeout(150)
        check(f"ไม่ล้นจอ {w}", c.evaluate("e=>e.scrollWidth<=e.clientWidth+1"))
        c.screenshot(path=f"/tmp/th/chart_m_{w}.png")
    btn("รายวัน"); btn("ทุกร้าน"); c.screenshot(path="/tmp/th/chart_d_820.png"); pg.set_viewport_size({"width": 390, "height": 900}); pg.wait_for_timeout(150); c.screenshot(path="/tmp/th/chart_d_390.png"); k.screenshot(path="/tmp/th/chart_cat_390.png")
    y = (dt.datetime.utcnow() + dt.timedelta(hours=7) - dt.timedelta(days=1)).date().isoformat()
    pg.locator(".navdate input").fill((dt.date.fromisoformat(y) + dt.timedelta(days=1)).isoformat()); pg.wait_for_timeout(600)
    lg = [x for x in pg.evaluate("window.__log") if x.get("name") == "wh_sales_series"]
    check("เลือกวันนี้ → กราฟจบเมื่อวาน", lg[-1]["args"]["p_date"] == y and "ถึงเมื่อวาน" in c.inner_text(), lg[-1])
    real = [e for e in errs if "Warning:" not in e]; check("ไม่มี error", not real, real[:5]); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
