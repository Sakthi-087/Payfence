import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {Smartphone,Check} from 'lucide-react';
import {Button} from './ui/button';

type InstallPrompt=Event&{
 prompt:()=>Promise<unknown>;
 userChoice:Promise<{outcome:'accepted'|'dismissed'}>;
};
type InstallState={installed:boolean;canPrompt:boolean;busy:boolean;feedback:string;install:()=>Promise<void>};
const InstallContext=createContext<InstallState|null>(null);
const displayMode='(display-mode: standalone), (display-mode: minimal-ui), (display-mode: window-controls-overlay)';
function standalone(){
 return window.matchMedia(displayMode).matches||(navigator as Navigator&{standalone?:boolean}).standalone===true;
}

// Capture the optional browser event even when Settings is not mounted.
// Never prompt automatically, persist installation state, or cache account data.
export function InstallProvider({children}:{children:ReactNode}){
 const pending=useRef<InstallPrompt|null>(null);
 const [installed,setInstalled]=useState(standalone),[canPrompt,setCanPrompt]=useState(false),[busy,setBusy]=useState(false),[feedback,setFeedback]=useState('');
 useEffect(()=>{
  const media=window.matchMedia(displayMode);
  const onPrompt=(event:Event)=>{
   const prompt=event as InstallPrompt;
   if(typeof prompt.prompt!=='function'||!prompt.userChoice)return;
   event.preventDefault();pending.current=prompt;setCanPrompt(true);setFeedback('');
  };
  const onInstalled=()=>{pending.current=null;setCanPrompt(false);setInstalled(true);setFeedback('');};
  const onDisplay=()=>{if(standalone())onInstalled();};
  window.addEventListener('beforeinstallprompt',onPrompt);
  window.addEventListener('appinstalled',onInstalled);
  media.addEventListener('change',onDisplay);
  return()=>{window.removeEventListener('beforeinstallprompt',onPrompt);window.removeEventListener('appinstalled',onInstalled);media.removeEventListener('change',onDisplay);};
 },[]);
 async function install(){
  const prompt=pending.current;
  if(!prompt||installed)return;
  pending.current=null;setCanPrompt(false);setBusy(true);setFeedback('');
  try{
   await prompt.prompt();
   const choice=await prompt.userChoice;
   setFeedback(choice.outcome==='accepted'?'Installation accepted. Open PayFence from your home screen or app launcher when ready.':'Installation dismissed. You can still use your browser’s install menu.');
  }catch{setFeedback('The browser could not open its install prompt. Try the browser menu instead.');}
  finally{setBusy(false);}
 }
 return <InstallContext.Provider value={{installed,canPrompt,busy,feedback,install}}>{children}</InstallContext.Provider>;
}

export function InstallCard(){
 const state=useContext(InstallContext);
 if(!state)return null;
 return <section className="card" aria-labelledby="install-heading">
  <h2 id="install-heading" className="flex items-center gap-2"><Smartphone size={20} aria-hidden="true"/> Use PayFence like an app</h2>
  {state.installed?<p className="notice mt-3 flex items-center gap-2"><Check size={18} aria-hidden="true"/> PayFence is installed in this browser.</p>:<>
   <p className="muted mb-3">Open PayFence from your home screen or app launcher, without an app store download.</p>
   {(state.canPrompt||state.busy)&&<Button className="mb-3" disabled={state.busy} onClick={()=>void state.install()}>{state.busy?'Opening install prompt…':'Install PayFence'}</Button>}
   {state.feedback&&<p role="status" className="notice mb-3">{state.feedback}</p>}
   <details className="install-help" open={!state.canPrompt&&!state.busy}>
    <summary>Install from your browser</summary>
    <ul className="list-disc pl-5 text-sm space-y-2 mt-3">
     <li>Android: browser menu → Install app or Add to Home screen, if available.</li>
     <li>iPhone or iPad: in Safari, tap Share → Add to Home Screen.</li>
     <li>Desktop: use your browser’s install or app menu, if available.</li>
    </ul>
   </details>
  </>}
  <p className="muted mt-3">Account access requires a connection. Financial records are not saved for offline access.</p>
 </section>;
}
