'use client';
// การ์ดค่าแรงโรงลูกชิ้น (11 ธ.ค. 2569 บอสหนึ่ง "แก้เลย") — แบบเดียวกับการ์ดค่าแรงซัน/เกด
// ใช้ตารางเดียวกับตารางค่าแรงหน้าคลังกลาง (staff_attendance / staff_wage_payments / staff_advances, entity FT)
// ลงบัญชีโดย trigger ft_wage_post ในฐานข้อมูล (ใบ FT-YYMMDD-W/X/Y) — หน้านี้แค่บันทึกข้อมูล
import React,{useEffect,useState} from 'react';
import {toast} from 'sonner';
import {supabase} from '@/src/supabase-adapter';
// @ts-ignore ปุ่มบอกสถานะ ใช้ร่วมทุกร้าน (build.sh คัดมาจาก shared/wage-save.jsx · 25 ธ.ค. 2569)
import WageSave,{wageSig,wageAny,wageSavedAt} from '@/src/wage-save.jsx';
const ENT='FT',START='2026-12-01';
const A=(v:unknown)=>{const n=Number(String(v??'').replace(/,/g,''));return Number.isFinite(n)?n:0};
const r2=(n:number)=>Math.round(n*100)/100;
const addDays=(d:string,n:number)=>{const t=new Date(d+'T00:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10)};
const fmt=(n:number)=>n.toLocaleString('th-TH',{minimumFractionDigits:0,maximumFractionDigits:2});
function chk<T>(r:{data:T;error:any}):T{if(r.error)throw Error(r.error.message);return r.data}
// ดึงทีละ 1,000 แถวจนครบ แล้วนับเทียบจำนวนจริง (Supabase ตัดเหลือ 1,000 แถวโดยไม่เตือน)
async function fetchAll(table:string,sel:string,f:(q:any)=>any):Promise<any[]>{
 const {count,error}=await f(supabase.from(table).select('id',{count:'exact',head:true}));if(error)throw Error(error.message);
 if(typeof count!=='number')throw Error(`นับแถว ${table} ไม่ได้`);
 const out:any[]=[];for(let from=0;from<count;from+=1000)out.push(...chk(await f(supabase.from(table).select(sel)).order('id').range(from,from+999)) as any[]);
 if(out.length!==count)throw Error(`โหลด ${table} ไม่ครบ (${out.length}/${count})`);return out;
}
type Emp={id:string;name:string;rate:number;is_active:boolean;sort_order?:number|null};
// ลำดับพนักงาน (15 ธ.ค. 2569 บอสหนึ่ง) — sort_order ก่อน (ปุ่ม ▲▼) · ยังไม่มีลำดับ = ท้าย เรียงชื่อ
const empOrder=(a:Emp,b:Emp)=>((a.sort_order??1e9)-(b.sort_order??1e9))||String(a.name||'').localeCompare(String(b.name||''),'th');
type Day={emps:Emp[];att:any[];pays:any[];advs:any[];owed:Record<string,number>;advOwed:Record<string,number>;depOwed:Record<string,number>};
async function loadDay(date:string):Promise<Day>{
 const [emps,att,pays,advs,defAll,payAll,advAll,dedAll]=await Promise.all([
  supabase.from('employees').select('id,name,rate,is_active,sort_order').eq('entity',ENT).order('name').then(chk),
  supabase.from('staff_attendance').select('id,employee_id,amount,extra_amount,deduct_amount,note,deferred,advance_deducted,updated_at').eq('entity',ENT).eq('work_date',date).then(chk),
  supabase.from('staff_wage_payments').select('id,employee_id,amount,note,is_offset,created_at').eq('entity',ENT).eq('pay_date',date).order('created_at').then(chk),
  supabase.from('staff_advances').select('id,employee_id,amount,payment_method,note,is_offset').eq('entity',ENT).eq('advance_date',date).then(chk),
  fetchAll('staff_attendance','id,employee_id,amount',q=>q.eq('entity',ENT).eq('deferred',true).lte('work_date',date)),
  fetchAll('staff_wage_payments','id,employee_id,amount',q=>q.eq('entity',ENT).lte('pay_date',date)),
  fetchAll('staff_advances','id,employee_id,amount',q=>q.eq('entity',ENT).lte('advance_date',date)),
  fetchAll('staff_attendance','id,employee_id,advance_deducted',q=>q.eq('entity',ENT).gt('advance_deducted',0).lte('work_date',date)),
 ]);
 // บวก = ค่าแรงที่ฝากไว้ (ค้างจ่าย) · ติดลบ = พนักงานติดเงินโรงงาน (เบิกล่วงหน้าเกินยอดฝาก)
 const owed:Record<string,number>={},add=(id:string,v:number)=>{owed[id]=r2((owed[id]||0)+v)};
 for(const a of defAll)add(a.employee_id,A(a.amount));
 for(const p of payAll)add(p.employee_id,-A(p.amount));
 for(const a of advAll)add(a.employee_id,-A(a.amount));
 for(const a of dedAll)add(a.employee_id,A(a.advance_deducted));
 // ยอดค้างเบิก = เบิกล่วงหน้าทั้งหมด − ยอดที่หักคืนแล้ว (ไว้โชว์แยกจากยอดฝาก · ผลรวมสุทธิ owed เหมือนเดิม)
 const advOwed:Record<string,number>={};
 for(const a of advAll)advOwed[a.employee_id]=r2((advOwed[a.employee_id]||0)+A(a.amount));
 for(const a of dedAll)advOwed[a.employee_id]=r2((advOwed[a.employee_id]||0)-A(a.advance_deducted));
 // ยอดฝาก = ค่าแรงที่ฝากไว้ทั้งหมด − จ่ายที่ฝากแล้ว (แยกจากค้างเบิก ไม่หักกันเอง)
 const depOwed:Record<string,number>={};
 for(const a of defAll)depOwed[a.employee_id]=r2((depOwed[a.employee_id]||0)+A(a.amount));
 for(const p of payAll)depOwed[p.employee_id]=r2((depOwed[p.employee_id]||0)-A(p.amount));
 return {emps:(emps as Emp[]).sort(empOrder),att:att as any[],pays:pays as any[],advs:advs as any[],owed,advOwed,depOwed};
}
// รายการเงินที่เช็คชื่อสร้างเอง — ติดป้ายหมายเหตุ "เช็คชื่อ" ไว้ลบ/สร้างใหม่ทุกครั้งที่บันทึก
const CK='เช็คชื่อ',isCk=(x:any)=>String(x?.note||'').startsWith(CK);
/* การ์ดแบบใหม่ (13 ธ.ค. 2569 บอสหนึ่ง "แก้เลย"): ติ๊กมา → ค่าแรง + พิเศษ − หัก = ยอดวันนี้ · ช่อง "จ่าย" ขึ้นยอดให้เอง แก้ได้
   ยอดคงเหลือเดียว = ฝาก − ค้างเบิก (บวก = ฝาก · ลบ = ค้างเบิก) · หัก = ลดค่าแรงวันนั้น (6010-FT)
   amount ในฐานข้อมูล = ค่าแรง + พิเศษ − หัก · extra_amount / deduct_amount / note เก็บแยกไว้ย้อนดู
   ถ้ามีทั้งยอดฝากและค้างเบิก → สร้างคู่รายการหักลบ (is_offset) ให้บัญชีตรงกับหน้าจอ */
type Dr={on:boolean;w:number;x:string;h:string;p:string;note:string;tc:boolean};
const UL:React.CSSProperties={border:'none',borderBottom:'1px solid #9ca3af',borderRadius:0,background:'transparent',boxShadow:'none',height:30,padding:'0 2px',fontSize:16,width:'100%',minWidth:0,boxSizing:'border-box'};
const NAV:React.CSSProperties={minWidth:44,height:40,padding:0,fontSize:18,borderRadius:8,border:'1px solid #d1d5db',background:'#fff',color:'#374151'};
const GREEN='#15803d',RED='#b91c1c',GRAY='#4b5563';
function Inp({value,onChange,label,ph,left}:{value:string;onChange:(v:string)=>void;label:string;ph?:string;left?:boolean}){
 return <input inputMode={left?undefined:'decimal'} aria-label={label} placeholder={ph} value={value} style={{...UL,textAlign:left?'left':'right'}} onChange={e=>onChange(left?e.target.value:e.target.value.replace(/[^\d.,]/g,''))}/>;
}
/* 14 ธ.ค. 2569 บอสหนึ่ง "แก้เลย": วันที่ไม่มีกรอบ + ปุ่ม ◀ ▶ · ปุ่ม "ฝาก" (จ่าย 0) · ไม่ติ๊กมา = ช่อง "รับเงิน" (หักยอดฝากก่อน ที่เหลือค้างเบิก)
   · เอาส่วน จ่ายที่ฝาก / เบิกเงิน / ข้อความอธิบาย ออก */
function Num({value,onChange,w}:{value:string;onChange:(v:string)=>void;w?:string}){
 return <input inputMode="decimal" value={value} style={{width:w||'6em',textAlign:'right'}} onChange={e=>onChange(e.target.value.replace(/[^\d.,]/g,''))}/>;
}
function Bal({b}:{b:number}){
 return b>0.004?<b style={{color:GREEN}}>รวมฝาก {fmt(r2(b))}</b>:b<-0.004?<b style={{color:RED}}>ค้างเบิก {fmt(r2(-b))}</b>:<span style={{color:GRAY}}>คงเหลือ 0</span>;
}
export default function WageCard({today,readOnly}:{today:string;readOnly?:boolean}){
 const [date,setDate]=useState(today<START?START:today),[day,setDay]=useState<Day|null>(null),[err,setErr]=useState(''),[busy,setBusy]=useState(false);
 const [draft,setDraft]=useState<Record<string,Dr>>({}),[orig,setOrig]=useState('');
 const [mng,setMng]=useState(false),[nw,setNw]=useState({name:'',rate:''}),[rates,setRates]=useState<Record<string,string>>({});
 const [ordOv,setOrdOv]=useState<Record<string,number>>({});
 /* ☐ เหมือนเมื่อวาน (15 ธ.ค. 2569 บอสหนึ่ง "แก้เลย") — แบบเดียวกับหน้าร้านลาบ/ก๋วยเตี๋ยว/ซัน/เกด
    วันเช็คชื่อล่าสุดก่อนวันนี้ (ย้อน ≤ 31 วัน) · มา/ไม่มา · พิเศษ · หัก · หมายเหตุ · จ่าย: ฝากหมด → 0 · จ่ายครบ → ค่าแรงวันนี้ · บางส่วน → ยอดเดิม
    ไม่คัดลอก "รับเงิน" · ยังไม่บันทึก · เอาติ๊กออก = กลับเป็นค่าก่อนติ๊ก */
 const [prev,setPrev]=useState<{date:string;att:any[];paid:Record<string,number>}|null>(null),[copy,setCopy]=useState<Record<string,Dr>|null>(null);
 async function loadPrev(d:string){
  const from=new Date(Date.parse(d+'T00:00:00Z')-31*864e5).toISOString().slice(0,10);
  const r=await supabase.from('staff_attendance').select('work_date').eq('entity',ENT).lt('work_date',d).gte('work_date',from);if(r.error)throw r.error;
  const pd=((r.data||[]) as any[]).reduce((m:string,x:any)=>x.work_date>m?x.work_date:m,'');if(!pd)return null;
  const one=async(t:string,col:string,sel:string)=>{const q=await supabase.from(t).select(sel).eq('entity',ENT).eq(col,pd);if(q.error)throw q.error;return (q.data||[]) as any[];};
  const [pa,pp,pv]=await Promise.all([one('staff_attendance','work_date','employee_id,amount,extra_amount,deduct_amount,note,deferred,advance_deducted'),
   one('staff_wage_payments','pay_date','employee_id,amount,note,is_offset'),one('staff_advances','advance_date','employee_id,amount,note,is_offset')]);
  const ck=(l:any[],id:string)=>l.filter(v=>v.employee_id===id&&isCk(v)&&!v.is_offset).reduce((t,v)=>t+A(v.amount),0),paid:Record<string,number>={};
  for(const a of pa){const T=A(a.amount),ded=Math.min(A(a.advance_deducted),T);paid[a.employee_id]=a.deferred?r2(ck(pp,a.employee_id)):r2(T-ded+ck(pp,a.employee_id)+ck(pv,a.employee_id));}
  return {date:pd,att:pa,paid};
 }
 async function reload(d=date){setErr('');setCopy(null);try{const [x,pv]=await Promise.all([loadDay(d),loadPrev(d).catch(()=>null)]);setDay(x);setPrev(pv);
  const dr:Record<string,Dr>={};
  for(const e of x.emps){const a=x.att.find(t=>t.employee_id===e.id);
   const mine=(l:any[])=>l.filter(v=>v.employee_id===e.id&&isCk(v)&&!v.is_offset).reduce((t,v)=>t+A(v.amount),0);
   const ckP=r2(mine(x.pays)),ckA=r2(mine(x.advs));
   if(!a){const P0=r2(ckP+ckA);dr[e.id]={on:false,w:A(e.rate),x:'',h:'',p:P0?String(P0):'',note:'',tc:false};continue;}
   const T=A(a.amount),X=A(a.extra_amount),H=A(a.deduct_amount),ded=Math.min(A(a.advance_deducted),T);
   const P=a.deferred?ckP:r2(T-ded+ckP+ckA);
   dr[e.id]={on:true,w:r2(T-X+H),x:X?String(X):'',h:H?String(H):'',p:String(P),note:a.note||'',tc:false};}
  setDraft(dr);setOrig(wageSig(dr));setRates(Object.fromEntries(x.emps.map(e=>[e.id,String(A(e.rate)||'')])));
 }catch(e){setErr('โหลดค่าแรงไม่ได้: '+(e as Error).message)}}
 useEffect(()=>{void reload(date)},[date]);
 const run=async(fn:()=>Promise<void>,ok:string)=>{setBusy(true);try{await fn();toast.success(ok);await reload();}catch(e){toast.error('บันทึกไม่ได้: '+(e as Error).message)}finally{setBusy(false)}};
 if(err)return <div className="expense-block"><p className="expense-callout">{err}</p><button type="button" onClick={()=>void reload()}>ลองอีกครั้ง</button></div>;
 if(!day)return <p className="muted">กำลังโหลดค่าแรง…</p>;
 const {emps:emps0,att,pays,advs,owed,advOwed,depOwed}=day;
 // 15 ธ.ค. 2569: ordOv = ลำดับที่เพิ่งย้ายด้วย ▲▼ (ไม่โหลดวันใหม่ ที่กรอกค้างไว้ไม่หาย)
 const emps=emps0.map(e=>e.id in ordOv?{...e,sort_order:ordOv[e.id]}:e).sort(empOrder);
 const shown=emps.filter(e=>e.is_active||att.some(a=>a.employee_id===e.id));
 const upd=(id:string,patch:Partial<Dr>)=>setDraft(dr=>{const d={...dr[id],...patch,tc:true};
  if('x' in patch||'h' in patch)d.p=String(Math.max(0,r2(d.w+A(d.x)-A(d.h))));return {...dr,[id]:d};});
 const tick=(e:Emp,on:boolean)=>setDraft(dr=>({...dr,[e.id]:on?{on:true,w:dr[e.id]?.w||A(e.rate),x:'',h:'',p:String(dr[e.id]?.w||A(e.rate)),note:'',tc:true}:{...dr[e.id],on:false,x:'',h:'',p:'',tc:true}}));
 const copyPrev=(on:boolean)=>{
  if(!on){if(copy)setDraft(copy);setCopy(null);return;}
  if(!prev)return;
  setCopy(draft);const dr={...draft};
  for(const e of shown){const a=prev.att.find(x=>x.employee_id===e.id),w=A(e.rate);
   if(!a){dr[e.id]={on:false,w,x:'',h:'',p:'',note:'',tc:true};continue;}
   const X=A(a.extra_amount),H=A(a.deduct_amount),T=Math.max(0,r2(w+X-H)),Ty=A(a.amount),Py=A(prev.paid[e.id]);
   dr[e.id]={on:true,w,x:X?String(X):'',h:H?String(H):'',p:String(Py<=0.004?0:Py>=Ty-0.004?T:Py),note:a.note||'',tc:true};}
  setDraft(dr);
 };
 const TH_MS=['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
 const prevLabel=prev?`${+prev.date.slice(8)} ${TH_MS[+prev.date.slice(5,7)-1]}`:'';
 // ยอดก่อนเช็คชื่อวันนี้ (ไม่นับรายการที่เช็คชื่อวันนี้สร้าง รวมคู่หักลบ)
 const base=(id:string)=>{const a=att.find(x=>x.employee_id===id),ckP=pays.filter(p=>p.employee_id===id&&isCk(p)).reduce((t,p)=>t+A(p.amount),0),ckA=advs.filter(v=>v.employee_id===id&&isCk(v)).reduce((t,v)=>t+A(v.amount),0);
  const dep=r2(A(depOwed[id])-(a?.deferred?A(a.amount):0)+ckP),adv=r2(A(advOwed[id])-ckA+(a&&!a.deferred?Math.min(A(a.advance_deducted),A(a.amount)):0));
  return {dep,adv,net:r2(dep-adv)};};
 // ไม่มา: ค่าแรง 0 · ยอด "รับเงิน" = จ่ายเกินทั้งก้อน (หักยอดฝากก่อน ที่เหลือเป็นค้างเบิก)
 const plan=(id:string)=>{const d=draft[id],b=base(id),X=d.on?A(d.x):0,H=d.on?A(d.h):0,T=d.on?r2(d.w+X-H):0;
  if(T<-0.004)return {err:'หักเกินค่าแรง'};
  if(d.on&&d.p.trim()==='')return {err:'ใส่ยอดจ่าย'};
  const P=A(d.p);let deferred=false,ded=0,pay=0,adv=0,dep1=b.dep,adv1=b.adv;
  if(P>=T-0.004){const E=r2(Math.max(0,P-T));pay=r2(Math.min(Math.max(b.dep,0),E));adv=r2(E-pay);dep1=r2(b.dep-pay);adv1=r2(b.adv+adv);}
  else{const S=r2(T-P),V=Math.max(b.adv,0);
   if(V>=S-0.004){ded=S;adv1=r2(b.adv-S);}
   else{deferred=true;pay=r2(P);dep1=r2(b.dep+T-P);}}
  const off=dep1>0.004&&adv1>0.004?r2(Math.min(dep1,adv1)):0;
  return {T,X,H,P,deferred,ded,pay,adv,off,after:r2(b.net+T-P)};};
 const sumT=r2(shown.reduce((t,e)=>{const d=draft[e.id];return t+(d?.on?d.w+A(d.x)-A(d.h):0)},0));
 const sumP=r2(shown.reduce((t,e)=>{const d=draft[e.id];return t+(d?A(d.p):0)},0));
 // ฝากวันนี้ (15 ธ.ค. 2569) = ค่าแรงวันนี้ที่ยังไม่ได้รับ (มา แต่จ่ายน้อยกว่าค่าแรง และไม่ได้หักเบิก)
 const sumD=r2(shown.reduce((t,e)=>{const d=draft[e.id];if(!d?.on)return t;const pl:any=plan(e.id);return t+(!pl.err&&pl.deferred?r2(pl.T-pl.P):0)},0));
 const empName=(id:string)=>emps.find(e=>e.id===id)?.name||'?';
 // รายการที่ลงจากหน้าอื่น (เช่น ตารางค่าแรงหน้าคลังกลาง) วันนี้ — โชว์ไว้ให้เห็น ไม่ให้แก้ที่นี่
 const others=[...pays.filter(p=>!isCk(p)&&!p.is_offset).map(p=>`${empName(p.employee_id)} จ่ายที่ฝาก ${fmt(A(p.amount))}`),...advs.filter(a=>!isCk(a)&&!a.is_offset).map(a=>`${empName(a.employee_id)} เบิก ${fmt(A(a.amount))}`)];
 const tooEarly=date<START,lock=busy||readOnly||tooEarly;
 const save=()=>{const on=shown.filter(e=>draft[e.id]?.on);
  const plans:Record<string,any>={};for(const e of shown)if(draft[e.id]?.tc){const pl=plan(e.id);if(pl.err)return void toast.error(`${e.name}: ${pl.err}`);plans[e.id]=pl;}
  const touched=shown.filter(e=>draft[e.id]?.tc).map(e=>e.id);
  void run(async()=>{
   if(touched.length){chk(await supabase.from('staff_wage_payments').delete().eq('entity',ENT).eq('pay_date',date).in('employee_id',touched).like('note',CK+'%'));
    chk(await supabase.from('staff_advances').delete().eq('entity',ENT).eq('advance_date',date).in('employee_id',touched).like('note',CK+'%'));}
   chk(await supabase.from('staff_attendance').delete().eq('entity',ENT).eq('work_date',date));
   const now=new Date().toISOString();
   // คนที่ไม่ได้แก้ = คงค่าเดิม (รวม "หักเบิก" ที่ลงจากตารางค่าแรงหน้าคลังกลาง)
   const rows=on.map(e=>{const old=att.find(x=>x.employee_id===e.id),pl=plans[e.id],d=draft[e.id];
    return pl?{entity:ENT,work_date:date,employee_id:e.id,amount:pl.T,extra_amount:pl.X,deduct_amount:pl.H,note:d.note.trim()||null,deferred:pl.deferred,advance_deducted:pl.ded,updated_at:now}
     :{entity:ENT,work_date:date,employee_id:e.id,amount:A(old?.amount),extra_amount:A(old?.extra_amount),deduct_amount:A(old?.deduct_amount),note:old?.note??null,deferred:!!old?.deferred,advance_deducted:A(old?.advance_deducted),updated_at:now}});
   if(rows.length)chk(await supabase.from('staff_attendance').insert(rows));
   const ids=Object.keys(plans);
   const py=[...ids.filter(i=>plans[i].pay>0).map(i=>({entity:ENT,pay_date:date,employee_id:i,amount:plans[i].pay,note:CK})),
    ...ids.filter(i=>plans[i].off>0).map(i=>({entity:ENT,pay_date:date,employee_id:i,amount:plans[i].off,note:CK+' หักลบยอดฝากกับค้างเบิก',is_offset:true}))];
   if(py.length)chk(await supabase.from('staff_wage_payments').insert(py));
   const av=[...ids.filter(i=>plans[i].adv>0).map(i=>({entity:ENT,advance_date:date,employee_id:i,amount:plans[i].adv,payment_method:'cash',note:CK+(draft[i]?.on?' (จ่ายเกินค่าแรง)':' (รับเงินวันไม่มา)')})),
    ...ids.filter(i=>plans[i].off>0).map(i=>({entity:ENT,advance_date:date,employee_id:i,amount:-plans[i].off,payment_method:'cash',note:CK+' หักลบยอดฝากกับค้างเบิก',is_offset:true}))];
   if(av.length)chk(await supabase.from('staff_advances').insert(av));
  },'บันทึกเช็คชื่อแล้ว');};
 const addEmp=()=>{if(!nw.name.trim())return void toast.error('ใส่ชื่อพนักงาน');
  void run(async()=>{chk(await supabase.from('employees').insert({entity:ENT,name:nw.name.trim(),pay_type:'daily',rate:A(nw.rate),is_active:true}));setNw({name:'',rate:''})},'เพิ่มพนักงานแล้ว');};
 const updEmp=(e:Emp,patch:Record<string,unknown>)=>void run(async()=>{chk(await supabase.from('employees').update(patch).eq('id',e.id))},'บันทึกแล้ว');
 // ▲▼ ย้ายแถว: สลับแล้วเขียนลำดับใหม่ 10, 20, 30 … เฉพาะคนที่เปลี่ยน
 const move=(i:number,dir:number)=>{const j=i+dir;if(busy||j<0||j>=emps.length)return;const arr=[...emps];[arr[i],arr[j]]=[arr[j],arr[i]];
  setBusy(true);void (async()=>{try{for(let n=0;n<arr.length;n++)if(arr[n].sort_order!==(n+1)*10)chk(await supabase.from('employees').update({sort_order:(n+1)*10}).eq('id',arr[n].id));
   setOrdOv(Object.fromEntries(arr.map((e,n)=>[e.id,(n+1)*10])));}catch(e){toast.error('ย้ายไม่ได้: '+(e as Error).message)}finally{setBusy(false)}})();};
 const MV:React.CSSProperties={width:34,height:30,minHeight:0,padding:0,fontSize:13,lineHeight:1,borderRadius:7,border:'1px solid #d1d5db',background:'#fff',color:'#374151'};
 return <div className="expense-block wage-card">
  <h3>ค่าแรง (เช็คชื่อ) โรงลูกชิ้น</h3>
  <div className="wage-date" style={{display:'flex',alignItems:'center',gap:12,margin:'6px 0 10px'}}>
   <button type="button" aria-label="วันก่อน" disabled={busy||date<=START} onClick={()=>setDate(addDays(date,-1))} style={NAV}>◀</button>
   <input type="date" aria-label="วันที่" min={START} value={date} onChange={e=>{if(e.target.value)setDate(e.target.value)}} style={{border:'none',background:'transparent',boxShadow:'none',fontSize:18,fontWeight:700,padding:0,width:'auto',minWidth:0}}/>
   <button type="button" aria-label="วันถัดไป" disabled={busy} onClick={()=>setDate(addDays(date,1))} style={NAV}>▶</button>
  </div>
  {tooEarly&&<p className="expense-callout">นับค่าแรงหน้านี้ตั้งแต่ 1 ธ.ค. 2569</p>}
  {/* จอกว้าง (iPad) = ค่าแรง · พิเศษ · หัก · จ่าย บรรทัดเดียว · มือถือ = 2 บรรทัด (13 ธ.ค. 2569 บอสหนึ่ง "แก้เลย") */}
  <style>{`.wage-grid{display:grid;grid-template-columns:auto minmax(0,1fr) auto minmax(0,1fr);column-gap:8px;row-gap:4px;align-items:center;margin-top:6px;max-width:520px}
@media (min-width:640px){.wage-grid{grid-template-columns:auto minmax(0,1fr) auto minmax(0,1fr) auto minmax(0,1fr) auto minmax(0,1fr);max-width:760px}}`}</style>
  {prev&&shown.length>0&&!readOnly&&!tooEarly&&<label className="wage-copy" style={{display:'flex',alignItems:'center',gap:8,fontSize:16,fontWeight:600,margin:'4px 0 8px',cursor:'pointer'}}>
   <input type="checkbox" style={{width:'1.3em',height:'1.3em',margin:0}} checked={!!copy} disabled={busy} onChange={ev=>copyPrev(ev.target.checked)}/>
   เหมือนเมื่อวาน <span style={{fontWeight:400,fontSize:14,color:GRAY}}>({prevLabel}){copy?' — ตรวจแล้วกด บันทึกเช็คชื่อ':''}</span></label>}
  {!shown.length?<p className="muted">ยังไม่มีรายชื่อพนักงาน กด "จัดการพนักงาน" ด้านล่างเพื่อเพิ่ม</p>:<div className="wage-cards">
   {shown.map(e=>{const d=draft[e.id]||{on:false,w:A(e.rate),x:'',h:'',p:'',note:'',tc:false},pl=draft[e.id]?plan(e.id):null;
    const isDep=d.on&&d.p.trim()!==''&&A(d.p)===0,Tn=Math.max(0,r2(d.w+A(d.x)-A(d.h)));
    const k={color:GRAY,fontSize:14,whiteSpace:'nowrap' as const};
    return <div key={e.id} className="wage-row" style={{border:'1px solid #e5e7eb',borderRadius:10,padding:'8px 12px',marginBottom:6,background:'#fff'}}>
     <div style={{display:'flex',alignItems:'center',gap:8}}>
      <input type="checkbox" aria-label={'มา '+e.name} style={{width:'1.4em',height:'1.4em',margin:0}} checked={d.on} disabled={lock} onChange={x=>tick(e,x.target.checked)}/>
      <span className="wage-name" style={{fontWeight:700,fontSize:17,color:d.on?undefined:GRAY}}>{e.name}</span>
      <span className="wage-rate" style={{fontSize:14,color:GRAY}}>{d.on?`(${fmt(d.w)}/วัน)`:'ไม่มา'}</span>
      {d.on&&<button type="button" className="wage-dep" aria-pressed={isDep} disabled={lock} onClick={()=>upd(e.id,{p:isDep?String(Tn):'0'})}
       style={{marginLeft:'auto',height:30,minHeight:0,padding:'0 12px',fontSize:14,borderRadius:6,border:'1px solid '+(isDep?GREEN:'#d1d5db'),background:isDep?'#dcfce7':'#fff',color:isDep?GREEN:GRAY,fontWeight:isDep?700:400}}>ฝาก</button>}
      <span className="wage-bal" style={{marginLeft:d.on?6:'auto',fontSize:16}}><Bal b={pl&&!pl.err?pl.after:A(owed[e.id])}/></span>
     </div>
     {d.on&&<><div className="wage-grid">
      <span style={k}>ค่าแรง</span><span style={{textAlign:'right',fontSize:16,paddingRight:2}}>{fmt(d.w)}</span>
      <span style={k}>+ พิเศษ</span><Inp label="ค่าแรงพิเศษ" ph="0" value={d.x} onChange={v=>upd(e.id,{x:v})}/>
      <span style={k}>− หัก</span><Inp label="หัก" ph="0" value={d.h} onChange={v=>upd(e.id,{h:v})}/>
      <span style={k}>จ่าย</span><Inp label="จ่าย" value={d.p} onChange={v=>upd(e.id,{p:v})}/>
     </div>
     {(A(d.x)>0||A(d.h)>0||d.note)&&<div style={{display:'flex',alignItems:'center',gap:8,marginTop:4,maxWidth:520}}><span style={k}>หมายเหตุ</span><Inp left label="หมายเหตุ" ph="เช่น OT 2 ชม. / หยุดไม่บอก / ทำของเสียหาย" value={d.note} onChange={v=>upd(e.id,{note:v})}/></div>}
     </>}
     {!d.on&&<div style={{display:'flex',alignItems:'center',gap:8,marginTop:6,maxWidth:300}}><span style={k}>รับเงิน</span><Inp label="รับเงิน" ph="0" value={d.p} onChange={v=>upd(e.id,{p:v})}/></div>}
     {pl?.err&&<p className="expense-callout" style={{margin:'4px 0 0'}}>{pl.err}</p>}
    </div>})}
   <p style={{margin:'6px 2px'}}>รวมค่าแรงวันนี้ <b>{fmt(sumT)}</b> · จ่ายเงินสดวันนี้ <b>{fmt(sumP)}</b> · <span style={{color:GREEN}}>ฝาก <b>{fmt(sumD)}</b></span></p>
  </div>}
  {shown.length>0&&<WageSave className="save" busy={busy} locked={readOnly||tooEarly} onSave={save} any={wageAny(draft)} changed={wageSig(draft)!==orig}
   saved={att.length>0||pays.some(isCk)||advs.some(isCk)} at={wageSavedAt(att,[...pays,...advs].filter(isCk))}/>}
  {others.length>0&&<p className="muted">รายการจากหน้าคลังกลางวันนี้: {others.join(' · ')}</p>}
  <button type="button" className="expense-link" onClick={()=>setMng(!mng)}>{mng?'ปิด':'จัดการพนักงาน'}</button>
  {mng&&<><div className="expense-table"><table><thead><tr><th>ลำดับ</th><th>ชื่อ</th><th>ค่าแรง/วัน</th><th/></tr></thead><tbody>
   {emps.map((e,i)=><tr key={e.id} className={e.is_active?'':'muted'}><td><span style={{display:'inline-flex',gap:4}}><button type="button" aria-label={'เลื่อนขึ้น '+e.name} disabled={busy||readOnly||i===0} onClick={()=>move(i,-1)} style={MV}>▲</button><button type="button" aria-label={'เลื่อนลง '+e.name} disabled={busy||readOnly||i===emps.length-1} onClick={()=>move(i,1)} style={MV}>▼</button></span></td><td>{e.name}</td><td><Num value={rates[e.id]??''} onChange={v=>setRates({...rates,[e.id]:v})} w="5em"/></td>
    <td>{A(rates[e.id])!==A(e.rate)&&<button type="button" disabled={busy||readOnly} onClick={()=>updEmp(e,{rate:A(rates[e.id])})}>บันทึก</button>}<button type="button" className="expense-link" disabled={busy||readOnly} onClick={()=>updEmp(e,{is_active:!e.is_active})}>{e.is_active?'ซ่อน (ลาออก)':'เอากลับมา'}</button></td></tr>)}
  </tbody></table></div>
  <div className="expense-fields"><label>ชื่อพนักงานใหม่<input value={nw.name} onChange={e=>setNw({...nw,name:e.target.value})}/></label><label>ค่าแรง/วัน<Num value={nw.rate} onChange={v=>setNw({...nw,rate:v})}/></label></div>
  <button type="button" disabled={busy||readOnly} onClick={addEmp}>เพิ่ม</button></>}
 </div>;
}
