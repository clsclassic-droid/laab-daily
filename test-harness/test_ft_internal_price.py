# ทดสอบ (2 ม.ค. 2570 บอสหนึ่ง "แก้เลย" 11:31): บิลร้านในเครือ (ส.1/ซัน/เกด = internalEntity) ราคา 0 บนจอ ทั้งแก้ไขแล้วเพิ่มสินค้า และแถวใหม่ · ลูกค้าปกติราคาเดิม
import glob, json
from playwright.sync_api import sync_playwright
from common import *
P = ["เนื้อเล็ก", "เนื้อใหญ่", "หมูเล็ก", "หมูใหญ่"]; D = "2027-01-01"
price = {"เนื้อเล็ก": 150, "เนื้อใหญ่": 150, "หมูเล็ก": 130, "หมูใหญ่": 130}
def sale(i, c, q, pr): return {"id": i, "kind": "sale", "date": D, "customer": c, "items": [{"product": "เนื้อใหญ่", "quantity": q}], "total": pr * q, "paid": 0, "note": "", "priceGroup": "wholesale", "createdOrder": int(i[1:]), "unitPrices": {"เนื้อใหญ่": pr}}
biz = {"prices": [{"id": "o", "date": "2026-01-01", "retail": price, "wholesale": price}], "customers": {"ส.1": {"priceGroup": "wholesale", "internalEntity": "NS"}, "โพนพิสัย": {"priceGroup": "wholesale"}}, "aliases": {}, "payments": [], "stockCounts": [], "productInfo": {}}
ov = {"stats": {"sales": 1500, "count": 2}, "received": 0, "outstanding": 1500, "balances": {}, "movements": {}, "remaining": {"s2": 1500}, "names": ["ส.1", "โพนพิสัย"], "dates": {"sale": [D], "production": []}}
MOCK = """(()=>{const J=%s;window.__posts=[];const f=async(u,o)=>{u=String(u);if(o&&o.method==='POST'){const b=JSON.parse(o.body);window.__posts.push(b);return new Response(JSON.stringify({record:b}),{status:200})}
 return new Response(JSON.stringify(J),{status:200})};Object.defineProperty(window,'fetch',{get:()=>f,set(){},configurable:true});})()""" % json.dumps({"records": [sale("s1", "ส.1", 10, 0), sale("s2", "โพนพิสัย", 10, 150)], "cancelled": [], "products": P, "opening": {}, "business": biz, "overview": ov})
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
CSS = glob.glob(ROOT + "/ft/assets/index-*.css")[0]
with sync_playwright() as p:
    s, port = serve(); b = p.chromium.launch(); c = b.new_context(viewport={"width": 774, "height": 1000}, has_touch=True, timezone_id="Asia/Bangkok"); pg = c.new_page()
    errs = []; pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("dialog", lambda d: d.accept())
    pg.clock.set_fixed_time(D + "T12:00:00Z"); pg.add_init_script(MOCK)
    pg.route("**/*", lambda r: r.continue_() if r.request.url.startswith("http://127.0.0.1") else r.abort())
    pg.route("**/ftpage.js", lambda r: r.fulfill(path="/tmp/th/ftpage.js", content_type="application/javascript")); pg.route("**/ft.css", lambda r: r.fulfill(path=CSS, content_type="text/css"))
    pg.goto("http://127.0.0.1:%d/test-harness/ftpage.html" % port); pg.wait_for_selector("text=รายการขาย"); pg.wait_for_timeout(500)
    def edit(n):
        pg.locator(".sales-matrix button", has_text=n).first.click(); pg.get_by_role("button", name="แก้ไข").first.click(); pg.wait_for_timeout(300)
    rate = lambda x: pg.locator(".sale-entry .sale-product", has_text=x).locator("input").nth(1)
    total = lambda: pg.locator(".sale-checkout input").first
    edit("ส.1")
    check("ส.1 ราคา 0 ทุกสินค้า", [rate(x).input_value() for x in P] == ["0"] * 4, [rate(x).input_value() for x in P])
    check("ล็อกช่องราคา", rate("หมูใหญ่").get_attribute("readonly") is not None)
    pg.locator(".sale-entry .sale-product", has_text="หมูใหญ่").locator("input").first.fill("10"); pg.wait_for_timeout(150)
    check("เพิ่มหมูใหญ่ 10 ยอดขายยัง 0", total().input_value() == "0", total().input_value())
    pg.screenshot(path="/tmp/th/ft_internal.png")
    pg.get_by_role("button", name="บันทึกการขาย").click(); pg.wait_for_timeout(500)
    x = pg.evaluate("window.__posts.at(-1)"); check("บันทึก 2 สินค้า ยอด 0", x and len(x["items"]) == 2 and x["total"] == 0 and x["paid"] == 0 and x["unitPrices"]["หมูใหญ่"] == 0, x)
    edit("โพนพิสัย")
    check("ลูกค้าปกติ ราคา 150/130 แก้ได้", rate("เนื้อใหญ่").input_value() == "150" and rate("หมูใหญ่").input_value() == "130" and rate("หมูใหญ่").get_attribute("readonly") is None)
    pg.locator(".sale-entry .sale-product", has_text="หมูใหญ่").locator("input").first.fill("10"); pg.wait_for_timeout(150)
    check("ลูกค้าปกติ ยอด 2,800", total().input_value() == "2800", total().input_value())
    check("ไม่มี error", not errs, errs[:2]); b.close()
print("ไม่ผ่าน:" if fails else "ผ่านทั้งหมด", fails or ""); raise SystemExit(1 if fails else 0)
