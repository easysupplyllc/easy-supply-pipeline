import {createRemoteJWKSet,jwtVerify} from 'jose'
import {snapshot,index,byId} from './pipeline.js'
const tag='W/"pipeline-'+snapshot.version+'-1"'
function data(req,path){
 if(path==='/api/index'){
  if(req.headers.get('If-None-Match')===tag)return new Response(null,{status:304,headers:{ETag:tag}})
  return Response.json(index,{headers:{ETag:tag}})
 }
 if(path==='/api/projects')return Response.json(snapshot)
 const record=byId.get(path.slice('/api/projects/'.length))
 return record?Response.json({version:snapshot.version,record}):new Response('Not found',{status:404})
}

let jwks
async function user(req,env){
 // Only local Wrangler reads the untracked .dev.vars file.
 const url=new URL(req.url)
 if(env.LOCAL_ONLY==='1'&&url.protocol==='http:'&&url.hostname==='127.0.0.1')return 'Local preview'
 // Public viewing is explicit. Any Access configuration takes precedence,
 // including an incomplete setup, which must never default to public.
 if(!env.ACCESS_TEAM && !env.ACCESS_AUD && !env.ALLOWED_EMAILS && env.PUBLIC_READ_ONLY==='true')return 'Public viewer'
 if(!env.ACCESS_TEAM||!env.ACCESS_AUD||!env.ALLOWED_EMAILS)return
 const issuer='https://'+env.ACCESS_TEAM+'.cloudflareaccess.com'
 jwks??=createRemoteJWKSet(new URL(issuer+'/cdn-cgi/access/certs'))
 const {payload}=await jwtVerify(req.headers.get('Cf-Access-Jwt-Assertion')||'',jwks,{issuer,audience:env.ACCESS_AUD,algorithms:['RS256'],requiredClaims:['exp','email']})
 const email=payload.email.toLowerCase()
 if(env.ALLOWED_EMAILS.toLowerCase().split(',').map(x=>x.trim()).includes(email))return email
}
export default {
 async fetch(req,env){
  const u=new URL(req.url),who=await user(req,env).catch(()=>null)
  if(!who)return new Response('Private workspace · Cloudflare Access required',{status:403,headers:{'Cache-Control':'no-store'}})
  if(!['GET','HEAD'].includes(req.method))return new Response('Read only',{status:405,headers:{Allow:'GET, HEAD'}})
  const r=u.pathname.startsWith('/api/')?data(req,u.pathname):await env.ASSETS.fetch(req)
  const out=new Response(req.method==='HEAD'?null:r.body,r)
  out.headers.set('X-Robots-Tag','noindex, nofollow, noarchive')
  const mayStore=who==='Public viewer' && (u.pathname==='/api/index'||['/app.js','/icons.js','/styles.css','/inter.woff2'].includes(u.pathname))
  out.headers.set('Cache-Control',mayStore?'private, no-cache':'private, no-store')
  out.headers.set('Content-Security-Policy',"default-src 'self'; img-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; style-src 'self' 'unsafe-inline'")
  out.headers.set('X-Content-Type-Options','nosniff')
  out.headers.set('Referrer-Policy','no-referrer')
  return out
 }
}
