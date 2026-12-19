import * as React from "react"
import { api, setCsrfToken, type AuthMeta, type UserInfo } from "@/lib/api"

interface AuthContextValue {
  user: UserInfo | null
  meta: AuthMeta
  loading: boolean
  loginAdmin: (username: string, password: string) => Promise<void>
  loginTemp: (password: string) => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = React.createContext<AuthContextValue | undefined>(undefined)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<UserInfo | null>(null)
  const [meta, setMeta] = React.useState<AuthMeta>({ voteBaseUrl: "" })
  const [loading, setLoading] = React.useState(true)

  React.useEffect(() => {
    let cancelled = false
    api
      .me()
      .then((data) => {
        if (cancelled) return
        setCsrfToken(data.csrfToken)
        setUser(data.user)
        setMeta(data.meta)
      })
      .catch(() => {
        if (cancelled) return
        setUser(null)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    const onUnauthorized = () => {
      setCsrfToken("")
      setUser(null)
    }
    window.addEventListener("aletheia:unauthorized", onUnauthorized)
    return () => {
      cancelled = true
      window.removeEventListener("aletheia:unauthorized", onUnauthorized)
    }
  }, [])

  const loginAdmin = React.useCallback(async (username: string, password: string) => {
    const data = await api.login("admin", username, password)
    setCsrfToken(data.csrfToken)
    setUser(data.user)
    setMeta(data.meta)
  }, [])

  const loginTemp = React.useCallback(async (password: string) => {
    const data = await api.login("temp", "", password)
    setCsrfToken(data.csrfToken)
    setUser(data.user)
    setMeta(data.meta)
  }, [])

  const logout = React.useCallback(async () => {
    try {
      await api.logout()
    } catch {
      // ignore network errors on logout
    }
    setCsrfToken("")
    setUser(null)
  }, [])

  const value = React.useMemo(
    () => ({ user, meta, loading, loginAdmin, loginTemp, logout }),
    [user, meta, loading, loginAdmin, loginTemp, logout]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = React.useContext(AuthContext)
  if (!ctx) throw new Error("useAuth must be used within AuthProvider")
  return ctx
}
