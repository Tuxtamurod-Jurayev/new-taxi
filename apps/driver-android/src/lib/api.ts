import { io, Socket } from 'socket.io-client';

const API_OVERRIDE_KEY = 'yagona_driver_api_base_override';
const DEVICE_KEY = 'yagona_driver_device_id';
const TOKEN_KEY = 'yagona_driver_access_token';
const REFRESH_KEY = 'yagona_driver_refresh_token';

export function getApiBase(): string {
  return (
    localStorage.getItem(API_OVERRIDE_KEY) ||
    (import.meta as any).env?.VITE_API_BASE ||
    'https://yagona-taxi-api.onrender.com'
  );
}

export function setApiBaseOverride(url: string | null) {
  if (url && url.trim()) localStorage.setItem(API_OVERRIDE_KEY, url.trim().replace(/\/+$/, ''));
  else localStorage.removeItem(API_OVERRIDE_KEY);
}

export function getOrCreateDeviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `drv_dev_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_KEY);
}

export function setSessionTokens(token: string | null, refreshToken?: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
  if (refreshToken !== undefined) {
    if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken);
    else localStorage.removeItem(REFRESH_KEY);
  }
}

function mapNetworkError(err: any): any {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return new Error('Internet aloqasi mavjud emas. Tarmoqni tekshiring.');
  }
  if (err?.name === 'AbortError' || /failed to fetch|networkerror|load failed/i.test(String(err?.message || ''))) {
    return new Error('Xizmat vaqtincha mavjud emas. Qayta urinib ko‘ring.');
  }
  return err instanceof Error ? err : new Error('Xizmat vaqtincha mavjud emas. Qayta urinib ko‘ring.');
}

export async function apiFetch(path: string, options: RequestInit = {}, retries = 1): Promise<any> {
  const token = getToken();
  const base = getApiBase();
  const method = (options.method || 'GET').toUpperCase();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const res = await fetch(`${base}${path}`, { ...options, headers, signal: controller.signal });
      clearTimeout(timer);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err: any = new Error(data.message || `Xizmat xatoligi (${res.status})`);
        err.code = data.code;
        err.adminContact = data.adminContact;
        throw err;
      }
      return data;
    } catch (err: any) {
      clearTimeout(timer);
      const isTransient =
        err?.name === 'AbortError' ||
        /failed to fetch|networkerror|load failed/i.test(String(err?.message || ''));
      if (isTransient && attempt < retries && method === 'GET') {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
      throw mapNetworkError(err);
    }
  }
}

export function createSocket(token: string): Socket {
  return io(getApiBase(), {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  });
}

export function formatSum(n: number | undefined | null): string {
  const val = Math.round(Number(n || 0));
  return `${val.toLocaleString('uz-UZ').replace(/,/g, ' ')} so‘m`;
}
