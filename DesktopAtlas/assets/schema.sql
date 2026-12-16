
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS cards (
 character TEXT PRIMARY KEY, fsrs TEXT NOT NULL, streak INTEGER NOT NULL DEFAULT 0,
 reviews INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 0,
 suspended INTEGER NOT NULL DEFAULT 0, enrolled_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reviews (
 id TEXT PRIMARY KEY, character TEXT NOT NULL REFERENCES cards(character),
 revision INTEGER NOT NULL, rating INTEGER NOT NULL, reviewed_at TEXT NOT NULL,
 before_state TEXT NOT NULL, after_state TEXT NOT NULL, review_log TEXT NOT NULL,
 UNIQUE(character,revision)
);
CREATE TABLE IF NOT EXISTS legacy_assessments (
 character TEXT PRIMARY KEY, level TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS legacy_events (id TEXT PRIMARY KEY, event TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS legacy_queue (character TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS networks (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL, icon TEXT NOT NULL DEFAULT '◇', network_key TEXT NOT NULL DEFAULT '', suggestion_count INTEGER NOT NULL DEFAULT 5
);
CREATE TABLE IF NOT EXISTS network_nodes (
 id TEXT PRIMARY KEY, network_id TEXT NOT NULL REFERENCES networks(id) ON DELETE CASCADE,
 anchor TEXT NOT NULL, summary TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL, z REAL NOT NULL, note_key TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS network_nodes_network ON network_nodes(network_id);
CREATE TABLE IF NOT EXISTS network_edges (
 source TEXT NOT NULL REFERENCES network_nodes(id) ON DELETE CASCADE,
 target TEXT NOT NULL REFERENCES network_nodes(id) ON DELETE CASCADE, kind TEXT NOT NULL,
 PRIMARY KEY(source,target,kind), CHECK(source<>target), CHECK(kind IN ('part','prerequisite'))
);
CREATE TABLE IF NOT EXISTS known_notes (
 character TEXT PRIMARY KEY, marked_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS daily_suggestions (
 network_id TEXT PRIMARY KEY, day TEXT NOT NULL, items TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS relations (
 id TEXT PRIMARY KEY, source TEXT NOT NULL REFERENCES network_nodes(id) ON DELETE CASCADE,
 target TEXT NOT NULL REFERENCES network_nodes(id) ON DELETE CASCADE,
 kind TEXT NOT NULL, direction TEXT NOT NULL CHECK(direction IN ('directed','undirected')),
 UNIQUE(source,target,kind,direction), CHECK(source<>target)
);
CREATE INDEX IF NOT EXISTS relations_source ON relations(source);
CREATE INDEX IF NOT EXISTS relations_target ON relations(target);
CREATE TABLE IF NOT EXISTS learning_groups (
 anchor TEXT PRIMARY KEY REFERENCES network_nodes(id) ON DELETE CASCADE,
 paused INTEGER NOT NULL DEFAULT 0, capsule INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS capsule_preferences (
 anchor TEXT PRIMARY KEY REFERENCES network_nodes(id) ON DELETE CASCADE, enabled INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS meaning_only_preferences (
 anchor TEXT PRIMARY KEY REFERENCES network_nodes(id) ON DELETE CASCADE, enabled INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS study_items (
 id TEXT PRIMARY KEY, anchor TEXT NOT NULL REFERENCES network_nodes(id) ON DELETE CASCADE,
 answer TEXT REFERENCES network_nodes(id) ON DELETE CASCADE,
 relation_id TEXT REFERENCES relations(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('expression','relation','capsule','meaning'))
);
CREATE INDEX IF NOT EXISTS study_items_anchor ON study_items(anchor);
PRAGMA user_version=6;
