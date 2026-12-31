import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Budget, dayKey, fileStore, memoryStore} from '../agent/budget.js';

const close = (a, b) => Math.abs(a - b) < 1e-9;

test('spending adds up through the day and starts over the next', () => {
  const b = new Budget({limitUsd: 1});
  b.record(0.25, new Date('2026-10-21T09:00:00'));
  b.record(0.5, new Date('2026-10-21T18:00:00'));
  assert.ok(close(b.spentToday(new Date('2026-10-21T20:00:00')), 0.75));
  assert.equal(b.spentToday(new Date('2026-10-22T08:00:00')), 0);
});

test('the cap holds once today’s spending reaches it', () => {
  const b = new Budget({limitUsd: 0.2});
  const now = new Date('2026-10-21T12:00:00');
  assert.equal(b.exhausted(now), false);
  b.record(0.2, now);
  assert.equal(b.exhausted(now), true);
  assert.equal(b.exhausted(new Date('2026-10-22T00:01:00')), false);
});

test('negative amounts never lower the total', () => {
  const b = new Budget({limitUsd: 1});
  const now = new Date('2026-10-21T12:00:00');
  b.record(0.3, now);
  b.record(-5, now);
  assert.ok(close(b.spentToday(now), 0.3));
});

test('days are local calendar days', () => {
  assert.equal(dayKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('the total survives a restart, in a private file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixel-cat-budget-'));
  try {
    const file = path.join(dir, 'nested', 'usage.json');
    const now = new Date('2026-10-21T12:00:00');
    new Budget({limitUsd: 2, store: fileStore(file)}).record(1, now);
    assert.ok(close(new Budget({limitUsd: 2, store: fileStore(file)}).spentToday(now), 1));
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('a broken store does not stop the counting', () => {
  const b = new Budget({limitUsd: 1, store: {load: () => null, save: () => { throw new Error('disk full'); }}});
  const now = new Date('2026-10-21T12:00:00');
  b.record(0.1, now);
  assert.ok(b.spentToday(now) > 0);
  assert.deepEqual(memoryStore({day: 'x', usd: 1}).load(), {day: 'x', usd: 1});
});
