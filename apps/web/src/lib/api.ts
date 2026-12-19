import { io, Socket } from 'socket.io-client';

export type UserRole = 'customer' | 'driver' | 'admin';

export const TASHKENT_PLACES = [
  { name: 'Amir Temur xiyoboni', lat: 41.3111, lng: 69.2797 },
  { name: 'Chorsu bozori', lat: 41.3265, lng: 69.2345 },
  { name: 'Tashkent City', lat: 41.3168, lng: 69.2485 },
  { name: 'Toshkent Xalqaro Aeroporti', lat: 41.2579, lng: 69.2812 },
  { name: 'Shimoliy Vokzal', lat: 41.2929, lng: 69.2877 },
  { name: 'Chilonzor metro', lat: 41.2747, lng: 69.2044 },
  { name: 'Buyuk Ipak Yo‘li', lat: 41.3256, lng: 69.3282 },
  { name: 'Sergeli Yakkasaroy', lat: 41.2245, lng: 69.2215 },
];

export function getToken(): string | null {
  return localStorage.getItem('yagona_token');
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem('yagona_token', token);
  else localStorage.removeItem('yagona_token');
}

const envApiUrl = ((import.meta as any).env?.VITE_API_URL || '').trim().replace(/\/+$/, '');
const isLocalHost =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
const API_BASE = envApiUrl || (isLocalHost ? '' : 'https://yagona-taxi-api.onrender.com');

export async function apiFetch<T = any>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const url = path.startsWith('http') ? path : `${API_BASE}${path}`;
  const res = await fetch(url, { ...options, headers });
  if (!res.ok) {
    let message = `Xatolik (${res.status})`;
    try {
      const err = await res.json();
      message = err.message || message;
    } catch {
      // ignore
    }
    throw new Error(Array.isArray(message) ? message.join(', ') : message);
  }
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    return res.json();
  }
  const text = await res.text();
  if (path.startsWith('/api') && ct.includes('text/html')) {
    throw new Error('Backend API serverga ulanib bo‘lmadi. Server ishlayotganini yoki VITE_API_URL sozlamasini tekshiring.');
  }
  return text as unknown as T;
}

export function createSocket(token: string): Socket {
  return io(API_BASE || '/', {
    auth: { token },
    transports: ['websocket', 'polling'],
  });
}

export function formatSum(amount: number): string {
  return `${new Intl.NumberFormat('uz-UZ').format(Math.round(amount || 0))} so'm`;
}
