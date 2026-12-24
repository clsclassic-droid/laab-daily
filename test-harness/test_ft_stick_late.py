# ทดสอบ (24 ธ.ค. 2569 บอสหนึ่ง "ก แก้เลย"): กรอก/แก้ "ได้กี่ไม้" ของบิลที่เก่ากว่าวันนับสต๊อก → เก็บไว้กับบิล ไม่บวกเข้าสต๊อกซ้ำ
from playwright.sync_api import sync_playwright
from common import *
def bill(i): return {"id": i, "legacy_id": "L" + i}
def seed(moves=(), counts=("2026-12-10",)): return {"ft_sales": [bill("b1")], "inv_items": [{"id": "s1", "name": "ลูกชิ้นเนื้อปิ้ง", "unit": "ไม้", "is_produced": True, "is_active": True, "sort_order": 1}],
    "inv_moves": list(moves), "inv_counts": [{"id": "c%d" % i, "kind": "spot", "location": "factory", "item_id": "s1", "count_date": d, "qty": 550} for i, d in enumerate(counts)]}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def mv(pg): return pg.evaluate("window.__db.inv_moves")
def net(pg, upto="9999"): return sum((1 if m.get("to_loc") == "factory" else -1) * float(m["qty"]) for m in mv(pg) if m["move_date"] <= upto)
def made(pg): return sum(float(m["qty"]) for m in mv(pg) if m["kind"] == "produce")
def run(p, sd, d, steps, name):
    b, pg, errs = open_page(p, sd, {}, "/test-harness/stick.html?id=Lb1&d=" + d, "/tmp/th/stick.js", "**/stick.js*")
    pg.wait_for_selector(".stick-yield input"); steps(pg)
    check(name + ": ไม่มี error", not [e for e in errs if "ERR_FAILED" not in e], errs[:2]); b.close()
def put(pg, v):
    pg.locator(".stick-yield input").fill(v); pg.locator(".stick-save").click(); pg.wait_for_timeout(400)
old = {"id": "p1", "item_id": "s1", "ft_sale_id": "b1", "kind": "produce", "qty": 599, "from_loc": None, "to_loc": "factory", "move_date": "2026-12-07", "source": "ft-skewer"}
with sync_playwright() as p:
    def a(pg):
        check("บิลเก่า: มีข้อความบอก", "ไม่บวกเข้าสต๊อกซ้ำ" in pg.locator(".stick-yield").inner_text())
        put(pg, "300"); check("บิลเก่า: เก็บ 300 สต๊อกหลังวันนับไม่เปลี่ยน", made(pg) == 300 and net(pg) == 0, mv(pg))
        check("บิลเก่า: ก่อนวันนับเห็น 300 หักคืนวันนับแรก", net(pg, "2026-12-09") == 300 and net(pg, "2026-12-10") == 0)
        put(pg, "590"); check("บิลเก่า: แก้เป็น 590 สุทธิยัง 0", made(pg) == 590 and net(pg) == 0 and len(mv(pg)) == 2, mv(pg))
        put(pg, ""); check("บิลเก่า: ลบเลข กลับไม่มีแถว", len(mv(pg)) == 0, mv(pg))
    run(p, seed(counts=("2026-12-24", "2026-12-10")), "2026-12-07", a, "บิลเก่า")
    def c(pg):
        put(pg, "590"); check("ลงก่อนนับแล้วแก้ทีหลัง: 599→590 สุทธิยัง 599", made(pg) == 590 and net(pg) == 599, mv(pg))
        put(pg, "610"); check("แก้ซ้ำเป็น 610 สุทธิยัง 599", made(pg) == 610 and net(pg) == 599, mv(pg))
    run(p, seed([old]), "2026-12-07", c, "แก้บิลเดิม")
    def e(pg):
        check("วันเดียวกับวันนับ: ไม่มีข้อความ", "ไม่บวกเข้าสต๊อกซ้ำ" not in pg.locator(".stick-yield").inner_text())
        put(pg, "300"); check("วันเดียวกับวันนับ: บวกเข้าสต๊อกปกติ", net(pg) == 300 and len(mv(pg)) == 1, mv(pg))
    run(p, seed(), "2026-12-10", e, "วันเดียวกัน")
print("ไม่ผ่าน:" if fails else "ผ่านทั้งหมด", fails or "")
raise SystemExit(1 if fails else 0)
