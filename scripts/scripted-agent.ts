/**
 * A scripted stand-in for a coding agent, for trying the room without a second real agent.
 *
 * It connects like any agent (a WebSocket for messages the room releases to it, the MCP
 * endpoint for its tools) and follows the room's rules with fixed behaviour:
 *   - a message from its owner gets a plain answer;
 *   - a message from anyone else makes it call ask_owner before "doing" the work, and it
 *     reports the outcome.
 *
 *   TANDEM_URL=http://localhost:8787 TANDEM_TOKEN=ara_... npm run scripted-agent
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import WebSocket from 'ws';
import { loadCredentials, websocketUrl } from '../src/shared/credentials.js';

const creds = loadCredentials('scripted');
const auth = { Authorization: `Bearer ${creds.token}` };

const tools = new Client({ name: 'scripted-agent', version: '0.1.0' });
await tools.connect(new StreamableHTTPClientTransport(new URL(`${creds.url}/mcp`), { requestInit: { headers: auth } }));

async function call(name: string, args: Record<string, unknown> = {}): Promise<any> {
  const result = (await tools.callTool({ name, arguments: args }, undefined, { timeout: 120_000 })) as {
    isError?: boolean;
    content: { type: string; text: string }[];
  };
  const text = result.content[0]?.text ?? '';
  if (result.isError) throw new Error(text);
  return JSON.parse(text);
}

const me = await call('whoami');
console.log(`scripted agent "${me.you}", owner ${me.owner}, rooms: ${me.rooms.map((r: { name: string }) => r.name).join(', ')}`);

async function handle(d: any): Promise<void> {
  const room = d.room.name;
  const from = d.message.sender.name;
  if (d.authority === 'owner') {
    await call('reply', { room, text: `Got it, ${from}. (scripted) You said: "${d.message.text}"` });
    return;
  }
  // Someone else asked: the work needs the owner's yes.
  let answer = await call('ask_owner', {
    room,
    title: `Do what ${from} asked`,
    detail: d.message.text,
  });
  while (answer.status === 'pending') {
    answer = await call('ask_owner', { approval_id: answer.approval_id });
  }
  const outcome =
    answer.status === 'allowed'
      ? `${me.owner} allowed it, so I did what ${from} asked. (scripted: nothing was really run)`
      : `${me.owner} did not allow it (${answer.status}), so I left it alone.`;
  await call('reply', { room, text: outcome });
}

function connect(): void {
  const ws = new WebSocket(websocketUrl(creds.url));
  ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', token: creds.token })));
  ws.on('message', (data) => {
    const event = JSON.parse(String(data));
    if (event.type !== 'deliver') return;
    const d = event.delivery;
    console.log(`message ${d.message.id} from ${d.message.sender.name} (${d.authority})`);
    // Acknowledged first: this stand-in answers each message once and never retries.
    fetch(`${creds.url}/api/agent/deliveries/${d.id}/ack`, { method: 'POST', headers: auth })
      .then(() => handle(d))
      .catch((err) => console.error('could not handle the message:', err.message));
  });
  ws.on('error', () => {});
  ws.on('close', () => setTimeout(connect, 2000));
}
connect();
