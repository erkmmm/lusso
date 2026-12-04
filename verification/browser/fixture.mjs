export const fixtureOrigin = 'https://lusso-verification.invalid';
export const fixtureKey = 'lusso-local-verification-key';
export const staffEmail = 'manager@example.invalid';
export const staffPassword = 'verification-only-password';
export const calendarTitle = 'Verification calendar check measure';
const customer = { id: 'fixture-customer', name: 'Fictional Customer', email: staffEmail };
export const project = {
  id: 'fixture-job', job_number: 'LUS-FIXTURE-1', title: 'Verification sample project',
  customer_id: customer.id, status: 'New', created_at: '2026-12-01T00:00:00.000Z', updated_at: '2026-12-01T00:00:00.000Z',
  site_address: '1 Sample Street',
};
const user = {
  id: '937247a1-163a-42a9-83cd-03a0851f2ea7', email: staffEmail,
  aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {},
};
const quote = {
  id: 'fixture-v1', customerId: customer.id, jobId: project.id, quoteNumber: 'QT-FIXTURE',
  title: 'Verification supply quote', status: 'Sent', publicToken: 'fixture-v1-key',
  siteAddress: project.site_address, createdAt: project.created_at, sentAt: project.created_at,
  expiryDate: '2099-12-31', includesGST: true, gstRate: 10, depositType: 'Percentage', depositValue: 50,
  lineItems: [{ id: 'line-1', type: 'Required', location: 'Deck', productNameSnapshot: 'Sample shade',
    displayName: 'Sample shade', quantity: 1, unitCostPrice: 100, marginPercent: 0, taxable: true, description: 'Supply only.' }],
};
export const quotePath = `/quotes/${quote.id}/preview?t=${quote.publicToken}`;
const matchesQuote = (body, item) => body?.p_id === item.id && body?.p_token === item.publicToken;

const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
function authSession() {
  const expires = Math.floor(Date.now() / 1000) + 3600;
  return {
    access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, exp: expires })}.fixture`,
    refresh_token: 'fixture-refresh-token', expires_in: 3600, expires_at: expires,
    token_type: 'bearer', user,
  };
}

// Every write is forbidden unless it has a named, synthetic-only implementation.
// The app keeps its normal Supabase client, authentication, router and data layer.
export async function installFixture(context, appOrigin) {
  const denied = [];
  const requests = [];
  const state = {
    profiles: [{ ...user, role: 'account_manager', display_name: 'Verification Manager',
      status: 'active', is_employee: false, employee_profile_completed: true }],
    calendar_events: [],
    customers: [{ ...customer, phone: '', created_at: project.created_at }],
    jobs: [project],
    business_settings: [{ id: 1, settings: { businessEmail: staffEmail, businessPhone: '',
      businessPhoneSms: '', businessAddress: project.site_address, businessWebsite: '', businessABN: '',
      paymentDetails: { bankName: '', accountName: '', bsb: '', accountNumber: '', paymentLink: '' } } }],
  };
  const allowCors = {
    'access-control-allow-origin': appOrigin,
    'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
    'access-control-allow-headers': '*',
    'access-control-expose-headers': 'content-range, range-unit',
  };
  await context.addInitScript(() => {
    localStorage.setItem('lusso_push_prompt_snoozed_until', '4102444800000');
  });
  await context.routeWebSocket('**/*', socket => {
    const url = new URL(socket.url());
    denied.push(`WS ${url.origin}${url.pathname}`);
    return socket.close({ code: 1008, reason: 'Verification does not connect to live sockets' });
  });
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const destination = `${method} ${url.origin}${url.pathname}`;
    const respond = (json, status = 200) => route.fulfill({ json, status, headers: allowCors });
    const deny = async () => {
      denied.push(destination);
      if (url.origin === appOrigin || url.origin === fixtureOrigin) {
        return respond({ message: 'External side effect blocked by isolated verification' }, 451);
      }
      return route.abort('blockedbyclient');
    };

    if (url.origin === appOrigin) {
      const dynamic = /^\/(?:api|m|auth|rest|storage|functions)(?:\/|$)/.test(url.pathname);
      if (!dynamic && ['GET', 'HEAD'].includes(method)) return route.continue();
      return deny();
    }
    if (url.origin !== fixtureOrigin) return deny();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: allowCors });

    requests.push(`${method} ${url.pathname}`);
    if (url.pathname === '/auth/v1/token' && method === 'POST' && url.searchParams.get('grant_type') === 'password') {
      const body = request.postDataJSON();
      return body?.email === staffEmail && body?.password === staffPassword
        ? respond(authSession()) : respond({ msg: 'Invalid login credentials', error_code: 'invalid_credentials' }, 400);
    }
    if (url.pathname === '/auth/v1/user' && method === 'GET') return respond(user);
    if (url.pathname === '/auth/v1/logout' && method === 'POST') return route.fulfill({ status: 204, headers: allowCors });

    const rpc = url.pathname.match(/^\/rest\/v1\/rpc\/([^/]+)$/)?.[1];
    if (rpc && method === 'POST') {
      const body = request.postDataJSON();
      const validLink = matchesQuote(body, quote);
      switch (rpc) {
        case 'get_public_quote': return respond(validLink ? quote : null);
        case 'get_public_quote_customer': return respond(validLink ? customer : null);
        case 'get_install_request_by_token': return respond(null);
        case 'track_quote_event':
          if (body.p_quote_id !== quote.id || body.p_token !== quote.publicToken
            || !['quote_first_opened', 'quote_viewed', 'quote_live_heartbeat', 'quote_live_end'].includes(body.p_event_type)) return deny();
          return respond(null);
        default: return deny();

      }
    }

    const table = url.pathname.match(/^\/rest\/v1\/([a-z_]+)$/)?.[1];
    if (table === 'calendar_events' && method === 'POST') {
      const event = request.postDataJSON();
      if (event?.title !== calendarTitle || event.customer_id !== customer.id || event.job_id !== project.id
        || event.created_by !== 'Verification Manager' || event.assignees?.length !== 0) return deny();
      state.calendar_events = [...state.calendar_events.filter(saved => saved.id !== event.id), event];
      return route.fulfill({ status: 201, headers: allowCors });
    }
    if (table && ['GET', 'HEAD'].includes(method)) {
      const rows = (state[table] || []).filter(row => [...url.searchParams].every(([key, value]) =>
        !value.startsWith('eq.') || String(row[key]) === value.slice(3)));
      if (method === 'HEAD') return route.fulfill({ status: 200, headers: { ...allowCors, 'content-range': `*/${rows.length}` } });
      const acceptsObject = request.headers().accept?.includes('application/vnd.pgrst.object');
      return acceptsObject && !rows.length
        ? respond({ code: 'PGRST116', message: 'No rows' }, 406)
        : respond(acceptsObject ? rows[0] : rows);
    }
    return deny();
  });
  return {
    denied, requests,
    calendarEvents() { return [...state.calendar_events]; },
    staffProfile(overrides) { Object.assign(state.profiles[0], overrides); },
  };
}
