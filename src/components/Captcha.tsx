import {useEffect,useRef,useState} from 'react';
import {Button} from './ui/button';

type WidgetOptions={
 sitekey:string;size:'compact';'response-field':false;
 callback:(token:string)=>void;
 'expired-callback':()=>void;
 'timeout-callback':()=>void;
 'error-callback':()=>boolean;
};
declare global {
 interface Window{turnstile?:{
  ready:(callback:()=>void)=>void;
  render:(element:HTMLElement,options:WidgetOptions)=>string;
  remove:(id:string)=>void;
 }}
}

// A widget belongs to just one form attempt. Never accept a callback from a
// widget that was removed or belonged to a different form.
export function Captcha({keyValue,onToken}:{keyValue:string|null;onToken:(token:string)=>void}){
 const target=useRef<HTMLDivElement>(null);
 const onTokenRef=useRef(onToken);onTokenRef.current=onToken;
 const [attempt,retry]=useState(0),[message,setMessage]=useState('');
 useEffect(()=>{
  if(!keyValue||!target.current)return;
  let active=true,widgetId:string|undefined,script:HTMLScriptElement|null=null,loadTimer:ReturnType<typeof setTimeout>|undefined;
  const invalidate=(reason:string)=>{if(active){onTokenRef.current('');setMessage(reason);}};
  const failed=()=>invalidate('Security check unavailable. Try again.');
  const render=()=>{
   if(!active||widgetId!==undefined||!window.turnstile||!target.current)return;
   loadTimer=setTimeout(failed,15000);
   try{
    window.turnstile.ready(()=>{
     if(!active||widgetId!==undefined||!window.turnstile||!target.current)return;
     clearTimeout(loadTimer);
     try{
      widgetId=window.turnstile.render(target.current,{
       sitekey:keyValue,size:'compact','response-field':false,
       callback:token=>{if(active){setMessage('');onTokenRef.current(token);}},
       'expired-callback':()=>invalidate('Security check expired. Try again.'),
       'timeout-callback':()=>invalidate('Security check timed out. Try again.'),
       'error-callback':()=>{failed();return true;}
      });
     }catch{failed();}
    });
   }catch{clearTimeout(loadTimer);failed();}
  };
  const loaded=()=>{clearTimeout(loadTimer);if(window.turnstile)render();else failed();};
  const scriptFailed=()=>{clearTimeout(loadTimer);script?.remove();failed();};
  onTokenRef.current('');setMessage('');
  if(window.turnstile)render();
  else{
   script=document.querySelector<HTMLScriptElement>('script[data-turnstile]');
   const fresh=!script;
   if(!script){script=document.createElement('script');script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';script.async=true;script.dataset.turnstile='true';}
   script.addEventListener('load',loaded,{once:true});script.addEventListener('error',scriptFailed,{once:true});
   loadTimer=setTimeout(()=>{if(!window.turnstile)scriptFailed();else loaded();},15000);
   if(fresh)document.head.appendChild(script);
  }
  return ()=>{
   active=false;clearTimeout(loadTimer);
   script?.removeEventListener('load',loaded);script?.removeEventListener('error',scriptFailed);
   if(widgetId!==undefined)try{window.turnstile?.remove(widgetId);}catch{/* disposed widget */}
  };
 },[keyValue,attempt]);
 if(!keyValue)return null;
 return <div className="my-2 min-w-0"><div ref={target}/>{message&&<div className="mt-2"><p role="status" className="error">{message}</p><Button type="button" variant="outline" size="sm" className="mt-2" onClick={()=>{onTokenRef.current('');retry(n=>n+1);}}>Retry security check</Button></div>}</div>;
}
