-- Accounts
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pass_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  settings TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sessions (
  token TEXT PRIMARY KEY,            -- SHA-256 (hex) of the cookie token; the raw token is never stored
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL        -- unix ms
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

-- A subject is a calendar column
CREATE TABLE subjects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#6366f1',
  position INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0
);

-- A topic is a segment of a subject's column spanning N study days
CREATE TABLE topics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  start_date TEXT NOT NULL,          -- YYYY-MM-DD
  days INTEGER NOT NULL,             -- number of study days
  skip_weekdays TEXT NOT NULL DEFAULT '', -- e.g. "0,6" (Sun,Sat)
  start_time TEXT,                   -- HH:MM
  end_time TEXT,                     -- HH:MM
  default_note TEXT NOT NULL DEFAULT '',
  extra_skips TEXT NOT NULL DEFAULT '', -- dates excluded by auto-shift, e.g. "2026-12-03,2026-12-04"
  end_date TEXT NOT NULL             -- cached last study day
);
CREATE INDEX idx_topics_subject ON topics(subject_id, start_date);
CREATE INDEX idx_topics_user ON topics(user_id, start_date);

-- One day of a topic
CREATE TABLE day_entries (
  topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending|done|partial|skipped
  goal TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  minutes INTEGER NOT NULL DEFAULT 0,
  started INTEGER NOT NULL DEFAULT 0,
  carry TEXT NOT NULL DEFAULT 'open',      -- open|done|dismissed (for leftover work)
  PRIMARY KEY (topic_id, date)
);

-- Deadlines (one-time) and recurring weekly items such as labs
CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  kind TEXT NOT NULL,                -- deadline|weekly
  date TEXT,                         -- deadline date
  weekday INTEGER,                   -- weekly: 0=Sun..6=Sat
  time TEXT,                         -- optional HH:MM
  prep_days INTEGER NOT NULL DEFAULT 1, -- show prep task N days before
  prep_note TEXT NOT NULL DEFAULT '',
  until_date TEXT                    -- weekly: optional end
);
CREATE INDEX idx_events_user ON events(user_id);

CREATE TABLE event_checks (
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  occurrence TEXT NOT NULL,          -- date of the event occurrence
  done INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (event_id, occurrence)
);

CREATE TABLE push_subs (
  endpoint TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_push_user ON push_subs(user_id);

-- Prevents the same notification being sent twice
CREATE TABLE sent_log (
  key TEXT PRIMARY KEY,
  at INTEGER NOT NULL                -- unix ms when logged (purged after 3 days)
);
CREATE INDEX idx_sent_log_at ON sent_log(at);
