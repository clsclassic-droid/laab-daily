// 6 ธ.ค. 2569: ฐานข้อมูลปฏิเสธการบันทึก (เช่น ร้านล็อกวัน / ซัน-เกดปิดยอด) → โชว์ข้อความจริงจากฐานข้อมูล
// ส่วนเน็ตหลุด/ไม่ตอบ ยังใช้ข้อความเดิม "ยังไม่ได้รับการยืนยันว่าบันทึกสำเร็จ…"
import {saveFailure} from './save-feedback';
export class SaveRejected extends Error{}
export const failMsg=(e:unknown)=>e instanceof SaveRejected&&e.message&&e.message!=='undefined'?e.message:saveFailure;
