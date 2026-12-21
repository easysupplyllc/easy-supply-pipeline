import pins from './asset-lengths.json' with {type:'json'}

// Only reconcile the public asset length for this exact content and original
// declaration. A replacement or upstream correction retires its pin automatically.
// The build still verifies both the resulting size and original digest on disk.
export function publicAsset(id,f){
 const pin=pins.find(p=>p.id===id&&p.path===f.path&&p.revision===f.revision&&
  p.declared===f.size&&p.sha256===f.sha256)
 return pin?{...f,size:pin.size}:f
}
