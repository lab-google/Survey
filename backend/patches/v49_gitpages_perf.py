"""Incremental, version-guarded changes for the GitHub Pages backend only."""
import json, hashlib
def digest(files):
    rows=sorted((f['name'],f['type'],f.get('source','').replace('\r\n','\n')) for f in files)
    return hashlib.sha256(json.dumps(rows,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
def patch(files):
    by={f['name']:{'name':f['name'],'type':f['type'],'source':f['source'].replace('\r\n','\n')} for f in files}
    def sub(name,old,new):
        s=by[name]['source']
        if s.count(old)!=1:raise ValueError('Baseline mismatch: '+name+' '+old[:70])
        by[name]['source']=s.replace(old,new,1)
    # Find a verified numeric candidate without reading the complete key column.
    # For an unusual display format or miss, retain the complete raw comparison.
    sub('ReadPerformance',"var keyRange=sheet.getRange(2,col+1,last-1,1),ids=findExactTextRows_(keyRange,String(value));",'''var keyRange=sheet.getRange(2,col+1,last-1,1),target=String(value),ids=findExactTextRows_(keyRange,target);
  if(ids===null&&target&&String(Number(target))===target&&typeof keyRange.createTextFinder==='function'){
    try{
      var candidates=keyRange.createTextFinder(target).matchEntireCell(true).matchCase(true).matchFormulaText(false).useRegularExpression(false).ignoreDiacritics(false).findAll().map(function(r){return r.getRow();}).sort(function(a,b){return a-b;});
      for(var c=0;c<candidates.length;c++){hit=read(candidates[c]);if(hit){lookupHints_[cacheKey]=hit.row;perfCachePut_(cacheKey,hit.row,600);return hit;}}
    }catch(_){}
  }''')
    # Preserve the last valid page index across known append-only writes. Other
    # mutations and old v47 still invalidate the same epoch. Unknown external
    # changes continue to expire on the original short TTL.
    sub('Database','  formatPlainTextColumns_(sheet,headers,row,values.length);\n  sheet.getRange(row,1,values.length,headers.length).setValues(values);\n  invalidateStatsForSheet_(sheet);','''  var pageHint=capturePageAppend_(sheet,headers,row,values);
  formatPlainTextColumns_(sheet,headers,row,values.length);
  sheet.getRange(row,1,values.length,headers.length).setValues(values);
  invalidateStatsForSheet_(sheet);
  publishPageAppend_(sheet,headers,row,values,pageHint);''')
    by['ReadPerformance']['source']+='''
function capturePageAppend_(sheet,headers,row,values){
  try{
    var spec={'使用者回答':['account',false],'問卷使用者設定':['account',false],'附件紀錄':['attachment_id',true]}[sheet.getName()];
    if(!spec)return null;
    var oldLast=row-1,key=pageIndexKey_(sheet,spec[0],spec[1],oldLast,headers.length),hint=readHint_(key);
    var index=hint?rowRunIndex_(hint,oldLast):null;
    if(!index)return null;
    var col=headers.indexOf(spec[0]),active=headers.indexOf('active'),runs=index.runs.map(function(r){return r.slice();});
    if(col<0)return null;
    values.forEach(function(v,i){if(v[col]===''||v[col]===undefined||(spec[1]&&active>=0&&String(v[active])==='false'))return;
      var pos=row+i,last=runs[runs.length-1];if(last&&last[1]+1===pos)last[1]=pos;else runs.push([pos,pos]);
    });
    return {spec:spec,runs:runs};
  }catch(_){return null;}
}
function publishPageAppend_(sheet,headers,row,values,hint){
  try{
    if(!hint)return;
    var last=row+values.length-1;
    if(sheet.getLastRow()!==last||!rowRunIndex_(hint.runs,last))return;
    writeHint_(pageIndexKey_(sheet,hint.spec[0],hint.spec[1],last,headers.length),hint.runs,10);
  }catch(_){}
}
'''
    # Consolidate login status + audit into a Sheets atomic batch. If the service
    # explicitly rejects the request, use the old safe native path. An ambiguous
    # transport failure is not replayed as a second append.
    by['ReadPerformance']['source']+='''
function loginCell_(value){
  if(typeof value==='number')return {userEnteredValue:{numberValue:value}};
  if(typeof value==='boolean')return {userEnteredValue:{boolValue:value}};
  return {userEnteredValue:{stringValue:String(value===undefined||value===null?'':value)}};
}
function recordLogin_(p,ss,account,operatorType,action,description,updatedBy){
  return withLock_(function(){
    var sheet=ss.getSheetByName('填寫狀態'),audit=ss.getSheetByName('專案操作紀錄'),hit=keyedRow_(sheet,'account',account);
    var changes={last_login_at:now_(),updated_by:updatedBy};
    var log={log_id:Utilities.getUuid(),operator_type:operatorType,operator_id:account,action:action,target_type:operatorType,target_id:account,description:description,created_at:now_()};
    var current=Object.assign({account:account,status:'未填寫',first_saved_at:'',last_saved_at:'',first_submitted_at:'',last_submitted_at:'',last_login_at:'',revision_count:0,updated_by:''},hit?hit.item:{},changes);
    function native(){var result=upsertStatusRow_(sheet,account,changes,hit);append_(audit,log);return result;}
    if(typeof UrlFetchApp==='undefined'||perfCacheGet_('ss:v2:loginBatchUnavailable'))return native();
    var headers=hit?hit.headers:sheet.getRange(1,1,1,sheet.getLastColumn()).getValues()[0].map(String),logHeaders=audit.getRange(1,1,1,audit.getLastColumn()).getValues()[0].map(String);
    var requests=[];
    if(hit){
      Object.keys(changes).forEach(function(k){var col=headers.indexOf(k);if(col<0)return;requests.push({updateCells:{start:{sheetId:sheet.getSheetId(),rowIndex:hit.row-1,columnIndex:col},rows:[{values:[loginCell_(changes[k])]}],fields:'userEnteredValue'}});});
      if(requests.length!==2)return native();
    }else requests.push({appendCells:{sheetId:sheet.getSheetId(),rows:[{values:headers.map(function(h){return loginCell_(current[h]);})}],fields:'userEnteredValue'}});
    requests.push({appendCells:{sheetId:audit.getSheetId(),rows:[{values:logHeaders.map(function(h){return loginCell_(log[h]);})}],fields:'userEnteredValue'}});
    var url='https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(ss.getId())+':batchUpdate',response;
    try{response=UrlFetchApp.fetch(url,{method:'post',contentType:'application/json',headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},payload:JSON.stringify({requests:requests}),muteHttpExceptions:true});}
    catch(_){throw apiError_('SERVICE_BUSY','登入紀錄寫入結果尚未確認，請重試。');}
    var code=response.getResponseCode();
    if(code===200){invalidateStatsForSheet_(sheet);return current;}
    if([400,401,403,404,429].indexOf(code)>=0){perfCachePut_('ss:v2:loginBatchUnavailable','1',300);return native();}
    throw apiError_('SERVICE_BUSY','登入紀錄寫入暫時無法確認，請重試。');
  });
}
'''
    sub('ApiResponder',"var status=withLock_(function(){return touchStatus_(ss,account,{last_login_at:now_(),updated_by:'使用者'});});\n  logProject_(p,'使用者',account,'使用者登入','使用者',account,'登入問卷',ss);","var status=recordLogin_(p,ss,account,'使用者','使用者登入','登入問卷','使用者');")
    sub('ApiResponder',"var status=withLock_(function(){return touchStatus_(ss,account,{last_login_at:now_(),updated_by:'系統'});});\n  logProject_(p,'訪客',account,'訪客進入','訪客',account,'免登入進入',ss);","var status=recordLogin_(p,ss,account,'訪客','訪客進入','免登入進入','系統');")
    # Use the same shared lock for production compatibility; shrink critical
    # sections by batched exact answer reads, including save/submit.
    sub('ApiResponder',"selection=knownSelection||keyedRowsWithPositions_(sheet,'account',account)","selection=knownSelection||keyedRowsWithPositions_(sheet,'account',account,null,true)")
    sub('ApiResponder',"var selection=keyedRowsWithPositions_(ss.getSheetByName('使用者回答'),'account',user.account);","var selection=keyedRowsWithPositions_(ss.getSheetByName('使用者回答'),'account',user.account,null,true);")
    sub('Code',"release: 'survey-gitpages-perf-v48'","release: 'survey-gitpages-perf-v50'")
    return list(by.values())
