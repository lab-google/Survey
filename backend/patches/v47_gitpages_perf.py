"""Patch the exact deployed v47 source without publishing legacy backend files."""
import json, hashlib, re

EXPECTED = '924c82ba340bb183a7b36bcadf40380e105120f0614430d2bcec667ea048b4b6'
def digest(files):
    rows=sorted((f['name'],f['type'],f.get('source','').replace('\r\n','\n')) for f in files)
    return hashlib.sha256(json.dumps(rows,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()

def patch(files):
    if digest(files)!=EXPECTED:
        raise ValueError('Unexpected GAS baseline; do not overwrite changed source')
    by={f['name']:{'name':f['name'],'type':f['type'],'source':f.get('source','').replace('\r\n','\n')} for f in files}
    def replace(name,old,new):
        s=by[name]['source']
        if s.count(old)!=1: raise ValueError('Unexpected source in '+name+': '+old[:70])
        by[name]['source']=s.replace(old,new,1)

    # Use POST for many disjoint ranges, matching echoed filters rather than
    # assuming response order. The original GET/native fallbacks remain.
    replace('ReadPerformance','function batchRangeValues_(sheet,blocks,headers){', '''function batchRangeValues_(sheet,blocks,headers){
  if(blocks.length>16&&batchReadAvailable_&&!perfCacheGet_('ss:v2:batchUnavailable')&&typeof UrlFetchApp!=='undefined'){
    try{
      var post=postRangeValues_(sheet,blocks,headers);
      if(post!==null)return post;
    }catch(_){}
  }
  return legacyBatchRangeValues_(sheet,blocks,headers);
}
function postRangeValues_(sheet,blocks,headers){
  var prefix="'"+sheet.getName().replace(/'/g,"''")+"'!",url='https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(sheet.getParent().getId())+'/values:batchGetByDataFilter',out=[];
  for(var i=0;i<blocks.length;i+=64){
    var chunk=blocks.slice(i,i+64),filters=chunk.map(function(b){return {a1Range:prefix+columnName_(b.col)+b.row+':'+columnName_(b.col+b.width-1)+(b.row+b.count-1)};});
    var response=UrlFetchApp.fetch(url,{method:'post',contentType:'application/json',headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},payload:JSON.stringify({dataFilters:filters,valueRenderOption:'UNFORMATTED_VALUE',dateTimeRenderOption:'SERIAL_NUMBER'}),muteHttpExceptions:true});
    if(response.getResponseCode()!==200)return null;
    var ranges=JSON.parse(response.getContentText()).valueRanges;
    if(!Array.isArray(ranges))return null;
    var by=Object.create(null);
    ranges.forEach(function(r){(r.dataFilters||[]).forEach(function(f){if(f.a1Range)by[f.a1Range]=r.valueRange;});});
    for(var j=0;j<chunk.length;j++){
      var b=chunk[j],range=by[filters[j].a1Range];if(!range||!range.range)return null;
      var values=range.values||[],matrix=[];
      for(var r=0;r<b.count;r++){var source=values[r]||[],row=[];for(var c=0;c<b.width;c++){var v=source[c]===undefined?'':source[c];if(headers&&/(?:_at|_date)$/.test(headers[c])&&typeof v==='number')return null;row.push(v);}matrix.push(row);}
      out.push(matrix);
    }
  }
  return out;
}
function legacyBatchRangeValues_(sheet,blocks,headers){''')
    # Avoid a second lookup for a nonexistent account; preserve duplicate-account fallback.
    replace('ApiResponder',"if(!u||u.password_hash!==hash||u.status!=='active')u=rowsByKey_","if(hit&&(!u||u.password_hash!==hash||u.status!=='active'))u=rowsByKey_")
    replace('ReadPerformance',"var width=sheet.getLastColumn(),last=sheet.getLastRow();","var bounds=sheet.getDataRange(),width=bounds.getNumColumns(),last=bounds.getNumRows();")
    # Read complete export and definition together, not two sequential batches.
    replace('ApiAdmin',"var data=batchRows_(ss,['使用者欄位設定','問卷使用者設定','使用者回答','填寫狀態','連結型選項設定']);","var data=batchRows_(ss,['使用者欄位設定','問卷使用者設定','使用者回答','填寫狀態','連結型選項設定','專案設定','問項設計','一般選項設定','連結型矩陣問項設定']);")
    replace('ApiAdmin',"users:safeUsers_(ss,data['問卷使用者設定']),schema:readSchema_(ss),linkedOptions:","users:safeUsers_(ss,data['問卷使用者設定']),schema:readSchema_(ss,settingMapFromRows_(data['專案設定']||[]),data),linkedOptions:")
    # Use a single authoritative selection inside the existing write lock.
    replace('ApiAdmin',"validateAnswers_(ss,account,schema,answers,visible);if(status==='已送出')applyInventory_(ss,account,schema,answers,'admin_submit');else releaseInventory_(ss,account,schema,'status_reverted');var state=saveAnswers_(ss,account,answers,status,'管理員:'+adminDisplayName_(auth.admin.admin_id),status==='已送出');","validateAnswers_(ss,account,schema,answers,visible);var statusHit=keyedRow_(ss.getSheetByName('填寫狀態'),'account',account),selection=keyedRowsWithPositions_(ss.getSheetByName('使用者回答'),'account',account);if(status==='已送出')applyInventory_(ss,account,schema,answers,'admin_submit',statusHit,selection);else if(statusHit&&statusHit.item.status==='已送出')applyInventory_(ss,account,schema,{},'status_reverted',statusHit,selection);var valid=Object.create(null);schema.questions.forEach(function(q){valid[q.id]=true;});var state=saveAnswers_(ss,account,answers,status,'管理員:'+adminDisplayName_(auth.admin.admin_id),status==='已送出',valid,statusHit,selection);")
    # A public metadata hint is used only to choose read strategy, never authorize.
    replace('ApiResponder',"var p=projectById_(input.projectId),ss=projectDb_(p),settings=settingMap_(ss.getSheetByName('專案設定')),mode=settings.access_mode||'specified';\n  if(input.bootstrap===true&&mode==='public'){\n    return {ok:true,data:{id:p.project_id,name:p.project_name,status:p.project_status,description:settings.description||'',accessMode:mode,writable:isWritable_(p),session:guestSession_(input,p,ss,settings,true)}};\n  }\n  var fields=rows_(ss.getSheetByName('使用者欄位設定')),data=",'''var p=projectById_(input.projectId),ss=projectDb_(p),definition=null,settings;
  if(input.bootstrap===true&&cached&&cached.accessMode==='public'){
    definition=batchRows_(ss,['專案設定','使用者欄位設定','問項設計','一般選項設定','連結型矩陣問項設定']);
    settings=settingMapFromRows_(definition['專案設定']||[]);
  }else settings=settingMap_(ss.getSheetByName('專案設定'));
  var mode=settings.access_mode||'specified';
  if(input.bootstrap===true&&mode==='public'){
    if(!definition)definition=batchRows_(ss,['使用者欄位設定','問項設計','一般選項設定','連結型矩陣問項設定']);
    var publicFields=definition['使用者欄位設定']||[],publicData={id:p.project_id,name:p.project_name,status:p.project_status,startDate:p.start_date,endDate:p.end_date,description:settings.description||'',accessMode:mode,accountLabel:(publicFields.find(function(f){return f.field_key==='account';})||{}).field_label||'業務員代碼',passwordLabel:(publicFields.find(function(f){return f.field_key==='password';})||{}).field_label||'生日後四碼',writable:isWritable_(p)};
    writeHint_(cacheKey,publicData,10);
    publicData.session=guestSession_(input,p,ss,settings,true,definition);return {ok:true,data:publicData};
  }
  var fields=definition?definition['使用者欄位設定']||[]:rows_(ss.getSheetByName('使用者欄位設定')),data=''')
    replace('ApiResponder','function guestSession_(input,p,ss,settings,includeSurvey){','function guestSession_(input,p,ss,settings,includeSurvey,definition){')
    replace('ApiResponder','respondentSurveyData_(p,ss,account,settings,status);data.survey.schemaVersion','respondentSurveyData_(p,ss,account,settings,status,definition);data.survey.schemaVersion')
    replace('ApiResponder','function respondentSurveyData_(p,ss,account,settings,status){\n  var definition=loadDefinitionRows_(ss,!settings);','function respondentSurveyData_(p,ss,account,settings,status,definition){\n  definition=definition||loadDefinitionRows_(ss,!settings);')
    replace('Code',"release: 'c01e4e138a78589c9769f39d0d62038fdaf81715'","release: 'survey-gitpages-perf-v48'")
    return list(by.values())
