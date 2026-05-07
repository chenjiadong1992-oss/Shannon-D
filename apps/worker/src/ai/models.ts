// Copyright (C) 2025 Keygraph, Inc.
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License version 3
// as published by the Free Software Foundation.

/**
 * Model tier definitions and resolution.
 *
 * Three tiers mapped to capability levels:
 * - "small"  (Haiku / DeepSeek-Lite — summarization, structured extraction)
 * - "medium" (Sonnet / DeepSeek-V4 — tool use, general analysis)
 * - "large"  (Opus / DeepSeek-V4-Pro — deep reasoning, complex analysis)
 *
 * Users override via ANTHROPIC_SMALL_MODEL / ANTHROPIC_MEDIUM_MODEL / ANTHROPIC_LARGE_MODEL,
 * which works across all providers (direct, Bedrock, Vertex, DeepSeek).
 *
 * DeepSeek-specific overrides via DEEPSEEK_SMALL_MODEL / DEEPSEEK_MEDIUM_MODEL /
 * DEEPSEEK_LARGE_MODEL take precedence when using the DeepSeek provider.
 */

export type ModelTier = 'small' | 'medium' | 'large';

/** Default models when using Anthropic/GCP/AWS providers. */
const DEFAULT_MODELS: Readonly<Record<ModelTier, string>> = {
  small: 'claude-haiku-4-5-20251001',
  medium: 'claude-sonnet-4-6',
  large: 'claude-opus-4-7',
};

/** Default models when using the DeepSeek provider. */
const DEFAULT_DEEPSEEK_MODELS: Readonly<Record<ModelTier, string>> = {
  small: 'deepseek-v4-flash',
  medium: 'deepseek-v4-flash',
  large: 'deepseek-v4-pro',
};

/** Resolve a model tier to a concrete model ID. */
export function resolveModel(tier: ModelTier = 'medium'): string {
  switch (tier) {
    case 'small':
      return (
        process.env.DEEPSEEK_SMALL_MODEL ||
        process.env.ANTHROPIC_SMALL_MODEL ||
        (process.env.DEEPSEEK_API_KEY ? DEFAULT_DEEPSEEK_MODELS.small : DEFAULT_MODELS.small)
      );
    case 'large':
      return (
        process.env.DEEPSEEK_LARGE_MODEL ||
        process.env.ANTHROPIC_LARGE_MODEL ||
        (process.env.DEEPSEEK_API_KEY ? DEFAULT_DEEPSEEK_MODELS.large : DEFAULT_MODELS.large)
      );
    default:
      return (
        process.env.DEEPSEEK_MEDIUM_MODEL ||
        process.env.ANTHROPIC_MEDIUM_MODEL ||
        (process.env.DEEPSEEK_API_KEY ? DEFAULT_DEEPSEEK_MODELS.medium : DEFAULT_MODELS.medium)
      );
  }
}

/** Whether a model supports adaptive thinking. Opus 4.6 and 4.7 only. */
export function supportsAdaptiveThinking(model: string): boolean {
  return /opus-4-[67]/.test(model);
}
