export const PRIORITIES = [
  { v: 'hot', label: 'Hot', pts: 30 },
  { v: 'high', label: 'High', pts: 20 },
  { v: 'normal', label: 'Normal', pts: 10 },
  { v: 'low', label: 'Low', pts: 0 },
]

export const ACTIVITY_TYPES = [
  { v: 'call', label: 'Call' },
  { v: 'whatsapp', label: 'WhatsApp' },
  { v: 'email', label: 'Email' },
  { v: 'meeting', label: 'Meeting' },
  { v: 'site_visit', label: 'Site Visit' },
  { v: 'quotation', label: 'Quotation' },
  { v: 'note', label: 'Note' },
  { v: 'followup', label: 'Follow-up' },
  { v: 'stage_change', label: 'Stage' },
]
export const actLabel = (t) => ACTIVITY_TYPES.find((a) => a.v === t)?.label || t

export const normPhone = (p) => (p || '').replace(/\D/g, '').slice(-10)
export const waLink = (p) => {
  const n = normPhone(p)
  return n.length === 10 ? `https://wa.me/92${n}` : null
}
export const telLink = (p) => (p ? `tel:${p.replace(/[^\d+]/g, '')}` : null)

export const money = (v) => {
  const n = Number(v || 0)
  if (n >= 10000000) return 'Rs ' + (n / 10000000).toFixed(n % 10000000 ? 2 : 0) + ' Cr'
  if (n >= 100000) return 'Rs ' + (n / 100000).toFixed(n % 100000 ? 1 : 0) + ' Lac'
  return 'Rs ' + n.toLocaleString('en-PK')
}

export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—')
export const fmtDT = (d) =>
  d ? new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'

export const daysSince = (d) => (d ? Math.floor((Date.now() - new Date(d).getTime()) / 86400000) : 999)

export const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d }
export const endOfToday = () => { const d = new Date(); d.setHours(23, 59, 59, 999); return d }

export const toLocalInput = (d) => {
  if (!d) return ''
  const x = new Date(d)
  const pad = (n) => String(n).padStart(2, '0')
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`
}
export const tomorrowAt11 = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(11, 0, 0, 0); return d }

const STRONG_SOURCES = ['Referral', 'Existing Client', 'Tender']

// Lead score 0–100: stage + priority + value + recent contact + source
export function leadScore(lead, stage, sourceName) {
  if (!lead || lead.status === 'lost') return 0
  if (lead.status === 'won') return 100
  let s = Math.round((stage?.probability || 0) * 0.35)
  s += PRIORITIES.find((p) => p.v === lead.priority)?.pts ?? 10
  const v = Number(lead.est_value || 0)
  s += v >= 1000000 ? 15 : v >= 300000 ? 10 : v > 0 ? 5 : 0
  const ds = daysSince(lead.updated_at)
  s += ds <= 3 ? 15 : ds <= 7 ? 8 : 0
  if (STRONG_SOURCES.includes(sourceName)) s += 5
  return Math.max(0, Math.min(99, s))
}
export const scoreLabel = (s) => (s >= 70 ? 'hot' : s >= 40 ? 'warm' : 'cold')

export const isUntouched = (lead) => lead.status === 'open' && daysSince(lead.updated_at) >= 7

// ---- quotations ----
export const rs = (v) => 'Rs ' + Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
export const today = () => new Date().toISOString().slice(0, 10)
export const QSTATUS = {
  draft: ['Draft', 'gray'], pending_approval: ['Awaiting approval', 'amber'], approved: ['Approved', 'blue'], sent: ['Sent', 'blue'],
  accepted: ['Accepted', 'green'], rejected: ['Rejected', 'red'], expired: ['Expired', 'amber'], revised: ['Revised', 'gray'],
}
// "sent" past its validity shows as expired
export const quoteState = (q) => (q.status === 'sent' && q.valid_until && q.valid_until < today() ? 'expired' : q.status)
export const quoteLabel = (q) => q.quote_no + (q.revision ? ' Rev ' + q.revision : '')
export function calcQuote(lines, discount, tax) {
  const sub = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0)
  const disc = Math.round(sub * (Number(discount) || 0)) / 100
  const t = Math.round((sub - disc) * (Number(tax) || 0)) / 100
  return { subtotal: sub, discount_amount: disc, tax_amount: t, total: sub - disc + t }
}
// Pakistani style: thousand, lakh, crore
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
const two = (n) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : ''))
const three = (n) => (n >= 100 ? ONES[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + two(n % 100) : '') : two(n))
export function amountInWords(v) {
  let n = Math.floor(Math.abs(Number(v) || 0))
  const paisa = Math.round((Math.abs(Number(v) || 0) - n) * 100)
  if (n === 0 && !paisa) return 'Rupees Zero Only'
  const parts = []
  const cr = Math.floor(n / 10000000); n %= 10000000
  const lac = Math.floor(n / 100000); n %= 100000
  const th = Math.floor(n / 1000); n %= 1000
  if (cr) parts.push((cr >= 100 ? three(cr) : two(cr)) + ' Crore')
  if (lac) parts.push(two(lac) + ' Lakh')
  if (th) parts.push(two(th) + ' Thousand')
  if (n) parts.push(three(n))
  return 'Rupees ' + parts.join(' ') + (paisa ? ' and ' + two(paisa) + ' Paisa' : '') + ' Only'
}
