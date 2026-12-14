/**
 * Shared fetch wrapper: credentials + CSRF token.
 * Handles 401 → redirect to login, 403 → permission error.
 */

const API_BASE = import.meta.env.VITE_API_URL || '';

let csrfToken = null;

export async function fetchCsrf() {
  const res = await fetch(`${API_BASE}/api/csrf-token`, { credentials: 'include' });
  if (res.ok) {
    const data = await res.json();
    csrfToken = data.csrf_token;
  }
  return csrfToken;
}

export function getCsrfToken() {
  return csrfToken;
}

export class ApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

export async function api(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = { ...(options.headers || {}) };

  // Attach CSRF on state-changing requests (always refresh token for login/register)
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const needsFreshCsrf =
      !csrfToken || path.includes('/login') || path.includes('/register');
    if (needsFreshCsrf) await fetchCsrf();
    if (csrfToken) headers['X-CSRFToken'] = csrfToken;
  }

  // JSON body (skip for FormData)
  let body = options.body;
  if (body && !(body instanceof FormData) && typeof body === 'object') {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      method,
      headers,
      body,
      credentials: 'include',
    });
  } catch {
    throw new ApiError('Cannot reach API — is the Flask backend running on port 5000?', 0, {});
  }

  if (res.status === 401) {
    const data = await res.json().catch(() => ({}));
    // /api/me is a session probe — AuthContext handles it. Never hard-reload
    // on auth pages or we'd loop: 401 → /login → remount → /api/me → 401…
    const isSessionProbe =
      path.includes('/me') ||
      path.includes('/login') ||
      path.includes('/register') ||
      path.includes('/csrf');
    const onAuthPage = ['/login', '/signup', '/'].includes(window.location.pathname);
    if (!isSessionProbe && !onAuthPage) {
      window.location.assign('/login');
    }
    throw new ApiError(data.error || 'Authentication required', 401, data);
  }

  if (res.status === 403) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(data.error || 'You do not have permission to do that.', 403, data);
  }

  // CSV download
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('text/csv')) {
    if (!res.ok) throw new ApiError('Export failed', res.status);
    return res.blob();
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const fallback =
      res.status === 502 || res.status === 503
        ? 'Cannot reach API — start the Flask backend (python app.py in backend/)'
        : 'Request failed';
    throw new ApiError(data.error || fallback, res.status, data);
  }
  return data;
}

export function formatMoney(cents) {
  if (cents == null) return '$0.00';
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const dollars = (abs / 100).toFixed(2);
  return neg ? `-$${dollars}` : `$${dollars}`;
}
