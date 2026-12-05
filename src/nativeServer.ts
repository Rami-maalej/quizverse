import { Capacitor, registerPlugin } from '@capacitor/core'
import { saveHost } from './lib'

export interface LocalServerStart { running: boolean; port: number; ip: string }
interface LocalServerPluginIface {
  start(options: { port: number }): Promise<LocalServerStart>
  stop(): Promise<{ running: boolean }>
  status(): Promise<LocalServerStart>
}

const LocalServer = registerPlugin<LocalServerPluginIface>('LocalServer')

/**
 * On the phone APK, start the embedded game server and point this device's
 * client at it via loopback. Players reach the same server over Wi-Fi using
 * the LAN address from the QR (see Host lobby). No-op in browsers.
 */
export async function ensureLocalServer(): Promise<LocalServerStart | null> {
  if (typeof window === 'undefined' || !Capacitor.isNativePlatform()) return null
  try {
    const r = await LocalServer.start({ port: 4000 })
    saveHost('http://127.0.0.1:4000')
    return r
  } catch {
    return null
  }
}
