-- FlexiTime's initial two-course demo catalog is replaced by the requested
-- seven-course catalog. Preserve user accounts/profiles and unrelated campus
-- data; old course-specific deadlines, attendance, and swaps belong to the
-- removed subjects and are intentionally cleared.
DELETE FROM swap_requests;
DELETE FROM deadlines;
DELETE FROM attendance_records;
DELETE FROM student_enrollments;
DELETE FROM timetable_entries;
DELETE FROM sections;
DELETE FROM courses;

ALTER TABLE class_slot_offerings
  ADD COLUMN IF NOT EXISTS meeting_number smallint NOT NULL DEFAULT 1 CHECK (meeting_number BETWEEN 1 AND 12);
CREATE UNIQUE INDEX IF NOT EXISTS class_slot_one_default_meeting_idx
  ON class_slot_offerings(course_id,meeting_number) WHERE is_default=true AND active=true;

INSERT INTO courses(code,name,credits,is_lab) VALUES
  ('MATH','Maths',4,false),
  ('DSA','DSA',4,false),
  ('ADLD','ADLD',4,false),
  ('OS','OS',4,false),
  ('QUANTUM','Quantum',3,false),
  ('ELECTIVES','Electives',3,false),
  ('DTL','DTL',1,true);

INSERT INTO sections(course_id,name,capacity,enrolled)
SELECT id,'A',500,0 FROM courses;

CREATE TABLE IF NOT EXISTS student_slot_swap_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  meeting_number smallint NOT NULL CHECK (meeting_number BETWEEN 1 AND 12),
  from_offering_id uuid NOT NULL REFERENCES class_slot_offerings(id),
  to_offering_id uuid NOT NULL REFERENCES class_slot_offerings(id),
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','approved','rejected','cancelled')),
  decided_by uuid REFERENCES users(id),
  decision_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  CHECK (from_offering_id <> to_offering_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS student_slot_swap_pending_idx
  ON student_slot_swap_requests(student_id,from_offering_id) WHERE status='requested';
CREATE INDEX IF NOT EXISTS student_slot_swap_faculty_idx
  ON student_slot_swap_requests(course_id,status,created_at DESC);
