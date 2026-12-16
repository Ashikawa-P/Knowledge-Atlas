"""Portable data store and official FSRS scheduler for Kanji Atlas."""
from __future__ import annotations
import base64
import hashlib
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
MAX_NODES, MAX_EDGES, MAX_NETWORKS = 5000, 20000, 100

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
    return LEVELS[min(streak+1, 5)]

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
        if version not in (0,1,2,3,4,5,6):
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
        if version<6:
            db.execute("PRAGMA secure_delete=ON")
            db.execute("DROP INDEX IF EXISTS study_items_anchor")
            db.execute("ALTER TABLE study_items RENAME TO study_items_old")
            db.execute("CREATE TABLE study_items(id TEXT PRIMARY KEY,anchor TEXT NOT NULL REFERENCES network_nodes(id) ON DELETE CASCADE,answer TEXT REFERENCES network_nodes(id) ON DELETE CASCADE,relation_id TEXT REFERENCES relations(id) ON DELETE CASCADE,kind TEXT NOT NULL CHECK(kind IN ('expression','relation','capsule','meaning')))")
            db.execute("INSERT INTO study_items SELECT * FROM study_items_old")
            db.execute("DROP TABLE study_items_old")
            db.execute("CREATE INDEX study_items_anchor ON study_items(anchor)")
            db.execute("DROP TABLE IF EXISTS notes")
            db.execute("DROP TABLE IF EXISTS assets")
        self.seed_model(db, version)

    def seed_model(self,db,version):
        if not db.execute("SELECT 1 FROM networks WHERE id='kanji'").fetchone():
            g=load((ROOT/"assets/graph.json").read_text(encoding="utf-8"))
            db.execute("INSERT INTO networks VALUES (?,?,?,?,?,?)",("kanji","Kanji",iso(now()),"字","kanji",5))
            for n in g["nodes"]:
                c=n["c"]; db.execute("INSERT INTO network_nodes VALUES (?,?,?,?,?,?,?,?)",(c,"kanji",c,"",*[v*8 for v in n["p"]],"k_"+format(ord(c),"x")))
            for kind,direction,edges,prefix in [("besteht aus","directed",g["edges"],"kp"),("ist Formvariante von","undirected",g["variants"],"kv")]:
                for i,(a,b) in enumerate(edges):
                    self.link(db,"kanji",g["nodes"][a]["c"],g["nodes"][b]["c"],kind,True,direction,prefix+"_"+str(i))
        if version<5:
            for r in db.execute("SELECT * FROM network_edges").fetchall():
                a,b,k=r["source"],r["target"],r["kind"]
                db.execute("INSERT OR IGNORE INTO relations VALUES (?,?,?,?,?)",("r_"+a[2:]+"_"+b[2:]+("_p" if k=="part" else "_b"),a,b,"besteht aus" if k=="part" else "baut auf","directed"))
            db.execute("DELETE FROM network_edges")
            db.execute("INSERT OR IGNORE INTO learning_groups(anchor,paused) SELECT character,suspended FROM cards WHERE character IN (SELECT id FROM network_nodes)")
        if version<6:
            g=load((ROOT/"assets/graph.json").read_text(encoding="utf-8"))
            for n in g["nodes"]:
                meaning=" · ".join(n.get("m") or [])[:1000]
                db.execute("UPDATE network_nodes SET summary=? WHERE id=? AND network_id='kanji' AND summary=''",(meaning,n["c"]))
            self.reconcile(db)

    def new_card(self,db,id,at):
        if db.execute("SELECT 1 FROM cards WHERE character=?",(id,)).fetchone():return
        db.execute("INSERT OR IGNORE INTO cards(character,fsrs,enrolled_at) VALUES (?,?,?)",(id,Card(card_id=self.card_id(id),due=at).to_json(),iso(at)))

    @staticmethod
    def meaning_id(a,meaning):
        return "m_"+hashlib.sha256((a+"|"+meaning).encode()).hexdigest()

    @staticmethod
    def capsule_id(a,ids):
        return "cap_"+hashlib.sha256((a+"|"+",".join(ids)).encode()).hexdigest()

    def meaning_only(self,db,a):
        return bool(db.execute("SELECT 1 FROM meaning_only_preferences WHERE anchor=? AND enabled=1",(a,)).fetchone())

    def gate(self,db,a):
        total,green=db.execute("SELECT count(*),coalesce(sum(CASE WHEN c.streak>=4 AND c.reviews>0 THEN 1 ELSE 0 END),0) FROM study_items i LEFT JOIN cards c ON c.character=i.id WHERE i.anchor=? AND i.kind IN ('expression','relation')",(a,)).fetchone()
        known=bool(db.execute("SELECT 1 FROM known_notes WHERE character=?",(a,)).fetchone())
        return int(total),int(green),bool(total and (known or green==total))

    def reconcile(self,db,anchor=None):
        # Archived cards with a valid object remain; deleted graph objects are purged.
        orphan="(character LIKE 'x0_%' OR character LIKE 'x1_%' OR character LIKE 'q0_%' OR character LIKE 'q1_%' OR character LIKE 'cap_%' OR character LIKE 'm_%') AND character NOT IN (SELECT id FROM study_items)"
        if anchor is None:
            db.execute("DELETE FROM reviews WHERE character IN (SELECT character FROM cards WHERE "+orphan+")")
            db.execute("DELETE FROM cards WHERE "+orphan)
        at=now()
        groups=db.execute("SELECT anchor FROM learning_groups"+(" WHERE anchor=?" if anchor else ""),((anchor,) if anchor else ())).fetchall()
        for row in groups:
            a=row[0]
            rs=db.execute("SELECT * FROM relations WHERE source=? OR target=? ORDER BY id",(a,a)).fetchall()
            only=self.meaning_only(db,a)
            for r in ([] if only else rs):
                side=0 if r["source"]==a else 1; b=r["target"] if side==0 else r["source"]
                for prefix,kind in [("x","expression"),("q","relation")]:
                    id=prefix+str(side)+"_"+r["id"]
                    db.execute("INSERT OR IGNORE INTO study_items VALUES (?,?,?,?,?)",(id,a,b,r["id"],kind))
                    self.new_card(db,id,at)
            meaning=db.execute("SELECT summary FROM network_nodes WHERE id=?",(a,)).fetchone()[0]
            if meaning.strip():
                id=self.meaning_id(a,meaning)
                db.execute("INSERT OR IGNORE INTO study_items VALUES (?,?,NULL,NULL,'meaning')",(id,a));self.new_card(db,id,at)
            preference=db.execute("SELECT enabled FROM capsule_preferences WHERE anchor=?",(a,)).fetchone()
            _,_,eligible=self.gate(db,a)
            capsule=bool(not only and rs and eligible and preference and preference[0])
            db.execute("UPDATE learning_groups SET capsule=? WHERE anchor=?",(int(capsule),a))
            if capsule:
                id=self.capsule_id(a,[r["id"] for r in rs])
                db.execute("INSERT OR IGNORE INTO study_items VALUES (?,?,NULL,NULL,'capsule')",(id,a))
                self.new_card(db,id,at)

    def active_items(self,db):
        groups={r["anchor"]:dict(paused=bool(r["paused"]),capsule=bool(r["capsule"])) for r in db.execute("SELECT * FROM learning_groups")}
        prefs={r[0]:bool(r[1]) for r in db.execute("SELECT * FROM capsule_preferences")}
        known={r[0] for r in db.execute("SELECT character FROM known_notes")}
        only={r[0]:bool(r[1]) for r in db.execute("SELECT anchor,enabled FROM meaning_only_preferences")}
        current={};meaning_ids={}
        for a,g in groups.items():
            total,green,eligible=self.gate(db,a)
            g.update(total=total,green=green,eligible=eligible,meaningOnly=only.get(a,False))
            if g["capsule"]:
                ids=[r[0] for r in db.execute("SELECT id FROM relations WHERE source=? OR target=? ORDER BY id",(a,a))]
                if ids:current[a]=self.capsule_id(a,ids)
            meaning=db.execute("SELECT summary FROM network_nodes WHERE id=?",(a,)).fetchone()[0]
            if meaning.strip():meaning_ids[a]=self.meaning_id(a,meaning)
        items={}
        for r in db.execute("SELECT * FROM study_items"):
            a=r["anchor"];g=groups.get(a);k=r["kind"]
            if not g:continue
            if k=="meaning" and r["id"]!=meaning_ids.get(a):continue
            if k=="capsule" and r["id"]!=current.get(a):continue
            merged=g["capsule"] and k in ("expression","relation")
            # A manual mastery override can still enroll and review a capsule and meaning.
            hidden=g["meaningOnly"] and k!="meaning"
            active=not g["paused"] and not merged and not hidden and (a not in known or g["capsule"])
            items[r["id"]]=dict(anchor=a,answer=r["answer"],relationId=r["relation_id"],kind=k,active=active,merged=merged,modeHidden=hidden)
        return groups,prefs,items,only

    def set_meaning_only(self,p):
        a=self.char(p["character"]);enabled=p.get("enabled")
        if type(enabled) is not bool:raise Invalid("Ungültiger Lernmodus.")
        with self.connection(True) as db:
            db.execute("INSERT OR REPLACE INTO meaning_only_preferences VALUES (?,?)",(a,int(enabled)))
            self.reconcile(db,a)
        return self.state()

    def capsule(self,p):
        a=self.char(p["character"]);enabled=p.get("enabled")
        if type(enabled) is not bool:raise Invalid("Ungültige Kapselung.")
        with self.connection(True) as db:
            db.execute("INSERT OR REPLACE INTO capsule_preferences VALUES (?,?)",(a,int(enabled)))
            self.reconcile(db,a)
        return self.state()

    def save_relation(self,p):
        w=p["networkId"];r=p["relation"]
        with self.connection(True) as db:
            self.network(db,w)
            old=p.get("replaceId")
            if old:
                if not db.execute("SELECT 1 FROM relations r JOIN network_nodes n ON n.id=r.source WHERE r.id=? AND n.network_id=?",(old,w)).fetchone():raise Invalid("Relation nicht gefunden.")
                db.execute("DELETE FROM relations WHERE id=?",(old,))
            self.link(db,w,r["source"],r["target"],r["kind"],False,r["direction"],r["id"])
            self.verify_limits(db,w);self.reconcile(db)
        return self.network_get(w)

    def delete_relation(self,p):
        w=p["networkId"]
        with self.connection(True) as db:
            self.network(db,w)
            db.execute("DELETE FROM relations WHERE id=? AND source IN(SELECT id FROM network_nodes WHERE network_id=?)",(p["id"],w));self.reconcile(db)
        return self.network_get(w)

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
            groups,prefs,items,only=self.active_items(db)
            due = sorted((c for c in cards.values() if items.get(c["character"],{}).get("active") and c["due"] <= iso(at)),key=lambda c:(c["due"],c["enrolledAt"],c["character"]))
            return {"schema":1,"now":iso(at),"cards":cards, "legacy":legacy, "known":known,
                    "due":[c["character"] for c in due], "groups":groups,"preferences":prefs,"meaningOnly":only,"items":items,
                    "desiredRetention":self.scheduler(db).desired_retention,
                    "fsrsVersion":FSRS_VERSION}

    def enroll(self,c,at=None):
        c=self.char(c); at=at or now()
        with self.connection(True) as db:
            if db.execute("SELECT 1 FROM known_notes WHERE character=?",(c,)).fetchone() and (self.meaning_only(db,c) or not db.execute("SELECT 1 FROM capsule_preferences WHERE anchor=? AND enabled=1",(c,)).fetchone()):raise Conflict("Ausdruck ist komplett gelernt.")
            if self.meaning_only(db,c) and not db.execute("SELECT summary FROM network_nodes WHERE id=?",(c,)).fetchone()[0].strip():raise Invalid("Zuerst eine Bedeutung hinterlegen.")
            db.execute("INSERT OR IGNORE INTO learning_groups VALUES (?,0,COALESCE((SELECT enabled FROM capsule_preferences WHERE anchor=?),0))",(c,c))
            db.execute("UPDATE learning_groups SET paused=0 WHERE anchor=?",(c,))
            self.reconcile(db)
        return self.state()

    def suspend(self,c,value):
        c=self.char(c)
        if type(value) is not bool: raise Invalid("Ungültiger Status.")
        with self.connection(True) as db:
            db.execute("UPDATE learning_groups SET paused=? WHERE anchor=?",(int(value),c))
        return self.state()

    def review(self,c,rating,revision,request_id,at=None):
        at=at or now()
        if type(rating) is not int or rating not in (1,2,3,4): raise Invalid("Ungültige Bewertung.")
        if type(revision) is not int or revision<0: raise Invalid("Ungültige Kartenversion.")
        try: request_id=str(uuid.UUID(request_id))
        except (TypeError,ValueError,AttributeError) as exc: raise Invalid("Ungültige Vorgangs-ID.") from exc
        with self.connection(True) as db:
            previous=db.execute("SELECT character,rating,revision FROM reviews WHERE id=?",(request_id,)).fetchone()
            if previous:
                if (previous["character"],previous["rating"],previous["revision"])!=(c,rating,revision): raise Conflict("Vorgangs-ID bereits verwendet.")
            else:
                if not self.active_items(db)[2].get(c,{}).get("active"):raise Conflict("Karte ist nicht aktiv.")
                row=db.execute("SELECT * FROM cards WHERE character=?",(c,)).fetchone()
                if not row or row["suspended"]: raise Conflict("Karte ist nicht aktiv.")
                if row["revision"]!=revision: raise Conflict("Karte wurde zwischenzeitlich geändert. Bitte neu laden.")
                card=Card.from_json(row["fsrs"])
                if card.due>at: raise Conflict("Karte ist noch nicht fällig.")
                updated,log=self.scheduler(db).review_card(card,Rating(rating),review_datetime=at)
                streak=0 if rating==1 else row["streak"]+1
                db.execute("UPDATE cards SET fsrs=?,streak=?,reviews=reviews+1,revision=revision+1 WHERE character=?",(updated.to_json(),streak,c))
                db.execute("INSERT INTO reviews VALUES (?,?,?,?,?,?,?,?)",(request_id,c,revision,rating,iso(at),row["fsrs"],updated.to_json(),log.to_json()))
                anchor=db.execute("SELECT anchor FROM study_items WHERE id=?",(c,)).fetchone()[0]
                self.reconcile(db,anchor)
        return self.state(max(at,now()))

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

    def mark_known(self,p):
        c=self.char(p.get("character"));known=p.get("known")
        if type(known) is not bool:raise Invalid("Ungültige Markierung.")
        with self.connection(True) as db:
            if known:db.execute("INSERT OR IGNORE INTO known_notes VALUES (?,?)",(c,iso(now())))
            else:db.execute("DELETE FROM known_notes WHERE character=?",(c,))
            self.reconcile(db,c)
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
        if not isinstance(w,str) or (w!="kanji" and not re.fullmatch(r"w_[a-f0-9]{32}",w)):raise Invalid("Ungültiges Wissensnetz.")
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
            nodes=[dict(id=r['id'],anchor=r['anchor'],meaning=r['summary'],key=r['note_key'],p=[r['x'],r['y'],r['z']]) for r in db.execute("SELECT * FROM network_nodes WHERE network_id=? ORDER BY rowid",(w,))]
            edges=[dict(r) for r in db.execute("SELECT e.id,e.source,e.target,e.kind,e.direction FROM relations e JOIN network_nodes n ON n.id=e.source WHERE n.network_id=? ORDER BY e.source,e.target,e.kind",(w,))]
            return dict(id=w,name=row["name"],icon=(db.execute("SELECT value FROM meta WHERE key='kanji_icon'").fetchone()[0] if w=="kanji" else row["icon"]),networkKey=row["network_key"],suggestionCount=self.count_for(db,w),nodes=nodes,edges=edges)

    def networks(self):
        with self.connection() as db:
            return dict(kanjiCount=db.execute("SELECT count(*) FROM network_nodes WHERE network_id='kanji'").fetchone()[0],kanjiIcon=db.execute("SELECT value FROM meta WHERE key='kanji_icon'").fetchone()[0],
                kanjiSuggestionCount=self.count_for(db,"kanji"),
                networks=[dict(r) for r in db.execute("SELECT w.id,w.name,count(n.id) AS count,w.icon,w.network_key AS networkKey,w.suggestion_count AS suggestionCount FROM networks w LEFT JOIN network_nodes n ON n.network_id=w.id WHERE w.id<>'kanji' GROUP BY w.id,w.name ORDER BY w.created_at,w.id")])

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
        c=n.get("id");anchor=self.field(n,"anchor",160);summary=n.get("meaning",n.get("summary",""));
        if not isinstance(summary,str) or len(summary)>1000:raise Invalid("Ungültige Bedeutung.")
        summary=summary.strip()
        p=n.get("p")
        if not isinstance(c,str) or not (re.fullmatch(r"n_[a-f0-9]{32}",c) or (w=="kanji" and existing and c in self.characters)):raise Invalid("Ungültige Ausdruck-ID.")
        if not isinstance(p,list) or len(p)!=3 or any(type(v) not in (int,float) or not isfinite(v) or abs(v)>100000 for v in p):raise Invalid("Ungültige Position.")
        if existing:db.execute("UPDATE network_nodes SET anchor=?,summary=?,x=?,y=?,z=? WHERE id=? AND network_id=?",(anchor,summary,*p,c,w))
        else:db.execute("INSERT INTO network_nodes(id,network_id,anchor,summary,x,y,z,note_key) VALUES (?,?,?,?,?,?,?,?)",(c,w,anchor,summary,*p,self.portable_key(n.get("key",c))))

    def link(self,db,w,source,target,kind,merge=False,direction="directed",id=None):
        kind={"part":"besteht aus","prerequisite":"baut auf"}.get(kind,kind)
        kind=self.field({"kind":kind},"kind",160)
        if direction not in ("directed","undirected") or source==target or not self.member(db,w,source) or not self.member(db,w,target):raise Invalid("Ungültige Relation.")
        if direction=="undirected" and source>target:source,target=target,source
        id=id or "r_"+uuid.uuid4().hex
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,100}",id):raise Invalid("Ungültige Relations-ID.")
        db.execute(("INSERT OR IGNORE" if merge else "INSERT")+" INTO relations VALUES (?,?,?,?,?)",(id,source,target,kind,direction))

    def verify_limits(self,db,w):
        if db.execute("SELECT count(*) FROM network_nodes WHERE network_id=?",(w,)).fetchone()[0]>MAX_NODES:raise Invalid("Maximal 5.000 Ausdrücke pro Netz.")
        if db.execute("SELECT count(*) FROM relations e JOIN network_nodes n ON n.id=e.source WHERE n.network_id=?",(w,)).fetchone()[0]>MAX_EDGES:raise Invalid("Zu viele Beziehungen.")

    def save_node(self,p):
        w=p.get("networkId");n=p["node"];c=n.get("id");deps=p.get("dependencies")
        if deps is not None and (not isinstance(deps,list) or len(deps)>MAX_NODES*2):raise Invalid("Zu viele Beziehungen.")
        with self.connection(True) as db:
            self.network(db,w);existing=db.execute("SELECT network_id FROM network_nodes WHERE id=?",(c,)).fetchone()
            if existing and existing[0]!=w:raise Invalid("Note gehört zu anderem Netz.")
            self.write_node(db,w,n,bool(existing))
            if deps is not None:
                db.execute("DELETE FROM relations WHERE source=?",(c,))
                for e in deps:self.link(db,w,c,e["target"],e["kind"])
            self.verify_limits(db,w);self.reconcile(db)
        return self.network_get(w)

    def clear_note_data(self,db,ids):
        for c in ids:
            for t in ("reviews","cards","legacy_assessments","legacy_queue","known_notes"):db.execute("DELETE FROM "+t+" WHERE character=?",(c,))
        wanted=set(ids)
        for r in db.execute("SELECT id,event FROM legacy_events").fetchall():
            if load(r[1]).get("character") in wanted:db.execute("DELETE FROM legacy_events WHERE id=?",(r[0],))

    def delete_node(self,p):
        w=p.get("networkId");c=p.get("id")
        with self.connection(True) as db:
            self.network(db,w)
            if not self.member(db,w,c) or c in self.characters:raise Invalid("Standard-Kanji können nicht gelöscht werden.")
            self.clear_note_data(db,[c]);db.execute("DELETE FROM network_nodes WHERE id=? AND network_id=?",(c,w));self.reconcile(db)
        return self.network_get(w)

    def delete_network(self,p):
        w=p.get("id")
        with self.connection(True) as db:
            self.network(db,w)
            if w=="kanji":raise Invalid("Standardnetz kann nicht gelöscht werden.")
            ids=[r[0] for r in db.execute("SELECT id FROM network_nodes WHERE network_id=?",(w,))]
            self.clear_note_data(db,ids);db.execute("DELETE FROM daily_suggestions WHERE network_id=?",(w,));db.execute("DELETE FROM networks WHERE id=?",(w,));self.reconcile(db)
        return dict(ok=True)

    def import_deck(self,p):
        w=p.get("id");name=self.field(p,"name",100);key=self.portable_key(p.get("networkKey",w));merge=p.get("merge",False)
        nodes,edges=(p[k] for k in ("nodes","edges"))
        if any(not isinstance(a,list) for a in (nodes,edges)) or len(nodes)>MAX_NODES or len(edges)>MAX_EDGES:raise Invalid("Netz zu groß.")
        with self.connection(True) as db:
            if merge:
                if self.network(db,w)["network_key"]!=key:raise Invalid("Netzschlüssel stimmt nicht.")
            else:self.insert_network(db,w,name,self.icon(p),key,5)
            added=set()
            for n in nodes:self.write_node(db,w,n);added.add(n["id"])
            for e in edges:self.link(db,w,e["source"],e["target"],e["kind"],merge,e.get("direction","directed"),e.get("id"))
            self.verify_limits(db,w);self.reconcile(db)
        return self.network_get(w)

    def suggestions(self,p):
        w=p.get("id");candidates=p.get("candidates");day=date.today().isoformat()
        if not isinstance(candidates,list) or len(candidates)>100:raise Invalid("Zu viele Vorschläge.")
        with self.connection(True) as db:
            count=self.count_for(db,w)
            members={r[0] for r in db.execute("SELECT id FROM network_nodes WHERE network_id=?",(w,))}
            row=db.execute("SELECT items FROM daily_suggestions WHERE network_id=? AND day=?",(w,day)).fetchone()
            selected=list(dict.fromkeys(c for c in load(row[0]) if c in members))[:count] if row else []
            enrolled={r[0] for r in db.execute("SELECT anchor FROM learning_groups UNION SELECT character FROM known_notes")}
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
            if version not in (1,2,3,4,5,6):raise Invalid("Datenbankversion nicht kompatibel.")
            if db.execute("PRAGMA integrity_check").fetchone()[0]!="ok":raise Invalid("Datenbank beschädigt.")
            if db.execute("SELECT 1 FROM sqlite_master WHERE type IN ('trigger','view')").fetchone():raise Invalid("Unerwartete Datenbankstruktur.")
            required={"meta","cards","reviews","legacy_assessments","legacy_events","legacy_queue"}
            if version<6:required|={"notes","assets"}
            if version>=5:required|={"relations","study_items","learning_groups","capsule_preferences"}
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
                if not (re.fullmatch(r"n_[a-f0-9]{32}",c) or (w=="kanji" and c in self.characters)) or w not in networks:raise Invalid("Ungültige Note.")
                self.field(dict(r),"anchor",160);self.portable_key(r["note_key"])
                if any(not isfinite(r[k]) or abs(r[k])>100000 for k in ("x","y","z")):raise Invalid("Ungültige Position.")
                allowed.add(c)
            for w in networks:self.verify_limits(db,w)
            if db.execute("SELECT 1 FROM relations e JOIN network_nodes s ON s.id=e.source JOIN network_nodes t ON t.id=e.target WHERE s.network_id<>t.network_id OR e.source=e.target OR e.direction NOT IN ('directed','undirected')").fetchone():raise Invalid("Ungültige Beziehung.")
            study_ids={r[0] for r in db.execute("SELECT id FROM study_items")}
            for t in ("cards","known_notes","reviews","legacy_assessments","legacy_queue"):
                for r in db.execute("SELECT DISTINCT character FROM "+t):
                    if r[0] not in allowed and not (t in ("cards","reviews") and r[0] in study_ids):raise Invalid("Unbekannte Note im Backup.")
            for r in db.execute("SELECT fsrs FROM cards"):Card.from_json(r[0])
            self.count_for(db,"kanji")
            if db.execute("PRAGMA foreign_key_check").fetchone():raise Invalid("Ungültige Datenbankbeziehungen.")
            db.commit()
        previous=self.path.with_name("kanji_atlas.previous.sqlite3")
        self.backup(previous)
        os.replace(source,self.path)
        return dict(ok=True)
