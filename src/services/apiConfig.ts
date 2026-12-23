/**
 * Centralized API & WebSocket origin resolver shared by all frontend services.
 * Ensures split deployments (e.g., Vercel frontend + Railway/Render backend)
 * always send HTTP and WebSocket traffic to the configured backend origin
 * instead of silently falling back to relative "/api/..." URLs on Vercel.
 */

declare const __AFTER_HOURS_API_ORIGIN__: string | undefined;
declare const __AFTER_HOURS_REQUIRE_API_ORIGIN__: boolean | undefined;

export function normalizeApiOrigin(raw: string | undefined | null): string {
  const trimmed = (raw ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';

  // Strip an accidental trailing "/api" segment so requests never become "/api/api/..."
  const withoutApiSuffix = trimmed.replace(/\/api$/i, '').replace(/\/+$/, '');

  let parsed: URL;
  try {
    parsed = new URL(withoutApiSuffix);
  } catch {
    throw new Error(
      `Invalid VITE_API_ORIGIN "${trimmed}". Expected an http(s) origin such as https://your-backend.onrender.com`
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(
      `Invalid VITE_API_ORIGIN protocol "${parsed.protocol}". Expected http:// or https://.`
    );
  }

  return parsed.origin;
}

function readConfiguredOrigin(): string {
  const viteOrigin =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_API_ORIGIN as string | undefined)
      : undefined;
  const mappedOrigin =
    typeof __AFTER_HOURS_API_ORIGIN__ === 'string' ? __AFTER_HOURS_API_ORIGIN__ : undefined;
  return viteOrigin || mappedOrigin || '';
}

function isOriginRequired(): boolean {
  return (
    typeof __AFTER_HOURS_REQUIRE_API_ORIGIN__ === 'boolean' &&
    __AFTER_HOURS_REQUIRE_API_ORIGIN__
  );
}

export function buildApiUrl(
  path: string,
  options?: { apiOrigin?: string; requireOrigin?: boolean }
): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const raw = options && 'apiOrigin' in options ? options.apiOrigin : readConfiguredOrigin();
  const origin = normalizeApiOrigin(raw);
  const requireOrigin = options?.requireOrigin ?? isOriginRequired();

  if (!origin) {
    if (requireOrigin) {
      throw new Error(
        'Missing VITE_API_ORIGIN environment variable. Set VITE_API_ORIGIN to your deployed backend origin (e.g. https://your-backend.onrender.com) and redeploy the frontend.'
      );
    }
    return normalizedPath;
  }

  return `${origin}${normalizedPath}`;
}

export function buildWsUrl(
  path = '/ws',
  options?: {
    apiOrigin?: string;
    requireOrigin?: boolean;
    fallbackProtocol?: string;
    fallbackHost?: string;
  }
): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const raw = options && 'apiOrigin' in options ? options.apiOrigin : readConfiguredOrigin();
  const origin = normalizeApiOrigin(raw);
  const requireOrigin = options?.requireOrigin ?? isOriginRequired();

  if (origin) {
    const wsOrigin = origin.replace(/^http/i, 'ws');
    return `${wsOrigin}${normalizedPath}`;
  }

  if (requireOrigin) {
    throw new Error(
      'Missing VITE_API_ORIGIN environment variable for WebSocket connection. Set VITE_API_ORIGIN to your deployed backend origin and redeploy the frontend.'
    );
  }

  const proto =
    options?.fallbackProtocol ??
    (typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'wss:' : 'ws:');
  const host =
    options?.fallbackHost ?? (typeof window !== 'undefined' ? window.location.host : '');
  return `${proto}//${host}${normalizedPath}`;
}
