"""Browser mock of native bridge. Uses actual SQLite graph schema and upstream Python FSRS.
   Not a production desktop v0.6 backend and not a substitute for an Android device test."""
import sys,pathlib,tempfile,json,base64,sqlite3,datetime
root=pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'reference'))
import server
server.DIST=root/'assets'
from atlas_store import AtlasStore, Invalid, now, iso, Card
class MockStore(AtlasStore):
    def enroll(self,c,at=None):
        if len(c)==1:return super().enroll(c,at)
        c=self.char(c);at=at or now()
        with self.connection(True) as db:
            row=db.execute("SELECT suspended FROM cards WHERE character=?",(c,)).fetchone()
            if row is None:
                card=Card(card_id=int(c[2:10],16)&0x7fffffff,due=at)
                db.execute("INSERT INTO cards(character,fsrs,enrolled_at) VALUES (?,?,?)",(c,card.to_json(),iso(at)))
            elif row[0]:db.execute("UPDATE cards SET suspended=0,revision=revision+1 WHERE character=?",(c,))
        return self.state(at)
    def state(self,at=None):
        data=super().state(at)
        with self.connection() as db:data['known']={r[0]:r[1] for r in db.execute("SELECT character,marked_at FROM known_notes")}
        data['due']=[c for c in data['due'] if c not in data['known']]
        return data
    def mark_known(self,p):
        c=self.char(p['character'])
        with self.connection(True) as db:
            if p['known']:db.execute("INSERT OR IGNORE INTO known_notes VALUES (?,?)",(c,iso(now())))
            else:db.execute("DELETE FROM known_notes WHERE character=?",(c,))
        return self.state()
    def network_get(self,id):
        with self.connection() as db:
            row=db.execute("SELECT name,icon,network_key,suggestion_count FROM networks WHERE id=?",(id,)).fetchone()
            if not row:raise Invalid("Netz nicht gefunden.")
            nodes=[dict(id=r['id'],anchor=r['anchor'],summary=r['summary'],key=r['note_key'],p=[r['x'],r['y'],r['z']]) for r in db.execute("SELECT * FROM network_nodes WHERE network_id=? ORDER BY rowid",(id,))]
            edges=[dict(r) for r in db.execute("SELECT e.source,e.target,e.kind FROM network_edges e JOIN network_nodes n ON e.source=n.id WHERE n.network_id=?",(id,))]
            return dict(id=id,name=row[0],icon=row[1],networkKey=row[2],suggestionCount=row[3],nodes=nodes,edges=edges)
    def net_api(self,path,p=None,id=None):
        if path=="/api/networks":
            with self.connection() as db:
                row=db.execute("SELECT value FROM meta WHERE key='kanji_icon'").fetchone()
                count=db.execute("SELECT value FROM meta WHERE key='kanji_suggestion_count'").fetchone()
                return dict(kanjiIcon=row[0] if row else '字',kanjiSuggestionCount=int(count[0]) if count else 5,networks=[dict(r) for r in db.execute("SELECT w.id,w.name,w.icon,w.network_key AS networkKey,w.suggestion_count AS suggestionCount,count(n.id) AS count FROM networks w LEFT JOIN network_nodes n ON n.network_id=w.id GROUP BY w.id,w.name")])
        if path=="/api/network":return self.network_get(id)
        if path=="/api/network/key":
            with self.connection() as db:row=db.execute("SELECT id FROM networks WHERE network_key=?",(id,)).fetchone()
            return dict(network=self.network_get(row[0]) if row else None)
        if path=="/api/suggestions":
            id=p['id'];day=datetime.date.today().isoformat()
            with self.connection(True) as db:
                if id=='kanji':
                    r=db.execute("SELECT value FROM meta WHERE key='kanji_suggestion_count'").fetchone();count=int(r[0]) if r else 5
                    members={c for c in self.characters if not c.startswith('n_')}
                else:
                    count=db.execute("SELECT suggestion_count FROM networks WHERE id=?",(id,)).fetchone()[0]
                    members={r[0] for r in db.execute("SELECT id FROM network_nodes WHERE network_id=?",(id,))}
                r=db.execute("SELECT items FROM daily_suggestions WHERE network_id=? AND day=?",(id,day)).fetchone()
                items=[c for c in json.loads(r[0]) if c in members][:count] if r else []
                enrolled={r[0] for r in db.execute("SELECT character FROM cards UNION SELECT character FROM known_notes")}
                for c in p['candidates']:
                    if len(items)>=count:break
                    if c in members and c not in enrolled and c not in items:items.append(c)
                db.execute("INSERT OR REPLACE INTO daily_suggestions VALUES (?,?,?)",(id,day,json.dumps(items)))
                return dict(id=id,count=count,day=day,items=items)
        new=[]
        with self.connection(True) as db:
            if path in ("/api/networks/create","/api/networks/import"):
                id=p['id'];merge=p.get('merge',False)
                if not merge:db.execute("INSERT INTO networks(id,name,created_at,icon,network_key,suggestion_count) VALUES (?,?,?,?,?,?)",(id,p['name'],iso(now()),p.get('icon','◇'),p.get('networkKey',id),p.get('suggestionCount',5)))
                elif not db.execute("SELECT 1 FROM networks WHERE id=? AND network_key=?",(id,p['networkKey'])).fetchone():raise Invalid('Unknown network')
                if path.endswith('/import'):
                    for n in p['nodes']:
                        db.execute("INSERT INTO network_nodes VALUES (?,?,?,?,?,?,?,?)",(n['id'],id,n['anchor'],n['summary'],*n['p'],n.get('key',n['id'])));new.append(n['id'])
                    for e in p['edges']:
                        db.execute("INSERT OR IGNORE INTO network_edges VALUES (?,?,?)",(e['source'],e['target'],e['kind']))
                    for n in p['notes']:
                        if n['character'] not in new:raise Invalid('Invalid note')
                        db.execute("INSERT INTO notes VALUES (?,?,?,?)",(n['character'],n['markdown'],n['updatedAt'],n['keyword']))
                    for a in p['assets']:
                        if a['character'] not in new:raise Invalid('Invalid asset')
                        db.execute("INSERT INTO assets VALUES (?,?,?,?)",(a['character'],a['name'],a['type'],base64.b64decode(a['base64'])))
            elif path=="/api/networks/edit":
                id=p['id']
                if id=='kanji':
                    r=db.execute("SELECT value FROM meta WHERE key='kanji_suggestion_count'").fetchone();old=int(r[0]) if r else 5
                    count=p.get('suggestionCount',old)
                    db.execute("INSERT OR REPLACE INTO meta VALUES (?,?)",('kanji_icon',p['icon']))
                    db.execute("INSERT OR REPLACE INTO meta VALUES (?,?)",('kanji_suggestion_count',str(count)))
                    if count!=old:db.execute("DELETE FROM daily_suggestions WHERE network_id=?",(id,))
                    return dict(id=id,name='Kanji',icon=p['icon'],suggestionCount=count)
                old=db.execute("SELECT suggestion_count FROM networks WHERE id=?",(id,)).fetchone()[0];count=p.get('suggestionCount',old)
                db.execute("UPDATE networks SET name=?,icon=?,suggestion_count=? WHERE id=?",(p['name'],p['icon'],count,id))
                if count!=old:db.execute("DELETE FROM daily_suggestions WHERE network_id=?",(id,))
            elif path=="/api/networks/delete":
                id=p['id']
                if id=='kanji':raise Invalid('Built-in graph')
                removed=[r[0] for r in db.execute("SELECT id FROM network_nodes WHERE network_id=?",(id,))]
                for table in ['reviews','cards','notes','assets','legacy_assessments','legacy_queue','known_notes']:
                    db.execute("DELETE FROM "+table+" WHERE character IN (SELECT id FROM network_nodes WHERE network_id=?)",(id,))
                db.execute("DELETE FROM daily_suggestions WHERE network_id=?",(id,))
                db.execute("DELETE FROM networks WHERE id=?",(id,))
                self.characters.difference_update(removed)
                return dict(ok=True)
            elif path=="/api/network/node":
                id=p['networkId'];n=p['node']
                db.execute("INSERT INTO network_nodes VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET anchor=excluded.anchor,summary=excluded.summary,x=excluded.x,y=excluded.y,z=excluded.z",(n['id'],id,n['anchor'],n['summary'],*n['p'],n.get('key',n['id'])));new.append(n['id'])
                db.execute("DELETE FROM network_edges WHERE source=?",(n['id'],))
                for e in p['dependencies']:
                    if not db.execute("SELECT 1 FROM network_nodes WHERE id=? AND network_id=?",(e['target'],id)).fetchone():raise Invalid('Invalid target')
                    db.execute("INSERT INTO network_edges VALUES (?,?,?)",(n['id'],e['target'],e['kind']))
            elif path=="/api/network/delete-node":
                id=p['networkId'];c=p['id']
                for table in ['reviews','cards','notes','assets','legacy_assessments','legacy_queue','known_notes']:db.execute("DELETE FROM "+table+" WHERE character=?",(c,))
                db.execute("DELETE FROM network_nodes WHERE id=? AND network_id=?",(c,id));self.characters.discard(c)
            else:raise Invalid("Unknown network API")
        self.characters.update(new)
        return self.network_get(id)
class Handler(server.AtlasHandler):
    def api(self,write=False):
        path,q=self.params()
        if path=="/api/known" and write:
            try:return self.json(self.server.store.mark_known(self.payload()))
            except (Invalid,sqlite3.Error,ValueError,TypeError,KeyError) as e:return self.json({"error":str(e)},400)
        if path in ("/api/networks","/api/network","/api/networks/create","/api/network/node","/api/network/delete-node","/api/networks/import","/api/networks/edit","/api/networks/delete","/api/network/key","/api/suggestions"):
            try:return self.json(self.server.store.net_api(path,self.payload() if write else None,q("key") if path=="/api/network/key" else q("id")))
            except (Invalid,sqlite3.Error,ValueError,TypeError,KeyError) as e:return self.json({"error":str(e)},400)
        return super().api(write)
server.AtlasHandler=Handler
with tempfile.TemporaryDirectory() as d:
    graph=json.loads((root/'assets/graph.json').read_text())
    store=MockStore(pathlib.Path(d)/'kanji_atlas.sqlite3',[n['c'] for n in graph['nodes']])
    with store.connection(True) as db:
        db.executescript((root/'assets/schema.sql').read_text())
        db.execute("CREATE UNIQUE INDEX IF NOT EXISTS networks_portable_key ON networks(network_key)")
        db.execute("CREATE UNIQUE INDEX IF NOT EXISTS network_nodes_portable_key ON network_nodes(network_id,note_key)")
    srv=server.AtlasServer(('127.0.0.1',18765),store,allowed_hosts=['127.0.0.1'])
    srv.serve_forever()
