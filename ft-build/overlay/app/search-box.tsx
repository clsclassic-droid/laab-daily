'use client';
/* 6 ธ.ค. 2569 บอสหนึ่ง "แก้เลย": ช่องค้นหามีปุ่ม ✕ ล้างข้อความ (ขึ้นเฉพาะตอนมีข้อความ) — สไตล์ .sbox ใน globals.css */
import {useRef} from 'react';
import type {InputHTMLAttributes} from 'react';
type Props=Omit<InputHTMLAttributes<HTMLInputElement>,'value'|'onChange'>&{value:string;onValueChange:(v:string)=>void;boxClassName?:string};
export default function SearchBox({value,onValueChange,boxClassName,...rest}:Props){
 const ref=useRef<HTMLInputElement>(null);
 return <span className={'sbox'+(boxClassName?' '+boxClassName:'')}><input ref={ref} value={value} onChange={e=>onValueChange(e.target.value)} {...rest}/>{value?<button type="button" className="sbox-x" aria-label="ล้างคำค้นหา" onMouseDown={e=>e.preventDefault()} onClick={()=>{onValueChange('');ref.current?.focus();}}>✕</button>:null}</span>;
}
