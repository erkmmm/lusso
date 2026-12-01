import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const require = createRequire(import.meta.url);
const {PGlite}=require(process.env.PGLITE_PATH || '@electric-sql/pglite');
const organizer='11111111-1111-4111-8111-111111111111';
const riley='22222222-2222-4222-8222-222222222222';
const tony='33333333-3333-4333-8333-333333333333';
const outsider='44444444-4444-4444-8444-444444444444';

test('calendar migration isolates recipient rows and queues only targeted pushes',async()=>{
 const db=new PGlite();
 try {
  await db.exec(`
   create role anon; create role authenticated; create schema auth; create schema net;
   create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('fixture.uid',true),'')::uuid $$;
   grant usage on schema auth to authenticated, anon;
   create table public.profiles(id uuid primary key, status text, account_type text, display_name text, employee_role text, is_employee boolean);
   grant select on public.profiles to authenticated;
   insert into public.profiles values
     ('${organizer}','active','account_manager','Organizer',null,true),
     ('${riley}','active','standard_user','Riley','measurer',true),
     ('${tony}','active','standard_user','Tony','salesperson',true),
     ('${outsider}','active','standard_user','Uninvited','measurer',true);
   create publication supabase_realtime;
   create table public.internal_notify_config(id int, token text);
   insert into public.internal_notify_config values (1,'fixture token');
   create table public.fixture_push(payload jsonb);
   create function net.http_post(url text, headers jsonb, body jsonb) returns bigint language sql
     as $$ insert into public.fixture_push(payload) values(body) returning 1::bigint $$;
  `);
  await db.exec(await readFile(new URL('../supabase/migrations/calendar_events.sql',import.meta.url),'utf8'));
  await db.exec('grant select, insert, update, delete on public.calendar_events to authenticated; alter table public.profiles rename column account_type to role;');
  await db.exec(await readFile(new URL('../supabase/migrations/20261201010000_calendar_rsvps.sql',import.meta.url),'utf8'));
  async function as(who){await db.exec(`reset role; set fixture.uid='${who}'; set role authenticated;`);}
  async function rows(q){return (await db.query(q)).rows;}
  await as(organizer);
  assert.equal((await rows('select id from calendar_staff_directory()')).length,4);
  await db.query(`insert into calendar_events(id,title,event_type,start_at,end_at,created_by,assigned_to,assignees)
     values('visit','Fixture Check','check_measure','2026-12-03T05:00:00Z','2026-12-03T05:30:00Z',$1,$2,$3::text[])`,
     [organizer,riley,[riley,tony,riley,'legacy non-account']]);
  assert.deepEqual((await rows('select attendee_id from calendar_invitations order by attendee_id')).map(r=>r.attendee_id),[riley,tony]);
  await db.exec('reset role');
  const pushes=await rows('select payload from fixture_push');
  assert.deepEqual(pushes.map(({payload})=>payload.calendarInvite.attendeeId).sort(),[riley,tony]);
  assert.ok(pushes.every(({payload})=>payload.notification===undefined));
  await as(outsider);
  assert.equal((await rows('select * from calendar_invitations')).length,0);
  assert.equal((await rows("select calendar_invitation_action('visit','accepted') as ok"))[0].ok,false);
  await as(riley);
  assert.equal((await rows('select id from calendar_events')).length,1);
  assert.deepEqual((await rows('select attendee_id from calendar_invitations')).map(r=>r.attendee_id),[riley]);
  assert.equal((await rows("select calendar_invitation_action('visit','accepted') as ok"))[0].ok,true);
  assert.equal((await rows('select response from calendar_invitations'))[0].response,'accepted');
  await as(tony);
  assert.equal((await rows('select response from calendar_invitations'))[0].response,'pending');
  await as(organizer);
  await db.exec("update calendar_events set notes='No new notification' where id='visit'");
  await db.exec('reset role');
  assert.equal((await rows('select payload from fixture_push')).length,2);
  await as(organizer);
  await db.exec("update calendar_events set start_at='2026-12-03T06:00:00Z', end_at='2026-12-03T06:30:00Z' where id='visit'");
  assert.deepEqual((await rows('select response from calendar_invitations')).map(r=>r.response),['pending','pending']);
  await db.exec('reset role');
  assert.equal((await rows('select payload from fixture_push')).length,4);
  await as(organizer);
  await db.exec("update calendar_events set status='cancelled' where id='visit'");
  assert.equal((await rows('select * from calendar_invitations')).length,0);
 } finally {await db.close();}
});
