// A relay for the phone version: a page may not ask Yahoo for prices itself, because Yahoo doesn't let
// other pages read its answers. This passes on only the three questions that the program asks, only for
// the page at ORIGIN, and keeps nothing about who asks.

const YAHOO = 'https://query1.finance.yahoo.com';
/** Only stocks, as `stock_usable` in pkg/market has them: no indexes (^) or currencies (=). */
const NAMES = /^[A-Za-z0-9.-]{1,24}(,[A-Za-z0-9.-]{1,24}){0,19}$/, WORD = /^[0-9a-z]{1,10}$/;
/** Each question: its address, what it may say, and for how many seconds its answer is good. */
const QUESTIONS = [
  { path: /^\/v8\/finance\/chart\/[A-Za-z0-9.-]{1,24}$/, may: { interval: WORD, range: WORD, period1: WORD, period2: WORD }, keep: 10 },
  { path: /^\/v7\/finance\/spark$/, may: { symbols: NAMES, range: WORD, interval: WORD }, keep: 10 },
  { path: /^\/v1\/finance\/search$/, may: { q: /^[^\x00-\x1f]{1,60}$/, quotesCount: WORD, newsCount: WORD }, keep: 86400 },
];
/** After Yahoo says to ask less often, how long not to ask at all. */
const REST = 15 * 60;
let rested = 0;

/** The address at Yahoo for a question, and how long to keep the answer, or null for anything else. */
export function translate(url) {
  const kind = QUESTIONS.find((x) => x.path.test(url.pathname));
  if (!kind) return null;
  const to = new URL(YAHOO + url.pathname);
  for (const [name, value] of url.searchParams) {
    if (!Object.hasOwn(kind.may, name) || !kind.may[name].test(value) || to.searchParams.has(name)) return null;
    to.searchParams.set(name, value);
  }
  return { url: to.href, keep: kind.keep };
}

export default {
  async fetch(request, env) {
    if (request.headers.get('Origin') !== env.ORIGIN) return new Response('This relay is only for Blood Charts.\n', { status: 403 });
    const say = (status, body, more = {}) => new Response(body, { status, headers: { 'Access-Control-Allow-Origin': env.ORIGIN, Vary: 'Origin', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...more } });
    if (request.method !== 'GET') return say(405, '');
    const question = translate(new URL(request.url));
    if (!question) return say(400, '');
    const left = Math.ceil((rested - Date.now()) / 1000);
    if (left > 0) return say(429, '', { 'Retry-After': `${left}` });
    if (env.LIMIT && !(await env.LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || '' })).success) return say(429, '', { 'Retry-After': '60' });
    let got;
    try {
      got = await fetch(question.url, {
        headers: { 'User-Agent': 'chart-client/1.0', Accept: 'application/json' },
        redirect: 'manual',
        signal: AbortSignal.timeout(15e3),
        cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': question.keep, '300-599': -1 } },
      });
    } catch { return say(502, ''); }
    if (got.status === 429) rested = Date.now() + REST * 1000;
    if (got.status !== 200) return say(got.status >= 400 ? got.status : 502, '');
    return say(200, got.body, { 'Content-Type': 'application/json; charset=utf-8' });
  },
};
