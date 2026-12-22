# ตรวจ (22 ธ.ค. 2569): ประเภทใบ gb_* ที่หน้าซัน/เกดใช้ ต้องอยู่ใน constraint ล่าสุดของฐานข้อมูล (เคยขาด gb_tr_ft → ใบฝั่งโรงลูกชิ้นหาย)
import glob, os, re
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
f = [p for p in sorted(glob.glob(R + "/wh-src/sql/[0-9]*.sql")) if "add constraint journal_entries_source_type_check" in open(p, encoding="utf-8").read().lower()][-1]
t = open(f, encoding="utf-8").read(); allowed = set(re.findall(r"'([a-z_]+)'", t[t.lower().index("add constraint journal_entries_source_type_check"):].split(";")[0]))
src = open(R + "/gb-src/main.jsx", encoding="utf-8").read()
used = set(re.findall(r'type: "(gb_[a-z_]+)"', src)) - {"gb_tr_"}
used |= {"gb_tr_" + v.lower() for v in re.findall(r'trVia: "([A-Z]+)"', src)}
miss = used - allowed
print(("FAIL ขาดใน " if miss else "PASS ครบใน ") + os.path.basename(f), sorted(miss or used)); raise SystemExit(1 if miss else 0)
