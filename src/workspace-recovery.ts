import {useEffect,useRef,useState,createContext,useContext} from 'react';
import type {QueryClient} from '@tanstack/react-query';
import {service,ApiError} from './client';
import {browserOnline} from './connectivity';
import {accountContext,sessionGeneration} from './session-boundary';

export type RecoveryState='ready'|'waiting'|'checking'|'failed';
export type Recovery={state:RecoveryState;retry:()=>void;assertReady:()=>void};
const initial:Recovery={state:'ready',retry:()=>{},assertReady:()=>{}};
export const RecoveryContext=createContext<Recovery>(initial);
export const useRecovery=()=>useContext(RecoveryContext);

// Revalidate the session BEFORE refreshing account data. While backgrounded,
// disconnected, or awaiting verification, keep drafts but do not allow writes.
// A new interruption invalidates earlier async completions; no mutation is queued.
export function useWorkspaceRecovery(client:QueryClient,email:string,demo:boolean):Recovery{
 const [state,setState]=useState<RecoveryState>('ready');
 const current=useRef<RecoveryState>('ready');
 const action=useRef<()=>void>(()=>{});
 useEffect(()=>{
  if(demo)return;
  let active=true,version=0,running=false,blurAt=0;
  const update=(next:RecoveryState)=>{current.current=next;setState(next);};
  const pause=()=>{version++;running=false;update('waiting');};
  const verify=async()=>{
   if(!active||running)return;
   if(!browserOnline()||document.visibilityState==='hidden'){pause();return;}
   const attempt=++version,epoch=sessionGeneration();running=true;update('checking');
   const valid=()=>active&&attempt===version&&epoch===sessionGeneration()&&accountContext()===email;
   try{
    const session=await service.session();
    if(!valid())return;
    if(session.email!==email)throw new ApiError('Session verification failed.',409);
    await Promise.all(['subscriptions','preferences'].map(resource=>client.refetchQueries({queryKey:[resource,email],exact:true,type:'active'},{throwOnError:true})));
    if(valid())update('ready');
   }catch{if(valid())update('failed');}
   finally{if(active&&attempt===version)running=false;}
  };
  const visibility=()=>{if(document.visibilityState==='hidden')pause();else void verify();};
  const online=()=>void verify();
  const blur=()=>{blurAt=Date.now();};
  const focus=()=>{const longAway=blurAt!==0&&Date.now()-blurAt>=30_000;blurAt=0;if(longAway||current.current==='waiting'||current.current==='failed')void verify();};
  action.current=online;
  document.addEventListener('visibilitychange',visibility);
  window.addEventListener('offline',pause);window.addEventListener('online',online);window.addEventListener('focus',focus);window.addEventListener('blur',blur);
  if(!browserOnline()||document.visibilityState==='hidden')pause();
  return()=>{active=false;version++;action.current=()=>{};document.removeEventListener('visibilitychange',visibility);window.removeEventListener('offline',pause);window.removeEventListener('online',online);window.removeEventListener('focus',focus);window.removeEventListener('blur',blur);};
 },[client,email,demo]);
 return {state:demo?'ready':state,retry:()=>action.current(),assertReady:()=>{
  if(!demo&&(current.current!=='ready'||!browserOnline()||document.visibilityState==='hidden'||accountContext()!==email))throw new ApiError('Check your session and records before trying again.',503);
 }};
}
