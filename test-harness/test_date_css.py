# ตรวจ (22 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 15:23): ทุกหน้าที่มีช่องวันที่ ต้องมี CSS กันช่องล้นบน iPad (Chromium มองไม่เห็นอาการ จึงตรวจจากไฟล์ที่ build แล้ว)
import glob, os, re
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
rd = lambda p: open(p, encoding="utf-8").read()
fails = []
def ok_css(t):
    for sel, body in re.findall(r'([^{}`]*)\{([^{}]*)\}', t):
        sel = sel.replace('"', "").replace("\\", "")
        if re.search(r'(^|[,\s])input\[type=date\](,|\s|$)', sel) and re.search(r'(^|;)\s*appearance:\s*none', body) and re.search(r'min-width:\s*0', body) and re.search(r'max-width:\s*100%', body): return True
    return False
pages = {"ร้านลาบ": ["index.html"], "ก๋วยเตี๋ยว": ["ns/index.html"], "คลังกลาง": ["wh/index.html", "wh/app.js"], "ซัน/เกด": ["gb/index.html", "gb/app.js"],
         "โรงลูกชิ้น": [os.path.relpath(p, R) for p in glob.glob(R + "/ft/**/*", recursive=True) if p.endswith((".html", ".js", ".css"))],
         "สำรองข้อมูล": ["backup/index.html", "backup/app.js"]}
for name, fs in pages.items():
    t = "\n".join(rd(os.path.join(R, f)) for f in fs)
    has = bool(re.search(r'type(:|=)\s*["\'`](date|month)["\'`]', t))
    good = not has or ok_css(t)
    print(("PASS " if good else "FAIL ") + name + (" มี CSS กันล้น" if has and good else " ไม่มีช่องวันที่" if not has else " มีช่องวันที่แต่ไม่มี CSS กันล้นบน iPad"))
    if not good: fails.append(name)
raise SystemExit(1 if fails else 0)
