const months = 'ינואר פברואר מרץ אפריל מאי יוני יולי אוגוסט ספטמבר אוקטובר נובמבר דצמבר'.split(' ')
const days = 'ראשון שני שלישי רביעי חמישי שישי שבת'.split(' ')
const calendar = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Jerusalem'})
const iso = d => d.toISOString().slice(0,10)
function requireValid(value) {
  if (!value) throw new Error('Incomplete or inconsistent monthly data')
}
export function plan(now = new Date()) {
  const today = calendar.format(now)
  const [y,m] = today.split('-').map(Number)
  const due = new Date(Date.UTC(y,m-1,25))
  while ([5,6].includes(due.getUTCDay())) due.setUTCDate(due.getUTCDate()+1)
  return {today, due: today === iso(due), target:iso(new Date(Date.UTC(y,m,1))).slice(0,7)}
}
function safe(s) {
  requireValid(typeof s === 'string' && s.trim() && s.length <= 120 && !/[\p{Cc}\p{Cf}]/u.test(s))
  return s.trim().replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
}
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/

// Accept only confirmed month coverage and structured first names from an approved source.
// Never serialize the roster, participant IDs or raw source records.
export function render(html, snapshot, {target,today}) {
  const {month, members, events, total, complete, rosterComplete, confirmedEmpty} = snapshot
  requireValid(/^20\d\d-(0[1-9]|1[012])$/.test(target) && month === target &&
    complete === true && rosterComplete === true && members.length > 0 &&
    events.length === total && (total > 0 || confirmedEmpty === true))
  const roster = new Map()
  for (const member of members) {
    requireValid(uuid.test(member.id) && !roster.has(member.id))
    roster.set(member.id,member)
  }
  const seen = new Set()
  const rows = []
  for (const e of events) {
    const match = /^https:\/\/www\.bizmakebiz\.co\.il\/Groups\/([1-9]\d*)\/Events\/([1-9]\d*)\/$/.exec(e.url)
    requireValid(match && !seen.has(match[2]) && String(e.groupId) === match[1])
    seen.add(match[2])
    if (match[1] === '79') continue
    requireValid(e.date.startsWith(target+'-') && iso(new Date(e.date)) === e.date &&
      time.test(e.start) && time.test(e.end) && e.start < e.end &&
      typeof e.online === 'boolean' && e.popupRead === true && e.count > 0 &&
      e.ids.length === e.count && new Set(e.ids).size === e.count)
    const names = e.ids.map(id => {
      const person = roster.get(id)
      requireValid(person && person.publicAllowed === true)
      if (person.shared === true) return 'פרופיל משותף'
      requireValid(person.shared === false && /^[\p{L}\p{M}׳’'-]+$/u.test(person.firstName || '') && typeof person.firstName === 'string')
      return safe(person.firstName)
    })
    rows.push({date:e.date,start:e.start,card:`<article class="card">
<div class="group">${safe(e.group)}</div>
<div class="meta"><span>📍 ${e.online ? 'אונליין' : safe(e.city)}</span><span>🕒 <bdi>${e.start}–${e.end}</bdi></span></div>
<div class="who"><span class="who-label">מי הולך?</span><span class="names">${names.join(', ')}</span></div>
<a class="btn" href="${e.url}" target="_blank" rel="noopener noreferrer">להרשמה למפגש</a>
</article>`})
  }
  const sections = new Map()
  for (const row of rows.sort((a,b)=>(a.date+a.start).localeCompare(b.date+b.start))) {
    if (!sections.has(row.date)) sections.set(row.date,[])
    sections.get(row.date).push(row.card)
  }
  const [year,m] = target.split('-')
  const label = months[Number(m)-1]+' '+year
  const body = Array.from(sections, ([date,cards]) =>
    `<section class="day-section"><h2>${days[new Date(date).getUTCDay()]} &#183; ${Number(date.slice(-2))}.${Number(m)}</h2>\n${cards.join('\n')}\n</section>`
  ).join('\n') || '<section class="day-section"><h2>אין מפגשי אירוח החודש</h2></section>'
  const shell = /(<\/header>)[\s\S]*?(<footer class="footer">)/
  const stamp = /ההרשמות נבדקו ב־\d{1,2}\.\d{1,2}\.\d{4}/
  const titles = new RegExp('('+months.join('|')+') 20[0-9]{2}','g')
  const head = html.split('</header>')[0]
  requireValid(shell.test(html) && stamp.test(html) && head.match(titles)?.length === 2 &&
    /^20\d\d-\d\d-\d\d$/.test(today))
  const output = html.replace(head,()=>head.replace(titles,label))
    .replace(shell,(_,a,b)=>a+'\n'+body+'\n'+b)
  if (output === html) return html
  return output.replace(stamp,'ההרשמות נבדקו ב־'+today.split('-').reverse().join('.'))
}
