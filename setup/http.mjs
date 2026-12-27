// A small client of the public APIs: JSON, cookies like a browser, and errors that never repeat what was sent.

export class HttpError extends Error {
  constructor(method, url, status, answer) {
    super(`${method} ${new URL(url).pathname}: ${status}${answer ? ` ${answer}` : ''}`);
    this.status = status;
  }
}

/** What an error answer says, without anything else that it may have. */
function reason(text) {
  try {
    const e = JSON.parse(text);
    const inner = e.error && typeof e.error === 'object' ? e.error : e;
    return [inner.code ?? inner.title ?? (typeof e.error === 'string' ? e.error : ''), inner.message ?? inner.detail ?? ''].filter(Boolean).join(' ').slice(0, 300);
  } catch {
    return '';
  }
}

export class Client {
  /** @param base the address of the application
   *  @param origin its public address, which a browser would tell */
  constructor(base, { origin = base, headers = {} } = {}) {
    this.base = base.replace(/\/$/, '');
    this.headers = { origin: new URL(origin).origin, ...headers };
    this.cookies = new Map();
  }

  async raw(method, path, body, headers = {}) {
    const url = this.base + path;
    const response = await fetch(url, {
      method,
      redirect: 'manual',
      signal: AbortSignal.timeout(120_000),
      headers: {
        accept: 'application/json',
        ...this.headers,
        ...(this.cookies.size > 0 ? { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const line of response.headers.getSetCookie()) {
      const [pair, ...attributes] = line.split(';');
      const at = pair.indexOf('=');
      const [name, value] = [pair.slice(0, at).trim(), pair.slice(at + 1).trim()];
      const gone = value === '' || attributes.some((a) => /^\s*max-age=(0|-\d+)\s*$/i.test(a));
      if (gone) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return response;
  }

  async call(method, path, body, headers) {
    const response = await this.raw(method, path, body, headers);
    const text = await response.text();
    if (!response.ok) throw new HttpError(method, this.base + path, response.status, reason(text));
    return text === '' ? null : JSON.parse(text);
  }

  get(path) {
    return this.call('GET', path);
  }
  post(path, body = {}) {
    return this.call('POST', path, body);
  }
  put(path, body = {}) {
    return this.call('PUT', path, body);
  }
  patch(path, body = {}) {
    return this.call('PATCH', path, body);
  }
}

export const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** Asks again until there is an answer, or gives up with the error of what was waited for. */
export async function until(what, seconds, ask, pause = 1000) {
  const end = Date.now() + seconds * 1000;
  let last;
  for (;;) {
    try {
      const answer = await ask();
      if (answer) return answer;
      last = undefined;
    } catch (err) {
      last = err;
    }
    if (Date.now() > end) throw new Error(`${what}${last ? ` (${last.message})` : ''}`);
    await wait(pause);
  }
}
