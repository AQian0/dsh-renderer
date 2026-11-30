/**
 * Unit tests for SandboxLruPool, strict postMessage parsing, and ArtifactStore.
 */
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  ArtifactStore,
  SandboxLruPool,
  artifactAddressFor,
  parseArtifactAddress,
  parseSandboxMessage,
} from '../src/shared/sandbox-core.ts';

test('SandboxLruPool evicts least-recently-used sandboxes and invokes sleep callbacks', () => {
  const pool = new SandboxLruPool(2);
  const slept: string[] = [];

  pool.activate('s1', () => slept.push('s1'));
  pool.activate('s2', () => slept.push('s2'));
  assert.equal(pool.size(), 2);
  assert.equal(slept.length, 0);

  // Touching s1 promotes it above s2, so s3 evicts s2 instead of s1.
  pool.touch('s1');
  pool.activate('s3', () => slept.push('s3'));

  assert.deepEqual(slept, ['s2']);
  assert.equal(pool.isActive('s1'), true);
  assert.equal(pool.isActive('s2'), false);
  assert.equal(pool.isActive('s3'), true);

  // Release drops without invoking sleep; sleepAll sleeps remaining entries.
  pool.release('s1');
  assert.equal(pool.size(), 1);
  pool.sleepAll();
  assert.deepEqual(slept, ['s2', 's3']);
  assert.equal(pool.size(), 0);
});

test('parseSandboxMessage enforces token equality, event allowlist, and height clamping', () => {
  assert.equal(parseSandboxMessage(null, 'tok', 120, 480), null);
  assert.equal(
    parseSandboxMessage({ token: 'wrong', type: 'dsh-renderer:resize', height: 200 }, 'tok', 120, 480),
    null,
  );
  assert.equal(parseSandboxMessage({ token: 'tok', type: 'dsh-renderer:unknown' }, 'tok', 120, 480), null);
  assert.equal(parseSandboxMessage({ token: 'tok', type: 'dsh-renderer:resize', height: -10 }, 'tok', 120, 480), null);
  assert.equal(
    parseSandboxMessage({ token: 'tok', type: 'dsh-renderer:resize', height: Number.NaN }, 'tok', 120, 480),
    null,
  );

  assert.deepEqual(parseSandboxMessage({ token: 'tok', type: 'dsh-renderer:resize', height: 40 }, 'tok', 120, 480), {
    type: 'resize',
    height: 120,
  });
  assert.deepEqual(parseSandboxMessage({ token: 'tok', type: 'dsh-renderer:resize', height: 9999 }, 'tok', 120, 480), {
    type: 'resize',
    height: 480,
  });
  assert.deepEqual(
    parseSandboxMessage(
      { token: 'tok', type: 'dsh-renderer:error', message: '  ReferenceError: x  ' },
      'tok',
      120,
      480,
    ),
    { type: 'error', message: 'ReferenceError: x' },
  );
});

test('ArtifactStore manages records, address parsing, modal state, and LRU eviction', () => {
  const store = new ArtifactStore(2);
  let notifications = 0;
  const unsub = store.subscribe(() => {
    notifications += 1;
  });

  const a1 = store.put({ kind: 'html', title: 'Demo 1', code: '<p>1</p>', interactive: false });
  assert.equal(a1.address, artifactAddressFor(a1.id));
  assert.equal(parseArtifactAddress(a1.address), a1.id);
  assert.equal(parseArtifactAddress('dsh-resource://file/a.html'), null);
  assert.equal(store.getByAddress(a1.address)?.title, 'Demo 1');

  store.setInteractive(a1.id, true);
  assert.equal(store.get(a1.id)?.interactive, true);

  store.openModal(a1.id);
  assert.equal(store.getModalArtifact()?.id, a1.id);
  store.closeModal();
  assert.equal(store.getModalArtifact(), undefined);

  const a2 = store.put({ kind: 'svg', title: 'Demo 2', code: '<svg/>', interactive: false });
  const a3 = store.put({ kind: 'html', title: 'Demo 3', code: '<p>3</p>', interactive: false });
  assert.equal(store.get(a1.id), undefined, 'oldest artifact is evicted past capacity');
  assert.equal(store.get(a2.id)?.title, 'Demo 2');
  assert.equal(store.get(a3.id)?.title, 'Demo 3');

  unsub();
  assert.ok(notifications >= 6);
  store.clear();
  assert.equal(store.get(a3.id), undefined);
});
