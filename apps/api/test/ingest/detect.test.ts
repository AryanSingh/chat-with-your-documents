import { describe, expect, it } from 'vitest';
import { detectKind, UnreadableFile } from '../../src/ingest/index';
import { makeZip } from './helpers';

const enc = (s: string) => new TextEncoder().encode(s);
const pdf = enc('%PDF-1.7\n%âãÏÓ\n1 0 obj');
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const docx = makeZip({ 'word/document.xml': '<w:document/>', '[Content_Types].xml': '<Types/>' });

describe('detectKind', () => {
  it('recognises the supported types by content', () => {
    expect(detectKind(pdf, 'a.pdf')).toBe('pdf');
    expect(detectKind(docx, 'a.DOCX')).toBe('docx');
    expect(detectKind(enc('héllo'), 'a.txt')).toBe('text');
    expect(detectKind(enc('# t'), 'a.md')).toBe('text');
  });

  it('accepts UTF-16 with a BOM', () => {
    expect(detectKind(new Uint8Array([0xff, 0xfe, 0x68, 0, 0x69, 0]), 'a.txt')).toBe('text');
    expect(detectKind(new Uint8Array([0xfe, 0xff, 0, 0x68, 0, 0x69]), 'a.txt')).toBe('text');
  });

  it.each([
    [new Uint8Array(), 'empty.txt', /empty/i],
    [png, 'renamed-image.pdf', /PDF/],
    [png, 'photo.png', /PDF, DOCX, TXT/],
    [pdf, 'a.txt', /PDF/],
    [makeZip({ 'xl/workbook.xml': '<x/>' }), 'a.docx', /Word/],
    [new Uint8Array([0x61, 0, 0x62]), 'a.txt', /text/i],
    [new Uint8Array([0xc3, 0x28]), 'a.txt', /text/i],
    [enc('hello'), 'a.exe', /PDF, DOCX, TXT/],
    [enc('hello'), 'noextension', /PDF, DOCX, TXT/],
  ])('refuses %#: %s', (bytes, name, message) => {
    expect(() => detectKind(bytes, name)).toThrowError(UnreadableFile);
    expect(() => detectKind(bytes, name)).toThrowError(message);
  });
});
