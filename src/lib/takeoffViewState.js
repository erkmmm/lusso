/** Browser-tab view preferences only; business records and unsaved answers stay separate. */
export function readTakeoffView(key){
 try{const value=JSON.parse(sessionStorage.getItem(`lusso.takeoff-view.v1:${key}`));return value && typeof value==='object' && !Array.isArray(value)?value:null;}catch{return null;}
}
export function writeTakeoffView(key,value){
 try{sessionStorage.setItem(`lusso.takeoff-view.v1:${key}`,JSON.stringify(value));}catch{/* Storage can be unavailable in private browsing. */}
}
export function validPlanView(view){return view && Number.isFinite(view.scale) && view.scale>0 && Number.isFinite(view.tx) && Number.isFinite(view.ty);}
