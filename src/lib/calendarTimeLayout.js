export function minuteOfDay(time) {
  const parsed=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(time||'');
  return parsed ? +parsed[1]*60 + +parsed[2] : null;
}
export function layoutCalendarBlocks(entries) {
  const timed=entries.map(entry=>{
    const start=minuteOfDay(entry.time);
    const requestedEnd=minuteOfDay(entry.endTime);
    const end=entry.crossesMidnight ? 1440 : requestedEnd>start ? requestedEnd : Math.min(1440,start+30);
    return {entry,start,end};
  }).filter(row=>row.start!==null).sort((a,b)=>a.start-b.start || b.end-a.end);
  const result=[];
  let cluster=[],lanes=[],clusterEnd=-1;
  const flush=()=>{cluster.forEach(row=>result.push({...row,lanes:lanes.length}));cluster=[];lanes=[];clusterEnd=-1;};
  for(const row of timed){
    if(row.start>=clusterEnd) flush();
    let lane=lanes.findIndex(end=>end<=row.start);
    if(lane<0) lane=lanes.length;
    lanes[lane]=row.end;
    clusterEnd=Math.max(clusterEnd,row.end);
    cluster.push({...row,lane});
  }
  flush();
  return result;
}
