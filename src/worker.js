import {createRemoteJWKSet,jwtVerify} from 'jose'
import snapshot from './snapshot.json' with {type:'json'}

let jwks
async function user(req,env){
 // Only local Wrangler reads the untracked .dev.vars file.
 const url=new URL(req.url)
 if(env.LOCAL_ONLY==='1'&&url.protocol==='http:'&&url.hostname==='127.0.0.1')return 'Local preview'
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
  const r=u.pathname==='/api/projects'?Response.json(snapshot):await env.ASSETS.fetch(req)
  let out=new Response(r.body,r)
  out.headers.set('Cache-Control','private, no-store')
  out.headers.set('Content-Security-Policy',"default-src 'self'; img-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; style-src 'self' 'unsafe-inline'")
  out.headers.set('X-Content-Type-Options','nosniff')
  out.headers.set('Referrer-Policy','no-referrer')
  return out
 }
}
