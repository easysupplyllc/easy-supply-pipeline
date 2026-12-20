import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdirSync,mkdtempSync,writeFileSync,rmSync,symlinkSync} from 'node:fs'
import {checkCandidate} from '../scripts/check-candidate.mjs'
test('check staged archive against independent originals before moving the branch',async t=>{
 const tmp=mkdtempSync(join(tmpdir(),'candidate-test-'))
 t.after(()=>rmSync(tmp,{recursive:true,force:true}))
 const base=join(tmp,'local'),root=join(tmp,'candidate')
 const bytes=Buffer.alloc(1059266,1)
 bytes.write('%PDF-1.7\n')
 bytes.write('%%EOF',bytes.length-5)
 const files=['a','b'].map(name=>({path:'/files/'+name+'.pdf',size:bytes.length,
  sha256:createHash('sha256').update(bytes).digest('hex')}))
 const records=[{id:'ES-900',links:[],files}]
 for(const dir of [base,root]){
  mkdirSync(join(dir,'public/files'),{recursive:true})
  mkdirSync(join(dir,'src'))
  for(const f of files)writeFileSync(join(dir,'public',f.path),bytes)
  for(const name of ['updates','snapshot'])writeFileSync(join(dir,'src',name+'.json'),'{}')
 }
 const check=()=>checkCandidate(root,records,base)
 assert.equal(await check(),2)
 await assert.rejects(checkCandidate(base,records,base),/Separate/)
 const a=join(root,'public/files/a.pdf'),b=join(root,'public/files/b.pdf')
 writeFileSync(a,bytes.subarray(0,786444))
 writeFileSync(b,bytes.subarray(0,786445))
 await assert.rejects(check(),/a.pdf expected 1059266 got 786444[\s\S]+b.pdf expected 1059266 got 786445/)
 writeFileSync(a,Buffer.alloc(bytes.length))
 writeFileSync(b,bytes)
 await assert.rejects(check(),/Corrupt/)
 rmSync(a)
 symlinkSync(b,a)
 await assert.rejects(check(),/mismatch/)
 rmSync(a)
 writeFileSync(a,bytes)
 writeFileSync(join(root,'src/updates.json'),'[]')
 await assert.rejects(check(),/metadata differs/)
})
