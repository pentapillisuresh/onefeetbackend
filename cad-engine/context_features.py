"""Separate visual geometry from saleable inventory; never modify plot extraction."""
import re
from shapely.geometry import Polygon, Point, mapping
from shapely.ops import unary_union

def visual_context(model, candidates, context_lines, bounds):
    x0,y0,x1,y1=bounds
    labels=[]
    for e in model:
        if e.dxftype() not in ('TEXT','MTEXT'):
            continue
        t=(e.dxf.text if e.dxftype()=='TEXT' else e.plain_text()).strip()
        t=' '.join(t.split())
        if not t or len(t)>120:
            continue
        p=e.dxf.insert
        if not (x0<=p.x<=x1 and y0<=p.y<=y1):
            continue
        kind=('road' if re.search(r'\broad\b',t,re.I) else
              'park' if re.search(r'\b(park|open space|garden)\b',t,re.I) else
              'utility' if re.search(r'\b(utility|amenit(?:y|ies)|mixed land use|bulk land)\b',t,re.I) else
              'dimension' if re.fullmatch(r"[\d.]+\s*['’]?\s*[xX×]\s*[\d.]+\s*['’]?",t) else None)
        if kind:
            labels.append(dict(id='label-'+e.dxf.handle,text=t,point=[p.x,p.y],kind=kind))
    regions=[]
    # Existing unnumbered candidates can be explicitly classified by the reviewer.
    for c in candidates:
        if c['number'] or c['labels']:
            continue
        regions.append(dict(id='candidate-'+str(c['id']),geometry=c['geometry'],point=c['point'],suggested='none',source='Unnumbered plot-layer block',candidateId=c['id']))
    # Only closed, valid original context rings. No synthetic closure.
    seen=set()
    for i,line in enumerate(context_lines):
        if len(line)<4 or line[0]!=line[-1]:
            continue
        p=Polygon(line)
        if not p.is_valid or p.area<=1:
            continue
        key=p.normalize().wkb
        if key in seen: continue
        seen.add(key)
        pos=p.representative_point()
        inside=[l for l in labels if p.covers(Point(l['point'])) and l['kind']!='dimension']
        suggestion=inside[0]['kind'] if inside and len({l['kind'] for l in inside})==1 else 'none'
        regions.append(dict(id='context-'+str(i),geometry=mapping(p),point=[pos.x,pos.y],suggested=suggestion,source='Closed context ring',label=inside[0]['text'] if inside else ''))
    # A large closed outline containing virtually all extracted plots is a possible site boundary.
    # This is only a suggestion; the reviewer must confirm it.
    for region in regions:
        if not region['id'].startswith('context-'): continue
        from shapely.geometry import shape
        p=shape(region['geometry'])
        if p.area>(x1-x0)*(y1-y0)*.25 and sum(p.covers(Point(c['point'])) for c in candidates)>=.9*len(candidates):
            region['suggested']='boundary'
            region['label']='Site boundary'
    return regions[:2000],labels[:2000]
