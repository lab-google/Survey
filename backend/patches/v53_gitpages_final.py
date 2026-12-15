"""Keep the tested indexing/read changes, discard the rejected login API experiment."""
import json,hashlib
def digest(files):
    return hashlib.sha256(json.dumps(sorted((f['name'],f['type'],f['source'].replace('\r\n','\n')) for f in files),ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
def patch(files):
    by={f['name']:{'name':f['name'],'type':f['type'],'source':f['source'].replace('\r\n','\n')} for f in files}
    def sub(name,a,b):
        s=by[name]['source']
        if s.count(a)!=1:raise ValueError('Unexpected source: '+name)
        by[name]['source']=s.replace(a,b,1)
    sub('ApiResponder',"var status=recordLogin_(p,ss,account,'使用者','使用者登入','登入問卷','使用者');","var status=withLock_(function(){return touchStatus_(ss,account,{last_login_at:now_(),updated_by:'使用者'});});\n  logProject_(p,'使用者',account,'使用者登入','使用者',account,'登入問卷',ss);")
    sub('ApiResponder',"var status=recordLogin_(p,ss,account,'訪客','訪客進入','免登入進入','系統');","var status=withLock_(function(){return touchStatus_(ss,account,{last_login_at:now_(),updated_by:'系統'});});\n  logProject_(p,'訪客',account,'訪客進入','訪客',account,'免登入進入',ss);")
    s=by['ReadPerformance']['source']
    i=s.index('\nfunction loginCell_(value){')
    assert s.count('function recordLogin_(')==1 and s.rstrip().endswith('return result;\n}')
    by['ReadPerformance']['source']=s[:i]+'\n'
    sub('Code',"release: 'survey-gitpages-perf-v52'","release: 'survey-gitpages-perf-final'")
    return list(by.values())
