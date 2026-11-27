import { useRef, useState } from 'react'
import { api } from '../api'
import { useApp } from '../App'
import { useLoad, Loading, Err, Modal } from '../components/ui'
import { money } from '../lib/util'

const UNITS = ['pcs', 'meter', 'kg', 'set', 'roll', 'box', 'liter', 'pair', 'lot']

export default function Items() {
  const { lk, lvl, refresh } = useApp()
  const canEdit = lvl('store') >= 3
  const { data, err } = useLoad(() => api.listItems())
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [edit, setEdit] = useState(null)
  if (err) return <Err msg={err} />
  if (!data) return <Loading />

  const ql = q.toLowerCase()
  const rows = data.filter((i) => (!cat || String(i.category_id) === cat) &&
    (!ql || [i.item_code, i.name, i.brand, i.model, i.rack].some((x) => x && x.toLowerCase().includes(ql))))

  return (
    <>
      <div className="phead">
        <h1>Items <span className="muted">({rows.length})</span></h1>
        {canEdit && <button className="primary" onClick={() => setEdit({})}>+ New Item</button>}
      </div>
      <div className="filters">
        <input className="search" placeholder="Search: name, code, brand, model, rack…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">Har category</option>
          {lk.itemCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {!canEdit && <span className="muted small">View only (add/edit requires Store Manager or Admin)</span>}
      </div>
      {rows.length === 0 && <p className="muted pad">No items yet{canEdit ? ' — start with "+ New Item"' : ''}</p>}
      <div className="igrid">
        {rows.map((i) => (
          <div key={i.id} className="icard" onClick={() => setEdit(i)}>
            <div className="ph" style={i.photo_url ? { backgroundImage: `url("${i.photo_url}")` } : {}}>{!i.photo_url && 'No photo'}</div>
            <div className="ib">
              <b>{i.name}</b>
              <span className="muted small">{i.item_code} · {lk.itemCats.find((c) => c.id === i.category_id)?.name || '—'}</span>
              <span className="small">{[i.brand, i.model].filter(Boolean).join(' · ') || ' '}</span>
              <span className="small">Unit: {i.unit} · Min: {Number(i.min_level || 0)} {i.rack ? `· Rack ${i.rack}` : ''}</span>
              {!i.active && <span className="badge">Inactive</span>}
            </div>
          </div>
        ))}
      </div>
      {edit && <ItemForm item={edit} canEdit={canEdit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); refresh() }} />}
    </>
  )
}

function ItemForm({ item, canEdit, onClose, onSaved }) {
  const { lk } = useApp()
  const [f, setF] = useState({
    name: '', category_id: '', unit: 'pcs', brand: '', model: '', description: '', hs_code: '', min_level: 0, rack: '',
    serial_tracking: false, purchase_rate: '', sale_rate: '', active: true, photos: [], photo_url: '', ...item,
  })
  const photos = f.photos?.length ? f.photos : f.photo_url ? [f.photo_url] : []
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [up, setUp] = useState(false)
  const fileRef = useRef()
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })

  const addPhotos = async (files) => {
    setErr(''); setUp(true)
    try {
      const urls = []
      for (const file of [...files].slice(0, 6)) {
        if (!file.type.startsWith('image/')) continue
        if (file.size > 5 * 1024 * 1024) { setErr('Photo must be smaller than 5 MB'); continue }
        urls.push(await api.uploadPhoto(file))
      }
      const all = [...photos, ...urls]
      setF({ ...f, photos: all, photo_url: f.photo_url || all[0] || '' })
    } catch (e) { setErr(e.message) }
    setUp(false)
  }
  const removePhoto = (u) => {
    const all = photos.filter((x) => x !== u)
    setF({ ...f, photos: all, photo_url: f.photo_url === u ? all[0] || '' : f.photo_url })
  }

  const save = async (e) => {
    e.preventDefault()
    setBusy(true); setErr('')
    try {
      await api.saveItem({
        ...(item.id ? { id: item.id } : {}),
        name: f.name.trim(), category_id: f.category_id ? Number(f.category_id) : null, unit: f.unit,
        brand: f.brand || null, model: f.model || null, description: f.description || null, hs_code: f.hs_code || null,
        min_level: Number(f.min_level || 0), rack: f.rack || null, serial_tracking: !!f.serial_tracking,
        purchase_rate: f.purchase_rate === '' || f.purchase_rate === null ? null : Number(f.purchase_rate),
        sale_rate: f.sale_rate === '' || f.sale_rate === null ? null : Number(f.sale_rate),
        active: !!f.active, photos, photo_url: f.photo_url || photos[0] || null,
      })
      onSaved()
    } catch (x) { setErr(x.message); setBusy(false) }
  }

  return (
    <Modal title={item.id ? `${item.item_code} — ${item.name}` : 'New Item'} onClose={onClose} wide>
      <form onSubmit={save} className="form">
        <fieldset disabled={!canEdit}>
          <legend>Photos</legend>
          <div className="phrow">
            {photos.map((u) => (
              <div key={u} className={'th' + (u === f.photo_url ? ' main' : '')} style={{ backgroundImage: `url("${u}")` }}
                title="Click to set as main photo" onClick={() => setF({ ...f, photo_url: u })}>
                {canEdit && <button type="button" onClick={(e) => { e.stopPropagation(); removePhoto(u) }}>Remove</button>}
              </div>
            ))}
            {canEdit && (
              <div className="upl" onClick={() => fileRef.current.click()}
                onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); addPhotos(e.dataTransfer.files) }}>
                {up ? 'Uploading…' : 'Add photos (click or drag) — camera on mobile'}
                <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => addPhotos(e.target.files)} />
              </div>
            )}
          </div>
        </fieldset>
        <fieldset disabled={!canEdit}>
          <legend>Details</legend>
          <label>Name *<input value={f.name} onChange={set('name')} required placeholder="e.g. Geared motor 1.5 kW" /></label>
          <div className="grid4">
            <label>Category<select value={f.category_id || ''} onChange={set('category_id')}><option value="">—</option>{lk.itemCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <label>Unit<select value={f.unit} onChange={set('unit')}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></label>
            <label>Brand<input value={f.brand || ''} onChange={set('brand')} /></label>
            <label>Model<input value={f.model || ''} onChange={set('model')} /></label>
          </div>
          <div className="grid4">
            <label>Min stock level<input type="number" min="0" step="any" value={f.min_level} onChange={set('min_level')} /></label>
            <label>Rack / Location<input value={f.rack || ''} onChange={set('rack')} /></label>
            <label>HS code (import)<input value={f.hs_code || ''} onChange={set('hs_code')} /></label>
            <label className="chk" style={{ alignSelf: 'end' }}><input type="checkbox" checked={!!f.serial_tracking} onChange={set('serial_tracking')} /> Serial no. track</label>
          </div>
          <div className="grid4">
            <label>Purchase rate (Rs)<input type="number" min="0" step="any" value={f.purchase_rate ?? ''} onChange={set('purchase_rate')} /></label>
            <label>Sale rate (Rs)<input type="number" min="0" step="any" value={f.sale_rate ?? ''} onChange={set('sale_rate')} /></label>
            <label className="chk" style={{ alignSelf: 'end' }}><input type="checkbox" checked={!!f.active} onChange={set('active')} /> Active</label>
          </div>
          <label>Description<textarea rows="2" value={f.description || ''} onChange={set('description')} /></label>
          {item.id && (f.purchase_rate || f.sale_rate) ? <p className="muted small">Margin: {f.purchase_rate && f.sale_rate ? `${money(f.sale_rate - f.purchase_rate)} (${Math.round(((f.sale_rate - f.purchase_rate) * 100) / f.purchase_rate)}%)` : '—'}</p> : null}
        </fieldset>
        <Err msg={err} />
        <div className="actions">
          <button type="button" className="ghost" onClick={onClose}>{canEdit ? 'Cancel' : 'Close'}</button>
          {canEdit && <button className="primary" disabled={busy || up}>{busy ? 'Save…' : 'Save'}</button>}
        </div>
      </form>
    </Modal>
  )
}
