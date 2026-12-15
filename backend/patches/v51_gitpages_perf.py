"""Remove measured regressions from v51 and preserve successful changes."""
import json,hashlib
def digest(files):
    return hashlib.sha256(json.dumps(sorted((f['name'],f['type'],f['source'].replace('\r\n','\n')) for f in files),ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
def patch(files):
    by={f['name']:{'name':f['name'],'type':f['type'],'source':f['source'].replace('\r\n','\n')} for f in files}
    def sub(name,old,new):
        s=by[name]['source']
        if s.count(old)!=1:raise ValueError('Unexpected source: '+name+' '+old[:75])
        by[name]['source']=s.replace(old,new,1)
    s=by['ReadPerformance']['source']
    i=s.index("  if(ids===null&&target&&String(Number(target))===target")
    j=s.index("\n  if(ids===null){ids=[];",i)
    s=s[:i]+'''  // A verified numeric TextFinder probe was slower than the raw scan in the
  // real fixture. For small tables, read the bounded raw rows once instead
  // of separately reading the key column and matched row. Large/legacy
  // tables retain the authoritative raw-key fallback.
  if(ids===null&&target&&String(Number(target))===target&&(last-1)*width<=8192){
    var cells=sheet.getRange(2,1,last-1,width).getValues();
    for(var n=0;n<cells.length;n++)if(String(cleanCellForColumn_(key,cells[n][col]))===target){
      var item={};headers.forEach(function(h,c){item[h]=cleanCellForColumn_(h,cells[n][c]);});
      lookupHints_[cacheKey]=n+2;perfCachePut_(cacheKey,n+2,600);
      return {row:n+2,item:item,headers:headers};
    }
    return null;
  }'''+s[j:]
    by['ReadPerformance']['source']=s
    sub('Database',"  if(ids===null){ids=[];var keys=keyRange.getValues();for(var i=0;i<keys.length;i++)if(normalize(cleanCellForColumn_(key,keys[i][0]))===target)ids.push(i+2);}\n  var blocks=positionBlocks_",'''  if(ids===null&&exact&&target&&String(Number(target))===target&&(count-1)*width<=8192){
    var raw=sheet.getRange(2,1,count-1,width).getValues();
    for(var n=0;n<raw.length;n++)if(normalize(cleanCellForColumn_(key,raw[n][col]))===target){
      var item={};headers.forEach(function(h,k){item[h]=cleanCellForColumn_(h,raw[n][k]);});
      matches.push({row:n+2,item:item});
    }
    return {headers:headers,rows:matches};
  }
  if(ids===null){ids=[];var keys=keyRange.getValues();for(var i=0;i<keys.length;i++)if(normalize(cleanCellForColumn_(key,keys[i][0]))===target)ids.push(i+2);}
  var blocks=positionBlocks_''')
    # A brand-new table has a known empty index. No cold scan is necessary
    # for its first page after a normal append.
    sub('ReadPerformance',"var index=hint?rowRunIndex_(hint,oldLast):null;","var index=hint?rowRunIndex_(hint,oldLast):(oldLast===1?{runs:[],total:0}:null);")
    # Native audit is outside the global lock, exactly as in production v47.
    # The failed API attempt must not force unrelated writers to wait for it
    # once the API is marked unavailable.
    sub('ReadPerformance',"function recordLogin_(p,ss,account,operatorType,action,description,updatedBy){\n  return withLock_(function(){","var loginBatchLastStatus_=null;\nfunction loginBatchCacheKey_(){return 'ss:v2:loginBatchUnavailable';}\nfunction recordLogin_(p,ss,account,operatorType,action,description,updatedBy){\n  var pendingAudit=null;\n  var result=withLock_(function(){")
    sub('ReadPerformance',"function native(){var result=upsertStatusRow_(sheet,account,changes,hit);append_(audit,log);return result;}\n    if(typeof UrlFetchApp==='undefined'||perfCacheGet_('ss:v2:loginBatchUnavailable'))return native();","function native(){var status=upsertStatusRow_(sheet,account,changes,hit);pendingAudit={sheet:audit,record:log};return status;}\n    if(typeof UrlFetchApp==='undefined'||perfCacheGet_(loginBatchCacheKey_()))return native();")
    sub('ReadPerformance',"var code=response.getResponseCode();\n    if(code===200)","var code=response.getResponseCode();loginBatchLastStatus_=code;\n    if(code===200)")
    sub('ReadPerformance',"perfCachePut_('ss:v2:loginBatchUnavailable','1',300);return native();","perfCachePut_(loginBatchCacheKey_(),'1',300);return native();")
    sub('ReadPerformance',"throw apiError_('SERVICE_BUSY','登入紀錄寫入暫時無法確認，請重試。');\n  });\n}","throw apiError_('SERVICE_BUSY','登入紀錄寫入暫時無法確認，請重試。');\n  });\n  if(pendingAudit)append_(pendingAudit.sheet,pendingAudit.record);\n  return result;\n}")
    sub('Code',"release: 'survey-gitpages-perf-v50'","release: 'survey-gitpages-perf-v52'")
    return list(by.values())
