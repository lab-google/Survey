"""v57: bounded cold-page read and committed replay without writer contention."""
import json,hashlib
def digest(files):
    return hashlib.sha256(json.dumps(sorted((f['name'],f['type'],f['source'].replace('\r\n','\n')) for f in files),ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
def patch(files):
    by={f['name']:{'name':f['name'],'type':f['type'],'source':f['source'].replace('\r\n','\n')} for f in files}
    def sub(name,a,b):
        s=by[name]['source']
        if s.count(a)!=1:raise ValueError('Unexpected source: '+name+' '+a[:80])
        by[name]['source']=s.replace(a,b,1)
    # Only cold pages of bounded tables use the full rectangular read. No
    # persistent survey body or answer cache. Large tables retain the existing
    # key-column scan; all hint invalidation/selected-row checks stay intact.
    sub('Database',"  function scan(){var matches=[];if(last>1&&col>=0){var columns=",'''  var coldRows=null;
  function scan(){var matches=[];if(last>1&&col>=0){
    if((last-1)*width<=8192){
      coldRows=sheet.getRange(2,1,last-1,width).getValues();
      for(var n=0;n<coldRows.length;n++)if(coldRows[n][col]!==''&&(!activeOnly||active<0||String(coldRows[n][active])!=='false'))matches.push(n+2);
      return matches;
    }
    var columns=''')
    sub('Database',"return {rows:rowsFromSelectedPositions_(sheet,headers,ids,true),page:selectedPage,pageSize:pageSize,total:total,totalPages:totalPages};","""return {rows:coldRows?ids.map(function(id){var row=coldRows[id-2],item={};headers.forEach(function(h,c){item[h]=cleanCellForColumn_(h,row[c]);});return item;}):rowsFromSelectedPositions_(sheet,headers,ids,true),page:selectedPage,pageSize:pageSize,total:total,totalPages:totalPages};""")
    # A replay marker contains no answer or response data. It is set only
    # after withLock_ has returned (including SpreadsheetApp.flush). A replay
    # always re-reads and validates the authoritative request record. A miss,
    # deleted row or other uncertainty falls back to the original locked path.
    sub('Database',"""function withIdempotentRequest_(ss,input,account,action,fn) {
  return withLock_(function() {
    var requestId=safeText_(input.requestId||'',100);
    if(!requestId)return fn();""","""function withIdempotentRequest_(ss,input,account,action,fn) {
  var requestId=safeText_(input.requestId||'',100),marker=requestId?perfKey_('committedReplay',[ss.getId(),requestId]):null;
  function replay(record){
    if(record.account!==account||record.action!==action)throw apiError_('BAD_REQUEST','請求識別碼不可重複使用。');
    return parseJson_(record.response_json,{ok:true});
  }
  if(marker&&perfCacheGet_(marker)){
    var priorSheet=ss.getSheetByName('請求去重紀錄'),prior=priorSheet&&keyedRow_(priorSheet,'request_id',requestId);
    if(prior&&prior.item)return replay(prior.item);
  }
  var result=withLock_(function() {
    if(!requestId)return fn();""")
    sub('Database',"""    if(existing){
      if(existing.account!==account||existing.action!==action)throw apiError_('BAD_REQUEST','請求識別碼不可重複使用。');
      return parseJson_(existing.response_json,{ok:true});
    }""","""    if(existing)return replay(existing);""")
    sub('Database',"""    try{pruneRequestRecords_(sheet);}catch(e){console.warn('去重紀錄清理失敗：'+e.message);}
    return response;
  });
}""","""    try{pruneRequestRecords_(sheet);}catch(e){console.warn('去重紀錄清理失敗：'+e.message);}
    return response;
  });
  if(marker)perfCachePut_(marker,'1',600);
  return result;
}""")
    sub('Code',"release: 'survey-gitpages-perf-native'","release: 'survey-gitpages-perf-replay'")
    return list(by.values())
