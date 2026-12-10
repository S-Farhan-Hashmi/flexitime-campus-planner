ALTER TABLE courses ADD COLUMN IF NOT EXISTS credits smallint NOT NULL DEFAULT 3 CHECK (credits BETWEEN 1 AND 12);
UPDATE courses SET credits=4 WHERE code='CS401' AND credits=3;

CREATE TABLE IF NOT EXISTS class_slot_offerings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  faculty_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 5),
  slot smallint NOT NULL CHECK (slot BETWEEN 0 AND 7),
  span smallint NOT NULL DEFAULT 1 CHECK (span BETWEEN 1 AND 4),
  capacity integer NOT NULL CHECK (capacity BETWEEN 1 AND 500),
  room text NOT NULL DEFAULT 'TBA',
  is_default boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(course_id,weekday,slot)
);
CREATE INDEX IF NOT EXISTS class_slot_offerings_faculty_idx ON class_slot_offerings(faculty_id,weekday,slot) WHERE active=true;

INSERT INTO class_slot_offerings(course_id,faculty_id,weekday,slot,span,capacity,room,is_default)
SELECT DISTINCT ON (t.course_id,t.weekday,t.slot) t.course_id,c.faculty_id,t.weekday,t.slot,t.span,s.capacity,t.room,true
FROM timetable_entries t
JOIN courses c ON c.id=t.course_id
JOIN sections s ON s.id=t.section_id
WHERE c.faculty_id IS NOT NULL
ORDER BY t.course_id,t.weekday,t.slot,s.capacity DESC
ON CONFLICT(course_id,weekday,slot) DO NOTHING;

CREATE TABLE IF NOT EXISTS student_schedule_choices (
  student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  offering_id uuid NOT NULL REFERENCES class_slot_offerings(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(student_id,offering_id)
);
CREATE INDEX IF NOT EXISTS student_schedule_choices_course_idx ON student_schedule_choices(student_id,course_id);

INSERT INTO student_schedule_choices(student_id,course_id,offering_id)
SELECT e.student_id,e.course_id,o.id
FROM student_enrollments e
JOIN timetable_entries t ON t.course_id=e.course_id AND t.section_id=e.section_id
LEFT JOIN schedule_overrides so ON so.student_id=e.student_id AND so.timetable_entry_id=t.id
JOIN class_slot_offerings o ON o.course_id=e.course_id AND o.weekday=COALESCE(so.weekday,t.weekday) AND o.slot=COALESCE(so.slot,t.slot)
ON CONFLICT(student_id,offering_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS weekly_course_attendance (
  student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  week_start date NOT NULL,
  attended_classes smallint NOT NULL DEFAULT 0 CHECK (attended_classes >= 0),
  updated_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(student_id,course_id,week_start)
);
