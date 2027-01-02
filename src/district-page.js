// Apptegy embeds the public purchasing page in two JSON strings. Parse only
// the literal data, never run page scripts or follow the shortened file URLs.
const check=ok=>{if(!ok)throw Error('layout')}
export function districtPage(html,host,org,id,name,slug){
 const marker='<script type="text/javascript">window.clientWorkStateTemp = JSON.parse('
 const parts=html.split(marker)
 check(parts.length===2&&html.split('window.clientWorkState = JSON.parse(').length===2)
 const body=parts[1].split('</script>',1)[0]
 const layers=body.split('); window.clientWorkState = JSON.parse(')
 check(layers.length===2&&body.endsWith(')'))
 const decode=value=>{
  const raw=JSON.parse(value)
  check(typeof raw==='string')
  const data=JSON.parse(raw)
  const p=data.page
  check(data.host===host&&data.secondaryOrgId===org&&p.id===id&&
   p.name===name&&p.slug===slug&&p.status==='published')
  return data
 }
 const district=decode(layers[0])
 const mirror=decode(layers[1].slice(0,-1))
 check(district.org===org&&district.page.password_protected===null&&
  district.page.secOrgId===org&&!Object.hasOwn(mirror.page,'content'))
 return district.page.content.structure.nodes
}
