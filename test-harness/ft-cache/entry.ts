// ทดสอบแคชบิล FT (20 ธ.ค. 2569) — โหลด supabase-adapter จริง + supabase ปลอม (ft-cache/fake-sb.js)
import {installAdapter} from '../../ft-build/overlay/src/supabase-adapter';
installAdapter();
(window as any).load=async()=>{const r=await fetch('/api/records?month=2026-12&full=1');return r.json();};
