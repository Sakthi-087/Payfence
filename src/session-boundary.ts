// Same-origin tabs share HttpOnly cookies, not their React state. The only
// cross-tab value is a random change marker; never persist account data or tokens.
const key='payfence-session-change-v1';
let generation=0;
let account='';
let channel:BroadcastChannel|null=null;
const listeners=new Set<()=>void>();
const readMarker=()=>{try{return globalThis.localStorage?.getItem(key)??null;}catch{return null;}};
let marker=readMarker();
export const accountContext=()=>account;
export const bindAccount=(email:string)=>{account=email;};
export const sessionGeneration=()=>generation;
export function invalidateSession(){
 generation++;account='';
 for(const listener of listeners)listener();
}
function receive(value:unknown){
 if(typeof value!=='string'||!/^[-\w]{16,80}$/.test(value)||value===marker)return;
 marker=value;invalidateSession();
}
export function checkSessionMarker(){
 const current=readMarker();
 if(current)receive(current);
}
export function observeSessionChanges(listener:()=>void){
 listeners.add(listener);
 const storage=(event:StorageEvent)=>{if(event.key===key&&event.newValue)receive(event.newValue);};
 if(typeof window!=='undefined'){
  window.addEventListener('storage',storage);
  try{channel=new BroadcastChannel(key);channel.onmessage=e=>receive(e.data);}catch{/* storage events remain available */}
  checkSessionMarker();
 }
 return()=>{
  listeners.delete(listener);
  if(typeof window!=='undefined')window.removeEventListener('storage',storage);
  channel?.close();channel=null;
 };
}
export function publishSessionChange(){
 generation++;account='';
 if(typeof window==='undefined')return;
 const next=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
 marker=next;
 try{localStorage.setItem(key,next);}catch{/* storage may be disabled */}
 try{channel?.postMessage(next);}catch{/* storage signal may still work */}
}
// Serialize requests which can replace or clear session cookies in modern
// browsers. On older browsers, same-tab refresh coordination still applies.
export function withCookieLock<T>(action:()=>Promise<T>):Promise<T>{
 const locks=globalThis.navigator?.locks;
 return locks?locks.request(key,action):action();
}
