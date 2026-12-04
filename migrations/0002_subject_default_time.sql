-- Default daily time slot of a subject. Topics without their own time use it.
ALTER TABLE subjects ADD COLUMN default_start TEXT;
ALTER TABLE subjects ADD COLUMN default_end TEXT;
