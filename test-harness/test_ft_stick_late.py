# ทดสอบ (29 ธ.ค. 2569 บอสหนึ่ง "แก้เลย"): "ได้กี่ไม้" ของบิลที่นับสต๊อกไปแล้ว — หน้าเว็บบันทึกไม้อย่างเดียว ไม่ลงแถวหักคู่ (ฐานข้อมูลปรับยอด error เอง) · ข้อความบอกถูกวัน
from playwright.sync_api import sync_playwright
from common import *
def seed(moves=(), counts=()): return {"ft_sales": [{"id": "b1", "legacy_id": "Lb1", "created_at": "2026-12-07T06:00:00+00:00"}], "inv_items": [{"id": "s1", "name": "ลูกชิ้นเนื้อปิ้ง", "unit": "ไม้", "is_produced": True, "is_active": True, "sort_order": 1}],
    "inv_moves": list(moves), "inv_counts": [{"id": "c%d" % i, "kind": "spot", "location": "factory", "item_id": "s1", "count_date": d, "created_at": c, "qty": 550} for i, (d, c) in enumerate(counts)]}
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(info) if not ok else ""))
    if not ok: fails.append(name)
def mv(pg): return pg.evaluate("window.__db.inv_moves")
def put(pg, v): pg.locator(".stick-yield input").fill(v); pg.locator(".stick-save").click(); pg.wait_for_timeout(400)
MSG = "ปรับยอด error ของวันนับ"
C7A, C7B, C10, C24 = ("2026-12-07", "2026-12-07T09:40:00+00:00"), ("2026-12-07", "2026-12-07T03:00:00+00:00"), ("2026-12-10", "2026-12-10T09:27:00+00:00"), ("2026-12-24", "2026-12-24T10:42:00+00:00")
adj = {"id": "a1", "item_id": "s1", "ft_sale_id": None, "kind": "adjust", "qty": 1579, "from_loc": None, "to_loc": "factory", "move_date": "2026-12-07", "source": "gb-count"}
with sync_playwright() as p:
    for name, counts, want in [("นับวันเดียวกันและวันหลัง", (C24, C10, C7A), "10 ธ.ค."), ("นับวันเดียวกัน ก่อนลงบิล", (C10, C7B), "10 ธ.ค."), ("นับวันเดียวกันอย่างเดียว ก่อนบิล", (C7B,), None), ("นับวันเดียวกันอย่างเดียว หลังบิล", (C7A,), None), ("ยังไม่เคยนับ", (), None)]:
        b, pg, errs = open_page(p, seed([adj], counts), {}, "/test-harness/stick.html?id=Lb1&d=2026-12-07", "/tmp/th/stick.js", "**/stick.js*")
        pg.wait_for_selector(".stick-yield input"); t = pg.locator(".stick-yield").inner_text()
        check(name + ": ข้อความ", (MSG in t and "เมื่อ " + want in t) if want else MSG not in t, t)
        check(name + ": บอกว่าสต๊อกเปลี่ยนตาม เฉพาะนับวันเดียวกันอย่างเดียว", ("สต๊อกจะเปลี่ยนตาม" in t) == ("อย่างเดียว" in name), t)
        put(pg, "300"); put(pg, "580"); m = [x for x in mv(pg) if x["id"] != "a1"]
        check(name + ": แก้ 300→580 เหลือแถวไม้แถวเดียว", len(m) == 1 and m[0]["qty"] == 580 and m[0]["source"] == "ft-skewer" and m[0]["move_date"] == "2026-12-07", m)
        put(pg, ""); check(name + ": ลบเลข แถว error ไม่ถูกหน้าเว็บลบ", [x["id"] for x in mv(pg)] == ["a1"], mv(pg))
        check(name + ": ไม่มี error", not [e for e in errs if "ERR_FAILED" not in e], errs[:2]); b.close()
print("ไม่ผ่าน:" if fails else "ผ่านทั้งหมด", fails or "")
raise SystemExit(1 if fails else 0)
