import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

async function connect(system, host) {
  let receive;
  const sent = [];
  const parent = { postMessage: data => sent.push(data) };
  const window = {};
  vm.runInNewContext(readFileSync(new URL('../vela.js', import.meta.url), 'utf8'), {
    window, parent, document: {}, location: { href: 'https://host.test/' },
    URL, TextDecoder, structuredClone, crypto, setInterval, setTimeout, clearInterval, clearTimeout,
    addEventListener: (_, fn) => { receive = fn; },
  });
  assert.ok(sent[0].features.includes('system.info'));
  const say = (data) => receive({ source: parent, origin: 'https://host.test',
    data: { session: 'test', protocol: 1, ...data } });
  await say({ type: 'vela:init', system, context: {} });
  // What the app sent, and a host that says something back.
  if (host) Object.assign(host, { sent, say });
  return window.Vela;
}

test('old hosts are supported and service snapshots are independent', async () => {
  assert.deepEqual(await (await connect()).system.info(), { version: 0, services: {} });
  const sdk = await connect({ version: 1, services: { 'storage.read': { granted: false } } });
  (await sdk.system.info()).services['storage.read'].granted = true;
  assert.equal((await sdk.system.info()).services['storage.read'].granted, false);
});

test('an app hands its tabs over and hears which one was pressed', async () => {
  const host = {};
  const sdk = await connect(undefined, host);
  assert.ok(host.sent[0].features.includes('tabs'));
  const heard = [];
  const answer = sdk.tabs.publish([{ id: 'today', label: 'Today' }], {
    active: 'today', status: 'Live',
    onSelect: (id) => heard.push(['tab', id]), onAction: (id) => heard.push(['action', id]),
  });
  await Promise.resolve();
  const request = host.sent.at(-1);
  assert.equal(request.operation, 'tabs.publish');
  // Data only: the functions stay on this side.
  assert.equal(JSON.stringify(request.payload), JSON.stringify(
    { tabs: [{ id: 'today', label: 'Today' }], active: 'today', status: 'Live', action: null }));
  await host.say({ type: 'vela:response', id: request.id, result: { ok: true, shown: true } });
  assert.equal((await answer).shown, true);

  await host.say({ type: 'vela:tab', id: 'today' });
  await host.say({ type: 'vela:tab-action', id: 'refresh' });
  assert.deepEqual(heard, [['tab', 'today'], ['action', 'refresh']]);

  // A later list without handlers must not call the earlier ones.
  const emptied = sdk.tabs.publish([]);
  await Promise.resolve();
  await host.say({ type: 'vela:tab', id: 'today' });
  assert.equal(heard.length, 2);
  await host.say({ type: 'vela:response', id: host.sent.at(-1).id, result: { ok: true, shown: true } });
  await emptied;
});

test('text import handles cancellation, limits and invalid data locally', async () => {
  const { readText } = (await connect()).files;
  assert.equal(await readText(undefined), null);
  assert.equal(await readText(new Blob(['hello'])), 'hello');
  assert.equal((await readText(new Blob(['a'.repeat(100000)]))).length, 100000);
  for (const b of [new Blob(['a'.repeat(100001)]), new Blob(['a\0']), new Blob([Uint8Array.of(255)])])
    await assert.rejects(readText(b));
});
