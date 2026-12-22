import { expect, it } from 'vitest';
import { states } from '../../eval/score.js';

it.each([
  ['Outlays were 517.0 billion', '517', true],
  ['pays $1.0350 monthly', '1.03', true],
  ['debt was 11,281.1 billion', '11,281', true],
  ['Outlays were 517.9 billion', '517', false],
  ['a fee of 1,517', '517', false],
  ['version 5.17', '517', false],
  ['the rate is 2.5', '2.55', false],
  ['Yes, it may terminate', 'may terminate', true],
])('%s / %s: %s', (answer, key, expected) => expect(states(answer, key)).toBe(expected));
