import * as React from "react"
import { HashRouter, Navigate, Route, Routes } from "react-router-dom"
import { Loader2 } from "lucide-react"
import { AppShell } from "@/components/app-shell"
import { ToastProvider } from "@/components/toast"
import { ThemeProvider } from "@/components/theme-provider"
import { AuthProvider, useAuth } from "@/lib/auth"
import { DataManagerPage } from "@/pages/DataManagerPage"
import { LoginPage } from "@/pages/LoginPage"
import { SurveyEditorPage } from "@/pages/SurveyEditorPage"
import { SurveyStatsPage } from "@/pages/SurveyStatsPage"
import { SurveysPage } from "@/pages/SurveysPage"
import { TempAccountsPage } from "@/pages/TempAccountsPage"

function FullscreenLoader() {
  return (
    <div className="flex min-h-svh items-center justify-center">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        正在加载…
      </div>
    </div>
  )
}

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <FullscreenLoader />
  if (!user) return <Navigate to="/login" replace />
  return <>{children}</>
}

function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()
  if (!user) return <Navigate to="/login" replace />
  if (user.role !== "admin") {
    return <Navigate to={`/surveys/${user.surveyId}/stats`} replace />
  }
  return <>{children}</>
}

function HomeRedirect() {
  const { user } = useAuth()
  if (user?.role === "temp") {
    return <Navigate to={`/surveys/${user.surveyId}/stats`} replace />
  }
  return <SurveysPage />
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route index element={<HomeRedirect />} />
        <Route
          path="surveys/new"
          element={
            <RequireAdmin>
              <SurveyEditorPage />
            </RequireAdmin>
          }
        />
        <Route
          path="surveys/:id/edit"
          element={
            <RequireAdmin>
              <SurveyEditorPage />
            </RequireAdmin>
          }
        />
        <Route path="surveys/:id/stats" element={<SurveyStatsPage />} />
        <Route
          path="surveys/:id/access"
          element={
            <RequireAdmin>
              <TempAccountsPage />
            </RequireAdmin>
          }
        />
        <Route
          path="data"
          element={
            <RequireAdmin>
              <DataManagerPage />
            </RequireAdmin>
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function Root() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <HashRouter>
          <AuthProvider>
            <App />
          </AuthProvider>
        </HashRouter>
      </ToastProvider>
    </ThemeProvider>
  )
}
