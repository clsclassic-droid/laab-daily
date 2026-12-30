# ทดสอบ: ช่อง "ได้กี่ขวด" บิลลูกค้า กรอกน้ำจิ้ม (27 ธ.ค. 2569) — บันทึก แก้ ลบ · ขวดเปล่าไม่พอ · ลูกค้าอื่นไม่มีช่อง · ยอดหน้าเว็บโหลดใหม่
import glob, json
from playwright.sync_api import sync_playwright
from common import *
P = ["น้ำจิ้ม (กลาง)", "น้ำจิ้ม (ขวด25)"]; price = {P[0]: 240, P[1]: 30}
def sale(i, c, t): return {"id": i, "kind": "sale", "date": "2026-12-27", "customer": c, "items": [{"product": P[0], "quantity": 5}], "total": t, "paid": 0, "note": "", "priceGroup": "retail", "createdOrder": int(i[1:]), "unitPrices": {P[0]: 0 if not t else 240}}
biz = {"prices": [{"id": "o", "date": "2026-01-01", "retail": price, "wholesale": price}], "customers": {"กรอกน้ำจิ้ม": {"priceGroup": "retail", "freeOfCharge": True}, "โพนพิสัย": {"priceGroup": "retail"}}, "aliases": {}, "payments": [], "stockCounts": [], "productInfo": {P[1]: {"name": "น้ำจิ้ม (ขวด30)", "unit": "ขวด"}}}
ov = {"stats": {"sales": 1200, "count": 2}, "received": 0, "outstanding": 1200, "balances": {}, "movements": {}, "remaining": {"s2": 1200}, "names": ["กรอกน้ำจิ้ม", "โพนพิสัย"], "dates": {"sale": ["2026-12-27"], "production": []}}
MOCK = """(()=>{const J=%s;window.__gets=0;const f=async(u,o)=>{if(!o||o.method!=='POST')window.__gets++;return new Response(JSON.stringify(J),{status:200})};Object.defineProperty(window,'fetch',{get:()=>f,set(){},configurable:true});
 let q=0;window.__empties=150;window.__saves=[];window.__rpc={get ft_fill_bottles(){const a=window.__log.filter(x=>x.name==='ft_fill_bottles').pop().args;if(a.p_save){q=a.p_qty;window.__saves.push(a)}return [{bottles:q,empties:Math.min(q,window.__empties)}]}};})()""" % json.dumps({"records": [sale("s1", "กรอกน้ำจิ้ม", 0), sale("s2", "โพนพิสัย", 1200)], "cancelled": [], "products": P, "opening": {}, "business": biz, "overview": ov})
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
CSS = glob.glob(ROOT + "/ft/assets/index-*.css")[0]
with sync_playwright() as p:
    s, port = serve(); b = p.chromium.launch()
    for w, h in [(774, 1000), (390, 800)]:
        c = b.new_context(viewport={"width": w, "height": h}, has_touch=True, timezone_id="Asia/Bangkok"); pg = c.new_page()
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.clock.set_fixed_time("2026-12-27T05:00:00Z"); pg.add_init_script(MOCK)
        pg.route("**/*", lambda r: r.continue_() if r.request.url.startswith("http://127.0.0.1") else r.abort())
        pg.route("**/ftpage.js", lambda r: r.fulfill(path="/tmp/th/ftpage.js", content_type="application/javascript"))
        pg.route("**/ft.css", lambda r: r.fulfill(path=CSS, content_type="text/css"))
        pg.goto("http://127.0.0.1:%d/test-harness/ftpage.html" % port); pg.wait_for_selector("text=รายการขาย"); pg.wait_for_timeout(500)
        t = str(w) + ": "; box = pg.locator(".fill-yield")
        pg.locator(".sales-matrix button", has_text="โพนพิสัย").first.click(); pg.wait_for_timeout(300)
        check(t + "ลูกค้าอื่นไม่มีช่อง", box.count() == 0)
        pg.locator(".sales-matrix button", has_text="กรอกน้ำจิ้ม").first.click(); box.wait_for()
        inp = pg.get_by_label("ได้กี่ขวด"); btn = box.locator(".stick-save")
        check(t + "เห็นจำนวนแกลลอน ยังไม่มีปุ่มบันทึก", "ใช้ 5 แกลลอน" in box.inner_text() and btn.count() == 0, box.inner_text())
        check(t + "หัวตารางเป็นแกลลอน ไม่มีคำว่าถุง", "แกลลอน" in pg.locator(".sales-matrix thead").inner_text() and "ถุง" not in pg.locator("body").inner_text())
        inp.fill("50"); check(t + "บอกขวดต่อแกลลอน", "10 ขวด/แกลลอน" in box.inner_text())
        g0 = pg.evaluate("window.__gets"); btn.click(); pg.wait_for_timeout(600)
        a = pg.evaluate("window.__saves")
        check(t + "บันทึก 50 กับบิล s1", len(a) == 1 and a[0]["p_id"] == "s1" and a[0]["p_qty"] == 50, a)
        check(t + "ปุ่มหาย ไม่มีเตือนขวดขาด", btn.count() == 0 and "ไม่พอ" not in box.inner_text(), box.inner_text())
        check(t + "หน้าเว็บโหลดยอดใหม่", pg.evaluate("window.__gets") > g0)
        pg.screenshot(path="/tmp/th/ft_fill_%d.png" % w)
        inp.fill("200"); btn.click(); pg.wait_for_timeout(500)
        check(t + "ขวดเปล่าไม่พอ: เตือน + มีปุ่มตัดอีกครั้ง", "ขาด 50 ขวด" in box.inner_text() and "ตัดขวดเปล่าอีกครั้ง" in btn.inner_text(), box.inner_text())
        pg.evaluate("window.__empties=500"); btn.click(); pg.wait_for_timeout(500)
        check(t + "ตัดอีกครั้งแล้วครบ", "ไม่พอ" not in box.inner_text() and btn.count() == 0)
        inp.fill(""); btn.click(); pg.wait_for_timeout(500)
        check(t + "ลบเลข = 0", pg.evaluate("window.__saves").pop()["p_qty"] == 0 and inp.input_value() == "")
        check(t + "หน้าไม่ล้นจอ", pg.evaluate("document.documentElement.scrollWidth<=innerWidth"))
        check(t + "ไม่มี error", not errs, errs[:2]); c.close()
    b.close()
print("ไม่ผ่าน:" if fails else "ผ่านทั้งหมด", fails or "")
raise SystemExit(1 if fails else 0)
