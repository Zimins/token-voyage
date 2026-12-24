/** Reads what a client sends: the submission, the share link and the bearer token. */
import { ApiError } from "./http";
import { normalizeModel } from "./normalize";

const MAX_BODY_BYTES = 16 * 1024;
const MAX_MODELS = 50;
const MAX_TOKENS = 1e15;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const READ_TOKEN = /^[0-9a-f]{64}$/;

const MAX_NAME = 20;
/** No dot, slash, colon or @: a name can never be a working address. */
const NAME = /^[\p{L}\p{M}\p{N} _'’&·-]+$/u;
/** Letters that nobody can see, such as the Hangul filler U+3164. */
const INVISIBLE = /\p{Default_Ignorable_Code_Point}/u;
/** Letters that look like a dot, a slash or a colon, and an accent that stands on a space. */
const DISGUISE = /[\u02D0\u02D1\u2CC6\u3033-\u3035\uA4F8-\uA4FD]| \p{M}/u;

export interface Submission {
  /** SHA-256 of the install id. The install id itself goes no further than this file. */
  id: string;
  /** Tokens per public model name. */
  models: Map<string, number>;
}

export interface ShareRequest {
  name: string | null;
  /** Show it in /v1/signals. */
  listed: boolean;
  models: Map<string, number>;
}

const sha256 = async (uuid: string): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(uuid.toLowerCase())));

/** Lowercase hex SHA-256 of an install id: the key of its rows, and its read token. */
const hashOf = async (installId: string): Promise<string> =>
  Array.from(await sha256(installId), (b) => b.toString(16).padStart(2, "0")).join("");

const bearerOf = (request: Request): string => /^Bearer +(\S+)$/i.exec(request.headers.get("Authorization") ?? "")?.[1] ?? "";

/** The id in "Authorization: Bearer <install id>", or, where that is enough, "Bearer <read token>". */
export async function readBearer(request: Request, readTokenIsEnough: boolean): Promise<string> {
  const token = bearerOf(request);
  if (UUID_V4.test(token)) return hashOf(token);
  if (readTokenIsEnough && READ_TOKEN.test(token)) return token;
  throw new ApiError(403, "invalid_token", "Send 'Authorization: Bearer <installId>' with the id used for the submission.");
}

/** The id of the link that the key in "Authorization: Bearer <key>" belongs to: 96 bits of its SHA-256 in base64url. */
export async function readShareKey(request: Request): Promise<string> {
  const key = bearerOf(request);
  if (!UUID_V4.test(key)) {
    throw new ApiError(403, "invalid_token", "Send 'Authorization: Bearer <key>' with the key of the link, a UUID version 4.");
  }
  const start = (await sha256(key)).subarray(0, 12);
  return btoa(String.fromCharCode(...start)).replaceAll("+", "-").replaceAll("/", "_");
}

async function readJson(request: Request): Promise<unknown> {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  try {
    for await (const chunk of request.body ?? []) {
      size += chunk.byteLength;
      if (size > MAX_BODY_BYTES) {
        throw new ApiError(413, "payload_too_large", `The body must not be larger than ${MAX_BODY_BYTES} bytes.`);
      }
      text += decoder.decode(chunk, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(400, "invalid_json", "The body must be JSON in UTF-8.");
  }
}

/** Throws 422 unless `value` is an object with exactly these fields. */
function fields(value: unknown, names: string[], where: string): Record<string, unknown> {
  const ok =
    typeof value === "object" &&
    value !== null &&
    Object.keys(value).length === names.length &&
    names.every((name) => Object.hasOwn(value, name));
  if (!ok) throw invalid(`${where} must be an object with exactly these fields: ${names.join(", ")}.`);
  return value as Record<string, unknown>;
}

const invalid = (message: string): ApiError => new ApiError(422, "validation_failed", message);

/** Tokens per public model name from [{ model, tokens }, …]. */
function readModels(value: unknown): Map<string, number> {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_MODELS) {
    throw invalid(`models must be an array of 1 to ${MAX_MODELS} entries.`);
  }
  const models = new Map<string, number>();
  value.forEach((entry: unknown, i) => {
    const { model, tokens } = fields(entry, ["model", "tokens"], `models[${i}]`);
    if (typeof model !== "string") throw invalid(`models[${i}].model must be a string.`);
    if (!Number.isInteger(tokens) || (tokens as number) < 1 || (tokens as number) > MAX_TOKENS) {
      throw invalid(`models[${i}].tokens must be an integer from 1 to 1e15.`);
    }
    const name = normalizeModel(model);
    models.set(name, (models.get(name) ?? 0) + (tokens as number));
  });
  return models;
}

export async function readSubmission(request: Request): Promise<Submission> {
  const body = fields(await readJson(request), ["installId", "models"], "The body");
  if (typeof body.installId !== "string" || !UUID_V4.test(body.installId)) {
    throw invalid("installId must be a UUID version 4.");
  }
  return { id: await hashOf(body.installId), models: readModels(body.models) };
}

function readName(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string") throw invalid("name must be a string or null.");
  const name = value.normalize("NFC").trim().replace(/\p{Zs}+/gu, " ");
  if (name === "") return null;
  if ([...name].length > MAX_NAME || !NAME.test(name) || INVISIBLE.test(name) || DISGUISE.test(name) || !/[\p{L}\p{N}]/u.test(name)) {
    throw invalid(`name must have 1 to ${MAX_NAME} letters, digits, spaces and - _ ' & ·, with at least one letter or digit.`);
  }
  return name;
}

export async function readShareRequest(request: Request): Promise<ShareRequest> {
  const body = fields(await readJson(request), ["name", "listed", "models"], "The body");
  const name = readName(body.name);
  if (typeof body.listed !== "boolean") throw invalid("listed must be true or false.");
  const models = readModels(body.models);
  if ([...models.values()].reduce((sum, tokens) => sum + tokens, 0) > MAX_TOKENS) {
    throw invalid("The tokens of all models together must not be more than 1e15.");
  }
  return { name, listed: body.listed, models };
}
