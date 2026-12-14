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
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    return url.origin === origin ? route.continue() : route.abort()
  })
  await page.locator('input:is([type=email],[autocomplete=username],[name=email i]):visible').fill(email)
  await page.locator('input[type=password]:visible').fill(password)
  stage = 'authentication or extra verification'
  await login.click()
  await page.waitForURL(url=>url.origin===origin && !/^\/signin\/?$/i.test(url.pathname),{waitUntil:'domcontentloaded'})
  stage = 'events page'
  await visit('/Groups/79/Events/')
  stage = 'group tab'
  const tab = page.getByText(/לאן הולכים החברים\/ות/)
  await tab.click()
  console.log('Group tab accessible')
  stage = 'participant control or empty list'
  await page.getByRole('button',{name:/מי מהקבוצה רשומ\/ה\s*\(\d+\)/}).first().waitFor()
  console.log('Participant control visible')
} catch {
  console.log('Connection check stopped at: '+stage)
  process.exitCode=1
} finally {
  await browser?.close().catch(()=>{})
}
