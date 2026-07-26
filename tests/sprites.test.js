import test from 'node:test';
import assert from 'node:assert/strict';
import {SHEET, ANIMATIONS} from '../pixel-cat@jayesh/core/sprites.js';

test('all animation frames lie inside the 8x4 sheet', () => {
  for (const [name, anim] of Object.entries(ANIMATIONS)) {
    assert.ok(anim.frames.length >= 1, `${name} has frames`);
    assert.ok(anim.rate >= 1, `${name} has a rate`);
    for (const [c, r] of anim.frames) {
      assert.ok(c >= 0 && c < SHEET.cols, `${name} col ${c} in range`);
      assert.ok(r >= 0 && r < SHEET.rows, `${name} row ${r} in range`);
    }
  }
});

test('there are 8 run directions with 2 frames each', () => {
  for (const d of ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'])
    assert.equal(ANIMATIONS[d].frames.length, 2, d);
});

test('required behavior animations exist', () => {
  for (const name of ['sit', 'alert', 'scratch', 'pawTap', 'yawn', 'sleep',
    'scratchWallN', 'scratchWallS', 'scratchWallE', 'scratchWallW'])
    assert.ok(ANIMATIONS[name], name);
});
