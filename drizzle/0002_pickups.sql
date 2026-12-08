CREATE TABLE room_pickups (
  room_code TEXT NOT NULL,
  item_id TEXT NOT NULL,
  type TEXT NOT NULL,
  x REAL NOT NULL,
  z REAL NOT NULL,
  available_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (room_code, item_id),
  FOREIGN KEY (room_code) REFERENCES rooms(code)
);
