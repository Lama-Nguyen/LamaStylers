import { useTheme } from '../hooks/useTheme.jsx'

// Nút đổi màu giao diện (v3.1.45): mặc định bản sáng trắng + xanh dương,
// bấm là đổi sang bản màu gốc (tối, tím/vàng) và ngược lại.
export default function ThemeToggle() {
  const { isLight, toggleTheme } = useTheme()
  return (
    <button
      type="button"
      className="btn-icon"
      onClick={toggleTheme}
      aria-pressed={!isLight}
      aria-label="Đổi màu giao diện"
      title={isLight ? 'Đang dùng bản sáng — bấm để đổi sang bản màu gốc (tối)' : 'Đang dùng bản màu gốc — bấm để đổi sang bản sáng (trắng + xanh dương)'}
      style={{ flexShrink: 0 }}
    >
      {isLight ? '🌙' : '☀️'}
    </button>
  )
}
