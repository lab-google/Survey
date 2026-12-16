// Idempotent project creation. Only the short index reservation/commit uses
// the existing global lock. Storage initialization runs outside that lock.
function surveyCreateKey_(adminId,requestId){
  if(typeof requestId!=='string'||!/^[A-Za-z0-9_-]{12,128}$/.test(requestId))throw apiError_('VALIDATION','建立請求已失效，請重新整理。');
  return sha256_(String(adminId)+'|create|'+requestId);
}
function surveyCreateId_(key){return 'P'+key.slice(0,24).toUpperCase();}
function surveyCreateStateKey_(key){return 'survey_create_v1_'+key;}
function surveyCreateIndex_(id,adminId){
  var found=rows_(master_().getSheetByName('專案索引')).find(function(x){return String(x.project_id)===id;});
  if(found&&String(found.admin_id)!==String(adminId))throw apiError_('CREATE_CONFLICT','無法建立專案，請重新整理。');
  return found||null;
}
function surveyCreateResult_(p){return {ok:true,data:Object.assign({},p,{stats:{total:0,loggedIn:0,draft:0,submitted:0,rate:0}})};}
function surveyCreateStatus_(input){
  var a=session_(input.token,'admin'),key=surveyCreateKey_(a.admin_id,input.requestId),id=surveyCreateId_(key);
  var p=surveyCreateIndex_(id,a.admin_id);
  if(p)return {ok:true,data:{state:'complete',project_id:id}};
  var raw=PropertiesService.getScriptProperties().getProperty(surveyCreateStateKey_(key));
  var state=raw?JSON.parse(raw):null;
  return {ok:true,data:{state:state?(state.state==='failed'?'failed':state.state==='ready'?'ready':Date.now()-state.started>420000?'unconfirmed':'pending'):'not_started'}};
}
function surveyCreateProject_(input){
  var a=session_(input.token,'admin'),payload=input.project||{},name=safeText_(payload.name,120);
  if(!name)throw apiError_('VALIDATION','請輸入問卷名稱。');
  var key=surveyCreateKey_(a.admin_id,input.requestId),id=surveyCreateId_(key),stateKey=surveyCreateStateKey_(key);
  var props=PropertiesService.getScriptProperties(),fingerprint=sha256_(JSON.stringify(payload)),started=Date.now();
  var reserved=withLock_(function(){
    var owner=rows_(master_().getSheetByName('管理員設定')).find(function(x){return String(x.admin_id)===String(a.admin_id)&&x.status==='active';});
    if(!owner)throw apiError_('FORBIDDEN','管理員已停用。');
    var prior=surveyCreateIndex_(id,a.admin_id);
    if(prior)return {existing:prior};
    var raw=props.getProperty(stateKey),state=raw?JSON.parse(raw):null;
    if(state){
      if(state.fingerprint!==fingerprint)throw apiError_('CREATE_CONFLICT','此建立請求內容已變更。');
      if(state.state==='ready'&&state.project&&state.project.project_id===id&&String(state.project.admin_id)===String(a.admin_id))return {prepared:state.project};
      // Never rerun a potentially unfinished write, even after client timeout.
      if(state.state!=='failed')throw apiError_('CREATE_PENDING','專案建立結果尚待確認。');
      // A definitively failed invocation must be started as a new user operation.
      throw apiError_('CREATE_FAILED','這次建立未完成，請重新新增專案。');
    }
    props.setProperty(stateKey,JSON.stringify({state:'pending',started:started,fingerprint:fingerprint}));
    return {owner:owner};
  });
  if(reserved.existing)return surveyCreateResult_(reserved.existing);
  var prepared=reserved.prepared||null;
  try{
    if(!prepared){
    var s=createProjectStorage_(reserved.owner,name,id),now=now_();
    putSettings_(s.spreadsheet.getSheetByName('專案設定'),{description:safeText_(payload.description,10000),completion_message:safeText_(payload.completionMessage||'您的問卷已成功送出。',1000),show_progress:payload.showProgress!==false,access_mode:'specified',sections:[{id:'S1',title:'問卷內容',description:'',order:1}]});
    SpreadsheetApp.flush();
    var front=props.getProperty('FRONTEND_URL')||'';
    var p={project_id:s.projectId,admin_id:a.admin_id,project_name:name,project_status:payload.status||'草稿',folder_id:s.folderId,spreadsheet_id:s.spreadsheetId,login_url:front?front.replace(/\/$/,'')+'/#/survey/'+s.projectId+'/login':'',start_date:payload.startDate||'',end_date:payload.endDate||'',created_at:now,updated_at:now};
    prepared=p;
    props.setProperty(stateKey,JSON.stringify({state:'ready',started:started,fingerprint:fingerprint,project:prepared}));
    }
    var result=withLock_(function(){
      var existing=surveyCreateIndex_(id,a.admin_id);
      if(existing)return existing;
      var owner=rows_(master_().getSheetByName('管理員設定')).find(function(x){return String(x.admin_id)===String(a.admin_id)&&x.status==='active';});
      if(!owner)throw apiError_('FORBIDDEN','管理員已停用。');
      append_(master_().getSheetByName('專案索引'),prepared);
      SpreadsheetApp.flush();
      try{logMaster_(a.admin_id,prepared.project_id,'管理員',a.admin_id,'建立專案','專案',prepared.project_id,'建立 '+name);}catch(e){console.log('survey_create_audit_failed');}
      return prepared;
    });
    props.deleteProperty(stateKey);
    console.log(JSON.stringify({event:'survey_create_complete',durationMs:Date.now()-started}));
    return surveyCreateResult_(result);
  }catch(e){
    // If index commit succeeded but response/audit failed, return the existing project.
    try{
      var committed=surveyCreateIndex_(id,a.admin_id);
      if(committed){props.deleteProperty(stateKey);return surveyCreateResult_(committed);}
    }catch(_){throw apiError_('CREATE_PENDING','專案建立結果尚待確認。');}
    if(!prepared){
      try{props.setProperty(stateKey,JSON.stringify({state:'failed',started:started,fingerprint:fingerprint}));}catch(_){}
      throw apiError_('CREATE_FAILED','專案尚未建立，請重新新增。');
    }
    // Preserve unknown commit outcomes; do not permit another write automatically.
    console.log(JSON.stringify({event:'survey_create_failed',durationMs:Date.now()-started}));
    throw apiError_('CREATE_PENDING','專案建立結果尚待確認。');
  }
}
// Initialize via the advanced API before opening any native spreadsheet handle.
// Native creation remains the fallback when the advanced API is unavailable.
function surveyCreateWorkbook_(title,definitions){
  var started=Date.now(),spreadsheetId=null;
  if(typeof Sheets!=='undefined'){
    try{
      var sheets=[],requests=[],id=1000;
      Object.keys(definitions).forEach(function(name){
        var sheetId=id++,headers=definitions[name],cols=Math.max(26,headers.length);
        sheets.push({properties:{sheetId:sheetId,title:name,gridProperties:{rowCount:1000,columnCount:cols,frozenRowCount:1}}});
        requests.push({updateCells:{start:{sheetId:sheetId,rowIndex:0,columnIndex:0},rows:[{values:headers.map(function(h){return {userEnteredValue:{stringValue:String(h)},userEnteredFormat:{textFormat:{bold:true},backgroundColor:{red:219/255,green:234/255,blue:254/255}}};})}],fields:'userEnteredValue,userEnteredFormat'}});
        headers.forEach(function(h,i){if(isPlainTextColumn_(h))requests.push({repeatCell:{range:{sheetId:sheetId,startRowIndex:1,endRowIndex:1000,startColumnIndex:i,endColumnIndex:i+1},cell:{userEnteredFormat:{numberFormat:{type:'TEXT',pattern:'@'}}},fields:'userEnteredFormat.numberFormat'}});});
      });
      var created=Sheets.Spreadsheets.create({properties:{title:title},sheets:sheets});
      spreadsheetId=created.spreadsheetId;
      if(!spreadsheetId)throw Error('Advanced workbook creation did not return ID');
      Sheets.Spreadsheets.batchUpdate({requests:requests},spreadsheetId);
      var initialized=SpreadsheetApp.openById(spreadsheetId);
      if(!Object.keys(definitions).every(function(name){return !!initialized.getSheetByName(name);}))throw Error('Workbook sheets not visible');
      console.log(JSON.stringify({event:'survey_create_sheet_batch',durationMs:Date.now()-started,sheets:sheets.length}));
      return initialized;
    }catch(e){
      console.log('survey_create_sheet_native_fallback');
      if(!spreadsheetId&&!/accessNotConfigured|SERVICE_DISABLED|has not been used|is disabled|API has not been enabled|PERMISSION_DENIED|insufficient authentication scopes|does not have permission|not authorized|permission/i.test(String(e&&e.message||e)))throw e;
    }
  }
  var ss=spreadsheetId?SpreadsheetApp.openById(spreadsheetId):SpreadsheetApp.create(title);
  ensureSheets_(ss,definitions);
  console.log(JSON.stringify({event:'survey_create_sheet_native',durationMs:Date.now()-started,sheets:Object.keys(definitions).length}));
  return ss;
}
