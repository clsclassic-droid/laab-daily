# ทดสอบ (22 ธ.ค. 2569 18:43): ตาราง คชจ.คงที่ แบบใหม่ — ลูกน้ำ/แก้เลข · ล็อกหัวแถว · ย่อขยายสองนิ้ว · ชื่อหัวข้อชิดซ้าย
import re
from playwright.sync_api import sync_playwright
from common import *
src = open(__file__.replace("fixed_table", "fixed_open"), encoding="utf-8").read(); ns = {}
exec(src[src.index("E5 ="):src.index("fails = []")], ns); s = ns["seed"]; s["monthly_expenses"].append(ns["me"]("LS", "6110", 0))
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
PINCH = """(k)=>{const el=document.querySelector('.fxwrap'),r=el.getBoundingClientRect(),y=Math.max(r.top,60)+60,x=r.left+300;const T=(a,i)=>new Touch({identifier:i,target:el,clientX:x+a,clientY:y});
 const ev=(t,d)=>el.dispatchEvent(new TouchEvent(t,{touches:d?[T(-d,1),T(d,2)]:[],changedTouches:[],bubbles:true,cancelable:true}));ev('touchstart',100);ev('touchmove',100*k);ev('touchend',0)}"""
HDR = "document.querySelector('.fxt thead th:nth-child(3)').getBoundingClientRect().top"
with sync_playwright() as p:
    b, pg, errs = open_page(p, s, {}, "/wh/index.html?tab=fixed&d=2026-12-22", "/tmp/th/wh.js", "**/wh/app.js*")
    ready = lambda: (pg.wait_for_selector("table.fxt"), pg.wait_for_timeout(400)); ready()
    inp = lambda row, col: pg.locator("table.fxt tbody tr", has=pg.locator("th", has_text=row)).first.locator("td").nth(col).locator("input.num")
    logs = lambda: len([l for l in pg.evaluate("window.__log") if l["table"] == "monthly_expenses"])
    row = lambda c: [x for x in pg.evaluate("window.__db.monthly_expenses") if x["account_code"] == c][0]
    e = inp("ค่าไฟ", 1); check("โชว์ลูกน้ำ", e.input_value() == "2,579.81", e.input_value())
    e.click(); check("แตะแล้วเป็นเลขดิบ", e.input_value() == "2579.81", e.input_value())
    n = logs(); pg.locator("h2").first.click(); pg.wait_for_timeout(300); check("แตะแล้วออก ไม่บันทึกซ้ำ", logs() == n and e.input_value() == "2,579.81")
    e.click(); e.fill("12345.5"); pg.locator("h2").first.click(); pg.wait_for_timeout(500)
    check("แก้เลขบันทึกถูก", row("6120-NS")["amount"] == 12345.5 and e.input_value() == "12,345.50", row("6120-NS"))
    n = logs(); z = inp("ค่าเช่า", 0); z.click(); pg.locator("h2").first.click(); pg.wait_for_timeout(300); check("ช่อง 0 แตะแล้วออก ไม่บันทึก", logs() == n)
    e.click(); e.fill(""); pg.locator("h2").first.click(); pg.wait_for_timeout(500); check("ลบเลขออก = 0", row("6120-NS")["amount"] == 0, row("6120-NS"))
    xs = pg.evaluate("[...document.querySelectorAll('.fxt tbody tr:not(.fxsubrow):not(.fxsum) th')].map(t=>{const r=document.createRange();const w=document.createTreeWalker(t,4);r.selectNodeContents(w.nextNode());return Math.round(r.getBoundingClientRect().left)})")
    check("ชื่อหัวข้อชิดซ้ายตรงกันทุกแถว", len(set(xs)) == 1, xs)
    pg.locator("table.fxt button.fxtog", has_text="ภาษี").click(); pg.set_viewport_size({"width": 820, "height": 700}); pg.evaluate("window.scrollTo(0,600)"); pg.wait_for_timeout(200)
    check("เลื่อนลง หัวแถวค้างบนสุด", pg.evaluate("scrollY") > 300 and abs(pg.evaluate(HDR)) < 1, (pg.evaluate("scrollY"), pg.evaluate(HDR)))
    pg.evaluate("window.scrollTo(0,0)"); pg.evaluate(PINCH, 1.4); pg.wait_for_timeout(300)
    pg.locator(".fxwrap").evaluate("e=>{e.scrollTop=250;e.scrollLeft=150}"); pg.wait_for_timeout(200)
    off = pg.evaluate("(()=>{const w=document.querySelector('.fxwrap').getBoundingClientRect(),h=document.querySelector('.fxt thead th:nth-child(3)').getBoundingClientRect(),l=document.querySelector('.fxt tbody th').getBoundingClientRect();return [h.top-w.top,l.left-w.left]})()")
    check("กาง 140% ล็อกหัวแถว + ชื่อรายการ", "140%" in pg.locator(".fxzoom").inner_text() and all(abs(o) < 1 for o in off), off)
    check("หน้าไม่ล้น", pg.evaluate("document.documentElement.scrollWidth") <= 820)
    pg.reload(); ready(); check("จำขนาด", "140%" in pg.locator(".fxzoom").inner_text())
    pg.evaluate(PINCH, 0.5); pg.wait_for_timeout(300); f = pg.evaluate("parseFloat(getComputedStyle(document.querySelector('.fxt tbody th')).fontSize)")
    check("จีบ 70% ตัวหนังสือไม่ต่ำกว่า 13.5", "70%" in pg.locator(".fxzoom").inner_text() and f >= 13.4, f)
    cut = pg.evaluate("[...document.querySelectorAll('.fxt input.num')].filter(i=>i.value&&i.scrollWidth>i.clientWidth+1).map(i=>i.value)"); check("ยอดไม่โดนตัด", cut == [], cut)
    e.click(); check("ช่องที่พิมพ์ไม่ต่ำกว่า 16px (กัน iPad ซูมเอง)", e.evaluate("x=>parseFloat(getComputedStyle(x).fontSize)") >= 16)
    pg.set_viewport_size({"width": 390, "height": 900}); pg.wait_for_timeout(300); pg.locator(".fx .segbar button", has_text="ก๋วยเตี๋ยว").click(); pg.wait_for_timeout(200)
    check("มือถือไม่ล้น", pg.evaluate("document.documentElement.scrollWidth") <= 392); pg.locator(".fx").screenshot(path="/tmp/th/fixed_table_m.png")
    real = [x for x in errs if "Warning:" not in x and "rpc" not in x]; check("ไม่มี error", not real, real[:4]); b.close()
print("สรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
