import {createContext,useCallback,useContext,useLayoutEffect,useRef,useState} from 'react';

export const workspacePages=['Overview','Subscriptions','Renewal review','Settings'] as const;
export type WorkspacePage=typeof workspacePages[number];
type HistoryEntry={payfenceScope:string;page:WorkspacePage;dialog?:string};
type DialogRegistration={id:string;busy:()=>boolean;close:()=>void};
type PendingBack={next?:WorkspacePage};

// Only an ephemeral workspace identifier and fixed destination are ever
// written to browser history. Never include an email, subscription, form
// draft, token, or amount. Prior workspace instances cannot restore routes.
export function readWorkspaceEntry(raw:unknown,scope:string):HistoryEntry|null{
 if(typeof raw!=='object'||raw===null)return null;
 const entry=raw as Record<string,unknown>;
 if(entry.payfenceScope!==scope||!workspacePages.includes(entry.page as WorkspacePage))return null;
 return {payfenceScope:scope,page:entry.page as WorkspacePage,...(typeof entry.dialog==='string'?{dialog:entry.dialog}:{})};
}
type RegisterDialog=(busy:()=>boolean,close:()=>void)=>()=>void;
export const DialogHistoryContext=createContext<RegisterDialog|null>(null);
export const useDialogHistory=()=>useContext(DialogHistoryContext);

export function useWorkspaceNavigation(){
 const [scope]=useState(()=>crypto.randomUUID()),[page,setPage]=useState<WorkspacePage>('Overview');
 const current=useRef<WorkspacePage>('Overview'),positions=useRef<Partial<Record<WorkspacePage,number>>>({});
 const scrollTarget=useRef(0),activeDialog=useRef<DialogRegistration|null>(null),pendingBack=useRef<PendingBack|null>(null);
 const ready=useRef(false);
 const entry=useCallback((p:WorkspacePage,dialog?:string):HistoryEntry=>({payfenceScope:scope,page:p,...(dialog?{dialog}:{})}),[scope]);
 const write=useCallback((kind:'push'|'replace',p:WorkspacePage,dialog?:string)=>{
  try{
   const state=entry(p,dialog);
   // Keep normal home navigation compatible with the offline worker. No
   // fragment routes, query-string tokens, or protected deep links here.
   if(kind==='push')history.pushState(state,'',location.pathname);
   else history.replaceState(state,'',location.pathname);
   return true;
  }catch{return false;}
 },[entry]);
 const move=useCallback((next:WorkspacePage,restore:boolean)=>{
  if(current.current===next)return;
  positions.current[current.current]=window.scrollY;
  current.current=next;scrollTarget.current=restore?positions.current[next]??0:0;setPage(next);
 },[]);
 const navigate=useCallback((next:WorkspacePage)=>{
  if(activeDialog.current)return;
  // Explicitly closing a sheet uses asynchronous history.back(). Queue a
  // rapid tab click until that single traversal finishes, rather than race it.
  if(pendingBack.current){pendingBack.current.next=next;return;}
  if(current.current===next)return;
  if(ready.current)write('push',next);
  move(next,false);
 },[move,write]);
 const registerDialog=useCallback<RegisterDialog>((busy,close)=>{
  const registration={id:crypto.randomUUID(),busy,close};
  activeDialog.current=registration;
  if(ready.current&&!pendingBack.current)write('push',current.current,registration.id);
  return ()=>{
   if(activeDialog.current!==registration)return;
   activeDialog.current=null;
   // Sign-out, account switch and account deletion clear history state
   // before unmount. Never navigate backward on such an unmount.
   if(ready.current&&readWorkspaceEntry(history.state,scope)?.dialog===registration.id){
    pendingBack.current={};
    history.back();
   }
  };
 },[scope,write]);
 useLayoutEffect(()=>{
  ready.current=write('replace',current.current);
  const oldRestoration=history.scrollRestoration;
  if(ready.current)history.scrollRestoration='manual';
  function onPop(event:PopStateEvent){
   if(!ready.current)return;
   const pending=pendingBack.current;
   pendingBack.current=null;
   const target=readWorkspaceEntry(event.state,scope);
   const dialog=activeDialog.current;
   if(dialog){
    // A second sheet can open immediately after explicit dismissal.
    if(pending){write('replace',current.current);write('push',current.current,dialog.id);return;}
    if(target?.dialog===dialog.id)return;
    if(dialog.busy()){
     // A same-document Back must not discard an in-flight operation.
     write('push',current.current,dialog.id);return;
    }
    activeDialog.current=null;dialog.close();
   }
   // Stale entries from a previous session never change the current view.
   // Forward into an old dialog restores only its tab, never its draft.
   if(!target||target.dialog)write('replace',target?.page??current.current);
   if(pending?.next&&pending.next!==(target?.page??current.current)){
    write('push',pending.next);move(pending.next,false);
   }else if(target)move(target.page,true);
  }
  window.addEventListener('popstate',onPop);
  return ()=>{
   ready.current=false;pendingBack.current=null;activeDialog.current=null;
   window.removeEventListener('popstate',onPop);
   if(history.scrollRestoration==='manual')history.scrollRestoration=oldRestoration;
  };
 },[scope,move,write]);
 const first=useRef(true);
 useLayoutEffect(()=>{
  window.scrollTo({top:scrollTarget.current,behavior:'instant'});
  if(first.current){first.current=false;return;}
  // Restoring a scrolled tab keeps focus on its always-visible navigation
  // control; a fresh destination focuses the heading for screen readers.
  const focus=scrollTarget.current>0?document.querySelector<HTMLElement>('.sidebar nav button[aria-current="page"]'):document.getElementById('workspace-heading');
  focus?.focus({preventScroll:true});
 },[page]);
 return {page,navigate,registerDialog};
}
