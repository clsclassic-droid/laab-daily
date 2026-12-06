// ช่องค้นหาที่มีปุ่ม ✕ ล้างข้อความ (6 ธ.ค. 2569 บอสหนึ่ง "แก้เลย") — ใช้ร่วม: ร้านลาบ/ก๋วยเตี๋ยว · คลังกลาง
// ใช้: <SearchBox value={q} onChange={setQ} placeholder="..." className="..." style={{...}} />
//   className/style ใส่ที่กรอบนอก (แทนช่องเดิมใน flex) · ช่องข้างในกว้างเต็มกรอบ · ✕ ขึ้นเฉพาะตอนมีข้อความ
import React, { useRef } from "react";

const CSS = `.sbox{position:relative;display:inline-flex;align-items:center;min-width:0}
.sbox>input{width:100%;min-width:0;padding-right:40px!important;box-sizing:border-box}
.sbox>.sbox-x{position:absolute;right:2px;top:50%;transform:translateY(-50%);width:36px;height:36px;min-height:0;padding:0;margin:0;
border:0;border-radius:50%;background:transparent;color:var(--muted,#666);font-size:18px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center}
.sbox>.sbox-x:active{background:var(--field,#eee)}`;
if (typeof document !== "undefined" && !document.getElementById("sbox-css")) {
  const st = document.createElement("style"); st.id = "sbox-css"; st.textContent = CSS; document.head.appendChild(st);
}

export default function SearchBox({ value, onChange, className, style, inputClassName, ...rest }) {
  const ref = useRef(null);
  return (
    <span className={"sbox" + (className ? " " + className : "")} style={style}>
      <input ref={ref} className={inputClassName} value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
      {value ? <button type="button" className="sbox-x" aria-label="ล้างคำค้นหา"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => { onChange(""); ref.current && ref.current.focus(); }}>✕</button> : null}
    </span>
  );
}
