/**
 * Shared fetch wrapper: credentials + in-memory CSRF + Bearer access token.
 * Cross-origin Render deploys cannot rely on reading API cookies from the SPA origin.
 */

const API_BASE = import.meta.env.VITE_API_URL || '';
const ACCESS_TOKEN_KEY = 'rw_access_token';

let csrfToken = null;
let accessToken = null;

try {
  accessToken = sessionStorage.getItem(ACCESS_TOKEN_KEY) || null;
} catch {
  accessToken = null;
}

export async function fetchCsrf() {
  const res = await fetch(`${API_BASE}/api/csrf-token`, { credentials: 'include' });
  if (!res.ok) {
    csrfToken = null;
    return null;
  }
  const data = await res.json();
  csrfToken = data.csrf_token || null;
  return csrfToken;
}

export function getCsrfToken() {
  return csrfToken;
}

export function setAccessToken(token) {
  accessToken = token || null;
  try {
    if (accessToken) sessionStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    else sessionStorage.removeItem(ACCESS_TOKEN_KEY);
  } catch {
    /* ignore quota / private mode */
  }
}

export function getAccessToken() {
  return accessToken;
}

export function clearAccessToken() {
  setAccessToken(null);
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

  // Stateless CSRF: token from JSON body stored in JS — never read from document.cookie
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const needsFreshCsrf =
      !csrfToken || path.includes('/login') || path.includes('/register');
    if (needsFreshCsrf) await fetchCsrf();
    if (csrfToken) headers['X-CSRFToken'] = csrfToken;
  }

  if (accessToken && !headers.Authorization) {
    headers.Authorization = `Bearer ${accessToken}`;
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
    const isSessionProbe =
      path.includes('/me') ||
      path.includes('/login') ||
      path.includes('/register') ||
      path.includes('/csrf');
    const onAuthPage = ['/login', '/signup', '/'].includes(window.location.pathname);
    if (!isSessionProbe && !onAuthPage) {
      clearAccessToken();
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

  // Persist Bearer token from auth responses (login / register)
  if (data.access_token) {
    setAccessToken(data.access_token);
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
