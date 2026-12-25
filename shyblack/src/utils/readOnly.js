// Once the free or paid time ends, entries can be seen but not added or changed.
// The lock sits where data is written, so no screen has to remember to check it.

let locked = false
let allowed = 0
let blockedAt = 0
const listeners = new Set()

export const setReadOnly = (value) => { locked = !!value }
export const isReadOnly = () => locked && allowed === 0

/** For the app's own upkeep: switching wallets, restoring a backup, clearing data. */
export function allowWrites(work) {
  allowed++
  try { return work() } finally { allowed-- }
}

export function onBlocked(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Opens the plans page, but only when a person tapped something. */
export function notifyBlocked() {
  blockedAt = Date.now()
  if (globalThis.navigator?.userActivation?.isActive === false) return
  listeners.forEach((listener) => listener())
}

/** True right after a change was refused, so no screen can claim it was saved. */
export const wasJustBlocked = () => Date.now() - blockedAt < 500

/** Wraps functions that change data so they do nothing while locked. */
export function guardActions(actions) {
  return Object.fromEntries(Object.entries(actions).map(([name, action]) => [name, typeof action !== 'function' ? action : (...args) => {
    if (!isReadOnly()) return action(...args)
    notifyBlocked()
    return undefined
  }]))
}
