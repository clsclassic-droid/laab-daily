// ช่องรหัสผ่านที่มีปุ่มรูปตา ดู/ซ่อนรหัส (22 ธ.ค. 2569 บอสหนึ่ง "แก้เลย") — ใช้ร่วม: คลังกลาง · ซัน/เกด · ร้านลาบ/ก๋วยเตี๋ยว
import React, { useState } from "react";

export default function PwInput({ style, boxStyle, ...rest }) {
  const [show, setShow] = useState(false);
  return (
    <span style={{ position: "relative", display: "block", ...boxStyle }}>
      <input {...rest} type={show ? "text" : "password"} autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false}
        style={{ width: "100%", boxSizing: "border-box", ...style, paddingRight: 48 }} />
      <button type="button" aria-label={show ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"} aria-pressed={show}
        onMouseDown={(e) => e.preventDefault()} onClick={() => setShow(!show)}
        style={{ position: "absolute", right: 0, top: "50%", transform: "translateY(-50%)", width: 44, height: 44, minHeight: 0, margin: 0, padding: 0,
          border: 0, background: "none", color: "#56665D", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />{show && <path d="M4 4l16 16" />}
        </svg>
      </button>
    </span>
  );
}
