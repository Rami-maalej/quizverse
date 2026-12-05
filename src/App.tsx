import { Home } from './components/Home'
import { Host } from './components/Host'
import { Join } from './components/Player'

export default function App() {
  const p = location.pathname
  return p.startsWith('/host') ? <Host /> : p.startsWith('/join') ? <Join /> : <Home />
}
