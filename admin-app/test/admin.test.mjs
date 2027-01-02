import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
import {catalogue,validateDraft,inspectAvif,planChanges,authenticate,handle,githubAppToken,githubKeyDer} from '../worker.mjs';
const require=createRequire(import.meta.url),sharp=require('sharp');
const file=n=>fs.readFileSync(new URL('fixtures/'+n,import.meta.url),'utf8');
const src={birds:JSON.parse(file('birds.json')),home:file('index.html'),appJs:file('js_app.js'),prodHtml:file('explorer_index.html'),prodImages:file('explorer_bird-images.js'),prodCredits:file('explorer_photo-credits.html'),previewHtml:file('preview_index.html'),previewImages:file('preview_bird-images.js'),previewCredits:file('preview_photo-credits.html'),previewChecksums:file('preview_checksums.json')};
const cat=catalogue(src.birds,src.prodHtml);
const existing=src.birds[0];
const draft={mode:'edit',id:existing.id,name:existing.name,scientificName:existing.scientificName,assameseName:existing.assameseName,assameseTransliteration:existing.assameseTransliteration,iucnStatus:existing.iucnStatus,description:existing.description,ebirdCode:existing.ebird.speciesCode,rightsConfirmed:true,photoCredit:{author:'Test credit',license:'CC BY 4.0',source:'https://example.org/photo'}};
const photo=new Uint8Array(await sharp({create:{width:160,height:100,channels:3,background:'#35794b'}}).avif({quality:85}).toBuffer());
test('real catalogue and photo-only edit retain ID; existing AVIF validated',()=>{assert.equal(cat.birds.length,555);assert.equal(cat.taxonomy.length,990);const v=validateDraft(draft,cat,true);assert.equal(v.record.id,existing.id);assert.equal(v.record.scientificName,existing.scientificName);assert.equal(inspectAvif(photo).width,160);assert.throws(()=>inspectAvif(new Uint8Array(100)),/AVIF/);});
test('canonical English spelling and stable taxon',()=>{assert.equal(validateDraft({...draft,name:'Abbots Babbler'},cat,true).record.name,existing.name);assert.throws(()=>validateDraft({...draft,scientificName:'Psittacula eupatria'},cat,true),/different species/);assert.throws(()=>validateDraft({...draft,mode:'add'},cat,true),/already in the Directory/);assert.throws(()=>validateDraft({...draft,description:'<script>alert(1)</script>'},cat,true),/plain text/);assert.throws(()=>validateDraft({...draft,rightsConfirmed:false},cat,true),/permission/);});
const extract=(html,id)=>html.match(new RegExp('<script type="application/json" id="'+id+'">([\\s\\S]+?)<\\/script>'))[1];
test('photo replacement preserves mapped observations; both sites reference correct versions and attribution',async()=>{const v=validateDraft(draft,cat,true),p=await planChanges(src,v,photo,'testversion');assert.equal(p.birds.length,555);assert.equal(p.record.photoVersion,crypto.createHash('sha256').update(photo).digest('hex').slice(0,16));assert.equal(extract(p.prodFiles['explorer/index.html'],'data'),extract(src.prodHtml,'data'));assert.equal(extract(p.previewFiles['release/web/index.html'],'data'),extract(src.previewHtml,'data'));assert.match(p.prodFiles['js/app.js'],/adminPhotoSuffix\(bird\)/);assert.match(p.prodFiles['explorer/bird-images.js'],/Test credit/);assert.match(p.prodFiles['explorer/photo-credits.html'],/Original licence/);const manifest=JSON.parse(p.previewFiles['release/checksums.json']);assert.equal(manifest['index.html'],crypto.createHash('sha256').update(p.previewFiles['release/web/index.html']).digest('hex'));assert.doesNotMatch(p.prodFiles['explorer/index.html'],/src="assistant\.js/);new Function(p.prodFiles['explorer/bird-images.js']);new Function(p.prodFiles['js/app.js']);});
test('new species adds one directory entry without inventing a single report',async()=>{const t=cat.taxonomy.find(x=>!Object.values(cat.crosswalk).includes(x.sci)&&x.reports>0);const v=validateDraft({mode:'add',name:t.name.toLowerCase(),scientificName:t.sci,assameseName:'',assameseTransliteration:'',iucnStatus:'NE',description:'',ebirdCode:'',rightsConfirmed:true},cat,true);const p=await planChanges(src,v,photo,'testversion2');assert.equal(p.birds.length,556);assert.equal(p.record.name,t.name);assert.equal(extract(p.prodFiles['explorer/index.html'],'data'),extract(src.prodHtml,'data'));assert.equal(JSON.parse(extract(p.prodFiles['explorer/index.html'],'regionalNames'))[t.sci][3],p.record.id);});
test('Clerk production JWT, verified primary email, live session and exact allowlist',async()=>{
 const {publicKey,privateKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
 const jwk={...publicKey.export({format:'jwk'}),kid:'test-key',alg:'RS256'};
 const issuer='https://clerk.admin.pokkhi.in',origin='https://admin.pokkhi.in';
 const env={CLERK_PUBLISHABLE_KEY:'pk_live_'+Buffer.from('clerk.admin.pokkhi.in$').toString('base64'),CLERK_SECRET_KEY:'sk_live_mock_only',CLERK_APP_ORIGIN:origin,ADMIN_EMAILS:'admin@example.org'};
 const now=Math.floor(Date.now()/1000),b64=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 const tok=(claim={})=>{let s=b64({alg:'RS256',kid:'test-key'})+'.'+b64({iss:issuer,azp:origin,iat:now,nbf:now-1,exp:now+60,sub:'user_abc',sid:'sess_abc',...claim});return s+'.'+crypto.sign('RSA-SHA256',Buffer.from(s),privateKey).toString('base64url')};
 const req=(t,path='/api/session',host=origin,extras={})=>new Request(host+path,{headers:{Authorization:'Bearer '+t},...extras});
 let email='admin@example.org',verified='verified',status='active',locked=false,gitCalls=0,appCalls=0,staged=0;
 const appKeys=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
 const appEnv={...env,GITHUB_APP_ID:'123',GITHUB_INSTALLATION_ID:'456',GITHUB_APP_PRIVATE_KEY:appKeys.privateKey.export({format:'pem',type:'pkcs1'})};
 const f=async function(url,opts){
  // Cloudflare's native fetch rejects a non-global receiver; Node's fetch does not.
  assert.equal(this,undefined,'fetch must be invoked without a custom receiver');
  if(url===issuer+'/.well-known/jwks.json')return Response.json({keys:[jwk]});
  if(url==='https://api.github.com/app/installations/456/access_tokens'){
    appCalls++;assert.equal(opts.method,'POST');
    const [h,p,sig]=opts.headers.Authorization.slice(7).split('.');
    assert.equal(JSON.parse(Buffer.from(p,'base64url')).iss,'123');assert.ok(crypto.verify('RSA-SHA256',Buffer.from(h+'.'+p),appKeys.publicKey,Buffer.from(sig,'base64url')));
    assert.deepEqual(JSON.parse(opts.body),{repositories:['Pokkhi','pokkhi-habitat-explorer'],permissions:{contents:'write'}});
    return Response.json({token:'mock_write',expires_at:new Date(Date.now()+3600000).toISOString(),permissions:{contents:'write'},repositories:[{full_name:'Agayan401/Pokkhi'},{full_name:'Agayan401/pokkhi-habitat-explorer'}]});
  }
  if(url.startsWith('https://api.github.com/repos/')){
    gitCalls++;
    if(opts.method==='POST'&&url.endsWith('/git/commits')){assert.equal(opts.headers.Authorization,'Bearer mock_write');const b=JSON.parse(opts.body);assert.equal(b.tree,'b'.repeat(40));assert.deepEqual(b.parents,['a'.repeat(40)]);staged++;return Response.json({sha:'c'.repeat(40)});}
    assert.equal(opts.method,'GET');if(!opts.headers.Authorization)return Response.json({message:'API rate limit exceeded'},{status:403});assert.equal(opts.headers.Authorization,'Bearer mock_write');
    if(url.endsWith('/git/ref/heads/main'))return Response.json({object:{sha:'a'.repeat(40)}});
    if(url.endsWith('/git/commits/'+'a'.repeat(40)))return Response.json({tree:{sha:'b'.repeat(40)}});
  }
  if(url.startsWith('https://raw.githubusercontent.com/')){
    assert.equal(opts.headers.Authorization,undefined);
    if(url.endsWith('/data/birds.json'))return new Response(JSON.stringify(src.birds));
    if(url.endsWith('/explorer/index.html'))return new Response(src.prodHtml);
  }
  assert.equal(opts.headers.Authorization,'Bearer sk_live_mock_only');
  if(url.endsWith('/users/user_abc'))return Response.json({id:'user_abc',locked,banned:false,primary_email_address_id:'idn_first',email_addresses:[{id:'idn_first',email_address:email,verification:{status:verified}}]});
  if(url.endsWith('/sessions/sess_abc'))return Response.json({id:'sess_abc',user_id:'user_abc',status});
  throw Error('Unexpected external request: '+url);
 };
 assert.equal((await authenticate(req(tok()),env,f)).email,'admin@example.org');
 email='other@example.org';await assert.rejects(authenticate(req(tok({email:'admin@example.org'})),env,f),/not authorised/);
 email='admin@example.org';verified='unverified';await assert.rejects(authenticate(req(tok()),env,f),/not authorised/);
 verified='verified';status='revoked';await assert.rejects(authenticate(req(tok()),env,f),/not active/);
 status='active';locked=true;await assert.rejects(authenticate(req(tok()),env,f),/not active/);locked=false;
 await assert.rejects(authenticate(req(tok({exp:now-5})),env,f),/expired/);
 await assert.rejects(authenticate(req(tok({azp:'https://not-admin.example'})),env,f),/not valid/);
 await assert.rejects(authenticate(req(tok(),'/api/session','https://pokkhi-admin.agayan401.workers.dev'),env,f),/verified Pokkhi Admin domain/);
 const forged=tok().split('.');forged[2]=Buffer.from('fake').toString('base64url');await assert.rejects(authenticate(req(forged.join('.')),env,f),/signature/);
 assert.equal((await handle(req('x'),{},f)).status,503);
 const testKey={...env,CLERK_PUBLISHABLE_KEY:env.CLERK_PUBLISHABLE_KEY.replace('pk_live_','pk_test_')};assert.equal((await handle(req(tok()),testKey,f)).status,503);
 const publicConfig=await (await handle(new Request(origin+'/api/auth-config'),env,f)).json();assert.equal(publicConfig.configured,true);assert.equal(publicConfig.publishableKey,env.CLERK_PUBLISHABLE_KEY);assert.doesNotMatch(JSON.stringify(publicConfig),/mock_only|admin@example.org/);
 assert.equal((await handle(req(tok()),env,f)).status,200);assert.equal((await (await handle(req(tok()),env,f)).json()).publishingConfigured,false);
 const catalogResponse=await handle(req(tok(),'/api/catalog'),env,f);
 assert.equal(catalogResponse.status,200);
 const catalogueResult=await catalogResponse.json();
 assert.equal(catalogueResult.birds.length,555);assert.equal(catalogueResult.taxonomy.length,990);
 assert.equal(catalogueResult.base.prod,'42980a5857e81635378c23ce60eb6790e3f36890');assert.equal(catalogueResult.base.preview,'ff9f5c818f97d7d41d0d846c5a80ed8db05b9e6a');assert.equal(catalogueResult.snapshotDate,'2027-01-02');
 const validationRequest=new Request(origin+'/api/validate',{method:'POST',headers:{Authorization:'Bearer '+tok(),Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({base:catalogueResult.base,draft,hasPhoto:true})});
 const validationResponse=await handle(validationRequest,env,f);assert.equal(validationResponse.status,200);assert.equal((await validationResponse.json()).record.id,existing.id);
 assert.equal(gitCalls,0,'snapshot catalogue and review need no GitHub API requests');
 const testEnv={...appEnv,ENABLE_PUBLISH_CHECK:'true',ENABLE_PUBLISHING:'false'};
 const checkReq=()=>new Request(origin+'/api/publishing-check',{method:'POST',headers:{Authorization:'Bearer '+tok(),Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({confirmed:true})});
 const checkResponse=await handle(checkReq(),testEnv,f);assert.equal(checkResponse.status,200);assert.equal((await checkResponse.json()).publicBranchesChanged,false);assert.equal(staged,2);assert.equal(gitCalls,6);assert.equal(appCalls,1);
 assert.equal((await handle(checkReq(),appEnv,f)).status,403);
 const liveEnv={...appEnv,ENABLE_PUBLISHING:'true'};
 const live=await handle(req(tok(),'/api/catalog'),liveEnv,f);assert.equal(live.status,200);
 const liveCat=await live.json();assert.equal(liveCat.base.prod,'a'.repeat(40));assert.equal(liveCat.snapshotDate,null);assert.equal(gitCalls,10);assert.equal(appCalls,1);
 const stale=new Request(origin+'/api/validate',{method:'POST',headers:{Authorization:'Bearer '+tok(),Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({base:catalogueResult.base,draft,hasPhoto:true})});
 assert.equal((await handle(stale,liveEnv,f)).status,409,'review snapshot cannot be used when publishing is enabled');
 const p=new Request(origin+'/api/publish',{method:'POST',headers:{Authorization:'Bearer '+tok(),Origin:origin,'Content-Type':'application/json'},body:'{}'});assert.equal((await handle(p,env,f)).status,503);
});

test('GitHub-generated RSA PEM and PKCS8 keys work with Web Crypto',async()=>{
 const {privateKey,publicKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
 for(const type of ['pkcs1','pkcs8']){
  const bytes=githubKeyDer(privateKey.export({type,format:'pem'}));
  const key=await crypto.subtle.importKey('pkcs8',bytes,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
  assert.ok(crypto.verify('RSA-SHA256',Buffer.from('test'),publicKey,Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,Buffer.from('test')))));
 }
 assert.throws(()=>githubKeyDer('not a key'),/PEM/);
});
