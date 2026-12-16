import sys,json,tempfile,uuid
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import atlas_store as a
g=json.load(open(Path(a.ROOT)/'assets/graph.json'))
with tempfile.TemporaryDirectory() as d:
 s=a.AtlasStore(Path(d)/'db.sqlite',[n['c'] for n in g['nodes']])
 net=s.network_get('kanji');print('kanji',len(net['nodes']),len(net['edges']));assert len(net['nodes'])==2538 and len(net['edges'])==5006
 assert len([r for r in net['edges'] if r['direction']=='undirected'])==37
 w='w_'+uuid.uuid4().hex; s.create_network(dict(id=w,name='Test',icon='T'))
 ids=['n_'+uuid.uuid4().hex for _ in range(5)]
 for i,c in enumerate(ids):s.save_node(dict(networkId=w,node=dict(id=c,anchor=str(i),p=[i*30,0,0])))
 for i,c in enumerate(ids[1:]):s.save_relation(dict(networkId=w,relation=dict(id='r_'+uuid.uuid4().hex,source=ids[0],target=c,kind=['erzeugt','addiert','vereinigt','angewendet auf'][i],direction='directed' if i!=3 else 'undirected')))
 state=s.enroll(ids[0]);print('due/items',len(state['due']),len(state['items']),state['groups'])
 assert len(state['due'])==8
 x=next(k for k,v in state['items'].items() if v['kind']=='expression');state=s.review(x,3,state['cards'][x]['revision'],str(uuid.uuid4()));assert state['cards'][x]['streak']==1
 state=s.capsule(dict(character=ids[0],enabled=True));print('capsule',len(state['due']),len(state['items']));assert len(state['due'])==1
 state=s.capsule(dict(character=ids[0],enabled=False));assert len(state['items'])==8 and state['cards'][x]['streak']==1
 state=s.mark_known(dict(character=ids[0],known=True));assert not state['due']
 s.mark_known(dict(character=ids[0],known=False))
 s.suspend(ids[0],True);assert not s.state()['due']
 s.enroll(ids[0]);assert s.state()['due']
 backup=Path(d)/'copy.sqlite';s.backup(backup);s.restore(backup);assert len(s.state()['items'])==8
 print('PASS')
