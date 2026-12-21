import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import {projects as snapshot} from '../src/pipeline.js'
const read=name=>readFileSync('public/'+name,'utf8')
const encode=path=>readFileSync('public'+path).toString('base64')
const files={}
for(const p of snapshot.records)for(const f of p.files){
  files[f.path]=encode(f.path)
  for(const img of f.images||[])files[img.path]=encode(img.path)
}
const data=JSON.stringify(snapshot).replaceAll('<','\\u003c')
const js='const packed='+JSON.stringify(files)+';window.PREVIEW='+data+';'+
`
for(const [path,base] of Object.entries(packed)){
 const bytes=Uint8Array.from(atob(base),c=>c.charCodeAt(0))
 packed[path]=URL.createObjectURL(new Blob([bytes],{type:path.endsWith('.jpg')?'image/jpeg':path.endsWith('.pdf')?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}))
}
for(const rec of window.PREVIEW.records)for(const file of rec.files){
 for(const img of (file.images||[]))img.path=packed[img.path]
}
`+read('icons.js').replace('export default ','const icons=')+';\n'+read('cutoff.js').replaceAll('export function ','function ')+';\n'+read('app.js').split('\n').slice(2).join('\n')
const css=read('styles.css').replace('/inter.woff2','data:font/woff2;base64,'+encode('/inter.woff2'))
const html=read('index.html').replace('<link rel="stylesheet" href="/styles.css">',()=>'<style>'+css+'</style>').replace('<script type="module" src="/app.js"></script>',()=>'<script>(()=>{'+js+'})();</script>')
mkdirSync('dist',{recursive:true})
writeFileSync('dist/Easy-Supply-Preview.html',html)
