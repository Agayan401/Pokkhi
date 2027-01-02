const $=id=>document.getElementById(id),norm=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
let data=null,selected=null,mode='edit',photo=null,photoURL='',converter=null,reviewed=null,busy=false,dirty=false,clerk=null,publishingEnabled=false;
const fields=['name','sci','assamese','phonetic','iucn','ebird','description','author','license','source'];
function show(el,text,cls=''){el.textContent=text;el.className=cls;el.hidden=!text;}
function error(message){show($('form-error'),message)}
function setBusy(value){busy=value;for(const id of ['add','reload','search','review','publish','back','cancel'])$(id).disabled=value||(id!=='reload'&&!data)||(id==='publish'&&!publishingEnabled);}
async function api(path,body){
 const token=await clerk?.session?.getToken();
 if(!token)throw Error('Your session has expired. Sign in again.');
 const r=await fetch('/api/'+path,{credentials:'same-origin',headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
 let out;try{out=await r.json()}catch{throw Error('The service could not respond. Please try again.')}if(!r.ok)throw Error(out.error||'Request failed.');return out;
}
function visibleBirds(){
 const q=norm($('search').value);return data.birds.filter(b=>!q||[b.name,b.scientificName,b.assameseName,b.assameseTransliteration,data.crosswalk[b.id]].some(s=>norm(s).includes(q))).sort((a,b)=>a.name.localeCompare(b.name,'en'));
}
function renderList(){
 if(!data)return;const list=visibleBirds();$('count').textContent='· '+data.birds.length;$('result-count').textContent=list.length+' matching species';const frag=document.createDocumentFragment();
 for(const bird of list){const li=document.createElement('li'),btn=document.createElement('button'),label=document.createElement('span'),name=document.createElement('strong'),sci=document.createElement('em'),assamese=document.createElement('span'),status=document.createElement('span');btn.type='button';btn.className='bird'+(selected?.id===bird.id?' selected':'');btn.setAttribute('aria-pressed',String(selected?.id===bird.id));label.className='bird-label';name.textContent=bird.name;sci.textContent=bird.scientificName;status.className='status';status.textContent=bird.iucnStatus||'';label.append(name,sci);if(bird.assameseName?.trim()){assamese.className='bird-assamese';assamese.lang='as';assamese.textContent=bird.assameseName;label.append(assamese)};btn.append(label,status);btn.onclick=()=>{if(!busy&&canLeave())openEditor(bird)};li.append(btn);frag.append(li);}
 $('bird-list').replaceChildren(frag);
}
function canLeave(){return !dirty||confirm('Discard unsaved changes?')}
function syncCreditFields(){const active=!!photo||$('edit-credit').checked;$('edit-credit').closest('label').hidden=!selected||!!photo;$('credit-fields').hidden=!active;for(const k of ['author','license','source','rights'])$(k).disabled=!active;$('rights').required=active;if(!active)$('rights').checked=false;}
function clearPhoto(){if(converter){converter.terminate();converter=null}if(photoURL)URL.revokeObjectURL(photoURL);photoURL='';photo=null;$('new-image').hidden=true;$('new-image').removeAttribute('src');$('no-new').hidden=false;$('clear-photo').hidden=true;$('file').value='';$('file-status').textContent='AVIF files are preserved. Other supported images are converted on this device.';$('review').disabled=busy;syncCreditFields();}
function openEditor(bird){
 clearPhoto();selected=bird;mode=bird?'edit':'add';dirty=false;reviewed=null;$('review-box').hidden=true;$('editor').hidden=false;$('empty').hidden=true;$('mode').textContent=bird?'Existing Directory entry':'New Directory entry';$('editor-title').textContent=bird?.name||'Add species';show($('editor-assamese'),bird?.assameseName||'');$('tax-picker').hidden=!!bird;$('tax-search').value='';$('tax-search').disabled=!!bird;$('tax-options').hidden=true;
 const credit=bird?.photoCredit||{};const v={name:bird?.name,sci:bird?data.crosswalk[bird.id]||bird.scientificName:'',assamese:bird?.assameseName,phonetic:bird?.assameseTransliteration,iucn:bird?.iucnStatus,ebird:bird?.ebird?.speciesCode,description:bird?.description,author:credit.author,license:credit.license||'Rights retained',source:credit.source};
 for(const k of fields)$(k).value=v[k]||'';$('rights').checked=false;$('edit-credit').checked=false;$('edit-credit').disabled=!bird;$('edit-credit').closest('label').hidden=!bird;show($('current-credit'),bird?'Current credit: '+(credit.author||'Pokkhi directory')+' · '+(credit.license||'Rights retained'):'','small credit-summary');syncCreditFields();
 $('current-photo-slot').hidden=!bird;$('photo-slots').classList.toggle('single-photo',!bird);$('new-photo-label').textContent=bird?'Replacement photo':'Species photograph';$('new-image').alt=bird?'Replacement photograph':'Species photograph';
 const image=$('current-image');image.hidden=!bird;$('no-current').hidden=!!bird;if(bird){image.src='https://pokkhi.in/'+bird.image+(bird.photoVersion?'?v='+encodeURIComponent(bird.photoVersion):'');image.onerror=()=>{image.hidden=true;$('no-current').hidden=false;$('no-current').textContent='Photo unavailable';}}else image.removeAttribute('src');$('no-current').textContent='No current photo';
 taxStatus();error('');renderList();if(matchMedia('(max-width:740px)').matches)$('editor').scrollIntoView({behavior:'smooth',block:'start'});
}
function taxStatus(){
 const t=data?.taxonomy.find(x=>norm(x.sci)===norm($('sci').value));
 $('tax-status').textContent=t?'Accepted name: '+t.name+' · '+(t.family||'')+' · '+t.reports.toLocaleString()+' mapped reports':$('sci').value?'Scientific name will be verified before publication.':'Choose an accepted species.';
}
function searchTax(){
 const q=norm($('tax-search').value), box=$('tax-options');box.replaceChildren();if(q.length<2){box.hidden=true;return}
 const matches=data.taxonomy.filter(t=>[t.name,t.sci,...t.aliases].some(x=>norm(x).includes(q))).slice(0,20);for(const t of matches){const btn=document.createElement('button');btn.type='button';const duplicate=data.birds.find(b=>(data.crosswalk[b.id]||b.scientificName)===t.sci);btn.textContent=t.name+' — '+t.sci+(duplicate?' · Already in directory':'');btn.disabled=!!duplicate;btn.onclick=()=>{$('name').value=t.name;$('sci').value=t.sci;$('tax-search').value=t.name;box.hidden=true;taxStatus();dirty=true};box.append(btn)}if(!matches.length)box.textContent='No matching species in the regional catalogue.';box.hidden=false;
}
function draft(){return {mode,id:selected?.id||'',name:$('name').value,scientificName:$('sci').value,assameseName:$('assamese').value,assameseTransliteration:$('phonetic').value,iucnStatus:$('iucn').value,ebirdCode:$('ebird').value,description:$('description').value,photoCredit:{author:$('author').value,license:$('license').value,source:$('source').value},updateCredit:$('edit-credit').checked,rightsConfirmed:$('rights').checked}}
async function load(){
 setBusy(true);show($('banner'),'Loading the current directory…');try{const s=await api('session');$('account').textContent=s.email;publishingEnabled=s.publishingConfigured===true;$('publishing-check-box').hidden=s.publishingCheckAvailable!==true;data=await api('catalog');show($('banner'),publishingEnabled?'':(data.snapshotDate?'Review-only mode · verified catalogue snapshot '+data.snapshotDate+'. ':'Review-only mode: ')+'You can inspect the directory and validate drafts, but publication is locked until the maintainer enables the publishing credential.');renderList();}catch(e){show($('banner'),e.message);data=null;publishingEnabled=false;$('result-count').textContent='Catalogue unavailable';}finally{setBusy(false);}
}
$('publishing-check').onclick=async()=>{if(busy||!confirm('Test write access to the two repositories without changing any branch or bird record?'))return;const btn=$('publishing-check'),status=$('publishing-check-status');btn.disabled=true;status.textContent='Checking the GitHub App…';try{const r=await api('publishing-check',{confirmed:true});status.textContent=r.checks.map(x=>x.repo+': read and write verified').join(' · ')+'. No public branches changed.';}catch(e){status.textContent=e.message;}finally{btn.disabled=false}};
$('search').oninput=renderList;$('add').onclick=()=>{if(canLeave())openEditor(null)};$('reload').onclick=async()=>{if(!canLeave())return;closeEditor();await load()};$('cancel').onclick=()=>{if(canLeave())closeEditor()};
function closeEditor(){clearPhoto();dirty=false;selected=null;reviewed=null;$('editor').hidden=true;$('review-box').hidden=true;$('empty').hidden=false;renderList()}
$('tax-search').oninput=searchTax;$('sci').oninput=taxStatus;$('edit-credit').onchange=syncCreditFields;
$('editor').addEventListener('input',()=>{dirty=true});
$('clear-photo').onclick=()=>{clearPhoto();dirty=true};
$('file').onchange=async()=>{
 const file=$('file').files[0];if(!file)return;clearPhoto();dirty=true;error('');
 if(file.size>40*1024*1024){error('Choose an image under 40 MB.');return}
 $('file-status').textContent='Checking and preparing '+file.name+'…';$('review').disabled=true;
 let worker;try{worker=new Worker('/codec/convert-worker.js',{type:'module'});converter=worker;const buffer=await file.arrayBuffer();if(converter!==worker){worker.terminate();return}
 worker.onmessage=({data:m})=>{if(converter!==worker)return;if(m.progress){$('file-status').textContent=m.progress;return}worker.terminate();converter=null;$('review').disabled=busy;if(m.error){error(m.error);return}photo=m;$('rights').checked=false;syncCreditFields();photoURL=URL.createObjectURL(new Blob([m.buffer],{type:'image/avif'}));$('new-image').src=photoURL;$('new-image').hidden=false;$('no-new').hidden=true;$('clear-photo').hidden=false;$('file-status').textContent=m.width+' × '+m.height+' · '+(m.buffer.byteLength/1024).toFixed(0)+' KB · '+(m.original?'Original AVIF preserved without re-encoding':'Converted to AVIF');};
 worker.onerror=()=>{if(converter!==worker)return;worker.terminate();converter=null;$('review').disabled=busy;error('Image conversion could not start. Please reload and try again.');};worker.postMessage({buffer,type:file.type},[buffer]);
 }catch(e){worker?.terminate();converter=null;$('review').disabled=busy;error('Could not read the selected image.');}
};
function addLine(list,text){const li=document.createElement('li');li.textContent=text;list.append(li)}
const label={name:'English name',scientificName:'Scientific name',assameseName:'Assamese name',assameseTransliteration:'Phonetic spelling',iucnStatus:'IUCN status',description:'Description',ebird:'eBird code',photoCredit:'Photo credit',image:'Image path',id:'Directory ID'};
function display(v){if(v==null||v==='')return 'Not set';if(typeof v==='object')return v.speciesCode||[v.author,v.license,v.source].filter(Boolean).join(' · ')||JSON.stringify(v);return String(v)}
$('editor').onsubmit=async e=>{e.preventDefault();if(busy||converter)return;error('');setBusy(true);try{const d=draft(),r=await api('validate',{draft:d,base:data.base,hasPhoto:!!photo});if(!r.changed.length&&!photo){error('There are no changes to publish.');return}reviewed={draft:d,base:data.base};$('review-name').textContent=r.record.name+' · '+r.record.scientificName;$('changes').replaceChildren();$('warnings').replaceChildren();
 for(const k of r.changed){addLine($('changes'),(label[k]||k)+': '+(r.original?display(r.original[k])+' → ':'')+display(r.record[k]));}
 if(photo)addLine($('changes'),'Photograph: '+photo.width+' × '+photo.height+' · '+(photo.original?'original AVIF, unchanged bytes':'converted to AVIF'));
 for(const w of r.warnings)addLine($('warnings'),w);$('editor').hidden=true;$('review-box').hidden=false;$('publish-status').textContent='';$('review-box').scrollIntoView({behavior:'smooth',block:'start'});
 }catch(e){error(e.message)}finally{setBusy(false)}};
$('back').onclick=()=>{$('review-box').hidden=true;$('editor').hidden=false;reviewed=null};
function b64(buffer){const bytes=new Uint8Array(buffer);let bin='';for(let i=0;i<bytes.length;i+=32768)bin+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(bin);}
$('publish').onclick=async()=>{if(!reviewed||busy||!publishingEnabled)return;setBusy(true);$('publish-status').textContent='Verifying and saving changes…';try{const r=await api('publish',{...reviewed,confirmed:true,photoBase64:photo?b64(photo.buffer):null});dirty=false;closeEditor();await load();show($('banner'),r.previewSynced?'Published: '+r.record.name+'. Site deployment may take a few minutes.':'Published: '+r.record.name+'. Production was saved, but background synchronisation failed. Contact the maintainer; do not add this species again.',r.previewSynced?'success':'');if(r.prodCommit){const a=document.createElement('a');a.href='https://github.com/Agayan401/Pokkhi/actions';a.textContent='Track deployment on GitHub ↗';a.className='deployment-link';a.target='_blank';a.rel='noopener';$('banner').append(a)}}catch(e){$('publish-status').textContent=e.message}finally{setBusy(false)}};
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
// Clerk's production configuration is exposed by the Worker, but the credentials that
// verify email ownership and publish content never leave the server.
async function loadScript(src,key){
 await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src=src;script.crossOrigin='anonymous';if(key)script.setAttribute('data-clerk-publishable-key',key);script.onload=resolve;script.onerror=()=>reject(Error('Secure sign-in could not load. Please refresh.'));document.head.append(script)});
}
async function start(){
 try{
  const res=await fetch('/api/auth-config',{cache:'no-store'}),config=await res.json();
  if(!config.configured){$('login-status').textContent=config.message||'Administrator authentication is not configured.';return}
  if(!/^https:\/\/[a-z0-9.-]+\.pokkhi\.in$/.test(config.issuer)||!config.publishableKey.startsWith('pk_live_'))throw Error('Secure sign-in configuration is invalid.');
  await loadScript(config.issuer+'/npm/@clerk/ui@1/dist/ui.browser.js');
  await loadScript(config.issuer+'/npm/@clerk/clerk-js@6/dist/clerk.browser.js',config.publishableKey);
  clerk=window.Clerk; if(!clerk)throw Error('Secure sign-in could not start.');
  if(typeof window.__internal_ClerkUICtor!=='function')throw Error('Secure sign-in interface could not load. Please refresh.');
  await clerk.load({ui:{ClerkUI:window.__internal_ClerkUICtor}});
  let active=false;
  async function sync(){
   if(!clerk.session){active=false;data=null;publishingEnabled=false;$('workspace-main').hidden=true;$('login').hidden=false;$('sign-out').hidden=true;$('account').textContent='Administrator sign-in';$('login-status').textContent='';if(!$('clerk-sign-in').hasChildNodes())clerk.mountSignIn($('clerk-sign-in'),{routing:'hash',forceRedirectUrl:location.origin+'/',fallbackRedirectUrl:location.origin+'/',signUpForceRedirectUrl:location.origin+'/'});return}
   if(active)return;active=true;clerk.unmountSignIn($('clerk-sign-in'));$('sign-out').hidden=false;
   try{const session=await api('session');$('account').textContent=session.email;$('login').hidden=true;$('workspace-main').hidden=false;await load()}
   catch(err){$('workspace-main').hidden=true;$('login').hidden=false;$('login-status').textContent=err.message;$('account').textContent='Access restricted'}
  }
  $('sign-out').onclick=async()=>{if(!canLeave())return;dirty=false;await clerk.signOut({redirectUrl:location.origin+'/'})};
  await sync();clerk.addListener(()=>{void sync()});
 }catch(err){$('login-status').textContent=err.message||'Secure sign-in could not load.'}
}
start();
