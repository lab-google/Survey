/** 首次部署只需在 Apps Script 編輯器手動執行一次。保留現有設定時不會重建資料庫。 */
function initializeSystem() {
  return withLock_(function() {
    var props=PropertiesService.getScriptProperties(); var rootId=props.getProperty('ROOT_FOLDER_ID'); var root;
    if(rootId){ try{root=DriveApp.getFolderById(rootId);}catch(_){root=null;} }
    if(!root){ root=DriveApp.createFolder('問卷調查系統'); props.setProperty('ROOT_FOLDER_ID',root.getId()); }
    var masterId=props.getProperty('MASTER_SPREADSHEET_ID'); var ss;
    if(masterId){ try{ss=SpreadsheetApp.openById(masterId);}catch(_){ss=null;} }
    if(!ss){ ss=SpreadsheetApp.create('問卷系統主資料庫'); DriveApp.getFileById(ss.getId()).moveTo(root); props.setProperty('MASTER_SPREADSHEET_ID',ss.getId()); }
    removeDeprecatedAdminColumns_(ss); ensureSheets_(ss,MASTER_SHEETS_); props.setProperty('SCHEMA_VERSION','4');
    var adminSheet=ss.getSheetByName('管理員設定'); formatAdminPasswordColumn_(adminSheet); var admins=rows_(adminSheet),legacy=admins.find(function(a){return a.email==='kgi';});
    if(!legacy){ var initialPassword=props.getProperty('INITIAL_ADMIN_PASSWORD'); if(!initialPassword) throw apiError_('CONFIG','請先設定 INITIAL_ADMIN_PASSWORD。'); var folder=root.createFolder('管理員_kgi'); append_(adminSheet,{admin_id:Utilities.getUuid(),admin_name:'kgi',admin_folder_id:folder.getId(),status:'active',created_at:now_(),last_login_at:'',email:'kgi',password:initialPassword,role:'system_admin',email_verified:true,updated_at:now_()}); }
    putSettings_(ss.getSheetByName('系統設定'),{system_name:'問卷調查管理系統',default_completion_message:'您的問卷已成功送出。'});
    return {ok:true,rootFolderId:root.getId(),masterSpreadsheetId:ss.getId()};
  });
}

function formatAdminPasswordColumn_(sheet) {
  var headers=sheet.getRange(1,1,1,sheet.getLastColumn()).getValues()[0].map(String),column=headers.indexOf('password')+1;
  if(column>0)sheet.getRange(2,column,Math.max(sheet.getMaxRows()-1,1),1).setNumberFormat('@');
}

/** 部署後需要調整資料表結構時手動執行一次；日常 API 不做結構掃描。 */
function migrateSystem() {
  return withLock_(function() {
    var props=PropertiesService.getScriptProperties(),ss=master_();
    removeDeprecatedAdminColumns_(ss); ensureSheets_(ss,MASTER_SHEETS_);
    var projects=rows_(ss.getSheetByName('專案索引')),migrated=0,errors=[];
    projects.forEach(function(p){
      try { var projectSheet=SpreadsheetApp.openById(p.spreadsheet_id);ensureSheets_(projectSheet,PROJECT_SHEETS_);migrateLinkedMatrixPrompts_(projectSheet);migrated++; }
      catch(error) { errors.push({projectId:p.project_id,message:String(error&&error.message||error)}); }
    });
    if(!errors.length)props.setProperty('SCHEMA_VERSION','4');
    return {ok:!errors.length,data:{version:errors.length?props.getProperty('SCHEMA_VERSION')||'1':'4',migratedProjects:migrated,errors:errors}};
  });
}

function adminMigrateSystem_(input) {
  var admin=session_(input.token,'admin');
  if(admin.role!=='system_admin')throw apiError_('FORBIDDEN','只有系統管理員可以執行資料庫升級。');
  return migrateSystem();
}

function migrateLinkedMatrixPrompts_(ss) {
  var sheet=ss.getSheetByName('連結型矩陣問項設定'),existing=rows_(sheet),records=existing.slice();
  rows_(ss.getSheetByName('問項設計')).filter(function(q){return q.type==='linked_matrix';}).forEach(function(q){
    if(existing.some(function(p){return p.question_id===q.question_id;}))return;
    var prompts=(parseJson_(q.config_json,{})||{}).prompts||[];
    prompts.forEach(function(p,i){records.push({question_id:q.question_id,prompt_id:p.id,prompt_label:p.label,prompt_order:i+1,active:true,prompt_type:p.type||'short',prompt_options_json:JSON.stringify(p.options||[]),prompt_required:p.required!==false,prompt_config_json:JSON.stringify(p.config||{})});});
  });
  records=records.map(function(p){return Object.assign({},p,{prompt_type:p.prompt_type||'short',prompt_options_json:p.prompt_options_json||'[]',prompt_required:p.prompt_required===''||p.prompt_required===undefined?true:String(p.prompt_required)!=='false',prompt_config_json:p.prompt_config_json||'{}'});});
  replaceAll_(sheet,records);
}

function setFrontendUrl(url) { PropertiesService.getScriptProperties().setProperty('FRONTEND_URL',String(url||'').replace(/\/$/,'')); }

function createProjectStorage_(admin, name) {
  var adminFolder=DriveApp.getFolderById(admin.admin_folder_id); var id='P'+Utilities.getUuid().replace(/-/g,'').slice(0,10).toUpperCase();
  var safeName=String(name).replace(/[\\/:*?"<>|]/g,'_').slice(0,80); var folder=adminFolder.createFolder('專案_'+id+'_'+safeName);
  var ss=SpreadsheetApp.create('專案資料庫_'+safeName); DriveApp.getFileById(ss.getId()).moveTo(folder); ensureSheets_(ss,PROJECT_SHEETS_);
  folder.createFolder('signatures'); folder.createFolder('uploads'); folder.createFolder('exports');
  append_(ss.getSheetByName('使用者欄位設定'),{field_id:'SYSTEM_ACCOUNT',field_key:'account',field_label:'業務員代碼',field_order:1,field_type:'text',statistical_dimension:true,active:true});
  append_(ss.getSheetByName('使用者欄位設定'),{field_id:'SYSTEM_PASSWORD',field_key:'password',field_label:'生日後四碼',field_order:2,field_type:'password',statistical_dimension:false,active:true});
  return {projectId:id,folderId:folder.getId(),spreadsheetId:ss.getId(),spreadsheet:ss};
}
