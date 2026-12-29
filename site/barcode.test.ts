import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ean13 } from './barcode.js';

test('the barcode on the landing page is a well-formed EAN-13', () => {
  const modules = ean13('9780141439518');
  assert.equal(modules.length, 95);
  assert.equal(modules.slice(0, 3) + modules.slice(45, 50) + modules.slice(-3), '10101010101');
  // First left digit (7) in L parity, last digit (8) in R coding.
  assert.equal(modules.slice(3, 10), '0111011');
  assert.equal(modules.slice(85, 92), '1001000');
});
