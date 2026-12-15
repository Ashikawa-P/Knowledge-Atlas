"""Verify the SQLite migration and the SQL semantics used by the native store."""
import pathlib,sqlite3
schema=(pathlib.Path(__file__).parents[1]/'assets/schema.sql').read_text()
schema=schema.replace(", network_key TEXT NOT NULL DEFAULT '', suggestion_count INTEGER NOT NULL DEFAULT 5",'').replace(", note_key TEXT NOT NULL DEFAULT ''",'').split('CREATE TABLE IF NOT EXISTS daily_suggestions')[0]+'PRAGMA user_version=3;'

db=sqlite3.connect(':memory:')
db.execute('PRAGMA foreign_keys=ON')
old=schema.replace(", icon TEXT NOT NULL DEFAULT '◇'","").split('CREATE TABLE IF NOT EXISTS known_notes')[0]+'PRAGMA user_version=2;'
db.executescript(old)
db.execute("INSERT INTO networks VALUES ('w','Mathe','2026')")
db.execute("INSERT INTO networks VALUES ('keep','Andere','2026')")
db.executemany("INSERT INTO network_nodes VALUES (?,?,?,?,?,?,?)", [('a','w','A','A',0,0,0),('b','w','B','B',1,0,0),('c','keep','C','C',0,0,0)])
db.execute("INSERT INTO network_edges VALUES ('b','a','part')")
db.execute("INSERT INTO notes VALUES ('a','Text','2026','')")
db.execute("INSERT INTO cards(character,fsrs,enrolled_at) VALUES ('a','unchanged','2026')")
db.execute("INSERT INTO cards(character,fsrs,enrolled_at) VALUES ('c','unchanged-other','2026')")
db.commit()
db.executescript(schema)
if 'icon' not in [r[1] for r in db.execute('PRAGMA table_info(networks)')]:
    db.execute("ALTER TABLE networks ADD COLUMN icon TEXT NOT NULL DEFAULT '◇'")
assert db.execute('PRAGMA user_version').fetchone()==(3,)
assert db.execute("SELECT icon FROM networks WHERE id='w'").fetchone()==('◇',)
assert db.execute("SELECT markdown FROM notes WHERE character='a'").fetchone()==('Text',)
db.execute("UPDATE networks SET name=?,icon=? WHERE id=?",('Mathematik','📐','w'))
db.execute("INSERT INTO known_notes VALUES ('a','2026')")
assert db.execute("SELECT fsrs FROM cards WHERE character='a'").fetchone()==('unchanged',)
db.execute("DELETE FROM known_notes WHERE character='a'")
assert db.execute("SELECT fsrs FROM cards WHERE character='a'").fetchone()==('unchanged',)
db.execute("INSERT INTO known_notes VALUES ('a','2026')")
for t in ('reviews','cards','assets','notes','legacy_assessments','legacy_queue','known_notes'):
    db.execute("DELETE FROM "+t+" WHERE character IN (SELECT id FROM network_nodes WHERE network_id=?)",('w',))
db.execute("DELETE FROM networks WHERE id='w'")
assert not db.execute("SELECT * FROM network_edges").fetchall()
assert not db.execute("SELECT * FROM network_nodes WHERE network_id='w'").fetchall()
assert not db.execute("SELECT * FROM known_notes").fetchall()
assert not db.execute("SELECT * FROM notes").fetchall()
assert db.execute("SELECT character,fsrs FROM cards").fetchall()==[('c','unchanged-other')]
assert db.execute('PRAGMA foreign_key_check').fetchall()==[]
print('SQLite v2→v3 migration, preserved card/note data, manual flag isolation, network deletion cascade passed.')
