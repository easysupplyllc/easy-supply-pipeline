"""Private opportunity ranking. Only neutral, version-bound ordinals leave the runner."""
import hashlib,json,re,subprocess
from datetime import date,datetime
from pathlib import Path
from zoneinfo import ZoneInfo
import batch,capabilities

HERE=Path(__file__).resolve().parent
def packed(x):return json.dumps(x,sort_keys=True,separators=(',',':'),allow_nan=False)
def fingerprint(x):return hashlib.sha256(packed(x).encode()).hexdigest()

def init(db):
    db.executescript("""
    CREATE TABLE IF NOT EXISTS preferences(name TEXT PRIMARY KEY,value TEXT);
    CREATE TABLE IF NOT EXISTS sourcing_reviews(project TEXT,revision TEXT,market TEXT,record TEXT,PRIMARY KEY(project,revision,market));
    CREATE TABLE IF NOT EXISTS scores(project TEXT PRIMARY KEY,inputs TEXT,assessment TEXT);
    """)

def terms(db):
    return {k:json.loads(v) for k,v in db.execute('SELECT name,value FROM preferences')}

def scope(p):
    return sorted({f['sha256'] for f in p.get('files',[]) if f.get('sourceCopy') is True and f.get('revision')==p.get('revision')})

def proof(p,review,policy,day):
    docs=scope(p)
    if not docs or not p.get('revision') or not policy.get('market') or not review:return 'unknown'
    if (review.get('market')!=policy['market'] or review.get('project')!=p['id'] or
        review.get('revision')!=p['revision'] or review.get('inventory')!=docs or
        review.get('sha256') not in docs or not str(review.get('page') or '').strip() or
        not str(review.get('clause') or '').strip() or review.get('amendmentsChecked') is not True):
        return 'unknown'
    try:
        elapsed=(date.fromisoformat(day)-date.fromisoformat(review['checked'])).days
    except (KeyError,ValueError,TypeError):return 'unknown'
    if not 0<=elapsed<=7:return 'unknown'
    if review.get('allowed') is False:return 'restricted'
    if review.get('allowed') is True and all(review.get(k) is True for k in
        ('allItems','allSteps','reviewed','conditionsMet')):return 'confirmed'
    return 'unknown'

def fit(label,detail,policy):
    title=' '+re.sub('[^a-z0-9]+',' ',label.lower())+' '
    factors={}
    if not re.search('mini bulk|storage tanks|acid',title) and any(' '+k+' ' in title for k in policy.get('products',[])):factors['product']=20
    if re.search(r'\b(?:one (?:lot|item|product|line|sku|tied award)|single (?:line|item|sku|product))\b',detail,re.I):factors['scope']=10
    if re.search(r'\b(?:one|single) (?:[a-z]+ ){0,2}(?:delivery|drop|site|destination|location|warehouse)\b',detail,re.I):factors['destination']=10
    if re.search(r'\b(?:[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d{3,}) (?:[\w-]+ ){0,3}(?:each|sleeves|items|pieces|units|cases|panels|shirts|bags)\b',detail,re.I):factors['volume']=6
    for name,rx,cost in [('releases',r'weekly|monthly|as.needed|recurring|just.in.time|per release',12),
        ('service',r'backpacks?|mini.bulk|cleaning services|exact current|uniforms?|high.visibility',10),
        ('range',r'catalog|market basket|assortment|[5-9] lines|\d\d[- ]line|categories|blanket contract',14),
        ('operations',r'\b(?:installations?|maintenance|repair services|rental|staffing|construction|software|laundry services|uniform program)\b',18),
        ('locations',r'multiple sites|\b(?:[2-9]|\d{2,}|six|ten|sixteen) (?:[a-z]+ ){0,2}(?:locations|destinations|sites|schools|districts)|multi-site',12),
        ('sample',r'physical samples?|sealed original|labeled samples|sample (?:must|required|with)',8),
        ('constraints',r'exact (?:model|brand)|no substitutions|exclusive dealer|local fitting|brand.only|sole source',10)]:
        if re.search(rx,label+' '+detail,re.I):factors[name]=-cost
    return factors

def assessment(p,t,policy,review,day,hold=False):
    origin=proof(p,review,policy,day)
    facts=p.get('review') or {}
    detail=' '.join(str(x or '') for x in [p.get('detail'),facts.get('delivery'),facts.get('volume'),facts.get('exclusions')])
    reasons=fit(p['name'],detail,policy)
    if scope(p):reasons['originals']=5
    elif not p.get('fileCount') and not p.get('files'):reasons['missing packet']=-6
    if p.get('blocker'):reasons['access']=-7
    if p.get('stage')=='Research hold':reasons['research']=-10
    if t.get('origin')=='U.S. production only' and policy.get('market')!='US':origin='restricted'
    elif t.get('origin','').startswith(('Conditional','U.S. rule','Domestic preference','Domestic clause')):
        reasons['condition']=-12
    if hold or p.get('uncertain') or p.get('relatedProjects'):
        reasons['verify']=-5
        if origin=='confirmed':origin='recheck'
    elif t.get('origin')=='Overseas partners permitted' and origin=='unknown':
        origin='verify country'
    timing='verify'
    if t.get('stop') or t.get('timing','').startswith('No-go'):timing='rush'
    elif t.get('stock'):timing='stock'
    elif t.get('days'):timing='short' if t['days']<60 else 'compatible'
    elif t.get('business') and t['business']<=20:timing='short'
    elif t.get('fixed') and p.get('due'):
        available=(date.fromisoformat(t['fixed'])-date.fromisoformat(p['due'][:10])).days
        if available<60:timing='short'
        else:timing='check award date'
    if timing in ('short','stock'):reasons['schedule']=-22
    if timing=='compatible':reasons['schedule']=12
    group=4 if timing=='rush' else 3 if origin=='restricted' else 2 if timing in ('short','stock') else 0 if origin=='confirmed' else 0.5 if origin=='verify country' else 1
    return dict(group=group,score=sum(reasons.values()),origin=origin,timing=timing,factors=reasons,release=False)

def discovery(work,policy):
    rows=[]
    for index,j in enumerate(work['jobs']):
        if j['type'] not in ('screen','verify date') or j.get('project'):continue
        score=fit(j.get('label',''),'',policy)
        if j.get('feed')=='gc':score['index']=-8
        if batch.route(j):score['retrievable']=6
        if j.get('screeningRank',{}).get('evidence',{}).get('packet')=='retrieved':score['packet']=5
        due=j.get('due') or (j.get('opening') or '')[:10]
        if due and due<work['day']:continue
        rows.append(dict(index=index,key=j['key'],due=due,score=sum(score.values()),verify=True))
    return sorted(rows,key=lambda r:(r['due'] or '9999',-r['score'],r['index']))

def dependencies(db,review,day):
    # Linked evidence can invalidate a review. It can never grant permission.
    for link in review.get('dependsOn',[]):
        try:
            row=db.execute('SELECT payload FROM catalog WHERE id=?',(link['id'],)).fetchone()
            if not row:return False
            r=json.loads(row[0])
            if (fingerprint(r)!=link['recordDigest'] or r['revoked'] is not False or
                r['authenticated'] is not True or capabilities.instant(r['expires']).date()<=date.fromisoformat(day)):
                return False
        except (TypeError,ValueError,KeyError):return False
    return True

def rank(db,work,projects,choices,policy,rules):
    if not choices.get('enabled') or max((c['sequence'] for c in choices['choices']),default=0)!=work['decisionSequence']:
        raise ValueError('refresh decisions and queue together')
    selected={(c['id'],c['revision']):c['choice'] for c in choices['choices']}
    holds={j['project'] for j in work['jobs'] if j.get('project') and j['type'] in ('check source','missing','recheck')}
    if len(selected)!=len(choices['choices']):raise ValueError('duplicate decision')
    items=[]
    for p in projects['records']:
        ident=p['id']
        if (p['stage'] not in ('Active review','Research hold','Preparing','Sourcing') or p.get('parked') or
            p.get('groupedUnder') or (p.get('due') or '')[:10]<work['day'] or rules[ident].get('elapsed')):continue
        decision=selected.get((ident,p.get('revision')))
        if decision=='pass':continue
        record=db.execute('SELECT record FROM sourcing_reviews WHERE project=? AND revision=? AND market=?',
            (ident,p.get('revision'),policy.get('market'))).fetchone()
        review=json.loads(record[0]) if record else {}
        stale=not dependencies(db,review,max(work['day'],p['due'][:10]))
        a=assessment(p,rules[ident],policy,review,work['day'],ident in holds or stale or rules[ident].get('stale',False))
        if stale:a['renewEvidence']=True
        a.update(id=ident,revision=p.get('revision'),code=p['code'],due=p['due'],working=decision in ('produce','draft') or p['stage'] in ('Preparing','Sourcing'))
        items.append(a)
    items.sort(key=lambda a:(a['group'], -a['score'],a['due'],a['id']))
    db.execute('DELETE FROM scores')
    for i,a in enumerate(items,1):
        a['rank']=i
        db.execute('INSERT INTO scores VALUES (?,?,?)',(a['id'],fingerprint([policy,work['day'],a]),packed(a)))
    return items

def publishable(items,version):
    return dict(version=version,order=[{k:a[k] for k in ('id','revision','code','due')} for a in items])

def export(db,root,work,projects,choices,policy,watch=None):
    # Reuse the same deadline interpretations as the tracker, with no approval writes.
    js="""import {projects} from './src/pipeline.js'
import {sourcing} from './public/sourcing.js'
import {beforeCutoff} from './public/cutoff.js'
console.log(JSON.stringify([projects,Object.fromEntries(projects.records.map(p=>[p.id,{...sourcing(p),elapsed:!!p.due&&!p.uncertain&&!beforeCutoff(p.due)}]))]))"""
    pinned,rules=json.loads(subprocess.run(['node','--input-type=module','-e',js],cwd=HERE.parent,
        capture_output=True,text=True,check=True,timeout=30).stdout)
    if (pinned['version']!=projects['version'] or work['day']!=datetime.now(ZoneInfo('America/New_York')).date().isoformat() or
        {(p['id'],p.get('revision'),p.get('due')) for p in projects['records']}!={(p['id'],p.get('revision'),p.get('due')) for p in pinned['records']}):
        raise ValueError('refresh projects')
    for p in pinned['records']:
        rule=rules[p['id']]
        if rule.get('origin')=='Overseas partners permitted':
            rows=[r for r in (watch or {}).get('records',[]) if r.get('id')==p['id'] and r.get('revision')==p['revision']]
            rule['stale']=not any(r.get('hash')==rule['sourceHash'] for r in rows) or any(
                r.get('changed') or r.get('failed') is not False for r in rows)
    path=root/'sourcing-reviews.json'
    if path.exists():
        reviews=batch.load(path)
        if not isinstance(reviews,list):raise ValueError('expected complete review list')
        db.execute('DELETE FROM sourcing_reviews')
        for r in reviews:
            db.execute('INSERT INTO sourcing_reviews VALUES (?,?,?,?)',(r['project'],r['revision'],r['market'],packed(r)))
    items=rank(db,work,pinned,choices,policy,rules)
    batch.write(root/'order.json',publishable(items,pinned['version']))
    return items
