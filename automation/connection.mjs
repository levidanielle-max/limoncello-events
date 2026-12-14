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
  const page = await browser.newPage({locale:'he-IL',timeZoneId:'Asia/Jerusalem',serviceWorkers:'block'})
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
  stage = 'participant control or empty list'
  await page.getByRole('button',{name:/מי מהקבוצה רשומ\/ה\s*\(\d+\)/}).first().waitFor()
  console.log('Participant control visible')
  stage='popup'
  await page.getByRole('button',{name:/מי מהקבוצה רשומ\/ה\s*\(\d+\)/}).first().click()
  await page.locator('[role=dialog]:visible a[href*="/Members/"], .modal:visible a[href*="/Members/"]').first().waitFor()
  console.log('CHECK popup visible')
} catch {
  console.log('Connection check stopped at: '+stage)
  process.exitCode=1
} finally {
  await browser?.close().catch(()=>{})
}
