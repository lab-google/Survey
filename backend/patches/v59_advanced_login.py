"""Test and use the native Apps Script Advanced Sheets service with unchanged OAuth scopes."""
import json,hashlib
def digest(files):
    return hashlib.sha256(json.dumps(sorted((f['name'],f['type'],f['source'].replace('\r\n','\n')) for f in files),ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
def patch(files):
    by={f['name']:{'name':f['name'],'type':f['type'],'source':f['source'].replace('\r\n','\n')} for f in files}
    def sub(name,a,b):
        s=by[name]['source']
        if s.count(a)!=1:raise ValueError('Unexpected source: '+name+' '+a[:80])
        by[name]['source']=s.replace(a,b,1)
    mf=next(f for f in by.values() if f['type']=='JSON')
    manifest=json.loads(mf['source'])
    scopes=manifest.get('oauthScopes',[])
    assert 'https://www.googleapis.com/auth/spreadsheets' in scopes
    deps=manifest.setdefault('dependencies',{}).setdefault('enabledAdvancedServices',[])
    assert not any(d.get('userSymbol')=='Sheets' for d in deps)
    deps.append({'userSymbol':'Sheets','serviceId':'sheets','version':'v4'})
    assert manifest['oauthScopes']==scopes
    mf['source']=json.dumps(manifest,ensure_ascii=False,indent=2)
    by['ReadPerformance']['source']+='\n'+"function loginCell_(value){\n  if(typeof value==='number')return {userEnteredValue:{numberValue:value}};\n  if(typeof value==='boolean')return {userEnteredValue:{boolValue:value}};\n  return {userEnteredValue:{stringValue:String(value===undefined||value===null?'':value)}};\n}\nfunction recordLogin_(p,ss,account,operatorType,action,description,updatedBy){\n  var pendingAudit=null;\n  var result=withLock_(function(){\n    var sheet=ss.getSheetByName('填寫狀態'),audit=ss.getSheetByName('專案操作紀錄'),hit=keyedRow_(sheet,'account',account);\n    var changes={last_login_at:now_(),updated_by:updatedBy};\n    var log={log_id:Utilities.getUuid(),operator_type:operatorType,operator_id:account,action:action,target_type:operatorType,target_id:account,description:description,created_at:now_()};\n    var current=Object.assign({account:account,status:'未填寫',first_saved_at:'',last_saved_at:'',first_submitted_at:'',last_submitted_at:'',last_login_at:'',revision_count:0,updated_by:''},hit?hit.item:{},changes);\n    function native(){var result=upsertStatusRow_(sheet,account,changes,hit);pendingAudit={sheet:audit,record:log};return result;}\n    if(typeof Sheets==='undefined'||perfCacheGet_('ss:v3:advancedLoginUnavailable'))return native();\n    var headers=hit?hit.headers:sheet.getRange(1,1,1,sheet.getLastColumn()).getValues()[0].map(String),logHeaders=audit.getRange(1,1,1,audit.getLastColumn()).getValues()[0].map(String);\n    var requests=[];\n    if(hit){\n      Object.keys(changes).forEach(function(k){var col=headers.indexOf(k);if(col<0)return;requests.push({updateCells:{start:{sheetId:sheet.getSheetId(),rowIndex:hit.row-1,columnIndex:col},rows:[{values:[loginCell_(changes[k])]}],fields:'userEnteredValue'}});});\n      if(requests.length!==2)return native();\n    }else requests.push({appendCells:{sheetId:sheet.getSheetId(),rows:[{values:headers.map(function(h){return loginCell_(current[h]);})}],fields:'userEnteredValue'}});\n    requests.push({appendCells:{sheetId:audit.getSheetId(),rows:[{values:logHeaders.map(function(h){return loginCell_(log[h]);})}],fields:'userEnteredValue'}});\n    // Only explicit service-disabled/permission errors permit native fallback.\n    // Never replay an append after an ambiguous transport error.\n    try{\n      Sheets.Spreadsheets.batchUpdate({requests:requests},ss.getId());\n    }catch(e){\n      var message=String(e&&e.message||e);\n      if(/accessNotConfigured|SERVICE_DISABLED|has not been used|is disabled|API has not been enabled|PERMISSION_DENIED|insufficient authentication scopes|does not have permission/i.test(message)){\n        perfCachePut_('ss:v3:advancedLoginUnavailable','1',300);return native();\n      }\n      throw apiError_('SERVICE_BUSY','登入紀錄寫入結果尚未確認，請重試。');\n    }\n    invalidateStatsForSheet_(sheet);\n    return current;\n  });\n  if(pendingAudit)append_(pendingAudit.sheet,pendingAudit.record);\n  return result;\n}"+'\n'
    sub('ApiResponder',"var status=withLock_(function(){return touchStatus_(ss,account,{last_login_at:now_(),updated_by:'使用者'});});\n  logProject_(p,'使用者',account,'使用者登入','使用者',account,'登入問卷',ss);","var status=recordLogin_(p,ss,account,'使用者','使用者登入','登入問卷','使用者');")
    sub('ApiResponder',"var status=withLock_(function(){return touchStatus_(ss,account,{last_login_at:now_(),updated_by:'系統'});});\n  logProject_(p,'訪客',account,'訪客進入','訪客',account,'免登入進入',ss);","var status=recordLogin_(p,ss,account,'訪客','訪客進入','免登入進入','系統');")
    sub('Code',"release: 'survey-gitpages-perf-replay'","release: 'survey-gitpages-perf-advanced'")
    return list(by.values())
