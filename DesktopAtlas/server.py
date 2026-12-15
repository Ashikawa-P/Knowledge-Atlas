#!/usr/bin/env python3
"""Run locally: python server.py. No installed third-party packages required."""
from __future__ import annotations
import argparse
import base64
import getpass
import hmac
import json
import os
import tempfile
import sqlite3
import threading
import webbrowser
import sys
import shutil
import subprocess
from contextlib import contextmanager
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from atlas_store import AtlasStore, Conflict, Invalid, ROOT

DIST=ROOT/"assets"
MAX_BODY=210*1024*1024
class AtlasServer(ThreadingHTTPServer):
    daemon_threads=True
    def __init__(self,address,store,password=None,allowed_hosts=None):
        self.store=store
        self.operations=threading.RLock()
        self.password=password
        self.allowed_hosts=set(allowed_hosts or ())
        super().__init__(address,AtlasHandler)

class AtlasHandler(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs):super().__init__(*args,directory=str(DIST),**kwargs)
    def log_message(self,fmt,*args):
        # Never log personal notes, passwords or request bodies.
        super().log_message(fmt,*args)
    def end_headers(self):
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Referrer-Policy","no-referrer")
        self.send_header("X-Frame-Options","DENY")
        self.send_header("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
        self.send_header("Cache-Control","no-store")
        super().end_headers()
    def json(self,value,status=200):
        raw=json.dumps(value,ensure_ascii=False).encode("utf-8")
        self.send_response(status);self.send_header("Content-Type","application/json; charset=utf-8")
        self.send_header("Content-Length",str(len(raw)));self.end_headers();self.wfile.write(raw)
    def authorize(self,write=False):
        host=self.headers.get("Host","")
        try:
            hostname=urlsplit("//"+host).hostname
        except ValueError:hostname=None
        if hostname not in self.server.allowed_hosts:
            self.json({"error":"Host nicht zugelassen."},403);return False
        if self.server.password is not None:
            expected="Basic "+base64.b64encode(("atlas:"+self.server.password).encode()).decode()
            if not hmac.compare_digest(self.headers.get("Authorization","").encode("utf-8"),expected.encode("utf-8")):
                self.send_response(401);self.send_header("WWW-Authenticate",'Basic realm="Kanji Atlas"');self.send_header("Content-Length","0");self.end_headers();return False
        origin=self.headers.get("Origin")
        if write and (self.headers.get("X-Atlas-Request")!="1" or (origin and origin not in ("http://"+host,"https://"+host)) or self.headers.get("Sec-Fetch-Site") in ("cross-site","same-site")):
            self.json({"error":"Fremde Schreibanfrage blockiert."},403);return False
        return True
    def params(self):
        u=urlsplit(self.path);q=parse_qs(u.query)
        return u.path,lambda k:q.get(k,[""])[0]
    def body(self,limit=MAX_BODY):
        try:n=int(self.headers.get("Content-Length","-1"))
        except ValueError:raise Invalid("Ungültige Anfrage.")
        if not 0<=n<=limit:raise Invalid("Anfrage zu groß oder Länge fehlt.")
        self.connection.settimeout(30)
        raw=self.rfile.read(n)
        if len(raw)!=n:raise Invalid("Unvollständige Anfrage.")
        return raw
    def payload(self,limit=MAX_BODY):
        if self.headers.get_content_type()!="application/json":raise Invalid("JSON erforderlich.")
        try:return json.loads(self.body(limit))
        except (UnicodeDecodeError,json.JSONDecodeError) as exc:raise Invalid("Ungültiges JSON.") from exc
    def api(self,write=False):
        with self.server.operations:return self.dispatch(write)
    def dispatch(self,write=False):
        path,q=self.params();s=self.server.store
        try:
            if not write:
                if path=="/api/state":return self.json(s.state())
                if path=="/api/networks":return self.json(s.networks())
                if path=="/api/network":return self.json(s.network_get(q("id")))
                if path=="/api/network/key":return self.json(s.by_key(q("key")))
                if path=="/api/notebook":return self.json(s.note_get(q("character")))
                if path=="/api/notebook/all":return self.json(s.note_all())
                if path=="/api/asset":
                    mime,raw=s.get_asset(q("character"),q("name"))
                    self.send_response(200);self.send_header("Content-Type",mime);self.send_header("Content-Length",str(len(raw)));self.end_headers();self.wfile.write(raw);return
                if path=="/api/backup":
                    with tempfile.TemporaryDirectory() as tmp:
                        target=Path(tmp)/"kanji_atlas.sqlite3";s.backup(target)
                        self.send_response(200);self.send_header("Content-Type","application/vnd.sqlite3");self.send_header("Content-Disposition",'attachment; filename="kanji_atlas.sqlite3"');self.send_header("Content-Length",str(target.stat().st_size));self.end_headers()
                        with target.open("rb") as f:
                            while chunk:=f.read(1024*1024):self.wfile.write(chunk)
                    return
            else:
                if path=="/api/asset":
                    return self.json(s.put_asset(q("character"),q("name"),q("type"),self.body(12*1024*1024)))
                if path=="/api/restore":
                    try:n=int(self.headers.get("Content-Length","-1"))
                    except ValueError:raise Invalid("Ungültige Dateigröße.")
                    if not 16<=n<=1024*1024*1024:raise Invalid("Ungültige Datenbankgröße (maximal 1 GB).")
                    fd,name=tempfile.mkstemp(prefix="restore-",suffix=".sqlite3",dir=s.path.parent)
                    temp=Path(name)
                    try:
                        with os.fdopen(fd,"wb") as out:
                            self.connection.settimeout(120)
                            remaining=n
                            while remaining:
                                chunk=self.rfile.read(min(remaining,1024*1024))
                                if not chunk:raise Invalid("Unvollständige Datei.")
                                out.write(chunk);remaining-=len(chunk)
                            out.flush();os.fsync(out.fileno())
                        with temp.open("rb") as f:
                            if f.read(16)!=b"SQLite format 3\0":raise Invalid("Keine SQLite-Datei.")
                        return self.json(s.restore(temp))
                    finally:temp.unlink(missing_ok=True)
                data=self.payload(MAX_BODY if path in ("/api/notebook/merge","/api/networks/import") else 20*1024*1024)
                if not isinstance(data,dict):raise Invalid("Ungültige Anfrage.")
                if path=="/api/networks/create":return self.json(s.create_network(data))
                if path=="/api/networks/edit":return self.json(s.edit_network(data))
                if path=="/api/networks/delete":return self.json(s.delete_network(data))
                if path=="/api/network/node":return self.json(s.save_node(data))
                if path=="/api/network/delete-node":return self.json(s.delete_node(data))
                if path=="/api/networks/import":return self.json(s.import_deck(data))
                if path=="/api/known":return self.json(s.mark_known(data))
                if path=="/api/suggestions":return self.json(s.suggestions(data))
                if path=="/api/enroll":return self.json(s.enroll(data.get("character")))
                if path=="/api/suspend":return self.json(s.suspend(data.get("character"),data.get("suspended")))
                if path=="/api/review":return self.json(s.review(data.get("character"),data.get("rating"),data.get("revision"),data.get("requestId")))
                if path=="/api/legacy/import":return self.json(s.legacy_import(data))
                if path=="/api/note":return self.json(s.put_note(data))
                if path=="/api/asset/delete":return self.json(s.delete_asset(data.get("character"),data.get("name")))
                if path=="/api/notebook/merge":return self.json(s.merge_notes(data))
            return self.json({"error":"Unbekannter Endpunkt."},404)
        except Conflict as exc:return self.json({"error":str(exc)},409)
        except (Invalid,ValueError,TypeError,KeyError,AttributeError,sqlite3.Error) as exc:return self.json({"error":str(exc)},400)
        except (BrokenPipeError,ConnectionResetError):return
        except Exception as exc:
            self.log_error("API error: %s",type(exc).__name__)
            return self.json({"error":"Speichern oder Laden fehlgeschlagen. Serverprotokoll prüfen."},500)
    def do_GET(self):
        if not self.authorize():return
        if urlsplit(self.path).path.startswith("/api/"):return self.api()
        return super().do_GET()
    def do_POST(self):
        if self.authorize(write=True):return self.api(True)
    def do_HEAD(self):
        if self.authorize():return super().do_HEAD()
    def list_directory(self,path):
        self.send_error(404);return None

@contextmanager
def instance_lock(data_dir):
    data_dir.mkdir(parents=True,exist_ok=True)
    with (data_dir/".atlas.lock").open("a+b") as f:
        f.seek(0,2)
        if f.tell()==0:f.write(b"0");f.flush()
        f.seek(0)
        try:
            if os.name=="nt":
                import msvcrt
                msvcrt.locking(f.fileno(),msvcrt.LK_NBLCK,1)
            else:
                import fcntl
                fcntl.flock(f.fileno(),fcntl.LOCK_EX|fcntl.LOCK_NB)
        except OSError as exc:raise Invalid("Knowledge Atlas läuft bereits mit diesem Datenordner.") from exc
        try:yield
        finally:
            f.seek(0)
            if os.name=="nt":msvcrt.locking(f.fileno(),msvcrt.LK_UNLCK,1)
            else:fcntl.flock(f.fileno(),fcntl.LOCK_UN)

def open_gui(url):
    # System browser app window when supported; regular default browser otherwise.
    candidates=["chromium","chromium-browser","google-chrome","microsoft-edge","msedge"]
    if os.name=="nt":
        candidates.extend(str(Path(os.environ.get(k,"C:/Program Files"))/relative)
            for k in ("ProgramFiles","ProgramFiles(x86)")
            for relative in ("Microsoft/Edge/Application/msedge.exe","Google/Chrome/Application/chrome.exe"))
    for name in candidates:
        exe=shutil.which(name)
        if exe:
            try:subprocess.Popen([exe,"--app="+url],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL);return
            except OSError:pass
    webbrowser.open(url,new=1)

def main():
    p=argparse.ArgumentParser(description="Knowledge Atlas 1.0.0 — portable Offline-Anwendung")
    p.add_argument("--port",type=int,default=0,help="Local port (0 selects a free port)")
    p.add_argument("--data-dir",type=Path,default=ROOT/"data")
    p.add_argument("--no-browser",action="store_true")
    args=p.parse_args()
    graph=json.loads((DIST/"graph.json").read_text(encoding="utf-8"))
    with instance_lock(args.data_dir):
        store=AtlasStore(args.data_dir/"kanji_atlas.sqlite3",(n["c"] for n in graph["nodes"]))
        server=AtlasServer(("127.0.0.1",args.port),store,None,{"127.0.0.1","localhost"})
        url=f"http://127.0.0.1:{server.server_port}/"
        print(f"Knowledge Atlas 1.0.0: {url}",flush=True)
        print(f"Datenbank: {store.path}",flush=True)
        print("Dieses Fenster geöffnet lassen. Strg+C beendet Knowledge Atlas.",flush=True)
        if not args.no_browser:threading.Thread(target=lambda:open_gui(url),daemon=True).start()
        try:server.serve_forever()
        except KeyboardInterrupt:pass
        finally:server.server_close()
if __name__=="__main__":
    try:main()
    except (Invalid,OSError,RuntimeError) as e:
        print("Knowledge Atlas: "+str(e),file=sys.stderr,flush=True);sys.exit(1)
