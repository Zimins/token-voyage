/**
 * Public allow-list for model names: the ONE place to edit when a new model family or a
 * new qualifier word appears.
 *
 * Why an allow-list: any other name can be a company's private deployment name, a host name
 * or a person's name. It must not be stored or shown, however many installs report it.
 *
 * A model name is split at "-", "_", ".", ":" and "+". It is kept when
 *   - the first part is a known family, optionally with a version glued on
 *     ("claude", "gpt", "qwen2", "llama3"), and
 *   - every following part is a short version ("5", "4o", "70b", "v2", "q4") or a known
 *     qualifier word ("opus", "mini", "preview").
 * If a later part is unknown, the name is cut before it, provided at least one
 * part after the family is left: "gpt-6-acme-payments" counts as "gpt-6".
 * Otherwise the whole name becomes "other".
 */

/** Name used for anything that cannot be named. */
export const OTHER = "other";

/** Known public model families (first part of a model name). */
const MODEL_FAMILIES: ReadonlySet<string> = new Set([
  // Anthropic
  "claude",
  // OpenAI
  "gpt", "chatgpt", "codex", "o1", "o3", "o4", "davinci", "babbage",
  // Google
  "gemini", "gemma", "codegemma", "learnlm", "palm",
  // xAI
  "grok",
  // Meta
  "llama", "codellama",
  // Alibaba
  "qwen", "qwq", "qvq",
  // DeepSeek
  "deepseek",
  // Mistral
  "mistral", "mixtral", "codestral", "devstral", "magistral", "ministral", "pixtral",
  // Microsoft
  "phi", "wizardlm", "mai",
  // Moonshot, Zhipu, MiniMax, Baidu, ByteDance, Tencent ("hunyuan", short "hy"), 01.AI, StepFun
  "kimi", "moonshot", "glm", "minimax", "abab", "ernie", "doubao", "seed", "hunyuan", "hy", "yi", "step",
  // Amazon, Cohere, AI21, Perplexity, IBM, NVIDIA, Upstage, Reka, Inception
  "nova", "titan", "command", "aya", "jamba", "sonar", "granite", "nemotron", "solar", "reka", "mercury",
  // Open-weight and community families
  "starcoder", "wizardcoder", "dolphin", "hermes", "openhermes", "zephyr", "vicuna", "falcon", "smollm",
  "stablelm", "tinyllama", "nous", "exaone", "kanana", "hyperclova",
  // Names used by coding tools for their own or routed models
  "composer", "swe", "auto", "default", "big", "kat", "trinity", "raptor", "goldeneye",
]);

/** Public qualifier words that may follow the family. */
const QUALIFIERS: ReadonlySet<string> = new Set([
  // tiers and sizes
  "opus", "sonnet", "haiku", "fable", "instant", "mini", "nano", "micro", "tiny", "small", "medium", "large", "big",
  "huge", "base", "pro", "max", "plus", "ultra", "lite", "light", "heavy", "flash", "turbo", "fast", "slow", "air",
  "spark", "omni", "premier", "prime", "scout", "maverick", "nemo", "saba", "edge", "core", "next", "one",
  // published variant names of late 2026: OpenAI ("gpt-6.3-astra", "gpt-6.2-sol", "gpt-6-luna", "gpt-6.1-terra"),
  // Google ("gemini-4-neon", "-hydrogen", "-carbon"), Anthropic ("claude-mythos-5-2")
  "sol", "astra", "luna", "terra", "neon", "hydrogen", "carbon", "mythos",
  // release state
  "preview", "exp", "experimental", "latest", "beta", "alpha", "stable", "snapshot", "rc", "new", "old", "legacy",
  // reasoning and effort
  "thinking", "think", "reasoning", "reasoner", "nothink", "high", "low", "minimal", "xhigh", "none", "deep",
  "research", "extended", "adaptive", "non",
  // purpose
  "code", "codex", "coder", "coding", "chat", "instruct", "vision", "audio", "voice", "realtime", "search",
  "image", "text", "embedding", "embed", "rerank", "tools", "tool", "use", "computer", "agent", "agentic",
  "customtools", "safeguard", "guard", "oss", "pickle", "banana", "online", "multimodal", "multilingual",
  "english", "long", "context", "native", "live", "dialog", "tts", "transcribe", "moderation", "translate",
  // "grok-4.7-build", "kimi-for-coding", "codex-auto-review", "glm-5.3-uncensored"
  "build", "for", "auto", "review", "uncensored",
  // routing and serving variants
  "free", "paid", "nitro", "floor", "exacto", "cloud", "versatile", "specdec", "distill", "distilled", "quantized",
  "mlx", "awq", "gptq", "gguf", "ollama", "int", "bit", "fp",
  // family names that also appear after another family ("deepseek-r1-distill-qwen-32b")
  "claude", "gpt", "gemini", "llama", "qwen", "mistral", "deepseek", "grok", "kimi", "glm", "phi", "gemma",
  "hermes", "dolphin", "command", "nova", "sonar",
]);

const SEPARATOR = /[-_.:+]/;
// The patterns name the letters that versions use. Open ones ("any two letters", "any letters and
// digits") would let through "skt5g", "kim90" or a date of birth.
/** A family with an optional glued version: "claude", "qwen2", "llama3", "gemma3n". */
const FAMILY_PART = /^([a-z]+?)(\d{1,2}[nov]?)?$/;
/** "5", "4o", "70b", "128k", "16e", "002", "0613", "2411". */
const NUMBER_PART = /^(?:\d{1,3}[bekmnotv]?|\d{4})$/;
/** "v2", "r1", "k2", "a22b", "e4b", "q4", "iq4", "fp16", "int8". */
const SHORT_VERSION_PART = /^(?:[aekmqrtvxz]|bf|fp|int|iq)\d{1,3}[bekmn]?$/;
/** "command-r", "q4_k_m", "gemma-3-27b-it", "qwen-vl". */
const LETTERS_PART = /^(?:[aklmrsvx]|it|vl|xl|xs)$/;

function isFamily(part: string): boolean {
  if (MODEL_FAMILIES.has(part)) return true;
  const m = FAMILY_PART.exec(part);
  return m !== null && MODEL_FAMILIES.has(m[1]!);
}

function isQualifier(part: string): boolean {
  return NUMBER_PART.test(part) || SHORT_VERSION_PART.test(part) || LETTERS_PART.test(part) || QUALIFIERS.has(part);
}

/** The publishable form of a name cleaned by normalize.ts, or "other". */
export function publicModelName(name: string): string {
  const parts = name.split(SEPARATOR);
  if (parts.some((part) => part === "")) return OTHER;
  if (!isFamily(parts[0]!)) return OTHER;
  let kept = 1;
  let length = parts[0]!.length;
  while (kept < parts.length && isQualifier(parts[kept]!)) {
    length += 1 + parts[kept]!.length;
    kept++;
  }
  if (kept === parts.length) return name;
  // An unknown part: keep what is in front of it, unless that is the bare family.
  return kept >= 2 ? name.slice(0, length) : OTHER;
}
