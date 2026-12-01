import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
const require=createRequire(import.meta.url);
const {PGlite}=require(process.env.PGLITE_PATH||'@electric-sql/pglite');
const stamp='2026-12-01T00:00:00Z';
test('same-link publication verifies access, preserves expiry and old documents, and prevents stale decisions',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
  create role anon;
  create role authenticated;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$select '11111111-1111-4111-8111-111111111111'::uuid$$;
  grant usage on schema auth to authenticated;
  create function public.is_active_user() returns bool language sql stable as $$select current_setting('fixture.staff',true)='true'$$;
  create function public.is_active_employee() returns bool language sql stable as $$select current_setting('fixture.staff',true)='true'$$;
  create table public.quotes(id text primary key,customer_id text,job_id text,status text,public_token text,deleted_at timestamptz,sent_at timestamptz,
    title text,revision_info jsonb,accepted_at timestamptz,expiry_date date,updated_at timestamptz,grand_total numeric);
  grant select,update on public.quotes to authenticated;
  alter table public.quotes enable row level security;
  create policy permitted_staff on public.quotes to authenticated using (customer_id='client') with check (customer_id='client');
  create function public.track_quote_event(p_quote_id text,p_event_type text,p_metadata jsonb) returns jsonb language plpgsql
    as $$ begin
      if p_event_type='quote_accepted' then update public.quotes set status='Accepted',accepted_at=now() where id=p_quote_id; end if;
      return jsonb_build_object('ok',true);
    end $$;
  revoke all on function public.track_quote_event(text,text,jsonb) from public;
  `);
  await db.exec(await readFile(new URL('../supabase/migrations/20261201013000_quote_same_link.sql',import.meta.url),'utf8'));
  const seed=async(id,{version=1,family=id,customer='client',job='job',status='Sent',title='Example quote',days=20,accepted=false,total=2500}={})=>{
   await db.query(`insert into public.quotes values($1,$2,$3,$4,$1||'-token',null,
    case when $4='Draft' then null else now()-interval '1 day' end,$5,jsonb_build_object('familyId',$6::text,'revision',$7::int),
    case when $8::bool then now() else null end,(now() at time zone 'Australia/Brisbane')::date+$9::int,$10,$11)`,
    [id,customer,job,status,title,family,version,accepted,days,stamp,total]);
  };
  await seed('v1',{status:'Viewed'});
  await seed('v2',{family:'v1',version:2,status:'Draft',days:45,total:3100});
  await seed('v3',{family:'v1',version:3,customer:'other-client'});
  await seed('v4',{family:'v1',version:4,job:'other-job'});
  await seed('accepted',{status:'Accepted',accepted:true});
  await seed('amendment',{family:'accepted',version:2,status:'Draft'});
  await seed('expired',{days:-1});
  await seed('expired-draft',{family:'expired',version:2,status:'Draft'});
  await seed('never-sent',{status:'Draft'});
  await seed('test-draft',{family:'v1',version:9,status:'Draft',title:' TEST quote'});
  await seed('other-client-draft',{customer:'other-client',family:'v1',version:10,status:'Draft'});
  const get=async(sql,args=[]) => (await db.query(sql,args)).rows[0].result;
  const resolve=(id,token=id+'-token')=>get('select resolve_public_quote_link($1,$2) result',[id,token]);
  const track=(id,type)=>get('select track_quote_event($1,$2,\'{}\'::jsonb,$1||\'-token\') result',[id,type]);
  const publish=(id,timestamp=stamp)=>get('select publish_quote_revision_to_link($1,$2) result',[id,timestamp]);
  await db.exec("set fixture.staff='false';set role anon");
  assert.equal(await resolve('v1'),null);
  assert.equal(await resolve('v1','v2-token'),null);
  assert.equal(await resolve('v2'),null);
  await assert.rejects(()=>publish('v2'),/permission denied/);
  assert.equal((await track('never-sent','quote_accepted')).ok,false);
  await db.exec("reset role;set role authenticated");
  await assert.rejects(()=>publish('v2'),/Active staff/);
  await db.exec("set fixture.staff='true'");
  await assert.rejects(()=>publish('amendment'),/accepted quote/);
  await assert.rejects(()=>publish('expired-draft'),/no current live link/);
  await assert.rejects(()=>publish('test-draft'),/not eligible/);
  await assert.rejects(()=>publish('other-client-draft'),/not found/);
  await assert.rejects(()=>publish('v2','2026-11-30T00:00:00Z'),/draft changed/);
  const changed=await publish('v2');
  assert.equal(changed.status,'Sent');
  assert.equal(Number(changed.grand_total),3100);
  assert.equal(changed.revision_info.publication,'same_link');
  const older=await get("select to_jsonb(q) result from public.quotes q where id='v1'");
  assert.equal(changed.expiry_date,older.expiry_date);
  assert.equal(older.status,'Viewed');
  assert.equal(Number(older.grand_total),2500);
  await assert.rejects(()=>publish('v2'),/not eligible/);
  await db.exec('reset role;set role anon');
  assert.deepEqual(await resolve('v1'),{id:'v2',token:'v2-token'});
  assert.equal(await resolve('v1','v2-token'),null);
  assert.equal(await resolve('v2'),null);
  assert.equal(await resolve('accepted'),null);
  assert.equal((await track('v1','quote_accepted')).ok,false);
  assert.equal((await track('v2','quote_accepted')).ok,true);
  assert.equal((await track('v2','quote_declined')).ok,false);
  assert.deepEqual(await resolve('v1'),{id:'v2',token:'v2-token'});
 }finally{await db.close();}
});
