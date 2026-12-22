export function cleanName(raw: string): string {
  const base = raw.split(/[/\\]/).pop() ?? '';
  // \p{C}: control and invisible formatting characters, which can disguise a name.
  const clean = base.replace(/\p{C}/gu, '').replace(/\s+/g, ' ').trim();
  if (clean.length <= 200) return clean || 'Untitled';
  const extension = /\.\w{1,8}$/.exec(clean)?.[0] ?? '';
  return clean.slice(0, 200 - extension.length) + extension;
}

const VERSION_WORDS = /^(v|ver|version|rev|revision|final|draft|latest|new|updated|copy|old|signed)$/;

/** True when two names differ only by a version, a date or a copy marker. We then ask; we never assume. */
export function sameDocumentName(a: string, b: string): boolean {
  const stemA = stem(a);
  return stemA !== '' && stemA === stem(b);
}

function stem(name: string): string {
  const lower = name
    .replace(/\.\w{1,8}$/, '')
    .replace(/([a-z])(V\d)/g, '$1 $2')
    .toLowerCase();
  if (cleaned(lower) !== '') return cleaned(lower);
  // Nothing but dates or "final": only an identical name counts.
  return `=${lower.trim()}`;
}

function cleaned(lower: string): string {
  return lower
    .replace(/\(\d+\)/g, ' ')
    .replace(/(?<![\p{L}\p{N}])(v|ver|version|rev|revision)[\s._-]*\d+(\.\d+)*(?![\p{L}\p{N}])/gu, ' ')
    .replace(/(?<!\d)(\d{4}[-._]\d{1,2}[-._]\d{1,2}|\d{1,2}[-._]\d{1,2}[-._]\d{4})(?!\d)/g, ' ')
    .replace(/(?<!\d)(19|20)\d{2}(?!\d)/g, ' ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word && !VERSION_WORDS.test(word))
    .join(' ');
}
