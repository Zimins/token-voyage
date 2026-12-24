import { describe, expect, it } from "vitest";
import { OTHER } from "../src/names";
import { normalizeModel } from "../src/normalize";

describe("normalizeModel", () => {
  it("brings the spellings of one model together", () => {
    const spellings: Record<string, string[]> = {
      "claude-opus-5-5": [
        "  Claude-Opus-5-5 ", "[pi] claude-opus-5-5", "claude-opus-5-5[1m]", "anthropic/claude-opus-5-5",
        "openrouter/anthropic/claude-opus-5-5", "us.anthropic.claude-opus-5-5-20260115-v1:0",
        "claude-opus-5-5-20260115", "claude-opus-5-5@20260115", "claude-opus-5-5@default",
        "arn:aws:bedrock:us-east-1:123456789012:inference-profile/us.anthropic.claude-opus-5-5-20260115-v1:0",
      ],
      "gpt-6": ["GPT-6", "openai/gpt-6", "gpt-6-2026-01-15"],
      "nova-pro": ["us.amazon.nova-pro-v1:0"],
      "gpt-4o-mini": ["gpt-4o-mini-2024-07-18", "gpt-4o-mini-2024-07-18:acme-corp:apollo:9x"],
      "llama3.1:8b-instruct-q4_k_m": ["llama3.1:8b-instruct-q4_K_M"],
    };
    for (const [name, raws] of Object.entries(spellings)) {
      for (const raw of raws) expect(normalizeModel(raw), raw).toBe(name);
      expect(normalizeModel(name)).toBe(name);
    }
  });

  it("keeps the public names in use in late 2026 whole", () => {
    const names = [
      "gpt-6.3-astra", "gpt-6.2-sol", "gpt-5.6-luna", "gpt-6.1-terra", "gpt-5.1-codex-max", "gpt-5.4-mini", "gpt-4o-mini",
      "o3-mini", "gemini-4-neon", "gemini-4-hydrogen", "gemini-4-carbon", "gemini-3-flash-preview", "grok-4.7-build",
      "grok-code-fast-1", "claude-mythos-5-2", "claude-fable-5-2", "claude-opus-5-6", "kimi-for-coding", "kimi-k3.1-pro",
      "hy4-flash", "codex-auto-review", "qwen3.8-27b-uncensored", "qwen2.5-coder:32b", "glm-5.3-flash",
      "deepseek-r1-distill-qwen-32b", "mistral-large-2411", "big-pickle", "auto", "gemini-2.5-flash-preview-09-2025",
      "gemini-1.5-pro-002", "gpt-4-1106-preview", "gpt-3.5-turbo-16k-0613", "kimi-k2-0905-preview", "kimi-vl-a3b-thinking",
      "qwen3-235b-a22b-2507", "qwen2.5-vl-72b-instruct", "gemma-3n-e4b-it", "gemma3n:e4b", "llama-4-scout-17b-16e-instruct",
      "command-r7b-12-2024", "command-r-plus-08-2024", "minimax-m1-80k", "glm-4.5v", "ernie-x1-turbo", "gpt-oss:20b",
    ];
    for (const name of names) expect(normalizeModel(name), name).toBe(name);
  });

  it("keeps only the public part of a longer name", () => {
    const cut: Record<string, string> = {
      "gpt-6-acme-payments": "gpt-6", "claude-opus-5-5-teamblue-prod": "claude-opus-5-5", "grok-4.7-build-server-seoul": "grok-4.7-build",
      "gpt-6-skt5g": "gpt-6", "gpt-6-kim90": "gpt-6", "gpt-6-jsp1990": "gpt-6", "gpt-6-hj-kim": "gpt-6", "gpt-6-sk-ab12": "gpt-6",
      "gpt-6-900101-1234567": "gpt-6", "gpt-6.acme-corp.internal:8443": "gpt-6", "gpt-6@acme.com": "gpt-6",
      "localhost:11434/llama3": "llama3", "/Users/someone/models/qwen3-8b.safetensors": "qwen3-8b", "https://example.com/v1/gpt-6": "gpt-6",
    };
    for (const [raw, name] of Object.entries(cut)) expect(normalizeModel(raw), raw).toBe(name);
  });

  it("turns paths, addresses, private and unknown names into other", () => {
    const hidden = [
      "", "   ", "[tag]", "my private model", "<synthetic>", "모델", "(모델 미상)", "gpt--6",
      "/Users/someone/models/secret.gguf", "~/models/x", "./local-model", "../x", "C:\\models\\x", "a/b/c/d/e", "my-model.safetensors",
      "https://example.com/v1/models/x", "www.example.com", "hf.co/someone/model:Q4", "gpt-5.6 acme",
      "192.168.1.5:8080", "10.0.0.12", "llm.acme-corp.internal", "claude.acme.com",
      "llama3.gpu01.lan", "gemini-10.0.0.7", "my-macbook-pro.local",
      "someone@example.com", "model@latest", "john.smith", "010-1234-5678", "sk-ant-api03-abcdefghij",
      "arn:aws:bedrock:us-east-1:123456789012:inference-profile/x", "ft:gpt-6:my-org:custom:abc123", "deployment-123456789012",
      "gpt-kim1990", "kimi1990", "claude-lg", "step-kb-hq", "auto-jh-kim", "claude-ab12-cd34-ef56", "claude-900101-1234567", "claude-010-1234-5678",
      "claude-123-45-6789", "gpt-6-192-168-0-1", "gpt-6-10-0-0-12", "claude-opus-5-5-123-45-6789", "gpt-6" + "-mini".repeat(16),
      "claude-acmecorp", "acme-gpt", "team-payments-prod", "astra-6", "build", "hyacme-4", "x".repeat(10_000),
    ];
    for (const raw of hidden) expect(normalizeModel(raw), raw.slice(0, 60)).toBe(OTHER);
  });
});
