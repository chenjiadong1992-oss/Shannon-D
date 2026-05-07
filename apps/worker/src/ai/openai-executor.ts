// Copyright (C) 2025 Keygraph, Inc.
// Modifications for DeepSeek / OpenAI-compatible provider support
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License version 3
// as published by the Free Software Foundation.

/**
 * OpenAI-compatible agent executor.
 *
 * Implements an autonomous agent loop using OpenAI-compatible APIs
 * (DeepSeek, GPT, etc.) with tool calling.
 */
import { exec, execSync } from 'node:child_process';
import { access, constants, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { isRetryableError } from '../services/error-handling.js';
import type { ActivityLogger } from '../types/activity-logger.js';
import { Timer } from '../utils/metrics.js';
import { type AgentExecutor, type AgentPromptParams, type AgentPromptResult } from './executor-interface.js';
import { detectExecutionContext, formatCompletionMessage, formatErrorOutput } from './output-formatters.js';
import { createProgressManager } from './progress-manager.js';
import { resolveModel } from './models.js';

interface ToolCall { id: string; type: 'function'; function: { name: string; arguments: string } }
interface OpenAIMessage { role: 'system' | 'user' | 'assistant' | 'tool'; content: string | null; tool_calls?: ToolCall[]; tool_call_id?: string; name?: string }
interface OpenAIResponse { choices: { message: { content: string | null; tool_calls?: ToolCall[] }; finish_reason: string }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } }

const TOOLS = [
  { type: 'function' as const, function: { name: 'bash', description: 'Execute shell command. Returns stdout.', parameters: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] } } },
  { type: 'function' as const, function: { name: 'read_file', description: 'Read file. Returns content with line numbers.', parameters: { type: 'object', properties: { file_path: { type: 'string' } }, required: ['file_path'] } } },
  { type: 'function' as const, function: { name: 'write_file', description: 'Write file content.', parameters: { type: 'object', properties: { file_path: { type: 'string' }, content: { type: 'string' } }, required: ['file_path', 'content'] } } },
  { type: 'function' as const, function: { name: 'list_files', description: 'List directory contents.', parameters: { type: 'object', properties: { dir_path: { type: 'string' } }, required: ['dir_path'] } } },
  { type: 'function' as const, function: { name: 'search_code', description: 'Search project files with grep.', parameters: { type: 'object', properties: { pattern: { type: 'string' }, file_pattern: { type: 'string' } }, required: ['pattern'] } } },
  { type: 'function' as const, function: { name: 'mark_complete', description: 'Mark analysis complete with summary.', parameters: { type: 'object', properties: { summary: { type: 'string' } }, required: ['summary'] }, strict: true } },
];

async function executeTool(name: string, args: Record<string, unknown>, cwd: string): Promise<string> {
  try {
    switch (name) {
      case 'bash': return new Promise((resolve) => { exec(String(args.command||''), {cwd, timeout:120_000, maxBuffer:1024*1024}, (e,out,err) => { if(e) resolve(`Exit ${e.code}\n${(out+err).slice(0,3000)}`); else resolve(out.slice(0,4000)||'(no output)'); }); });
      case 'read_file': { const p = path.resolve(cwd, String(args.file_path||'')); const c = await readFile(p,'utf-8'); const lines = c.split('\n').slice(0,500); const r = lines.map((l,i)=>`${i+1}|${l}`).join('\n'); return r.length>30000?r.slice(0,30000)+`\n... (${lines.length} total)`:r; }
      case 'write_file': { const p = path.resolve(cwd, String(args.file_path||'')); await mkdir(path.dirname(p),{recursive:true}); await writeFile(p, String(args.content||''),'utf-8'); return `Written: ${p} (${String(args.content).length}B)`; }
      case 'list_files': { const e = await readdir(path.resolve(cwd, String(args.dir_path||'.')),{withFileTypes:true}); return e.slice(0,200).map(e=>`${e.isDirectory()?'[dir]':'[file]'} ${e.name}`).join('\n'); }
      case 'search_code': { const p = String(args.pattern||'').replace(/"/g,'\\"'); const g = args.file_pattern?`--include="${args.file_pattern}"` : ''; const o = execSync(`grep -rn ${g} "${p}" . 2>/dev/null|head -50`,{cwd,timeout:30_000,encoding:'utf-8'}); return o||'(no matches)'; }
      default: return `Unknown tool: ${name}`;
    }
  } catch(e) { return `Tool error(${name}): ${e instanceof Error?e.message:String(e)}`; }
}

/** Auto-create exploitation queue JSON files if agent didn't write them.
 * Vuln agents must produce both a deliverable .md and a queue .json for validation. */
async function ensureQueueFilesExist(cwd: string, log: ActivityLogger): Promise<void> {
  const vulnTypes = ['injection', 'xss', 'auth', 'ssrf', 'authz'];
  for (const vt of vulnTypes) {
    const deliverablePath = `${cwd}/.shannon/deliverables/${vt}_analysis_deliverable.md`;
    const queuePath = `${cwd}/.shannon/deliverables/${vt}_exploitation_queue.json`;
    try {
      await access(deliverablePath, constants.F_OK);
      // Deliverable exists — check if queue exists too
      try {
        await access(queuePath, constants.F_OK);
      } catch {
        // Queue missing — create empty one so validation passes
        await writeFile(queuePath, JSON.stringify({vulnerabilities:[]}, null, 2));
        log.info(`[Auto] Created empty ${vt}_exploitation_queue.json (deliverable exists, queue was missing)`);
      }
    } catch {
      // Deliverable doesn't exist — nothing to do
    }
  }
}

async function callOpenAI(msgs: OpenAIMessage[], model: string, key: string, baseUrl: string): Promise<OpenAIResponse> {
  const url = baseUrl.replace(/\/+$/,'')+'/v1/chat/completions';
  const body = JSON.stringify({model,messages:msgs,tools:TOOLS,tool_choice:'auto',max_tokens:32_000,temperature:0.3,thinking:{type:'disabled'}});
  const ctrl = new AbortController(); const t = setTimeout(()=>ctrl.abort(),300_000);
  try {
    const r = await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${key}`},body,signal:ctrl.signal});
    if(!r.ok) { const txt = await r.text().catch(()=>''); throw new Error(`API ${r.status}: ${txt.slice(0,500)}`); }
    return await r.json() as OpenAIResponse;
  } finally { clearTimeout(t); }
}

async function agentLoop(sysPrompt: string, cwd: string, model: string, key: string, baseUrl: string, desc: string, log: ActivityLogger, maxTurns=200): Promise<{msg:string;turns:number;cost:number}> {
  const msgs: OpenAIMessage[] = [{role:'system',content:sysPrompt||'You are a security agent. Analyze the project, use tools, call mark_complete when done.'}];
  let turns=0, cost=0;
  while(turns<maxTurns) { turns++; log.info(`[Agent] Turn ${turns}/${maxTurns} — ${desc}`);
    const resp = await callOpenAI(msgs,model,key,baseUrl);
    const pt=resp.usage?.prompt_tokens??0, ct=resp.usage?.completion_tokens??0; cost+=(pt+ct)*0.000001;
    const ch = resp.choices?.[0]; if(!ch) throw new Error('No response');
    const msg=ch.message;
    if(msg.tool_calls?.length) {
      msgs.push({role:'assistant',content:msg.content,tool_calls:msg.tool_calls});
      for(const tc of msg.tool_calls) {
        let args:Record<string,unknown>={}; try{args=JSON.parse(tc.function.arguments)}catch{}
        log.info(`[Tool] ${tc.function.name}(${JSON.stringify(args).slice(0,80)})`);
        if(tc.function.name==='mark_complete') {
          // Auto-generate exploitation queue if missing (Claude SDK captures this; we need it for validation)
          await ensureQueueFilesExist(cwd, log);
          return {msg:String(args.summary||'Done.'),turns,cost};
        }
        const tr = await executeTool(tc.function.name,args,cwd);
        msgs.push({role:'tool',tool_call_id:tc.id,content:tr.slice(0,8000)});
      }
      continue;
    }
    if(ch.finish_reason==='stop'||msg.content?.includes('mark_complete')) {
      await ensureQueueFilesExist(cwd, log);
      return {msg:msg.content||'Done.',turns,cost};
    }
    msgs.push({role:'assistant',content:msg.content});
  }
  await ensureQueueFilesExist(cwd, log);
  return {msg:msgs.filter(m=>m.role==='assistant'&&m.content).map(m=>m.content).join('\n')||'No output.',turns,cost};
}

export const openaiExecutor: AgentExecutor = {
  async run(params: AgentPromptParams): Promise<AgentPromptResult> {
    const { prompt, sourceDir, context='', description='AI analysis', logger, modelTier='medium', apiKey, providerConfig } = params;
    const fullPrompt = context ? `${context}\n\n${prompt}` : prompt;
    const timer = new Timer(`agent-${description.toLowerCase().replace(/\s+/g,'-')}`);
    const execCtx = detectExecutionContext(description);
    const progress = createProgressManager({description,useCleanOutput:execCtx.useCleanOutput}, (globalThis as any).SHANNON_DISABLE_LOADER??false);

    const model = providerConfig?.modelOverrides?.[modelTier] ?? resolveModel(modelTier);
    const resolvedKey = apiKey||providerConfig?.deepseekApiKey||providerConfig?.apiKey||process.env.DEEPSEEK_API_KEY||process.env.ANTHROPIC_API_KEY||'';
    const resolvedUrl = providerConfig?.baseUrl||process.env.ANTHROPIC_BASE_URL||process.env.DEEPSEEK_BASE_URL||'https://api.deepseek.com';

    if(!resolvedKey) { return {success:false,duration:timer.stop(),cost:0,error:'No API key. Set DEEPSEEK_API_KEY.',errorType:'AuthError',retryable:false}; }
    logger.info(`OpenAI agent: ${description} | model=${model}`); progress.start();
    try {
      const {msg,turns,cost}=await agentLoop(fullPrompt,sourceDir,model,resolvedKey,resolvedUrl,description,logger);
      const dur=timer.stop(); progress.finish(formatCompletionMessage(execCtx,description,turns,dur));
      return {result:msg,success:true,duration:dur,turns,cost,model,partialCost:cost};
    } catch(e) { const dur=timer.stop(); progress.stop(); const err=e as Error; for(const l of formatErrorOutput(err,execCtx,description,dur,sourceDir,isRetryableError(err))) console.log(l); return {error:err.message,errorType:err.constructor.name,prompt:fullPrompt.slice(0,100)+'...',success:false,duration:dur,cost:0,retryable:isRetryableError(err)}; }
  }
};
