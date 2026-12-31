// Run it with `node --test phone/worker/worker.test.js`.
import assert from 'node:assert';
import test from 'node:test';
import relay, { translate } from './worker.js';

const to = (path) => translate(new URL(`https://relay.example${path}`))?.url ?? null;

test('only the questions of the program are passed on', () => {
  for (const path of ['/v8/finance/chart/%5EGSPC?interval=1d&range=5d', '/v7/finance/spark?symbols=AAPL,THYAO.IS&range=1d&interval=1d', '/v1/finance/search?q=apple&quotesCount=20&newsCount=0']) assert.equal(new URL(to(path)).pathname, path.split('?')[0]);
  for (const path of ['/', '/v10/finance/quoteSummary/A', '/v8/finance/chart/..%2Fx', '/v8/finance/chart/A?other=1', '/v7/finance/spark?symbols=A&symbols=B', `/v1/finance/search?q=${'a'.repeat(61)}`]) assert.equal(to(path), null, path);
});

test('only for its page, and it rests when Yahoo says so', async (t) => {
  const env = { ORIGIN: 'https://page.example' }, url = 'https://relay.example/v1/finance/search?q=a';
  const ask = (origin) => relay.fetch(new Request(url, { headers: { Origin: origin } }), env);
  let asked = 0;
  t.mock.method(globalThis, 'fetch', async () => { asked++; return new Response('', { status: 429 }); });
  assert.equal((await ask('https://other.example')).status, 403);
  assert.equal(asked, 0);
  assert.equal((await ask(env.ORIGIN)).status, 429);
  const again = await ask(env.ORIGIN);
  assert.equal(again.status, 429);
  assert.ok(+again.headers.get('Retry-After') > 800);
  assert.equal(asked, 1);
});
