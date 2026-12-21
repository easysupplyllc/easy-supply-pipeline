// Immutable asset metadata from a4d9fe4f087a926edb4d0e43b063c63aa1b3c3e7.
// Preserve the exact old files for an existing delivery after an issuer
// duplicate is retired. Never carry forward a decision or change a revision.
// The build checks every byte. Any upstream history supersedes this fallback.
const original=[
 {
  "name": "Decision brief and public checklist",
  "path": "/files/ES-061/ES-061-Philadelphia-Exam-Room-Equipment-Decision-R01.pdf",
  "size": 4401,
  "sha256": "240ced2fb42e741d14cfb1a55cb8eeaa5ef9ec8644f8fd618f1e8a094c24036e",
  "pages": 1,
  "revision": "2026-12-20-R01"
 },
 {
  "name": "Neutral supplier RFQ",
  "path": "/files/ES-061/ER-7-Neutral-Supplier-RFQ-R01.pdf",
  "size": 6846,
  "sha256": "e4d415b9f2fa0c155b67a63cc5c0dbc0e9541b5afc227fc767c361e28280723f",
  "pages": 2,
  "revision": "2026-12-20-R01"
 },
 {
  "name": "City Micro Purchase Terms and Conditions FY27",
  "path": "/files/ES-061/Micro-Purchase-Terms-and-Conditions-FY27.pdf",
  "size": 1364096,
  "sha256": "f3f34706b188f59597debba0014d3656f3117514ada54320c947cadf746f4196",
  "pages": 6,
  "revision": "2026-12-20-R01",
  "sourceCopy": true
 },
 {
  "name": "PHLContracts Consent and Authorization",
  "path": "/files/ES-061/PHLContracts-Consent-and-Authorization.pdf",
  "size": 181509,
  "sha256": "7286ebf362f7a9a84667e26b1004aecc624f5b45d588e4a9a7cca63fca689f6e",
  "pages": 6,
  "revision": "2026-12-20-R01",
  "sourceCopy": true
 },
 {
  "name": "PHLContracts Seller checklist",
  "path": "/files/ES-061/PHLContracts-Seller-Checklist.pdf",
  "size": 161187,
  "sha256": "27058f3dd9dfa3dab736475cf2c291e23ea00f63548384627362bf4c50cdfa7a",
  "pages": 2,
  "revision": "2026-12-20-R01",
  "sourceCopy": true
 },
 {
  "name": "LGBTQ applicant data form",
  "path": "/files/ES-061/LGBTQ-Applicant-Data-Form.pdf",
  "size": 2064731,
  "sha256": "489b95c1276db4f20402a989eafaa3546b5dccaf03bffb46ddf2e325623bc290",
  "pages": 1,
  "revision": "2026-12-20-R01",
  "sourceCopy": true
 }
]
export function withHistory(p,archive,deliveries){
 const detail='https://www.phlcontracts.phila.gov/bso/external/bidDetail.sda?docId=B2728620&external=true'
 if(p.id!=='ES-061'||p.code!=='B2728620'||p.agency!=='City of Philadelphia'||
    p.revision!=='2026-12-21-A1'||archive?.id!=='ES-082'||archive.code!==p.code||
    archive.agency!==p.agency||p.due!=='2026-12-22T12:00:00-05:00'||archive.due!==p.due||
    ![p,archive].every(r=>r.links?.some(l=>l.url===detail))||
    archive.parked!==true||archive.stage!=='Screened out'||archive.milestone!=='Archived duplicate · '+p.id||
    archive.revision!==p.revision||!deliveries?.['2026-12-20']?.some(e=>e.id===p.id&&e.revision===original[0].revision)||
    p.files.length!==6||archive.files?.length!==6||new Set(p.files.map(f=>f.path)).size!==6||
    !p.files.every(f=>f.revision===p.revision&&f.path.startsWith('/files/ES-082/')&&
     archive.files.some(g=>g.path===f.path&&g.sha256===f.sha256&&g.size===f.size&&g.revision===f.revision)))return p
 const history=original.map(f=>({...f,name:'Historical · '+f.revision+' · '+f.name}))
 return {...p,files:[...p.files,...history]}
}
