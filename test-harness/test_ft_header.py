# ทดสอบ: หัวหน้าโรงลูกชิ้น (23 ธ.ค. 2569) — วันที่หน้าแถวแท็บ · โลโก้ในแท็บ · เอาหัว/สลับมุมมอง/ปุ่มย่อ/เพิ่มการขายออก · เพิ่มแถวและแก้ไขยังใช้ได้
import glob, json, re
from playwright.sync_api import sync_playwright
from common import *
P = ["เนื้อเล็ก", "เนื้อใหญ่", "หมูเล็ก", "หมูใหญ่"]
price = {x: 140 for x in P}
def sale(i, d, c, q): return {"id": i, "kind": "sale", "date": d, "customer": c, "items": [{"product": P[0], "quantity": q}], "total": 140 * q, "paid": 0, "note": "", "priceGroup": "wholesale", "createdOrder": int(i[1:]), "unitPrices": price}
recs = [{**sale("s1", "2026-12-23", "กรุงเก่า", 2), "shippingAmount": 100}, {**sale("s9", "2026-11-30", "กรุงเก่า", 1), "shippingAmount": 999}, sale("s2", "2026-12-23", "โพนพิสัย", 10), sale("s3", "2026-12-22", "กรุงเก่า", 3)]
biz = {"prices": [{"id": "o", "date": "2026-01-01", "retail": price, "wholesale": price}], "customers": {"กรุงเก่า": {"priceGroup": "wholesale"}, "โพนพิสัย": {"priceGroup": "wholesale"}}, "aliases": {}, "payments": [], "stockCounts": [], "productInfo": {}}
ov = {"stats": {"sales": 2100, "count": 3}, "received": 0, "outstanding": 2100, "balances": {}, "movements": {}, "remaining": {"s1": 280, "s2": 1400, "s3": 420}, "names": ["กรุงเก่า", "โพนพิสัย"], "dates": {"sale": ["2026-12-23", "2026-12-22"], "production": []}}
MOCK = """(()=>{const J=%s;window.__posts=[];const f=async(u,o)=>{u=String(u);if(o&&o.method==='POST'){const b=JSON.parse(o.body);window.__posts.push(b);return new Response(JSON.stringify({record:b}),{status:200})}
 return new Response(JSON.stringify(J),{status:200})};Object.defineProperty(window,'fetch',{get:()=>f,set(){},configurable:true});})()""" % json.dumps({"records": recs, "cancelled": [], "products": P, "opening": {}, "business": biz, "overview": ov})
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
CSS = glob.glob(ROOT + "/ft/assets/index-*.css")[0]
with sync_playwright() as p:
    s, port = serve(); b = p.chromium.launch()
    for w, h in [(774, 1000), (390, 800), (1280, 900)]:
        c = b.new_context(viewport={"width": w, "height": h}, has_touch=True, timezone_id="Asia/Bangkok"); pg = c.new_page()
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("dialog", lambda d: d.accept())
        pg.clock.set_fixed_time("2026-12-23T12:00:00Z"); pg.add_init_script(MOCK)
        pg.route("**/*", lambda r: r.continue_() if r.request.url.startswith("http://127.0.0.1") else r.abort())
        pg.route("**/ftpage.js", lambda r: r.fulfill(path="/tmp/th/ftpage.js", content_type="application/javascript"))
        pg.route("**/ft.css", lambda r: r.fulfill(path=CSS, content_type="text/css"))
        pg.goto("http://127.0.0.1:%d/test-harness/ftpage.html" % port); pg.wait_for_selector("text=รายการขาย"); pg.wait_for_timeout(500)
        t = str(w) + ": "
        nav = pg.locator("nav[aria-label='กิจการ']"); cal = nav.locator(".calendar-nav")
        check(t + "วันที่อยู่หน้าแถวแท็บ", cal.count() == 1 and "ทั้งเดือน" in cal.inner_text() and cal.bounding_box()["x"] < nav.locator("a").first.bounding_box()["x"])
        check(t + "โลโก้อยู่ในแท็บโรงลูกชิ้นแท็บเดียว", nav.locator("[data-logo=ft]").count() == 1 and nav.locator("a", has=pg.locator("[data-logo=ft]")).inner_text().strip() == "โรงลูกชิ้น")
        body = pg.locator("body").inner_text()
        for x in ["ออกจากระบบ", "ลูกชิ้นตราดาวเทียม", "คืนขนาด", "เพิ่มการขาย", "100%"]: check(t + "ไม่มี " + x, x not in body)
        check(t + "ไม่มีปุ่มสลับ รายการ/ตาราง", pg.locator(".sale-view-switch").count() == 0 and pg.locator(".sales-matrix").count() == 1)
        ys = [a.bounding_box()["y"] for a in pg.locator(".metrics-three article").all()]
        check(t + "การ์ดยอด 3 ใบแถวเดียว", len(ys) == 3 and max(ys) - min(ys) < 2, ys)
        ship = pg.locator(".metric-ship"); check(t + "บอกค่าส่งเดือนนี้ เห็นจริง", ship.count() == 1 and ship.is_visible() and ship.inner_text() == "รวมค่าส่ง 100", ship.all_inner_texts())
        check(t + "หน้าไม่ล้นจอ", pg.evaluate("document.documentElement.scrollWidth<=innerWidth"))
        if w == 774: check(t + "แท็บครบทุกร้านไม่ต้องเลื่อน", nav.evaluate("e=>e.scrollWidth<=e.clientWidth+1"), nav.evaluate("e=>[e.scrollWidth,e.clientWidth]"))
        pg.screenshot(path="/tmp/th/ft_header_%d.png" % w)
        # ปฏิทินใต้ปุ่มใหม่ เลือกวัน / กลับทั้งเดือน
        cal.click(); box = pg.locator(".calendar-popover").bounding_box()
        check(t + "ปฏิทินอยู่ในจอ", box["x"] >= 0 and box["x"] + box["width"] <= w, box)
        if w == 774: pg.screenshot(path="/tmp/th/ft_header_cal.png")
        pg.locator(".calendar-popover .calendar-grid button", has_text=re.compile("^10$")).click(); pg.wait_for_timeout(200)
        check(t + "เลือกวันที่ไม่มีบิล ยังมีเพิ่มแถว", "10" in cal.inner_text() and pg.locator(".day-add").count() == 1, cal.inner_text())
        pg.locator(".day-add").first.click(); pg.wait_for_timeout(200)
        check(t + "กดเพิ่มแถวแล้วมีแถวกรอก", pg.locator("[aria-label='จ่ายแถวใหม่']").count() == 1)
        pg.get_by_label("เอาแถวออก").first.click(); cal.click(); pg.get_by_role("button", name="ดูทั้งเดือน").last.click(); pg.wait_for_timeout(200)
        check(t + "กลับทั้งเดือน", "ทั้งเดือน" in cal.inner_text())
        # แก้ไขบิลเดิมยังเปิดฟอร์มเต็ม (มีวันนัดชำระ)
        pg.locator(".sales-matrix button", has_text="โพนพิสัย").first.click(); pg.get_by_role("button", name="แก้ไข").first.click(); pg.wait_for_timeout(300)
        check(t + "แก้ไขบิลเดิมได้ มีนัดชำระ", "นัดชำระ" in pg.locator(".sale-entry").inner_text())
        pg.locator(".sale-back").click()
        # เมนูอื่น: ผลิตมีวันที่ · สต๊อกไม่มี
        pg.get_by_role("tab", name="ผลิต").click(); pg.wait_for_timeout(300)
        check(t + "ผลิต: วันที่อยู่บน", cal.count() == 1)
        pg.get_by_role("tab", name="ลูกค้า").click(); pg.wait_for_timeout(300)
        check(t + "ลูกค้า: ไม่มีวันที่", cal.count() == 0)
        check(t + "ไม่มี error", not errs, errs[:2]); c.close()
    b.close()
print("ไม่ผ่าน:" if fails else "ผ่านทั้งหมด", fails or "")
raise SystemExit(1 if fails else 0)
