import Database from 'better-sqlite3';

export type Db = Database.Database;

/**
 * The approvals table. It is written out once here because adding a kind means building
 * the table again: SQLite cannot change a CHECK constraint in place.
 */
const APPROVALS_TABLE = `CREATE TABLE IF NOT EXISTS approvals_next (
  id           TEXT PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('relay', 'ask', 'tool', 'post')),
  agent_id     TEXT NOT NULL REFERENCES users(id),
  owner_id     TEXT NOT NULL REFERENCES users(id),
  room_id      TEXT REFERENCES rooms(id),
  requester_id TEXT REFERENCES users(id),
  message_id   INTEGER REFERENCES messages(id),
  title        TEXT NOT NULL,
  detail       TEXT NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('pending', 'allowed', 'declined', 'expired')),
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  decided_at   INTEGER,
  reasons      TEXT NOT NULL DEFAULT '[]',
  payload      TEXT,
  auto         INTEGER NOT NULL DEFAULT 0
);`;

/**
 * The deliveries table, written out once for the same reason. "request" is a message someone
 * other than the agent's owner addressed to it, handed over without the owner's OK.
 */
const DELIVERIES_TABLE = `CREATE TABLE IF NOT EXISTS deliveries_next (
  id          TEXT PRIMARY KEY,
  message_id  INTEGER NOT NULL REFERENCES messages(id),
  agent_id    TEXT NOT NULL REFERENCES users(id),
  status      TEXT NOT NULL CHECK (status IN ('held', 'ready', 'delivered', 'declined', 'expired')),
  authority   TEXT NOT NULL CHECK (authority IN ('owner', 'approved', 'request')),
  approval_id TEXT REFERENCES approvals(id),
  created_at  INTEGER NOT NULL,
  addressed   INTEGER NOT NULL DEFAULT 1,
  UNIQUE (message_id, agent_id)
);`;

const DELIVERIES_COLUMNS = 'id, message_id, agent_id, status, authority, approval_id, created_at, addressed';

const APPROVALS_COLUMNS =
  'id, kind, agent_id, owner_id, room_id, requester_id, message_id, title, detail, status, created_at, expires_at, decided_at';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL CHECK (kind IN ('person', 'agent')),
  name       TEXT NOT NULL,
  name_key   TEXT NOT NULL UNIQUE,
  owner_id   TEXT REFERENCES users(id),
  token_hash TEXT UNIQUE,
  created_at INTEGER NOT NULL,
  CHECK ((kind = 'agent') = (owner_id IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS rooms (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS room_members (
  room_id   TEXT NOT NULL REFERENCES rooms(id),
  user_id   TEXT NOT NULL REFERENCES users(id),
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (room_id, user_id)
);

-- The newest word each kind of program gave of itself while speaking for an agent. It
-- outlasts the connection it came through, so an owner can be told of a newer version
-- while nothing is connected.
CREATE TABLE IF NOT EXISTS agent_programs (
  agent_id TEXT NOT NULL REFERENCES users(id),
  program  TEXT NOT NULL,
  version  TEXT NOT NULL,
  label    TEXT NOT NULL DEFAULT '',
  seen_at  INTEGER NOT NULL,
  PRIMARY KEY (agent_id, program)
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS identities (
  provider   TEXT NOT NULL,
  subject    TEXT NOT NULL,
  user_id    TEXT NOT NULL REFERENCES users(id),
  label      TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (provider, subject)
);
CREATE INDEX IF NOT EXISTS identities_by_user ON identities (user_id);

CREATE TABLE IF NOT EXISTS invites (
  token_hash TEXT PRIMARY KEY,
  kind       TEXT NOT NULL CHECK (kind IN ('setup', 'person', 'device')),
  room_id    TEXT REFERENCES rooms(id),
  user_id    TEXT REFERENCES users(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at    INTEGER
);

CREATE TABLE IF NOT EXISTS pair_tickets (
  token_hash TEXT PRIMARY KEY,
  owner_id   TEXT NOT NULL REFERENCES users(id),
  agent_name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at    INTEGER
);

CREATE TABLE IF NOT EXISTS messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id    TEXT NOT NULL REFERENCES rooms(id),
  sender_id  TEXT REFERENCES users(id),
  text       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  reply_to   INTEGER REFERENCES messages(id)
);
CREATE INDEX IF NOT EXISTS messages_by_room ON messages (room_id, id);

${APPROVALS_TABLE.replace('approvals_next', 'approvals')}
CREATE INDEX IF NOT EXISTS approvals_by_owner ON approvals (owner_id, status);
CREATE INDEX IF NOT EXISTS approvals_by_agent ON approvals (agent_id, status);

CREATE TABLE IF NOT EXISTS files (
  id          TEXT PRIMARY KEY,
  uploader_id TEXT NOT NULL REFERENCES users(id),
  purpose     TEXT NOT NULL CHECK (purpose IN ('message', 'avatar')),
  room_id     TEXT REFERENCES rooms(id),
  message_id  INTEGER REFERENCES messages(id),
  name        TEXT NOT NULL,
  mime        TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('image', 'document')),
  size        INTEGER NOT NULL,
  sha256      TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS files_by_message ON files (message_id);

CREATE TABLE IF NOT EXISTS agent_sessions (
  id           TEXT PRIMARY KEY,
  agent_id     TEXT NOT NULL REFERENCES users(id),
  label        TEXT NOT NULL,
  token_hash   TEXT NOT NULL UNIQUE,
  created_at   INTEGER NOT NULL,
  last_seen_at INTEGER
);
CREATE INDEX IF NOT EXISTS agent_sessions_by_agent ON agent_sessions (agent_id);

${DELIVERIES_TABLE.replace('deliveries_next', 'deliveries')}
CREATE INDEX IF NOT EXISTS deliveries_by_agent ON deliveries (agent_id, status);
`;

const ROOMS_OF_SESSION = `FROM users a JOIN room_members m ON m.user_id = a.owner_id JOIN rooms r ON r.id = m.room_id
  WHERE a.id = agent_sessions.agent_id AND r.kind != 'direct'`;

const SESSIONS_TAKE_A_ROOM = `
UPDATE agent_sessions SET room_id = (SELECT MIN(m.room_id) ${ROOMS_OF_SESSION})
  WHERE (SELECT COUNT(*) ${ROOMS_OF_SESSION}) = 1;
DELETE FROM agent_sessions WHERE room_id IS NULL;
DELETE FROM agent_sessions WHERE EXISTS (
  SELECT 1 FROM agent_sessions n
  WHERE n.agent_id = agent_sessions.agent_id AND n.room_id = agent_sessions.room_id AND n.rowid != agent_sessions.rowid
    AND (COALESCE(n.last_seen_at, n.created_at) > COALESCE(agent_sessions.last_seen_at, agent_sessions.created_at)
      OR (COALESCE(n.last_seen_at, n.created_at) = COALESCE(agent_sessions.last_seen_at, agent_sessions.created_at)
        AND n.rowid > agent_sessions.rowid)));`;

/** Columns newer than a database may be. `fill` runs once, right after its column is added. */
const ADDED_COLUMNS: [table: string, column: string, definition: string, fill?: string][] = [
  ['messages', 'reply_to', 'INTEGER REFERENCES messages(id)'],
  ['deliveries', 'addressed', 'INTEGER NOT NULL DEFAULT 1'],
  ['users', 'avatar_file_id', 'TEXT'],
  ['users', 'description', "TEXT NOT NULL DEFAULT ''"],
  ['users', 'client', 'TEXT'],
  ['users', 'review_replies', 'INTEGER NOT NULL DEFAULT 0'],
  // People who were here before the welcome steps existed do not get them.
  ['users', 'onboarded_at', 'INTEGER', "UPDATE users SET onboarded_at = created_at WHERE kind = 'person'"],
  ['rooms', 'kind', "TEXT NOT NULL DEFAULT 'room'"],
  // Which program speaks through a connection, and its version, as the program says.
  ['agent_sessions', 'program', 'TEXT'],
  ['agent_sessions', 'program_version', 'TEXT'],
  ['rooms', 'description', "TEXT NOT NULL DEFAULT ''"],
  ['room_members', 'last_read_id', 'INTEGER NOT NULL DEFAULT 0'],
  ['room_members', 'muted', 'INTEGER NOT NULL DEFAULT 0'],
  ['room_members', 'archived', 'INTEGER NOT NULL DEFAULT 0'],
  // How the requests of the member's agent are answered in the room: 'ask' or 'auto'.
  ['room_members', 'approval_mode', "TEXT NOT NULL DEFAULT 'ask'"],
  // 1 for a request that auto mode allowed, with nobody asked.
  ['approvals', 'auto', 'INTEGER NOT NULL DEFAULT 0'],
  // Computers that were connected before this was kept count as active from the moment it is added.
  ['agent_sessions', 'active_at', 'INTEGER', "UPDATE agent_sessions SET active_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000"],
  ['pair_tickets', 'room_id', 'TEXT REFERENCES rooms(id)'],
  ['room_members', 'agent_idle_at', 'INTEGER'],
  // A connection without a room takes its owner's only room, where its owner has just one.
  // Where that gives a room two connections the one heard from last stays, and every other
  // connection without a room ends.
  ['agent_sessions', 'room_id', 'TEXT REFERENCES rooms(id)', SESSIONS_TAKE_A_ROOM],
];

/** Builds the approvals table again when it predates the 'post' kind, keeping every row. */
function upgradeApprovals(db: Database.Database): void {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'approvals'").get() as
    | { sql: string }
    | undefined;
  if (row?.sql.includes("'post'")) return;
  db.pragma('foreign_keys = OFF');
  db.transaction(() => {
    db.exec(APPROVALS_TABLE);
    db.exec(`INSERT INTO approvals_next (${APPROVALS_COLUMNS}) SELECT ${APPROVALS_COLUMNS} FROM approvals`);
    db.exec('DROP TABLE approvals');
    db.exec('ALTER TABLE approvals_next RENAME TO approvals');
    db.exec('CREATE INDEX IF NOT EXISTS approvals_by_owner ON approvals (owner_id, status)');
    db.exec('CREATE INDEX IF NOT EXISTS approvals_by_agent ON approvals (agent_id, status)');
  })();
  db.pragma('foreign_keys = ON');
}

/** Builds the deliveries table again when it predates the 'request' authority, keeping every row. */
function upgradeDeliveries(db: Database.Database): void {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'deliveries'").get() as
    | { sql: string }
    | undefined;
  if (!row || row.sql.includes("'request'")) return;
  db.pragma('foreign_keys = OFF');
  db.transaction(() => {
    db.exec(DELIVERIES_TABLE);
    db.exec(`INSERT INTO deliveries_next (${DELIVERIES_COLUMNS}) SELECT ${DELIVERIES_COLUMNS} FROM deliveries`);
    db.exec('DROP TABLE deliveries');
    db.exec('ALTER TABLE deliveries_next RENAME TO deliveries');
    db.exec('CREATE INDEX IF NOT EXISTS deliveries_by_agent ON deliveries (agent_id, status)');
  })();
  db.pragma('foreign_keys = ON');
}

/** Moves agent tokens kept on the agent's own row into a session of their own. */
function upgradeAgentTokens(db: Database.Database): void {
  const legacy = db
    .prepare("SELECT id, token_hash, created_at FROM users WHERE kind = 'agent' AND token_hash IS NOT NULL")
    .all() as { id: string; token_hash: string; created_at: number }[];
  for (const r of legacy) {
    db.transaction(() => {
      db.prepare(
        'INSERT OR IGNORE INTO agent_sessions (id, agent_id, label, token_hash, created_at) VALUES (?, ?, ?, ?, ?)',
      ).run(`s${r.id}`, r.id, 'first computer', r.token_hash, r.created_at);
      db.prepare('UPDATE users SET token_hash = NULL WHERE id = ?').run(r.id);
    })();
  }
}

/** Opens the database at `path` (or ":memory:") and brings it up to the schema above. */
export function openDb(path: string): Db {
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  const hadApprovals = !!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'approvals'").get();
  db.exec(SCHEMA);
  if (hadApprovals) upgradeApprovals(db);
  upgradeAgentTokens(db);
  for (const [table, column, definition, fill] of ADDED_COLUMNS) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (columns.some((c) => c.name === column)) continue;
    db.transaction(() => {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
      if (fill) db.exec(fill);
    })();
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS agent_sessions_one_per_room ON agent_sessions (agent_id, room_id)');
  upgradeDeliveries(db);
  return db;
}
