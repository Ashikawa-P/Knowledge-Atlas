"""Portable data store and official FSRS scheduler for Kanji Atlas."""
from __future__ import annotations
import base64
import binascii
import json
import re
import sqlite3
import sys
import uuid
from contextlib import contextmanager, closing
from datetime import datetime, timezone, date
from math import isfinite
import os
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path[:0] = [str(p) for p in sorted((ROOT / "vendor/python").glob("*.whl"))]
from fsrs import Card, Rating, Scheduler  # pinned upstream wheels shipped with release

FSRS_VERSION = "6.3.0"
MAX_IMAGE = 12 * 1024 * 1024
MAX_NOTE = 200_000
MAX_NOTE_ASSETS = 100 * 1024 * 1024
MIMES = {"image/png":"png", "image/jpeg":"jpg", "image/webp":"webp", "image/gif":"gif",
         "image/avif":"avif", "image/bmp":"bmp"}
LEVELS = ("unrated","failed","cued","effortful","recalled","reliable","durable")
SCHEMA = (ROOT / "assets/schema.sql").read_text(encoding="utf-8")
MAX_NODES, MAX_EDGES, MAX_NETWORKS = 2000, 20000, 100

class Invalid(ValueError): pass
class Conflict(Invalid): pass

def now():
    return datetime.now(timezone.utc)

def iso(t):
    return t.astimezone(timezone.utc).isoformat(timespec="microseconds").replace("+00:00","Z")

def timestamp(value):
    if not isinstance(value,str): raise Invalid("Ungültiger Zeitstempel.")
    try:
        d = datetime.fromisoformat(value.replace("Z","+00:00"))
        if d.tzinfo is None: raise ValueError()
        return iso(d)
    except (ValueError,OverflowError) as exc:
        raise Invalid("Ungültiger Zeitstempel.") from exc

def dump(v):
    return json.dumps(v, ensure_ascii=False, separators=(",",":"), allow_nan=False)

def load(s):
    return json.loads(s)

def stage(reviews, streak):
    # Visual categories, not the scheduler: successful consecutive actual reviews.
    if reviews == 0: return "unrated"
    if streak == 0: return "failed"
    return LEVELS[min(streak+1, 6)]

def note_dict(row):
    return None if row is None else {
        "character": row["character"], "markdown": row["markdown"],
        "updatedAt": row["updated_at"], "keyword": row["keyword"]
    }

def image_valid(data,mime):
    if mime == "image/png": return data.startswith(b"\x89PNG\r\n\x1a\n")
    if mime == "image/jpeg": return data.startswith(b"\xff\xd8\xff")
    if mime == "image/gif": return data[:6] in (b"GIF87a",b"GIF89a")
    if mime == "image/webp": return data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    if mime == "image/avif": return data[4:8] == b"ftyp" and any(x in data[8:64] for x in (b"avif",b"avis"))
    if mime == "image/bmp": return data.startswith(b"BM")
    return False

class AtlasStore:
    def __init__(self, db_path:Path, characters):
        self.path = Path(db_path).resolve()
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.characters = set(characters)
        self.lock = threading.RLock()
        with self.connection(write=True) as db:
            self.migrate(db)

    def migrate(self,db):
        version = db.execute("PRAGMA user_version").fetchone()[0]
        if version not in (0,1,2,3,4):
            raise Invalid("Datenbankversion wird nicht unterstützt.")
        for stmt in SCHEMA.split(";"):
            if stmt.strip():db.execute(stmt)
        for table,column,definition in [
            ("networks","icon","TEXT NOT NULL DEFAULT '◇'"),
            ("networks","network_key","TEXT NOT NULL DEFAULT ''"),
            ("networks","suggestion_count","INTEGER NOT NULL DEFAULT 5"),
            ("network_nodes","note_key","TEXT NOT NULL DEFAULT ''")]:
            if column not in {r[1] for r in db.execute("PRAGMA table_info("+table+")")}:
                db.execute("ALTER TABLE "+table+" ADD COLUMN "+column+" "+definition)
        db.execute("UPDATE networks SET network_key=id WHERE network_key=''")
        db.execute("UPDATE network_nodes SET note_key=id WHERE note_key=''")
        db.execute("CREATE UNIQUE INDEX IF NOT EXISTS networks_portable_key ON networks(network_key)")
        db.execute("CREATE UNIQUE INDEX IF NOT EXISTS network_nodes_portable_key ON network_nodes(network_id,note_key)")
        for k,v in [("scheduler",(ROOT/"assets/scheduler.json").read_text(encoding="utf-8")),("fsrs_version",FSRS_VERSION),("kanji_icon","字"),("kanji_suggestion_count","5")]:
            db.execute("INSERT OR IGNORE INTO meta VALUES (?,?)",(k,v))
        if db.execute("SELECT value FROM meta WHERE key='fsrs_version'").fetchone()[0]!=FSRS_VERSION:
            raise Invalid("FSRS-Datenbankversion nicht kompatibel.")
        self.scheduler(db)

    @contextmanager
    def connection(self, write=False):
        db = sqlite3.connect(self.path, timeout=15)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("PRAGMA trusted_schema=OFF")
        db.execute("PRAGMA busy_timeout=15000")
        try:
            db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield db
            db.commit()
        except BaseException:
            db.rollback()
            raise
        finally:
            db.close()

    def char(self,c,db=None):
        if isinstance(c,str):
            if c in self.characters:return c
            if re.fullmatch(r"n_[a-f0-9]{32}",c):
                if db is not None:
                    if db.execute("SELECT 1 FROM network_nodes WHERE id=?",(c,)).fetchone():return c
                else:
                    with self.connection() as conn:return self.char(c,conn)
        raise Invalid("Note nicht im Atlas.")

    @staticmethod
    def card_id(c):
        if len(c)==1:return ord(c)
        # Match Java String.hashCode for the ASCII internal Note ID.
        h=0
        for ch in c:h=(31*h+ord(ch))&0xffffffff
        return h&0x7fffffff

    def scheduler(self,db):
        cfg=load(db.execute("SELECT value FROM meta WHERE key='scheduler'").fetchone()[0])
        if cfg.get("enable_fuzzing"):raise Invalid("Nur deterministischer FSRS wird unterstützt.")
        return Scheduler.from_dict(cfg)

    def card_summary(self,row):
        c = load(row["fsrs"])
        return {"character":row["character"],"due":iso(datetime.fromisoformat(c["due"])),
                "lastReview":iso(datetime.fromisoformat(c["last_review"])) if c["last_review"] else None,
                "stability":c["stability"],"difficulty":c["difficulty"],"state":c["state"],
                "step":c["step"],"streak":row["streak"],"reviews":row["reviews"],
                "revision":row["revision"],"suspended":bool(row["suspended"]),
                "level":stage(row["reviews"],row["streak"]), "enrolledAt":row["enrolled_at"]}

    def state(self, at=None):
        at = at or now()
        with self.connection() as db:
            cards = {r["character"]:self.card_summary(r) for r in db.execute("SELECT * FROM cards")}
            legacy = {r["character"]:{"level":r["level"],"updatedAt":r["updated_at"]} for r in db.execute("SELECT * FROM legacy_assessments")}
            known = {r[0]:r[1] for r in db.execute("SELECT character,marked_at FROM known_notes")}
            due = sorted((c for c in cards.values() if not c["suspended"] and c["character"] not in known and c["due"] <= iso(at)),key=lambda c:(c["due"],c["enrolledAt"],c["character"]))
            return {"schema":1,"now":iso(at),"cards":cards, "legacy":legacy, "known":known,
                    "due":[c["character"] for c in due],
                    "desiredRetention":self.scheduler(db).desired_retention,
                    "fsrsVersion":FSRS_VERSION}

    def enroll(self,c,at=None):
        c=self.char(c); at=at or now()
        with self.connection(True) as db:
            if db.execute("SELECT 1 FROM known_notes WHERE character=?",(c,)).fetchone():raise Conflict("Note ist als beherrscht markiert.")
            row=db.execute("SELECT * FROM cards WHERE character=?",(c,)).fetchone()
            if row is None:
                card=Card(card_id=self.card_id(c),due=at)
                db.execute("INSERT INTO cards(character,fsrs,enrolled_at) VALUES (?,?,?)",(c,card.to_json(),iso(at)))
            elif row["suspended"]:
                db.execute("UPDATE cards SET suspended=0,revision=revision+1 WHERE character=?",(c,))
        return self.state(at)

    def suspend(self,c,value):
        c=self.char(c)
        if type(value) is not bool: raise Invalid("Ungültiger Status.")
        with self.connection(True) as db:
            row=db.execute("SELECT suspended FROM cards WHERE character=?",(c,)).fetchone()
            if not row: raise Invalid("Zeichen wurde noch nicht aufgenommen.")
            if bool(row[0])!=value: db.execute("UPDATE cards SET suspended=?,revision=revision+1 WHERE character=?",(int(value),c))
        return self.state()

    def review(self,c,rating,revision,request_id,at=None):
        c=self.char(c); at=at or now()
        if type(rating) is not int or rating not in (1,2,3,4): raise Invalid("Ungültige Bewertung.")
        if type(revision) is not int or revision<0: raise Invalid("Ungültige Kartenversion.")
        try: request_id=str(uuid.UUID(request_id))
        except (TypeError,ValueError,AttributeError) as exc: raise Invalid("Ungültige Vorgangs-ID.") from exc
        with self.connection(True) as db:
            previous=db.execute("SELECT character,rating,revision FROM reviews WHERE id=?",(request_id,)).fetchone()
            if previous:
                if (previous["character"],previous["rating"],previous["revision"])!=(c,rating,revision): raise Conflict("Vorgangs-ID bereits verwendet.")
            else:
                if db.execute("SELECT 1 FROM known_notes WHERE character=?",(c,)).fetchone():raise Conflict("Note ist als beherrscht markiert.")
                row=db.execute("SELECT * FROM cards WHERE character=?",(c,)).fetchone()
                if not row or row["suspended"]: raise Conflict("Karte ist nicht aktiv.")
                if row["revision"]!=revision: raise Conflict("Karte wurde zwischenzeitlich geändert. Bitte neu laden.")
                card=Card.from_json(row["fsrs"])
                if card.due>at: raise Conflict("Karte ist noch nicht fällig.")
                updated,log=self.scheduler(db).review_card(card,Rating(rating),review_datetime=at)
                streak=0 if rating==1 else row["streak"]+1
                db.execute("UPDATE cards SET fsrs=?,streak=?,reviews=reviews+1,revision=revision+1 WHERE character=?",(updated.to_json(),streak,c))
                db.execute("INSERT INTO reviews VALUES (?,?,?,?,?,?,?,?)",(request_id,c,revision,rating,iso(at),row["fsrs"],updated.to_json(),log.to_json()))
        return self.state(at)

    def legacy_import(self,raw):
        if not isinstance(raw,dict) or raw.get("schema")!=1: raise Invalid("Ungültiges v0.4-Lernstandsbackup.")
        assessments=raw.get("assessments"); events=raw.get("events")
        if not isinstance(assessments,dict) or not isinstance(events,list): raise Invalid("Ungültiges Lernstandsbackup.")
        with self.connection(True) as db:
            for c,a in assessments.items():
                self.char(c)
                if not isinstance(a,dict) or a.get("level") not in LEVELS: raise Invalid("Ungültige alte Bewertung.")
                stamp=timestamp(a.get("updatedAt"))
                db.execute("INSERT INTO legacy_assessments VALUES (?,?,?) ON CONFLICT(character) DO UPDATE SET level=excluded.level,updated_at=excluded.updated_at WHERE excluded.updated_at>legacy_assessments.updated_at",(c,a["level"],stamp))
            for e in events:
                if not isinstance(e,dict): raise Invalid("Ungültiges altes Ereignis.")
                self.char(e.get("character"))
                if not isinstance(e.get("id"),str) or not e["id"] or len(e["id"])>120 or e.get("level") not in LEVELS or e.get("source")!="manual-assessment":raise Invalid("Ungültiges altes Ereignis.")
                timestamp(e.get("at"))
                db.execute("INSERT OR IGNORE INTO legacy_events VALUES (?,?)",(e["id"],dump(e)))
            q=raw.get("studyQueue")
            if q is not None:
                if not isinstance(q,dict) or q.get("schema")!=1 or not isinstance(q.get("items"),list):raise Invalid("Ungültige alte Liste.")
                for c in q["items"]:db.execute("INSERT OR IGNORE INTO legacy_queue VALUES (?)",(self.char(c),))
        return self.state()

    def note_get(self,c):
        c=self.char(c)
        with self.connection() as db:
            note=note_dict(db.execute("SELECT * FROM notes WHERE character=?",(c,)).fetchone())
            assets=[dict(r) for r in db.execute("SELECT character,name,mime AS type,length(data) AS size FROM assets WHERE character=? ORDER BY name",(c,))]
            return {"note":note,"assets":assets}

    def note_all(self):
        with self.connection() as db:
            return {"notes":[note_dict(r) for r in db.execute("SELECT * FROM notes ORDER BY character")],
                    "assets":[dict(r) for r in db.execute("SELECT character,name,mime AS type,length(data) AS size FROM assets ORDER BY character,name")]}

    def validate_note(self,n,db=None):
        if not isinstance(n,dict):raise Invalid("Ungültige Notiz.")
        c=self.char(n.get("character"),db);markdown=n.get("markdown");keyword=n.get("keyword","")
        if not isinstance(markdown,str) or len(markdown)>MAX_NOTE or not isinstance(keyword,str) or len(keyword)>500:raise Invalid("Notiz oder eigene Bedeutung zu lang.")
        return (c,markdown,timestamp(n.get("updatedAt")),keyword)

    def put_note(self,n):
        value=self.validate_note(n)
        with self.connection(True) as db:
            row=db.execute("SELECT * FROM notes WHERE character=?",(value[0],)).fetchone()
            if row and value[2]<row["updated_at"]:raise Conflict("Neuere Notiz vorhanden. Bitte Entwurf sichern und neu laden.")
            db.execute("INSERT INTO notes VALUES (?,?,?,?) ON CONFLICT(character) DO UPDATE SET markdown=excluded.markdown,updated_at=excluded.updated_at,keyword=excluded.keyword",value)
        return {"ok":True}

    def validate_asset(self,c,name,mime,data,db=None):
        self.char(c,db)
        if not isinstance(name,str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,159}",name) or ".." in name:raise Invalid("Ungültiger Bildname.")
        if mime not in MIMES or not name.endswith("."+MIMES[mime]) or not data or len(data)>MAX_IMAGE or not image_valid(data,mime):raise Invalid("Ungültiger Bildtyp oder Bildgröße.")
        return (c,name,mime,data)

    def insert_asset(self,db,value):
        c,name,mime,data=value
        old=db.execute("SELECT mime,data FROM assets WHERE character=? AND name=?",(c,name)).fetchone()
        if old:
            if old["mime"]!=mime or old["data"]!=data: raise Conflict("Ein anderer Bildanhang mit diesem Namen existiert.")
            return
        count,size=db.execute("SELECT count(*),coalesce(sum(length(data)),0) FROM assets WHERE character=?",(c,)).fetchone()
        if count>=120 or size+len(data)>MAX_NOTE_ASSETS:raise Invalid("Maximal 120 Bilder bzw. 100 MB pro Notiz.")
        db.execute("INSERT INTO assets VALUES (?,?,?,?)",value)

    def put_asset(self,c,name,mime,data):
        value=self.validate_asset(c,name,mime,data)
        with self.connection(True) as db:self.insert_asset(db,value)
        return {"ok":True}

    def get_asset(self,c,name):
        self.char(c)
        with self.connection() as db:
            row=db.execute("SELECT mime,data FROM assets WHERE character=? AND name=?",(c,name)).fetchone()
            if not row:raise Invalid("Bild nicht gefunden.")
            return row["mime"],row["data"]

    def delete_asset(self,c,name):
        self.char(c)
        with self.connection(True) as db:
            db.execute("DELETE FROM assets WHERE character=? AND name=?",(c,name))
        return {"ok":True}

    def merge_notes(self,bundle):
        if not isinstance(bundle,dict) or not isinstance(bundle.get("notes"),list) or not isinstance(bundle.get("assets"),list):raise Invalid("Ungültiges Notizbackup.")
        notes=[self.validate_note(n) for n in bundle["notes"]]
        changed=kept=0
        with self.connection(True) as db:
            for c,md,stamp,keyword in notes:
                old=db.execute("SELECT updated_at,keyword FROM notes WHERE character=?",(c,)).fetchone()
                if old and old["updated_at"]>=stamp:kept+=1;continue
                if old and not keyword:keyword=old["keyword"]
                db.execute("INSERT INTO notes VALUES (?,?,?,?) ON CONFLICT(character) DO UPDATE SET markdown=excluded.markdown,updated_at=excluded.updated_at,keyword=excluded.keyword",(c,md,stamp,keyword))
                changed+=1
            for a in bundle["assets"]:
                if not isinstance(a,dict):raise Invalid("Ungültiger Bildanhang.")
                try:data=base64.b64decode(a.get("base64",""),validate=True)
                except (TypeError,ValueError,binascii.Error) as exc:raise Invalid("Ungültige Bilddaten.") from exc
                self.insert_asset(db,self.validate_asset(a.get("character"),a.get("name"),a.get("type"),data))
        return {"changed":changed,"kept":kept}

    def mark_known(self,p):
        c=self.char(p.get("character"));known=p.get("known")
        if type(known) is not bool:raise Invalid("Ungültige Markierung.")
        with self.connection(True) as db:
            if known:db.execute("INSERT OR IGNORE INTO known_notes VALUES (?,?)",(c,iso(now())))
            else:db.execute("DELETE FROM known_notes WHERE character=?",(c,))
        return self.state()

    def backup(self,target):
        with closing(sqlite3.connect(self.path)) as src,closing(sqlite3.connect(target)) as dst:
            src.backup(dst)

    # Native Android schema and portable network API, same semantics.
    @staticmethod
    def field(p,k,limit):
        v=p.get(k)
        if not isinstance(v,str) or not v.strip() or len(v.encode("utf-16-le"))//2>limit:raise Invalid("Ungültiges Feld: "+k)
        return v.strip()

    @staticmethod
    def portable_key(k):
        if not isinstance(k,str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,80}",k):raise Invalid("Ungültiger Atlas-Schlüssel.")
        return k

    @staticmethod
    def icon(p,default="◇"):
        v=AtlasStore.field({"icon":p.get("icon",default)},"icon",32)
        if any(ord(x)<32 or 127<=ord(x)<=159 for x in v):raise Invalid("Ungültiges Symbol.")
        return v

    @staticmethod
    def suggestion_count(n):
        if type(n) is not int or not 0<=n<=100:raise Invalid("0 bis 100 Vorschläge pro Tag.")
        return n

    @staticmethod
    def network(db,w):
        if not isinstance(w,str) or not re.fullmatch(r"w_[a-f0-9]{32}",w):raise Invalid("Ungültiges Wissensnetz.")
        r=db.execute("SELECT * FROM networks WHERE id=?",(w,)).fetchone()
        if not r:raise Invalid("Wissensnetz nicht gefunden.")
        return r

    @staticmethod
    def member(db,w,c):
        return db.execute("SELECT 1 FROM network_nodes WHERE network_id=? AND id=?",(w,c)).fetchone() is not None

    def count_for(self,db,w):
        if w=="kanji":return self.suggestion_count(int(db.execute("SELECT value FROM meta WHERE key='kanji_suggestion_count'").fetchone()[0]))
        return self.suggestion_count(self.network(db,w)["suggestion_count"])

    def network_get(self,w):
        with self.connection() as db:
            row=self.network(db,w)
            nodes=[dict(id=r['id'],anchor=r['anchor'],summary=r['summary'],key=r['note_key'],p=[r['x'],r['y'],r['z']]) for r in db.execute("SELECT * FROM network_nodes WHERE network_id=? ORDER BY rowid",(w,))]
            edges=[dict(r) for r in db.execute("SELECT e.source,e.target,e.kind FROM network_edges e JOIN network_nodes n ON n.id=e.source WHERE n.network_id=? ORDER BY e.source,e.target,e.kind",(w,))]
            return dict(id=w,name=row["name"],icon=row["icon"],networkKey=row["network_key"],suggestionCount=row["suggestion_count"],nodes=nodes,edges=edges)

    def networks(self):
        with self.connection() as db:
            return dict(kanjiIcon=db.execute("SELECT value FROM meta WHERE key='kanji_icon'").fetchone()[0],
                kanjiSuggestionCount=self.count_for(db,"kanji"),
                networks=[dict(r) for r in db.execute("SELECT w.id,w.name,count(n.id) AS count,w.icon,w.network_key AS networkKey,w.suggestion_count AS suggestionCount FROM networks w LEFT JOIN network_nodes n ON n.network_id=w.id GROUP BY w.id,w.name ORDER BY w.created_at,w.id")])

    def by_key(self,key):
        with self.connection() as db:r=db.execute("SELECT id FROM networks WHERE network_key=?",(self.portable_key(key),)).fetchone()
        return dict(network=self.network_get(r[0]) if r else None)

    def insert_network(self,db,w,name,icon,key,count):
        if not isinstance(w,str) or not re.fullmatch(r"w_[a-f0-9]{32}",w):raise Invalid("Ungültige Netz-ID.")
        if db.execute("SELECT count(*) FROM networks").fetchone()[0]>=MAX_NETWORKS:raise Invalid("Maximal 100 eigene Wissensnetze.")
        db.execute("INSERT INTO networks(id,name,created_at,icon,network_key,suggestion_count) VALUES (?,?,?,?,?,?)",(w,name,iso(now()),icon,self.portable_key(key),self.suggestion_count(count)))

    def create_network(self,p):
        w=p.get("id")
        with self.connection(True) as db:self.insert_network(db,w,self.field(p,"name",100),self.icon(p),w,p.get("suggestionCount",5))
        return self.network_get(w)

    def edit_network(self,p):
        w=p.get("id");icon=self.icon(p)
        with self.connection(True) as db:
            old=self.count_for(db,w);count=self.suggestion_count(p.get("suggestionCount",old))
            if w=="kanji":
                db.execute("INSERT OR REPLACE INTO meta VALUES ('kanji_icon',?)",(icon,))
                db.execute("INSERT OR REPLACE INTO meta VALUES ('kanji_suggestion_count',?)",(str(count),))
            else:db.execute("UPDATE networks SET name=?,icon=?,suggestion_count=? WHERE id=?",(self.field(p,"name",100),icon,count,w))
            if old!=count:db.execute("DELETE FROM daily_suggestions WHERE network_id=?",(w,))
        return dict(id=w,name="Kanji",icon=icon,suggestionCount=count) if w=="kanji" else self.network_get(w)

    def write_node(self,db,w,n,existing=False):
        c=n.get("id");anchor=self.field(n,"anchor",160);summary=self.field(n,"summary",1000);p=n.get("p")
        if not isinstance(c,str) or not re.fullmatch(r"n_[a-f0-9]{32}",c):raise Invalid("Ungültige Note-ID.")
        if not isinstance(p,list) or len(p)!=3 or any(type(v) not in (int,float) or not isfinite(v) or abs(v)>100000 for v in p):raise Invalid("Ungültige Position.")
        if existing:db.execute("UPDATE network_nodes SET anchor=?,summary=?,x=?,y=?,z=? WHERE id=? AND network_id=?",(anchor,summary,*p,c,w))
        else:db.execute("INSERT INTO network_nodes(id,network_id,anchor,summary,x,y,z,note_key) VALUES (?,?,?,?,?,?,?,?)",(c,w,anchor,summary,*p,self.portable_key(n.get("key",c))))

    def link(self,db,w,source,target,kind,merge=False):
        if source==target or kind not in ("part","prerequisite") or not self.member(db,w,source) or not self.member(db,w,target):raise Invalid("Ungültige Beziehung.")
        db.execute(("INSERT OR IGNORE" if merge else "INSERT")+" INTO network_edges VALUES (?,?,?)",(source,target,kind))

    def verify_limits(self,db,w):
        if db.execute("SELECT count(*) FROM network_nodes WHERE network_id=?",(w,)).fetchone()[0]>MAX_NODES:raise Invalid("Maximal 2.000 Notes pro Netz.")
        if db.execute("SELECT count(*) FROM network_edges e JOIN network_nodes n ON n.id=e.source WHERE n.network_id=?",(w,)).fetchone()[0]>MAX_EDGES:raise Invalid("Zu viele Beziehungen.")

    def save_node(self,p):
        w=p.get("networkId");n=p["node"];c=n.get("id");deps=p["dependencies"]
        if not isinstance(deps,list) or len(deps)>MAX_NODES*2:raise Invalid("Zu viele Beziehungen.")
        with self.connection(True) as db:
            self.network(db,w);existing=db.execute("SELECT network_id FROM network_nodes WHERE id=?",(c,)).fetchone()
            if existing and existing[0]!=w:raise Invalid("Note gehört zu anderem Netz.")
            self.write_node(db,w,n,bool(existing));db.execute("DELETE FROM network_edges WHERE source=?",(c,))
            for e in deps:self.link(db,w,c,e["target"],e["kind"])
            self.verify_limits(db,w)
        return self.network_get(w)

    def clear_note_data(self,db,ids):
        for c in ids:
            for t in ("reviews","cards","assets","notes","legacy_assessments","legacy_queue","known_notes"):db.execute("DELETE FROM "+t+" WHERE character=?",(c,))
        wanted=set(ids)
        for r in db.execute("SELECT id,event FROM legacy_events").fetchall():
            if load(r[1]).get("character") in wanted:db.execute("DELETE FROM legacy_events WHERE id=?",(r[0],))

    def delete_node(self,p):
        w=p.get("networkId");c=p.get("id")
        with self.connection(True) as db:
            self.network(db,w)
            if not self.member(db,w,c):raise Invalid("Note nicht im Netz.")
            self.clear_note_data(db,[c]);db.execute("DELETE FROM network_nodes WHERE id=? AND network_id=?",(c,w))
        return self.network_get(w)

    def delete_network(self,p):
        w=p.get("id")
        with self.connection(True) as db:
            self.network(db,w)
            ids=[r[0] for r in db.execute("SELECT id FROM network_nodes WHERE network_id=?",(w,))]
            self.clear_note_data(db,ids);db.execute("DELETE FROM daily_suggestions WHERE network_id=?",(w,));db.execute("DELETE FROM networks WHERE id=?",(w,))
        return dict(ok=True)

    def import_deck(self,p):
        w=p.get("id");name=self.field(p,"name",100);key=self.portable_key(p.get("networkKey",w));merge=p.get("merge",False)
        nodes,edges,notes,assets=(p[k] for k in ("nodes","edges","notes","assets"))
        if any(not isinstance(a,list) for a in (nodes,edges,notes,assets)) or len(nodes)>MAX_NODES or len(edges)>MAX_EDGES or len(notes)>MAX_NODES or len(assets)>24000:raise Invalid("Netz zu groß.")
        with self.connection(True) as db:
            if merge:
                if self.network(db,w)["network_key"]!=key:raise Invalid("Netzschlüssel stimmt nicht.")
            else:self.insert_network(db,w,name,self.icon(p),key,5)
            added=set()
            for n in nodes:self.write_node(db,w,n);added.add(n["id"])
            for e in edges:self.link(db,w,e["source"],e["target"],e["kind"],merge)
            used=set()
            for n in notes:
                c=n.get("character")
                if c not in added or c in used:raise Invalid("Nur neue Notes dürfen Notizdaten importieren.")
                used.add(c);db.execute("INSERT INTO notes VALUES (?,?,?,?)",self.validate_note(n,db))
            total=0
            for v in assets:
                c=v.get("character")
                if c not in added:raise Invalid("Nur neue Notes dürfen Bilder importieren.")
                raw=base64.b64decode(v["base64"],validate=True);total+=len(raw)
                if total>30*1024*1024:raise Invalid("Import enthält mehr als 30 MB Bilder.")
                self.insert_asset(db,self.validate_asset(c,v["name"],v["type"],raw,db))
            self.verify_limits(db,w)
        return self.network_get(w)

    def suggestions(self,p):
        w=p.get("id");candidates=p.get("candidates");day=date.today().isoformat()
        if not isinstance(candidates,list) or len(candidates)>100:raise Invalid("Zu viele Vorschläge.")
        with self.connection(True) as db:
            count=self.count_for(db,w)
            members=self.characters if w=="kanji" else {r[0] for r in db.execute("SELECT id FROM network_nodes WHERE network_id=?",(w,))}
            row=db.execute("SELECT items FROM daily_suggestions WHERE network_id=? AND day=?",(w,day)).fetchone()
            selected=list(dict.fromkeys(c for c in load(row[0]) if c in members))[:count] if row else []
            enrolled={r[0] for r in db.execute("SELECT character FROM cards UNION SELECT character FROM known_notes")}
            for c in candidates:
                if len(selected)>=count:break
                if c in members and c not in enrolled and c not in selected:selected.append(c)
            db.execute("INSERT OR REPLACE INTO daily_suggestions VALUES (?,?,?)",(w,day,dump(selected)))
        return dict(id=w,day=day,count=count,items=selected)

    def restore(self,source):
        """Validate and migrate staging DB before replacing the active database."""
        source=Path(source)
        with closing(sqlite3.connect(source)) as db:
            db.row_factory=sqlite3.Row
            db.execute("PRAGMA foreign_keys=ON");db.execute("PRAGMA trusted_schema=OFF")
            version=db.execute("PRAGMA user_version").fetchone()[0]
            if version not in (1,2,3,4):raise Invalid("Datenbankversion nicht kompatibel.")
            if db.execute("PRAGMA integrity_check").fetchone()[0]!="ok":raise Invalid("Datenbank beschädigt.")
            if db.execute("SELECT 1 FROM sqlite_master WHERE type IN ('trigger','view')").fetchone():raise Invalid("Unerwartete Datenbankstruktur.")
            required={"meta","cards","reviews","legacy_assessments","legacy_events","legacy_queue","notes","assets"}
            if version>=2:required|={"networks","network_nodes","network_edges"}
            if version>=3:required.add("known_notes")
            if version>=4:required.add("daily_suggestions")
            if not required<= {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}:raise Invalid("Unvollständige Datenbank.")
            if db.execute("SELECT value FROM meta WHERE key='fsrs_version'").fetchone()[0]!=FSRS_VERSION:raise Invalid("FSRS-Version nicht kompatibel.")
            db.execute("PRAGMA journal_mode=DELETE")
            db.execute("BEGIN IMMEDIATE");self.migrate(db)
            allowed=set(self.characters);networks=set();note_keys=set()
            for r in db.execute("SELECT * FROM networks"):
                self.network(db,r["id"]);self.field(dict(r),"name",100);self.icon(dict(r));self.portable_key(r["network_key"]);self.suggestion_count(r["suggestion_count"]);networks.add(r["id"])
            if len(networks)>MAX_NETWORKS:raise Invalid("Zu viele Netze.")
            for r in db.execute("SELECT * FROM network_nodes"):
                c,w=r["id"],r["network_id"]
                if not re.fullmatch(r"n_[a-f0-9]{32}",c) or w not in networks:raise Invalid("Ungültige Note.")
                self.field(dict(r),"anchor",160);self.field(dict(r),"summary",1000);self.portable_key(r["note_key"])
                if any(not isfinite(r[k]) or abs(r[k])>100000 for k in ("x","y","z")):raise Invalid("Ungültige Position.")
                allowed.add(c)
            for w in networks:self.verify_limits(db,w)
            if db.execute("SELECT 1 FROM network_edges e JOIN network_nodes s ON s.id=e.source JOIN network_nodes t ON t.id=e.target WHERE s.network_id<>t.network_id OR e.source=e.target OR e.kind NOT IN ('part','prerequisite')").fetchone():raise Invalid("Ungültige Beziehung.")
            for t in ("cards","notes","assets","known_notes","reviews","legacy_assessments","legacy_queue"):
                for r in db.execute("SELECT DISTINCT character FROM "+t):
                    if r[0] not in allowed:raise Invalid("Unbekannte Note im Backup.")
            for r in db.execute("SELECT fsrs FROM cards"):Card.from_json(r[0])
            self.count_for(db,"kanji")
            if db.execute("PRAGMA foreign_key_check").fetchone():raise Invalid("Ungültige Datenbankbeziehungen.")
            db.commit()
        previous=self.path.with_name("kanji_atlas.previous.sqlite3")
        self.backup(previous)
        os.replace(source,self.path)
        return dict(ok=True)
