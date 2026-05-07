// Copyright (C) 2025 Keygraph, Inc.
// Modifications for multi-provider support
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License version 3
// as published by the Free Software Foundation.

/** Shared types for multi-provider agent execution. */

import type { ActivityLogger } from '../types/activity-logger.js';
import type { AuditSession } from '../audit/index.js';
import type { ModelTier } from './models.js';
import type { JsonSchemaOutputFormat } from '@anthropic-ai/claude-agent-sdk';
import type { ProviderConfig } from '../types/config.js';

/** Unified result type for any provider's agent execution. */
export interface AgentPromptResult {
  result?: string | null | undefined;
  success: boolean;
  duration: number;
  turns?: number | undefined;
  cost: number;
  model?: string | undefined;
  partialCost?: number | undefined;
  apiErrorDetected?: boolean | undefined;
  error?: string | undefined;
  errorType?: string | undefined;
  prompt?: string | undefined;
  retryable?: boolean | undefined;
  structuredOutput?: unknown;
}

/** Parameter bundle for running an agent prompt. */
export interface AgentPromptParams {
  prompt: string;
  sourceDir: string;
  context?: string;
  description?: string;
  agentName: string | null;
  auditSession: AuditSession | null;
  logger: ActivityLogger;
  modelTier?: ModelTier;
  outputFormat?: JsonSchemaOutputFormat;
  apiKey?: string;
  deliverablesSubdir?: string;
  providerConfig?: ProviderConfig;
}

/** Agent executor interface — one implementation per provider. */
export interface AgentExecutor {
  /** Run a prompt against the provider's API and return the result. */
  run(params: AgentPromptParams): Promise<AgentPromptResult>;
}

export type { ModelTier, JsonSchemaOutputFormat, ProviderConfig };
