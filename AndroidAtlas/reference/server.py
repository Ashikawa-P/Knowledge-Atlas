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
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from atlas_store import AtlasStore, Conflict, Invalid, ROOT

DIST=ROOT/"dist"
MAX_BODY=210*1024*1024
class AtlasServer(ThreadingHTTPServer):
    daemon_threads=True
    def __init__(self,address,store,password=None,allowed_hosts=None):
        self.store=store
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
        path,q=self.params();s=self.server.store
        try:
            if not write:
                if path=="/api/state":return self.json(s.state())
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
                data=self.payload(20*1024*1024 if path!="/api/notebook/merge" else MAX_BODY)
                if not isinstance(data,dict):raise Invalid("Ungültige Anfrage.")
                if path=="/api/enroll":return self.json(s.enroll(data.get("character")))
                if path=="/api/suspend":return self.json(s.suspend(data.get("character"),data.get("suspended")))
                if path=="/api/review":return self.json(s.review(data.get("character"),data.get("rating"),data.get("revision"),data.get("requestId")))
                if path=="/api/legacy/import":return self.json(s.legacy_import(data))
                if path=="/api/note":return self.json(s.put_note(data))
                if path=="/api/asset/delete":return self.json(s.delete_asset(data.get("character"),data.get("name")))
                if path=="/api/notebook/merge":return self.json(s.merge_notes(data))
            return self.json({"error":"Unbekannter Endpunkt."},404)
        except Conflict as exc:return self.json({"error":str(exc)},409)
        except (Invalid,ValueError,TypeError) as exc:return self.json({"error":str(exc)},400)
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

def main():
    p=argparse.ArgumentParser(description="Kanji Atlas — portable local FSRS application")
    p.add_argument("--host",default="127.0.0.1");p.add_argument("--port",type=int,default=8000)
    p.add_argument("--allow-host",action="append",default=[],help="Additional exact hostname or IP allowed in Host header")
    p.add_argument("--data-dir",type=Path,default=ROOT/"data")
    args=p.parse_args()
    password=None
    hosts={"localhost","127.0.0.1",args.host,*args.allow_host}
    if args.host not in ("127.0.0.1","localhost"):
        password=os.environ.get("KANJI_ATLAS_PASSWORD") or getpass.getpass("LAN-Passwort (Benutzer atlas): ")
        if len(password)<8:p.error("LAN-Passwort muss mindestens 8 Zeichen haben.")
        if args.host=="0.0.0.0" and not args.allow_host:p.error("Bei 0.0.0.0 zusätzlich --allow-host LAN-IP/HOST angeben.")
    graph=json.loads((DIST/"graph.json").read_text(encoding="utf-8"))
    store=AtlasStore(args.data_dir/"kanji_atlas.sqlite3",(n["c"] for n in graph["nodes"]))
    server=AtlasServer((args.host,args.port),store,password,hosts)
    print(f"Kanji Atlas v0.5.1: http://{args.host}:{server.server_port}",flush=True)
    print(f"Datenbank: {store.path}",flush=True)
    try:server.serve_forever()
    except KeyboardInterrupt:pass
    finally:server.server_close()
if __name__=="__main__":main()
