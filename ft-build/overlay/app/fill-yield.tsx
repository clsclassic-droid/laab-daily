'use client';
// ช่อง "ได้กี่ขวด" ของบิลลูกค้า "กรอกน้ำจิ้ม" (27 ธ.ค. 2569 บอสหนึ่ง "ก แก้เลย") — แบบเดียวกับ "ได้กี่ไม้"
// เก็บที่ ft_sales.fill_bottles ผ่าน ft_fill_bottles() · ฐานข้อมูลเพิ่มสต๊อกน้ำจิ้ม (ขวด30) + ตัดขวดเปล่าจากคลังกลางให้เอง (wh-src/sql/69)
import {useEffect,useState} from 'react';
import {toast} from 'sonner';
import {supabase,isReadOnly} from '@/src/supabase-adapter';

type Item={product:string;quantity:number};
type Fill={bottles:number;empties:number};
export const FILL_CUSTOMER='กรอกน้ำจิ้ม';
const fmt=(n:number)=>n.toLocaleString('th-TH',{maximumFractionDigits:2});

export default function FillYield({recordId,items,disabled,onFilled}:{recordId:string;items:Item[];disabled?:boolean;onFilled?:()=>void}){
 const [fill,setFill]=useState<Fill|null>(null),[draft,setDraft]=useState(''),[err,setErr]=useState(''),[busy,setBusy]=useState(false);
 const bags=items.filter(i=>i.product.startsWith('น้ำจิ้ม')&&!i.product.includes('ขวด')).reduce((n,i)=>n+Number(i.quantity||0),0);
 async function call(args:Record<string,unknown>){
  const {data,error}=await supabase.rpc('ft_fill_bottles',{p_id:recordId,...args});if(error)throw error;
  const d:any=Array.isArray(data)?data[0]:data;const f={bottles:Number(d?.bottles||0),empties:Number(d?.empties||0)};
  setFill(f);setDraft(f.bottles?String(f.bottles):'');return f;
 }
 useEffect(()=>{setErr('');call({p_save:false}).catch(e=>setErr((e as Error).message));},[recordId]);
 if(err)return <div className="stick-yield"><p className="red">ช่องได้กี่ขวด: {err}</p></div>;
 if(!fill)return <div className="stick-yield"><p className="muted">กำลังโหลดจำนวนขวด…</p></div>;
 const n=Number(draft||0),dirty=n!==fill.bottles,short=fill.bottles-fill.empties,locked=disabled||busy||isReadOnly();
 async function save(){
  if(busy)return;setBusy(true);
  try{const f=await call({p_save:true,p_qty:n});toast.success(f.bottles?'บันทึกแล้ว ได้ '+fmt(f.bottles)+' ขวด':'ลบจำนวนขวดแล้ว');onFilled?.();}
  catch(e){toast.error('บันทึกไม่ได้: '+(e as Error).message);}finally{setBusy(false);}
 }
 return <div className="stick-yield fill-yield"><strong>ได้กี่ขวด</strong>
  <label><span>น้ำจิ้ม (ขวด30) <small className="muted">(ใช้ {fmt(bags)} แกลลอน)</small></span>
   <input aria-label="ได้กี่ขวด" inputMode="numeric" value={draft} disabled={locked} placeholder="ขวด" onChange={e=>setDraft(e.target.value.replace(/[^0-9]/g,''))}/>
   <small className="muted">{n>0&&bags>0?fmt(Math.round(n/bags*10)/10)+' ขวด/แกลลอน':''}</small></label>
  {(dirty||short>0)&&<button type="button" className="stick-save" disabled={locked} onClick={save}>{busy?'กำลังบันทึก…':dirty?'บันทึกจำนวนขวด':'ตัดขวดเปล่าอีกครั้ง'}</button>}
  {!dirty&&short>0&&<small className="red">ขวดเปล่าในคลังกลางไม่พอ ตัดได้ {fmt(fill.empties)} ขาด {fmt(short)} ขวด — ลงซื้อขวดเปล่าแล้วกดตัดอีกครั้ง</small>}
  <small className="muted">เข้าสต๊อกน้ำจิ้มขวดที่โรงงาน และตัดขวดเปล่าจากคลังกลางให้เอง</small>
 </div>;
}
