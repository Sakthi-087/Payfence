import {categories, dayDistance, monthlyCost, reviewReason, type Entry, type Subscription} from './domain';

// No currency conversion: only the selected currency contributes to these totals.
// Use one UTC date for the entire snapshot so counters and rows agree.
export function dashboardMetrics(entries: readonly Subscription[], currency: Entry['currency'], now: string) {
 const selected:Subscription[]=[], active:Subscription[]=[], soon:Subscription[]=[], reviews:Subscription[]=[];
 const amounts=new Map<Entry['category'],number>();
 let monthly=0, dueAmount=0;
 for(const item of entries){
  if(item.currency!==currency)continue;
  selected.push(item);
  if(item.status!=='active')continue;
  active.push(item);
  const cost=monthlyCost(item);
  monthly+=cost;
  amounts.set(item.category,(amounts.get(item.category)??0)+cost);
  const days=dayDistance(item.nextDate,now);
  if(days>=0&&days<=7){soon.push(item);dueAmount+=item.amount;}
  if(reviewReason(item,now))reviews.push(item);
 }
 const byDate=(a:Subscription,b:Subscription)=>a.nextDate.localeCompare(b.nextDate);
 soon.sort(byDate);reviews.sort(byDate);
 const grouped=categories.map(category=>({category,amount:amounts.get(category)??0})).filter(row=>row.amount>0).sort((a,b)=>b.amount-a.amount);
 return {selected,active,soon,reviews,monthly,dueAmount,grouped};
}
