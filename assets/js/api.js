// Thin fetch wrapper for the PHP JSON API.

let csrf = null;
export const setCsrf = (token) => { csrf = token; };

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function request(method, url, body, { timeout = 10000 } = {}) {
  const headers = { Accept: 'application/json' };
  const opts = { method, credentials: 'same-origin', headers, cache: 'no-store' };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  if (method !== 'GET' && csrf) headers['X-CSRF-Token'] = csrf;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  opts.signal = ctrl.signal;

  let res;
  try {
    res = await fetch(url, opts);
  } catch (e) {
    throw new ApiError(ctrl.signal.aborted ? 'Server took too long to respond' : 'Cannot reach the server', 0);
  } finally {
    clearTimeout(timer);
  }

  let data = null;
  try { data = await res.json(); } catch { /* non-JSON response */ }

  if (res.status === 401 && !url.startsWith('api/auth.php')) {
    window.dispatchEvent(new CustomEvent('auth-lost'));
  }
  if (!res.ok) {
    throw new ApiError((data && (data.error || data.message)) || `Server error (HTTP ${res.status})`, res.status, data);
  }
  return data;
}

export const api = {
  get: (url, opts) => request('GET', url, undefined, opts),
  post: (url, body = {}, opts) => request('POST', url, body, opts),
};
