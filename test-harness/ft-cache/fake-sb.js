// supabase ปลอมสำหรับทดสอบแคชบิล FT — rpc อ่านจาก localStorage 'db' (ร่วมกันข้ามการโหลดหน้า)
const st=()=>JSON.parse(localStorage.getItem('db')||'{"bills":{},"counts":null,"bfp":"b1"}');
const md5=(s)=>{let h=0;for(const c of s)h=(h*31+c.charCodeAt(0))|0;return String(h);};
const log=(x)=>{const l=JSON.parse(localStorage.getItem('log')||'[]');l.push(x);localStorage.setItem('log',JSON.stringify(l));};
function rpc(fn,args){
 const d=st();const bills=Object.values(d.bills);log({fn,n:args&&args.p_ids?args.p_ids.length:undefined});
 const cnt=d.counts||{sales:bills.filter(b=>b.kind==="sale").length,production_records:bills.filter(b=>b.kind==="production").length,adjust_records:bills.filter(b=>b.kind==="adjust").length,history_years:[]};
 const biz={customers:{},aliases:{},productInfo:{},payments:[],stockCounts:[],meta:{counts:{customers:0,products:0,later_payments:0,stock_count_rows:0}}};
 if(fn==='ft_api_records_index')return {idx:Object.fromEntries(bills.map(b=>[b.id,md5(JSON.stringify(b))])),opening:{},products:[],business_fp:d.bfp,meta:{counts:cnt}};
 if(fn==='ft_api_records_pick'){const r=args.p_ids.map(i=>d.bills[i]).filter(Boolean);return {records:r.filter(b=>!b.voided),cancelled:r.filter(b=>b.voided)};}
 if(fn==='ft_api_records')return {records:bills.filter(b=>!b.voided),cancelled:bills.filter(b=>b.voided),opening:{},products:[],business:biz,meta:{counts:cnt}};
 if(fn==='ft_api_business')return biz;
 if(fn==='ft_api_history_meta')return {};
 throw new Error('no '+fn);
}
export function createClient(){return {rpc:async(fn,args)=>{try{return {data:rpc(fn,args),error:null};}catch(e){return {data:null,error:{message:e.message}};}},auth:{}};}
