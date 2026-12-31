import {z} from 'zod';
export const currencies=['INR','USD','EUR','GBP','AUD','CAD','SGD','AED','JPY'] as const;
export const cycles=['weekly','monthly','quarterly','yearly'] as const;
export const categories=['Software','Entertainment','Utilities','Health','Education','Other'] as const;
export const isoDate=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{const d=new Date(s+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s&&s>='1900-01-01'&&s<='2199-12-31';},'Invalid calendar date');
export const subscriptionSchema=z.object({
 name:z.string().trim().min(1).max(100), amount:z.number().positive().max(1e8).refine(n=>Math.abs(n*100-Math.round(n*100))<1e-5,'Use at most two decimal places'), currency:z.enum(currencies), cycle:z.enum(cycles), category:z.enum(categories), nextDate:isoDate, status:z.enum(['active','paused','cancelled']), review:z.boolean(),notes:z.string().max(500)
}).refine(s=>s.currency!=='JPY'||Number.isInteger(s.amount),{message:'JPY amounts must be whole numbers',path:['amount']});
export type Entry=z.infer<typeof subscriptionSchema>;
export type Subscription=Entry&{id:string};
export const preferencesSchema=z.object({emailReminders:z.boolean(),leadDays:z.union([z.literal(1),z.literal(3),z.literal(7)])});
export type Preferences=z.infer<typeof preferencesSchema>;
// The portable file intentionally excludes credentials, provider logs, outbox
// internals and database ownership fields. It contains the user-facing records.
export const accountExportSchema=z.object({
 formatVersion:z.literal(1),exportedAt:z.iso.datetime(),account:z.object({email:z.email().max(254)}),
 subscriptions:z.array(subscriptionSchema.safeExtend({id:z.uuid()})).max(1000).refine(items=>new Set(items.map(item=>item.id)).size===items.length),
 preferences:preferencesSchema
});
export const defaultPrefs:Preferences={emailReminders:false,leadDays:3};
export const today=()=>new Date().toISOString().slice(0,10);
export const monthlyCost=(s:Entry)=>s.amount*({weekly:52/12,monthly:1,quarterly:1/3,yearly:1/12}[s.cycle]);
export const dayDistance=(date:string,now=today())=>Math.round((Date.parse(date)-Date.parse(now))/86400000);
export function nextRenewal(date:string,cycle:Entry['cycle']){
 const d=new Date(date+'T00:00:00Z');
 if(cycle==='weekly')d.setUTCDate(d.getUTCDate()+7);
 else{const day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+({monthly:1,quarterly:3,yearly:12}[cycle]));d.setUTCDate(Math.min(day,new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate()));}
 return d.toISOString().slice(0,10);
}
export function reviewReason(s:Entry,now=today()){
 if(s.status!=='active')return null;
 const days=dayDistance(s.nextDate,now);
 if(days<0)return 'Overdue · confirm next renewal';
 if(s.review)return 'Marked for review';
 if(days<=7)return days===0?'Renews today':`Renews in ${days} day${days===1?'':'s'}`;
 return null;
}
// At most one formatter per supported currency; no account data is retained.
const currencyFormats=new Map<Entry['currency'],Intl.NumberFormat>();
export function money(n:number,currency:Entry['currency']){
 let format=currencyFormats.get(currency);
 if(!format){format=new Intl.NumberFormat(undefined,{style:'currency',currency,maximumFractionDigits:currency==='JPY'?0:2});currencyFormats.set(currency,format);}
 return format.format(n);
}
export const fingerprint=(s:Entry)=>JSON.stringify([s.name.trim().toLowerCase(),s.amount,s.currency,s.cycle,s.nextDate]);
export function parseCsv(input:string):Record<string,string>[] {
 const text=input.replace(/^\uFEFF/,'');let rows:string[][]=[],row:string[]=[],cell='',quoted=false,closed=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=c;}
 else if(c===','){row.push(cell);cell='';closed=false;}
 else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(Boolean))rows.push(row);row=[];cell='';closed=false;}
 else if(c==='"'&&!cell&&!closed)quoted=true;
 else if(closed||c==='"')throw Error('Malformed CSV quoting.');
 else cell+=c;
 }if(quoted)throw Error('Unclosed quote in CSV.');row.push(cell);if(row.some(Boolean))rows.push(row);
 const head=rows.shift()?.map(s=>s.trim());if(!head||new Set(head).size!==head.length||head.some(h=>!h))throw Error('Invalid or duplicate CSV headers.');
 return rows.map((r,i)=>{if(r.length!==head.length)throw Error('Invalid column count at row '+(i+2));return Object.fromEntries(head.map((h,j)=>[h,r[j]]));});
}
const header=['name','amount','currency','cycle','category','nextDate','status','review','notes'] as const;
const csvCell=(x:unknown)=>{let s=String(x??'');if(/^[\s]*[=+@-]|^[\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
export const exportCsv=(entries:Entry[])=>[header.join(','),...entries.map(e=>header.map(h=>csvCell(e[h])).join(','))].join('\r\n');
export function importSubscriptions(text:string){const rows=parseCsv(text);if(!rows.length||rows.length>200)throw Error('Import 1–200 rows.');return rows.map((r,i)=>{const parsed=subscriptionSchema.safeParse({...r,amount:Number(r.amount),category:r.category||'Other',status:r.status||'active',review:r.review==='true',notes:r.notes||''});if(!parsed.success)throw Error('Row '+(i+2)+': '+parsed.error.issues[0].message);return parsed.data;});}
const transactionSchema=z.object({date:isoDate,merchant:z.string().trim().min(1).max(100),amount:z.coerce.number().positive().max(1e8),currency:z.enum(currencies)});
export type Detection={entry:Entry;occurrences:number;confidence:'moderate'|'strong';increase:number|null};
export function detectRecurring(text:string):Detection[]{
 const rows=parseCsv(text);if(!rows.length||rows.length>2000)throw Error('Provide 1–2,000 positive debit transactions.');
 const groups=new Map<string,z.infer<typeof transactionSchema>[]>();
 for(const [i,row] of rows.entries()){const x=transactionSchema.safeParse({...row,currency:row.currency?.toUpperCase()});if(!x.success)throw Error('Invalid transaction at row '+(i+2));const r=x.data,key=r.currency+'|'+r.merchant.toLowerCase().replace(/\s+/g,' ');const list=groups.get(key)||[];if(!list.some(v=>v.date===r.date&&v.amount===r.amount))list.push(r);groups.set(key,list);}
 const result:Detection[]=[];
 for(const list of groups.values()){
   list.sort((a,b)=>a.date.localeCompare(b.date));if(list.length<3)continue;
   const last=list.at(-1)!;const gaps=list.slice(1).map((x,i)=>dayDistance(x.date,list[i].date));
   const ranges:[Entry['cycle'],number,number][]=[['weekly',6,8],['monthly',26,35],['quarterly',85,98],['yearly',355,375]];
   const cycle=ranges.find(([,lo,hi])=>gaps.every(n=>n>=lo&&n<=hi))?.[0];if(!cycle)continue;
   const previous=list.at(-2)!;const median=[...list].map(r=>r.amount).sort((a,b)=>a-b)[Math.floor(list.length/2)];
   if(list.some(r=>Math.abs(r.amount-median)/median>.3))continue;
   const amount=Math.round(last.amount*100)/100;
   const entry=subscriptionSchema.parse({name:last.merchant,amount,currency:last.currency,cycle,category:'Other',nextDate:nextRenewal(last.date,cycle),status:'active',review:true,notes:'Detected from transaction dates; confirm renewal and merchant.'});
   result.push({entry,occurrences:list.length,confidence:list.length>=4?'strong':'moderate',increase:last.amount>previous.amount?Math.round((last.amount/previous.amount-1)*1000)/10:null});
 }
 return result.sort((a,b)=>b.occurrences-a.occurrences);
}
