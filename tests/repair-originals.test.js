import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdirSync,mkdtempSync,writeFileSync,rmSync,symlinkSync} from 'node:fs'
import {inventory,proveRepair} from '../scripts/repair-originals.mjs'
import {verifyFile} from '../scripts/verify-release.mjs'

test('inventory isolates exact original repairs while keeping unrelated release damage blocking',async t=>{
 const tmp=mkdtempSync(join(tmpdir(),'originals-test-'))
 t.after(()=>rmSync(tmp,{recursive:true,force:true}))
 const base=join(tmp,'base'),root=join(tmp,'candidate')
 const bytes=Buffer.from('%PDF-1.7\nfixture\n%%EOF')
 const other=Buffer.from('%PDF-1.7\nchanged\n%%EOF')
 function file(name,data=bytes,sourceCopy=true){
  return {path:'/files/'+name+'.pdf',size:data.length,sourceCopy,
   sha256:createHash('sha256').update(data).digest('hex')}
 }
 const files=[file('truncated'),file('absent'),file('good'),file('blocked',other),file('generated',bytes,false)]
 const records=[{files}]
 const write=(dir,name,data)=>writeFileSync(join(dir,'public/files/'+name+'.pdf'),data)
 for(const dir of [base,root]){
  mkdirSync(join(dir,'public/files'),{recursive:true})
  mkdirSync(join(dir,'src'))
  for(const name of ['updates','snapshot'])writeFileSync(join(dir,'src',name+'.json'),'{}')
  write(dir,'truncated',bytes.subarray(0,10))
  write(dir,'good',bytes)
  write(dir,'blocked',bytes)
 }
 const check=()=>proveRepair(root,base,records)
 const result=await inventory(base,records)
 assert.deepEqual(result.repairs,['truncated','absent'].map(n=>({path:'public/files/'+n+'.pdf',
  from:'public/files/good.pdf',sha:verifyFile(files[2],bytes)})))
 assert.deepEqual(result.blocked.map(b=>b.actual),[bytes.length,null])
 await assert.rejects(check(),/incomplete/)
 write(root,'truncated',bytes)
 write(root,'absent',bytes)
 assert.deepEqual((await check()).stillBlocked,result.blocked)
 write(root,'blocked',Buffer.alloc(bytes.length))
 await assert.rejects(check(),/damage/)
 write(root,'blocked',bytes)
 write(root,'good',other)
 await assert.rejects(check(),/damage/)
 write(root,'good',bytes)
 writeFileSync(join(root,'src/updates.json'),'[]')
 await assert.rejects(check(),/metadata/)
 await assert.rejects(inventory(base,[{files:[...files,file('good',other)]}]),/Conflicting/)
 await assert.rejects(inventory(base,[{files:[file('../escape')]}]),/Invalid/)
 symlinkSync('good.pdf',join(base,'public/files/absent.pdf'))
 await assert.rejects(inventory(base,records),/Unsafe/)
})
