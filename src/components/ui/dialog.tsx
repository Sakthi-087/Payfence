import * as DialogPrimitive from '@radix-ui/react-dialog';
import {X} from 'lucide-react';
import {useRef,type ReactNode} from 'react';

export function Modal({open,onClose,title,description,children,busy=false}:{open:boolean;onClose:()=>void;title:string;description:string;children:ReactNode;busy?:boolean}){
 const previousFocus=useRef<HTMLElement|null>(null);
 return <DialogPrimitive.Root open={open} onOpenChange={v=>{if(!v&&!busy)onClose();}}>
  <DialogPrimitive.Portal>
   <DialogPrimitive.Overlay className="fixed inset-0 bg-slate-950/50 z-40"/>
   <DialogPrimitive.Content
    className="app-dialog fixed z-50 bg-white shadow-2xl"
    aria-busy={busy||undefined}
    onOpenAutoFocus={()=>{previousFocus.current=document.activeElement instanceof HTMLElement?document.activeElement:null;}}
    onCloseAutoFocus={event=>{
     event.preventDefault();
     const trigger=previousFocus.current;
     if(trigger&&trigger!==document.body&&trigger.isConnected&&!trigger.matches(':disabled'))trigger.focus({preventScroll:true});
     else document.getElementById('workspace-heading')?.focus({preventScroll:true});
    }}
    onEscapeKeyDown={event=>{if(busy)event.preventDefault();}}
    onPointerDownOutside={event=>{if(busy)event.preventDefault();}}
   >
    <div className="flex items-start justify-between gap-3">
     <DialogPrimitive.Title className="text-xl font-bold">{title}</DialogPrimitive.Title>
     <DialogPrimitive.Close className="dialog-close rounded-md hover:bg-slate-100 disabled:opacity-50" disabled={busy} aria-label="Close"><X size={20} aria-hidden="true"/></DialogPrimitive.Close>
    </div>
    <DialogPrimitive.Description className="text-sm text-slate-500 mt-2 mb-5">{description}</DialogPrimitive.Description>
    {children}
    {busy&&<p role="status" className="muted mt-3">Working… Please wait for the operation to finish.</p>}
   </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
 </DialogPrimitive.Root>;
}
