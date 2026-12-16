"""Run with path to the v1.0 DesktopAtlas folder (SQLite schema 4)."""
import sys,tempfile,subprocess,json,uuid,sqlite3
from pathlib import Path
src=Path(sys.argv[1]).resolve(); sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import atlas_store as a
g=json.load(open(a.ROOT/'assets/graph.json'))
with tempfile.TemporaryDirectory() as d:
 p=Path(d)/'old.db'
 subprocess.run([sys.executable,'-c',"""import atlas_store as a,json,uuid,sys
from pathlib import Path
g=json.load(open('assets/graph.json'));s=a.AtlasStore(Path(sys.argv[1]),[n['c'] for n in g['nodes']])
w='w_'+'1'*32;c='n_'+'2'*32;other='n_'+'3'*32
s.create_network(dict(id=w,name='Legacy',icon='L'))
s.save_node(dict(networkId=w,node=dict(id=other,anchor='Altziel',summary='Erklärung',p=[0,0,0]),dependencies=[]))
s.save_node(dict(networkId=w,node=dict(id=c,anchor='Altanker',summary='Erklärung',p=[32,0,0]),dependencies=[dict(target=other,kind='part')]))
state=s.enroll(c);s.review(c,3,state['cards'][c]['revision'],str(uuid.uuid4()))
s.put_note(dict(character=c,markdown='Meine alte Notiz',keyword='',updatedAt=a.iso(a.now())))
s.mark_known(dict(character=other,known=True))
s.enroll('木')
""",str(p)],cwd=src,check=True)
 s=a.AtlasStore(p,[n['c'] for n in g['nodes']])
 assert len(s.network_get('kanji')['edges'])==5006
 w='w_'+'1'*32;c='n_'+'2'*32;net=s.network_get(w)
 assert net['edges'][0]['kind']=='besteht aus' and net['edges'][0]['direction']=='directed'
 state=s.state();assert state['cards'][c]['reviews']==1 and state['groups'][c] and state['groups']['木']
 assert len([x for x in state['items'].values() if x['anchor']==c])==2
 assert 'Meine alte Notiz' in s.note_get(c)['note']['markdown'] and 'Erklärung' in s.note_get(c)['note']['markdown']
 assert 'n_'+'3'*32 in state['known']
 with sqlite3.connect(p) as db:assert db.execute('pragma user_version').fetchone()[0]==5
 print('Migration v4 → v5 PASS')
