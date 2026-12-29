import {money,type Entry} from '../shared/domain';

// Six categories need no chart engine, canvas or hover-only tooltips.
// The visible values and native list preserve the same data for every reader.
export default function SpendChart({rows,currency}:{rows:{category:string;amount:number}[];currency:Entry['currency']}){
 const total=rows.reduce((sum,row)=>sum+row.amount,0);
 return <ul className="spend-chart" role="list" aria-label="Estimated monthly spending by category">
  {rows.map(({category,amount})=>{
   const share=total>0?amount/total*100:0;
   return <li key={category}>
    <div className="spend-chart-label"><span>{category}</span><b>{money(amount,currency)}</b></div>
    <div className="spend-chart-track" aria-hidden="true"><div className="spend-chart-bar" style={{width:share+'%'}}/></div>
   </li>;
  })}
 </ul>;
}
