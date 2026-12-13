# ทดสอบ: ปุ่มย่อ–ขยาย + จีบสองนิ้ว ตารางค่าแรงหน้าคลังกลาง (14 ธ.ค. 2569) — แบบหน้าโรงลูกชิ้น · จำขนาดไว้ในเครื่อง
from playwright.sync_api import sync_playwright
from common import *
D = "2026-12-13"
names = ["น้าถ้ำ", "น้าศรี", "นุ้ย", "พี่บุญ", "พี่ป้อม", "พี่ส้ม", "พี่แสน", "พี่เอ๋", "แมงปอ", "เสือ"]
seed = {"employees": [{"id": "e%d" % i, "entity": "NS", "name": n, "pay_type": "daily", "rate": 360, "is_active": True} for i, n in enumerate(names)],
  "staff_attendance": [{"id": "a%d_%d" % (i, d), "entity": "NS", "work_date": "2026-12-%02d" % d, "employee_id": "e%d" % i, "amount": 360, "deferred": False, "advance_deducted": 0}
                       for i in range(10) for d in range(1, 14)],
  "staff_wage_payments": [], "staff_advances": [], "cash_counts": [], "payroll_months": []}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def tw(pg): return pg.evaluate("document.querySelector('.wg-wrap table').getBoundingClientRect().width")
def fs(pg): return pg.evaluate("parseFloat(getComputedStyle(document.querySelector('.wg-wrap tbody td .n')).fontSize)")
with sync_playwright() as p:
    b, pg, errs = open_page(p, seed, {}, "/wh/index.html?tab=wage&wg=NS&d=" + D, "/tmp/th/wh.js", "**/wh/app.js*")
    pg.wait_for_selector(".wg-wrap table", timeout=15000); pg.wait_for_timeout(300)
    z = pg.locator(".text-zoom")
    check("มีปุ่ม − 100% + คืนขนาด", z.count() == 1 and "100%" in z.inner_text() and "คืนขนาด" in z.inner_text(), z.inner_text() if z.count() else "")
    w0, f0 = tw(pg), fs(pg)
    for _ in range(5): pg.get_by_label("ย่อตาราง").click()
    pg.wait_for_timeout(200); w1, f1 = tw(pg), fs(pg)
    check("กด − 5 ครั้ง → 50%", "50%" in z.inner_text(), z.inner_text())
    fit = pg.evaluate("(() => { const e = document.querySelector('.wg-wrap'); return [e.scrollWidth, e.clientWidth]; })()")
    check("ตารางแคบลง และเห็นครบทุกคอลัมน์ไม่ต้องเลื่อนซ้ายขวา", w1 < w0 and fit[0] <= fit[1] + 1, (w0, w1, fit))
    check("ตัวหนังสือไม่เล็กกว่า 13.5px", f1 >= 13.4, f1)
    pg.screenshot(path="/tmp/th/wg_zoom50.png")
    check("จำขนาดไว้ในเครื่อง", pg.evaluate("localStorage.getItem('wh-wg-zoom')") == "0.5")
    pg.get_by_role("button", name="คืนขนาด").click(); pg.wait_for_timeout(200)
    check("คืนขนาด → 100% กว้างเท่าเดิม", "100%" in z.inner_text() and abs(tw(pg) - w0) < 2, (tw(pg), w0))
    # จีบสองนิ้ว (จำลอง touch events) ห่างออก 300→150 = ย่อเหลือ 50%
    pg.evaluate("""() => { const el = document.querySelector('.wg-wrap'); const r = el.getBoundingClientRect();
      const mk = (x1, x2) => [new Touch({identifier: 1, target: el, clientX: r.left + x1, clientY: r.top + 100}), new Touch({identifier: 2, target: el, clientX: r.left + x2, clientY: r.top + 100})];
      const fire = (type, t) => el.dispatchEvent(new TouchEvent(type, {touches: t, targetTouches: t, changedTouches: t, bubbles: true, cancelable: true}));
      fire('touchstart', mk(100, 400)); fire('touchmove', mk(150, 350)); fire('touchmove', mk(175, 325)); fire('touchend', []); }""")
    pg.wait_for_timeout(300)
    check("จีบนิ้วเข้า → ย่อเหลือ 50%", "50%" in z.inner_text(), z.inner_text())
    pg.reload(); pg.wait_for_selector(".wg-wrap table", timeout=15000); pg.wait_for_timeout(300)
    check("เปิดหน้าใหม่ ยังเป็น 50%", "50%" in pg.locator(".text-zoom").inner_text(), pg.locator(".text-zoom").inner_text())
    check("ไม่มี error ในหน้า", not [e for e in errs if "Warning:" not in e], errs[:3]); b.close()
print("\nสรุป:", "ผ่านทั้งหมด" if not fails else "ไม่ผ่าน: " + ", ".join(fails)); raise SystemExit(1 if fails else 0)
