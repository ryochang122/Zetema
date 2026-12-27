import '@fontsource-variable/noto-sans-jp/wght.css'
import '@fontsource-variable/outfit/wght.css'
import { Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles.css'
import './board.css'

class Guard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError = () => ({ broken: true })
  render() {
    if (!this.state.broken) return this.props.children
    return (
      <main className="home">
        <h1>画面を表示できなくなりました</h1>
        <p>保存した材料は残っています。開き直してください。</p>
        <button type="button" className="btn primary" onClick={() => location.reload()}>開き直す</button>
      </main>
    )
  }
}

createRoot(document.getElementById('root')!).render(<Guard><App /></Guard>)
