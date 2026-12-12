import test from 'node:test'
import assert from 'node:assert/strict'

test('pinFromQr extracts a 6-digit PIN from QR payloads', async () => {
  const { pinFromQr } = await import('../src/lib.ts')
  assert.equal(pinFromQr('http://192.168.0.106:4000/join?pin=123456'), '123456')
  assert.equal(pinFromQr('/join?pin=654321'), '654321')
  assert.equal(pinFromQr('123456'), '123456')
  assert.equal(pinFromQr('no pin here'), null)
  assert.equal(pinFromQr('12345'), null)
})

test('hostFromLocation uses the serving origin for local pages only', async () => {
  const { hostFromLocation } = await import('../src/lib.ts')
  assert.equal(hostFromLocation('http://192.168.1.50:4000', '192.168.1.50'), 'http://192.168.1.50:4000')
  assert.equal(hostFromLocation('http://172.20.0.5:4000', '172.20.0.5'), 'http://172.20.0.5:4000')
  assert.equal(hostFromLocation('http://localhost:4000', 'localhost'), 'http://localhost:4000')
  assert.equal(hostFromLocation('http://127.0.0.1:4000', '127.0.0.1'), 'http://127.0.0.1:4000')
  assert.equal(hostFromLocation('capacitor://localhost', 'localhost'), null)
  assert.equal(hostFromLocation('https://quizverse.vercel.app', 'quizverse.vercel.app'), null)
  assert.equal(hostFromLocation('http://example.com', 'example.com'), null)
})

test('professor name is stored locally with a safe default', async () => {
  const store = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v) },
      removeItem: (k: string) => { store.delete(k) },
    },
  })
  const { loadProfessor, saveProfessor } = await import('../src/lib.ts')
  assert.equal(loadProfessor(), '')
  saveProfessor('Dr. A')
  assert.equal(loadProfessor(), 'Dr. A')
  assert.equal(store.get('qv_professor'), 'Dr. A')
})
