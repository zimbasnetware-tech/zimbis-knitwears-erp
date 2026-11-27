import { useState } from 'react'
import { api } from '../api'
import { useLoad, Loading, Err } from '../components/ui'
import { useApp } from '../App'
import { Kpi, Tabs, useForm } from '../components/kit'
import { money, today, fmtDate } from '../lib/util'

const STAGES = ['Received', 'Knitting', 'Grey Inspection', 'Dyeing', 'Finishing', 'Final QC', 'Ready', 'Dispatched']
const STATUSES = { planned:['Planned','blue'], running:['Running','amber'], completed:['Completed','green'], hold:['On hold','red'] }
const Badge = ({s}) => <span className={'chip '+(STATUSES[s]?.[1]||'gray')}>{STATUSES[s]?.[0]||s}</span>

export default function Textile() {
  const { refresh } = useApp()
  const { data: jobs, err } = useLoad(() => api.listTextileJobs())
  const { data: batches } = useLoad(() => api.listDyeBatches())
  const { data: qc } = useLoad(() => api.listTextileQc())
  const [tab,setTab] = useState('Overview')
  const [show,setShow] = useState('')
  const [f,setF] = useState({ customer:'', customer_po:'', service_type:'Knitting + dyeing', fabric_type:'Single jersey', yarn_count:'30/1', gsm:'160', colour:'', quantity_kg:'', rate_per_kg:'', received_date:today(), due_date:'', notes:'' })
  const [b,setB] = useState({ job_id:'', batch_no:'', machine:'', recipe:'', shade:'', input_kg:'', start_date:today(), status:'planned' })
  const [q,setQ] = useState({ job_id:'', batch_id:'', inspection_date:today(), inspected_kg:'', passed_kg:'', rejected_kg:'', defect_notes:'', result:'pass' })
  if(err) return <Err msg={err}/>
  if(!jobs || !batches || !qc) return <Loading/>
  const active=jobs.filter(x=>!['Dispatched','Closed'].includes(x.stage))
  const kg=jobs.reduce((s,x)=>s+Number(x.quantity_kg||0),0)
  const running=batches.filter(x=>x.status==='running').length
  const save=async()=>{ await api.saveTextileJob({...f,quantity_kg:Number(f.quantity_kg),rate_per_kg:Number(f.rate_per_kg)}); setShow(''); refresh() }
  const saveB=async()=>{ await api.saveDyeBatch({...b,input_kg:Number(b.input_kg)}); setShow(''); refresh() }
  const changeStage=async(id,stage)=>{ await api.updateTextileJobStage(id,stage); refresh() }
  const saveQ=async()=>{ await api.saveTextileQc({...q,inspected_kg:Number(q.inspected_kg),passed_kg:Number(q.passed_kg),rejected_kg:Number(q.rejected_kg)}); setShow(''); refresh() }
  return <>
    <div className="phead"><div><h1>ZIMBIS · Textile Operations</h1><p className="sub">Knitted fabric manufacturing, dyeing and export-customer job work</p></div><div className="row"><button className="secondary" onClick={()=>setShow('batch')}>New dye batch</button><button className="primary" onClick={()=>setShow('job')}>New job card</button></div></div>
    <div className="kpis">
      <Kpi label="Active job cards" value={active.length} sub="Customer orders in process"/>
      <Kpi label="Ordered quantity" value={`${kg.toLocaleString()} kg`} sub="Across all job cards"/>
      <Kpi label="Dye batches running" value={running} sub="Live batch count"/>
      <Kpi label="QC inspections" value={qc.length} sub={`${qc.reduce((s,x)=>s+Number(x.rejected_kg||0),0).toLocaleString()} kg rejected`}/>
    </div>
    <Tabs list={['Overview','Job Cards','Dyeing Batches','Quality Control']} on={tab} set={setTab}/>
    {tab==='Overview' && <div className="grid2">
      <section className="card"><h2>Production workflow</h2><div className="steps">{STAGES.map((s,i)=><div className="step" key={s}><b>{String(i+1).padStart(2,'0')}</b><span>{s}</span></div>)}</div></section>
      <section className="card"><h2>Recent job cards</h2>{jobs.slice(0,6).map(j=><div className="listrow" key={j.id}><div><b>{j.job_no}</b><div className="muted small">{j.customer} · {j.fabric_type}</div></div><div className="right"><b>{Number(j.quantity_kg).toLocaleString()} kg</b><div className="muted small">{j.stage}</div></div></div>)}{!jobs.length&&<p className="muted">No job cards yet. Create the first customer job card.</p>}</section>
    </div>}
    {tab==='Job Cards' && <div className="card scrollx"><div className="row between"><h2>Customer job cards</h2><button className="primary small" onClick={()=>setShow('job')}>New job card</button></div><table className="tbl"><thead><tr><th>Job No.</th><th>Customer / Exporter</th><th>Fabric</th><th>Yarn</th><th>GSM</th><th>Colour</th><th className="num">Qty kg</th><th>Stage</th><th>Due date</th></tr></thead><tbody>{jobs.map(j=><tr key={j.id}><td className="mono">{j.job_no}</td><td>{j.customer}<div className="muted small">PO: {j.customer_po||'—'}</div></td><td>{j.fabric_type}</td><td>{j.yarn_count||'—'}</td><td>{j.gsm||'—'}</td><td>{j.colour||'—'}</td><td className="num mono">{Number(j.quantity_kg).toLocaleString()}</td><td><select value={j.stage} onChange={e=>changeStage(j.id,e.target.value)}>{STAGES.concat(['Closed']).map(st=><option key={st}>{st}</option>)}</select></td><td>{fmtDate(j.due_date)}</td></tr>)}{!jobs.length&&<tr><td colSpan="9" className="muted pad">No job cards recorded.</td></tr>}</tbody></table></div>}
    {tab==='Dyeing Batches' && <div className="card scrollx"><div className="row between"><h2>Dyeing batch register</h2><button className="primary small" onClick={()=>setShow('batch')}>New batch</button></div><table className="tbl"><thead><tr><th>Batch</th><th>Job card</th><th>Machine</th><th>Shade</th><th>Recipe</th><th className="num">Input kg</th><th>Start</th><th>Status</th></tr></thead><tbody>{batches.map(x=><tr key={x.id}><td className="mono">{x.batch_no}</td><td>{jobs.find(j=>String(j.id)===String(x.job_id))?.job_no||x.job_no||'—'}</td><td>{x.machine||'—'}</td><td>{x.shade||'—'}</td><td>{x.recipe||'—'}</td><td className="num">{Number(x.input_kg).toLocaleString()}</td><td>{fmtDate(x.start_date)}</td><td><Badge s={x.status}/></td></tr>)}{!batches.length&&<tr><td colSpan="8" className="muted pad">No dyeing batches yet.</td></tr>}</tbody></table></div>}
    {tab==='Quality Control' && <div className="card scrollx"><div className="row between"><h2>Fabric quality inspection</h2><button className="primary small" onClick={()=>setShow('qc')}>Record inspection</button></div><table className="tbl"><thead><tr><th>Date</th><th>Job</th><th>Batch</th><th className="num">Inspected kg</th><th className="num">Passed kg</th><th className="num">Rejected kg</th><th>Result</th><th>Defects / Notes</th></tr></thead><tbody>{qc.map(x=><tr key={x.id}><td>{fmtDate(x.inspection_date)}</td><td>{jobs.find(j=>String(j.id)===String(x.job_id))?.job_no||'—'}</td><td>{batches.find(j=>String(j.id)===String(x.batch_id))?.batch_no||'—'}</td><td className="num">{Number(x.inspected_kg).toLocaleString()}</td><td className="num">{Number(x.passed_kg).toLocaleString()}</td><td className="num">{Number(x.rejected_kg).toLocaleString()}</td><td><Badge s={x.result==='pass'?'completed':'hold'}/></td><td>{x.defect_notes||'—'}</td></tr>)}{!qc.length&&<tr><td colSpan="8" className="muted pad">No QC inspections recorded.</td></tr>}</tbody></table></div>}
    {show==='job'&&<div className="modalback"><div className="modal"><div className="row between"><h2>New textile job card</h2><button className="ghost" onClick={()=>setShow('')}>✕</button></div><div className="formgrid">
      {Object.entries({customer:'Customer / Export company',customer_po:'Customer PO / contract',service_type:'Service scope',fabric_type:'Fabric construction',yarn_count:'Yarn count',gsm:'Target GSM',colour:'Colour / shade',quantity_kg:'Order quantity (kg)',rate_per_kg:'Job-work rate per kg',received_date:'Received date',due_date:'Delivery due date',notes:'Technical notes'}).map(([k,l])=><label key={k}>{l}{k==='service_type'?<select value={f[k]} onChange={e=>setF({...f,[k]:e.target.value})}>{['Knitting only','Dyeing only','Knitting + dyeing','Dyeing + finishing','Processing only'].map(v=><option>{v}</option>)}</select>:<input type={['received_date','due_date'].includes(k)?'date':'text'} value={f[k]} onChange={e=>setF({...f,[k]:e.target.value})} placeholder={l} />}</label>)}
    </div><div className="row end"><button className="secondary" onClick={()=>setShow('')}>Cancel</button><button className="primary" disabled={!f.customer.trim()||!Number(f.quantity_kg)} onClick={save}>Save job card</button></div></div></div>}
    {show==='batch'&&<div className="modalback"><div className="modal"><div className="row between"><h2>New dyeing batch</h2><button className="ghost" onClick={()=>setShow('')}>✕</button></div><div className="formgrid">
      <label>Job card<select value={b.job_id} onChange={e=>setB({...b,job_id:e.target.value})}><option value="">Select job card</option>{jobs.map(j=><option value={j.id}>{j.job_no} · {j.customer}</option>)}</select></label>
      {Object.entries({batch_no:'Batch number',machine:'Dyeing machine',shade:'Shade / colour',recipe:'Recipe reference',input_kg:'Input quantity (kg)',start_date:'Start date'}).map(([k,l])=><label>{l}<input type={k==='start_date'?'date':'text'} value={b[k]} onChange={e=>setB({...b,[k]:e.target.value})}/></label>)}
      <label>Status<select value={b.status} onChange={e=>setB({...b,status:e.target.value})}>{Object.keys(STATUSES).map(s=><option value={s}>{STATUSES[s][0]}</option>)}</select></label>
    </div><div className="row end"><button className="secondary" onClick={()=>setShow('')}>Cancel</button><button className="primary" disabled={!b.batch_no.trim()||!b.input_kg} onClick={saveB}>Save batch</button></div></div></div>}
    {show==='qc'&&<div className="modalback"><div className="modal"><div className="row between"><h2>Quality inspection</h2><button className="ghost" onClick={()=>setShow('')}>✕</button></div><div className="formgrid">
      <label>Job card<select value={q.job_id} onChange={e=>setQ({...q,job_id:e.target.value})}><option value="">Select job</option>{jobs.map(j=><option value={j.id}>{j.job_no}</option>)}</select></label>
      <label>Dye batch<select value={q.batch_id} onChange={e=>setQ({...q,batch_id:e.target.value})}><option value="">Select batch</option>{batches.map(j=><option value={j.id}>{j.batch_no}</option>)}</select></label>
      {Object.entries({inspection_date:'Inspection date',inspected_kg:'Inspected kg',passed_kg:'Passed kg',rejected_kg:'Rejected kg',defect_notes:'Defects / remarks'}).map(([k,l])=><label>{l}<input type={k==='inspection_date'?'date':'text'} value={q[k]} onChange={e=>setQ({...q,[k]:e.target.value})}/></label>)}
      <label>Result<select value={q.result} onChange={e=>setQ({...q,result:e.target.value})}><option value="pass">Pass</option><option value="fail">Fail</option><option value="conditional">Conditional</option></select></label>
    </div><div className="row end"><button className="secondary" onClick={()=>setShow('')}>Cancel</button><button className="primary" disabled={!q.inspected_kg} onClick={saveQ}>Save inspection</button></div></div></div>}
  </>
}
