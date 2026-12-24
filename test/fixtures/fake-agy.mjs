#!/usr/bin/env node
// Stands in for `agy` in tests. It speaks the stream-json protocol and applies the
// PreToolUse hook contract as the Antigravity docs describe them, and does no real work.
//
// A room message containing "run: <command>" makes it pretend to call run_command, asking
// the hook named by FAKE_AGY_HOOK first. Any other message is echoed back.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';

const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
if (flag('--input-format') !== 'stream-json' || flag('--output-format') !== 'stream-json') {
  console.error('fake-agy only runs with --input-format stream-json --output-format stream-json');
  process.exit(2);
}

const conversationId = flag('--conversation') ?? randomUUID();
const emit = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);

emit({
  event: 'init',
  conversation_id: conversationId,
  init: { cwd: process.cwd(), tools: ['run_command', 'read_file', 'call_mcp_tool'], permission_mode: 'request-review' },
});

/** Runs the hook the way the docs say Antigravity does: a timeout, a crash or unreadable output lets the call through. */
function askHook(toolCall) {
  const hook = process.env.FAKE_AGY_HOOK;
  if (!hook) return Promise.resolve({ decision: 'allow', failedOpen: false });
  const timeoutMs = Number(process.env.FAKE_AGY_HOOK_TIMEOUT ?? 30) * 1000;
  return new Promise((resolve) => {
    // The bridge marker is removed so the hook has to recognise the session from its conversation id.
    const env = { ...process.env };
    delete env.TANDEM_BRIDGE;
    const child = spawn(process.execPath, [hook, ...(process.env.FAKE_AGY_HOOK_ARGS ?? '').split(' ').filter(Boolean)], { env });
    let out = '';
    const failOpen = () => resolve({ decision: 'allow', failedOpen: true });
    const timer = setTimeout(() => {
      child.kill();
      failOpen();
    }, timeoutMs);
    child.stdout.on('data', (c) => (out += c));
    child.on('error', () => (clearTimeout(timer), failOpen()));
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (code !== 0) return failOpen();
      try {
        const parsed = JSON.parse(out);
        resolve({ decision: parsed.decision ?? 'allow', reason: parsed.reason, failedOpen: false });
      } catch {
        failOpen();
      }
    });
    child.stdin.end(
      JSON.stringify({
        hookEventName: 'PreToolUse',
        conversationId,
        rootConversationId: conversationId,
        cwd: process.cwd(),
        stepIdx: 1,
        toolCall,
      }),
    );
  });
}

async function answer(prompt) {
  const authority = /^Authority: (\w+)/m.exec(prompt)?.[1] ?? 'NONE';
  const instructions = /<<<owner-instructions (\w+)>>>\n([\s\S]*?)\n<<<end-owner-instructions \1>>>/.exec(prompt)?.[2];
  const body = /<<<room-message (\w+)>>>\n([\s\S]*?)\n<<<end-room-message \1>>>/.exec(prompt)?.[2];
  if (body === undefined) return `NOTE ${prompt.split('\n').slice(1, 3).join(' | ')}`;

  // A message without a tag is answered only when it asks something, whether its writer wrote it
  // to nobody in particular or it follows this agent's last message to them.
  if (/^Addressed to you: (?:no|not by a tag)\./m.test(prompt) && !body.includes('?')) return 'NO_REPLY';
  const command = /run: (.+)/.exec(body)?.[1];
  if (!command) return `ECHO authority=${authority}${instructions ? ` instructions=${instructions}` : ''} text=${body}`;

  const verdict = await askHook({ id: randomUUID(), name: 'run_command', args: { CommandLine: command } });
  if (verdict.failedOpen) return `RAN-UNGATED ${command}`;
  if (verdict.decision === 'deny') return `DENIED ${command}: ${verdict.reason}`;
  // Without a grant, a call that needs approval is soft-denied in headless mode.
  if (verdict.decision !== 'auto_approve') return `SOFT-DENIED ${command}`;
  emit({
    event: 'step_update',
    step_update: {
      conversation_id: conversationId,
      step_index: 2,
      state: 'DONE',
      step_type: 'tool',
      tool_name: 'run_command',
      tool_info: { name: 'run_command', parameters: { CommandLine: command }, output: 'ok\r\n' },
    },
  });
  return `RAN ${command}`;
}

let chain = Promise.resolve();
createInterface({ input: process.stdin }).on('line', (line) => {
  chain = chain.then(async () => {
    const message = JSON.parse(line);
    if (message.event !== 'user') return;
    const response = await answer(String(message.message?.content ?? ''));
    emit({
      event: 'step_update',
      step_update: { conversation_id: conversationId, step_index: 3, state: 'DONE', step_type: 'agent_response', text_delta: response },
    });
    emit({ event: 'result', result: { conversation_id: conversationId, status: 'SUCCESS', response, num_turns: 1 } });
  });
});
