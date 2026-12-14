import { readFileSync, writeFileSync } from 'node:fs'
import { plan, render } from './month.mjs'
import { chromium } from 'playwright-core'
const origin = 'https://www.bizmakebiz.co.il'
const {BIZ_EMAIL:email,BIZ_PASSWORD:password} = process.env
delete process.env.BIZ_EMAIL
delete process.env.BIZ_PASSWORD
let browser, stage = 'configuration'
try {
  if (!email || !password) throw Error()
  stage = 'browser'
  browser = await chromium.launch({channel:'chrome'})
  const context = await browser.newContext({locale:'he-IL',timeZoneId:'Asia/Jerusalem',serviceWorkers:'block'})
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  const visit = async path => {
    const response = await page.goto(origin+path,{waitUntil:'domcontentloaded'})
    if (!response?.ok() || new URL(page.url()).origin !== origin) throw Error()
  }
  stage = 'sign-in page'
  await visit('/Signin')
  const login = page.getByRole('button',{name:'כניסה',exact:true})
  await login.waitFor()
  stage = 'form'
  await page.waitForLoadState('load')
  const status = new Set()
  page.on('response', r => {
    if (r.request().method()==='POST' && new URL(r.url()).origin===origin) status.add(r.status())
  })
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    return url.origin === origin || (route.request().method()==='GET' && url.protocol==='https:' && ['script','stylesheet','font','image'].includes(route.request().resourceType())) ? route.continue() : route.abort()
  })
  await page.locator('input:is([type=email],[autocomplete=username],[name=email i]):visible').fill(email)
  await page.locator('input[type=password]:visible').fill(password)
  stage = 'submit'
  if (await page.locator('input:invalid:visible').count()) throw Error()
  await login.click()
  stage = 'result'
  await page.locator('input[type=password]:visible').waitFor({state:'hidden',timeout:10000}).catch(()=>{})
  console.log('CHECK status '+([...status].join(',')||'none'))
  const body = await page.locator('body').innerText()
  if (/קוד אימות|אימות דו|אינך רובוט|verify you are human|קוד חד פעמי/i.test(body)) {
    stage='verification required'
    throw Error()
  }
  if (/שגוי|אינם נכונים|אינה נכונה|לא נכונ|אינם תקינים|לא תקינ|לא תואמ|לא זוהו/.test(body)) {
    stage='details rejected'
    throw Error()
  }
  if (status.has(429) || status.has(403)) { stage='access refused'; throw Error() }
  console.log(await login.isVisible()?'CHECK form remains':'CHECK form closed')
  stage = 'events page'
  await visit('/Groups/79/Events/')
  if (await login.isVisible() || await page.getByText('כניסה לחברים',{exact:true}).isVisible()) {
    stage='no session'
    throw Error()
  }
  stage = 'group tab'
  const tab = page.getByText(/לאן הולכים החברים\/ות/)
  await tab.filter({visible:true}).first().click()
  console.log('Group tab accessible')
  stage = 'table'
  const buttons=page.getByRole('button',{name:/מי מהקבוצה רשומ\/ה\s*\(\d+\)/})
  await buttons.first().waitFor()
  const panel=page.locator('table:visible').filter({has:buttons.first()})
  const profiles = root => root.locator('a[href*="/Members/"]').evaluateAll(links=>links.flatMap(a=>{
    const match=/^\/Members\/([a-f0-9-]{36})\/?$/i.exec(a.pathname)
    return match && a.origin===location.origin && a.innerText.trim() && a.offsetWidth ?
      [[match[1].toLowerCase(),a.innerText.trim().replace(/\s+/g,' ')]]:[]
  }))
  stage='member page'
  const members=await context.newPage()
  stage='roster'
  await members.goto(origin+'/Groups/79/Members/',{waitUntil:'domcontentloaded'})
  const countLink=members.getByRole('link',{name:/חברים\/ות\s*\(\d+\)/}).first()
  await countLink.waitFor()
  const expected=Number((await countLink.innerText()).match(/\((\d+)\)/)[1])
  await members.locator('a[href*="/Members/"]:visible').filter({hasText:/\S/}).nth(expected-1).waitFor()
  const roster=new Map(await profiles(members))
  if (!expected || roster.size!==expected) throw Error()
  console.log('CHECK roster '+roster.size)
  const table=async()=>buttons.evaluateAll(bs=>bs.map(b=>{
    const t=b.closest('tr'), a=t.querySelector('a')
    return {cells:[...t.cells].slice(0,3).map(c=>c.innerText.trim()),url:a.href,count:Number(b.getAttribute('aria-label').match(/\((\d+)\)/)[1])}
  }))
  stage='rows'
  const rows=await table()
  if(rows.length!==await panel.locator('tbody tr:visible').count()) throw Error()
  const {today, target:nextMonth}=plan()
  const target = process.env.BOARD_PERIOD === 'current' ? today.slice(0,7) : nextMonth
  const seen=new Set()
  const events=[]
  let last=''
  for (const [i,row] of rows.entries()) {
    stage='date'
    const [,day,month,y,start,end]=row.cells[0].match(/(\d\d?)\/(\d\d?)\/(\d{4})\s+(\d\d:\d\d)\s*[-–]\s*(\d\d:\d\d)/)
    const date=y+'-'+month.padStart(2,'0')+'-'+day.padStart(2,'0')
    if (date<last) throw Error()
    last=date
    if(date.slice(0,7)!==target || date<today) continue
    stage='event link'
    const url=new URL(row.url)
    if(url.hostname==='bizlive.co.il' && url.pathname==='/event/') continue
    if(url.origin!==origin) throw Error()
    if(/^\/(Members\/[a-f0-9-]{36}\/Events\/\d+\/?|event\/?)$/i.test(url.pathname)) continue
    const [,groupId,id]=url.pathname.match(/^\/Groups\/(\d+)\/Events\/(\d+)\/?$/)
    if(groupId==='79') continue
    if(seen.has(id)) throw Error()
    seen.add(id)
    stage='event metadata'
    const group=row.cells[1].match(/מפגש קבוצה\s*·\s*קבוצת\s+(.+)$/)?.[1]
    const city=row.cells[2]
    if(!group || !city || !row.count) throw Error()
    stage='popup'
    const button=buttons.nth(i)
    await button.click()
    const dialog=page.locator('[role=dialog]:visible').filter({has:page.locator('a[href*="/Members/"]')})
    await dialog.waitFor()
    const people=new Map(await profiles(dialog))
    stage='participant count'
    if(people.size!==row.count) throw Error()
    stage='membership'
    for(const key of people.keys()) if(!roster.has(key)) throw Error()
    events.push({date,start,end,groupId,group,city,online:city==='אונליין',url:origin+'/Groups/'+groupId+'/Events/'+id+'/',count:row.count,ids:[...people.keys()],popupRead:true})
    stage='close'
    await page.keyboard.press('Escape')
    if(await dialog.isVisible()) await page.getByText(/כל המפגשים שחברי/).click()
    await dialog.waitFor({state:'hidden',timeout:3000})
  }
  stage='consistency'
  if(JSON.stringify(rows)!==JSON.stringify(await table())) throw Error()
  stage='month coverage'
  // The feed lists future rows in date order. Seeing the next period establishes
  // coverage even when Biz limits the number of visible future rows.
  if(last.slice(0,7)<=target) throw Error()
  stage='display names'
  const publishedFirstNames = new Set('לימור מזל עינת אדוה אייל גבריאלה דניאל חני אריאל ישראלה גלי חגית צביקה קרן'.split(' '))
  const registered = new Set(events.flatMap(e=>e.ids))
  const publicMembers = [...roster].map(([id,name])=>{
    const parts=name.split(' ')
    // The existing board supplies a reviewed list of first names.
    // A conjunction or the confirmed shared account gets a neutral label.
    const shared=id==='2857f06d-75c7-47b7-b695-2bea464eb088' ||
      (parts.length>=3 && /^ו[\p{L}]/u.test(parts[1]) && publishedFirstNames.has(parts[1].slice(1))) ||
      /\s(?:ו|&)\s/.test(name)
    const firstName=parts[0]
    if (registered.has(id) && !shared && (!publishedFirstNames.has(firstName) || parts.length<2)) throw Error()
    return {id,shared,firstName,publicAllowed:true}
  })
  stage='render'
  const input=readFileSync(process.argv[2] || 'index.html','utf8')
  const output=render(input,{month:target,members:publicMembers,events,total:events.length,complete:true,rosterComplete:true,confirmedEmpty:events.length===0},{today,target})
  writeFileSync(process.argv[3] || 'candidate.html',output,{mode:0o600})
  console.log('CHECK complete '+target+' '+events.length+' '+events.reduce((n,e)=>n+e.count,0))
} catch {
  console.log('Connection check stopped at: '+stage)
  process.exitCode=1
} finally {
  await browser?.close().catch(()=>{})
}
