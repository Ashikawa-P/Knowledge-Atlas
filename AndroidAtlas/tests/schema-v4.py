"""Exercise the additive v3 -> v4 migration and keyed merge against SQLite."""
import pathlib,sqlite3
schema=(pathlib.Path(__file__).parents[1]/'assets/schema.sql').read_text()
old=schema.replace(", network_key TEXT NOT NULL DEFAULT '', suggestion_count INTEGER NOT NULL DEFAULT 5",'').replace(", note_key TEXT NOT NULL DEFAULT ''",'').split('CREATE TABLE IF NOT EXISTS daily_suggestions')[0]+'PRAGMA user_version=3;'
db=sqlite3.connect(':memory:');db.execute('PRAGMA foreign_keys=ON');db.executescript(old)
db.execute("INSERT INTO networks VALUES ('w','Mathe','2026','∑')")
db.execute("INSERT INTO network_nodes VALUES ('a','w','A','A',0,0,0)")
db.execute("INSERT INTO notes VALUES ('a','Eigene Notiz','2026','')")
db.execute("INSERT INTO cards(character,fsrs,enrolled_at) VALUES ('a','unchanged','2026')")
db.execute("INSERT INTO known_notes VALUES ('a','2026')")
db.commit();db.executescript(schema)
for table,column,definition in [('networks','network_key',"TEXT NOT NULL DEFAULT ''"),('networks','suggestion_count','INTEGER NOT NULL DEFAULT 5'),('network_nodes','note_key',"TEXT NOT NULL DEFAULT ''")]:
    if column not in [r[1] for r in db.execute('PRAGMA table_info('+table+')')]:db.execute('ALTER TABLE '+table+' ADD COLUMN '+column+' '+definition)
db.execute("UPDATE networks SET network_key=id WHERE network_key=''")
db.execute("UPDATE network_nodes SET note_key=id WHERE note_key=''")
db.execute("CREATE UNIQUE INDEX networks_portable_key ON networks(network_key)")
db.execute("CREATE UNIQUE INDEX network_nodes_portable_key ON network_nodes(network_id,note_key)")
assert db.execute("PRAGMA user_version").fetchone()==(4,)
assert db.execute("SELECT network_key,suggestion_count FROM networks").fetchone()==('w',5)
assert db.execute("SELECT note_key FROM network_nodes").fetchone()==('a',)
db.execute("INSERT INTO network_nodes VALUES ('b','w','B','B',35,0,0,'portable-b')")
for _ in range(2):db.execute("INSERT OR IGNORE INTO network_edges VALUES ('b','a','part')")
assert db.execute("SELECT count(*) FROM network_edges").fetchone()==(1,)
assert db.execute("SELECT markdown FROM notes WHERE character='a'").fetchone()==('Eigene Notiz',)
assert db.execute("SELECT fsrs FROM cards WHERE character='a'").fetchone()==('unchanged',)
assert db.execute("SELECT marked_at FROM known_notes WHERE character='a'").fetchone()==('2026',)
try:db.execute("INSERT INTO network_nodes VALUES ('c','w','C','C',0,0,0,'portable-b')")
except sqlite3.IntegrityError:pass
else:raise AssertionError('duplicate note key accepted')
db.execute("UPDATE networks SET suggestion_count=10 WHERE id='w'")
db.execute("INSERT INTO daily_suggestions VALUES ('w','2026-12-15','[\"b\"]')")
assert db.execute("SELECT suggestion_count FROM networks WHERE id='w'").fetchone()==(10,)
assert db.execute('PRAGMA foreign_key_check').fetchall()==[]
print('SQLite v3→v4 migration, keys, uniqueness, additions, preserved FSRS/notes/known state and suggestions passed.')
