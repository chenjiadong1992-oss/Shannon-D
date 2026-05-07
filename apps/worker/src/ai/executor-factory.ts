// Copyright (C) 2025 Keygraph, Inc.
// Modifications for multi-provider support
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License version 3
// as published by the Free Software Foundation.

/**
 * Executor factory — auto-selects Claude SDK or OpenAI-compatible executor.
 *
 * Selection logic:
 *   DEEPSEEK_API_KEY set → OpenAI executor (DeepSeek or compatible)
 *   ANTHROPIC_BASE_URL + DEEPSEEK_API_KEY → OpenAI executor
 *   Otherwise → Claude SDK executor (original behavior)
 */

import type { AgentExecutor } from './executor-interface.js';

let _executor: AgentExecutor | null = null;

/** Detect which provider to use based on environment. */
function detectProvider(): 'openai' | 'claude' {
  if (process.env.DEEPSEEK_API_KEY) {
    return 'openai';
  }
  return 'claude';
}

/** Get the executor for the detected provider (lazy-loaded). */
export async function getExecutor(): Promise<AgentExecutor> {
  if (_executor) return _executor;

  const provider = detectProvider();

  if (provider === 'openai') {
    const { openaiExecutor } = await import('./openai-executor.js');
    _executor = openaiExecutor;
  } else {
    // Import the Claude executor (wrapped to match AgentExecutor interface)
    const { claudeExecutor } = await import('./claude-executor-wrapper.js');
    _executor = claudeExecutor;
  }

  return _executor;
}

/** Get provider name for logging. */
export function getProviderName(): string {
  return detectProvider() === 'openai' ? 'OpenAI-compatible (DeepSeek)' : 'Claude SDK';
}

/** Reset cached executor (for testing). */
export function resetExecutor(): void {
  _executor = null;
}

export type { AgentExecutor };
