// Google sign-in for Survey. No Google Client Secret is needed for ID tokens.
// Reuse the existing public MonsterPort browser client; Survey owns its sessions.
var SURVEY_GOOGLE_CLIENT_ID='113413961731-ul2hvkcuf5ljnm0dp134bbefol1ksmts.apps.googleusercontent.com';
var SURVEY_GOOGLE_BINDINGS='Google登入綁定';
function surveyGoogleError_(){return apiError_('GOOGLE_AUTH_INVALID','Google 登入驗證失敗，請重新選擇帳號。');}
function surveyGoogleRandom_(){return Utilities.getUuid().replace(/-/g,'')+Utilities.getUuid().replace(/-/g,'');}
function surveyGoogleChallenge_(input){
  if(input&&input.mode==='redirect')return surveyGoogleOAuthStart_();
  var id=surveyGoogleRandom_(),nonce=surveyGoogleRandom_();
  CacheService.getScriptCache().put('survey.google.challenge.'+id,nonce,600);
  return {ok:true,data:{clientId:SURVEY_GOOGLE_CLIENT_ID,challengeId:id,nonce:nonce}};
}
function surveyGoogleChallengeNonce_(id){
  if(typeof id!=='string'||!(/^[a-f0-9]{64}$/i.test(id)))throw surveyGoogleError_();
  var nonce=CacheService.getScriptCache().get('survey.google.challenge.'+id);
  if(!nonce)throw surveyGoogleError_();
  return nonce;
}
function surveyGoogleConsume_(id,nonce){
  return withLock_(function(){
    if(surveyGoogleChallengeNonce_(id)!==nonce)throw surveyGoogleError_();
    CacheService.getScriptCache().remove('survey.google.challenge.'+id);
  });
}
function surveyGoogleBytes_(s){
  if(typeof s!=='string'||!(/^[A-Za-z0-9_-]+$/.test(s))||s.length%4===1)throw surveyGoogleError_();
  return Utilities.base64DecodeWebSafe(s+'='.repeat((4-s.length%4)%4)).map(function(b){return b&255;});
}
function surveyGoogleJson_(s){
  return JSON.parse(Utilities.newBlob(surveyGoogleBytes_(s).map(function(b){return b>127?b-256:b;})).getDataAsString('UTF-8'));
}
function surveyGoogleHex_(bytes){return bytes.map(function(b){return ('0'+(b&255).toString(16)).slice(-2);}).join('');}
// RFC 8017 RSASSA-PKCS1-v1_5 SHA-256. Compare the entire encoded message,
// not a substring, and require a 2048-bit or larger Google RSA modulus.
function surveyGoogleVerifyRsa_(signed,signature,key){
  if(key.kty!=='RSA'||key.alg&&key.alg!=='RS256'||key.use&&key.use!=='sig')return false;
  var mod=surveyGoogleBytes_(key.n),ex=surveyGoogleBytes_(key.e),sig=surveyGoogleBytes_(signature);
  if(mod.length<256||mod.length>512||sig.length!==mod.length||mod[0]<128||ex.length>4)return false;
  var n=BigInt('0x'+surveyGoogleHex_(mod)),e=BigInt('0x'+surveyGoogleHex_(ex)),x=BigInt('0x'+surveyGoogleHex_(sig));
  if(e<BigInt(3)||e%BigInt(2)===BigInt(0)||x>=n)return false;
  var y=BigInt(1);
  while(e>BigInt(0)){if(e%BigInt(2)===BigInt(1))y=y*x%n;x=x*x%n;e=e/BigInt(2);}
  var actual=y.toString(16).padStart(mod.length*2,'0');
  var digest=surveyGoogleHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,signed,Utilities.Charset.UTF_8));
  var tail='3031300d060960864801650304020105000420'+digest;
  var padding=mod.length-3-tail.length/2;
  return padding>=8&&actual==='0001'+'ff'.repeat(padding)+'00'+tail;
}
function surveyGoogleKeys_(force){
  var cache=CacheService.getScriptCache(),name='survey.google.jwks.v1';
  if(!force){var cached=cache.get(name);if(cached)return JSON.parse(cached);}
  var response=UrlFetchApp.fetch('https://www.googleapis.com/oauth2/v3/certs',{muteHttpExceptions:true,followRedirects:false});
  if(response.getResponseCode()!==200)throw apiError_('SERVICE_BUSY','Google 驗證暫時無法使用，請稍後重試。');
  var data=JSON.parse(response.getContentText()),headers=response.getAllHeaders(),control='';
  Object.keys(headers).forEach(function(k){if(k.toLowerCase()==='cache-control')control=String(headers[k]);});
  var match=control.match(/max-age=(\d+)/i),ttl=match?Math.min(21600,Number(match[1])):300;
  if(!Array.isArray(data.keys)||!data.keys.length)throw surveyGoogleError_();
  if(ttl>0)cache.put(name,JSON.stringify(data.keys),ttl);
  return data.keys;
}
function surveyGoogleVerify_(credential,nonce){
  try{
    if(typeof credential!=='string'||credential.length>12000)throw surveyGoogleError_();
    var parts=credential.split('.');
    if(parts.length!==3)throw surveyGoogleError_();
    var header=surveyGoogleJson_(parts[0]),claims=surveyGoogleJson_(parts[1]);
    if(!header||header.alg!=='RS256'||typeof header.kid!=='string'||header.kid.length>200)throw surveyGoogleError_();
    var now=Math.floor(Date.now()/1000);
    if(!claims||claims.aud!==SURVEY_GOOGLE_CLIENT_ID||
       (claims.azp&&claims.azp!==SURVEY_GOOGLE_CLIENT_ID)||
       ['accounts.google.com','https://accounts.google.com'].indexOf(claims.iss)<0||
       !Number.isInteger(claims.exp)||claims.exp<=now||
       !Number.isInteger(claims.iat)||claims.iat>now+60||
       claims.nonce!==nonce||claims.email_verified!==true||
       typeof claims.sub!=='string'||!claims.sub||claims.sub.length>255||
       typeof claims.email!=='string'||!validEmail_(claims.email))throw surveyGoogleError_();
    var key=surveyGoogleKeys_(false).filter(function(k){return k.kid===header.kid;})[0];
    if(!key)key=surveyGoogleKeys_(true).filter(function(k){return k.kid===header.kid;})[0];
    if(!key||!surveyGoogleVerifyRsa_(parts[0]+'.'+parts[1],parts[2],key))throw surveyGoogleError_();
    return claims;
  }catch(e){if(e&&e.code==='SERVICE_BUSY')throw e;throw surveyGoogleError_();}
}
function surveyGoogleAdmin_(id){
  var sheet=master_().getSheetByName('管理員設定');
  var admin=rows_(sheet).filter(function(a){return String(a.admin_id)===String(id);})[0];
  if(!admin||admin.status!=='active')throw apiError_('GOOGLE_ACCOUNT_UNAVAILABLE','此管理帳號無法登入。');
  return admin;
}
function surveyGoogleMapping_(sub){
  var sheet=master_().getSheetByName(SURVEY_GOOGLE_BINDINGS);
  if(!sheet)return null;
  var key=sha256_(sub),rows=rows_(sheet);
  return rows.filter(function(r){return r.google_sub_hash===key;})[0]||null;
}
function surveyGoogleBind_(sub,id,expectedEmail){
  return withLock_(function(){
    var ss=master_(),sheet=ss.getSheetByName(SURVEY_GOOGLE_BINDINGS);
    if(!sheet){sheet=ss.insertSheet(SURVEY_GOOGLE_BINDINGS);sheet.appendRow(['google_sub_hash','admin_id','created_at']);}
    var key=sha256_(sub),rows=rows_(sheet);
    var conflict=rows.filter(function(r){return r.google_sub_hash===key||String(r.admin_id)===String(id);});
    if(conflict.length){
      if(conflict.length===1&&conflict[0].google_sub_hash===key&&String(conflict[0].admin_id)===String(id))return;
      throw apiError_('GOOGLE_LINK_CONFLICT','此管理帳號已綁定其他 Google 帳號。');
    }
    var checked=surveyGoogleAdmin_(id);
    if(expectedEmail&&String(checked.email||'').trim().toLowerCase()!==expectedEmail)throw surveyGoogleError_();
    sheet.appendRow([key,String(id),now_()]);
  });
}
function surveyGoogleSession_(admin){
  return {ok:true,data:{token:createSession_('admin',{admin_id:admin.admin_id,admin_name:admin.admin_name,email:admin.email,role:admin.role||'user'}),admin:publicAdmin_(admin)}};
}
function surveyGoogleLogin_(input){
  if(input.mode==='redirect')return surveyGoogleOAuthLogin_(input);
  var id=input.challengeId,nonce=surveyGoogleChallengeNonce_(id);
  var claims=surveyGoogleVerify_(input.credential,nonce);
  return surveyGoogleFinish_(claims,input,function(){surveyGoogleConsume_(id,nonce);});
}
function surveyGoogleFinish_(claims,input,consume){
  var mapping=surveyGoogleMapping_(claims.sub);
  if(mapping){
    consume();
    return surveyGoogleSession_(surveyGoogleAdmin_(mapping.admin_id));
  }
  var email=claims.email.trim().toLowerCase();
  var accounts=rows_(master_().getSheetByName('管理員設定')).filter(function(a){return String(a.email||'').trim().toLowerCase()===email;});
  // Google is authoritative for Gmail and hosted Workspace addresses only.
  if(accounts.length){
    if(accounts.length!==1)throw apiError_('GOOGLE_LINK_CONFLICT','此 Email 有多個帳號，請聯絡管理員。');
    if(claims.email_verified===true&&(/@gmail\.com$/i.test(email)||(typeof claims.hd==='string'&&claims.hd.trim()))){
      consume();
      var existing=surveyGoogleAdmin_(accounts[0].admin_id);
      surveyGoogleBind_(claims.sub,existing.admin_id,email);
      return surveyGoogleSession_(surveyGoogleAdmin_(existing.admin_id));
    }
    if(typeof input.password!=='string'||!input.password)throw apiError_('GOOGLE_LINK_REQUIRED','此 Email 已有問卷怪獸帳號，請輸入原密碼完成首次綁定。');
    consume();
    var signed=adminLogin_({email:email,password:input.password});
    if(!signed||!signed.ok||!signed.data||!signed.data.token)throw surveyGoogleError_();
    var identity=session_(signed.data.token,'admin');
    var admin=surveyGoogleAdmin_(identity.admin_id);
    if(String(admin.email||'').trim().toLowerCase()!==email)throw surveyGoogleError_();
    surveyGoogleBind_(claims.sub,admin.admin_id);
    return signed;
  }
  consume();
  // Registration retains all original account initialization and permission rules.
  var password='G9a!'+surveyGoogleRandom_().slice(0,28);
  var registered=register_({email:email,password:password,confirmPassword:password});
  if(!registered||!registered.ok||!registered.data||!registered.data.token)throw surveyGoogleError_();
  var identity=session_(registered.data.token,'admin');
  surveyGoogleBind_(claims.sub,identity.admin_id);
  return registered;
}

// Shared MonsterPort Google identity provider; no Queue business tables are queried.
// PKCE verifier and verified claims stay in the GAS server cache.
var SURVEY_OAUTH_BASE='https://unapiwajmgqqtdkixaab.supabase.co/auth/v1';
var SURVEY_OAUTH_KEY='sb_publishable_L09XC4Tekm6cZaPTTczm3g_Aap-SOSy';
var SURVEY_OAUTH_RETURN='https://lab-google.github.io/Survey/';
function surveyGoogleOAuthStart_(){
  var c=surveyGoogleChallenge_({}).data;
  var pkce=Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,c.nonce,Utilities.Charset.UTF_8)).replace(/=+$/,'');
  var params={provider:'google',redirect_to:SURVEY_OAUTH_RETURN,code_challenge:pkce,code_challenge_method:'s256',scopes:'openid email profile',prompt:'select_account'};
  var query=Object.keys(params).map(function(k){return encodeURIComponent(k)+'='+encodeURIComponent(params[k]);}).join('&');
  return {ok:true,data:{url:SURVEY_OAUTH_BASE+'/authorize?'+query,challengeId:c.challengeId}};
}
function surveyGoogleOAuthClaims_(code,verifier){
  if(typeof code!=='string'||!code||code.length>2048)throw surveyGoogleError_();
  var response=UrlFetchApp.fetch(SURVEY_OAUTH_BASE+'/token?grant_type=pkce',{method:'post',contentType:'application/json',headers:{apikey:SURVEY_OAUTH_KEY},payload:JSON.stringify({auth_code:code,code_verifier:verifier}),muteHttpExceptions:true,followRedirects:false});
  if(response.getResponseCode()!==200)throw surveyGoogleError_();
  var result=JSON.parse(response.getContentText());
  if(typeof result.provider_token!=='string'||!result.provider_token||result.provider_token.length>8192)throw surveyGoogleError_();
  var userinfo=UrlFetchApp.fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+result.provider_token},muteHttpExceptions:true,followRedirects:false});
  if(userinfo.getResponseCode()!==200)throw surveyGoogleError_();
  var c=JSON.parse(userinfo.getContentText());
  if(!c||c.email_verified!==true||typeof c.sub!=='string'||!c.sub||c.sub.length>255||typeof c.email!=='string'||!validEmail_(c.email))throw surveyGoogleError_();
  var identities=result.user&&result.user.identities;
  if(!Array.isArray(identities)||!identities.some(function(i){return i.provider==='google'&&(String(i.id)===c.sub||String(i.identity_data&&i.identity_data.sub)===c.sub);}))throw surveyGoogleError_();
  return {sub:c.sub,email:c.email,email_verified:c.email_verified,hd:c.hd};
}
function surveyGoogleOAuthLogin_(input){
  var id=input.challengeId;
  if(typeof id!=='string'||!(/^[a-f0-9]{64}$/i.test(id)))throw surveyGoogleError_();
  var cache=CacheService.getScriptCache(),key='survey.google.pending.'+id;
  var pending=cache.get(key);
  if(!pending){
    var verifier=surveyGoogleChallengeNonce_(id);
    surveyGoogleConsume_(id,verifier);
    var claims=surveyGoogleOAuthClaims_(input.code,verifier);
    pending=JSON.stringify(claims);
    cache.put(key,pending,300);
  }
  return surveyGoogleFinish_(JSON.parse(pending),input,function(){
    withLock_(function(){
      if(cache.get(key)!==pending)throw surveyGoogleError_();
      cache.remove(key);
    });
  });
}
