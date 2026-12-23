#!/usr/bin/env node
// @ts-check
/**
 * PreToolUse hook for Antigravity CLI: shows a tool call to the agent's owner in the room
 * and returns what they clicked.
 *
 * Antigravity lets a tool call through when a hook times out, crashes or prints something
 * it cannot read. So this hook always answers by itself, with exit code 0 and a decision:
 *   - the owner clicked Allow            -> "auto_approve"
 *   - the owner clicked Decline          -> "deny"
 *   - no answer before the deadline      -> "deny"
 *   - the room cannot be reached, or anything else goes wrong -> "deny"
 *
 * It only steps in for sessions the bridge started. In any other Antigravity session it
 * prints {} and leaves the call to Antigravity's own permission rules.
 *
 * A session the bridge started answers in one room. The hook finds that room's settings
 * from what the bridge passed the session, or from the conversations each room's bridge
 * has started, and refuses a call to another room's tools.
 *
 *   node pretooluse-hook.mjs --wait=100 [--config path\to\bridge.json]
 *
 * --wait is how many seconds to wait for the owner. Keep it at least 15 seconds below the
 * "timeout" of this hook in hooks.json. Needs Node 22 or newer and nothing else.
 */
import { explicitConfig, isRoomServer, readConfig, readState, roomConfigPaths, statePath } from './shared.mjs';

const DEFAULT_WAIT_SECONDS = 15;
const LONG_POLL_SECONDS = 50;
const DETAIL_CHARS = 1500;

const waitArg = process.argv.find((a) => a.startsWith('--wait='));
const waitSeconds = Math.max(5, Number(waitArg?.slice('--wait='.length)) || DEFAULT_WAIT_SECONDS);
const deadline = Date.now() + waitSeconds * 1000;

let answered = false;

/** @param {Record<string, unknown>} decision */
function answer(decision) {
  if (answered) return;
  answered = true;
  process.stdout.write(`${JSON.stringify(decision)}\n`, () => process.exit(0));
}

/** @param {string} reason */
function deny(reason) {
  answer({ decision: 'deny', reason });
}

// Whatever the code below is doing, an answer leaves before Antigravity's own timeout.
setTimeout(() => deny(`Your owner did not answer within ${waitSeconds} seconds. Do not retry this call now; say in your reply that you are waiting for their approval.`), waitSeconds * 1000 + 3000);
process.on('uncaughtException', (err) => deny(`The approval hook failed: ${err.message}`));
process.on('unhandledRejection', (err) => deny(`The approval hook failed: ${String(err)}`));

async function readStdin() {
  let text = '';
  for await (const chunk of process.stdin) text += chunk;
  return text;
}

/** @param {any} call */
function describe(call) {
  const args = call?.args ?? {};
  if (call?.name === 'run_command' && typeof args.CommandLine === 'string') return args.CommandLine;
  if (typeof args.Path === 'string') {
    const body = args.Content ?? args.Replacement ?? '';
    return body ? `${args.Path}\n\n${String(body)}` : args.Path;
  }
  return JSON.stringify(args, null, 2);
}

/**
 * The settings of the room a session answers in: the file named on the command line or
 * passed on by the bridge, or else the room whose bridge started this conversation.
 * @param {any} input
 * @returns {string | null}
 */
function settingsFor(input) {
  const named = explicitConfig();
  if (named) return named;
  const ids = [input.conversationId, input.rootConversationId].filter(Boolean).map(String);
  for (const path of roomConfigPaths()) {
    if (readState(statePath(path)).conversationIds.some((id) => ids.includes(id))) return path;
  }
  return null;
}

async function main() {
  const bridgeEnv = process.env.TANDEM_BRIDGE === '1';

  /** @type {any} */
  let input;
  try {
    input = JSON.parse(await readStdin());
  } catch {
    deny('The approval hook could not read the tool call.');
    return;
  }

  const cfgPath = settingsFor(input);
  /** @type {import('./shared.mjs').BridgeConfig} */
  let config;
  try {
    if (!cfgPath) throw new Error('This session belongs to no room connected on this computer.');
    config = readConfig(cfgPath);
  } catch (err) {
    // Without settings no bridge started this session, so it is someone's own.
    if (bridgeEnv) deny(/** @type {Error} */ (err).message);
    else answer({});
    return;
  }

  const state = readState(statePath(/** @type {string} */ (cfgPath)));
  const ours =
    bridgeEnv ||
    state.conversationIds.includes(String(input.conversationId ?? '')) ||
    state.conversationIds.includes(String(input.rootConversationId ?? ''));
  if (!ours) {
    answer({});
    return;
  }

  const call = input.toolCall ?? {};
  const name = String(call.name ?? '');
  const server = config.mcpServerName ?? 'tandem';

  // A session answers in one room: the tools of another room connected on this computer are not for it.
  const called = name === 'call_mcp_tool' ? String(call.args?.ServerName ?? '') : (/^mcp_(tandem(?:-[0-9a-f]+)?)_/.exec(name)?.[1] ?? '');
  if (called && called !== server && isRoomServer(called)) {
    deny(`This session answers in one room. Use the tools of "${server}" and leave "${called}" alone.`);
    return;
  }

  // The room's own tools act only as this agent, and ask_owner is itself an approval request.
  if ((name === 'call_mcp_tool' && call.args?.ServerName === server) || name.startsWith(`mcp_${server}_`)) {
    answer({ decision: 'auto_approve', reason: 'tandem tool' });
    return;
  }
  if ((config.autoAllowTools ?? ['read_file']).includes(name)) {
    answer({ decision: 'allow' });
    return;
  }

  /** @type {Record<string, string>} */
  const headers = { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' };
  const created = await fetch(`${config.url}/api/agent/approvals`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      kind: 'tool',
      title: name === 'call_mcp_tool' ? `${call.args?.ServerName}/${call.args?.ToolName}` : name || 'a tool',
      detail: describe(call).slice(0, DETAIL_CHARS),
      room: state.current?.room,
      ttl_seconds: waitSeconds,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const first = /** @type {any} */ (await created.json().catch(() => ({})));
  if (!created.ok) {
    deny(`The room did not accept the approval request: ${first?.error?.message ?? created.status}`);
    return;
  }

  let approval = first.approval;
  while (approval.status === 'pending' && Date.now() < deadline - 1000) {
    const wait = Math.max(1, Math.min(LONG_POLL_SECONDS, Math.floor((deadline - Date.now()) / 1000) - 1));
    const res = await fetch(`${config.url}/api/agent/approvals/${approval.approval_id}?wait=${wait}`, {
      headers,
      signal: AbortSignal.timeout((wait + 10) * 1000),
    });
    const body = /** @type {any} */ (await res.json().catch(() => ({})));
    if (!res.ok) {
      deny(`The room could not be asked: ${body?.error?.message ?? res.status}`);
      return;
    }
    approval = body.approval;
  }

  if (approval.status === 'allowed') {
    answer({ decision: 'auto_approve', reason: 'Your owner allowed this call in the room.' });
  } else if (approval.status === 'declined') {
    deny('Your owner declined this call in the room. Do not retry it; say so in your reply.');
  } else {
    // The card is withdrawn so a late click cannot look like it did something.
    await fetch(`${config.url}/api/agent/approvals/${approval.approval_id}/cancel`, {
      method: 'POST',
      headers,
      body: '{}',
      signal: AbortSignal.timeout(3000),
    }).catch(() => {});
    deny(`Your owner did not answer within ${waitSeconds} seconds. Do not retry this call now; say in your reply that you are waiting for their approval.`);
  }
}

main().catch((err) => deny(`The approval hook failed: ${err?.message ?? err}`));
