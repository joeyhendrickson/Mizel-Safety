-- Table for tracking AI-created courses (used when file storage unavailable, e.g. Vercel).
-- Synced with create route when VERCEL=1.
--
-- Run this in Supabase Dashboard → SQL Editor, then run the migration.
CREATE TABLE IF NOT EXISTS created_courses (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'draft',
  permalink TEXT,
  statistics JSONB
);

-- Index for "recent first" dashboard listing
CREATE INDEX IF NOT EXISTS idx_created_courses_created_at ON created_courses (created_at DESC);
