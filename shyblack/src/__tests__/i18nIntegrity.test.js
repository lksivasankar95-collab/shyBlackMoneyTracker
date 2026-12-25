import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'

const flat = (o, k = '', r = {}) => {
  for (const [a, b] of Object.entries(o)) {
    const q = k ? `${k}.${a}` : a
    if (b && typeof b === 'object') flat(b, q, r)
    else r[q] = b
  }
  return r
}
const root = path.resolve(process.cwd(), 'src')
const load = (l) => flat(JSON.parse(fs.readFileSync(path.join(root, 'i18n', `${l}.json`), 'utf8')))
const en = load('en')
const names = (s) => [...new Set([...String(s).matchAll(/{{(.*?)}}/g)].map((m) => m[1]))].sort()

describe('translations', () => {
  it('has text for every key the app uses', () => {
    const missing = new Set()
    const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((f) => {
      const p = path.join(dir, f.name)
      if (f.isDirectory()) { if (f.name !== '__tests__') walk(p); return }
      if (!/\.jsx?$/.test(f.name)) return
      for (const m of fs.readFileSync(p, 'utf8').matchAll(/\bt\(\s*'([\w.-]+)'\s*[,)]/g)) if (!(m[1] in en) && !(`${m[1]}_other` in en)) missing.add(m[1])
    })
    walk(root)
    expect([...missing]).toEqual([])
  })
  it.each(['en', 'ta', 'hi', 'te', 'kn'])('%s has named placeholders that match English', (l) => {
    const bad = Object.entries(load(l)).filter(([k, v]) => String(v).includes('{{}}') || (k in en && names(v).join() !== names(en[k]).join()))
    expect(bad.map(([k]) => k)).toEqual([])
  })
})
