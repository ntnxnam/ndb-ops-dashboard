import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../state/auth'

export function ProfilePage() {
  const { token } = useAuth()
  const [baseUrl, setBaseUrl] = useState('')
  const [apiToken, setApiToken] = useState('')
  const [hasToken, setHasToken] = useState(false)
  const api = useMemo(() => (import.meta.env.VITE_API_URL || 'http://localhost:4000'), [])

  useEffect(() => {
    ;(async () => {
      const res = await fetch(`${api}/profile`, { headers: { Authorization: `Bearer ${token}` } })
      const data = await res.json()
      setBaseUrl(data.jiraBaseUrl || '')
      setHasToken(Boolean(data.hasToken))
    })()
  }, [api, token])

  async function save() {
    const res = await fetch(`${api}/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ jiraBaseUrl: baseUrl, jiraApiToken: apiToken || undefined }),
    })
    if (res.ok) {
      const d = await res.json()
      setHasToken(Boolean(d.hasToken))
      setApiToken('')
      alert('Saved')
    }
  }

  return (
    <div style={{ padding: 24 }}>
      <h2>Profile</h2>
      <div>
        <label>JIRA Base URL&nbsp;</label>
        <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://your-domain.atlassian.net" />
      </div>
      <div>
        <label>JIRA API Token&nbsp;</label>
        <input value={apiToken} onChange={(e) => setApiToken(e.target.value)} placeholder={hasToken ? 'Token stored (enter to replace)' : 'Enter token'} />
      </div>
      <button onClick={save}>Save</button>
    </div>
  )
}

