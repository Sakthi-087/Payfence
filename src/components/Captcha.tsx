import {useEffect,useRef,useState} from 'react';
import {Button} from './ui/button';

type WidgetOptions={
 sitekey:string;size:'compact';'response-field':false;
 callback:(token:string)=>void;
 'expired-callback':()=>void;
 'timeout-callback':()=>void;
 'error-callback':(code:unknown)=>boolean;
};
type TurnstileApi={
 render:(element:HTMLElement,options:WidgetOptions)=>string;
 remove:(id:string)=>void;
};
declare global {
 interface Window{turnstile?:TurnstileApi;}
}

let loading:Promise<TurnstileApi>|undefined;
let loadSequence=0;
// Share one script across forms. With an async script, use the documented
// explicit onload callback, NOT turnstile.ready() (which can throw).
function loadTurnstile():Promise<TurnstileApi>{
 if(loading)return loading;
 loading=new Promise<TurnstileApi>((resolve,reject)=>{
  const callbacks=window as unknown as Record<string,unknown>;
  const callback='payfenceTurnstileLoaded'+(++loadSequence);
  const script=document.createElement('script');
  let settled=false;
  const finish=(error?:string)=>{
   if(settled)return;
   settled=true;clearTimeout(timer);delete callbacks[callback];
   script.onerror=null;
   const api=window.turnstile;
   if(!error&&api&&typeof api.render==='function'&&typeof api.remove==='function')resolve(api);
   else{script.remove();reject(new Error(error||'initialization'));}
  };
  const timer=setTimeout(()=>finish('loading timeout'),15000);
  callbacks[callback]=()=>finish();
  script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload='+callback;
  script.async=true;script.dataset.turnstile='true';
  script.onerror=()=>finish('script loading');
  document.head.appendChild(script);
 }).catch(error=>{loading=undefined;throw error;});
 return loading;
}

// A widget belongs to just one form attempt. Never accept a callback from a
// widget that was removed or belonged to a different form.
export function Captcha({keyValue,onToken}:{keyValue:string|null;onToken:(token:string)=>void}){
 const target=useRef<HTMLDivElement>(null);
 const onTokenRef=useRef(onToken);onTokenRef.current=onToken;
 const [attempt,retry]=useState(0),[message,setMessage]=useState('');
 useEffect(()=>{
  if(!keyValue||!target.current)return;
  let active=true,widgetId:string|undefined,api:TurnstileApi|undefined;
  const invalidate=(reason:string)=>{if(active){onTokenRef.current('');setMessage(reason);}};
  const failed=(detail:string)=>invalidate('Security check unavailable. Try again. ('+detail+')');
  onTokenRef.current('');setMessage('');
  void loadTurnstile().then(loaded=>{
   if(!active||!target.current)return;
   api=loaded;
   try{
    widgetId=api.render(target.current,{
     sitekey:keyValue,size:'compact','response-field':false,
     callback:token=>{if(active){setMessage('');onTokenRef.current(token);}},
     'expired-callback':()=>invalidate('Security check expired. Try again.'),
     'timeout-callback':()=>invalidate('Security check timed out. Try again.'),
     'error-callback':code=>{
      const safeCode=typeof code==='string'||typeof code==='number'?String(code):'';
      failed(/^[0-9]{4,8}$/.test(safeCode)?'code '+safeCode:'widget error');
      return true;
     }
    });
   }catch{failed('widget initialization');}
  },error=>{
   // Only display our own fixed failure categories, never provider details.
   const detail=error instanceof Error&&['loading timeout','script loading','initialization'].includes(error.message)?error.message:'script loading';
   failed(detail);
  });
  return ()=>{
   active=false;
   if(widgetId!==undefined)try{api?.remove(widgetId);}catch{/* disposed widget */}
  };
 },[keyValue,attempt]);
 if(!keyValue)return null;
 return <div className="my-2 min-w-0"><div ref={target}/>{message&&<div className="mt-2"><p role="status" className="error">{message}</p><Button type="button" variant="outline" size="sm" className="mt-2" onClick={()=>{onTokenRef.current('');retry(n=>n+1);}}>Retry security check</Button></div>}</div>;
}
