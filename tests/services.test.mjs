import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

async function connect(system) {
  let receive;
  const sent = [];
  const parent = { postMessage: data => sent.push(data) };
  const window = {};
  vm.runInNewContext(readFileSync(new URL('../vela.js', import.meta.url), 'utf8'), {
    window, parent, document: {}, location: { href: 'https://host.test/' },
    URL, TextDecoder, structuredClone, setInterval, setTimeout, clearInterval, clearTimeout,
    addEventListener: (_, fn) => { receive = fn; },
  });
  assert.ok(sent[0].features.includes('system.info'));
  await receive({ source: parent, origin: 'https://host.test',
    data: { type: 'vela:init', session: 'test', protocol: 1, system, context: {} } });
  return window.Vela;
}

test('old hosts are supported and service snapshots are independent', async () => {
  assert.deepEqual(await (await connect()).system.info(), { version: 0, services: {} });
  const sdk = await connect({ version: 1, services: { 'storage.read': { granted: false } } });
  (await sdk.system.info()).services['storage.read'].granted = true;
  assert.equal((await sdk.system.info()).services['storage.read'].granted, false);
});

test('text import handles cancellation, limits and invalid data locally', async () => {
  const { readText } = (await connect()).files;
  assert.equal(await readText(undefined), null);
  assert.equal(await readText(new Blob(['hello'])), 'hello');
  assert.equal((await readText(new Blob(['a'.repeat(100000)]))).length, 100000);
  for (const b of [new Blob(['a'.repeat(100001)]), new Blob(['a\0']), new Blob([Uint8Array.of(255)])])
    await assert.rejects(readText(b));
});
