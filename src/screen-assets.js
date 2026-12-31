// A released, non-source screen can lack a length and digest in the
// upstream declaration. Only independently pinned repository bytes qualify.
// Never compute a missing pin at build time or replace an existing digest.
import pins from './screen-assets.json' with {type:'json'}
import {publicAsset} from './asset-lengths.js'

export function projectAssets({id,code,revision,files}){
 const local=[],remote=[]
 for(const f of files){
  const same=p=>p.id===id&&p.code===code&&p.revision===revision&&f.revision===revision
  if(f.sourceCopy===false&&f.name==='Public screen brief'&&
     f.path==='/files/'+id+'/screen-'+revision+'.md'&&
     Object.keys(f).sort().join(',')==='name,path,revision,sourceCopy'){
   const pin=pins.local.find(p=>same(p)&&p.path===f.path)
   if(pin){
    local.push({...f,size:pin.size,sha256:pin.sha256})
    continue
   }
  }
  // A reference to the issuer is neither a saved copy nor evidence of
  // delivery. Keep it out of file counts, watch targets and decision keys.
  if(!Object.hasOwn(f,'path')&&f.sourceCopy===true&&
     pins.external.some(p=>same(p)&&p.url===f.url&&p.sha256===f.sha256&&p.size===f.size)&&
     f.url.startsWith('https://sdbuynet.sandiegocounty.gov/bare.aspx/en/fil/download_public/')){
   remote.push({...f})
   continue
  }
  if(!f.path)throw Error('Unrecognized attachment for '+id)
  local.push(publicAsset(id,f))
 }
 return remote.length?{files:local,externalDocuments:remote}:{files:local}
}
