import { Moon, Sun } from 'lucide-react'
import { useTheme } from '../theme/useTheme'

export default function ThemeToggle() {
  const { theme, toggleTheme } = useTheme()
  const label = theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'

  return (
    <button type="button" className="btn border border-line bg-surface" onClick={toggleTheme} aria-label={label}>
      {theme === 'light' ? <Moon size={20} /> : <Sun size={20} />}
    </button>
  )
}
