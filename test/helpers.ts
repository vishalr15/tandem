import { RoomService, type ServerEvent, type User } from '../src/server/core.js';
import { openDb } from '../src/server/db.js';

export interface World {
  svc: RoomService;
  roomId: string;
  tara: User;
  sam: User;
  /** Tara's agent. */
  claude: User;
  /** Sam's agent. */
  agy: User;
  tokens: { claude: string; agy: string; taraSession: string; samSession: string };
  events: ServerEvent[];
  /** Moves the service's clock forward. */
  advance(ms: number): void;
}

/** Two people in one room, each with one agent connected to it, on an in-memory database with a clock the test controls. */
export function makeWorld(): World {
  let now = 1_800_000_000_000;
  const svc = new RoomService(openDb(':memory:'), () => now);
  const events: ServerEvent[] = [];
  svc.on((e) => events.push(e));

  const setup = svc.redeemInvite(svc.ensureSetupInvite()!, { name: 'Tara', roomName: 'Workshop' });
  const tara = setup.user;
  const roomId = svc.roomsFor(tara)[0]!.id;
  const joined = svc.redeemInvite(svc.createInvite(tara, roomId), { name: 'Sam' });
  const sam = joined.user;
  const claude = svc.createAgent(tara, 'tara-claude', { roomId });
  const agy = svc.createAgent(sam, 'sam-agy', { roomId });

  return {
    svc,
    roomId,
    tara,
    sam,
    claude: claude.agent,
    agy: agy.agent,
    tokens: {
      claude: claude.token!,
      agy: agy.token!,
      taraSession: setup.sessionToken,
      samSession: joined.sessionToken,
    },
    events,
    advance(ms) {
      now += ms;
    },
  };
}
