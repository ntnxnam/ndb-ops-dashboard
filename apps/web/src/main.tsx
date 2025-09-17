import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider, Navigate } from 'react-router-dom'
import './index.css'
import App from './App.tsx'
import { DashboardConfigPage } from './routes/DashboardConfigPage.tsx'
import { LoginPage } from './routes/LoginPage.tsx'
import { ProfilePage } from './routes/ProfilePage.tsx'
import { ProvideAuth, useAuth } from './state/auth.tsx'

function Protected({ children }: { children: React.ReactNode }) {
  const { token } = useAuth()
  if (!token) return <Navigate to="/login" replace />
  return <>{children}</>
}

const router = createBrowserRouter([
  { path: '/', element: <Navigate to="/config" replace /> },
  { path: '/login', element: <LoginPage /> },
  { path: '/profile', element: <Protected><ProfilePage /></Protected> },
  { path: '/config', element: <Protected><DashboardConfigPage /></Protected> },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ProvideAuth>
      <RouterProvider router={router} />
    </ProvideAuth>
  </StrictMode>,
)
