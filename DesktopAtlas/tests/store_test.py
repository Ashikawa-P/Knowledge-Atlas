import sys,pathlib,tempfile,sqlite3,json,uuid
from datetime import datetime,timezone
root=pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root))
from atlas_store import AtlasStore, Invalid, Conflict
with tempfile.TemporaryDirectory() as d:
 d=pathlib.Path(d);s=AtlasStore(d/'data/kanji_atlas.sqlite3',['木','林'])
 w='w_'+'1'*32;n='n_'+'2'*32
 s.create_network(dict(id=w,name='Test',icon='∑',suggestionCount=7))
 s.save_node(dict(networkId=w,node=dict(id=n,anchor='A',summary='A',p=[0,0,0]),dependencies=[]))
 s.enroll(n);s.mark_known(dict(character=n,known=True));s.put_note(dict(character=n,markdown='Note',keyword='A',updatedAt='2026-12-15T00:00:00Z'))
 assert s.state()['known'][n] and s.state()['due']==[]
 assert s.network_get(w)['networkKey']==w
 s.backup(d/'backup.sqlite3')
 # Both platforms consume exactly this schema including daily suggestions.
 with sqlite3.connect(d/'backup.sqlite3') as db:
  assert db.execute('PRAGMA user_version').fetchone()==(4,)
  assert db.execute('PRAGMA integrity_check').fetchone()==('ok',)
  assert db.execute("SELECT network_key,suggestion_count FROM networks").fetchone()==(w,7)
  assert db.execute("SELECT note_key FROM network_nodes").fetchone()==(n,)
 s.delete_network(dict(id=w));s.restore(d/'backup.sqlite3')
 assert s.note_get(n)['note']['markdown']=='Note'
 assert s.state()['known'][n]
 assert s.network_get(w)['suggestionCount']==7
 # Upgrade old schema as Android uses it; no writes to the original source.
 old=(root/'assets/schema.sql').read_text(encoding='utf-8').replace(", network_key TEXT NOT NULL DEFAULT '', suggestion_count INTEGER NOT NULL DEFAULT 5",'').replace(", note_key TEXT NOT NULL DEFAULT ''",'').split('CREATE TABLE IF NOT EXISTS daily_suggestions')[0]+'PRAGMA user_version=3;'
 oldfile=d/'v3.sqlite3'
 with sqlite3.connect(oldfile) as db:
  db.executescript(old)
  db.execute("INSERT INTO meta VALUES ('scheduler',?)",((root/'assets/scheduler.json').read_text(encoding='utf-8'),))
  db.execute("INSERT INTO meta VALUES ('fsrs_version','6.3.0')")
  db.execute("INSERT INTO networks VALUES (?,?,?,?)",(w,'Alt','2026','◇'))
  db.execute("INSERT INTO network_nodes VALUES (?,?,?,?,?,?,?)",(n,w,'A','A',0,0,0))
  db.execute("INSERT INTO notes VALUES (?,?,?,?)",(n,'Alte Notiz','2026-12-15T00:00:00Z',''))
 s.restore(oldfile)
 assert s.network_get(w)['networkKey']==w and s.network_get(w)['nodes'][0]['key']==n
 assert s.note_get(n)['note']['markdown']=='Alte Notiz'
 assert s.network_get(w)['suggestionCount']==5
 print('Desktop SQLite backup/restore, Android schema 3→4 migration, keys, known and learning state passed.')
