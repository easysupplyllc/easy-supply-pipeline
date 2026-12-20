"""Build the state and county geography index from the Census 2026 national file.

Supply the ZIP from https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2026_Gazetteer/2026_Gaz_counties_national.zip
County equivalents include independent cities and statistical areas. This is a
geography denominator, never evidence of a government or procurement authority.
"""
import csv, hashlib, io, json, re, sys, zipfile
from pathlib import Path

source = Path(sys.argv[1]).read_bytes()
if hashlib.sha256(source).hexdigest() != '6a99ca00efbc0be5112e225d4102704c51d5ce3b16e3afd6e4159460595fd12a':
    raise ValueError('Reconcile geography vintage and checksum before rebuilding')
with zipfile.ZipFile(io.BytesIO(source)) as archive:
    raw = archive.read(archive.namelist()[0]).decode('utf-8-sig')
states = {}
seen = set()
for row in csv.DictReader(io.StringIO(raw), delimiter='|'):
    state, code = row['USPS'], row['GEOID']
    if state == 'PR':
        continue
    if not re.fullmatch('[0-9]{5}',code) or code in seen or not row['NAME'].strip():
        raise ValueError('Invalid county')
    seen.add(code)
    states.setdefault(state, []).append([code,row['NAME']])
if len(states) != 51 or len(seen) != 3144:
    raise ValueError('Check state and county totals')
target = Path(__file__).resolve().parents[1] / 'src/counties.json'
target.write_text(json.dumps(states,sort_keys=True,ensure_ascii=False,separators=(',',':'))+'\n')
