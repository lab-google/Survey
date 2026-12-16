const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const file=process.argv[2]||'backend/google-auth/GoogleAuth.gs';
const key=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...key.publicKey.export({format:'jwk'}),kid:'fixture-key',alg:'RS256',use:'sig'};
const cache=new Map(),tables=new Map(),sessions=new Map();
let lock=false;
const admins=[{admin_id:'old-1',admin_name:'Existing',email:'existing@example.com',status:'active',role:'user',password:'legacy-pass'},{admin_id:'disabled-1',admin_name:'Disabled',email:'disabled@example.com',status:'disabled',role:'user',password:'legacy-pass'}];
function sheet(rows){return {rows,appendRow(row){if(!this.headers){this.headers=row;return;}this.rows.push(Object.fromEntries(this.headers.map((h,i)=>[h,row[i]])));}};}
tables.set('管理員設定',sheet(admins));
const db={getSheetByName:n=>tables.get(n)||null,insertSheet(n){const s=sheet([]);tables.set(n,s);return s;}};
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const ctx=vm.createContext({
  Utilities:{getUuid:crypto.randomUUID,base64DecodeWebSafe:s=>[...Buffer.from(s,'base64url')],newBlob:b=>({getDataAsString:()=>Buffer.from(b.map(x=>x&255)).toString('utf8')}),computeDigest:(_alg,s)=>[...crypto.createHash('sha256').update(s).digest()],DigestAlgorithm:{SHA_256:'SHA_256'},Charset:{UTF_8:'UTF_8'}},
  CacheService:{getScriptCache:()=>({get:k=>cache.get(k)||null,put:(k,v)=>cache.set(k,v),remove:k=>cache.delete(k)})},
  UrlFetchApp:{fetch:()=>({getResponseCode:()=>200,getContentText:()=>JSON.stringify({keys:[jwk]}),getAllHeaders:()=>({'Cache-Control':'max-age=3600'})})},
  apiError_:(code,message)=>Object.assign(Error(message),{code}),validEmail_:e=>/^[^@]+@[^@]+\.[^@]+$/.test(e),
  withLock_:fn=>{assert.equal(lock,false,'Nested lock');lock=true;try{return fn();}finally{lock=false;}},
  master_:()=>db,rows_:s=>s.rows,sha256_:hash,now_:()=>new Date().toISOString(),
  createSession_:(_kind,identity)=>{const t=crypto.randomUUID();sessions.set(t,identity);return t;},
  session_:(token)=>sessions.get(token),publicAdmin_:a=>({id:a.admin_id,email:a.email,name:a.admin_name,role:a.role}),
  register_:i=>{assert.equal(i.password,i.confirmPassword);assert(i.password.length>=8&&i.password.length<=64);assert(!admins.some(a=>a.email===i.email));const a={admin_id:'new-'+admins.length,admin_name:'New',email:i.email,status:'active',role:'user',password:i.password};admins.push(a);return {ok:true,data:{token:ctx.createSession_('admin',a),admin:ctx.publicAdmin_(a)}};},
  adminLogin_:i=>{const a=admins.find(a=>a.email===i.email&&a.password===i.password&&a.status==='active');if(!a)throw ctx.apiError_('INVALID_LOGIN','bad login');return {ok:true,data:{token:ctx.createSession_('admin',a),admin:ctx.publicAdmin_(a)}};}
});
new vm.Script(fs.readFileSync(file,'utf8')).runInContext(ctx);
function start(){return ctx.surveyGoogleChallenge_({}).data;}
function token(ch,overrides={},privateKey=key.privateKey,header={}){const now=Math.floor(Date.now()/1000);const h=Buffer.from(JSON.stringify({alg:'RS256',kid:jwk.kid,...header})).toString('base64url');const p=Buffer.from(JSON.stringify({iss:'https://accounts.google.com',aud:ctx.SURVEY_GOOGLE_CLIENT_ID,sub:'google-new',email:'new@example.com',email_verified:true,nonce:ch.nonce,iat:now,exp:now+3600,...overrides})).toString('base64url');return h+'.'+p+'.'+crypto.sign('sha256',Buffer.from(h+'.'+p),privateKey).toString('base64url');}
function login(ch,t,password){return ctx.surveyGoogleLogin_({challengeId:ch.challengeId,credential:t,password});}
let ch=start(),t=token(ch);const first=login(ch,t);assert.equal(first.data.admin.email,'new@example.com');assert.equal(admins.length,3);assert.throws(()=>login(ch,t),{code:'GOOGLE_AUTH_INVALID'});
ch=start();assert.equal(login(ch,token(ch)).data.admin.id,first.data.admin.id);assert.equal(admins.length,3);
const a=admins[2];a.email='changed@example.com';ch=start();assert.equal(login(ch,token(ch)).data.admin.email,'changed@example.com');
ch=start();t=token(ch,{sub:'existing-sub',email:'existing@example.com'});assert.throws(()=>login(ch,t),{code:'GOOGLE_LINK_REQUIRED'});assert.throws(()=>login(ch,t,'wrong'),{code:'INVALID_LOGIN'});
ch=start();t=token(ch,{sub:'existing-sub',email:'existing@example.com'});assert.equal(login(ch,t,'legacy-pass').data.admin.id,'old-1');ch=start();assert.equal(login(ch,token(ch,{sub:'existing-sub',email:'existing@example.com'})).data.admin.id,'old-1');
ch=start();t=token(ch,{sub:'different-sub',email:'existing@example.com'});assert.throws(()=>login(ch,t,'legacy-pass'),{code:'GOOGLE_LINK_CONFLICT'});
admins[0].status='disabled';ch=start();assert.throws(()=>login(ch,token(ch,{sub:'existing-sub',email:'existing@example.com'})),{code:'GOOGLE_ACCOUNT_UNAVAILABLE'});
for(const overrides of [{aud:'wrong'},{iss:'https://example.com'},{exp:1},{nonce:'wrong'},{email_verified:false},{sub:''},{azp:'wrong'},{iat:Math.floor(Date.now()/1000)+1000}]){
  ch=start();assert.throws(()=>login(ch,token(ch,overrides)),{code:'GOOGLE_AUTH_INVALID'});
}
ch=start();const other=crypto.generateKeyPairSync('rsa',{modulusLength:2048});assert.throws(()=>login(ch,token(ch,{},other.privateKey)),{code:'GOOGLE_AUTH_INVALID'});
ch=start();assert.throws(()=>login(ch,token(ch,{},key.privateKey,{alg:'none'})),{code:'GOOGLE_AUTH_INVALID'});
ch=start();assert.throws(()=>login(ch,'bad'),{code:'GOOGLE_AUTH_INVALID'});
console.log('PASS: RSA signature, claims, replay, new registration, returning login, email changes, legacy linking, wrong password, conflicting binding, disabled account.');

{
ctx.Utilities.base64EncodeWebSafe=b=>Buffer.from(b).toString("base64url");
const reply=(status,data)=>({getResponseCode:()=>status,getContentText:()=>JSON.stringify(data)});
let identity={sub:'redirect-test-001',email:'redirect-fixture@example.test',email_verified:true};
let exchangeCount=0;
ctx.UrlFetchApp.fetch=(url,opts)=>{
  if(url===ctx.SURVEY_OAUTH_BASE+'/token?grant_type=pkce'){
    exchangeCount++;
    const p=JSON.parse(opts.payload);
    assert.equal(p.auth_code,'fixture-code');
    assert.match(p.code_verifier,/^[a-f0-9]{64}$/);
    return reply(200,{provider_token:'fixture-provider-token',user:{identities:[{provider:'google',identity_data:{sub:identity.sub}}]}});
  }
  assert.equal(url,'https://openidconnect.googleapis.com/v1/userinfo');
  assert.equal(opts.headers.Authorization,'Bearer fixture-provider-token');
  return reply(200,identity);
};
const begin=()=>ctx.surveyGoogleChallenge_({mode:'redirect'}).data;
let a=begin(),u=new URL(a.url);
assert.equal(u.hostname,'unapiwajmgqqtdkixaab.supabase.co');
assert.equal(u.searchParams.get('redirect_to'),'https://lab-google.github.io/Survey/');
assert.equal(u.searchParams.get('provider'),'google');
assert.equal(u.searchParams.get('code_challenge_method'),'s256');
assert.equal(u.searchParams.get('code_challenge'),crypto.createHash('sha256').update(cache.get('survey.google.challenge.'+a.challengeId)).digest('base64url'));
let loginRedirect=ctx.surveyGoogleLogin_({mode:'redirect',code:'fixture-code',challengeId:a.challengeId});
assert.equal(loginRedirect.ok,true);assert(loginRedirect.data.token);
assert.throws(()=>ctx.surveyGoogleLogin_({mode:'redirect',code:'fixture-code',challengeId:a.challengeId}));
identity={sub:'redirect-gmail-auto',email:'redirect-existing@gmail.com',email_verified:true};
const existing=ctx.register_({email:identity.email,password:'valid-legacy-pass',confirmPassword:'valid-legacy-pass'}).data.admin;
a=begin();assert.equal(ctx.surveyGoogleLogin_({mode:'redirect',code:'fixture-code',challengeId:a.challengeId}).data.admin.id,existing.id);
identity={sub:'bad-unverified',email:'unverified@example.test',email_verified:false};
a=begin();assert.throws(()=>ctx.surveyGoogleLogin_({mode:'redirect',code:'fixture-code',challengeId:a.challengeId}));
identity={sub:'redirect-existing',email:'legacy@example.test',email_verified:true};
ctx.register_({email:identity.email,password:'valid-legacy-pass',confirmPassword:'valid-legacy-pass'});
a=begin();assert.throws(()=>ctx.surveyGoogleLogin_({mode:'redirect',code:'fixture-code',challengeId:a.challengeId}),{code:'GOOGLE_LINK_REQUIRED'});
const before=exchangeCount;
loginRedirect=ctx.surveyGoogleLogin_({mode:'redirect',challengeId:a.challengeId,password:'valid-legacy-pass'});
assert(loginRedirect.ok);assert.equal(exchangeCount,before);
assert.throws(()=>ctx.surveyGoogleLogin_({mode:'redirect',challengeId:a.challengeId,password:'valid-legacy-pass'}));
console.log('REDIRECT_PKCE_ACCOUNT_LINK_TESTS_PASS');

}

{
  const gmail=ctx.register_({email:'auto-fixture@gmail.com',password:'old-password-123',confirmPassword:'old-password-123'}).data.admin;
  const ch=start(),t=token(ch,{sub:'auto-gmail-sub',email:'AUTO-FIXTURE@gmail.com'});
  assert.equal(login(ch,t).data.admin.id,gmail.id);
  const count=admins.length;
  const repeat=start();assert.equal(login(repeat,token(repeat,{sub:'auto-gmail-sub',email:'auto-fixture@gmail.com'})).data.admin.id,gmail.id);
  assert.equal(admins.length,count);
  const conflict=start();assert.throws(()=>login(conflict,token(conflict,{sub:'different-google-id',email:'auto-fixture@gmail.com'})),{code:'GOOGLE_LINK_CONFLICT'});
  const workspace=ctx.register_({email:'staff@example.org',password:'old-password-123',confirmPassword:'old-password-123'}).data.admin;
  const c=start();assert.equal(login(c,token(c,{sub:'workspace-sub',email:'staff@example.org',hd:'example.org'})).data.admin.id,workspace.id);
  const disabled=admins.find(x=>x.admin_id===gmail.id);disabled.status='disabled';
  const d=start();assert.throws(()=>login(d,token(d,{sub:'auto-gmail-sub',email:'auto-fixture@gmail.com'})),{code:'GOOGLE_ACCOUNT_UNAVAILABLE'});
  const old=ctx.register_({email:'unbound@gmail.com',password:'old-password-123',confirmPassword:'old-password-123'}).data.admin;
  admins.find(x=>x.admin_id===old.id).status='disabled';
  const e=start();assert.throws(()=>login(e,token(e,{sub:'new-disabled-sub',email:'unbound@gmail.com'})),{code:'GOOGLE_ACCOUNT_UNAVAILABLE'});
  console.log('AUTO_LINK_VERIFIED_GMAIL_WORKSPACE_CONFLICT_DISABLED_PASS');
}
