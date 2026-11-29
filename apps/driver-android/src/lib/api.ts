import { io, Socket } from 'socket.io-client';

export const API_BASE =
  (import.meta as any).env?.VITE_API_BASE || 'http://10.0.2.2:3001';

const DEVICE_KEY = 'yagona_driver_device_id';
const TOKEN_KEY = 'yagona_driver_access_token';
const REFRESH_KEY = 'yagona_driver_refresh_token';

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

export async function apiFetch(path: string, options: RequestInit = {}) {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error(data.message || `Xatolik (${res.status})`);
    err.code = data.code;
    err.adminContact = data.adminContact;
    throw err;
  }
  return data;
}

export function createSocket(token: string): Socket {
  return io(API_BASE, {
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
