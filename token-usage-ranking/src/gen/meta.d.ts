/** Types of meta.js, which scripts/site.mjs makes from token-usage-report/dev/src/web/meta.js. This file is written by hand. */
import type { ModelTokens } from "../shares";

/** The app of the shared pages: its files, and the nodes it draws into. */
export const APP: { css: string; js: string; nodes: string };

export interface Texts {
  lang: string;
  dir: "ltr" | "rtl";
  /** "ko_KR" */
  locale: string;
  siteName: string;
  makeText: string;
  makeUrl: string;
  signalsText: string;
  signalsUrl: string;
  privacyText: string;
  privacyUrl: string;
  sourceText: string;
  sourceUrl: string;
  /** Absolute address of the page. */
  url: string;
  title: string;
  imageAlt: string;
}

export interface PageMeta extends Texts {
  ogTitle: string;
  description: string;
}

export interface ShareMeta extends PageMeta {
  tokens: number;
  metres: number;
  /** log10(metres) */
  log: number;
  /** The two lines of the picture. */
  big: string;
  distance: string;
  /** The distance in words; null for less than the width of a desk. */
  sentence: string | null;
  total: string;
  /** The total with its unit: "2,768,123,456 tokens". */
  totalText: string;
  /** Says that the figure may be inaccurate. */
  noteText: string;
  modelsText: string;
  models: Array<{ name: string; share: string }>;
}

export interface GoneMeta extends Texts {
  text: string;
}

export function pickMetaLang(l: string | null, acceptLanguage: string | null): string;
export function shareMeta(input: { name: string | null; models: ModelTokens[]; lang: string; origin: string; id: string }): ShareMeta;
export function signalsMeta(input: { lang: string; origin: string }): PageMeta;
export function goneMeta(input: { lang: string; origin: string }): GoneMeta;
export function sharedPayload(input: { name: string | null; url: string; models: ModelTokens[] }): unknown;
export function signalsPayload(): unknown;
