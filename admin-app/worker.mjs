// Pokkhi Admin — isolated, server-authorised publisher. No credentials in source.
const PROD='Agayan401/Pokkhi', PREVIEW='Agayan401/pokkhi-habitat-explorer';
const ASSET_PATH='admin-app/assets/';
// Verified default-branch snapshots, used exclusively while publishing is locked.
const REVIEW_SNAPSHOT=Object.freeze({prod:'42980a5857e81635378c23ce60eb6790e3f36890',preview:'ff9f5c818f97d7d41d0d846c5a80ed8db05b9e6a',date:'2027-01-02'});
const MAX_IMAGE=8*1024*1024, MAX_BODY=12*1024*1024;
const REF=/^[0-9a-f]{40}$/;
const SAFE_ID=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SCI=/^[A-Z][a-z-]+ [a-z-]+$/;
const STATUS=['LC','NT','VU','EN','CR','DD','NE','EW','EX'];
const LICENSES=['Rights retained','CC BY 4.0','CC BY-SA 4.0','CC0 1.0'];
const LICENSE_URL={'CC BY 4.0':'https://creativecommons.org/licenses/by/4.0/','CC BY-SA 4.0':'https://creativecommons.org/licenses/by-sa/4.0/','CC0 1.0':'https://creativecommons.org/publicdomain/zero/1.0/'};
const ASSETS={'/':'index.html','/app.js':'app.js','/style.css':'style.css','/codec/convert-worker.js':'codec/convert-worker.js','/codec/avif_enc.js':'codec/avif_enc.js','/codec/avif_enc.wasm':'codec/avif_enc.wasm','/codec/LICENSE':'codec/LICENSE'};
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.wasm':'application/wasm'};
const enc=new TextEncoder(),dec=new TextDecoder();
const norm=s=>String(s??'').normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g,'').replace(/[^\p{L}\p{N}]/gu,'');
const slug=s=>String(s).normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
const escapeScript=x=>JSON.stringify(x).replace(/</g,'\\u003c');
const fail=(message,status=400,detail=null)=>{throw Object.assign(new Error(message),{status,detail})};
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
const sha256=async value=>hex(await crypto.subtle.digest('SHA-256',typeof value==='string'?enc.encode(value):value));
const b64bytes=s=>{if(typeof s!=='string'||!s.length||s.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(s))fail('Invalid image encoding.');const native=Reflect.get(Uint8Array,'fromBase64');if(typeof native==='function')return Reflect.apply(native,Uint8Array,[s]);const bin=atob(s),out=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return out;};
const fromB64=s=>dec.decode(b64bytes(s.replace(/\s/g,'')));
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...securityHeaders(),'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
// Only trust configured Clerk production instances; no test keys, no fallback authentication.
function authConfig(env){
  const pk=String(env.CLERK_PUBLISHABLE_KEY||'');
  const origin=String(env.CLERK_APP_ORIGIN||'').replace(/\/$/,'');
  const secret=String(env.CLERK_SECRET_KEY||'');
  const emails=new Set(String(env.ADMIN_EMAILS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean));
  if(!/^pk_live_[A-Za-z0-9+/=_-]+$/.test(pk)||!secret.startsWith('sk_live_')||!emails.size)return null;
  let domain;
  try{
    domain=atob(pk.slice(8).replace(/-/g,'+').replace(/_/g,'/'));
    if(!domain.endsWith('$'))return null;
    domain=domain.slice(0,-1);
    if(!/^[a-z0-9.-]+\.pokkhi\.in$/.test(domain)||origin!=='https://admin.pokkhi.in')return null;
  }catch{return null}
  return {pk,issuer:'https://'+domain,origin,secret,emails};
}
function securityHeaders(config=null){
  const base={'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Permissions-Policy':'camera=(), microphone=(), geolocation=()','X-Robots-Tag':'noindex, nofollow'};
  const csp=config
    ? "default-src 'none'; script-src 'self' 'wasm-unsafe-eval' "+config.issuer+" https://challenges.cloudflare.com https://*.protect.clerk.com; style-src 'self' 'unsafe-inline'; img-src 'self' https://pokkhi.in https://img.clerk.com blob: data:; connect-src 'self' "+config.issuer+" https://*.protect.clerk.com:* https://img.clerk.com; worker-src 'self' blob:; font-src 'self'; frame-src "+config.issuer+" https://challenges.cloudflare.com https://*.protect.clerk.com; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
    : "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' https://pokkhi.in blob:; connect-src 'self'; worker-src 'self'; font-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
  return {...base,'Content-Security-Policy':csp};
}
const jwtCache=new Map();
const b64url=s=>{if(!/^[A-Za-z0-9_-]+$/.test(s))throw Error('Invalid JWT encoding');const v=s.replace(/-/g,'+').replace(/_/g,'/');return b64bytes(v+'='.repeat((4-v.length%4)%4))};
export async function authenticate(request,env,fetcher=fetch){
  const config=authConfig(env);if(!config)fail('Administrator sign-in is not configured. Publishing is locked.',503);
  if(new URL(request.url).origin!==config.origin)fail('Use the verified Pokkhi Admin domain.',403);
  const raw=request.headers.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_.-]+)$/)?.[1]||'';
  if(!raw||raw.length>12000)fail('Sign in using an approved administrator email.',401);
  const p=raw.split('.');if(p.length!==3)fail('Invalid sign-in token.',401);
  let h,c,sig;try{h=JSON.parse(dec.decode(b64url(p[0])));c=JSON.parse(dec.decode(b64url(p[1])));sig=b64url(p[2]);}catch{fail('Invalid sign-in token.',401);}
  const now=Math.floor(Date.now()/1000);
  if(h.alg!=='RS256'||typeof h.kid!=='string'||c.iss!==config.issuer||c.azp!==config.origin||!/^user_[A-Za-z0-9]+$/.test(c.sub||'')||!/^sess_[A-Za-z0-9]+$/.test(c.sid||'')||!Number.isFinite(c.exp)||c.exp<=now||!Number.isFinite(c.iat)||c.iat>now+30||c.exp-c.iat>300||!Number.isFinite(c.nbf)||c.nbf>now+30||(c.sts&&c.sts!=='active')||c.act)fail('Sign-in expired or is not valid for Pokkhi Admin.',401);
  let keys=jwtCache.get(config.issuer);
  if(!keys||keys.until<Date.now()||!keys.keys.some(k=>k.kid===h.kid)){
    const res=await fetcher(config.issuer+'/.well-known/jwks.json',{headers:{Accept:'application/json'}});
    if(!res.ok)fail('Sign-in verification is temporarily unavailable.',503);
    const body=await res.json();if(!Array.isArray(body.keys))fail('Sign-in verification is temporarily unavailable.',503);
    keys={keys:body.keys,until:Date.now()+300000};jwtCache.set(config.issuer,keys);
  }
  const key=keys.keys.find(k=>k.kid===h.kid&&k.kty==='RSA'&&(!k.alg||k.alg==='RS256'));if(!key)fail('Unknown sign-in key.',401);
  let valid=false;try{const k=await crypto.subtle.importKey('jwk',key,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);valid=await crypto.subtle.verify('RSASSA-PKCS1-v1_5',k,sig,enc.encode(p[0]+'.'+p[1]));}catch{}
  if(!valid)fail('Sign-in signature is not valid.',401);
  // Never trust a browser-supplied email or unverified secondary email. Verify the user and session
  // against the Clerk Backend API using server-only credentials.
  const headers={Authorization:'Bearer '+config.secret,Accept:'application/json'};
  const [ur,sr]=await Promise.all([
    fetcher('https://api.clerk.com/v1/users/'+c.sub,{headers}),
    fetcher('https://api.clerk.com/v1/sessions/'+c.sid,{headers})]);
  if(!ur.ok||!sr.ok)fail('Unable to verify your current administrator session.',401);
  const [user,session]=await Promise.all([ur.json(),sr.json()]);
  if(user.id!==c.sub||user.banned||user.locked||session.id!==c.sid||session.user_id!==c.sub||session.status!=='active')fail('This session is not active.',401);
  const primary=user.email_addresses?.find(a=>a.id===user.primary_email_address_id);
  const email=String(primary?.email_address||'').trim().toLowerCase();
  if(primary?.verification?.status!=='verified'||!config.emails.has(email))fail('This email is not authorised to administer Pokkhi.',403);
  return {email,sub:c.sub};
}
function readScript(html,id){
  const re=new RegExp('<script type="application/json" id="'+id+'">([\\s\\S]+?)<\\/script>');
  const m=html.match(re);if(!m)fail('Published Explorer schema has changed; manual review needed.',409);
  try{return JSON.parse(m[1])}catch{fail('Could not read published Explorer data.',409)}
}
function replaceScript(html,id,value){
  const re=new RegExp('(<script type="application/json" id="'+id+'">)([\\s\\S]+?)(<\\/script>)');
  if(!re.test(html))fail('Published Explorer schema has changed; manual review needed.',409);
  return html.replace(re,(_,a,_b,c)=>a+escapeScript(value)+c);
}
export function catalogue(birds,html){
  if(!Array.isArray(birds))fail('Directory schema is invalid.',409);
  const data=readScript(html,'data'),regional=readScript(html,'regionalNames');
  if(!Array.isArray(data.birds)||!obj(regional))fail('Explorer schema is invalid.',409);
  const taxonomy=data.birds.filter(b=>b.rank==='species'&&SCI.test(b.sci)).map(b=>({sci:b.sci,name:b.name,aliases:Array.isArray(b.aliases)?b.aliases.filter(x=>typeof x==='string').slice(0,30):[],family:b.family||'',reports:Number(b.count)||0}));
  const crosswalk=Object.fromEntries(Object.entries(regional).filter(([,v])=>Array.isArray(v)&&SAFE_ID.test(v[3]||'')).map(([s,v])=>[v[3],s]));
  return {birds,taxonomy,crosswalk,regional};
}
function safeText(value,label,max,required=false,multiline=false){
  if(value==null)value='';
  if(typeof value!=='string')fail(label+' must be text.');
  const s=value.normalize('NFC').trim().replace(/\r\n/g,'\n');
  if(required&&!s)fail(label+' is required.');
  if(s.length>max)fail(label+' is too long (maximum '+max+' characters).');
  if(/[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s)||(!multiline&&/["\r\n\t]/.test(s)))fail(label+' must be plain text, without markup or quotation marks.');
  return s;
}
function editDistance(a,b){if(Math.abs(a.length-b.length)>2)return 99;let p=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){let c=[i];for(let j=1;j<=b.length;j++)c[j]=Math.min(c[j-1]+1,p[j]+1,p[j-1]+(a[i-1]===b[j-1]?0:1));p=c}return p[b.length]}
function sourceURL(v){const s=safeText(v,'Photo source URL',700);if(!s)return '';let u;try{u=new URL(s)}catch{fail('Photo source must be a valid HTTPS URL.')};if(u.protocol!=='https:'||u.username||u.password)fail('Photo source must be a valid HTTPS URL.');return u.href;}
export function validateDraft(draft,cat,hasPhoto){
  if(!obj(draft)||!['add','edit'].includes(draft.mode))fail('Choose Add species or Edit species.');
  const existing=draft.mode==='edit'?cat.birds.find(b=>b.id===draft.id):null;
  if(draft.mode==='edit'&&!existing)fail('That Directory entry no longer exists. Reload the catalogue.',409);
  const rawSci=safeText(draft.scientificName,'Scientific name',100,true);
  const sciMatch=cat.taxonomy.filter(b=>norm(b.sci)===norm(rawSci)||b.aliases.some(a=>SCI.test(a)&&norm(a)===norm(rawSci)));
  const tax=sciMatch.length===1?sciMatch[0]:null;
  if(!tax)fail('Select an unambiguous accepted species from the AviList reference; historical groups and unverified taxa cannot be published.');
  const priorSci=existing&&(cat.crosswalk[existing.id]||existing.scientificName);
  if(existing&&priorSci!==tax.sci)fail('Changing an existing record to a different species requires manual taxonomic review. Add a separate species instead.');
  if(cat.birds.some(b=>b.id!==existing?.id&&(cat.crosswalk[b.id]||b.scientificName)===tax.sci))fail('This scientific name is already in the Directory.');
  const inputName=safeText(draft.name,'English name',120,true);
  const allowed=[tax.name,...tax.aliases.filter(x=>!SCI.test(x))];
  const unchanged=existing&&existing.name===inputName;
  const nameMatched=allowed.some(a=>norm(a)===norm(inputName));
  const smallTypo=norm(inputName).length>=9&&allowed.some(a=>editDistance(norm(inputName),norm(a))<=2);
  if(!unchanged&&!nameMatched&&!smallTypo)fail('English name does not match '+tax.sci+'. The accepted name is '+tax.name+'. Select the correct species or use its accepted name.');
  const name=unchanged?existing.name:tax.name;
  const id=existing?.id||slug(tax.name);if(!SAFE_ID.test(id)||cat.birds.some(b=>b.id===id&&b.id!==existing?.id))fail('The canonical file ID conflicts with another bird. Manual review needed.',409);
  const assameseName=safeText(draft.assameseName,'Assamese name',250);
  const assameseTransliteration=safeText(draft.assameseTransliteration,'Phonetic spelling',250);
  const description=safeText(draft.description,'Description',6000,false,true);
  const iucnStatus=String(draft.iucnStatus||'').toUpperCase();if(!STATUS.includes(iucnStatus))fail('Select a valid IUCN category. Do not guess an unknown status.');
  const ebirdCode=safeText(draft.ebirdCode,'eBird species code',40);if(ebirdCode&&!/^[a-z0-9]+$/.test(ebirdCode))fail('The eBird code must use lowercase letters and digits.');
  if(!existing&&!hasPhoto)fail('A photograph is required for a new Directory species.');
  const photoChanged=Boolean(hasPhoto);
  const suppliedCredit=obj(draft.photoCredit)?draft.photoCredit:null;
  let photoCredit=existing?.photoCredit||null;
  if(photoChanged||suppliedCredit&&draft.updateCredit===true){
    if(draft.rightsConfirmed!==true)fail('Confirm permission to publish the selected photograph.');
    const credit=safeText(suppliedCredit?.author,'Photographer credit',160)||'Pokkhi directory';
    const licence=suppliedCredit?.license||'Rights retained';if(!LICENSES.includes(licence))fail('Select a supported photo licence.');
    photoCredit={author:credit,license:licence,source:sourceURL(suppliedCredit?.source||'')};
  }
  const record={...(existing||{}),id,scientificName:tax.sci,name,assameseName,iucnStatus,description,image:'images/birds/'+id+'.avif',assameseTransliteration};
  if(ebirdCode)record.ebird={...(existing?.ebird||{}),speciesCode:ebirdCode,url:'https://ebird.org/species/'+ebirdCode};else delete record.ebird;
  if(photoCredit)record.photoCredit=photoCredit;
  const warnings=[];
  if(name!==inputName)warnings.push('English name corrected to '+name+'.');
  if(rawSci!==tax.sci)warnings.push('Scientific name corrected to '+tax.sci+'.');
  if(!assameseName)warnings.push('No Assamese name provided; the field stays blank.');
  if(!description)warnings.push('No identification description provided; the field stays blank.');
  if(!tax.reports)warnings.push('Explorer has no mapped reports for this accepted species. No observation records will be created.');
  if(existing)warnings.push('Existing Directory ID and Explorer link will be preserved.');
  const changed=Object.keys(record).filter(k=>JSON.stringify(record[k])!==JSON.stringify(existing?.[k]));
  return {record,existing,tax,photoChanged,creditChanged:JSON.stringify(record.photoCredit)!==JSON.stringify(existing?.photoCredit),changed,warnings};
}
export function inspectAvif(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length<32||bytes.length>MAX_IMAGE)fail('Choose a valid AVIF image of up to 8 MB.');
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const str=(p,n)=>String.fromCharCode(...bytes.subarray(p,p+n));
  const ftyp=dv.getUint32(0);if(ftyp<16||ftyp>Math.min(bytes.length,256)||str(4,4)!=='ftyp')fail('The image is not a valid AVIF container.');
  let brand=false;for(let p=8;p+4<=ftyp;p+=4)if(p!==12&&str(p,4)==='avif')brand=true;
  if(!brand)fail('The file must be a still AVIF photograph (not HEIC or animated AVIF).');
  let maxW=0,maxH=0,count=0;
  function scan(start,end,depth){if(depth>5)return;for(let p=start;p+8<=end;){if(++count>10000)fail('Invalid AVIF structure.');let n=dv.getUint32(p),offset=8;if(n===1){if(p+16>end)return;const x=dv.getBigUint64(p+8);if(x>BigInt(bytes.length))return;n=Number(x);offset=16}else if(n===0)n=end-p;const type=str(p+4,4);if(n<offset||p+n>end)return;const q=p+offset;if(type==='ispe'&&n-offset>=12){const w=dv.getUint32(q+4),h=dv.getUint32(q+8);if(w&&h){if(w>10000||h>10000||w*h>55e6)fail('Image dimensions are too large for Pokkhi. Choose a smaller photo.');maxW=Math.max(maxW,w);maxH=Math.max(maxH,h)}}else if(type==='meta')scan(q+4,p+n,depth+1);else if(type==='iprp'||type==='ipco')scan(q,p+n,depth+1);p+=n}}
  scan(0,bytes.length,0);
  if(!maxW||!maxH)fail('AVIF image dimensions could not be verified. Choose another image.');
  return {width:maxW,height:maxH,bytes:bytes.length};
}
function changeVersion(html,resource,version){const escaped=resource.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');const re=new RegExp('(src="'+escaped+')(?:\\?v=[^"]*)?(")');if(!re.test(html))fail('Missing expected public script '+resource+'.',409);return html.replace(re,'$1?v='+version+'$2')}
function updateDirectoryJs(js,version){
  if(!/fetch\("data\/birds\.json(?:\?v=[^"]*)?"\)/.test(js))fail('Directory loader changed. Manual review needed.',409);
  let out=js.replace(/fetch\("data\/birds\.json(?:\?v=[^"]*)?"\)/,'fetch("data/birds.json?v='+version+'")');
  if(!out.includes('const adminPhotoSuffix = bird =>')){
    if(!out.includes('const refreshedPhotoSuffix ='))fail('Photo URL helper changed. Manual review needed.',409);
    out=out.replace(/(const refreshedPhotoSuffix = [^;]+;)/,'$1\nconst adminPhotoSuffix = bird => /^[a-f0-9]{16}$/.test(bird.photoVersion||"") ? "?v="+bird.photoVersion : refreshedPhotoSuffix(bird.id);');
    out=out.replaceAll('refreshedPhotoSuffix(bird.id)}','adminPhotoSuffix(bird)}');
  }
  if(!out.includes('id = "adminPhotoCredit"')){
    const anchor='    document.getElementById("modalDescription").textContent = bird.description || "";';
    if(!out.includes(anchor))fail('Directory profile schema changed. Manual review needed.',409);
    out=out.replace(anchor,anchor+'\n    let credit = document.getElementById("adminPhotoCredit");\n    if (!credit) {\n        credit = document.createElement("p"); credit.id = "adminPhotoCredit";\n        credit.className = "photo-credit";\n        document.getElementById("modalDescription").after(credit);\n    }\n    credit.replaceChildren();\n    credit.hidden = !bird.photoCredit;\n    if (bird.photoCredit) {\n        const a = document.createElement("a");\n        const url = new URL("/explorer/photo-credits.html", location.origin);\n        url.search = new URLSearchParams({species: bird.scientificName, name: bird.name, pokkhi: bird.id});\n        a.href = url.href; a.target = "_blank"; a.rel = "noopener noreferrer";\n        a.textContent = "Photo credit: " + (bird.photoCredit.author || "Pokkhi directory");\n        credit.append(a);\n    }');
  }
  return out;
}
const ADMIN_MARKER=/\/\* POKKHI_ADMIN_PHOTOS_START \*\/\s*const adminPhotos = (\{[^\n]*\});\s*\/\* POKKHI_ADMIN_PHOTOS_END \*\//;
function updateImageJs(js,record,version,updateCredit){
  let out=js,admin={};const m=js.match(ADMIN_MARKER);
  if(m){try{admin=JSON.parse(m[1])}catch{fail('Photo mapping schema changed.',409)}}
  else {
    if(!js.includes('  const directory = ')||!js.includes('  function ownImage(bird, regional)')||!js.includes('  function creditRecord(sci,slug)'))fail('Explorer media schema has changed.',409);
    out=out.replace(/^  const directory = [^\n]+\n/m,x=>x+'  /* POKKHI_ADMIN_PHOTOS_START */\n  const adminPhotos = {};\n  /* POKKHI_ADMIN_PHOTOS_END */\n');
    out=out.replace('    const updated = Object.hasOwn(refreshed,bird.sci);','    if(Object.hasOwn(adminPhotos,bird.sci)){const p=adminPhotos[bird.sci],suffix=p.version?"?v="+p.version:"";return {kind:"pokkhi",thumb:directory+"cards/"+p.slug+".avif"+suffix,source:directory+p.slug+".avif"+suffix,author:p.author||"Pokkhi directory",license:p.license,licenseUrl:p.licenseUrl,creditSource:p.creditSource,displayModification:"Original AVIF preserved; card preview may be resized"};}\n    const updated = Object.hasOwn(refreshed,bird.sci);');
    out=out.replace('    if(Object.hasOwn(refreshed,sci)) {','    if(Object.hasOwn(adminPhotos,sci)){const p=ownImage({rank:"species",sci},null);return {...p,title:"Pokkhi photograph"};}\n    if(Object.hasOwn(refreshed,sci)) {');
    if(!out.includes('Object.hasOwn(adminPhotos,bird.sci)')||!out.includes('Object.hasOwn(adminPhotos,sci)'))fail('Photo helper upgrade could not be verified.',409);
  }
  if(updateCredit||version){
    const old=admin[record.scientificName]||{};
    const c=record.photoCredit||{};admin[record.scientificName]={slug:record.id,version:version||old.version||record.photoVersion||'',author:c.author||'Pokkhi directory',license:c.license||'Rights retained',licenseUrl:LICENSE_URL[c.license]||'',creditSource:c.source||''};
  }
  return out.replace(ADMIN_MARKER,()=> '/* POKKHI_ADMIN_PHOTOS_START */\n  const adminPhotos = '+escapeScript(admin)+';\n  /* POKKHI_ADMIN_PHOTOS_END */');
}
function updateCredits(html){
  const marker="row('Credit',r.author);";
  if(!html.includes(marker))fail('Photo attribution page changed; manual review needed.',409);
  if(html.includes("row('Original licence'"))return html;
  return html.replace(marker,marker+"\n      if(r.licenseUrl)row('Original licence',link(r.licenseUrl,r.license));\n      if(r.creditSource)row('Photographer source',link(r.creditSource,'Source supplied by Pokkhi'));").replace("row('Rights','Original rights retained by the photographer or other rights holder. The Explorer record does not separately identify the photographer.');","row('Rights',r.licenseUrl?'Reuse must follow the original licence and required attribution.':'Original rights retained by the photographer or other rights holder; contact Pokkhi before reuse.');");
}
function regionalUpdate(html,record){
  const regional=readScript(html,'regionalNames');
  const tax=readScript(html,'data').birds.find(b=>b.rank==='species'&&b.sci===record.scientificName);
  if(!tax)fail('Species is not present in this Explorer reference. No observation records have been changed.',409);
  for(const [k,v] of Object.entries(regional))if(v[3]===record.id&&k!==record.scientificName)fail('An existing Explorer link maps to another taxon; manual review needed.',409);
  const prior=regional[record.scientificName];if(prior&&prior[3]!==record.id)fail('Explorer species is already linked to a different Directory entry.',409);
  regional[record.scientificName]=[record.assameseName||'',record.assameseTransliteration||'',record.name,record.id,record.ebird?.speciesCode||'',prior?.[5]||'admin_verified_scientific_name'];
  return replaceScript(html,'regionalNames',regional);
}
export async function planChanges(src,validated,photoBytes,version){
  const record={...validated.record};
  if(photoBytes){inspectAvif(photoBytes);record.photoVersion=(await sha256(photoBytes)).slice(0,16);}
  const birds=src.birds.map(b=>b.id===record.id?record:b);
  if(!validated.existing)birds.push(record);
  const photoNeedsUpdate=Boolean(photoBytes)||validated.creditChanged||!validated.existing;
  const prodFiles={'data/birds.json':JSON.stringify(birds,null,2)+'\n','js/app.js':updateDirectoryJs(src.appJs,version),'index.html':changeVersion(src.home,'js/app.js',version)};
  const previewFiles={};
  for(const [prefix,html,js,credits,target] of [['explorer/',src.prodHtml,src.prodImages,src.prodCredits,prodFiles],['release/web/',src.previewHtml,src.previewImages,src.previewCredits,previewFiles]]){
    target[prefix+'index.html']=regionalUpdate(html,record);
    if(photoNeedsUpdate){
      target[prefix+'bird-images.js']=updateImageJs(js,record,record.photoVersion,validated.creditChanged||!validated.existing);
      target[prefix+'photo-credits.html']=changeVersion(updateCredits(credits),'bird-images.js',version);
      target[prefix+'index.html']=changeVersion(target[prefix+'index.html'],'bird-images.js',version);
    }
  }
  const manifest=JSON.parse(src.previewChecksums);
  for(const [p,c] of Object.entries(previewFiles)){const key=p.slice('release/web/'.length);if(!(key in manifest))fail('Preview checksum manifest is missing '+key+'.',409);manifest[key]=await sha256(c);}
  previewFiles['release/checksums.json']=JSON.stringify(manifest,null,2)+'\n';
  return {record,birds,prodFiles,previewFiles,photoVersion:record.photoVersion||null};
}
// Dedicated private GitHub App. The long-lived signing key stays in a Worker secret;
// GitHub issues narrowly scoped, one-hour installation credentials on demand.
const appCredentials=env=>/^[0-9]+$/.test(String(env.GITHUB_APP_ID||''))&&/^[0-9]+$/.test(String(env.GITHUB_INSTALLATION_ID||''))&&/-----BEGIN (?:RSA )?PRIVATE KEY-----/.test(String(env.GITHUB_APP_PRIVATE_KEY||''));
const b64u=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=+$/,'').replace(/\+/g,'-').replace(/\//g,'_');
const json64=value=>b64u(enc.encode(JSON.stringify(value)));
function der(tag,bytes){
  const n=bytes.length;let len=n<128?[n]:[n>>>8,n&255];if(n>=128&&n<256)len=[0x81,n];else if(n>=256)len=[0x82,...len];
  return Uint8Array.from([tag,...len,...bytes]);
}
export function githubKeyDer(pem){
  const m=String(pem).trim().match(/^-----BEGIN (RSA PRIVATE KEY|PRIVATE KEY)-----\s*([A-Za-z0-9+/=\s]+)-----END \1-----$/);
  if(!m)fail('GitHub App signing key is not a supported PEM private key.',503);
  const bytes=b64bytes(m[2].replace(/\s+/g,''));
  if(m[1]==='PRIVATE KEY')return bytes;
  // Wrap GitHub's PKCS#1 RSA key in the PKCS#8 PrivateKeyInfo format for Web Crypto.
  const rsaAlgorithm=[0x30,0x0d,0x06,0x09,0x2a,0x86,0x48,0x86,0xf7,0x0d,0x01,0x01,0x01,0x05,0x00];
  return der(0x30,Uint8Array.from([0x02,0x01,0x00,...rsaAlgorithm,...der(0x04,bytes)]));
}
let appTokenCache=null;
export async function githubAppToken(env,fetcher=fetch){
  if(!appCredentials(env))fail('GitHub App publishing credentials are not configured.',503);
  const app=String(env.GITHUB_APP_ID),installation=String(env.GITHUB_INSTALLATION_ID);
  // Cache only in the current Worker isolate; refreshing automatically before expiry.
  const cacheKey=app+':'+installation+':'+await sha256(env.GITHUB_APP_PRIVATE_KEY);
  if(appTokenCache?.key===cacheKey&&appTokenCache.until>Date.now()+120000)return appTokenCache.token;
  let jwt;
  try{
    const key=await crypto.subtle.importKey('pkcs8',githubKeyDer(env.GITHUB_APP_PRIVATE_KEY),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
    const now=Math.floor(Date.now()/1000),unsigned=json64({alg:'RS256',typ:'JWT'})+'.'+json64({iat:now-60,exp:now+540,iss:app});
    jwt=unsigned+'.'+b64u(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,enc.encode(unsigned)));
  }catch{fail('GitHub App signing key is invalid. Contact the maintainer.',503);}
  const r=await fetcher('https://api.github.com/app/installations/'+installation+'/access_tokens',{method:'POST',headers:{Authorization:'Bearer '+jwt,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'Pokkhi-Admin','Content-Type':'application/json'},body:JSON.stringify({repositories:[PROD.split('/')[1],PREVIEW.split('/')[1]],permissions:{contents:'write'}})});
  if(!r.ok)fail('GitHub App credential exchange failed ('+r.status+'). Verify its installation and repository scope.',503);
  const v=await r.json(),until=Date.parse(v.expires_at);
  if(typeof v.token!=='string'||!v.token||!Number.isFinite(until)||until<=Date.now()+120000||v.permissions?.contents!=='write')fail('GitHub did not return a valid write credential.',503);
  if(Array.isArray(v.repositories)){
    const expected=[PROD,PREVIEW].map(x=>x.toLowerCase()).sort(),actual=v.repositories.map(x=>String(x.full_name).toLowerCase()).sort();
    if(JSON.stringify(expected)!==JSON.stringify(actual))fail('GitHub App repository scope does not match Pokkhi.',503);
  }
  appTokenCache={key:cacheKey,token:v.token,until};
  return v.token;
}
export class GitHub{
  constructor(token,fetcher=fetch){this.token=token;this.fetcher=(input,init)=>fetcher(input,init);}
  async call(repo,path,method='GET',data){
    if(![PROD,PREVIEW].includes(repo))fail('Invalid repository.',500);
    const r=await this.fetcher('https://api.github.com/repos/'+repo+path,{method,headers:{...(this.token?{Authorization:'Bearer '+this.token}:{}),Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'Pokkhi-Admin','Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{})});
    let result;try{result=await r.json()}catch{result={}};
    if(!r.ok)fail('GitHub '+method+' request failed ('+r.status+'). '+(r.status===409||r.status===422?'The repository may have changed; reload and review.':r.status===401||r.status===403?'Check the scoped publishing credential and repository permissions.':'Try again shortly.'),r.status===409||r.status===422?409:r.status===401||r.status===403?503:502);
    return result;
  }
  async head(repo){const x=await this.call(repo,'/git/ref/heads/main');const sha=x.object?.sha;if(!REF.test(sha||''))fail('Could not read the repository head.',502);const c=await this.call(repo,'/git/commits/'+sha);return {sha,tree:c.tree.sha};}
  async file(repo,path,ref){if(!REF.test(ref)||![PROD,PREVIEW].includes(repo))fail('Invalid source reference.',500);const r=await this.fetcher('https://raw.githubusercontent.com/'+repo+'/'+ref+'/'+path.split('/').map(encodeURIComponent).join('/'),{headers:{Accept:'text/plain'}});if(!r.ok)fail('GitHub file '+path+' was not readable.',502);return r.text();}
  async stage(repo,head,files,photo,record,message){
    /** @type {Array<{path:string,mode:string,type:string,content?:string,sha?:string}>} */
    const tree=Object.entries(files).map(([path,content])=>({path,mode:'100644',type:'blob',content}));
    if(photo){const b=await this.call(repo,'/git/blobs','POST',{content:photo,encoding:'base64'});if(!REF.test(b.sha||''))fail('GitHub image blob could not be created.',502);for(const dir of ['images/birds/','images/birds/cards/'])tree.push({path:dir+record.id+'.avif',mode:'100644',type:'blob',sha:b.sha});}
    const t=await this.call(repo,'/git/trees','POST',{base_tree:head.tree,tree});const commit=await this.call(repo,'/git/commits','POST',{message,tree:t.sha,parents:[head.sha]});if(!REF.test(commit.sha||''))fail('GitHub commit could not be staged.',502);return commit.sha;
  }
  async advance(repo,expected,commit){const check=await this.head(repo);if(check.sha!==expected)fail('Another update was published while you were editing. Reload before retrying.',409);await this.call(repo,'/git/refs/heads/main','PATCH',{sha:commit,force:false});}
}
async function sources(gh,onlyCatalogue=false,snapshot=null){
  if(snapshot&&!onlyCatalogue)fail('A fixed read-only snapshot cannot be published.',503);
  const [prod,preview]=snapshot?[{sha:snapshot.prod},{sha:snapshot.preview}]:await Promise.all([gh.head(PROD),gh.head(PREVIEW)]);
  const [birdsText,prodHtml]=await Promise.all([gh.file(PROD,'data/birds.json',prod.sha),gh.file(PROD,'explorer/index.html',prod.sha)]);
  const birds=JSON.parse(birdsText);const cat=catalogue(birds,prodHtml);
  if(onlyCatalogue)return {prod,preview,birds,prodHtml,cat};
  const [home,appJs,prodImages,prodCredits,previewHtml,previewImages,previewCredits,previewChecksums]=await Promise.all([
    gh.file(PROD,'index.html',prod.sha),gh.file(PROD,'js/app.js',prod.sha),gh.file(PROD,'explorer/bird-images.js',prod.sha),gh.file(PROD,'explorer/photo-credits.html',prod.sha),
    gh.file(PREVIEW,'release/web/index.html',preview.sha),gh.file(PREVIEW,'release/web/bird-images.js',preview.sha),gh.file(PREVIEW,'release/web/photo-credits.html',preview.sha),gh.file(PREVIEW,'release/checksums.json',preview.sha)]);
  return {prod,preview,birds,prodHtml,cat,home,appJs,prodImages,prodCredits,previewHtml,previewImages,previewCredits,previewChecksums};
}
function checkBase(body,s){if(!obj(body.base)||body.base.prod!==s.prod.sha||body.base.preview!==s.preview.sha)fail('The site has changed since you loaded it. Refresh the catalogue and review your changes again.',409)}
async function parseBody(req){
  if(req.headers.get('content-type')?.split(';')[0]!=='application/json')fail('Expected a JSON request.',415);
  const len=Number(req.headers.get('content-length'));if(len>MAX_BODY)fail('Upload too large.',413);
  if(!req.body)fail('Empty request.');
  const reader=req.body.getReader();let n=0,parts=[];
  try{for(;;){const {value,done}=await reader.read();if(done)break;n+=value.byteLength;if(n>MAX_BODY){await reader.cancel();fail('Upload too large.',413)}parts.push(value)}}finally{reader.releaseLock()}
  const bytes=new Uint8Array(n);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.length;}
  try{return JSON.parse(dec.decode(bytes))}catch{fail('Invalid request JSON.')}
}
async function asset(path,env,fetcher,config){
  const file=ASSETS[path];if(!file)return json({error:'Not found'},404);
  const ref=env.ASSET_REF;if(!REF.test(ref||''))fail('Admin interface deployment is not configured.',503);
  const r=await fetcher('https://raw.githubusercontent.com/'+PROD+'/'+ref+'/'+ASSET_PATH+file);
  if(!r.ok)fail('Admin interface assets could not be loaded.',503);
  const extension=file.slice(file.lastIndexOf('.'));const headers={...securityHeaders(file==='index.html'?config:null),'Content-Type':MIME[extension]||'text/plain; charset=utf-8','Cache-Control':file==='index.html'?'no-store':'private, max-age=3600'};
  return new Response(r.body,{headers});
}
export async function handle(req,env,fetcher=fetch){
  try{
    const url=new URL(req.url),path=url.pathname;
    const config=authConfig(env);
    // Public shell and SDK configuration contain no directory information or private keys.
    // Only the dedicated verified custom domain can authenticate; workers.dev cannot publish.
    if(req.method==='GET'&&path==='/api/auth-config'){
      if(!config||url.origin!==config.origin)return json({configured:false,message:'Secure sign-in is being configured. Publishing is locked.'});
      return json({configured:true,publishableKey:config.pk,issuer:config.issuer});
    }
    if(req.method==='GET'&&!path.startsWith('/api/'))return asset(path,env,fetcher,config&&url.origin===config.origin?config:null);
    const identity=await authenticate(req,env,fetcher);
    const publishingConfigured=appCredentials(env)&&env.ENABLE_PUBLISHING==='true';
    if(path==='/api/session'&&req.method==='GET')return json({email:identity.email,publishingConfigured,publishingCheckAvailable:appCredentials(env)&&!publishingConfigured&&env.ENABLE_PUBLISH_CHECK==='true'});
    const gh=new GitHub(publishingConfigured?await githubAppToken(env,fetcher):null,fetcher);
    const snapshot=publishingConfigured?null:REVIEW_SNAPSHOT;
    if(path==='/api/publishing-check'&&req.method==='POST'){
      if(env.ENABLE_PUBLISH_CHECK!=='true'||publishingConfigured)fail('Publishing check is disabled.',403);
      if(req.headers.get('Origin')!==url.origin)fail('Cross-origin publishing is not allowed.',403);
      const body=await parseBody(req);if(body?.confirmed!==true)fail('Confirm the nonpublishing credential check.');
      const testGit=new GitHub(await githubAppToken(env,fetcher),fetcher);
      const checks=await Promise.all([PROD,PREVIEW].map(async repo=>{
        const head=await testGit.head(repo);
        // Create an unattached, identical-tree commit. No branch or public data is changed.
        const commit=await testGit.call(repo,'/git/commits','POST',{message:'Pokkhi Admin credential check (no changes)',tree:head.tree,parents:[head.sha]});
        if(!REF.test(commit.sha||''))fail('GitHub App write check failed.',503);
        return {repo,read:true,write:true};
      }));
      return json({checks,publicBranchesChanged:false});
    }
    if(path==='/api/catalog'&&req.method==='GET'){
      const s=await sources(gh,true,snapshot);
      return json({email:identity.email,base:{prod:s.prod.sha,preview:s.preview.sha},birds:s.birds,taxonomy:s.cat.taxonomy,crosswalk:s.cat.crosswalk,snapshotDate:snapshot?.date||null,reference:'AviList v2026 species catalogued in Pokkhi Explorer'});
    }
    if(req.method!=='POST'||!['/api/validate','/api/publish'].includes(path))return json({error:'Not found'},404);
    if(req.headers.get('Origin')!==url.origin)fail('Cross-origin publishing is not allowed.',403);
    if(path==='/api/publish'&&!publishingConfigured)fail('Publishing is locked. The site maintainer must enable the verified publishing credential.',503);
    const body=await parseBody(req);if(!obj(body))fail('Invalid request.');
    const s=await sources(gh,path==='/api/validate',snapshot);checkBase(body,s);
    if(path==='/api/validate'){
      const draft=validateDraft(body.draft,s.cat,body.hasPhoto===true);
      return json({record:draft.record,original:draft.existing,changed:draft.changed,warnings:draft.warnings,photoChanged:draft.photoChanged,taxonomy:draft.tax});
    }
    if(body.confirmed!==true)fail('Review and confirm the publication first.');
    const photo=body.photoBase64?b64bytes(body.photoBase64):null;
    if(photo)inspectAvif(photo);
    const draft=validateDraft(body.draft,s.cat,Boolean(photo));
    if(!draft.changed.length&&!photo&&!draft.creditChanged)fail('There are no changes to publish.');
    const version='admin'+Date.now().toString(36);
    const plan=await planChanges(s,draft,photo,version);
    // Stage both validated commits before moving either public branch. No force pushes.
    const message='Pokkhi Admin: '+(draft.existing?'update ':'add ')+plan.record.id;
    const [prodCommit,previewCommit]=await Promise.all([
      gh.stage(PROD,s.prod,plan.prodFiles,body.photoBase64||null,plan.record,message),
      gh.stage(PREVIEW,s.preview,plan.previewFiles,null,plan.record,message+' (Explorer sync)')]);
    const [prodHead,previewHead]=await Promise.all([gh.head(PROD),gh.head(PREVIEW)]);
    if(prodHead.sha!==s.prod.sha||previewHead.sha!==s.preview.sha)fail('Another edit was published during staging. Nothing was published by this request. Reload and try again.',409);
    await gh.advance(PROD,s.prod.sha,prodCommit);
    try{await gh.advance(PREVIEW,s.preview.sha,previewCommit)}catch(e){return json({published:true,previewSynced:false,record:plan.record,prodCommit,previewCommit,warning:'Directory and production Explorer were published. Experimental Explorer sync failed; reload the catalogue and retry the edit or contact the maintainer. Do not add the species again.'},207)}
    return json({published:true,previewSynced:true,record:plan.record,prodCommit,previewCommit,photoVersion:plan.photoVersion,message:'Published to both repositories. GitHub Pages may take a few minutes to deploy.'});
  }catch(e){
    const path=new URL(req.url).pathname;
    const fallback=path==='/api/catalog'?'The catalogue could not be loaded. No data was changed. Refresh to try again.':path==='/api/validate'?'Draft validation could not finish. No data was changed. Try again.':path==='/api/publish'?'Unexpected error. No publication result could be verified. Reload before retrying.':'The service could not complete this request. Try again.';
    if(!e.status)console.error('Pokkhi Admin request failed', {route:['/api/catalog','/api/session','/api/validate','/api/publish'].includes(path)?path:'other',type:e instanceof TypeError?'TypeError':e instanceof SyntaxError?'SyntaxError':'Error'});
    return json({error:e.status?e.message:fallback,detail:e.status?e.detail:undefined},e.status||500);
  }
}
export default {fetch(req,env){return handle(req,env)}};
