CREATE TABLE rooms (
  code TEXT PRIMARY KEY NOT NULL,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  blue_score INTEGER NOT NULL DEFAULT 0,
  red_score INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE players (
  id TEXT PRIMARY KEY NOT NULL,
  room_code TEXT NOT NULL,
  token TEXT NOT NULL,
  name TEXT NOT NULL,
  team TEXT NOT NULL,
  x REAL NOT NULL,
  z REAL NOT NULL,
  rot REAL NOT NULL,
  number INTEGER NOT NULL,
  alive INTEGER NOT NULL DEFAULT 1,
  dead_at INTEGER NOT NULL DEFAULT 0,
  last_seen INTEGER NOT NULL,
  FOREIGN KEY (room_code) REFERENCES rooms(code)
);
--> statement-breakpoint
CREATE INDEX players_room_seen_idx ON players(room_code, last_seen);
