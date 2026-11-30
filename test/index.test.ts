/**
 * Unit tests for the Host plugin entry and configuration normalization.
 */
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { Context } from '@deepseek-ai/cordis';
import { Config, apply, inject, name, resolveConfig } from '../src/index.ts';

test('host entry exports Cordis plugin metadata and normalizes config', () => {
  assert.equal(name, 'renderer');
  assert.deepEqual([...inject], []);
  assert.ok(Config !== undefined);
  assert.deepEqual(resolveConfig(), {});
  assert.deepEqual(resolveConfig({}), {});
});

test('apply activates cleanly on a Cordis Context', () => {
  const ctx = new Context();
  assert.doesNotThrow(() => apply(ctx));
  assert.doesNotThrow(() => apply(ctx, {}));
});
