import sys,json,tempfile,uuid,sqlite3,subprocess
from datetime import datetime,timedelta
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import atlas_store as a
g=json.load(open(Path(a.ROOT)/'assets/graph.json'))
chars=[n['c'] for n in g['nodes']]
def active(st):return {k:v for k,v in st['items'].items() if v['active']}
def rate(s,k,st,rating=3):
    card=st['cards'][k]
    t=max(a.now(),datetime.fromisoformat(card['due'].replace('Z','+00:00'))+timedelta(seconds=1))
    return s.review(k,rating,card['revision'],str(uuid.uuid4()),t)
with tempfile.TemporaryDirectory() as d:
    s=a.AtlasStore(Path(d)/'db.sqlite',chars)
    net=s.network_get('kanji')
    assert len(net['nodes'])==2538 and len(net['edges'])==5006 and sum(bool(n['meaning']) for n in net['nodes'])==2473
    w='w_'+uuid.uuid4().hex;s.create_network(dict(id=w,name='Test',icon='T'))
    ids=['n_'+uuid.uuid4().hex for _ in range(6)]
    for i,c in enumerate(ids):s.save_node(dict(networkId=w,node=dict(id=c,anchor=str(i),meaning='meaning '+str(i),p=[i*30,0,0])))
    for i,c in enumerate(ids[1:5]):s.save_relation(dict(networkId=w,relation=dict(id='r_'+uuid.uuid4().hex,source=ids[0],target=c,kind=['erzeugt','addiert','vereinigt','angewendet auf'][i],direction='directed' if i!=3 else 'undirected')))
    anchor=ids[0];s.set_meaning_only(dict(character=anchor,enabled=True))
    st=s.enroll(anchor);assert len(active(st))==1 and len(st['items'])==1 and st['meaningOnly'][anchor]
    meaning=next(iter(active(st)));st=rate(s,meaning,st);assert st['cards'][meaning]['streak']==1
    st=s.set_meaning_only(dict(character=anchor,enabled=False));assert len(active(st))==9 and st['cards'][meaning]['streak']==1
    st=s.capsule(dict(character=anchor,enabled=True));assert not st['groups'][anchor]['capsule'] and st['groups'][anchor]['total']==8
    for k,item in list(st['items'].items()):
        if item['kind']=='meaning':continue
        for _ in range(4):st=rate(s,k,st)
    assert st['groups'][anchor]['green']==8 and st['groups'][anchor]['capsule']
    assert {v['kind'] for v in active(st).values()}=={'capsule','meaning'}
    assert all(st['cards'][k]['streak']==4 for k,v in st['items'].items() if v['kind'] in {'expression','relation'})
    st=s.set_meaning_only(dict(character=anchor,enabled=True));assert set(active(st))=={meaning} and not st['groups'][anchor]['capsule']
    st=s.set_meaning_only(dict(character=anchor,enabled=False));assert st['groups'][anchor]['capsule']
    st=s.capsule(dict(character=anchor,enabled=False));assert len(active(st))==9
    st=s.enroll(ids[5]);assert len([v for v in active(st).values() if v['anchor']==ids[5]])==1
    # Another anchor can explicitly bypass green gate.
    st=s.enroll(ids[1]);st=s.capsule(dict(character=ids[1],enabled=True));assert not st['groups'][ids[1]]['capsule']
    st=s.mark_known(dict(character=ids[1],known=True));assert st['groups'][ids[1]]['capsule']
    backup=Path(d)/'copy.sqlite';s.backup(backup);s.restore(backup);assert s.state()['groups'][ids[1]]['capsule']
    with sqlite3.connect(s.path) as db:
        assert db.execute('pragma user_version').fetchone()[0]==6
        assert not db.execute("select 1 from sqlite_master where name in ('notes','assets')").fetchone()
    print('PASS: meaning-only, nine cards, real FSRS green gate, manual override, isolated meaning, roundtrip')
    if len(sys.argv)>1:
        old_db=Path(d)/'legacy.sqlite'
        oldcode="""import sys,json,uuid;from pathlib import Path
import atlas_store as a
g=json.load(open(Path(a.ROOT)/'assets/graph.json'))
s=a.AtlasStore(Path(sys.argv[1]),[n['c'] for n in g['nodes']])
st=s.enroll('木');k=st['due'][0];s.review(k,3,st['cards'][k]['revision'],str(uuid.uuid4()))
with s.connection(True) as db:
 db.execute("INSERT INTO notes(character,markdown,keyword,updated_at) VALUES (?,?,?,?)",('木','delete me','delete me',a.iso(a.now())))
print(k)
"""
        result=subprocess.check_output([sys.executable,'-c',oldcode,str(old_db)],cwd=sys.argv[1],text=True).strip()
        s.restore(old_db);st=s.state();assert st['cards'][result]['reviews']==1
        assert any(v['kind']=='meaning' and v['anchor']=='木' for v in st['items'].values())
        with sqlite3.connect(s.path) as db:assert not db.execute("select 1 from sqlite_master where name in ('notes','assets')").fetchone()
        print('PASS: real v1.1.0 backup migration, reviews preserved, notebook removed')
