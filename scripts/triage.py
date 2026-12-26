"""Local, evidence-only scan. Run against a retrieve.py output directory."""
from pathlib import Path
import re, sys, json
from packet import extract, digest

rules = {
    'sample': r'\b(?:sampl(?:es?|ing)|swatches?|specimens?|prototypes?|mock[ -]?ups?|physical proofs?|product demonstration[s]?)\b',
    'origin': r'\b(?:buy america(?:n)?|offshore contracting|domestic (?:end|production|product|preference|content|sourc)\w*|made in (?:the )?(?:u\.?s|united states)|(?:manufactured|produced|performed) (?:in|within|outside) (?:the )?(?:u\.?s|united states)|country of (?:origin|manufacture)|china|prohibited countries|foreign[- ](?:made|goods|sources?|products?|materials?))\b',
    'leadTime': r'\b(?:delivery (?:schedule|time|requirements|period|date)|lead time|(?:deliver\w*|fulfill\w*|ship\w*|arriv\w*|receiv\w*)[^.;]{0,60}?(?:\d+|one|five|seven|ten|thirty|sixty)(?:\s*\(\d+\))?\s*(?:(?:business|working|calendar)\s+)?(?:days?|hours?|weeks?)|within [^.;]{1,30} (?:of|from|after) (?:the )?(?:purchase order|order|release|PO))\b',
    'supplier': r'\b(?:certificate of (?:origin|conformance|compliance)|manufacturer.s (?:letter|certification|authorization)|authorized (?:dealer|distributor)|factory audit|test report|product certification|country of origin|ISO[ -]?9001|safety data sheet|SDS|CPSIA|OEKO.TEX|ANSI[ /-]\w+)\b',
    'submission': r'\b(?:bid opening|submission deadline|responses? due|due (?:date|by)|must be (?:received|submitted)|no later than|questions? (?:due|deadline)|closing (?:time|date))\b',
    'pricing': r'\b(?:unit (?:cost|price)|pricing (?:sheet|schedule|form)|extended price|discount off|freight (?:included|prepaid)|delivered price|incoterms?)\b',
    'volume': r'\b(?:[1-9]\d{0,2}(?:,\d{3})+|\d{3,}\s*(?:cases?|units?|ea|rolls?|boxes)|estimated (?:order|usage|quantity)|per (?:case|carton))\b',
    'terms': r'\b(?:exact model|authorized reseller|only .{0,45}shall be considered|no substitutions?|manufacturer.s authorization|references?|mandatory (?:pre|site)|bid bond|prevailing wage|domestic content|buy america\w*|in.house production|no minimum|no maximum)\b',
    'fulfillment': r'\b(?:samples? (?:are|shall|of)|f\.?o\.?b\.?|delivery (?:shall|will|within)|calendar days|hand deliver\w*|sealed (?:bid|envelope)|electronic submission)\b',
    'revision': r'\b(?:erratum|amendment|addend(?:um|a)|supersedes?|revised|replace[ds]?)\b',
}

def screen(root):
    manifest=json.loads((root/'manifest.json').read_text())
    attempt=root/'attempt.json'
    if attempt.exists() and json.loads(attempt.read_text())!=manifest:
        raise ValueError('Incomplete or changed batch. Verify latest retrieval before using previous files.')
    report={'code':manifest['code'],'reviewRequired':True,'documents':[]}
    for item in manifest['documents']:
        out={'label':item['label'],'evidence':[]}
        if 'carriedFrom' in item:
            out['recheckAtIssuer']=True
            out['carriedFrom']=item['carriedFrom']
        report['documents'].append(out)
        try:
            path=root/item['file']
            if path.resolve().parent!=root.resolve() or digest(path)!=item['sha256']:
                raise ValueError('Verify original')
            d=json.loads(extract(path,root/'cache').read_text())
            out['sha256']=d['sha256']
            if d.get('checkStructure'):
                out['checkStructure']=d['checkStructure']
                out['secondReader']=d['secondReader']
            if d.get('incomplete'):
                out['incomplete']=True
            blocks=[]
            for p in d.get('pages',[]):
                blocks.append(('p'+str(p['page']),p['text']))
                if p.get('glyphText'):
                    out.setdefault('verifyDigits',[]).append(p['page'])
                    blocks.append(('glyphs p'+str(p['page']),p['glyphText']))
                if p.get('alternateText'):
                    a=set(re.findall(r'\w+',p['text'].lower()))
                    b=set(re.findall(r'\w+',p['alternateText'].lower()))
                    if a!=b:out.setdefault('compareText',[]).append(p['page'])
                    if b-a:blocks.append(('second p'+str(p['page']),p['alternateText']))
                if p['sparse']:
                    out.setdefault('checkScans',[]).append([p['page'],p['ocr']])
                    blocks.append(('OCR p'+str(p['page']),p.get('ocrText','')))
            for part,lines in d.get('parts',{}).items():
                blocks.append((part,' '.join(lines)))
            if d.get('media'):out['inspectMedia']=d['media']
            for sheet in d.get('sheets',[]):
                out.setdefault('schedules',[]).append(sheet['schedule'])
                for k,v in sheet['cells'].items():
                    blocks.append((sheet['name']+'!'+k,str(v)))
            for where,value in blocks:
                line=' '.join(value.split())
                for name,pattern in rules.items():
                    for m in re.finditer(pattern,line,re.I):
                        if len(out['evidence'])>=180:
                            out['truncated']=True
                            break
                        out['evidence'].append([where,name,line[max(0,m.start()-48):m.end()+88]])
        except Exception as e:
            out['error']=type(e).__name__
    return report

if __name__=='__main__':
    folder=Path(sys.argv[1])
    result=screen(folder)
    (folder/'review.json').write_text(json.dumps(result,indent=2,ensure_ascii=False))
    if not result['documents'] or any(d.get('error') for d in result['documents']):
        raise SystemExit('Missing or changed originals. Check review.json')
