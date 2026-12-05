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
