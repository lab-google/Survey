// Only loaded into a temporary, token-gated fixture deployment. Never in the candidate.
function surveyFixtureTest_(input){
  if(sha256_(String(input.fixtureToken||''))!=='__FIXTURE_HASH__')throw apiError_('FORBIDDEN','Fixture access denied');
  var props=PropertiesService.getScriptProperties(),key='survey_perf_fixture___FIXTURE_ID__',id=props.getProperty(key);
  var op=String(input.fixtureOp||''),out={},ss,p,started=Date.now();
  function check(value,label){if(!value)throw new Error('Fixture assertion: '+label);}
  function flush(){SpreadsheetApp.flush();}
  function testUser(account){return {account:account,password_hash:sha256_('fixture-password'),profile_json:'{}',status:'active',created_at:now_(),updated_at:now_()};}
  if(op==='setup'){
    if(id)throw new Error('Fixture already exists');
    ss=SpreadsheetApp.create('TEMP Survey performance fixture __FIXTURE_ID__');
    props.setProperty(key,ss.getId());
    ensureSheets_(ss,PROJECT_SHEETS_);
    putSettings_(ss.getSheetByName('專案設定'),{access_mode:'specified',description:'Fixture',sections:[{id:'S1',title:'Fixture',order:1}]});
    writeSchema_(ss,validateSchema_({sections:[{id:'S1',title:'Fixture'}],questions:[{id:'Q1',sectionId:'S1',type:'short',title:'Answer',required:true}]}));
    var users=ss.getSheetByName('問卷使用者設定'),records=[];
    for(var i=0;i<600;i++)records.push(testUser('fixture_'+i));
    records.push(testUser('9001'),testUser('9002'),testUser('9003'),testUser('001234'),testUser('1234'));
    appendRecords_(users,records);
    // A real old numeric value with a custom display format must still match 1234,
    // while the text account 001234 stays a distinct account.
    users.getRange(606,1).setNumberFormat('000000').setValue(1234);
    flush();
    return {ok:true,data:{users:605,setupMs:Date.now()-started}};
  }
  if(!id)throw new Error('No fixture');
  ss=SpreadsheetApp.openById(id);
  if(op==='cleanup'){
    DriveApp.getFileById(id).setTrashed(true);props.deleteProperty(key);
    return {ok:true,data:{cleaned:true}};
  }
  p={project_id:'fixture___FIXTURE_ID__',admin_id:'fixture-admin',spreadsheet_id:id,project_name:'Fixture',project_status:'開放填寫',start_date:'',end_date:''};
  // Constrain every internal database access to the synthetic spreadsheet.
  projectById_=function(projectId){if(String(projectId)!==p.project_id)throw new Error('Unexpected project');return p;};
  projectDb_=function(project){if(String(project.spreadsheet_id||project)!==id)throw new Error('Unexpected spreadsheet');return ss;};
  master_=function(){throw new Error('Master access forbidden in fixture');};
  adminDisplayName_=function(){return 'Fixture admin';};
  var users=ss.getSheetByName('問卷使用者設定'),answers=ss.getSheetByName('使用者回答'),status=ss.getSheetByName('填寫狀態'),audit=ss.getSheetByName('專案操作紀錄');
  function resetHint(account){lookupHints_=Object.create(null);perfCacheRemove_(perfKey_('row',[ss.getId(),users.getSheetId(),'account',account]));}
  function login(account){return respondentLogin_({projectId:p.project_id,account:account,password:'fixture-password',includeSurvey:true}).data;}
  function save(session,requestId,value,submit,revision){return (submit?respondentSubmit_:respondentSave_)({token:session.token,projectId:p.project_id,requestId:requestId,answers:{Q1:value},revision:revision||''});}
  if(op==='probe'){
    // Write only to the first synthetic tab, then independently read it back.
    // No live user records, master spreadsheet or extra OAuth scopes.
    var scratch=ss.getSheets()[0],title=scratch.getName(),range="'"+title.replace(/'/g,"''")+"'!A1";
    var startedProbe=Date.now();
    try{
      if(typeof Sheets==='undefined')return {ok:true,data:{available:false,reason:'service_not_defined'}};
      Sheets.Spreadsheets.batchUpdate({requests:[{updateCells:{start:{sheetId:scratch.getSheetId(),rowIndex:0,columnIndex:0},rows:[{values:[{userEnteredValue:{stringValue:'probe-ok'}}]}],fields:'userEnteredValue'}}]},ss.getId());
      var read=Sheets.Spreadsheets.Values.get(ss.getId(),range);
      check(read.values[0][0]==='probe-ok','advanced batch write verified');
      return {ok:true,data:{available:true,elapsedMs:Date.now()-startedProbe}};
    }catch(e){var message=String(e&&e.message||e);return {ok:true,data:{available:false,reason:/disabled|has not been used|accessNotConfigured/i.test(message)?'api_disabled':/permission|scope|authoriz/i.test(message)?'authorization':'other_api_error'}};}
  }
  if(op==='exercise'){
    var times={baselineNumeric:[],candidateNumeric:[]};
    // Compare the native fallback for the same disjoint ranges on actual Sheets.
    // No API service or customer record is required.
    var savedBatch=batchRangeValues_,blocks=[];
    for(var j=0;j<60;j++)blocks.push({row:j*2+2,col:1,count:1,width:2});
    batchRangeValues_=function(){return null;};
    var nativeBefore=Date.now(),legacy=blocks.map(function(b){return users.getRange(b.row,b.col,b.count,b.width).getValues();});
    times.nativeBefore=Date.now()-nativeBefore;
    var nativeAfter=Date.now(),merged=readPositionBlocks_(users,blocks,null,true);
    times.nativeAfter=Date.now()-nativeAfter;
    batchRangeValues_=savedBatch;
    check(JSON.stringify(legacy)===JSON.stringify(merged),'native batch exact output');

    ['9001','9002','9003'].forEach(function(account){
      resetHint(account);var t=Date.now();check(baselineKeyedRow_(users,'account',account).item.account===account,'baseline numeric');times.baselineNumeric.push(Date.now()-t);
      resetHint(account);t=Date.now();check(keyedRow_(users,'account',account).item.account===account,'candidate numeric');times.candidateNumeric.push(Date.now()-t);
    });
    resetHint('1234');check(keyedRow_(users,'account','1234').item.account==='1234','formatted legacy numeric');
    resetHint('001234');check(keyedRow_(users,'account','001234').item.account==='001234','leading zero preserved');
    check(keyedRow_(users,'account','00000')===null,'absent account');
    invalidatePageIndex_(users);
    var coldStart=Date.now();
    var before=pageRows_(users,{page:1,pageSize:25},'account',false);
    times.coldPage=Date.now()-coldStart;
    var coldExpected=users.getRange(2,1,25,users.getLastColumn()).getValues();
    var headers=users.getRange(1,1,1,users.getLastColumn()).getValues()[0].map(String);
    check(JSON.stringify(before.rows)===JSON.stringify(coldExpected.map(function(row){var item={};headers.forEach(function(h,i){item[h]=cleanCellForColumn_(h,row[i]);});return item;})),'cold page exact values');check(before.total===605&&before.rows.length===25,'initial pagination');
    appendRecords_(users,[testUser('new_fixture')]);flush();
    var hint=readHint_(pageIndexKey_(users,'account',false,users.getLastRow(),users.getLastColumn()));
    var after=pageRows_(users,{page:99,pageSize:25},'account',false);
    check(after.total===606&&after.rows[after.rows.length-1].account==='new_fixture','append page total and last user');
    perfCacheRemove_('ss:v3:advancedLoginUnavailable');
    var nativeTimes=[],advancedTimes=[];
    ['9001','9002','9003'].forEach(function(account){
      var t0=Date.now();
      withLock_(function(){touchStatus_(ss,account,{last_login_at:now_(),updated_by:'使用者'});});
      logProject_(p,'使用者',account,'使用者登入','使用者',account,'Native fixture',ss);flush();
      nativeTimes.push(Date.now()-t0);
      var beforeAudit=audit.getLastRow(),t1=Date.now();
      recordLogin_(p,ss,account,'使用者','使用者登入','Advanced fixture','使用者');flush();
      advancedTimes.push(Date.now()-t1);
      check(audit.getLastRow()===beforeAudit+1,'single advanced audit');
    });
    check(!perfCacheGet_('ss:v3:advancedLoginUnavailable'),'advanced login did not fall back');
    times.nativeLogin=nativeTimes;times.advancedLogin=advancedTimes;
    var beforeLogs=audit.getLastRow(),t=Date.now(),s=login('9001');
    times.candidateLoginWithSurvey=Date.now()-t;
    check(s.token&&s.survey&&s.survey.schema.questions.length===1,'specified login includes schema');
    flush();check(audit.getLastRow()===beforeLogs+1,'one login audit');
    var r=save(s,'fixture-save-1','draft',false,s.survey.revision);check(r.ok&&r.data.status.status==='已暫存','draft save');
    var originalLock=withLock_,replayLocks=0;
    withLock_=function(fn){replayLocks++;return originalLock(fn);};
    var replay=save(s,'fixture-save-1','different',false,s.survey.revision);
    withLock_=originalLock;
    check(replay.data.revision===r.data.revision&&replayLocks===0,'committed replay does not take write lock');
    times.replayLockCount=replayLocks;
    var wrongReplay=false;
    try{withIdempotentRequest_(ss,{requestId:'fixture-save-1'},'9002','respondentSave',function(){throw new Error('must not execute');});}
    catch(e){wrongReplay=e.code==='BAD_REQUEST';}
    check(wrongReplay,'replay identity isolation');
    var final=save(s,'fixture-submit-1','final',true,r.data.revision);check(final.ok&&final.data.status.status==='已送出','submit');
    var loaded=respondentSurvey_({projectId:p.project_id,token:s.token}).data;check(loaded.answers.Q1==='final','saved answer re-read');
    var conflict=false;try{save(s,'fixture-conflict','wrong',false,'1999-01-01');}catch(e){conflict=e.code==='CONFLICT';}check(conflict,'revision conflict');
    putSettings_(ss.getSheetByName('專案設定'),{access_mode:'public'});invalidatePublicMeta_(p.project_id);flush();
    var guest=respondentProject_({projectId:p.project_id,bootstrap:true,guestId:'guest_fixture_test'}).data;
    check(guest.session&&guest.session.survey.schema.questions.length===1,'public bootstrap');
    putSettings_(ss.getSheetByName('專案設定'),{access_mode:'specified'});invalidatePublicMeta_(p.project_id);flush();
    return {ok:true,data:{numericAndLeadingZero:true,pagination:true,incrementalPageHint:!!hint,specifiedLogin:true,publicBootstrap:true,audit:true,draft:true,submit:true,idempotency:true,revisionConflict:true,advancedLoginAudit:true,times:times}};
  }
  if(op==='integrated'){
    // Exercise the exact inventory/answer/status/idempotency transaction used
    // by respondentSubmit_ without changing the fixture's published schema.
    var schema={sections:[{id:'S1',order:1}],questions:[{id:'Q1',type:'short'},{id:'STOCK',type:'inventory',options:[{value:'A',label:'A'}]}]};
    var stock=ss.getSheetByName('庫存設定'),inventoryLog=ss.getSheetByName('庫存異動紀錄');
    if(!rows_(stock).some(function(r){return r.question_id==='STOCK'&&r.option_value==='A';}))append_(stock,{question_id:'STOCK',option_value:'A',initial_stock:5,remaining_stock:5,updated_at:now_()});
    flush();
    var account='9001',oldLogs=inventoryLog.getLastRow(),commits=surveyAtomicCommitCount_,start=Date.now();
    function submit(requestId,quantity,revision){
      return withIdempotentRequest_(ss,{requestId:requestId},account,'respondentSubmit',function(){
        var statusHit=assertRevision_(ss,account,revision),selection=keyedRowsWithPositions_(answers,'account',account,null,true),values={Q1:'atomic final',STOCK:{A:quantity}};
        applyInventory_(ss,account,schema,values,undefined,statusHit,selection);
        var state=saveAnswers_(ss,account,values,'已送出','使用者:'+account,true,{Q1:true,STOCK:true},statusHit,selection);
        logProject_(p,'使用者',account,'使用者送出','回答',account,'Fixture inventory',ss);
        return {ok:true,data:{status:state,revision:state.last_submitted_at}};
      });
    }
    var sent=submit('integrated-inventory-1',2,'');
    flush();check(sent.ok&&surveyAtomicCommitCount_===commits+1,'inventory submit single atomic batch');
    var left=rows_(stock).find(function(r){return r.question_id==='STOCK'&&r.option_value==='A';});
    check(Number(left.remaining_stock)===3,'inventory decrement');
    check(inventoryLog.getLastRow()===oldLogs+1,'inventory audit exactly once');
    var replay=submit('integrated-inventory-1',5,'');
    check(replay.data.revision===sent.data.revision,'inventory idempotent');
    check(Number(rows_(stock).find(function(r){return r.question_id==='STOCK'&&r.option_value==='A';}).remaining_stock)===3,'replay no decrement');
    var snapshot=JSON.stringify([rows_(answers),rows_(status),rows_(stock),rows_(inventoryLog)]),rejected=false;
    try{submit('integrated-inventory-2',99,sent.data.revision);}catch(e){rejected=e.code==='INVENTORY_SHORTAGE';}
    check(rejected,'insufficient inventory rejected');flush();
    check(JSON.stringify([rows_(answers),rows_(status),rows_(stock),rows_(inventoryLog)])===snapshot,'rejected submission leaves all four tables intact');
    return {ok:true,data:{atomicInventory:true,atomicReplay:true,rejectionNoPartialWrite:true,advancedWriteAvailable:!perfCacheGet_('ss:v4:atomicUnavailable'),durationMs:Date.now()-start}};
  }
  if(op==='durable'){
    var oldAccount='9001',k=perfKey_('row',[ss.getId(),users.getSheetId(),'account',oldAccount]);
    resetHint(oldAccount);var one=keyedRow_(users,'account',oldAccount);
    // A prior cache hit may have predated persistent hints. Force a raw miss once.
    if(durableRowRead_(k)!==one.row){PropertiesService.getScriptProperties().deleteProperty(durableRowSlot_(k));resetHint(oldAccount);one=keyedRow_(users,'account',oldAccount);}
    check(durableRowRead_(k)===one.row,'durable hint recorded');
    resetHint(oldAccount);var two=keyedRow_(users,'account',oldAccount);
    check(two.row===one.row,'durable hint reused');
    var raw=users.getRange(one.row,1,1,users.getLastColumn()).getValues()[0];
    users.getRange(one.row,1,1,raw.length).clearContent();users.appendRow(raw);flush();
    resetHint(oldAccount);var moved=keyedRow_(users,'account',oldAccount);
    check(moved&&moved.row!==one.row&&moved.item.account===oldAccount,'stale persistent hint safely repaired');
    PropertiesService.getScriptProperties().deleteProperty(durableRowSlot_(k));
    return {ok:true,data:{persistentHint:true,staleHintRepaired:true}};
  }
  if(op==='alltypesSetup'||op==='alltypes'){
    var typeNames=['short','paragraph','single','checkbox','dropdown','scale','radio_grid','checkbox_grid','date','time','signature','multi_image','linked_multi','linked_short','linked_matrix','image_choice','star_rating','cascading','ranking','allocation','inventory','heatmap','text_highlight','maxdiff','location','terms'];
    var opts=[{value:'A',label:'A'},{value:'B',label:'B'}];
    var configs={scale:{min:1,max:5},radio_grid:{cols:['X','Y']},checkbox_grid:{cols:['X','Y']},linked_matrix:{prompts:[{id:'P',label:'Prompt',type:'short',required:true}]},star_rating:{max:5},allocation:{target:100},maxdiff:{setSize:2,rounds:1},terms:{terms:'Test',version:'1'}};
    var questions=typeNames.map(function(t,i){return {id:'T'+i,sectionId:'S1',title:t,type:t,required:false,options:['single','checkbox','dropdown','radio_grid','checkbox_grid','image_choice','ranking','allocation','inventory','maxdiff','cascading'].indexOf(t)>=0?opts.map(function(o){return Object.assign({stock:100,initialStock:100},o);}):[],config:configs[t]||{}};});
    var adminToken=createSession_('admin',{admin_id:p.admin_id,admin_name:'Fixture admin',role:'user'});
    var args={token:adminToken,projectId:p.project_id};
    if(op==='alltypesSetup'){
      var schema=validateSchema_({sections:[{id:'S1',title:'All types'}],questions:questions});
      var res=adminSaveSchema_(Object.assign({},args,{schema:schema}));check(res.ok,'26 question schema save');
      var linked=[12,13,14].map(function(i){return {questionId:'T'+i,account:'9002',value:'A',label:'A',active:true};});
      linked.forEach(function(o){var r=adminSaveLinkedOptions_(Object.assign({},args,{questionId:o.questionId,options:[o]}));check(r.ok,'linked option save');});
      var inventory=ss.getSheetByName('庫存設定');
      var invRows=rows_(inventory);
      ['A','B'].forEach(function(k){var existing=invRows.find(function(r){return r.question_id==='T20'&&r.option_value===k;});if(!existing)append_(inventory,{question_id:'T20',option_value:k,initial_stock:100,remaining_stock:100,updated_at:now_()});else{var found=keyedRowsWithPositions_(inventory,'question_id','T20').rows.find(function(r){return r.item.option_value===k;});var hdr=inventory.getRange(1,1,1,inventory.getLastColumn()).getValues()[0];inventory.getRange(found.row,hdr.indexOf('remaining_stock')+1).setValue(100);}});
      flush();
  
      return {ok:true,data:{schemaSetup:true,types:26}};
    }
    var s=login('9002');check(s.survey.schema.questions.length===26,'all types loaded');
    var values=['text','paragraph','A',['A'],'B','3',{A:'X'},{A:['Y']},'2026-12-15','12:30',{attachmentId:'synthetic-signature',fileName:'signature.png'},[{attachmentId:'synthetic-image',fileName:'image.png'}],['A'],{A:'linked text'},{A:{P:'matrix text'}},'A',4,['Region','City'],['B','A'],{A:40,B:60},{A:1,B:0},[{x:0.3,y:0.4}],[{start:0,end:2,sentiment:'positive'}],[{set:['A','B'],best:'A',worst:'B'}],{lat:25,lng:121,address:'fixture'},{accepted:true,termsVersion:'1',acceptedAt:now_()}];
    var payload={};values.forEach(function(v,i){payload['T'+i]=v;});
    var saved=respondentSave_({token:s.token,projectId:p.project_id,requestId:'alltypes-draft',revision:s.survey.revision,answers:payload});
    check(saved.ok,'all types draft');
    var done=respondentSubmit_({token:s.token,projectId:p.project_id,requestId:'alltypes-submit',revision:saved.data.revision,answers:payload});
    check(done.ok,'all types submit');
    var read=respondentSurvey_({token:s.token,projectId:p.project_id}).data;
    typeNames.forEach(function(t,i){check(JSON.stringify(read.answers['T'+i])===JSON.stringify(values[i]),'roundtrip '+t);});
    var admin=adminProject_(Object.assign({},args,{tab:'問卷設計',pagedUsers:true})).data;
    check(admin.schema.questions.length===26,'admin schema reload');
    return {ok:true,data:{types:26,roundTrip:true,adminSchema:true,linkedOptions:true,attachmentValuesOnly:true}};
  }
  if(op==='concurrent'){
    var account=String(input.fixtureAccount);check(['9002','9003'].indexOf(account)>=0,'allowed fixture account');
    var s=login(account),r=save(s,'fixture-concurrent-'+account,'result-'+account,true,s.survey.revision);
    check(r.ok,'concurrent submit');return {ok:true,data:{account:account,durationMs:Date.now()-started}};
  }
  if(op==='verify'){
    var token=createSession_('admin',{admin_id:p.admin_id,admin_name:'Fixture admin',role:'user'});
    var args={token:token,projectId:p.project_id};
    var page=adminResponses_(Object.assign({},args,{page:1,pageSize:2})).data;
    check(page.total===3&&page.answers.length===2,'real response server page');
    var one=adminResponses_(Object.assign({},args,{account:'9002'})).data;
    check(one.answers.length===1&&JSON.parse(one.answers[0].answer_value)==='result-9002','account-specific response');
    var bundle=adminResponses_(Object.assign({},args,{exportBundle:true})).data;
    check(bundle.responses.answers.length===3&&bundle.project.users.length===606&&bundle.project.schema.questions.length===1,'complete export');
    var list=rows_(status);['9001','9002','9003'].forEach(function(account){check(list.filter(function(r){return r.account===account&&r.status==='已送出';}).length===1,'one submitted status '+account);});
    return {ok:true,data:{responsePagination:true,accountResponse:true,completeExport:true,concurrentAnswers:3,concurrentStatus:true}};
  }
  throw new Error('Unknown fixture operation');
}
