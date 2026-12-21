# Reads the real UC workbooks (Jan 2026 - Jan 2027) and writes src/data/real-uc.json. Run: python3 -I scripts/import-real-uc.py
# Input folders are passed as constants below; the output holds real names (private repository, Klemen's decision 21. 12. 2026).
import openpyxl, json, re, collections, glob, os
ZIP='/tmp/z26/urniki-jan-maj-2026/UC/'; PF='/mnt/project-files/'
FILES={'2026-01':ZIP+'Razpored UC 01 JANUAR 2026.xlsx','2026-02':ZIP+'Razpored UC 02 FEBRUAR 2026.xlsx','2026-03':ZIP+'Razpored UC 03 MAREC 2026.xlsx',
'2026-04':ZIP+'Razpored UC 04 APRIL 2026.xlsx','2026-05':ZIP+'Razpored UC 05 MAJ 2026.xlsx','2026-06':PF+'Razpored UC 06 JUNIJ 2026.xlsx','2026-07':PF+'Razpored UC 07 JULIJ 2026.xlsx',
'2026-08':PF+'Razpored UC 08 AVGUST 2026.xlsx','2026-09':PF+'Razpored UC 09 SEPTEMBER 2026.xlsx','2026-10':PF+'Razpored UC 10 OKTOBER 2026.xlsx','2026-11':PF+'Razpored UC 11 NOVEMBER 2026.xlsx',
'2026-12':PF+'Razpored UC 12 DECEMBER 2026.xlsx','2027-01':PF+'Razpored UC 01 JANUAR 2027.xlsx'}
KNOWN={'BD1','BD2','BD3','BD4','BN1','BN2','PA1D','PA2D','PAN','POD','MOP','MK','ADM','V','BD-8','D','DD','N','LD','SI','KU','BS','PT','ŠD','SV','PA1N','PON','MOPD'}
CAT={'SPECIALISTI':'specialist','SPECIALIZANTI':'specializant','GOSTUJOČI':'guest'}
def norm(n): return re.sub(r'\s+',' ',str(n).strip()).casefold()
def slug(n):
    t=norm(n).translate(str.maketrans('čšžćđ','cszcd'))
    return re.sub(r'[^a-z0-9]+','_',t).strip('_')
import re as _r
def _clean(n): return _r.sub(r"\(.*?\)|\('[^ ]*|\bUM\b|[()']",' ',str(n))
TITLES={'dr','doc','prof','asist','izr','red','mag','(s)','s','dr.','prof.'}
ALIAS={'trneska':'treneska'}
def toks(n):
    t=[x for x in re.sub(r'\s+',' ',_clean(str(n).replace(',',' ')).strip()).split(' ') if x and not x.endswith('.') and x.lower() not in TITLES]
    return [ALIAS.get(x.lower().translate(str.maketrans('čšžćđ','cszcd')),x.lower().translate(str.maketrans('čšžćđ','cszcd'))) for x in t]
def swap(n):
    p=[t for t in re.sub(r'\s+',' ',_clean(str(n).replace(',',' ')).strip()).split(' ') if t and not t.lower().endswith('.')]
    return ' '.join(p[1:]+p[:1]) if len(p)>1 else p[0]
ids=[]  # list of token frozensets seen so far, merged when one is a subset of another with >=2 shared tokens
def canon(n):
    t=frozenset(toks(n))
    for e in ids:
        if t==e[0] or (len(t&e[0])>=2 and (t<=e[0] or e[0]<=t)):
            if len(t)>len(e[0]): e[0]=t; e[1]='_'.join(sorted(t))
            return e[1]
    ids.append([t,'_'.join(sorted(t))]); return ids[-1][1]
persons={}; months={}; dropped=collections.Counter()
for ym,f in FILES.items():
    wb=openpyxl.load_workbook(f,data_only=True); months[ym]={}
    for sheet,cat in CAT.items():
        ws=wb[sheet]
        for r in range(6,ws.max_row+1):
            v=ws.cell(r,2).value
            if v is None or not str(v).strip():
                if r>6 and any(ws.cell(r2,2).value for r2 in (r+1,)): continue
                break
            n=str(v).strip()
            if n.upper().startswith(('ŠTEV','LEGEND','PREDSTOJNIK')): break
            k=canon(n); cells={}
            for d in range(1,32):
                c=ws.cell(r,2+d).value
                if c is None: continue
                s=str(c).strip().upper().replace(' ','')
                if not s: continue
                if s in KNOWN: cells[str(d)]=s
                else: dropped[s]+=1
            p=persons.setdefault(k,{'id':k,'sheetName':n,'category':cat,'display':None,'pct':None,'first':ym})
            p['category']=cat
            disp=ws.cell(r,37).value
            if cat!='guest' and disp and isinstance(disp,str) and len(disp)>3 and not disp.isdigit(): p['display']=re.sub(r'\s+',' ',disp.strip())
            pc=ws.cell(r,38).value if cat=='specialist' else None
            if isinstance(pc,(int,float)) and pc>10: p['pct']=float(pc)
            months[ym].setdefault(k,{}).update(cells)
out={'persons':[],'months':months}
for k,p in persons.items():
    out['persons'].append({'id':k,'displayName':swap(p['sheetName']),'category':p['category'],'pct':p['pct'] or 100.0,'first':p['first']})
os.makedirs('/home/user/ukc-urnik/src/data',exist_ok=True)
json.dump(out,open('/home/user/ukc-urnik/src/data/real-uc.json','w'),ensure_ascii=False,separators=(',',':'))
print(len(out['persons']),'persons',{m:len(x) for m,x in months.items()}); print('dropped',dropped.most_common(15))
print(collections.Counter(p['category'] for p in out['persons']))
print([p for p in out['persons'] if 'stojni' in p['id'] or 'golc' in p['id']])
