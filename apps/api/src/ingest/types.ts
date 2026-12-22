import type { DocumentKind } from '@app/shared';

/** PDF points, top-left origin: x0, y0, x1, y1. */
export type Bbox = [number, number, number, number];

export type Line = { page: number; text: string; bbox: Bbox | null };
export type Block = {
  kind: 'text' | 'heading' | 'table';
  lines: Line[];
  /** Column names for a table, when we could tell. */
  header?: string[];
  /** A table's title and column-title lines, repeated at the start of every chunk that holds its rows. */
  context?: Line[];
  /** The table's caption, used as the chunk heading. */
  title?: string;
};
export type ExtractedDoc = {
  /** null for formats without pages (DOCX, text). Their lines use page 1. */
  pageCount: number | null;
  pagesWithoutText: number[];
  blocks: Block[];
};

/** Where a slice of `content` sits on the page. `start`/`end` are offsets into `content`. */
export type LineSpan = { start: number; end: number; page: number; bbox: Bbox | null };
export type Chunk = {
  ordinal: number;
  pageStart: number;
  pageEnd: number;
  heading: string | null;
  kind: 'text' | 'table';
  /** Exactly what the model sees and what quotes are checked against. */
  content: string;
  lines: LineSpan[];
  aiDirected: boolean;
};

export type IngestResult = {
  pageCount: number | null;
  pagesWithoutText: number[];
  chunks: Chunk[];
};

/** A failure the user can act on. `message` is shown to them. */
export class UnreadableFile extends Error {
  override name = 'UnreadableFile';
}

/** ingest/index.ts exports these three. */
export type DetectKind = (bytes: Uint8Array, filename: string) => DocumentKind; // throws UnreadableFile
export type Ingest = (bytes: Uint8Array, kind: DocumentKind, signal?: AbortSignal) => Promise<IngestResult>;
export type Embed = (texts: string[], as: 'passage' | 'query') => Promise<number[][]>;
