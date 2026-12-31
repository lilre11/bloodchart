// Run it with `node --test phone/worker/worker.test.js`.
import assert from 'node:assert';
import test from 'node:test';
import relay, { translate } from './worker.js';

const to = (path) => translate(new URL(`https://relay.example${path}`))?.url ?? null;

test('only the questions of the program are passed on', () => {
  for (const path of ['/v8/finance/chart/AAPL?interval=1d&range=5d', '/v8/finance/chart/THYAO.IS', '/v8/finance/chart/BRK-B', '/v7/finance/spark?symbols=AAPL,THYAO.IS,BRK-B&range=1d&interval=1d', '/v1/finance/search?q=apple&quotesCount=20&newsCount=0']) assert.equal(new URL(to(path)).pathname, path.split('?')[0]);
  for (const path of ['/', '/v10/finance/quoteSummary/A', '/v8/finance/chart/..%2Fx', '/v8/finance/chart/A?other=1', '/v7/finance/spark?symbols=A&symbols=B', `/v1/finance/search?q=${'a'.repeat(61)}`]) assert.equal(to(path), null, path);
});

test('names that no stock has are refused', async (t) => {
  const env = { ORIGIN: 'https://page.example' };
  const asked = t.mock.method(globalThis, 'fetch', async () => new Response('{}'));
  const ask = async (path) => (await relay.fetch(new Request(`https://relay.example${path}`, { headers: { Origin: env.ORIGIN } }), env)).status;
  for (const name of ['^GSPC', '%5EGSPC', '%5eGSPC', 'EURUSD=X', 'EURUSD%3DX', 'EURUSD%3dX']) {
    for (const path of [`/v8/finance/chart/${name}`, `/v7/finance/spark?symbols=${name}`, `/v7/finance/spark?symbols=AAPL,${name}`]) assert.equal(await ask(path), 400, path);
  }
  assert.equal(asked.mock.callCount(), 0);
  for (const name of ['AAPL', 'THYAO.IS', 'BRK-B']) assert.equal(await ask(`/v8/finance/chart/${name}`), 200, name);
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
