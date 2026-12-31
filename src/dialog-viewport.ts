// Mobile virtual keyboards may resize the visual viewport without shrinking
// the layout viewport. Work in CSS pixels; do not override pinch-zoom behavior.
export function dialogViewport(layoutHeight:number,viewport:{height:number;offsetTop:number;scale:number}|null){
 if(!viewport||!Number.isFinite(layoutHeight)||layoutHeight<=0||!Number.isFinite(viewport.height)||viewport.height<=0||
    !Number.isFinite(viewport.offsetTop)||!Number.isFinite(viewport.scale)||Math.abs(viewport.scale-1)>.02)return null;
 const bottom=Math.max(0,layoutHeight-viewport.offsetTop-viewport.height);
 return {height:Math.min(layoutHeight,viewport.height),bottom};
}
export function fitFocusedControl(dialog:HTMLElement){
 const active=document.activeElement;
 if(!(active instanceof HTMLElement)||!dialog.contains(active))return;
 const area=dialog.getBoundingClientRect(),control=active.getBoundingClientRect();
 const top=area.top+12,bottom=area.bottom-12;
 if(control.bottom>bottom&&control.top>=top)dialog.scrollTop+=control.bottom-bottom;
 else if(control.top<top)dialog.scrollTop+=control.top-top;
}
