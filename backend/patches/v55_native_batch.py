"""Native Sheets fallback batching, without changing data or lock semantics."""
import json,hashlib
def digest(files):
    return hashlib.sha256(json.dumps(sorted((f['name'],f['type'],f['source'].replace('\r\n','\n')) for f in files),ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
def patch(files):
    by={f['name']:{'name':f['name'],'type':f['type'],'source':f['source'].replace('\r\n','\n')} for f in files}
    def sub(name,a,b):
        s=by[name]['source']
        if s.count(a)!=1:raise ValueError('Unexpected source: '+name+' '+a[:60])
        by[name]['source']=s.replace(a,b,1)
    sub('Database',"""function readPositionBlocks_(sheet,blocks,headers,allowBatch){
  if(allowBatch&&typeof batchRangeValues_==='function'&&blocks.length>1){var values=batchRangeValues_(sheet,blocks,headers);if(values)return values;}
  return blocks.map(function(b){return sheet.getRange(b.row,b.col,b.count,b.width).getValues();});
}""","""function readPositionBlocks_(sheet,blocks,headers,allowBatch){
  if(allowBatch&&typeof batchRangeValues_==='function'&&blocks.length>1){var values=batchRangeValues_(sheet,blocks,headers);if(values)return values;}
  if(!allowBatch||blocks.length<2)return blocks.map(function(b){return sheet.getRange(b.row,b.col,b.count,b.width).getValues();});
  // Native fallback: merge close ranges within one bounded rectangle.
  // Only exact requested slices are returned; unrelated cells are discarded.
  var out=new Array(blocks.length);
  for(var i=0;i<blocks.length;){
    var first=blocks[i],top=first.row,bottom=first.row+first.count-1,left=first.col,right=first.col+first.width-1,j=i+1,requested=first.count*first.width;
    while(j<blocks.length){
      var b=blocks[j],nt=Math.min(top,b.row),nb=Math.max(bottom,b.row+b.count-1),nl=Math.min(left,b.col),nr=Math.max(right,b.col+b.width-1),area=(nb-nt+1)*(nr-nl+1),used=requested+b.count*b.width;
      if(area>8192||area>used*3)break;
      top=nt;bottom=nb;left=nl;right=nr;requested=used;j++;
    }
    var raw=sheet.getRange(top,left,bottom-top+1,right-left+1).getValues();
    for(var k=i;k<j;k++){var item=blocks[k];out[k]=raw.slice(item.row-top,item.row-top+item.count).map(function(row){return row.slice(item.col-left,item.col-left+item.width);});}
    i=j;
  }
  return out;
}""")
    sub('Code',"release: 'survey-gitpages-perf-final'","release: 'survey-gitpages-perf-native'")
    return list(by.values())
