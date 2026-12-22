import { describe, expect, it } from 'vitest';
import { cleanName, sameDocumentName } from '../../src/documents/names.js';

describe('sameDocumentName', () => {
  it.each([
    ['policy.pdf', 'Policy.PDF'],
    ['policy.pdf', 'policy_v2.pdf'],
    ['policy v1.2.docx', 'policy-v2.pdf'],
    ['policy.pdf', 'policy (1).pdf'],
    ['policy.pdf', 'policy - Copy.pdf'],
    ['HR Policy 2025.pdf', 'hr-policy-final-2026.pdf'],
    ['policy_2026-03-12.pdf', 'policy_12.04.2026_rev3.pdf'],
    ['HRPolicyV1.pdf', 'HRPolicyV2.pdf'],
  ])('asks about %s and %s', (a, b) => expect(sameDocumentName(a, b)).toBe(true));

  it.each([
    ['policy.pdf', 'travel policy.pdf'],
    ['invoice 001.pdf', 'invoice 002.pdf'],
    ['chapter 1.pdf', 'chapter 2.pdf'],
    ['2025.pdf', '2026.pdf'],
    ['final.pdf', 'draft.pdf'],
  ])('leaves %s and %s alone', (a, b) => expect(sameDocumentName(a, b)).toBe(false));
});

describe('cleanName', () => {
  it('drops folders, control characters and excess length, but keeps other scripts', () => {
    expect(cleanName('../../etc/pass\u0000wd\n.txt')).toBe('passwd.txt');
    expect(cleanName('C:\\docs\\अनुबंध.pdf')).toBe('अनुबंध.pdf');
    expect(cleanName('a'.repeat(400) + '.pdf')).toHaveLength(200);
    expect(cleanName('  ')).toBe('Untitled');
  });
});
