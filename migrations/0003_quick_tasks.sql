-- One-off tasks for a single day with their own time slot. They may overlap anything.
CREATE TABLE quick_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,                      -- YYYY-MM-DD
  title TEXT NOT NULL,
  start_time TEXT NOT NULL,                -- HH:MM
  end_time TEXT NOT NULL,                  -- HH:MM (before start_time = runs past midnight)
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',  -- pending|done|partial|skipped
  notes TEXT NOT NULL DEFAULT '',
  minutes INTEGER NOT NULL DEFAULT 0,
  started INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_quick_user_date ON quick_tasks(user_id, date);
