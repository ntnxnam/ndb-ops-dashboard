import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../state/auth'

type BaseFilter = { type: 'ID' | 'NAME'; value: string }
type Kpi = { id: string; label: string; filterType: 'ID' | 'NAME' | null; filterValue: string | null; kpiType: 'COUNT' | 'TREND'; position: number }

export function DashboardConfigPage() {
  const { token } = useAuth()
  const [loading, setLoading] = useState(true)
  const [baseFilter, setBaseFilter] = useState<BaseFilter | null>(null)
  const [customFields, setCustomFields] = useState<string[]>([])
  const [kpis, setKpis] = useState<Kpi[]>([])
  const [newField, setNewField] = useState('')
  const [newKpi, setNewKpi] = useState<{ label: string; kpiType: 'COUNT' | 'TREND'; filterType: '' | 'ID' | 'NAME'; filterValue: string }>({ label: '', kpiType: 'COUNT', filterType: '', filterValue: '' })
  const api = useMemo(() => (import.meta.env.VITE_API_URL || 'http://localhost:4000'), [])

  useEffect(() => {
    ;(async () => {
      setLoading(true)
      const res = await fetch(`${api}/config`, { headers: { Authorization: `Bearer ${token}` } })
      const data = await res.json()
      if (data) {
        setBaseFilter(data.baseFilterType && data.baseFilterValue ? { type: data.baseFilterType, value: data.baseFilterValue } : null)
        setCustomFields((data.customFields || []).map((c: any) => c.name))
        setKpis(data.kpis || [])
      }
      setLoading(false)
    })()
  }, [api, token])

  async function saveSection1() {
    await fetch(`${api}/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ baseFilter, customFields }),
    })
  }

  async function addKpi() {
    const filter = newKpi.filterType ? { type: newKpi.filterType, value: newKpi.filterValue } : null
    const res = await fetch(`${api}/config/kpis`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ label: newKpi.label, filter, kpiType: newKpi.kpiType }),
    })
    if (res.ok) {
      const created = await res.json()
      setKpis((prev) => [...prev, created])
      setNewKpi({ label: '', kpiType: 'COUNT', filterType: '', filterValue: '' })
    }
  }

  async function deleteKpi(id: string) {
    const res = await fetch(`${api}/config/kpis/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })
    if (res.ok) setKpis((prev) => prev.filter((k) => k.id !== id))
  }

  function addCustomField() {
    const name = newField.trim()
    if (!name) return
    setCustomFields((prev) => [...prev, name])
    setNewField('')
  }

  function removeField(index: number) {
    setCustomFields((prev) => prev.filter((_, i) => i !== index))
  }

  function moveField(index: number, dir: -1 | 1) {
    setCustomFields((prev) => {
      const next = [...prev]
      const target = index + dir
      if (target < 0 || target >= next.length) return prev
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  }

  if (loading) return <div>Loading...</div>

  return (
    <div style={{ padding: 24, display: 'grid', gap: 24 }}>
      <h2>Dashboard Configuration</h2>
      <section style={{ display: 'grid', gap: 12 }}>
        <h3>Section 1</h3>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <label>Base Filter:&nbsp;</label>
          <select value={baseFilter?.type || ''} onChange={(e) => setBaseFilter(e.target.value ? { type: e.target.value as any, value: baseFilter?.value || '' } : null)}>
            <option value="">None</option>
            <option value="ID">Filter ID</option>
            <option value="NAME">Filter Name</option>
          </select>
          <input placeholder="Filter value" value={baseFilter?.value || ''} onChange={(e) => setBaseFilter((prev) => (prev ? { ...prev, value: e.target.value } : { type: 'ID', value: e.target.value }))} />
          <button onClick={saveSection1}>Save</button>
        </div>
        <div style={{ display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h4>Custom Fields</h4>
            <div style={{ display: 'flex', gap: 8 }}>
              <input placeholder="Field name" value={newField} onChange={(e) => setNewField(e.target.value)} />
              <button onClick={addCustomField}>Add</button>
            </div>
          </div>
          <ol>
            {customFields.map((name, idx) => (
              <li key={`${name}-${idx}`} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span style={{ minWidth: 200 }}>{name}</span>
                <button onClick={() => moveField(idx, -1)}>Up</button>
                <button onClick={() => moveField(idx, 1)}>Down</button>
                <button onClick={() => removeField(idx)}>Remove</button>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section style={{ display: 'grid', gap: 12 }}>
        <h3>Section 2</h3>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input placeholder="KPI label" value={newKpi.label} onChange={(e) => setNewKpi({ ...newKpi, label: e.target.value })} />
          <select value={newKpi.kpiType} onChange={(e) => setNewKpi({ ...newKpi, kpiType: e.target.value as any })}>
            <option value="COUNT">Count</option>
            <option value="TREND">Trend</option>
          </select>
          <select value={newKpi.filterType} onChange={(e) => setNewKpi({ ...newKpi, filterType: e.target.value as any })}>
            <option value="">No KPI filter</option>
            <option value="ID">Filter ID</option>
            <option value="NAME">Filter Name</option>
          </select>
          <input placeholder="KPI filter value" value={newKpi.filterValue} onChange={(e) => setNewKpi({ ...newKpi, filterValue: e.target.value })} disabled={!newKpi.filterType} />
          <button onClick={addKpi} disabled={!newKpi.label}>Add KPI</button>
        </div>
        <ul>
          {kpis.map((k) => (
            <li key={k.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <strong style={{ minWidth: 160 }}>{k.label}</strong>
              <span>{k.kpiType}</span>
              <span>— {k.filterType ? `${k.filterType}:${k.filterValue}` : 'no filter'}</span>
              <button onClick={() => deleteKpi(k.id)}>Delete</button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

