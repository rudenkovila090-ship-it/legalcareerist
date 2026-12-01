"""Check the built CSS against real browser geometry; all account/API data is synthetic."""
import json, os, pathlib
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
BASE=os.environ.get('RADII_PREVIEW_URL','http://127.0.0.1:4201')
OUT=pathlib.Path(os.environ.get('RADII_ARTIFACTS','/workspace/artifacts/nested-radii-20261201'))
OUT.mkdir(parents=True,exist_ok=True)
USER={'login':'u:radius-demo','name':'Демо-профиль','contact':{'name':'Демо-профиль','email':'demo@example.invalid','phone':''},'memberSince':1793509200000,'role':'client','telegramLinked':False,'telegram':{'linked':False,'linkedAt':None,'canLink':True},'resident':{'status':'active','tariff':'month','until':1800000000000},'privacy':{'hidden':False},'consents':{'processingAt':None,'profileAt':None,'marketing':None,'marketingAt':None}}
DASH={'counts':{'events':0,'documents':0},'completeness':{'percent':0,'missing':[]},'recentEvents':[],'activity':[],'support':{'unread':0},'vacancies':{'applications':0,'active':0,'unreadChats':0,'unreadNotifications':0,'reserve':False}}
CAREER={'plan':None,'achievements':[],'portfolio':[],'capital':{'values':{},'schema':{'sections':[]}},'mediakit':{},'contact':USER['contact'],'meta':{'stages':[],'areas':[],'terms':[],'groups':[]},'categories':{},'interview':{'total':0,'done':0},'templates':0,'podcast':None,'recommendations':{'active':0,'ready':0}}
PROFILE={'networking':{'intro':'','contacts':[],'version':1},'consentAt':None,'updatedAt':None,'practices':{'main':'','related':[]},'experience':{'level':'','years':None,'litigation':'','deals':'','projects':'','languages':[],'foreignClients':False},'expectations':{'workFormat':[],'city':'','relocation':'','salaryFrom':None,'salaryTo':None,'overtime':''},'privacy':{'hidden':False,'hideFrom':[]}}
GEOMETRY="""() => [...document.querySelectorAll('[data-frame]')].filter(e=>e.getBoundingClientRect().height>0).map(e=>{
 const s=getComputedStyle(e), inset=e.dataset.frameInset?getComputedStyle(e.querySelector(e.dataset.frameInset)):s;
 const inner=parseFloat(s.getPropertyValue('--frame-inner-radius'));
 const topOnly=e.classList.contains('rounded-t-frame') && !matchMedia('(min-width:640px)').matches;
 const corners=[['TopLeft','Left','Top'],['TopRight','Right','Top'],['BottomRight','Right','Bottom'],['BottomLeft','Left','Bottom']];
 const checks=corners.map(([name,x,y])=>{
  const a=s['border'+name+'Radius'].split(' ').map(parseFloat);if(a.length===1)a.push(a[0]);
  const expected=(topOnly&&y==='Bottom')?[0,0]:[inner+parseFloat(inset['padding'+x])+parseFloat(s['border'+x+'Width']),inner+parseFloat(inset['padding'+y])+parseFloat(s['border'+y+'Width'])];
  return {name,actual:a,expected,ok:a.every((v,i)=>Math.abs(v-expected[i])<.15)};
 });
 return {tag:e.tagName,classes:e.className,inner,checks,ok:checks.every(c=>c.ok)};
})"""
ROUTES=['/','/contacts','/community','/kadry/vacancies','/events','/events/dzhazovyy-vecher-dlya-yuristov-2','/materials/longlist-studencheskie-yuridicheskie-meropriyatiya','/blog','/account','/account/candidate','/account/employer','/account/candidate/resume/new','/account/employer/vacancy/new','/cabinet','/cabinet/networking','/cabinet/knowledge','/cabinet/market']
ROUTES=json.loads(os.environ['RADII_ROUTES']) if os.environ.get('RADII_ROUTES') else ROUTES
report=[];errors=[];failures=[]
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
 for width in [390,768,1440]:
  ctx=browser.new_context(viewport={'width':width,'height':1000},reduced_motion='reduce')
  ctx.add_init_script("localStorage.setItem('ky_cookie_consent','declined');localStorage.setItem('ky_cabinet_token','local-geometry-fixture');localStorage.setItem('ky_active_role','candidate');")
  def mock(route):
   u=urlsplit(route.request.url)
   if u.path.startswith('/api/'):
    data={'ok':True,'items':[],'contacts':[],'applications':[],'vacancies':[],'count':0,'messages':[],'notifications':[]}
    if u.path=='/api/account/me':data=USER
    elif u.path=='/api/account/dashboard':data=DASH
    elif u.path=='/api/account/profile':data={'profile':PROFILE}
    elif u.path=='/api/account/career':data=CAREER
    elif u.path=='/api/account/kb':data={'admin':False,'firstId':None,'stats':{'pages':0,'sections':0},'tree':[]}
    route.fulfill(json=data)
   elif u.hostname in ['localhost','127.0.0.1']:route.continue_()
   else:route.abort()
  ctx.route('**/*',mock)
  page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.on('console',lambda m: errors.append(m.text) if '[ErrorBoundary]' in m.text else None)
  def check(label):
   rows=page.evaluate(GEOMETRY);bad=[r for r in rows if not r['ok']]
   report.append({'width':width,'route':label,'frames':len(rows),'failures':bad})
   if bad:failures.append((width,label,bad))
   if not page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'):failures.append((width,label,page.locator('body *').evaluate_all('(es)=>es.filter(e=>e.getBoundingClientRect().right>innerWidth+1).slice(-6).map(e=>({tag:e.tagName,cls:e.className,width:e.getBoundingClientRect().width}))')))
  page.goto(BASE+'/contacts',wait_until='domcontentloaded')
  for route in ROUTES:
   # The demo-role gate uses persisted role; switch before opening each account.
   page.evaluate("role=>localStorage.setItem('ky_active_role',role)", 'employer' if '/account/employer' in route else 'candidate')
   page.goto(BASE+route,wait_until='networkidle')
   page.wait_for_timeout(70)
   check(route)
   print(width,route,flush=True)
   if route=='/contacts' and width in [390,1440]:
    form=page.locator('form').first;form.scroll_into_view_if_needed()
    form.screenshot(path=str(OUT/f'contacts-form-{width}.png'))
    form.locator('input[type="email"]').fill('incorrect')
    assert form.locator('input[type="email"]').evaluate('e=>!e.checkValidity()')
   if route=='/community':
    if width in [390,1440]:
     page.locator('#join').screenshot(path=str(OUT/f'community-tariffs-{width}.png'))
     page.locator('#mvc').screenshot(path=str(OUT/f'community-mission-{width}.png'))
    trigger=page.locator('#join').get_by_role('button',name='Оплатить',exact=True).first
    trigger.click();dialog=page.locator('.community-payment-dialog');dialog.wait_for(state='visible')
    check('/community dialog')
    if width in [390,1440]:dialog.screenshot(path=str(OUT/f'community-payment-{width}.png'))
    page.keyboard.press('Escape');assert not dialog.count()
   if route=='/cabinet/networking':assert page.get_by_role('heading',name='О себе и моя записная книжка').is_visible()
   if route=='/cabinet/knowledge':assert page.get_by_role('region',name='Фильтры базы знаний').is_visible()
   if route=='/cabinet/networking' and width in [390,1440]:
    page.screenshot(path=str(OUT/f'cabinet-networking-{width}.png'),full_page=True)
  # Actual utility cascade, arbitrary values, isolated inheritance, asymmetric padding, rem adaptation.
  page.goto(BASE+'/contacts',wait_until='networkidle')
  for scale in ['16px','20px']:
   page.evaluate("""scale=>{document.documentElement.style.fontSize=scale;document.querySelector('#radius-fixtures')?.remove();const e=document.createElement('div');e.id='radius-fixtures';e.innerHTML='<div data-frame class="rounded-frame border p-6 sm:p-8"><input class="rounded-xl"/><div data-frame class="rounded-frame bg-white p-3"></div></div><div data-frame class="rounded-frame border-2 p-5 pt-7"></div><div data-frame class="rounded-t-frame p-6 sm:rounded-frame sm:p-8"></div>';document.body.appendChild(e)}""",scale)
   check('utility fixtures '+scale)
  ctx.close()
 browser.close()
(OUT/'geometry-report.json').write_text(json.dumps({'checks':report,'jsErrors':errors,'failures':failures},ensure_ascii=False,indent=2))
print(json.dumps({'pages':len(report),'frames':sum(r['frames'] for r in report),'failures':len(failures),'jsErrors':errors},ensure_ascii=False))
for width,route,bad in failures:
 print(width,route,json.dumps(bad,ensure_ascii=False)[:1100])
assert not failures and not errors
