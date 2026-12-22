export const USER_AGENT = 'MarocTurf-Apify-Actor/1.0 (+https://github.com/J0L30/marocturf-apify)';

/**
 * Fetch a URL as text with a timeout. Throws on non-2xx responses.
 */
export async function fetchText(url, { timeoutMs = 20000, headers = {} } = {}) {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: '*/*', ...headers },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  return await res.text();
}

/**
 * Fetch a URL and parse the body as JSON.
 */
export async function fetchJson(url, opts = {}) {
  const text = await fetchText(url, { headers: { Accept: 'application/json', ...(opts.headers ?? {}) }, ...opts });
  return JSON.parse(text);
}
