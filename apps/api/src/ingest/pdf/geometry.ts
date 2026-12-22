import type { Bbox } from '../types';

/** A run of text. x/y/x1 are in reading coordinates (rotation undone); `box` is where it is on the page. */
export type Item = { text: string; x: number; x1: number; y: number; size: number; bold: boolean; box: Bbox; trails?: boolean };

/** Text separated from its neighbours by more than a word space: a candidate table cell. */
export type Segment = {
  text: string;
  x: number;
  x1: number;
  size: number;
  bold: boolean;
  box: Bbox;
  /** The runs it was joined from, split at gaps that could also be a cell boundary. */
  parts?: Segment[];
};

/** A horizontal line drawn on the page. */
export type Rule = { y: number; x: number; x1: number };
/** A vertical line: a cell wall. */
export type Wall = { x: number; y: number; y1: number };

export type Row = { page: number; y: number; size: number; segments: Segment[] };

export type Interval = { x: number; x1: number };

export const union = (a: Bbox, b: Bbox): Bbox => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3]),
];

export const rowBox = (row: Row): Bbox => row.segments.map((s) => s.box).reduce(union);
export const rowText = (row: Row): string => row.segments.map((s) => s.text).join(' ');
export const overlaps = (a: Interval, b: Interval): boolean => Math.min(a.x1, b.x1) - Math.max(a.x, b.x) > 0.5;

const YEAR = /^(?:FY ?)?(?:19|20)\d\d\*?$/;
const DATA = /^(?:[-–—]+|n\/?a|\(x\)|\*+|[<>~≈]?[$€£¥₹]? ?[(+\-–−]?[$€£¥₹]? ?\.?\d[\d,.: /]*\)?(?: ?(?:%|[kmbx]|bn|pp))?\)?[*†‡]*)$/i;

/** True for values (amounts, counts, dates), false for words and for years used as column titles. */
export const isValue = (text: string): boolean => !YEAR.test(text) && DATA.test(text);
export const isYear = (text: string): boolean => YEAR.test(text);
