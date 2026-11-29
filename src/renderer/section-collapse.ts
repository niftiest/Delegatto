import { useState } from 'react'

/** Whether a chat-list section is shut, kept across restarts under its key. */
export function useSectionCollapsed(key: string, initial = false): [boolean, (next: boolean | ((was: boolean) => boolean)) => void] {
  const storageKey = `cc.nav.collapsed.${key}`
  const [collapsed, setCollapsed] = useState(() => {
    const saved = window.localStorage.getItem(storageKey)
    return saved === null ? initial : saved === 'true'
  })
  const set = (next: boolean | ((was: boolean) => boolean)): void => {
    setCollapsed(was => {
      const value = typeof next === 'function' ? next(was) : next
      window.localStorage.setItem(storageKey, String(value))
      return value
    })
  }
  return [collapsed, set]
}
