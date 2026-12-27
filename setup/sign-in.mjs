// Signs in to an application as the administrator, in the same way as a person: with single sign-on through the sign-in page
// of Keycloak, and with separate sign-ins through the sign-in of the application, which also makes the first administrator.
import { Client, HttpError } from './http.mjs';
import { CLIENT_IDS } from './names.mjs';

/** The applications take changes only with this header, which a page of another site cannot add. */
const headers = (app) => ({ 'x-requested-with': CLIENT_IDS[app] });

/** A client that has not signed in, by the way of the separate sign-ins. */
export const visitor = (app, s) => new Client(`http://proxy:8083/${app}`, { origin: s.url(app), headers: headers(app) });

/** The text of an attribute in a page. The &amp; goes last, so that nothing is read twice. */
export const unescape = (s) => s.replaceAll('&#x2F;', '/').replaceAll('&#x3D;', '=').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&');

/** The person got no further: the password is not right, or something more than the password is asked. */
export class Refused extends Error {
  constructor(secondStep = false) {
    super('the sign-in was not accepted');
    this.secondStep = secondStep;
  }
}

/** @returns a client that is signed in to the application */
export async function signIn(app, s, secrets, auth) {
  if (s.shared) return throughKeycloak(app, s, auth, s.admin);
  try {
    return await withPassword(app, s, secrets);
  } catch (err) {
    throw err instanceof HttpError && [400, 401, 403].includes(err.status) ? new Refused() : err;
  }
}

async function withPassword(app, s, secrets) {
  const client = visitor(app, s);
  const { email, password, name } = s.admin;
  if (app === 'workflows') {
    if ((await client.get('/api/v1/auth/status')).setupRequired) await client.post('/api/v1/auth/setup', { code: secrets.setupCode, organization: s.organization, name, email, password, locale: s.language });
    else await client.post('/api/v1/auth/login', { email, password });
  } else if (app === 'cluster') {
    await client.post('/api/v1/auth/login', { email, password });
  } else if (app === 'audit') {
    if ((await client.get('/api/v1/info')).needsSetup) await client.post('/api/v1/setup', { code: secrets.setupCode, name, email, password, language: s.language });
    await client.post('/api/v1/sign-in', { email, password });
  } else {
    // Making the first administrator signs in too. When there is one already, the answer is 409.
    await client.post('/api/v1/setup', { code: secrets.setupCode, name, email, password }).catch(async (err) => {
      if (!(err instanceof HttpError) || err.status !== 409) throw err;
      await client.post('/api/v1/session', { email, password });
    });
  }
  return client;
}

/** The steps that a browser takes. The session of Keycloak is kept in `auth`, so the password is given only once.
 *  @param s only its function url and its language are used */
export async function throughKeycloak(app, s, auth, { email, password }) {
  const client = new Client(s.url(app), { headers: headers(app) });
  // The choice of the start page. An application that makes the organisation at this sign-in makes it in this language.
  if (s.language) client.cookies.set('workbench_preferences', `language=${s.language}`);
  auth.client ??= new Client(s.url('auth'));
  const follow = async (response, from) => {
    const to = response.headers.get('location');
    if (response.status < 300 || response.status > 399 || !to) throw new Error(`the sign-in stopped at ${from} with the status ${response.status}`);
    return new URL(to, from);
  };
  const step = (url, method = 'GET', form) => {
    const c = url.origin === new URL(auth.client.base).origin ? auth.client : client;
    if (new URL(c.base).origin !== url.origin) throw new Error(`the sign-in leads to an unknown address: ${url.origin}`);
    return form ? postForm(c, url, form) : c.raw(method, url.pathname + url.search, undefined, { accept: 'text/html' });
  };
  let url = new URL('/auth/oidc/login?next=/', client.base);
  for (let i = 0; i < 10; i++) {
    let response = await step(url);
    if (response.status === 200) {
      const page = await response.text();
      const action = /<form[^>]*\bid="kc-form-login"[^>]*\baction="([^"]+)"/.exec(page)?.[1];
      if (!action) break;
      const target = new URL(unescape(action), url);
      response = await step(target, 'POST', { username: email, password, credentialId: '' });
      // The same form again means a wrong password. Another page asks for a code, a new password or something else.
      if (response.status === 200) throw new Refused(!/\bid="kc-form-login"/.test(await response.text()));
    }
    const next = await follow(response, url);
    if (next.origin === new URL(client.base).origin && !next.pathname.startsWith('/auth/')) {
      if (/[?&]error/.test(next.search)) throw new Error('the application did not accept the sign-in');
      return client;
    }
    url = next;
  }
  throw new Error('the sign-in did not come to its end');
}

async function postForm(c, url, form) {
  const cookie = [...c.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  const response = await fetch(url, {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(60_000),
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: url.origin, cookie, accept: 'text/html' },
    body: new URLSearchParams(form),
  });
  for (const line of response.headers.getSetCookie()) {
    const [name, ...value] = line.split(';')[0].split('=');
    c.cookies.set(name.trim(), value.join('='));
  }
  return response;
}
