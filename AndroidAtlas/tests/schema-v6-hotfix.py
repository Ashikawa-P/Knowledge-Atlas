"""Regression for SQL statements that return rows during the Android migration.
Uses SQLite locally; it does not replace testing on Android itself.
"""
from pathlib import Path
import re
import sqlite3

root = Path(__file__).resolve().parents[1]
java = (root / 'src/org/gabriel/kanjiatlas/AtlasDb.java').read_text()
schema = (root / 'assets/schema.sql').read_text()
bootstrap = re.search(r'if\(version<6\)\{(.*?)scheduler\(\);study.seed', java, re.S).group(1)
assert 'query("PRAGMA secure_delete=ON")' in bootstrap
assert 'sql("PRAGMA secure_delete=ON")' not in bootstrap
assert 'study.seed(version);db.setVersion(6);db.setTransactionSuccessful()' in java

def exec_only(db, sql):
    cur = db.execute(sql)
    assert cur.description is None, f'Row-producing SQL passed to execSQL: {sql}'

def migrate(db, fail=False):
    version = db.execute('PRAGMA user_version').fetchone()[0]
    db.execute('BEGIN')
    try:
        for stmt in schema.split(';'):
            if stmt.strip() and not stmt.strip().upper().startswith('PRAGMA USER_VERSION'):
                exec_only(db, stmt)
        if version < 6:
            assert db.execute('PRAGMA secure_delete=ON').fetchone() == (1,)
            for stmt in re.findall(r'\bsql\("([^"]+)"\)', bootstrap):
                exec_only(db, stmt)
        if fail:
            raise RuntimeError('simulated migration interruption')
        exec_only(db, 'PRAGMA user_version=6')
        db.commit()
    except Exception:
        db.rollback()
        raise

for version in (0, 5, 6):
    db = sqlite3.connect(':memory:', isolation_level=None)
    db.execute('PRAGMA foreign_keys=ON')
    if version:
        old_schema = schema.replace("'expression','relation','capsule','meaning'", "'expression','relation','capsule'") if version == 5 else schema
        db.executescript(old_schema)
        db.execute(f'PRAGMA user_version={version}')
        db.execute("INSERT INTO networks VALUES ('test','Test','2026-01-01','T','test',5)")
        db.execute("INSERT INTO network_nodes VALUES ('n','test','Ausdruck','Bedeutung',0,0,0,'n')")
        db.execute("INSERT INTO cards(character,fsrs,enrolled_at) VALUES ('n','{}','2026-01-01')")
        if version == 5:
            db.execute("CREATE TABLE notes(character TEXT PRIMARY KEY, markdown TEXT)")
            db.execute("INSERT INTO notes VALUES ('n','Alt')")
            db.execute("CREATE TABLE assets(character TEXT, data BLOB)")
    try:
        migrate(db, fail=True)
    except RuntimeError:
        pass
    assert db.execute('PRAGMA user_version').fetchone()[0] == version
    migrate(db)
    assert db.execute('PRAGMA user_version').fetchone()[0] == 6
    assert db.execute("SELECT COUNT(*) FROM sqlite_master WHERE name IN ('notes','assets')").fetchone()[0] == 0
    assert db.execute('PRAGMA foreign_key_check').fetchall() == []
    if version:
        assert db.execute("SELECT count(*) FROM cards WHERE character='n'").fetchone()[0] == 1
        db.execute("INSERT INTO study_items VALUES ('m','n',NULL,NULL,'meaning')")
    print(f'PASS: schema {version} → 6, rollback and compatible SQL')
