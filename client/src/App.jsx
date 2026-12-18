import { useEffect, useState } from 'react'
import { Activity, ArrowUpRight, FlaskConical, RefreshCw } from 'lucide-react'
import { Link, Navigate, Route, Routes } from 'react-router-dom'
import { ProtectedRoute } from './auth/ProtectedRoute.jsx'
import { useAuth } from './auth/AuthProvider.jsx'
import { AccountPage, LoginPage, RegisterPage } from './pages/AuthPages.jsx'
import { NewStudentComplaintPage, StudentComplaintDetailPage, StudentComplaintListPage, StudentDashboardPage } from './pages/StudentComplaintPages.jsx'
import { AdminComplaintDetailPage, AdminComplaintQueuePage, AdminDashboardPage, AdminTechniciansPage, AdminUsersPage } from './pages/AdminPages.jsx'
import { TechnicianAssignedWorkPage, TechnicianComplaintPage, TechnicianDashboardPage } from './pages/TechnicianPages.jsx'

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api/v1'

function LandingPage() {
  const [health, setHealth] = useState({ api: 'checking', database: 'unknown' })
  const { user, status } = useAuth()

  async function checkHealth() {
    setHealth({ api: 'checking', database: 'unknown' })
    try {
      const response = await fetch(`${apiBaseUrl}/health`)
      if (!response.ok) throw new Error(`API returned ${response.status}`)
      const result = await response.json()
      setHealth({ api: 'online', database: result.database?.status || 'unknown' })
    } catch {
      setHealth({ api: 'offline', database: 'unknown' })
    }
  }

  useEffect(() => { checkHealth() }, [])

  return (
    <main className="min-h-screen px-5 py-10 sm:px-8">
      <div className="mx-auto max-w-5xl">
        <header className="flex items-center justify-between">
          <a className="brand" href="/" aria-label="LabFix home">
            <span className="brand-mark"><FlaskConical size={21} /></span>
            <span>Lab<span className="brand-accent">Fix</span></span>
          </a>
          <div className="flex items-center gap-4">
            {status === 'authenticated'
              ? <><Link to={user.role === 'student' ? '/student' : user.role === 'admin' ? '/admin' : user.role === 'technician' ? '/technician' : '/account'}>{user.role === 'student' ? 'My complaints' : user.role === 'admin' ? 'Admin dashboard' : user.role === 'technician' ? 'Assigned work' : 'My account'}</Link><Link to="/account">My account</Link></>
              : <><Link to="/login">Sign in</Link><Link to="/register">Create student account</Link></>}
            <span className="stage-label">FOUNDATION</span>
          </div>
        </header>

        <section className="hero-card mt-12 rounded-3xl p-8 sm:p-12">
          <div className="eyebrow"><span className="eyebrow-dot" /> YOUR LAB, IN GOOD HANDS</div>
          <h1 className="mt-5 max-w-2xl text-4xl font-semibold tracking-tight sm:text-6xl">
            A clearer way to care for your lab.
          </h1>
          <p className="mt-5 max-w-xl text-base leading-7 text-slate-600 sm:text-lg">
            LabFix is getting its foundations in place. The application is ready to grow, one thoughtful step at a time.
          </p>
          <a className="primary-link mt-8 inline-flex items-center gap-2" href="#system-status">
            Check system status <ArrowUpRight size={17} />
          </a>
          <div className="hero-decoration" aria-hidden="true"><Activity size={160} strokeWidth={0.7} /></div>
        </section>

        <section id="system-status" className="mt-8 grid gap-5 sm:grid-cols-[1fr_1fr]">
          <article className="info-card rounded-2xl p-6">
            <div className="card-icon"><FlaskConical size={20} /></div>
            <h2 className="mt-5 text-lg font-semibold">A solid foundation</h2>
            <p className="mt-2 leading-6 text-slate-600">The LabFix workspace is up and running. More useful tools are on the way.</p>
          </article>
          <article className="info-card rounded-2xl p-6">
            <div className={`status-icon ${health.api}`}><Activity size={20} /></div>
            <div className="mt-5 flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">System status</h2>
              <button className="refresh-button" type="button" onClick={checkHealth} aria-label="Refresh backend status">
                <RefreshCw size={16} />
              </button>
            </div>
            <p className="mt-2 leading-6 text-slate-600" role="status" aria-live="polite">
              API: {health.api === 'online' ? 'Online' : health.api === 'offline' ? 'Unavailable' : 'Checking'}
              {' · '}Database: {health.database === 'unknown' ? 'Unknown' : health.database}
            </p>
          </article>
        </section>

        <footer className="mt-10 flex flex-col gap-2 border-t border-slate-200 pt-5 text-sm text-slate-500 sm:flex-row sm:justify-between">
          <span>LabFix <span aria-hidden="true">·</span> Built for better care</span>
          <span>Stage 1 <span aria-hidden="true">·</span> Project foundation</span>
        </footer>
      </div>
    </main>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/account" element={<ProtectedRoute><AccountPage /></ProtectedRoute>} />
      <Route path="/student" element={<ProtectedRoute roles={['student']}><StudentDashboardPage /></ProtectedRoute>} />
      <Route path="/student/complaints" element={<ProtectedRoute roles={['student']}><StudentComplaintListPage /></ProtectedRoute>} />
      <Route path="/student/complaints/new" element={<ProtectedRoute roles={['student']}><NewStudentComplaintPage /></ProtectedRoute>} />
      <Route path="/student/complaints/:id" element={<ProtectedRoute roles={['student']}><StudentComplaintDetailPage /></ProtectedRoute>} />
      <Route path="/admin" element={<ProtectedRoute roles={['admin']}><AdminDashboardPage /></ProtectedRoute>} />
      <Route path="/admin/complaints" element={<ProtectedRoute roles={['admin']}><AdminComplaintQueuePage /></ProtectedRoute>} />
      <Route path="/admin/complaints/:id" element={<ProtectedRoute roles={['admin']}><AdminComplaintDetailPage /></ProtectedRoute>} />
      <Route path="/admin/users" element={<ProtectedRoute roles={['admin']}><AdminUsersPage /></ProtectedRoute>} />
      <Route path="/admin/technicians" element={<ProtectedRoute roles={['admin']}><AdminTechniciansPage /></ProtectedRoute>} />
      <Route path="/technician" element={<ProtectedRoute roles={['technician']}><TechnicianAssignedWorkPage /></ProtectedRoute>} />
      <Route path="/technician/dashboard" element={<ProtectedRoute roles={['technician']}><TechnicianDashboardPage /></ProtectedRoute>} />
      <Route path="/technician/complaints/:id" element={<ProtectedRoute roles={['technician']}><TechnicianComplaintPage /></ProtectedRoute>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
