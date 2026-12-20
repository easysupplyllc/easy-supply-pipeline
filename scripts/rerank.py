"""Private screening only. python scripts/rerank.py BATCH_ROOT < work-all.json

Place reviewed issuer.json alongside the manifest (same inputs as revisions.py).
Its optional observation must include revision from the matrix, verifiedAt (UTC
epoch seconds, after retrieval), sha256 of a controlling reference and locator.
Optional evidence: response, delivery, friction, units and uom. Re-using a
review never advances its date. No uploads or changes to queue permissions.
"""
from datetime import datetime, timedelta
import json
from pathlib import Path
import subprocess
import sys
from zoneinfo import ZoneInfo
from batch import digest, load, route
from revisions import matrix

ET = ZoneInfo('America/New_York')


def event_id(job):
    return digest(json.dumps([job['feed'],job['id'],job['href']],ensure_ascii=True).encode())


def evidence(folder,job,now):
    if folder.is_symlink() or any((folder/name).is_symlink() for name in
                                  ('manifest.json','attempt.json','issuer.json')):
        return dict(hold='unsafe cache path')
    manifest=load(folder/'manifest.json')
    if not manifest or manifest.get('key')!=job['key'] or manifest.get('event')!=folder.name:
        return dict(hold='recheck listing')
    issuer=load(folder/'issuer.json')
    if not issuer:
        return dict(hold='verify issuer')
    result=matrix(folder,issuer)
    if result['blockers']:
        return dict(hold='; '.join(result['blockers']))
    if issuer['code']!=job['id'] or issuer['page']!=job['href']:
        return dict(hold='wrong listing')
    obs=issuer.get('observation',{})
    revision=result['revision']
    if obs.get('revision')!=revision:
        return dict(hold='review current revision')
    if not any(r['sha256']==obs.get('sha256') and r['controlling'] is True for r in result['rows']):
        return dict(hold='verify controlling reference')
    checked=manifest.get('checked')
    verified=obs.get('verifiedAt')
    if (type(checked)!=int or type(verified)!=int or not 0<checked<=verified<=now.timestamp()
            or checked<=(now-timedelta(days=7)).timestamp()):
        return dict(hold='refresh evidence')
    day=datetime.fromtimestamp(checked,ET).date()
    if (now.date()-day).days>=7:
        return dict(hold='refresh evidence')
    locator=obs.get('locator')
    if not isinstance(locator,str) or not locator.strip():
        return dict(hold='missing locator')
    friction=obs.get('friction',[])
    if not isinstance(friction,list) or any(x not in ('catalog','login','multiple destinations',
            'alternate samples','mandatory samples','site visit','bond') for x in friction):
        return dict(hold='check friction')
    # Do not pass arbitrary notes, filenames, issuer records or links to the scorer.
    record=dict(day=day.isoformat(),locator='private review',sha256=obs['sha256'],
                packet='retrieved',friction=friction)
    if obs.get('response') in ('electronic','physical'):
        record['response']=obs['response']
    if type(obs.get('units'))==int and obs['units']>0 and obs.get('uom')=='EA':
        record.update(units=obs['units'],uom='EA')
    if isinstance(obs.get('delivery'),str):
        record['delivery']=obs['delivery']
    return dict(revision=revision,record=record)


def rerank(root,work,now=None):
    now=(now or datetime.now(ET)).astimezone(ET)
    if work['day']!=now.date().isoformat():
        raise ValueError('Refresh work snapshot')
    failures={x.split()[0] for x in work['issues']}
    entries=[]
    for index,job in enumerate(work['jobs']):
        if job['type']!='screen':
            continue
        data={}
        if job['feed'] in failures:
            data=dict(hold='recheck feed')
        elif route(job):
            folder=root/event_id(job)
            if folder.exists() or folder.is_symlink():
                try:
                    data=evidence(folder,job,now)
                except (ValueError,TypeError,OSError,KeyError,AttributeError,OverflowError):
                    data=dict(hold='invalid local evidence')
        entries.append(dict(index=index,job={k:job[k] for k in ('key','type','feed','due','fit')},**data))
    payload=dict(day=work['day'],entries=entries)
    output=subprocess.run(['node',str(Path(__file__).with_name('rerank.mjs'))],
        input=json.dumps(payload),text=True,capture_output=True,check=True,timeout=30)
    return dict(day=work['day'],digest=work['digest'],reviewRequired=True,screens=json.loads(output.stdout))


if __name__=='__main__':
    print(json.dumps(rerank(Path(sys.argv[1]),json.load(sys.stdin)),indent=2))
