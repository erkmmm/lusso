const own = 'local-review-user';
const team = [{id:own,display_name:'Alex Planner',employee_role:'manager'},{id:'riley',display_name:'Riley Site',employee_role:'measurer'}];
const key = 'fixture-calendar-invitations';
const read = () => JSON.parse(localStorage.getItem(key) || '[]');
function save(rows) { localStorage.setItem(key,JSON.stringify(rows)); window.dispatchEvent(new Event('fixture-rsvp')); }
function table(name) {
  const filters = {};
  return {
    select(){return this;}, order(){return this;}, limit(){return this;},
    eq(k,v){filters[k]=v;return this;},
    then(resolve){
      const data = name === 'calendar_invitations' ? read().filter(row=>Object.entries(filters).every(([k,v])=>row[k]===v)) : [];
      return Promise.resolve({data,error:null}).then(resolve);
    },
    async upsert(row) {
      if (name === 'calendar_events') {
        const current=read().filter(r=>r.event_id!==row.id || row.assignees.includes(r.attendee_id));
        for(const attendee of row.assignees) if (!current.some(r=>r.event_id===row.id && r.attendee_id===attendee)) {
          current.push({event_id:row.id,attendee_id:attendee,title:row.title,starts_at:row.start_at,response:'pending',created_at:new Date().toISOString()});
        }
        save(current);
      }
      return {error:null};
    },
  };
}
export const supabase = {
  from:table, auth:{getSession:async()=>({data:{session:null}})},
  async rpc(name,args){
    if(name==='calendar_staff_directory') return {data:team,error:null};
    if(name==='calendar_invitation_action'){
      save(read().map(r=>r.attendee_id===own && (!args.p_event || args.p_event===r.event_id) ?
        {...r,read_at:new Date().toISOString(),response:args.p_response || r.response} : r));
      return {data:true,error:null};
    }
    return {data:[],error:null};
  },
  channel(){
    return {on(_evt,_opts,cb){this.fn=cb;return this;},subscribe(){window.addEventListener('fixture-rsvp',this.fn);return this;}};
  },
  removeChannel(ch){window.removeEventListener('fixture-rsvp',ch.fn);},
};
