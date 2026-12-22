const TOKEN_KEY = 'fleetopt_token';
const USER_KEY = 'fleetopt_user';

// When deployed on separate domains (e.g., frontend Vercel + backend Vercel/Render),
// set VITE_API_URL in your frontend env vars. Leaves empty string for local proxy / Docker Nginx.
export const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

function buildUrl(path) {
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_BASE}${path}`;
}

let dynamicTokenGetter = null;

export function setTokenGetter(fn) {
  dynamicTokenGetter = fn;
}

export function getToken() {
  if (dynamicTokenGetter) {
    const t = dynamicTokenGetter();
    if (t) return t;
  }
  return localStorage.getItem(TOKEN_KEY);
}

export function setAuth(token, user) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function apiRequest(path, options = {}) {
  const token = options.token ?? getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(buildUrl(path), {
    ...options,
    headers,
  });

  if (res.status === 401 && path !== '/api/auth/login') {
    window.dispatchEvent(new CustomEvent('fleetopt:unauthorized'));
  }

  const contentType = res.headers.get('content-type') || '';
  if (!res.ok) {
    let errMsg = `Request failed (${res.status})`;
    if (contentType.includes('application/json')) {
      const body = await res.json();
      if (typeof body.detail === 'string') {
        errMsg = body.detail;
      } else if (Array.isArray(body.detail) && body.detail.length > 0) {
        errMsg = body.detail
          .map((item) => {
            const field = Array.isArray(item.loc)
              ? item.loc.filter((p) => p !== 'body').join('.').replaceAll('_', ' ')
              : '';
            const msg = item.msg || 'Invalid value';
            return field ? `${field}: ${msg}` : msg;
          })
          .join(' • ');
      } else if (body.detail?.message) {
        errMsg = body.detail.errors
          ? `${body.detail.message} ${body.detail.errors.join(' ')}`
          : body.detail.message;
      }
    } else {
      const txt = await res.text();
      if (txt) errMsg = txt;
    }
    throw new Error(errMsg);
  }

  if (contentType.includes('application/json')) {
    return res.json();
  }
  return res.text();
}

export function createFleetWebSocket(onEvent) {
  const token = getToken();
  if (!token) return null;

  // Vercel Serverless Functions do not support persistent WebSocket upgrades.
  // Skip opening WS when targeting a vercel.app backend (use Step Tick / manual refresh).
  if (API_BASE.includes('.vercel.app')) {
    return null;
  }

  let url;
  if (API_BASE) {
    const wsBase = API_BASE.replace(/^http/i, 'ws');
    url = `${wsBase}/ws/fleet?token=${encodeURIComponent(token)}`;
  } else {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    url = `${proto}//${window.location.host}/ws/fleet?token=${encodeURIComponent(token)}`;
  }

  const ws = new WebSocket(url);
  ws.onmessage = (evt) => {
    try {
      const parsed = JSON.parse(evt.data);
      onEvent(parsed);
    } catch {
      // ignore malformed frame
    }
  };
  const pingTimer = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send('ping');
    }
  }, 25000);
  ws.addEventListener('close', () => clearInterval(pingTimer));
  return ws;
}

export const api = {
  get: (path, token) => apiRequest(path, { token }),
  post: (path, body, token) => apiRequest(path, { method: 'POST', body: JSON.stringify(body ?? {}), token }),
  put: (path, body, token) => apiRequest(path, { method: 'PUT', body: JSON.stringify(body ?? {}), token }),
  del: (path, token) => apiRequest(path, { method: 'DELETE', token }),
  uploadForm: async (path, formData, token) => {
    const t = token ?? getToken();
    const res = await fetch(buildUrl(path), {
      method: 'POST',
      headers: t ? { Authorization: `Bearer ${t}` } : {},
      body: formData,
    });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok) {
      let msg = `Upload failed (${res.status})`;
      if (contentType.includes('application/json')) {
        const b = await res.json();
        if (typeof b.detail === 'string') msg = b.detail;
      }
      throw new Error(msg);
    }
    return contentType.includes('application/json') ? res.json() : res.text();
  },
  openPrivateFile: async (path, fallbackName = 'document') => {
    const token = getToken();
    const res = await fetch(buildUrl(path), {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error(`Unable to open file (${res.status})`);
    const blob = await res.blob();
    const blobUrl = URL.createObjectURL(blob);
    const win = window.open(blobUrl, '_blank', 'noopener,noreferrer');
    if (!win) {
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = fallbackName;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  },
  downloadCsv: async () => {
    const token = getToken();
    const res = await fetch(buildUrl('/api/analytics/export/csv'), {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error('Failed to export report');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fleetopt_analytics_report.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
};
