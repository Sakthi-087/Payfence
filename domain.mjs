export const cycles = ['weekly','monthly','quarterly','yearly'];
export const categories = ['Software','Entertainment','Utilities','Health','Education','Other'];
export const currencies = ['INR','USD','EUR','GBP','AUD','CAD','JPY','SGD','AED'];
export const today = () => new Date().toISOString().slice(0,10);
export function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}
export function validateSubscription(x) {
  if (!x || typeof x !== 'object') throw Error('Invalid subscription.');
  const name = typeof x.name === 'string' ? x.name.trim() : '';
  const amount = Number(x.amount);
  if (!name || name.length > 100) throw Error('Enter a name of 1–100 characters.');
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e8 || Math.abs(amount*100 - Math.round(amount*100)) > 0.0001) throw Error('Enter a valid positive amount with up to two decimals.');
  if (!currencies.includes(x.currency) || !cycles.includes(x.cycle) || !categories.includes(x.category)) throw Error('Invalid currency, cycle or category.');
  if (!validDate(x.nextDate) || x.nextDate < '1900-01-01' || x.nextDate > '2199-12-31') throw Error('Enter a valid renewal date.');
  if (!['active','paused','cancelled'].includes(x.status)) throw Error('Invalid status.');
  const notes = typeof x.notes === 'string' ? x.notes.trim() : '';
  if (notes.length > 500) throw Error('Notes cannot exceed 500 characters.');
  return {name, amount: Math.round(amount*100)/100, currency:x.currency, cycle:x.cycle, category:x.category, nextDate:x.nextDate, status:x.status, review: x.review === true, notes};
}
export function monthlyCost(s) {
  return s.amount * ({weekly:52/12,monthly:1,quarterly:1/3,yearly:1/12}[s.cycle] || 0);
}
export function dayDistance(date, now=today()) { return Math.round((Date.parse(date)-Date.parse(now))/86400000); }
export function nextRenewal(date,cycle){
  if (!validDate(date) || !cycles.includes(cycle)) throw Error('Invalid renewal.');
  const d=new Date(date+'T00:00:00Z');
  if(cycle==='weekly') d.setUTCDate(d.getUTCDate()+7);
  else {const day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+({monthly:1,quarterly:3,yearly:12}[cycle]));const end=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(day,end));}
  return d.toISOString().slice(0,10);
}
export function reviewReason(s,now=today()){
  if(s.status!=='active') return null;
  const days=dayDistance(s.nextDate,now);
  if(days<0) return 'Renewal date passed · confirm next date';
  if(s.review) return 'Marked for review';
  if(days<=7) return days===0?'Renews today':`Renews in ${days} day${days===1?'':'s'}`;
  return null;
}
