ALTER TABLE rooms ADD COLUMN mode TEXT NOT NULL DEFAULT 'numbers';
--> statement-breakpoint
ALTER TABLE rooms ADD COLUMN blue_flag_carrier TEXT;
--> statement-breakpoint
ALTER TABLE rooms ADD COLUMN red_flag_carrier TEXT;
--> statement-breakpoint
ALTER TABLE rooms ADD COLUMN blue_flag_x REAL;
--> statement-breakpoint
ALTER TABLE rooms ADD COLUMN blue_flag_z REAL;
--> statement-breakpoint
ALTER TABLE rooms ADD COLUMN red_flag_x REAL;
--> statement-breakpoint
ALTER TABLE rooms ADD COLUMN red_flag_z REAL;
--> statement-breakpoint
ALTER TABLE rooms ADD COLUMN blue_flag_dropped_at INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE rooms ADD COLUMN red_flag_dropped_at INTEGER NOT NULL DEFAULT 0;
