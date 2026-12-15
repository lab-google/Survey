// Synthetic tests, no Google Sheets writes or production credentials.
const vm=require('node:vm'),assert=require('node:assert/strict'),fs=require('node:fs');
const source=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const by=Object.fromEntries(source.map(f=>[f.name,f.source]));
for(const f of source)if(f.type==='SERVER_JS')new vm.Script(f.source);
const ctx=vm.createContext({console,JSON,Number,Array,Object,Set,Math,Date});
vm.runInContext(by.Database,ctx);vm.runInContext(by.ReadPerformance,ctx);
let calls=0,legacy=0,forceError=false;
ctx.perfCacheGet_=()=>null;ctx.ScriptApp={getOAuthToken:()=> 'mock'};
ctx.UrlFetchApp={fetch:(url,opts)=>{
  calls++;if(forceError)return {getResponseCode:()=>429};
  const payload=JSON.parse(opts.payload);
  assert.ok(url.endsWith('/values:batchGetByDataFilter'));assert.ok(payload.dataFilters.length<=64);
  return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({valueRanges:payload.dataFilters.map(f=>({dataFilters:[f],valueRange:{range:f.a1Range,values:[['001',true]]}})).reverse()})};
}};
ctx.legacyBatchRangeValues_=()=>{legacy++;return null};
const sheet={getName:()=>'Test',getParent:()=>({getId:()=>'fake'})};
const blocks=Array.from({length:130},(_,i)=>({row:i*2+2,col:1,count:1,width:2}));
let result=ctx.batchRangeValues_(sheet,blocks,['account','active']);
assert.equal(calls,3);assert.equal(result.length,130);assert.equal(result[129][0][0],'001');
forceError=true;assert.equal(ctx.batchRangeValues_(sheet,blocks,['account','active']),null);assert.equal(legacy,1);
assert.equal(ctx.findExactTextRows_({},'123'),null);assert.equal(ctx.findExactTextRows_({},'001'),null);
console.log('PASS syntax all GAS files; POST 130 ranges in 3 requests; legacy fallback; numeric lookup correctness retained');
