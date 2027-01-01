/** The storm of a plan: the plate of maps, with the words of a plan. */
import { useEffect, useMemo, useState } from 'preact/hooks'
import { Lang, LANGS } from '../i18n/index.ts'
import { type Aim, Plate } from '../Plate.tsx'
import type { Page } from './data.ts'
import { plateWords, type Storm } from './storm.ts'

export function StormPlate({ page, storm, aim, opening, setOpening, onStep }: { page: Page; storm: Storm; aim: Aim; opening: boolean; setOpening: (on: boolean) => void; onStep: (n: number) => void }) {
  const words = useMemo(() => plateWords(LANGS[page.lang]!, storm.hot, page.said), [page, storm])
  return <Lang.Provider value={words}><Plate result={storm.result} aim={aim} opening={opening} onDone={() => setOpening(false)} onReplay={() => setOpening(true)} onStep={onStep} /></Lang.Provider>
}

/** The opening plays by itself once for each result, and never for a handful of situations: they are seen at a glance. Playing it again leaves whatever was open. */
export function useOpening(storm: Storm | null, id: string): [boolean, (on: boolean) => void] {
  const key = `played:${id}`, [on, set] = useState(() => {
    if (!storm || location.hash.length > 2 || matchMedia('(prefers-reduced-motion: reduce)').matches || !storm.result.explorations.some((e) => e.states >= 50)) return false
    try { return !localStorage.getItem(key) } catch { return true }
  })
  useEffect(() => { if (storm && !on) try { localStorage.setItem(key, '1') } catch { /* private window */ } }, [on])
  return [on, (go) => { if (go) location.hash = '#/'; set(go) }]
}
