// Copyright (C) 2025 Keygraph, Inc.
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License version 3
// as published by the Free Software Foundation.

/**
 * Claude SDK executor wrapper.
 *
 * Adapts the existing runClaudePrompt to the AgentExecutor interface.
 * This preserves backward compatibility when DEEPSEEK_API_KEY is not set.
 */

import { runClaudePrompt } from './claude-executor.js';
import type { AgentExecutor, AgentPromptParams, AgentPromptResult } from './executor-interface.js';

export const claudeExecutor: AgentExecutor = {
  async run(params: AgentPromptParams): Promise<AgentPromptResult> {
    return runClaudePrompt(
      params.prompt,
      params.sourceDir,
      params.context || '',
      params.description || 'Claude analysis',
      params.agentName,
      params.auditSession,
      params.logger,
      params.modelTier || 'medium',
      params.outputFormat,
      params.apiKey,
      params.deliverablesSubdir,
      params.providerConfig,
    );
  },
};
