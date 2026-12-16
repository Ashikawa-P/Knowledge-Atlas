"""Build the graph from canonical KanjiVG stroke groups and reviewed visual overrides.

python build_data.py                       # rebuild edges from bundled source snapshot, stdlib only
python build_data.py --source kanjivg.whl   # regenerate snapshot from upstream ZIP/wheel
python build_data.py --layout              # optional new 3D layout (requires NumPy/SciPy)
"""
import argparse
from collections import defaultdict, Counter
import hashlib
import json
from pathlib import Path
import xml.etree.ElementTree as ET
import zipfile

ROOT = Path(__file__).resolve().parent
NS = '{http://kanjivg.tagaini.net}'
def tag(e): return e.tag.rsplit('}', 1)[-1]
def attr(e, name): return e.get(NS + name)
def strokes(e): return sum(tag(x) == 'path' for x in e.iter())
def dump(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')

def frontier(c, root):
    """Only direct named groups; never promote a nested group's children to its parent."""
    total = strokes(root)
    groups = []
    def visit(e):
        glyph = attr(e, 'element')
        count = strokes(e)
        if glyph and len(glyph) == 1 and glyph != c and 0 < count < total:
            groups.append((glyph, count, attr(e,'part'), attr(e,'number'), attr(e,'original')))
            return
        for child in e:
            if tag(child) == 'g': visit(child)
    visit(root)
    parts = {}
    # Split stroke groups with the same element/occurrence are one component, not repetitions.
    for glyph, count, part, number, original in groups:
        row = parts.setdefault(glyph, {'c': glyph, 'count': 0, 'strokes': 0, 'originals': []})
        row['strokes'] += count
        if not part or part == '1': row['count'] += 1
        if original and len(original) == 1 and original not in (glyph, c) and original not in row['originals']:
            row['originals'].append(original)
    for row in parts.values(): row['count'] = max(row['count'], 1)
    return total, list(parts.values())

def signature(total, parts):
    return total, tuple(sorted((p['c'], p['count'], p['strokes']) for p in parts))

def extract_snapshot(path, chars):
    known = set(chars)
    records, contexts, aliases = {}, defaultdict(list), set()
    with zipfile.ZipFile(path) as z:
        entry = next(n for n in z.namelist() if n.endswith('kanji/04e00.svg'))
        prefix = entry.rsplit('/',1)[0] + '/'
        for c in chars:
            try: root = ET.fromstring(z.read(prefix + f'{ord(c):05x}.svg'))
            except KeyError: continue
            r = next(x for x in root if x.get('id','').startswith('kvg:StrokePaths'))
            total, parts = frontier(c,r)
            if any(p['c'] not in known for p in parts):
                raise ValueError(f'New component outside stable node set: {c} {parts}')
            records[c] = {'source':'canonical', 'strokes':total, 'parts':parts}
            for e in r:
                if attr(e,'element') == c:
                    original = attr(e,'original')
                    if original in known and original != c:
                        aliases.add(tuple(sorted((c, original))))
            for group in r.iter():
                g = attr(group,'element')
                if g not in known or g == c or any(attr(group,a) for a in ('part','partial','variant','original')):
                    continue
                t, p = frontier(g,group)
                if p and all(x['c'] in known for x in p) and sum(x['strokes'] for x in p) == t:
                    contexts[g].append((c,t,p))
    missing = [c for c in chars if c not in records]
    for c in missing:
        options = defaultdict(list)
        for host,t,p in contexts[c]: options[signature(t,p)].append((host,t,p))
        # Accept only repeated and unambiguous complete observations. Do not use an
        # arbitrarily selected host glyph's incomplete or variant-specific stroke groups.
        if len(options) == 1:
            values = next(iter(options.values()))
            hosts = sorted({h for h,_,_ in values})
            if len(hosts) >= 2:
                _,t,p = values[0]
                # Context-derived edges do not inherit semantic/original annotations.
                for row in p: row['originals'] = []
                records[c] = {'source':'consensus','strokes':t,'parts':p,'evidence':hosts}
                continue
        records[c] = {'source':'unknown','strokes':None,'parts':[]}
    return {'upstream':path.name,'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),
            'records':records,'aliases':sorted(aliases),'missingCanonical':missing}

def build(graph, snapshot, overrides, layout=False):
    nodes = graph['nodes']; chars = [n['c'] for n in nodes]; ix = {c:i for i,c in enumerate(chars)}
    records = json.loads(json.dumps(snapshot['records']))
    if set(records) != set(chars): raise ValueError('Source does not match stable node set.')
    for c, override in overrides['decompositions'].items():
        if c not in ix: raise ValueError(f'Unknown override glyph: {c}')
        parts = [{'c':g,'count':n,'strokes':s,'originals':[]} for g,n,s in override['parts']]
        if any(p['c'] not in ix for p in parts) or (sum(p['strokes'] for p in parts) != override['strokes'] and not (override.get('base') and not parts)):
            raise ValueError(f'Invalid override: {c}')
        records[c] = {'source':'manual','parts':parts,'strokes':override['strokes'],
                      'reason':override['reason'],'evidence':override.get('evidence',[]),'base':override.get('base',False),'allowReducedParts':override.get('allowReducedParts',[])}
    adjacency = {c:set() for c in chars}
    rejected = []
    def reaches(start,target):
        seen=set(); stack=[start]
        while stack:
            node=stack.pop()
            if node == target: return True
            if node not in seen:
                seen.add(node); stack.extend(adjacency[node]-seen)
        return False
    rank={'manual':0,'canonical':1,'consensus':2,'unknown':3}
    for c in sorted(chars,key=lambda c:(rank[records[c]['source']],records[c]['strokes'] or 0,c)):
        r=records[c]; kept=[]
        for p in r['parts']:
            g=p['c']; s=records[g]['strokes']
            if g == c or reaches(g,c) or (s is not None and r['strokes'] is not None and s >= r['strokes'] and g not in r.get('allowReducedParts',[])):
                rejected.append({'parent':c,'child':g,'reason':'cycle or non-decreasing standalone stroke count'})
                r.setdefault('excluded',[]).append(g)
                continue
            adjacency[c].add(g); kept.append(p)
        r['parts']=kept
        r['covered']=sum(p['strokes'] for p in kept)
        r['status']=('unknown' if r['source']=='unknown' else 'partial' if r['covered']<r['strokes'] and (kept or (r['source']!='canonical' and not r.get('base'))) else 'base' if not kept else 'complete')
        if not kept and any(a['parent']==c for a in rejected): r['status']='partial'
    edges=sorted([ix[c],ix[g]] for c,children in adjacency.items() for g in children)
    aliases={tuple(sorted(a)) for a in snapshot['aliases']+overrides['formAliases'] if len(a)==2 and all(g in ix for g in a) and a[0]!=a[1]}
    aliases-={tuple(sorted(a)) for a in overrides.get('excludedFormAliases',[])}
    variants=sorted([min(ix[a],ix[b]),max(ix[a],ix[b])] for a,b in aliases)
    out={**graph,'edges':edges,'variants':variants,'decompositions':records,
         'missingJoyo':[c for c in snapshot['missingCanonical'] if nodes[ix[c]]['j']],
         'missingComponent':[c for c in snapshot['missingCanonical'] if not nodes[ix[c]]['j']],
         'source':'KanjiVG '+snapshot['upstream']+' (canonical) + reviewed visual overrides',
         'structureStats':{'status':dict(Counter(r['status'] for r in records.values())),
                           'source':dict(Counter(r['source'] for r in records.values())),
                           'rejected':rejected}}
    if layout:
        import numpy as np
        from scipy.spatial import cKDTree
        p=np.array([n['p'] for n in nodes],dtype=float)*.45
        a=np.array(edges+variants,dtype=int); degree=np.bincount(a.flatten(),minlength=len(nodes))
        for step in range(200):
            force=np.zeros_like(p); u,v=a.T
            delta=p[v]-p[u]; d=np.linalg.norm(delta,axis=1).clip(.05)
            target=8.5+.6*np.log1p(degree[u]+degree[v])
            f=delta*((d-target)/d*.035)[:,None]
            np.add.at(force,u,f); np.add.at(force,v,-f)
            close=cKDTree(p).query_pairs(14,output_type='ndarray')
            if len(close):
                u,v=close.T; delta=p[u]-p[v]; d=np.linalg.norm(delta,axis=1).clip(.08)
                f=delta*((14-d)/d*.052)[:,None]
                np.add.at(force,u,f); np.add.at(force,v,-f)
            force-=p*.0018; p+=np.clip(force,-4,4)*1.5*(1-step/250)
        p-=p.mean(axis=0); p=p/np.percentile(np.linalg.norm(p,axis=1),95)*100
        for n,position in zip(nodes,p): n['p']=[round(float(t),3) for t in position]
    return out

def main():
    parser=argparse.ArgumentParser(description=__doc__); parser.add_argument('--source',type=Path); parser.add_argument('--layout',action='store_true')
    args=parser.parse_args()
    target=ROOT/'dist/graph.json'; snapshot_path=ROOT/'graph_sources/kanjivg_records.json'
    graph=json.loads(target.read_text())
    if args.source: dump(snapshot_path,extract_snapshot(args.source,[n['c'] for n in graph['nodes']]))
    source=json.loads(snapshot_path.read_text()); overrides=json.loads((ROOT/'graph_sources/overrides.json').read_text())
    out=build(graph,source,overrides,args.layout); dump(target,out)
    print(len(out['nodes']),'nodes;',len(out['edges']),'edges;',len(out['variants']),'variants;')
    print(json.dumps(out['structureStats'],ensure_ascii=False))
if __name__=='__main__': main()
