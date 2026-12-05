'use client';
import {productName,productUnit,productActive,productMode} from '@/lib/product-settings';
import {productColorStyle} from '@/lib/product-colors';
import {Save,X} from 'lucide-react';
import {useEffect,useRef,useState} from 'react';
import CustomerCombobox from './customer-combobox';
import {draftRecord,updateDraft,type Draft,type Entry} from '@/lib/record-draft';
import {basePrices,customerPrices,freeCustomer,type Business} from '@/lib/business';
export default function InlineSaleRow({colSpan=5,products=Object.keys(basePrices),visibleProducts=products,draft,business,names,disabled,saving,saveError,autoSave=false,matrixProducts,onSave,onChange,onRemove}:{autoSave?:boolean;matrixProducts?:string[];colSpan?:number;products?:string[];visibleProducts?:string[];draft:Draft;business:Business;names:string[];disabled:boolean;saving:boolean;saveError?:string;onSave:()=>void;onChange:(draft:Draft)=>void;onRemove:()=>void}){
const label=(p:string)=>productName(p,business),unit=(p:string)=>productUnit(p,business);
 const f=draft.fields;
 /* autoSave: ช่องจ่ายเท่ายอดขายเอง (จนกว่าจะแก้ช่องจ่ายเอง) · บันทึกเมื่อออกจากแถว */
 const [paidTouched,setPaidTouched]=useState(false);
 const change=(key:string,value:string)=>{if(key==='paid')setPaidTouched(true);const next=updateDraft(draft,key,value,business);if(autoSave&&!paidTouched&&key!=='paid')next.fields={...next.fields,paid:Number(next.fields.total||0)<0?'0':next.fields.total};/* 5 ธ.ค. 69: ยอดขายติดลบ (ของคืน) ไม่เติมช่องจ่าย — ฐานข้อมูลไม่รับจ่ายติดลบ */onChange(next);};
 const ready=!!f.customer.trim()&&products.some(p=>{const n=Number(f['q:'+p]||0);return Number.isFinite(n)&&n!==0;});
 const rowRef=useRef<HTMLTableRowElement|null>(null),subRef=useRef<HTMLTableRowElement|null>(null);const inside=(el:Element|null)=>!!el&&(!!rowRef.current?.contains(el)||!!subRef.current?.contains(el));const latest=useRef({ready,onSave,saving,disabled,saveError});latest.current={ready,onSave,saving,disabled,saveError};
 const lastTried=useRef('');
 /* 5 ธ.ค. 69 บอสหนึ่ง "แก้เลย" 15:19: ปุ่ม ± สลับเครื่องหมายช่องจำนวน/จ่ายที่กรอกล่าสุด (แป้นตัวเลข iPhone ไม่มีเครื่องหมายลบ) */
 const lastIn=useRef<HTMLInputElement|null>(null);
 const track=(e:any)=>{const t=e.target as HTMLInputElement;if(t&&t.dataset&&t.dataset.k)lastIn.current=t;};
 const flip=()=>{const el=lastIn.current;if(!el||!el.dataset.k)return;const k=el.dataset.k;const v=String(f[k]??'').trim();if(v===''||Number(v)===0){el.focus();return;}const nv=v.startsWith('-')?v.slice(1):'-'+v;change(k,nv);setTimeout(()=>el.focus(),0);};
 const pm=<button type="button" className="mx-pm" aria-label="สลับเครื่องหมายบวก/ลบ ช่องที่กรอกล่าสุด" title="สลับ + / − ช่องจำนวนหรือจ่ายที่กรอกล่าสุด" disabled={disabled||saving} onMouseDown={e=>e.preventDefault()} onClick={flip}>±</button>;
 useEffect(()=>{if(!autoSave)return;const rows=[rowRef.current,subRef.current].filter(Boolean) as HTMLElement[];if(!rows.length)return;let timer:any;
  const out=()=>{clearTimeout(timer);timer=setTimeout(()=>{const l=latest.current;if(inside(document.activeElement))return;if(!l.ready||l.saving||l.disabled)return;const key=JSON.stringify(draft.fields);if(l.saveError&&lastTried.current===key)return;lastTried.current=key;l.onSave();},350);};
  rows.forEach(r=>r.addEventListener('focusout',out));return()=>{rows.forEach(r=>r.removeEventListener('focusout',out));clearTimeout(timer);};},[autoSave,draft.fields,!!matrixProducts]);
 const locked=disabled||saving;const rates={...customerPrices(f.date,f.priceGroup,business,f.customer),...(draft.record.unitPrices||{})};const free=freeCustomer(f.customer,business);
 const rowProducts=Array.from(new Set([...visibleProducts,...products.filter(p=>Number(f['q:'+p]||0)!==0)]));
 function setRate(product:string,value:string){const nextRates={...rates};if(value==='')delete nextRates[product];else nextRates[product]=Number(value);const total=Math.round((Object.entries(nextRates).reduce((sum,[p,price])=>sum+Number(f['q:'+p]||0)*price,0)+Number(f.ship||0)+Number(draft.record.otherAmount||0))*100)/100;onChange({...draft,record:{...draft.record,unitPrices:nextRates},fields:{...f,total:String(total)}});}
 const amount=(value:string)=>Number(value||0).toLocaleString('th-TH',{maximumFractionDigits:2});
 /* 5 ธ.ค. 69: แถวกรอกเป็นแถวหนึ่งของตาราง ช่องตรงคอลัมน์สินค้า (โหมด autoSave + ตาราง) */
 if(autoSave&&matrixProducts){const std=customerPrices(f.date,f.priceGroup,business,f.customer);const missing=free?[]:products.filter(p=>Number(f['q:'+p]||0)!==0&&!Number.isFinite(std[p]));const paidN=Number(f.paid||0),totalN=Number(f.total||0);
  return <><tr ref={rowRef} onFocusCapture={track} className="inline-sale-draft mx-draft" id={'draft-'+draft.record.id}>
   <td className="mx-cust"><CustomerCombobox value={f.customer} names={names} disabled={locked} onChange={name=>change('customer',name)}/></td>
   {matrixProducts.map(p=><td key={p} className="matrix-quantity product-shade mx-prod" style={productColorStyle(p)}><span className="mx-rate">{free?'×0':Number.isFinite(std[p])?'×'+amount(String(rates[p]??0)):'ยังไม่ตั้งราคา'}</span><input className="mx-in" aria-label={'จำนวน '+label(p)} type="number" step="any" inputMode="decimal" placeholder="" value={f['q:'+p]||''} disabled={locked} data-k={'q:'+p} onChange={e=>change('q:'+p,e.target.value)}/></td>)}
   <td data-label="ยอดขาย" className="mx-money">{amount(f.total)}</td>
   <td data-label="จ่าย" className="mx-money">{amount(f.paid)}</td>
   <td data-label="ค้าง" className="mx-money">{amount(String(Math.round((totalN-paidN)*100)/100))}</td>{Array.from({length:Math.max(0,colSpan-matrixProducts.length-4)},(_,i)=><td key={'x'+i} className={i===0?'ship-cell mx-money':''}>{i===0&&Number(f.ship||0)?amount(f.ship):''}</td>)}
  </tr><tr ref={subRef} onFocusCapture={track} className="inline-sale-draft mx-draft-sub">
   <td className="mx-cust"><div className="mx-sub"><select aria-label="ราคาที่ใช้แถวใหม่" value={f.priceGroup} disabled={locked} onChange={e=>change('priceGroup',e.target.value)}><option value="retail">ปลีก</option><option value="wholesale">ส่ง</option></select><label>ค่าส่ง<input className="mx-ship" aria-label="ค่าส่งแถวใหม่" type="number" step="0.01" min="0" inputMode="decimal" placeholder="0" value={f.ship==='0'?'':f.ship||''} disabled={locked||free} onChange={e=>change('ship',e.target.value)}/></label></div></td>
   <td colSpan={matrixProducts.length}><div className="mx-sub mx-sub-wide">{missing.map(p=><label key={p} className="mx-price">ราคา {label(p)} ×<input aria-label={'ราคาต่อหน่วย '+p} type="number" inputMode="decimal" min="0" step="any" placeholder="ราคา" value={rates[p]??''} disabled={locked} onChange={e=>setRate(p,e.target.value)}/></label>)}<span className="mx-total">ยอดขาย <b>{amount(f.total)}</b></span><label>จ่าย<input className="mx-paid" aria-label="จ่ายแถวใหม่" type="number" step="0.01" inputMode="decimal" placeholder="0" value={f.paid==='0'?'':f.paid} disabled={locked} data-k="paid" onChange={e=>change('paid',e.target.value)}/></label>{pm}<label className="mx-note">หมายเหตุ<input aria-label="หมายเหตุแถวใหม่" value={f.note} disabled={locked} onChange={e=>change('note',e.target.value)}/></label><button type="button" className="mx-remove" aria-label="เอาแถวออก" title="เอาแถวออก" disabled={locked} onClick={onRemove}><X size={16}/></button></div></td>
   <td colSpan={Math.max(1,colSpan-matrixProducts.length-1)}><div className="mx-sub mx-sub-end">{(saving||saveError)&&<button type="button" className={'mx-status'+(saveError?' err':'')} disabled={locked} onClick={onSave} title={saveError||''}>{saving?'กำลังบันทึก…':'บันทึกไม่ผ่าน · แตะลองใหม่'}</button>}</div></td>
  </tr>{saveError&&<tr className="inline-sale-draft mx-draft-err"><td colSpan={colSpan}><p className="save-failure" role="alert">{saveError}</p></td></tr>}</>;}
 return <tr ref={rowRef} onFocusCapture={track} className="inline-sale-draft" id={'draft-'+draft.record.id}><td colSpan={colSpan}><div className="inline-sale-content">
  <div className="inline-customer-controls">
    <CustomerCombobox value={f.customer} names={names} disabled={locked} onChange={name=>change('customer',name)}/>
    <div className="inline-footer-actions">
     <button type="button" className="rowsave" disabled={locked} onClick={onSave}><Save size={16}/>{saving?'กำลังบันทึก…':saveError?'ลองบันทึกอีกครั้ง':autoSave?(ready?'บันทึกเองเมื่อออกจากแถว':'เลือกลูกค้า+กรอกจำนวน'):'บันทึก'}</button>
     <button type="button" disabled={locked} onClick={onRemove}><X size={16}/>เอาแถวออก</button>
    </div>
    <div className="inline-sale-checkout"><span>ยอดขาย <button type="button" className="inline-fill-paid" aria-label={'เติมช่องจ่าย '+amount(f.total)+' บาท'} title="แตะเพื่อเติมยอดนี้ในช่องจ่าย" disabled={locked||!Number.isFinite(Number(f.total||0))||Number(f.total||0)<0} onClick={()=>change('paid',String(Number(f.total||0)))}>{amount(f.total)}</button> บาท</span><label>ค่าส่ง<input aria-label="ค่าส่งแถวใหม่" type="number" step="0.01" min="0" inputMode="decimal" placeholder="0" value={f.ship==='0'?'':f.ship||''} disabled={locked||free} onChange={e=>change('ship',e.target.value)}/></label><label>จ่าย<input aria-label="จ่ายแถวใหม่" type="number" step="0.01" inputMode="decimal" placeholder="0" value={f.paid==='0'?'':f.paid} disabled={locked} data-k="paid" onChange={e=>change('paid',e.target.value)}/></label>{pm}</div>
   </div>
  {saveError&&<p className="save-failure" role="alert">{saveError}</p>}
  <div className="inline-sale-scroll"><table className="inline-sale-table"><colgroup><col style={{width:82}}/>{rowProducts.map(p=><col key={p}/>)}<col style={{width:180}}/></colgroup><thead><tr>
   <th className="inline-price-cell" title="ราคาขายปลีก/ส่ง">ราคา</th>
   {rowProducts.map(p=><th key={p} className="product-shade" style={productColorStyle(p)}>{label(p)}<small>{unit(p)}</small></th>)}
   <th className="inline-note-cell">หมายเหตุ</th>
  </tr><tr>
   <td className="inline-price-cell"><select aria-label="ราคาที่ใช้แถวใหม่" value={f.priceGroup} disabled={locked} onChange={e=>change('priceGroup',e.target.value)}><option value="retail">ปลีก</option><option value="wholesale">ส่ง</option></select></td>
   {rowProducts.map(p=><td key={p} className="product-shade" style={productColorStyle(p)}><span className="inline-unit-price">{free?'×0':Number.isFinite(customerPrices(f.date,f.priceGroup,business,f.customer)[p])?'×'+amount(String(rates[p]??0)):<label className="inline-missing-price">×<input aria-label={'ราคาต่อหน่วย '+p} type="number" inputMode="decimal" min="0" step="any" placeholder="ราคา" value={rates[p]??''} disabled={locked} onChange={e=>setRate(p,e.target.value)}/></label>}</span><input aria-label={'จำนวน '+label(p)} type="number" step="any" inputMode="decimal" placeholder="0" value={f['q:'+p]||''} disabled={locked} data-k={'q:'+p} onChange={e=>change('q:'+p,e.target.value)}/></td>)}
   <td className="inline-note-cell"><input aria-label="หมายเหตุแถวใหม่" value={f.note} disabled={locked} onChange={e=>change('note',e.target.value)}/></td>
  </tr></thead></table></div>
 </div></td></tr>;
}
