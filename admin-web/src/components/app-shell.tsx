import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom"
import {
  BarChart3,
  Database,
  ListChecks,
  LogOut,
  Moon,
  Plus,
  Sun,
  UserRound,
} from "lucide-react"
import { Brand } from "@/components/brand"
import { RoleBadge } from "@/components/status-badge"
import { Button } from "@/components/ui/button"
import { useTheme } from "@/components/theme-provider"
import { useAuth } from "@/lib/auth"
import { cn } from "@/lib/utils"

function navClass({ isActive }: { isActive: boolean }) {
  return cn(
    "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-all duration-200 ease-out",
    isActive
      ? "bg-sidebar-accent text-foreground"
      : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground"
  )
}

export function AppShell() {
  const { user, logout } = useAuth()
  const { theme, setTheme } = useTheme()
  const navigate = useNavigate()
  const location = useLocation()

  if (!user) return null
  const isAdmin = user.role === "admin"
  const tempSurveyId = user.role === "temp" ? user.surveyId : null

  const handleLogout = async () => {
    await logout()
    navigate("/login", { replace: true })
  }

  const isDark =
    theme === "dark" ||
    (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches)

  const toggleTheme = () => {
    setTheme(isDark ? "light" : "dark")
  }

  const displayName = isAdmin ? user.username : user.label || "临时查看者"

  const sidebar = (
    <>
      <div className="px-4 pt-5 pb-4">
        <Brand />
      </div>
      <nav className="flex flex-1 flex-col gap-1 px-3">
        {isAdmin ? (
          <>
            <NavLink to="/" end className={navClass}>
              <ListChecks className="size-4" />
              问卷列表
            </NavLink>
            <NavLink to="/surveys/new" className={navClass}>
              <Plus className="size-4" />
              新建问卷
            </NavLink>
            <NavLink to="/data" className={navClass}>
              <Database className="size-4" />
              数据管理
            </NavLink>
          </>
        ) : (
          <NavLink to={`/surveys/${tempSurveyId}/stats`} className={navClass}>
            <BarChart3 className="size-4" />
            问卷数据
          </NavLink>
        )}
      </nav>
      <div className="m-3 rounded-lg border border-sidebar-border/70 bg-card/50 p-3">
        <div className="flex items-center gap-2.5">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
            <UserRound className="size-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium">{displayName}</div>
            <div className="mt-0.5 flex items-center gap-1.5">
              <RoleBadge role={user.role} />
            </div>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="flex-1"
            onPress={toggleTheme}
            aria-label="切换明暗主题"
          >
            {isDark ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
            {isDark ? "浅色" : "深色"}
          </Button>
          <Button variant="ghost" size="sm" className="flex-1" onPress={() => void handleLogout()}>
            <LogOut className="size-3.5" />
            退出
          </Button>
        </div>
      </div>
    </>
  )

  return (
    <div className="relative flex min-h-svh">
      <div className="pointer-events-none absolute inset-x-0 top-0 -z-0 h-64 overflow-hidden opacity-50">
        <div className="fd-grid-bg absolute inset-0" />
      </div>

      <aside className="sticky top-0 z-20 hidden h-svh w-64 shrink-0 flex-col border-r border-border/60 bg-sidebar/85 backdrop-blur-md lg:flex">
        {sidebar}
      </aside>

      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 border-b border-border/60 bg-background/85 backdrop-blur-md lg:hidden">
          <div className="flex items-center justify-between px-4 py-3">
            <Brand compact />
            <div className="flex items-center gap-1">
              {isAdmin ? (
                <>
                  <Button
                    variant={location.pathname === "/" ? "secondary" : "ghost"}
                    size="icon-sm"
                    onPress={() => navigate("/")}
                    aria-label="问卷列表"
                  >
                    <ListChecks className="size-4" />
                  </Button>
                  <Button
                    variant={location.pathname === "/surveys/new" ? "secondary" : "ghost"}
                    size="icon-sm"
                    onPress={() => navigate("/surveys/new")}
                    aria-label="新建问卷"
                  >
                    <Plus className="size-4" />
                  </Button>
                  <Button
                    variant={location.pathname === "/data" ? "secondary" : "ghost"}
                    size="icon-sm"
                    onPress={() => navigate("/data")}
                    aria-label="数据管理"
                  >
                    <Database className="size-4" />
                  </Button>
                </>
              ) : (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onPress={() => navigate(`/surveys/${tempSurveyId}/stats`)}
                  aria-label="问卷数据"
                >
                  <BarChart3 className="size-4" />
                </Button>
              )}
              <Button variant="ghost" size="icon-sm" onPress={toggleTheme} aria-label="切换主题">
                {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
              </Button>
              <Button variant="ghost" size="icon-sm" onPress={() => void handleLogout()} aria-label="退出登录">
                <LogOut className="size-4" />
              </Button>
            </div>
          </div>
        </header>

        <main className="flex-1">
          <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
