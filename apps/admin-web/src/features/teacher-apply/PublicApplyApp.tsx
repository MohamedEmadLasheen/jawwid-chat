import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { I18nProvider } from '@/core/i18n/I18nProvider'
import { COPY } from './copy'
import { applyDocument, useApplyLang } from './lang'
import { ApplyPage } from './ApplyPage'
import { StatusPage } from './StatusPage'
import { JobsPage } from './JobsPage'
import { JobApplyPage } from './JobApplyPage'
import { SubjectApplyPage } from './SubjectApplyPage'
import './apply.css'

/** The public application pages are for people with no account: no sign-in, no session, no realtime, no calls. */
export function PublicApplyApp() {
  const lang = useApplyLang()
  useEffect(() => {
    applyDocument()
    document.title = COPY.docTitle
  }, [lang])
  useEffect(() => {
    const meta = document.createElement('meta')
    meta.name = 'robots'
    meta.content = 'noindex, nofollow'
    document.head.appendChild(meta)
    const title = document.title
    document.title = COPY.docTitle
    applyDocument()
    return () => {
      meta.remove()
      document.title = title
    }
  }, [])
  return (
    <I18nProvider initialLocale={lang}>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/apply" element={<ApplyPage />} />
          <Route path="/apply/jobs" element={<JobsPage />} />
          <Route path="/apply/jobs/:slug" element={<JobApplyPage />} />
          <Route path="/apply/subjects/:subject" element={<SubjectApplyPage />} />
          <Route path="/apply/subjects/:subject/:audience" element={<SubjectApplyPage />} />
          <Route path="/apply/status/:token" element={<StatusPage />} />
          <Route path="*" element={<Navigate to="/apply" replace />} />
        </Routes>
      </BrowserRouter>
    </I18nProvider>
  )
}
