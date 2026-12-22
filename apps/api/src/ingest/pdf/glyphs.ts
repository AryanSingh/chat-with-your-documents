/**
 * Recovers characters a PDF maps to U+FFFD. A wrong digit or a lost decimal point is a wrong answer,
 * so a glyph is only read as something on evidence from the file; otherwise it stays unknown.
 */
type Font = { differences?: string[]; defaultEncoding?: string[] };
type Glyph = { originalCharCode: number; unicode: string };

const UNKNOWN = '\uFFFD';
const NAMED: Record<string, string> = { period: '.', comma: ',', hyphen: '-', minus: '−', endash: '–' };
/** Leader dots come in long runs; nothing else that is named a full stop does. */
const LEADER_RUN = 6;

export class UnknownGlyphs {
  /** font → unmapped character code → longest run of it seen */
  private fonts = new Map<string, Map<number, number>>();
  private font = '';
  private code = -1;
  private run = 0;

  setFont(font: string): void {
    this.font = font;
    this.code = -1;
  }

  show(glyphs: unknown[]): void {
    for (const g of glyphs) {
      if (typeof g !== 'object' || g === null) continue;
      const { originalCharCode: code, unicode } = g as Glyph;
      if (unicode !== UNKNOWN) {
        this.code = -1;
        continue;
      }
      this.run = code === this.code ? this.run + 1 : 1;
      this.code = code;
      const codes = this.fonts.get(this.font) ?? new Map<number, number>();
      this.fonts.set(this.font, codes.set(code, Math.max(codes.get(code) ?? 0, this.run)));
    }
  }

  /**
   * The character each affected font's U+FFFD stands for. Extracted text no longer says which code
   * was which, so a font is only repaired when all its unmapped codes resolve to the same character.
   */
  recover(fontOf: (id: string) => Font | undefined): Map<string, string> {
    const out = new Map<string, string>();
    for (const [id, codes] of this.fonts) {
      const font = fontOf(id);
      const found = [...codes].map(([code, run]) => {
        // An explicit /Differences entry names the glyph. The default encoding is only an
        // assumption about the font, so it also needs the glyph to behave like a leader dot.
        const explicit = NAMED[font?.differences?.[code] ?? ''];
        if (explicit) return explicit;
        return font?.defaultEncoding?.[code] === 'period' && run >= LEADER_RUN ? '.' : undefined;
      });
      const [first] = found;
      if (first && found.every((c) => c === first)) out.set(id, first);
    }
    return out;
  }
}
