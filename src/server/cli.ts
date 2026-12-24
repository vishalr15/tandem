import { loadConfig } from './config.js';
import { RoomService } from './core.js';
import { openDb } from './db.js';

/**
 * Admin commands for whoever runs the server. They work on the database file directly,
 * so run them on the machine that holds it, with the same DB_PATH and PUBLIC_URL as the server.
 *
 *   npm run admin -- list
 *   npm run admin -- device-link <person>
 *   npm run admin -- connect-link <person> <agent-name> <room>
 *   npm run admin -- token <person> <agent-name> <room>
 *   npm run admin -- setup-link
 */

const config = loadConfig();
const db = openDb(config.dbPath);
const svc = new RoomService(db);
const [command, arg, arg2, arg3] = process.argv.slice(2);

function people() {
  return (db.prepare("SELECT id FROM users WHERE kind = 'person' ORDER BY created_at").all() as { id: string }[]).map(
    (r) => svc.getUser(r.id)!,
  );
}

if (command === 'list') {
  for (const person of people()) {
    const rooms = svc.roomsFor(person).map((r) => r.name).join(', ') || '(no room)';
    const agents = svc.agentsOf(person.id).map((a) => a.name).join(', ') || '(no agent)';
    console.log(`${person.name}  rooms: ${rooms}  agents: ${agents}`);
  }
} else if (command === 'device-link' && arg) {
  const person = people().find((p) => p.name.toLowerCase() === arg.toLowerCase());
  if (!person) {
    console.error(`No person named "${arg}". Run "list" to see who exists.`);
    process.exit(1);
  }
  console.log(`Single-use link that signs in as ${person.name} (valid for 7 days):`);
  console.log(`  ${config.baseUrl}/join#${svc.createDeviceLink(person)}`);
} else if (command === 'connect-link' && arg && arg2 && arg3) {
  const person = people().find((p) => p.name.toLowerCase() === arg.toLowerCase());
  if (!person) {
    console.error(`No person named "${arg}". Run "list" to see who exists.`);
    process.exit(1);
  }
  const room = svc.roomsFor(person).find((r) => r.kind !== 'direct' && r.name.toLowerCase() === arg3.toLowerCase());
  if (!room) {
    console.error(`${person.name} is in no room named "${arg3}". Run "list" to see their rooms.`);
    process.exit(1);
  }
  const { ticket, name } = svc.createPairTicket(person, arg2, room.id);
  console.log(`Single-use link that connects a program to "${room.name}" as ${person.name}'s agent ${name} (valid for 15 minutes):`);
  console.log(`  ${config.baseUrl}/pair#${ticket}`);
} else if (command === 'token' && arg && arg2 && arg3) {
  const person = people().find((p) => p.name.toLowerCase() === arg.toLowerCase());
  if (!person) {
    console.error(`No person named "${arg}". Run "list" to see who exists.`);
    process.exit(1);
  }
  const agent = svc.agentsOf(person.id).find((a) => a.name.toLowerCase() === arg2.toLowerCase());
  if (!agent) {
    console.error(`${person.name} has no agent named "${arg2}". Run "list" to see their agent.`);
    process.exit(1);
  }
  const room = svc.roomsFor(person).find((r) => r.kind !== 'direct' && r.name.toLowerCase() === arg3.toLowerCase());
  if (!room) {
    console.error(`${person.name} is in no room named "${arg3}". Run "list" to see their rooms.`);
    process.exit(1);
  }
  const token = svc.rotateAgentToken(person, agent.id, room.id);
  console.log(`Token for a program that reads a credentials file, to speak as ${person.name}'s agent ${agent.name} in "${room.name}".`);
  console.log('It takes that room over from the session connected to it, and is shown this once:');
  console.log(`  ${token}`);
} else if (command === 'setup-link') {
  const token = svc.ensureSetupInvite();
  if (!token) {
    console.error('Someone has joined already. Use "device-link <person>" to sign in again.');
    process.exit(1);
  }
  console.log(`  ${config.baseUrl}/join#${token}`);
} else {
  console.error(
    'Usage: npm run admin -- list | device-link <person> | connect-link <person> <agent-name> <room> | token <person> <agent-name> <room> | setup-link',
  );
  process.exit(1);
}
