/**
 * Brings the spellings of a model name together before it is stored:
 * "anthropic/claude-opus-5-5-20260115" and "Claude-Opus-5-5" are one model. Of the result only
 * the public words and short version numbers of names.ts are kept.
 */
import { OTHER, publicModelName } from "./names";

/** "us.anthropic.claude-x": the start of cloud model ids. */
const PROVIDER =
  /^(?:(?:us|eu|apac|au|jp|ca|global|us-gov)\.)?(?:anthropic|amazon|meta|mistral|cohere|ai21|deepseek|openai|google|xai|qwen|writer|nvidia|moonshot|minimax|zai)\./;
/** "-v1:0": the end of the same ids. */
const REVISION = /-v\d{1,2}:\d{1,3}$/;
/** "-20260115" or "-2026-01-15", and what follows it. */
const DATE = /-20\d{2}-?(?:0[1-9]|1[0-2])-?(?:0[1-9]|[12]\d|3[01])(?!\d).*/;

/** With any other character in it, cutting the name could end in the middle of a version. */
const MODEL_NAME = /^[a-z0-9._:+-]{1,80}$/;
/** Not a version: four numbers in a row (an IP address), or two of 3 or 4 digits (a telephone number). */
const OTHER_NUMBERS = /(?:\d+[-_.:+]){3}\d|(?<![a-z0-9])\d{3,4}[-_.:+](?:.*[-_.:+])?\d{3,4}(?![a-z0-9])/;

export function normalizeModel(raw: string): string {
  const name = raw
    .toLowerCase()
    .replace(/^\s*\[[^\][]*\]/, "") // "[pi] claude-x"
    .replace(/\[[a-z0-9]*\]\s*$/, "") // "claude-x[1m]"
    .replace(/^.*\//s, "") // "openrouter/anthropic/claude-x"
    .replace(/@.*/s, "") // "claude-x@20260115"
    .trim()
    .replace(PROVIDER, "")
    .replace(REVISION, "")
    .replace(DATE, "");
  return MODEL_NAME.test(name) && !OTHER_NUMBERS.test(name) ? publicModelName(name) : OTHER;
}
