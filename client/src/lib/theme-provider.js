import { createColorScheme, createLocalStorage } from '@ui-sdk/core';
import { usePreference } from '@ui-sdk/react/preferences'
import { useEffect, useState } from 'react'

export const colorScheme = createColorScheme({
  storage: createLocalStorage('theme'),
  global: true,
})

export function getThemeMode() {
  return colorScheme.get().value
}

export function setThemeMode(mode) {
  colorScheme.set(mode)
}

/** The mode picked on this device ("system" on the server), kept up to date. */
export function useThemeMode() {
  return usePreference(colorScheme).value
}

/**
 * Put this in a <script> in <head>, so the right mode shows before the first paint:
 * `<script dangerouslySetInnerHTML={{ __html: COLOR_MODE_SCRIPT }} />`.
 */
export const COLOR_MODE_SCRIPT = `(function(){try{var r=document.documentElement,v=localStorage.getItem('theme'),d=v==='dark'||(v!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches),m=d?'dark':'light';r.classList.remove('light','dark');r.classList.add(m);r.style.colorScheme=m}catch(e){}})();`

function showResolved(resolved) {
  const mode = resolved === 'dark' ? 'dark' : 'light'
  const root = document.documentElement
  root.classList.remove('light', 'dark')
  root.classList.add(mode)
  root.style.colorScheme = mode
}

if (typeof window !== 'undefined') {
  colorScheme.subscribe(({ resolved }) => showResolved(resolved))
}

/**
 * Light or dark, as the page is showing it, kept up to date. For parts that draw their own
 * scenes and need to know which to draw. It reads the `.dark` class on <html>, so it is right
 * whatever sets that class.
 */
export function useShownTheme() {
  const [theme, setTheme] = useState('light')
  useEffect(() => {
    const root = document.documentElement
    const read = () => setTheme(root.classList.contains('dark') ? 'dark' : 'light')
    read()
    const observer = new MutationObserver(read)
    observer.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])
  return theme
}
