#!/usr/bin/env python3
"""Reads the first sheet of every "KONCNI razpored EzP-MK <mm> <month> <yyyy>.xlsx" and writes src/data/real-ezp.json:
{ "<yyyy-mm>": { "<person id>": { "where": "<Kje krožiš?>", "days": { "<d>": "<CODE>" } } } }.
Only rows of people who are already in src/data/real-uc.json are kept (matched by name); everybody else in the
workbook (trauma surgeons, their residents) is left out, their names never reach the app.
Codes are trimmed and upper-cased, nothing else is interpreted here (seed-real.ts decides what counts).
Run: python3 -I scripts/import-ezp-mk.py <folder with workbooks>"""
import glob, json, os, re, sys, unicodedata
import openpyxl

MONTHS = {'januar': 1, 'februar': 2, 'marec': 3, 'april': 4, 'maj': 5, 'junij': 6, 'julij': 7, 'avgust': 8,
          'september': 9, 'oktober': 10, 'november': 11, 'december': 12}
END = ('ŠTUDENTI', 'PA1D', 'PA2D', 'PAN', 'POD', 'MK', 'MOP', 'BACKUP')

HERE = os.path.dirname(os.path.abspath(__file__))

def tokens(name):
    plain = unicodedata.normalize('NFKD', name.lower().replace('đ', 'd')).encode('ascii', 'ignore').decode()
    return frozenset(t for t in re.split(r'[^a-z]+', plain) if len(t) > 1)

def matcher():
    with open(os.path.join(HERE, '..', 'src', 'data', 'real-uc.json'), encoding='utf-8') as f:
        known = {p['id']: tokens(p['displayName']) for p in json.load(f)['persons']}
    def match(name):
        # All name parts equal, else at least two in common, and only one such person.
        t = tokens(name)
        hit = [i for i, x in known.items() if x == t] or [i for i, x in known.items() if len(x & t) >= 2]
        return hit[0] if len(hit) == 1 else None
    return match

def main(folder):
    out = {}
    match = matcher()
    for path in sorted(glob.glob(os.path.join(folder, 'KONCNI razpored EzP-MK*.xlsx'))):
        m = re.search(r'(\d\d) (\w+) (\d{4})\.xlsx$', path)
        if not m or m.group(2).lower() not in MONTHS:
            print('skip', os.path.basename(path)); continue
        ym = f'{m.group(3)}-{MONTHS[m.group(2).lower()]:02d}'
        ws = openpyxl.load_workbook(path, data_only=True).worksheets[0]
        cols = {}
        for c in range(3, ws.max_column + 1):
            v = ws.cell(1, c).value
            if isinstance(v, (int, float)) and 1 <= int(v) <= 31 and int(v) not in cols.values():
                cols[c] = int(v)
        rows = {}
        for r in range(3, ws.max_row + 1):
            name = re.sub(r'\s+', ' ', str(ws.cell(r, 1).value or '')).strip()
            if name.upper().startswith(END):
                break
            if not name:
                continue
            days = {}
            for c, d in cols.items():
                v = ws.cell(r, c).value
                if v is None or not str(v).strip():
                    continue
                days[str(d)] = re.sub(r'\s+', ' ', str(v).strip().upper())
            where = re.sub(r'\s+', ' ', str(ws.cell(r, 2).value or '')).strip()
            pid = match(name)
            if pid and pid not in rows and days:
                rows[pid] = {'where': where, 'days': days}
        out[ym] = rows
        print(ym, len(rows), 'rows', len(cols), 'days')
    target = os.path.join(HERE, '..', 'src', 'data', 'real-ezp.json')
    with open(target, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))

if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else '.')
