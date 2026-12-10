ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until timestamptz;
ALTER TABLE deadlines ADD COLUMN IF NOT EXISTS seed_key text UNIQUE;
CREATE TABLE IF NOT EXISTS schedule_overrides (
  student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  timetable_entry_id uuid NOT NULL REFERENCES timetable_entries(id) ON DELETE CASCADE,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 5),
  slot smallint NOT NULL CHECK (slot BETWEEN 0 AND 7),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(student_id,timetable_entry_id)
);
CREATE INDEX IF NOT EXISTS bookings_period_waitlist_idx ON free_period_bookings(period_id,waitlist_position,created_at);
CREATE UNIQUE INDEX IF NOT EXISTS free_periods_weekday_slot_key ON free_periods(weekday,slot);
CREATE UNIQUE INDEX IF NOT EXISTS timetable_entries_section_slot_key ON timetable_entries(section_id,weekday,slot);
CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON notifications(user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS deadlines_created_by_idx ON deadlines(created_by,due_at);
CREATE UNIQUE INDEX IF NOT EXISTS activities_name_start_idx ON activities(name,starts_at);
