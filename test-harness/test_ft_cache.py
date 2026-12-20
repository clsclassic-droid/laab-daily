# ทดสอบ (20 ธ.ค. 2569 บอสหนึ่ง "แก้เลย" 15:23): หน้าโรงลูกชิ้น จำบิลไว้ใน iPad (IndexedDB) ข้ามการปิดหน้า + ดึง 3 ชุดพร้อมกัน
#  เปิดใหม่ = index อย่างเดียว · แก้/เพิ่ม/ลบบิลจากเครื่องอื่น = ดึงเฉพาะบิลนั้น · นับไม่ตรง = โหลดเต็ม + ลบสำเนา
import json, os, subprocess, pathlib
HERE=pathlib.Path(__file__).resolve().parent; CACHE=HERE/'ft-cache'
subprocess.run(["npx","esbuild",str(CACHE/'entry.ts'),"--bundle","--format=iife","--alias:@supabase/supabase-js="+str(CACHE/'fake-sb.js'),"--alias:@=/tmp/ft-work",
  "--define:process.env.NODE_ENV=\"development\"","--define:process.env.FT_READ_ONLY=\"\"","--outfile=/tmp/th/ftcache.js","--log-level=error"],cwd="/tmp/ft-work",check=True)
from playwright.sync_api import sync_playwright
fails=[]
def check(n,ok,i=""):
    print(("PASS " if ok else "FAIL ")+n+(" "+str(i) if not ok else ""))
    if not ok: fails.append(n)
JS=open('/tmp/th/ftcache.js').read()
SAMPLE=json.load(open(CACHE/'sample.json'))
def bill(i,kind=None,amt=None,void=None):
    b=json.loads(json.dumps(SAMPLE[i%len(SAMPLE)])); b["id"]=str(i); return b
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context()
    ctx.route("http://ft.test/**", lambda r: r.fulfill(status=200, content_type="text/html", body="<html><body><script>"+JS+"</script></body></html>"))
    pg=ctx.new_page(); pg.goto("http://ft.test/ft/")
    db={"bills":{str(i):bill(i) for i in range(1,5030)},"counts":None,"bfp":"b1"}
    pg.evaluate("d=>{localStorage.setItem('db',JSON.stringify(d));localStorage.setItem('log','[]')}", db)
    def run():
        pg.evaluate("localStorage.setItem('log','[]')")
        r=pg.evaluate("load()"); log=pg.evaluate("JSON.parse(localStorage.getItem('log'))"); return r,log
    def total(r): return len(r["records"])+len(r["cancelled"])
    r,log=run(); fns=[x["fn"] for x in log]
    check("ครั้งแรก: index + pick 3 ชุด (5,029 บิล)", fns.count("ft_api_records_pick")==3 and total(r)==5029, (fns,total(r)))
    pg.wait_for_timeout(800)
    # เปิดหน้าใหม่ (ความจำในหน้าหาย · IndexedDB อยู่)
    pg.reload(); r,log=run(); fns=[x["fn"] for x in log]
    check("เปิดใหม่: ไม่ดึงบิลซ้ำ (ไม่มี pick)", "ft_api_records_pick" not in fns and "ft_api_records" not in fns and total(r)==5029, (fns,total(r)))
    # แก้ 1 บิล + เพิ่ม 1 + ลบ 1 จากเครื่องอื่น
    db["bills"]["5"]["note"]="แก้แล้ว999"; db["bills"]["9999"]=bill(9999); del db["bills"]["7"]
    pg.evaluate("d=>localStorage.setItem('db',JSON.stringify(d))", db)
    pg.reload(); r,log=run(); picks=[x for x in log if x["fn"]=="ft_api_records_pick"]
    allr={x["id"]:x for x in r["records"]+r["cancelled"]}
    check("ดึงเฉพาะบิลที่แก้/ใหม่ (2 บิล)", len(picks)==1 and picks[0]["n"]==2, picks)
    check("บิลที่แก้เป็นยอดใหม่", allr["5"]["note"]=="แก้แล้ว999")
    check("บิลใหม่มา · บิลที่ลบหายไป", "9999" in allr and "7" not in allr and total(r)==5029, total(r))
    pg.wait_for_timeout(800)
    pg.reload(); r,log=run(); allr={x["id"]:x for x in r["records"]+r["cancelled"]}
    check("เปิดอีกครั้ง: สำเนาที่จำไว้เป็นยอดใหม่แล้ว", allr["5"]["note"]=="แก้แล้ว999" and "7" not in allr and not [x for x in log if x["fn"]=="ft_api_records_pick"])
    # นับไม่ตรง → โหลดเต็ม + ลบสำเนา
    db["counts"]={"sales":1,"production_records":0,"adjust_records":0,"history_years":[]}
    pg.evaluate("d=>localStorage.setItem('db',JSON.stringify(d))", db)
    pg.reload(); pg.evaluate("localStorage.setItem('log','[]')")
    res=pg.evaluate("fetch('/api/records?month=2026-12&full=1').then(r=>r.status)"); log=pg.evaluate("JSON.parse(localStorage.getItem('log'))"); fns=[x["fn"] for x in log]
    check("นับไม่ตรง → ลองโหลดเต็ม (ft_api_records) และไม่โชว์ข้อมูลขาด", "ft_api_records" in fns and res!=200, (fns,res))
    db["counts"]=None; pg.evaluate("d=>localStorage.setItem('db',JSON.stringify(d))", db); pg.wait_for_timeout(500)
    pg.reload(); r,log=run(); fns=[x["fn"] for x in log]
    check("หลังนับไม่ตรง สำเนาถูกลบ → ดึงใหม่ทั้งหมด", fns.count("ft_api_records_pick")==3 and total(r)==5029, fns)
    b.close()
print("ผ่านทั้งหมด" if not fails else f"ไม่ผ่าน {len(fails)} ข้อ"); exit(1 if fails else 0)
