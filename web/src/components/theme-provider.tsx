import * as React from "react"

export type Theme = "dark" | "light" | "system"

const STORAGE_KEY = "ar_theme"
const DARK_QUERY = "(prefers-color-scheme: dark)"

const ThemeContext = React.createContext<
  { theme: Theme; isDark: boolean; setTheme: (t: Theme) => void } | undefined
>(undefined)

function stored(): Theme {
  const value = localStorage.getItem(STORAGE_KEY)
  return value === "light" || value === "system" ? value : "dark"
}

/** Dark until the person picks light, or the device's setting. */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = React.useState<Theme>(stored)
  const [systemDark, setSystemDark] = React.useState(
    () => window.matchMedia(DARK_QUERY).matches
  )

  React.useEffect(() => {
    const query = window.matchMedia(DARK_QUERY)
    const onChange = () => setSystemDark(query.matches)
    query.addEventListener("change", onChange)
    return () => query.removeEventListener("change", onChange)
  }, [])

  const isDark = theme === "dark" || (theme === "system" && systemDark)

  React.useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark)
  }, [isDark])

  const setTheme = React.useCallback((next: Theme) => {
    if (next === "dark") localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, next)
    setThemeState(next)
  }, [])

  const value = React.useMemo(
    () => ({ theme, isDark, setTheme }),
    [theme, isDark, setTheme]
  )
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const context = React.useContext(ThemeContext)
  if (!context) throw new Error("useTheme needs a ThemeProvider above it.")
  return context
}
