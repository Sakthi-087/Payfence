import {useSyncExternalStore} from 'react';

// onLine is only a browser hint, not proof that the server is reachable.
// Actual HTTP failures must still be handled normally.
export function browserOnline(){return globalThis.navigator?.onLine!==false;}
function subscribe(listener:()=>void){
 window.addEventListener('online',listener);
 window.addEventListener('offline',listener);
 return ()=>{window.removeEventListener('online',listener);window.removeEventListener('offline',listener);};
}
export function useOnline(){return useSyncExternalStore(subscribe,browserOnline,()=>true);}
