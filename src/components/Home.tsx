import { useState } from 'react'
import { motion } from 'framer-motion'
import { loadHost, saveHost } from '../lib'
import { Btn, Shell, SHAPES } from './ui'

export function Home() {
  const [host, setHost] = useState(loadHost)
  return (
    <Shell>
      <div className="m-auto w-full max-w-2xl text-center">
        <motion.div initial={{ scale: 0.75, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 130 }}
          className="mb-9 flex justify-center gap-3 sm:gap-5">
          {SHAPES.map(({ Icon, bg }, i) => (
            <span key={i} className={`grid h-14 w-14 place-items-center rounded-2xl text-white shadow-[0_8px_0_rgba(0,0,0,.2)] sm:h-16 sm:w-16 ${bg}`}>
              <Icon size={34} fill="currentColor" />
            </span>
          ))}
        </motion.div>
        <h1 className="text-6xl font-black tracking-tight sm:text-8xl">Quizverse</h1>
        <p className="mx-auto mt-5 max-w-md text-lg font-semibold text-white/75">Run a live quiz on your own Wi-Fi. No accounts, no cloud. Host or join from this phone.</p>
        <div className="qv-card mx-auto mt-8 max-w-md !p-5 text-left">
          <label className="qv-label" htmlFor="server">Server address (the computer running Quizverse)</label>
          <input id="server" className="qv-input" placeholder="192.168.0.117:4000" value={host}
            onChange={e => setHost(e.target.value)} />
          <p className="mt-2 text-xs font-semibold text-ink/50">Find it on the host page. Same Wi-Fi required. Change it if your network IP changes.</p>
          <Btn className="mt-3 w-full !py-3" onClick={() => { saveHost(host); location.reload() }}>Use this server</Btn>
        </div>
        <div className="mt-6 flex flex-col items-center justify-center gap-4 sm:flex-row">
          <a href="/host" className="w-full sm:w-auto"><Btn className="w-full">Host a game</Btn></a>
          <a href="/join" className="w-full sm:w-auto"><Btn variant="white" className="w-full">Join a game</Btn></a>
        </div>
      </div>
    </Shell>
  )
}
