'use client';
// การ์ดค่าแรงโรงลูกชิ้น (11 ธ.ค. 2569 บอสหนึ่ง "แก้เลย") — แบบเดียวกับการ์ดค่าแรงซัน/เกด
// ใช้ตารางเดียวกับตารางค่าแรงหน้าคลังกลาง (staff_attendance / staff_wage_payments / staff_advances, entity FT)
// ลงบัญชีโดย trigger ft_wage_post ในฐานข้อมูล (ใบ FT-YYMMDD-W/X/Y) — หน้านี้แค่บันทึกข้อมูล
import {Fragment,useEffect,useState} from 'react';
import {toast} from 'sonner';
import {supabase} from '@/src/supabase-adapter';
const ENT='FT',START='2026-12-01';
const A=(v:unknown)=>{const n=Number(String(v??'').replace(/,/g,''));return Number.isFinite(n)?n:0};
const r2=(n:number)=>Math.round(n*100)/100;
const fmt=(n:number)=>n.toLocaleString('th-TH',{minimumFractionDigits:0,maximumFractionDigits:2});
function chk<T>(r:{data:T;error:any}):T{if(r.error)throw Error(r.error.message);return r.data}
// ดึงทีละ 1,000 แถวจนครบ แล้วนับเทียบจำนวนจริง (Supabase ตัดเหลือ 1,000 แถวโดยไม่เตือน)
async function fetchAll(table:string,sel:string,f:(q:any)=>any):Promise<any[]>{
 const {count,error}=await f(supabase.from(table).select('id',{count:'exact',head:true}));if(error)throw Error(error.message);
 if(typeof count!=='number')throw Error(`นับแถว ${table} ไม่ได้`);
 const out:any[]=[];for(let from=0;from<count;from+=1000)out.push(...chk(await f(supabase.from(table).select(sel)).order('id').range(from,from+999)) as any[]);
 if(out.length!==count)throw Error(`โหลด ${table} ไม่ครบ (${out.length}/${count})`);return out;
}
type Emp={id:string;name:string;rate:number;is_active:boolean};
type Day={emps:Emp[];att:any[];pays:any[];advs:any[];owed:Record<string,number>;advOwed:Record<string,number>;depOwed:Record<string,number>};
async function loadDay(date:string):Promise<Day>{
 const [emps,att,pays,advs,defAll,payAll,advAll,dedAll]=await Promise.all([
  supabase.from('employees').select('id,name,rate,is_active').eq('entity',ENT).order('name').then(chk),
  supabase.from('staff_attendance').select('id,employee_id,amount,extra_amount,deferred,advance_deducted').eq('entity',ENT).eq('work_date',date).then(chk),
  supabase.from('staff_wage_payments').select('id,employee_id,amount,note,created_at').eq('entity',ENT).eq('pay_date',date).order('created_at').then(chk),
  supabase.from('staff_advances').select('id,employee_id,amount,payment_method,note').eq('entity',ENT).eq('advance_date',date).then(chk),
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
 return {emps:emps as Emp[],att:att as any[],pays:pays as any[],advs:advs as any[],owed,advOwed,depOwed};
}
// รายการเงินที่ปุ่ม "จ่ายแล้ว" สร้างเอง (12 ธ.ค. 2569) — ติดป้ายหมายเหตุ ไว้ลบ/สร้างใหม่ทุกครั้งที่บันทึกเช็คชื่อ
const CK='เช็คชื่อ',isCk=(x:any)=>String(x?.note||'').startsWith(CK);
// ค่าแรงพิเศษ (13 ธ.ค. 2569 บอสหนึ่ง "ก แก้เลย"): amount ในฐานข้อมูล = ค่าแรง + พิเศษ (ยอดรวมของวัน) · extra_amount = ส่วนพิเศษ
type Dr={on:boolean;amt:string;ex:string;mode:''|'paid'|'def';paid:string;tc:boolean};
const tot=(d?:Dr)=>d?r2(A(d.amt)+A(d.ex)):0;
function PayInp({value,onChange}:{value:string;onChange:(v:string)=>void}){
 return <input inputMode="decimal" aria-label="จ่ายวันนี้" value={value} style={{width:'6em',textAlign:'right'}} onChange={e=>onChange(e.target.value.replace(/[^\d.,-]/g,''))}/>;
}
function Num({value,onChange,w,label}:{value:string;onChange:(v:string)=>void;w?:string;label?:string}){
 return <input inputMode="decimal" aria-label={label} value={value} style={{width:w||'6em',textAlign:'right'}} onChange={e=>onChange(e.target.value.replace(/[^\d.,]/g,''))}/>;
}
export default function WageCard({today,readOnly}:{today:string;readOnly?:boolean}){
 const [date,setDate]=useState(today<START?START:today),[day,setDay]=useState<Day|null>(null),[err,setErr]=useState(''),[busy,setBusy]=useState(false);
 const [draft,setDraft]=useState<Record<string,Dr>>({}),[payAmt,setPayAmt]=useState<Record<string,string>>({});
 const [advFor,setAdvFor]=useState(''),[advAmt,setAdvAmt]=useState(''),[rowAdv,setRowAdv]=useState(''),[rowAmt,setRowAmt]=useState(''),[mng,setMng]=useState(false),[nw,setNw]=useState({name:'',rate:''}),[rates,setRates]=useState<Record<string,string>>({});
 async function reload(d=date){setErr('');try{const x=await loadDay(d);setDay(x);
  const dr:Record<string,Dr>={};
  for(const e of x.emps){const a=x.att.find(t=>t.employee_id===e.id);
   const ckP=r2(x.pays.filter(p=>p.employee_id===e.id&&isCk(p)).reduce((t,p)=>t+A(p.amount),0)),ckA=r2(x.advs.filter(v=>v.employee_id===e.id&&isCk(v)).reduce((t,v)=>t+A(v.amount),0));
   if(!a){dr[e.id]={on:false,amt:String(A(e.rate)||''),ex:'',mode:'',paid:'',tc:false};continue;}
   const W=A(a.amount),X=Math.min(Math.max(A(a.extra_amount),0),W),am=String(r2(W-X)),ex=X?String(X):'',ded=Math.min(A(a.advance_deducted),W);
   dr[e.id]=a.deferred?(ckP>0?{on:true,amt:am,ex,mode:'paid',paid:String(ckP),tc:false}:{on:true,amt:am,ex,mode:'def',paid:'',tc:false})
    :{on:true,amt:am,ex,mode:'paid',paid:ded>=W-0.004?'0':String(r2(W-ded+ckP+ckA)),tc:false};}
  setDraft(dr);setPayAmt({});setRates(Object.fromEntries(x.emps.map(e=>[e.id,String(A(e.rate)||'')])));
 }catch(e){setErr('โหลดค่าแรงไม่ได้: '+(e as Error).message)}}
 useEffect(()=>{void reload(date)},[date]);
 const run=async(fn:()=>Promise<void>,ok:string)=>{setBusy(true);try{await fn();toast.success(ok);await reload();}catch(e){toast.error('บันทึกไม่ได้: '+(e as Error).message)}finally{setBusy(false)}};
 if(err)return <div className="expense-block"><p className="expense-callout">{err}</p><button type="button" onClick={()=>void reload()}>ลองอีกครั้ง</button></div>;
 if(!day)return <p className="muted">กำลังโหลดค่าแรง…</p>;
 const {emps,att,pays,advs,owed,advOwed,depOwed}=day;
 const shown=emps.filter(e=>e.is_active||att.some(a=>a.employee_id===e.id));
 const set=(id:string,k:string,v:unknown)=>setDraft({...draft,[id]:{...draft[id],[k]:v,tc:true}});
 const tick=(id:string,on:boolean)=>setDraft({...draft,[id]:{...draft[id],on,mode:'',paid:'',tc:true}});   // ติ๊กมา: ยังไม่เลือกจ่าย/ฝาก
 // ยอดก่อนเช็คชื่อวันนี้ (ไม่นับรายการที่เช็คชื่อวันนี้สร้าง) ไว้คิดว่ายอดที่จ่ายไปหักอะไร
 const base=(id:string)=>{const a=att.find(x=>x.employee_id===id),ckP=pays.filter(p=>p.employee_id===id&&isCk(p)).reduce((t,p)=>t+A(p.amount),0),ckA=advs.filter(v=>v.employee_id===id&&isCk(v)).reduce((t,v)=>t+A(v.amount),0);
  return {dep:r2(A(depOwed[id])-(a?.deferred?A(a.amount):0)+ckP),adv:r2(A(advOwed[id])-ckA+(a&&!a.deferred?Math.min(A(a.advance_deducted),A(a.amount)):0))};};
 /* จ่ายแล้ว → กรอกยอดที่จ่าย (12 ธ.ค. 2569 บอสหนึ่ง "แก้เลย"): เท่าค่าแรง = จ่ายครบ · น้อยกว่า = ที่เหลือเข้ายอดฝาก
    มากกว่า = ส่วนเกินหักยอดฝากก่อน ที่เหลือเป็นค้างเบิก · 0 หรือ - = หักค้างเบิก (ค้างเบิกไม่พอ ส่วนที่เหลือเข้ายอดฝาก) */
 const plan=(id:string)=>{const d=draft[id],W=tot(d),b=base(id);
  if(d.mode==='def')return {deferred:true,ded:0,pay:0,adv:0,text:`ฝากทั้งหมด ${fmt(W)}`};
  const s=d.paid.trim();if(s==='')return {err:'ใส่ยอดที่จ่าย'};
  if(s==='-'||A(s)===0){const V=Math.max(0,b.adv);
   if(V<=0.004)return {deferred:true,ded:0,pay:0,adv:0,text:`ไม่มีค้างเบิก → เข้ายอดฝาก ${fmt(W)}`};
   return {deferred:false,ded:W,pay:0,adv:0,text:V>=W-0.004?`หักค้างเบิก ${fmt(W)}`:`หักค้างเบิก ${fmt(V)} · เข้ายอดฝาก ${fmt(r2(W-V))}`};}
  const P=A(s);if(P<0)return {err:'ยอดจ่ายติดลบไม่ได้'};
  if(Math.abs(P-W)<0.005)return {deferred:false,ded:0,pay:0,adv:0,text:'จ่ายครบ'};
  if(P<W)return {deferred:true,ded:0,pay:r2(P),adv:0,text:`จ่าย ${fmt(P)} · เข้ายอดฝาก ${fmt(r2(W-P))}`};
  const E=r2(P-W),fromDep=r2(Math.min(Math.max(b.dep,0),E)),adv=r2(E-fromDep);
  return {deferred:false,ded:0,pay:fromDep,adv,text:`จ่ายเกิน ${fmt(E)}`+(fromDep?` · หักยอดฝาก ${fmt(fromDep)}`:'')+(adv?` · เป็นค้างเบิก ${fmt(adv)}`:'')};};
 const shownBal=(id:string)=>{let dep=A(depOwed[id]),adv=A(advOwed[id]);if(adv<0){dep=r2(dep-adv);adv=0;}if(dep<0){adv=r2(adv-dep);dep=0;}return {dep,adv};};
 const sumOn=r2(shown.reduce((t,e)=>t+(draft[e.id]?.on?tot(draft[e.id]):0),0)),sumEx=r2(shown.reduce((t,e)=>t+(draft[e.id]?.on?A(draft[e.id].ex):0),0));
 const empName=(id:string)=>emps.find(e=>e.id===id)?.name||'?';
 const owing=emps.filter(e=>A(owed[e.id])>0.004),owesShop=emps.filter(e=>A(owed[e.id])<-0.004);
 const tooEarly=date<START,lock=busy||readOnly||tooEarly;
 const save=()=>{const on=shown.filter(e=>draft[e.id]?.on);
  const bad=on.find(e=>!(A(draft[e.id].amt)>0));if(bad)return void toast.error(`ใส่ค่าแรงของ ${bad.name}`);
  const nomode=on.find(e=>draft[e.id].tc&&!draft[e.id].mode);if(nomode)return void toast.error(`กด "จ่ายแล้ว" หรือ "ฝากไว้" ของ ${nomode.name}`);
  const plans:Record<string,any>={};for(const e of on)if(draft[e.id].tc){const pl=plan(e.id);if(pl.err)return void toast.error(`${e.name}: ${pl.err}`);plans[e.id]=pl;}
  const touched=shown.filter(e=>draft[e.id]?.tc).map(e=>e.id);
  void run(async()=>{
   // ลบรายการเงินที่เช็คชื่อเคยสร้างของคนที่แก้ แล้วสร้างใหม่ตามยอดที่จ่าย (กดบันทึกซ้ำไม่ซ้ำซ้อน)
   if(touched.length){chk(await supabase.from('staff_wage_payments').delete().eq('entity',ENT).eq('pay_date',date).in('employee_id',touched).like('note',CK+'%'));
    chk(await supabase.from('staff_advances').delete().eq('entity',ENT).eq('advance_date',date).in('employee_id',touched).like('note',CK+'%'));}
   chk(await supabase.from('staff_attendance').delete().eq('entity',ENT).eq('work_date',date));
   const now=new Date().toISOString();
   // คนที่ไม่ได้แก้ = คงค่าเดิม (รวม "หักเบิก" ที่ลงจากตารางค่าแรงหน้าคลังกลาง)
   const rows=on.map(e=>{const old=att.find(x=>x.employee_id===e.id),amt=tot(draft[e.id]),extra_amount=r2(A(draft[e.id].ex)),pl=plans[e.id];
    return pl?{entity:ENT,work_date:date,employee_id:e.id,amount:amt,extra_amount,deferred:pl.deferred,advance_deducted:pl.ded,updated_at:now}
     :{entity:ENT,work_date:date,employee_id:e.id,amount:amt,extra_amount,deferred:!!old?.deferred,advance_deducted:old?.deferred?0:Math.min(A(old?.advance_deducted),amt),updated_at:now}});
   if(rows.length)chk(await supabase.from('staff_attendance').insert(rows));
   const py=on.filter(e=>plans[e.id]?.pay>0).map(e=>({entity:ENT,pay_date:date,employee_id:e.id,amount:plans[e.id].pay,note:CK}));
   if(py.length)chk(await supabase.from('staff_wage_payments').insert(py));
   const av=on.filter(e=>plans[e.id]?.adv>0).map(e=>({entity:ENT,advance_date:date,employee_id:e.id,amount:plans[e.id].adv,payment_method:'cash',note:CK+' (จ่ายเกินค่าแรง)'}));
   if(av.length)chk(await supabase.from('staff_advances').insert(av));
  },'บันทึกเช็คชื่อแล้ว');};
 const payBack=(e:Emp)=>{const v=A(payAmt[e.id]??owed[e.id]);if(!(v>0))return void toast.error('ใส่ยอดที่จ่าย');
  if(v>A(owed[e.id])+0.004)return void toast.error(`${e.name} ค้างอยู่แค่ ${fmt(owed[e.id])} บาท`);
  if(!confirm(`จ่ายค่าแรงที่ฝากไว้ให้ ${e.name} ${fmt(v)} บาท จากเงินสดโรงลูกชิ้นวันนี้?`))return;
  void run(async()=>{chk(await supabase.from('staff_wage_payments').insert({entity:ENT,pay_date:date,employee_id:e.id,amount:v}))},'บันทึกจ่ายที่ฝากแล้ว');};
 const delPay=(p:any)=>{if(!confirm('ลบรายการจ่ายที่ฝากนี้?'))return;void run(async()=>{chk(await supabase.from('staff_wage_payments').delete().eq('id',p.id))},'ลบแล้ว');};
 // เบิกเงิน: ส่วนที่ไม่เกินค่าแรงที่ฝากไว้ = จ่ายที่ฝาก · ส่วนที่เกิน = เบิกล่วงหน้า (ลูกหนี้ 1032-FT) — เหมือนซัน/เกด
 const addAdv=()=>{const e=emps.find(x=>String(x.id)===advFor),v=A(advAmt);
  if(!e)return void toast.error('เลือกพนักงานที่เบิก');if(!(v>0))return void toast.error('ใส่จำนวนเงินที่เบิก');
  const dep=Math.max(0,A(owed[e.id])),fromDep=r2(Math.min(dep,v)),adv=r2(v-fromDep);
  if(!confirm(`${e.name} เบิก ${fmt(v)} บาท จากเงินสดโรงลูกชิ้นวันนี้?`+(fromDep?`\n· ${fmt(fromDep)} = จ่ายค่าแรงที่ฝากไว้`:'')+(adv?`\n· ${fmt(adv)} = เบิกล่วงหน้า (หักคืนวันหลังด้วย "มา·หักเบิก" ที่ตารางค่าแรงหน้าคลังกลาง)`:'')))return;
  void run(async()=>{
   if(fromDep)chk(await supabase.from('staff_wage_payments').insert({entity:ENT,pay_date:date,employee_id:e.id,amount:fromDep}));
   if(adv)chk(await supabase.from('staff_advances').insert({entity:ENT,advance_date:date,employee_id:e.id,amount:adv,payment_method:'cash',note:'หน้าโรงลูกชิ้น'}));
   setAdvFor('');setAdvAmt('');
  },'บันทึกเบิกเงินแล้ว');};
 // เบิกเพิ่ม (ปุ่มในแถวพนักงาน): ลงเป็นเบิกล่วงหน้าทั้งก้อน → ขึ้นในคอลัมน์ "ค้างเบิก" (ไม่หักจากยอดฝากอัตโนมัติ)
 const addRowAdv=(e:Emp)=>{const v=A(rowAmt);if(!(v>0))return void toast.error('ใส่จำนวนเงินที่เบิก');
  if(!confirm(`${e.name} เบิกเพิ่ม ${fmt(v)} บาท จากเงินสดโรงลูกชิ้นวันนี้?\n· ขึ้นเป็น "ค้างเบิก" (หักคืนวันหลังด้วย "มา·หักเบิก" ที่ตารางค่าแรงหน้าคลังกลาง)`))return;
  void run(async()=>{chk(await supabase.from('staff_advances').insert({entity:ENT,advance_date:date,employee_id:e.id,amount:v,payment_method:'cash',note:'หน้าโรงลูกชิ้น (เบิกเพิ่ม)'}));setRowAdv('');setRowAmt('')},'บันทึกเบิกเพิ่มแล้ว');};
 const delAdv=(a:any)=>{if(!confirm('ลบรายการเบิกล่วงหน้านี้?'))return;void run(async()=>{chk(await supabase.from('staff_advances').delete().eq('id',a.id))},'ลบแล้ว');};
 const addEmp=()=>{if(!nw.name.trim())return void toast.error('ใส่ชื่อพนักงาน');
  void run(async()=>{chk(await supabase.from('employees').insert({entity:ENT,name:nw.name.trim(),pay_type:'daily',rate:A(nw.rate),is_active:true}));setNw({name:'',rate:''})},'เพิ่มพนักงานแล้ว');};
 const updEmp=(e:Emp,patch:Record<string,unknown>)=>void run(async()=>{chk(await supabase.from('employees').update(patch).eq('id',e.id))},'บันทึกแล้ว');
 const seg=(on:boolean)=>({fontWeight:on?700:400,background:on?'var(--blue,#1d4ed8)':'transparent',color:on?'#fff':'inherit'});
 return <div className="expense-block wage-card">
  <h3>ค่าแรง (เช็คชื่อ) โรงลูกชิ้น</h3>
  <label className="expense-date">วันที่<input type="date" min={START} value={date} onChange={e=>{if(e.target.value)setDate(e.target.value)}}/></label>
  {tooEarly&&<p className="expense-callout">นับค่าแรงหน้านี้ตั้งแต่ 1 ธ.ค. 2569</p>}
  {!shown.length?<p className="muted">ยังไม่มีรายชื่อพนักงาน กด "จัดการพนักงาน" ด้านล่างเพื่อเพิ่ม</p>:
  <div className="expense-table"><table style={{tableLayout:'fixed',width:'100%'}}><colgroup><col style={{width:'16%'}}/><col style={{width:'7%'}}/><col style={{width:'12%'}}/><col style={{width:'11%'}}/><col style={{width:'11%'}}/><col style={{width:'11%'}}/><col/></colgroup><thead><tr><th>ชื่อ</th><th>มา</th><th>ค่าแรง</th><th>พิเศษ</th><th>ยอดฝาก</th><th>ค้างเบิก</th><th>วันนี้</th></tr></thead><tbody>
   {shown.map(e=>{const d=draft[e.id]||{on:false,amt:'',ex:'',mode:'',paid:'',tc:false},bal=shownBal(e.id),pl=d.on&&d.mode==='paid'?plan(e.id):null;return <Fragment key={e.id}><tr className={d.on?'':'muted'}><td><span className="wage-name">{e.name}</span>{A(e.rate)>0&&<span className="wage-rate" style={{display:'block',fontSize:'0.75em',color:'var(--muted,#6b7280)',fontWeight:400}}>({fmt(A(e.rate))}/วัน)</span>}</td>
    <td><input type="checkbox" style={{width:'1.4em',height:'1.4em'}} checked={d.on} disabled={lock} onChange={x=>tick(e.id,x.target.checked)}/></td>
    <td>{d.on?<Num value={d.amt} onChange={v=>set(e.id,'amt',v)} w="100%"/>:''}</td>
    <td>{d.on?<Num value={d.ex} onChange={v=>set(e.id,'ex',v)} w="100%" label="ค่าแรงพิเศษ"/>:''}</td>
    <td>{bal.dep>0.004?<b>{fmt(bal.dep)}</b>:''}</td>
    <td>{bal.adv>0.004?<b>{fmt(bal.adv)}</b>:''}</td>
    <td><span style={{display:'inline-flex',gap:4,flexWrap:'wrap'}}>{d.on&&<><button type="button" disabled={lock} style={seg(d.mode==='paid')} onClick={()=>setDraft({...draft,[e.id]:{...d,mode:'paid',paid:d.mode==='paid'?d.paid:String(tot(d)),tc:true}})}>จ่ายแล้ว</button><button type="button" disabled={lock} style={seg(d.mode==='def')} onClick={()=>setDraft({...draft,[e.id]:{...d,mode:'def',tc:true}})}>ฝากไว้</button></>}
     <button type="button" disabled={lock} style={seg(rowAdv===e.id)} onClick={()=>{setRowAdv(rowAdv===e.id?'':e.id);setRowAmt('')}}>เบิกเพิ่ม</button></span></td></tr>
    {pl&&<tr className="wage-pay"><td colSpan={7}><span style={{display:'inline-flex',gap:6,alignItems:'center',flexWrap:'wrap'}}>{e.name} จ่ายวันนี้ <PayInp value={d.paid} onChange={v=>set(e.id,'paid',v)}/> บาท {A(d.ex)>0&&<span className="muted">(ค่าแรง+พิเศษ = {fmt(tot(d))})</span>} <span className={pl.err?'expense-callout':'muted'}>→ {pl.err||pl.text}</span></span></td></tr>}
    {rowAdv===e.id&&<tr><td colSpan={7}><span style={{display:'inline-flex',gap:6,alignItems:'center',flexWrap:'wrap'}}>{e.name} เบิกเพิ่ม <Num value={rowAmt} onChange={setRowAmt} w="6em"/> บาท <button type="button" disabled={lock} onClick={()=>addRowAdv(e)}>ยืนยันเบิก</button><button type="button" className="expense-link" onClick={()=>{setRowAdv('');setRowAmt('')}}>ยกเลิก</button></span></td></tr>}</Fragment>})}
  </tbody><tfoot><tr><td colSpan={2}>รวมค่าแรงวันนี้</td><td colSpan={2}><b>{fmt(sumOn)}</b>{sumEx>0&&<span className="muted"> (พิเศษ {fmt(sumEx)})</span>}</td><td/><td/><td/></tr></tfoot></table></div>}
  {shown.length>0&&<button type="button" className="save" disabled={lock} onClick={save}>{busy?'กำลังบันทึก…':'บันทึกเช็คชื่อ'}</button>}
  {(owing.length>0||pays.length>0)&&<><h3>ค่าแรงที่ฝากไว้ (ค้างจ่าย ถึงวันนี้)</h3><div className="expense-table"><table><tbody>
   {owing.map(e=><tr key={e.id}><td>{e.name}</td><td><b>{fmt(owed[e.id])}</b></td><td><Num value={payAmt[e.id]??String(owed[e.id])} onChange={v=>setPayAmt({...payAmt,[e.id]:v})} w="5em"/></td><td><button type="button" disabled={lock} onClick={()=>payBack(e)}>จ่ายที่ฝาก</button></td></tr>)}
   {pays.filter(p=>!isCk(p)).map(p=><tr key={p.id} className="muted"><td>จ่ายแล้ววันนี้ · {empName(p.employee_id)}</td><td>{fmt(A(p.amount))}</td><td/><td><button type="button" className="expense-link" disabled={lock} onClick={()=>delPay(p)}>ลบ</button></td></tr>)}
  </tbody></table></div></>}
  <h3>เบิกเงิน</h3>
  {advs.some(a=>!isCk(a))&&<div className="expense-table"><table><tbody>{advs.filter(a=>!isCk(a)).map(a=><tr key={a.id} className="muted"><td>เบิกล่วงหน้าวันนี้ · {empName(a.employee_id)}</td><td>{fmt(A(a.amount))}</td><td><button type="button" className="expense-link" disabled={lock} onClick={()=>delAdv(a)}>ลบ</button></td></tr>)}</tbody></table></div>}
  <div className="expense-fields"><label>พนักงาน<select value={advFor} onChange={x=>setAdvFor(x.target.value)}><option value="">เลือก…</option>{emps.filter(e=>e.is_active).map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
   <label>จำนวนเงิน<Num value={advAmt} onChange={setAdvAmt}/></label></div>
  <button type="button" disabled={lock} onClick={addAdv}>เบิก</button>
  {owesShop.length>0&&<p className="muted">ติดเงินโรงงาน (เบิกล่วงหน้ายังไม่หักคืน): {owesShop.map(e=>`${e.name} ${fmt(-A(owed[e.id]))}`).join(' · ')}</p>}
  <p className="muted">ติ๊ก "มา" (มีเงินเพิ่ม เช่น OT ใส่ช่อง "พิเศษ" — คิดรวมกับค่าแรง) แล้วกด "จ่ายแล้ว" ใส่ยอดที่จ่ายจริง: เท่าค่าแรง = จ่ายครบ · น้อยกว่า = ที่เหลือเข้ายอดฝาก · มากกว่า = หักยอดฝากก่อน ที่เหลือเป็นค้างเบิก · 0 หรือ - = หักค้างเบิก · "ฝากไว้" = ไม่จ่ายเลย ฝากทั้งหมด · แล้วกดบันทึกเช็คชื่อ · วันที่มารับ กด "จ่ายที่ฝาก" ไม่นับเป็นรายจ่ายซ้ำ · ลงบัญชีให้อัตโนมัติ</p>
  <button type="button" className="expense-link" onClick={()=>setMng(!mng)}>{mng?'ปิด':'จัดการพนักงาน'}</button>
  {mng&&<><div className="expense-table"><table><thead><tr><th>ชื่อ</th><th>ค่าแรง/วัน</th><th/></tr></thead><tbody>
   {emps.map(e=><tr key={e.id} className={e.is_active?'':'muted'}><td>{e.name}</td><td><Num value={rates[e.id]??''} onChange={v=>setRates({...rates,[e.id]:v})} w="5em"/></td>
    <td>{A(rates[e.id])!==A(e.rate)&&<button type="button" disabled={busy||readOnly} onClick={()=>updEmp(e,{rate:A(rates[e.id])})}>บันทึก</button>}<button type="button" className="expense-link" disabled={busy||readOnly} onClick={()=>updEmp(e,{is_active:!e.is_active})}>{e.is_active?'ซ่อน (ลาออก)':'เอากลับมา'}</button></td></tr>)}
  </tbody></table></div>
  <div className="expense-fields"><label>ชื่อพนักงานใหม่<input value={nw.name} onChange={e=>setNw({...nw,name:e.target.value})}/></label><label>ค่าแรง/วัน<Num value={nw.rate} onChange={v=>setNw({...nw,rate:v})}/></label></div>
  <button type="button" disabled={busy||readOnly} onClick={addEmp}>เพิ่ม</button></>}
 </div>;
}
