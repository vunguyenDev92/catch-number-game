ALTER TABLE rooms ADD COLUMN host_id TEXT;
--> statement-breakpoint
ALTER TABLE players ADD COLUMN ready INTEGER NOT NULL DEFAULT 0;
