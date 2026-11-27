// Gives every form field an accessible name (screen readers, voice input, autofill).
// Fields inside a <label>, or with aria-label / a linked label, are left alone.
// The name comes from: placeholder, title, the dropdown's first option, the table column + row, or the text just before it.
function nameFor(el) {
  if (el.type === 'hidden' || el.type === 'submit' || el.type === 'button') return null
  if (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.closest('label')) return null
  if (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)) return null
  let n = el.getAttribute('placeholder') || el.getAttribute('title') || ''
  if (!n && el.tagName === 'SELECT' && el.options[0]) n = el.options[0].text
  if (!n) {
    const td = el.closest('td,th')
    if (td) {
      const tr = td.parentElement, i = [...tr.children].indexOf(td)
      const th = td.closest('table')?.querySelector('thead tr')?.children[i]
      const first = tr.children[0] !== td ? tr.children[0] : null
      n = [th?.textContent, first?.textContent].map((x) => (x || '').trim()).filter(Boolean).join(' · ')
    }
  }
  if (!n) n = (el.previousElementSibling?.textContent || el.parentElement?.firstChild?.textContent || '').trim()
  n = n.replace(/\s+/g, ' ').slice(0, 80)
  return n || (el.type === 'checkbox' ? 'Select' : el.type === 'search' ? 'Search' : 'Field')
}
export function startAutoLabels() {
  let queued = false
  const run = () => {
    queued = false
    document.querySelectorAll('input, select, textarea').forEach((el) => { const n = nameFor(el); if (n) el.setAttribute('aria-label', n) })
  }
  const kick = () => { if (!queued) { queued = true; requestAnimationFrame(run) } }
  new MutationObserver(kick).observe(document.body, { childList: true, subtree: true })
  kick()
}
