/** Change a measure-sheet's structure without dropping rows omitted by a filtered view. */
export function arrangeOpenings(lines,{removedIds=[],orderIds=null}={}) {
 const known=new Set(lines.map(l=>l.id)),removed=new Set(removedIds);
 if(removedIds.some(id=>!known.has(id)))throw new Error('An opening changed. Reopen the sheet before deleting it.');
 const kept=lines.filter(l=>!removed.has(l.id));
 if(orderIds && (new Set(orderIds).size!==orderIds.length || orderIds.some(id=>!known.has(id))))throw new Error('The room order changed. Reopen the sheet before saving.');
 const rank=new Map((orderIds || kept.map(l=>l.id)).map((id,i)=>[id,i]));
 return [...kept].sort((a,b)=>(rank.get(a.id)??Infinity)-(rank.get(b.id)??Infinity)).map((l,i)=>({...l,sortOrder:i}));
}

/** Keep plan marks and the sheet in step when an opening is explicitly deleted or reordered. */
export function arrangePlan(takeoff,removedLines,remainingLines,orderedLines,rows) {
 const removedKeys=new Set(removedLines.map(l=>l.takeoffGroup).filter(Boolean));
 const remainingKeys=new Set(remainingLines.map(l=>l.takeoffGroup).filter(Boolean));
 const rowOf=l=>rows.find(r=>(l.takeoffGroup && r.key===l.takeoffGroup) || (r.sheetLineId && r.sheetLineId===l.id));
 const itemOf=l=>l.takeoffItemId || rowOf(l)?.itemId;
 const remainingItems=new Set(remainingLines.map(itemOf).filter(Boolean));
 const removeItems=new Set(removedLines.map(itemOf).filter(id=>id && !remainingItems.has(id)));
 const removeMeasurements=new Set(removedLines.filter(l=>!itemOf(l) && !remainingKeys.has(l.takeoffGroup)).flatMap(l=>rowOf(l)?.measurementIds || []));
 const rank=new Map();orderedLines.forEach((l,i)=>{const id=itemOf(l);if(id && !rank.has(id))rank.set(id,i);for(const mid of rowOf(l)?.measurementIds || [])rank.set(mid,i);});
 const items=(takeoff.items || []).filter(i=>!removeItems.has(i.id)).map(item=>{
  const excluded=rows.filter(r=>r.itemId===item.id && removedKeys.has(r.key) && !remainingKeys.has(r.key) && r.key.includes('#')).map(r=>Number(r.key.split('#').at(-1)));
  return {...item,...(rank.has(item.id)?{sheetSortOrder:rank.get(item.id)}:{}),...(excluded.length?{excludedSegments:[...new Set([...(item.excludedSegments || []),...excluded])]}:{})};
 }).sort((a,b)=>(rank.get(a.id)??Infinity)-(rank.get(b.id)??Infinity));
 const measurements=(takeoff.measurements || []).filter(m=>!removeItems.has(m.itemId) && !removeMeasurements.has(m.id)).map(m=>rank.has(m.itemId || m.id)?{...m,sheetSortOrder:rank.get(m.itemId || m.id)}:m).sort((a,b)=>(rank.get(a.itemId || a.id)??Infinity)-(rank.get(b.itemId || b.id)??Infinity));
 return {...takeoff,items,measurements};
}

/** Attach a new dimension to exactly one existing opening, preserving the other dimension and specs. */
export function measureOpening(takeoff,line,measurement,{itemId,dimension='width',sourceRow}={}) {
 if(!['width','drop'].includes(dimension) || !(measurement.lengthMm>0))throw new Error('Choose width or drop and take a valid measurement.');
 const existing=(takeoff.items || []).find(i=>i.id===line.takeoffItemId || i.sheetLineId===line.id);
 if(existing?.splitSegments!==false && sourceRow?.key?.includes('#'))throw new Error('Measure the complete bay, or use a separate opening for this facet.');
 const id=existing?.id || itemId;
 if(!id)throw new Error('Opening identity is required.');
 const tag=dimension==='width'?'Width':'Drop',field=dimension==='width'?'widthMm':'dropMm',planField=dimension==='width'?'planWidthMm':'planDropMm';
 const transferred=new Set(sourceRow?.measurementIds || []);
 let measurements=(takeoff.measurements || []).map(m=>transferred.has(m.id)?{...m,itemId:id}:m).filter(m=>!(m.itemId===id && m.tag===tag));
 measurements=[...measurements,{...measurement,itemId:id,tag}];
 const item={...(existing || {id,quantity:line.quantity || 1,photos:[],dropMm:line.dropMm || '',widthBasis:line.widthBasis || 'Opening width'}),sheetLineId:line.id,label:line.location || existing?.label || '',productTypeId:line.productTypeId || '',productNameSnapshot:line.productNameSnapshot || '',...(dimension==='width'?{pageNumber:measurement.pageNumber}:{}),...(dimension==='drop'?{dropMm:Math.round(measurement.lengthMm)}:{})};
 const value=Math.round(measurement.lengthMm);
 const patch={takeoffItemId:id,takeoffRemoved:false,[planField]:value,...(dimension==='width'?{takeoffPage:measurement.pageNumber}:{})};
 if(line.measureSource==='site')patch.pendingPlanChanges={...line.pendingPlanChanges,[field]:{value,page:measurement.pageNumber,fileName:takeoff.fileName,revision:takeoff.revision || 1,reason:'New plan measurement differs from the confirmed site size'}};
 else {const pending={...line.pendingPlanChanges};delete pending[field];Object.assign(patch,{[field]:value,measureSource:'plan',pendingPlanChanges:pending});if(line.makeSizeCalculation)patch.makeSizeCalculation={...line.makeSizeCalculation,reviewed:false,reviewedAt:null};}
 return {takeoff:{...takeoff,items:existing?(takeoff.items || []).map(i=>i.id===id?item:i):[...(takeoff.items || []),item],measurements},patch,itemId:id};
}

/** Move one opening relative to another without dropping filtered-out rooms. */
export function moveOpeningOrder(order,id,targetId,after=false){
 if(id===targetId || !order.includes(id) || !order.includes(targetId))return order;
 const next=order.filter(key=>key!==id),target=next.indexOf(targetId);
 next.splice(target+(after?1:0),0,id);return next;
}

/** A copied room is a new opening, with its own future plan mark and site check. */
export function duplicateOpening(line,{id,location}){
 const excluded=new Set(['id','source','measureSource','specHistory','photoPaths','photos','briefEvidence','choiceGroupId','choiceGroupLabel','sortOrder']);
 const copy=Object.fromEntries(Object.entries(line).filter(([key])=>!excluded.has(key) && !/^(takeoff|plan|lastPlan|pendingPlan|reviewedPlan|checkMeasured)/.test(key)));
 return {...structuredClone(copy),id,location,source:'manual',measureSource:'plan',quantity:line.quantity || 1,...(line.makeSizeCalculation?{makeSizeCalculation:{...structuredClone(line.makeSizeCalculation),reviewed:false,reviewedAt:null}}:{})};
}

/** Explicit resize: provisional card sizes follow the dragged width/drop; site sizes stay protected. */
export function resizedOpeningPatches(lines,rows,measurement){
 const dimension=measurement?.tag==='Width'?'width':measurement?.tag==='Drop'?'drop':null;
 if(!dimension)return {};
 const field=`${dimension}Mm`,planField=dimension==='width'?'planWidthMm':'planDropMm',patches={};
 for(const line of lines){
  const row=rows.find(row=>(line.takeoffGroup && row.key===line.takeoffGroup) || (row.sheetLineId===line.id) || (measurement.itemId && line.takeoffItemId===measurement.itemId && row.itemId===measurement.itemId && !row.key.includes('#')));
  if(!row || (measurement.itemId?row.itemId!==measurement.itemId:!row.measurementIds?.includes(measurement.id)))continue;
  const value=Math.round(dimension==='width'?Number(row.widthMm):Number(measurement.lengthMm));if(!(value>0))continue;
  const patch={[planField]:value},pending={...line.pendingPlanChanges};
  if(line.measureSource==='site')pending[field]={value,page:measurement.pageNumber,reason:'Site measurement retained'};
  else {patch[field]=value;patch.measureSource='plan';delete pending[field];if(line.makeSizeCalculation)patch.makeSizeCalculation={...line.makeSizeCalculation,reviewed:false,reviewedAt:null};}
  patch.pendingPlanChanges=pending;patches[line.id]=patch;
 }
 return patches;
}
