import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { createHmac, webcrypto } from 'node:crypto';
import vm from 'node:vm';
import { storeAttachments, twilioAttachments } from '../supabase/functions/comms-inbound/attachments.ts';

const account = 'AC' + 'a'.repeat(32), sid = 'MM' + 'b'.repeat(32), media = 'ME' + 'c'.repeat(32);
const origin = 'https://test.supabase.co/functions/v1/comms-inbound';
const mediaUrl = `https://api.twilio.com/2010-04-01/Accounts/${account}/Messages/${sid}/Media/${media}`;
const photo = new Uint8Array([255,216,255,224,1,2,3]);
const env = { TWILIO_ACCOUNT_SID: account, TWILIO_AUTH_TOKEN: 'fictional-token', RESEND_API_KEY: 'fictional-key', RESEND_WEBHOOK_SECRET: 'whsec_' + Buffer.from('fictional-key').toString('base64') };

async function harness({ failUpload = false, failDownload = false } = {}) {
  let handler;
  const saved = new Map(), blobs = new Map(), requests = [];
  const admin = {
    rpc: async name => ({ data: name === 'match_customer_by_phone' ? 'customer-a' : null, error: null }),
    storage: { from(bucket) { assert.equal(bucket, 'communication-attachments'); return {
      async upload(path, bytes) { if (failUpload) return { error: new Error('storage down') }; blobs.set(path, bytes); return { error: null }; },
    }; } },
    from(table) {
      let row, opts;
      const q = {};
      for (const method of ['select','eq','neq','is','ilike','limit','not','order','gte','update']) q[method] = () => q;
      q.insert = value => { row = value; return q; };
      q.upsert = (value, options) => { row = value; opts = options; return q; };
      q.maybeSingle = async () => ({ data: table === 'reply_tokens' ? { enquiry_id: 'enquiry-a', job_id: null, customer_id: null } : null });
      q.then = resolve => {
        if (row) { const key = row.inbound_provider_id || crypto.randomUUID(); if (!saved.has(key) || !opts?.ignoreDuplicates) saved.set(key, row); }
        return Promise.resolve({ error: null, data: table === 'jobs' ? [{ id: 'job-a' }] : [] }).then(resolve);
      };
      return q;
    },
  };
  const context = vm.createContext({
    Deno: { env: { get: key => env[key] }, serve: fn => handler = fn },
    crypto: webcrypto, URL, URLSearchParams, Request, Response, TextEncoder, Uint8Array, AbortSignal,
    btoa, atob, console,
    fetch: async (url, init) => {
      url = String(url); requests.push({ url, init });
      if (url.endsWith('/attachments/att-1')) return Response.json({ filename: 'garden.jpg', content_type: 'image/jpeg', download_url: 'https://example.cloudfront.net/photo', size: photo.length });
      if (url.startsWith('https://api.resend.com/')) return Response.json({ subject: 'Re: awning', text: 'Here are the photos', message_id: '<mail-1>', attachments: [{ id: 'att-1' }] });
      if (failDownload) return new Response('unavailable', { status: 503 });
      return new Response(photo);
    },
  });
  const modules = new Map();
  async function load(url) {
    if (modules.has(url.href)) return modules.get(url.href);
    const code = stripTypeScriptTypes(await readFile(url, 'utf8'));
    const mod = new vm.SourceTextModule(code, { context, identifier: url.href }); modules.set(url.href, mod);
    await mod.link(async (specifier, parent) => {
      if (specifier.startsWith('jsr:')) {
        const dep = new vm.SyntheticModule(['createClient'], function () { this.setExport('createClient', () => admin); }, { context });
        return dep;
      }
      return load(new URL(specifier, parent.identifier));
    });
    return mod;
  }
  const entry = await load(new URL('../supabase/functions/comms-inbound/index.ts', import.meta.url)); await entry.evaluate();
  return { saved, blobs, requests,
    async sms({ text = '', signed = true } = {}) {
      const params = new URLSearchParams({ From: '+61400000001', To: '+61400000002', Body: text, NumMedia: '1', MessageSid: sid, MediaUrl0: mediaUrl, MediaContentType0: 'image/jpeg' });
      let input = origin; for (const key of [...params.keys()].sort()) input += key + params.get(key);
      const signature = createHmac('sha1', env.TWILIO_AUTH_TOKEN).update(input).digest('base64');
      return handler(new Request(origin, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': signed ? signature : 'wrong' }, body: params.toString() }));
    },
    async email() {
      const body = JSON.stringify({ type: 'email.received', data: { email_id: 'email-1', from: 'Customer <customer@example.com>', to: ['q-12345678@reply.lusso.com.au'], subject: 'Re: awning' } });
      const id = 'event-1', ts = Math.floor(Date.now()/1000).toString();
      const signature = createHmac('sha256', Buffer.from('fictional-key')).update(`${id}.${ts}.${body}`).digest('base64');
      return handler(new Request(origin, { method: 'POST', headers: { 'content-type': 'application/json', 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': `v1,${signature}` }, body }));
    },
  };
}

test('signed photo-only MMS is saved on the matching customer/job, with private media', async () => {
  const h = await harness(); assert.equal((await h.sms()).status, 200);
  const row = [...h.saved.values()][0]; assert.equal(row.customer_id, 'customer-a'); assert.equal(row.job_id, 'job-a'); assert.equal(row.body, '');
  assert.equal(row.attachments.length, 1); assert.equal(h.blobs.size, 1); assert.ok(!JSON.stringify(row).includes('https:'));
  assert.match(h.requests[0].init.headers.Authorization, /^Basic /);
  await h.sms(); assert.equal(h.saved.size, 1); assert.equal(h.blobs.size, 1);
});
test('signed email photo stays on the authoritative enquiry, and duplicate webhook is harmless', async () => {
  const h = await harness(); assert.equal((await h.email()).status, 200);
  const row = [...h.saved.values()][0]; assert.equal(row.enquiry_id, 'enquiry-a'); assert.equal(row.customer_id, null); assert.equal(row.job_id, null);
  assert.equal(row.body, 'Here are the photos'); assert.equal(row.attachments[0].filename, 'garden.jpg'); assert.equal(h.blobs.size, 1);
  assert.equal(h.requests.at(-1).init.headers.Authorization, undefined);
  await h.email(); assert.equal(h.saved.size, 1);
});
test('unsigned MMS never downloads or stores customer media', async () => {
  const h = await harness(); assert.equal((await h.sms({ signed: false })).status, 403); assert.equal(h.saved.size, 0); assert.equal(h.requests.length, 0);
});
for (const options of [{ failUpload: true }, { failDownload: true }]) test(`media failures request provider retry (${Object.keys(options)[0]})`, async () => {
  const h = await harness(options); assert.equal((await h.sms({ text: 'Photo' })).status, 500); assert.equal(h.saved.size, 0);
  assert.equal((await h.email()).status, 500); assert.equal(h.saved.size, 0);
});
test('Twilio credentials cannot be sent to an arbitrary URL', () => {
  assert.throws(() => twilioAttachments(new URLSearchParams({ NumMedia:'1', MessageSid:sid, MediaUrl0:'https://evil.example/photo' }), account, 'token'));
});
test('unsupported or oversized files remain visible as attachment notices', async () => {
  const out = await storeAttachments({}, 'message', [
    { id:'1', filename:'unsafe.html', contentType:'text/html', url:'https://unused.example' },
    { id:'2', filename:'huge.jpg', contentType:'image/jpeg', size:21*1024*1024, url:'https://unused.example' },
  ]);
  assert.equal(out.length, 2); assert.ok(out.every(file => file.error && !file.path));
});
