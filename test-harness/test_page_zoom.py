# ทดสอบ (22 ธ.ค. 2569 19:02): จีบสองนิ้วย่อทั้งหน้า ทุกหน้า (shared/page-zoom.js) — ใช้นิ้วจำลองระดับเบราว์เซอร์ (CDP) · iPad จริงต้องให้บอสลอง
import re
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-22"
def grab(f, a, b):
    src = open(__file__.replace("page_zoom", f), encoding="utf-8").read(); ns = {}
    exec("import json\n" + src[src.index(a):src.index(b)], ns); return ns["seed"]
FX, WG = grab("wh_fixed_open", "E5 =", "fails = []"), grab("wh_wage_zoom", "D =", "fails = []")
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
class Fingers:
    def __init__(s, pg): s.c = pg.context.new_cdp_session(pg); s.pg = pg
    def ev(s, t, pts): s.c.send("Input.dispatchTouchEvent", {"type": t, "touchPoints": [{"x": x, "y": y, "id": i} for i, (x, y) in enumerate(pts)]})
    def pinch(s, k, x=400, y=600, a=140):
        s.ev("touchStart", [(x - a, y)]); s.ev("touchStart", [(x - a, y), (x + a, y)])
        for i in range(1, 9):
            r = a * (1 + (k - 1) * i / 8); s.ev("touchMove", [(x - r, y), (x + r, y)]); s.pg.wait_for_timeout(20)
        s.ev("touchEnd", []); s.pg.wait_for_timeout(700)
    def tap(s, x, y): s.ev("touchStart", [(x, y)]); s.ev("touchEnd", []); s.pg.wait_for_timeout(300)
Z = "parseFloat((document.querySelector('#app')||document.querySelector('#root')).style.zoom||1)"
PAGES = [("คลังกลาง ภาพรวม", FX, "/wh/index.html?tab=ov&d=" + D, "wh.js", "**/wh/app.js*"), ("บ้าน", FX, "/wh/index.html?view=home&d=" + D, "wh.js", "**/wh/app.js*"),
         ("ซัน", {}, "/gb/index.html?ent=GBS&d=" + D, "gb.js", "**/gb/app.js*"), ("เกด", {}, "/gb/index.html?ent=GBK&d=" + D, "gb.js", "**/gb/app.js*"),
         ("ร้านลาบ", {}, "/test-harness/laab.html?d=" + D, "laab.js", "**/__laab.js*"), ("ก๋วยเตี๋ยว", {}, "/test-harness/ns.html?d=" + D, "laab.js", "**/__laab.js*")]
with sync_playwright() as p:
    for name, seed, url, js, pat in PAGES:
        b, pg, errs = open_page(p, seed, {}, url, "/tmp/th/" + js, pat); pg.wait_for_selector("nav[aria-label=กิจการ]"); pg.wait_for_timeout(900); f = Fingers(pg)
        h0 = pg.evaluate("(document.querySelector('#app')||document.querySelector('#root')).getBoundingClientRect().height"); f.pinch(0.6); z = pg.evaluate(Z); h1 = pg.evaluate("(document.querySelector('#app')||document.querySelector('#root')).getBoundingClientRect().height")
        check(name + ": จีบแล้วย่อทั้งหน้า", 0.55 <= z <= 0.65, z); check(name + ": หน้าสั้นลง ไม่ล้นข้าง", h1 < h0 and pg.evaluate("document.documentElement.scrollWidth") <= 820, (h0, h1))
        chip = pg.locator("#page-zoom-chip"); check(name + ": ปุ่มคืนขนาดขึ้น", chip.is_visible() and "คืนขนาด" in chip.inner_text())
        c = chip.bounding_box(); check(name + ": ปุ่มอยู่มุมขวาบน ไม่บังเนื้อหา", c["y"] < 60 and c["x"] > pg.evaluate("[...document.querySelectorAll('nav[aria-label=กิจการ] a')].pop().getBoundingClientRect().right") and c["x"] + c["width"] <= 820, c)
        pg.screenshot(path="/tmp/th/pz_%s.png" % (re.sub(r"\W", "", url.split("d=")[0]) + js))
        pg.reload(); pg.wait_for_selector("nav[aria-label=กิจการ]"); pg.wait_for_timeout(900); check(name + ": รีเฟรชแล้วยังจำขนาด", pg.evaluate(Z) == z, pg.evaluate(Z))
        f.pinch(0.3); check(name + ": ต่ำสุด 50%", pg.evaluate(Z) == 0.5, pg.evaluate(Z))
        f.pinch(3, a=60); check(name + ": กางกลับไม่เกิน 100%", pg.evaluate(Z) == 1 and not chip.is_visible(), pg.evaluate(Z))
        real = [x for x in errs if "Warning:" not in x and "rpc" not in x and "ERR_FAILED" not in x]; check(name + ": ไม่มี error", not real, real[:2]); b.close()
    # คชจ.คงที่: จำแยกเมนู · แตะช่องกรอก · จุดใต้นิ้วไม่กระโดด · คืนขนาด
    b, pg, errs = open_page(p, FX, {}, "/wh/index.html?tab=fixed&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*"); pg.wait_for_selector("table.fxt"); pg.wait_for_timeout(500); f = Fingers(pg)
    f.pinch(0.6); check("คชจ.คงที่ จีบบนตาราง = ย่อทั้งหน้า", pg.evaluate(Z) == 0.6, pg.evaluate(Z)); pg.screenshot(path="/tmp/th/pz_fixed.png")
    tab = lambda t: (pg.locator("nav.tabs button", has_text=t).click(), pg.wait_for_timeout(500))
    tab("ภาพรวม"); check("เมนูอื่นยัง 100%", pg.evaluate(Z) == 1); tab("คชจ.คงที่"); check("กลับมายังย่ออยู่", pg.evaluate(Z) == 0.6)
    e = pg.locator("table.fxt tbody tr", has=pg.locator("th", has_text="ค่าไฟ")).first.locator("td").nth(1).locator("input.num"); r = e.bounding_box(); y = r["y"] + r["height"] / 2
    f.tap(r["x"] + r["width"] / 2, y); r2 = e.bounding_box()
    check("แตะช่องกรอก = กลับ 100% + พร้อมพิมพ์ช่องเดิม", pg.evaluate(Z) == 1 and e.evaluate("x=>x===document.activeElement") and e.input_value() == "2579.81", (pg.evaluate(Z), e.input_value()))
    check("ช่องอยู่ในจอ", 0 <= r2["y"] <= 1060, r2)
    pg.locator("h2").first.click(); f.pinch(0.7); pg.locator("#page-zoom-chip").click(); check("กดปุ่มคืนขนาด", pg.evaluate(Z) == 1); pg.reload(); pg.wait_for_selector("table.fxt"); check("คืนแล้วจำ 100%", pg.evaluate(Z) == 1)
    f.pinch(0.95); check("ย่อนิดเดียว = เด้งกลับ 100%", pg.evaluate(Z) == 1); f.pinch(1.5); check("กางตอน 100% ไม่ยุ่ง (ซูมปกติของเครื่อง)", pg.evaluate(Z) == 1 and not pg.locator("#page-zoom-chip").is_visible())
    b.close()
    # จอกว้างเท่า iPad ของบอส (774) ทุกขนาดย่อ ปุ่มต้องไม่ลงมาบังเนื้อหา
    b, pg, errs = open_page(p, FX, {}, "/wh/index.html?tab=ov&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*"); pg.set_viewport_size({"width": 774, "height": 900}); pg.wait_for_timeout(1000); bad = []
    for z in [.5, .6, .7, .8, .86, .9, .92]:
        pg.evaluate("z=>localStorage.setItem('page-zoom',JSON.stringify({'wh:ov':z}))", z); pg.reload(); pg.wait_for_selector("nav[aria-label=กิจการ]"); pg.wait_for_timeout(500); c = pg.locator("#page-zoom-chip").bounding_box(); t = pg.locator("#page-zoom-chip").inner_text()
        if c["y"] > 60: bad.append((z, t, c))
        if z == .86: pg.screenshot(path="/tmp/th/pz_86.png")
    check("จอ 774: ปุ่มอยู่บนทุกขนาด", not bad, bad); b.close()
    # มือถือ: แถวแท็บเต็ม → ปุ่มเล็กลอยมุมขวาล่าง
    b, pg, errs = open_page(p, FX, {}, "/wh/index.html?tab=ov&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*"); pg.set_viewport_size({"width": 390, "height": 800}); pg.wait_for_timeout(1200); f = Fingers(pg)
    f.pinch(0.8, x=195, y=400, a=120); c = pg.locator("#page-zoom-chip").bounding_box(); check("มือถือ ปุ่มเล็กมุมขวาล่าง", c["y"] > 700 and c["height"] <= 40 and c["x"] + c["width"] <= 390, c); b.close()
    # จุดใต้นิ้วอยู่กับที่ตอนหน้าเลื่อนลงมาแล้ว
    b, pg, errs = open_page(p, FX, {}, "/wh/index.html?tab=fixed&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*"); pg.set_viewport_size({"width": 820, "height": 500}); pg.wait_for_selector("table.fxt"); pg.wait_for_timeout(500); f = Fingers(pg)
    pg.evaluate("window.scrollTo(0,500)"); pg.wait_for_timeout(200); el = "document.elementFromPoint(100,250).closest('tr')"; pg.evaluate("window.__t=%s" % el); y0 = pg.evaluate("__t.getBoundingClientRect().top"); f.pinch(0.8, y=250); y1 = pg.evaluate("__t.getBoundingClientRect().top")
    check("จุดใต้นิ้วไม่กระโดด", abs(y1 - y0) < 60, (y0, y1)); b.close()
    # ค่าแรง: จีบบนตาราง = เฉพาะตาราง · นอกตาราง = ทั้งหน้า · การ์ดกรอกไม่ย่อตาม
    b, pg, errs = open_page(p, WG, {}, "/wh/index.html?tab=wage&wg=NS&d=2026-12-13", "/tmp/th/wh.js", "**/wh/app.js*"); pg.wait_for_selector(".wg-wrap table"); pg.wait_for_timeout(500); f = Fingers(pg)
    w = pg.locator(".wg-wrap").bounding_box(); f.pinch(0.7, y=w["y"] + 200); check("ค่าแรง จีบบนตาราง = เฉพาะตาราง", pg.evaluate(Z) == 1 and "70%" in pg.locator(".text-zoom").inner_text(), (pg.evaluate(Z), pg.locator(".text-zoom").inner_text()))
    f.pinch(0.6, y=max(20, w["y"] - 60)); check("ค่าแรง จีบนอกตาราง = ทั้งหน้า", 0.55 <= pg.evaluate(Z) <= 0.65 and "70%" in pg.locator(".text-zoom").inner_text(), pg.evaluate(Z))
    pg.locator(".wg-wrap tbody td .n").first.click(); pg.wait_for_timeout(300); box = pg.locator(".wg-box")
    check("การ์ดกรอกค่าแรงขนาดปกติ", box.count() == 1 and box.bounding_box()["width"] > 500, box.bounding_box() if box.count() else None); pg.screenshot(path="/tmp/th/pz_wage.png"); b.close()
print("สรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
