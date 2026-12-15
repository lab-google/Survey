import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const base='https://lab-google.github.io/Survey/';
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1440,height:900}});
const errors=[],calls=[];
page.on('pageerror',e=>errors.push(e.message));
const schema={sections:[{id:'S1',title:'測試區段',description:'',order:1}],questions:[{id:'Q1',sectionId:'S1',order:1,type:'short',title:'瀏覽器測試題',description:'',required:false,options:[],config:{},validation:{}}]};
const p={project_id:'fixture',project_name:'測試問卷',project_status:'開放填寫',updated_at:'2026-12-01T00:00:00Z'};
const settings={access_mode:'specified',description:'',show_progress:true};
const fields=[{field_key:'account',field_label:'帳號',field_order:1,field_type:'text'},{field_key:'password',field_label:'密碼',field_order:2,field_type:'password'}];
const caps={scopedLinkedOptions:true,combinedUserSettings:true,responseScopedOptions:true};
const row={account:'A001',question_id:'Q1',answer_value:'"測試回答"',status:'已暫存',updated_at:'2026-12-01T00:00:00Z',created_at:'2026-12-01T00:00:00Z'};
const stats={total:1,submitted:0,loggedIn:1,draft:1,rate:0};
const meta=id=>({id,name:'測試問卷',status:'開放填寫',accessMode:id==='public-fixture'?'public':'specified',accountLabel:'帳號',passwordLabel:'密碼',writable:true,description:''});
const survey=id=>({project:{...meta(id),completionMessage:'謝謝',showProgress:true},schema,linkedOptions:[],answers:{},status:{status:'未填寫'},revision:'',schemaVersion:'fixture-version'});
const session=(id,account)=>({token:'mock-only-token',account,profile:{},writable:true,survey:survey(id)});
await page.route(/https:\/\/script\.google\.com\/macros\/s\/.*\/exec/,async route=>{
 const req=route.request(); const q=req.postDataJSON(); calls.push(q); let data;
 switch(q.action){
 case 'respondentProject': data={...meta(q.projectId),...(q.projectId==='public-fixture'&&q.bootstrap?{session:session(q.projectId,q.guestId)}:{})};break;
 case 'respondentLogin':data=session(q.projectId,'A001');break;
 case 'respondentGuestLogin':data=session(q.projectId,q.guestId);break;
 case 'respondentSurvey':data=survey(q.projectId);break;
 case 'adminProjects':data=[q.summaryOnly?p:{...p,stats}];break;
 case 'adminProject':data={project:p,settings,capabilities:caps,...(q.tab==='使用者設定'?{fields,users:[{account:'A001',profile:{}}],userPage:{page:1,pageSize:100,total:201,totalPages:3}}:{}),...(q.tab==='回答資料'||q.tab==='問卷設計'||q.tab==='庫存管理'?{schema,linkedOptions:[]}:{}),...(q.tab==='填寫狀況'||q.tab==='統計分析'?{project:{...p,stats},fields,statProfileKeys:[]}: {})};break;
 case 'adminUsers':data={rows:[{account:'A002',profile:{}}],page:q.page,pageSize:q.pageSize,total:201,totalPages:3};break;
 case 'adminResponses':data=q.account?{answers:[row,{...row,question_id:'Q2'}],statuses:[{account:'A001',status:'已暫存'}],linkedOptions:[]}:{answers:[row],statuses:[],linkedOptions:[],page:q.page||1,pageSize:q.pageSize||50,total:101,totalPages:3};break;
 case 'adminAttachments':data={rows:[],page:q.page||1,pageSize:q.pageSize||50,total:0,totalPages:1};break;
 case 'adminInventory':data={stock:[],transactions:[]};break;
 case 'adminStats':data={summary:stats,groups:[]};break;
 case 'adminAdvancedAnalytics':data={heatmaps:[],maxdiff:[]};break;
 case 'adminLogs':data={rows:[],page:1,pageSize:100,total:0,totalPages:1};break;
 default: throw Error('Unexpected mocked action '+q.action);
 }
 await route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({ok:true,data})});
});
try{
 const res=await page.goto(base,{waitUntil:'domcontentloaded'});
 assert.equal(res.status(),200);
 await page.locator('.monster-hero').waitFor();
 assert.match(await page.title(),/問卷怪獸/);
 assert.equal(await page.locator('.monster-hero').evaluate(el=>getComputedStyle(el).display),'grid');
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'登入',exact:true}).first().waitFor({state:'visible'});
 await page.setViewportSize({width:1440,height:900});
 console.log('PASS public home and mobile login');
 calls.length=0;await page.goto(base+'#/survey/public-fixture/login');
 await page.getByText('瀏覽器測試題',{exact:false}).first().waitFor();
 assert.equal(calls.length,1,JSON.stringify(calls.map(x=>x.action)));
 assert.equal(calls[0].action,'respondentProject');assert.equal(calls[0].bootstrap,true);
 console.log('PASS public survey single API call');
 calls.length=0;await page.goto(base+'#/survey/specified-fixture/login');
 await page.locator('form.survey-login').waitFor();
 await page.locator('input[autocomplete=username]').fill('A001');
 await page.locator('input[type=password]').fill('mock-password');
 await page.getByRole('button',{name:'驗證並開始'}).click();
 await page.getByText('瀏覽器測試題',{exact:false}).first().waitFor();
 assert.deepEqual(calls.map(x=>x.action),['respondentProject','respondentLogin']);
 assert.equal(calls[1].includeSurvey,true);
 console.log('PASS specified login returns questionnaire without extra request');
 await page.evaluate(()=>sessionStorage.setItem('survey.admin',JSON.stringify({token:'mock-admin-token',admin:{name:'測試管理員',email:'fixture@example.test'}})));
 calls.length=0;await page.goto(base+'#/admin');
 await page.getByRole('button',{name:'管理專案',exact:true}).click();
 await page.getByRole('button',{name:'使用者設定',exact:true}).waitFor();
 await page.waitForTimeout(300);
 assert.equal(calls.find(x=>x.action==='adminProjects')?.summaryOnly,true);
 assert.deepEqual(calls.filter(x=>x.action==='adminProject').map(x=>x.tab),['專案設定']);
 console.log('PASS lazy dashboard and project entry');
 await page.getByRole('button',{name:'使用者設定',exact:true}).click();
 await page.getByText('共 201 位使用者',{exact:false}).waitFor();
 await page.getByRole('button',{name:'下一頁',exact:true}).click();
 await page.getByText('A002',{exact:true}).waitFor();
 assert.ok(calls.some(x=>x.action==='adminUsers'&&x.page===2));
 console.log('PASS server user pagination');
 await page.getByRole('button',{name:'回答資料',exact:true}).click();
 await page.getByText('測試回答',{exact:true}).waitFor();
 assert.ok(calls.some(x=>x.action==='adminResponses'&&x.page===1&&x.pageSize===50));
 await page.getByRole('button',{name:'編輯',exact:true}).click();
 await page.getByText('管理員代填：A001',{exact:false}).waitFor();
 assert.ok(calls.some(x=>x.action==='adminResponses'&&x.account==='A001'));
 console.log('PASS server response page and complete account edit');
 // All 10 editor tabs must render without uncaught runtime errors. This test
 // uses mocked API data; it does not change any live survey record.
 for(const tab of ['專案設定','使用者設定','問卷設計','填寫狀況','回答資料','統計分析','庫存管理','附件管理','分享設定','操作紀錄']){
   await page.locator('nav.tabs').getByRole('button',{name:tab,exact:true}).click();
   await page.waitForFunction(t=>document.querySelector('nav.tabs .active')?.textContent.trim()===t,tab);
   await page.waitForTimeout(350);
   assert.ok(await page.locator('main.page').isVisible(),'tab '+tab);
 }
 assert.ok(calls.some(x=>x.action==='adminInventory'));
 assert.ok(calls.some(x=>x.action==='adminAttachments'));
 assert.ok(calls.some(x=>x.action==='adminAdvancedAnalytics'));
 assert.ok(calls.some(x=>x.action==='adminLogs'));
 console.log('PASS all 10 admin tabs loaded using mocked API data');
 assert.deepEqual(errors,[]);
 console.log('PASS no browser JavaScript errors; all API writes were mocked; production survey records untouched');
}finally{await browser.close();}
