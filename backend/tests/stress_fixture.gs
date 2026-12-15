// Temporary, independent stress project only; no production master access.
function stressFixture_(input){
  if(sha256_(String(input.fixtureToken||''))!=='__FIXTURE_HASH__')throw apiError_('FORBIDDEN','Fixture access denied');
  var props=PropertiesService.getScriptProperties(),id=props.getProperty('stress_sheet___FIXTURE_ID__'),op=input.fixtureOp;
  function check(ok,msg){if(!ok)throw new Error(msg);}
  if(op==='setup'){
    check(!id,'fixture already exists');
    var ss=SpreadsheetApp.create('TEMP Survey independent stress fixture __FIXTURE_ID__');props.setProperty('stress_sheet___FIXTURE_ID__',ss.getId());
    ensureSheets_(ss,PROJECT_SHEETS_);
    putSettings_(ss.getSheetByName('專案設定'),{access_mode:'specified',sections:[{id:'S1',title:'Test',order:1}]});
    writeSchema_(ss,validateSchema_({sections:[{id:'S1',title:'Test'}],questions:[{id:'Q1',sectionId:'S1',type:'short',title:'Test answer',required:true}]}));
    var users=[];[10,50,100].forEach(function(n){for(var i=0;i<n;i++)users.push({account:'stress_'+n+'_'+i,password_hash:'fixture-only',profile_json:'{}',status:'active',created_at:now_(),updated_at:now_()});});
    appendRecords_(ss.getSheetByName('問卷使用者設定'),users);SpreadsheetApp.flush();
    return {ok:true,data:{users:160}};
  }
  check(!!id,'missing fixture');
  var ss=SpreadsheetApp.openById(id);
  if(op==='cleanup'){
    DriveApp.getFileById(id).setTrashed(true);props.deleteProperty('stress_sheet___FIXTURE_ID__');Object.keys(props.getProperties()).filter(function(k){return k.indexOf('stress_hint___FIXTURE_ID___')===0;}).forEach(function(k){props.deleteProperty(k);});return {ok:true,data:{cleaned:true}};
  }
  var p={project_id:'stress-fixture-__FIXTURE_ID__',admin_id:'stress-admin',spreadsheet_id:id,project_name:'Synthetic stress',project_status:'開放填寫',start_date:'',end_date:''};
  projectById_=function(projectId){check(String(projectId)===p.project_id,'wrong project');return p;};
  projectDb_=function(project){check(String(project.spreadsheet_id||project)===id,'wrong spreadsheet');return ss;};
  master_=function(){throw new Error('Master access forbidden');};
  // Isolate stress contention from the live script lock. The deployed app's
  // 8-second lock/retry behavior is reproduced on a separate user lock.
  withLock_=function(fn){var lock=LockService.getUserLock();if(!lock.tryLock(8000))throw apiError_('SERVICE_BUSY','Fixture lock busy');try{return fn();}finally{try{SpreadsheetApp.flush();}finally{lock.releaseLock();}}};
  durableRowSlot_=function(hash){return 'stress_hint___FIXTURE_ID___'+sha256_(hash).slice(0,3);};
  if(op==='submit'){
    var account=String(input.fixtureAccount||''),match=account.match(/^stress_(10|50|100)_(\d+)$/);
    check(match&&Number(match[2])<Number(match[1]),'invalid fixture account');
    var started=Date.now(),token=createSession_('respondent',{project_id:p.project_id,account:account});
    var res=respondentSubmit_({token:token,projectId:p.project_id,requestId:account,answers:{Q1:account},revision:''});
    check(res.ok,'submit failed');
    return {ok:true,data:{durationMs:Date.now()-started,revision:res.data.revision}};
  }
  if(op==='verify'){
    var n=Number(input.wave),prefix='stress_'+n+'_',answers=rows_(ss.getSheetByName('使用者回答')).filter(function(r){return String(r.account).indexOf(prefix)===0;}),statuses=rows_(ss.getSheetByName('填寫狀態')).filter(function(r){return String(r.account).indexOf(prefix)===0;}),dedupe=rows_(ss.getSheetByName('請求去重紀錄')).filter(function(r){return String(r.account).indexOf(prefix)===0;});
    var unique=Object.create(null),valid=answers.every(function(r){if(unique[r.account]||r.question_id!=='Q1'||JSON.parse(r.answer_value)!==r.account)return false;unique[r.account]=true;return true;});
    var statusSet=Object.create(null);valid=valid&&statuses.every(function(r){if(statusSet[r.account]||r.status!=='已送出'||!unique[r.account])return false;statusSet[r.account]=true;return true;});
    var reqSet=Object.create(null);valid=valid&&dedupe.every(function(r){if(reqSet[r.account]||r.request_id!==r.account||!unique[r.account])return false;reqSet[r.account]=true;return true;});
    return {ok:true,data:{wave:n,answers:answers.length,statuses:statuses.length,requests:dedupe.length,consistent:valid&&answers.length===statuses.length&&answers.length===dedupe.length}};
  }
  throw new Error('Unknown fixture action');
}
