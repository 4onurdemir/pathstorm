/** Things on the page that depend on the order of events. The page itself needs a browser; these are the parts that decide. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Exploration } from '../../src/contract.ts'
import { latest } from '../../ui/src/latest.ts'
import { onShow, pressPlay } from '../../ui/src/moves.ts'
import { layout } from '../../ui/src/storm/layout.ts'
import { StormView, type Target } from '../../ui/src/storm/view.ts'

const later = <T>() => { let done!: (x: T) => void, fail!: (e: unknown) => void; const promise = new Promise<T>((a, b) => { done = a; fail = b }); return { promise, done, fail } }
const settle = () => new Promise((done) => setImmediate(done))

test('an older answer never replaces a newer one, whether it is good or bad', async () => {
  const seen: string[] = [], a = latest(), one = later<string>(), two = later<string>(), three = later<string>()
  const take = (x: string) => { seen.push(x) }, failed = () => { seen.push('error') }
  a.ask(one.promise, take, failed); a.ask(two.promise, take, failed); a.ask(three.promise, take, failed)
  three.done('newest'); await settle(); one.done('old'); two.fail(new Error('lost')); await settle()
  assert.deepEqual(seen, ['newest'])
})
test('one request after another: every answer counts, and none after the view is gone', async () => {
  const seen: string[] = [], a = latest(), take = (x: string) => { seen.push(x) }, failed = () => { seen.push('error') }
  a.ask(Promise.resolve('first'), take, failed); await settle()
  a.ask(Promise.reject(new Error('lost')), take, failed); await settle()
  a.ask(Promise.resolve('late'), take, failed); a.drop(); await settle()
  assert.deepEqual(seen, ['first', 'error'])
})
test('open for the run that is on screen asks for it again', () => {
  assert.deepEqual([onShow('a', 'a'), onShow('b', 'a'), onShow(null, 'a')], ['ask again', 'go there', 'go there'])
})
test('playing from the last step starts over, from any other step it goes on', () => {
  assert.deepEqual(pressPlay({ play: false, at: 7, n: 7 }), { play: true, at: 0 })
  assert.deepEqual(pressPlay({ play: false, at: 3, n: 7 }), { play: true, at: 3 })
  assert.deepEqual(pressPlay({ play: true, at: 7, n: 7 }), { play: false, at: 7 })
})

/** Just enough of a browser for the camera: no picture is drawn. */
function storm() {
  const g = globalThis as Record<string, unknown>, nothing = () => {}
  const pen: unknown = new Proxy({}, { get: (_, k) => k === 'measureText' ? () => ({ width: 1 }) : k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop: nothing }) : nothing, set: () => true })
  Object.assign(g, { document: { createElement: () => ({ getContext: () => pen, width: 0, height: 0 }) }, location: { search: '?nowebgl' }, matchMedia: () => ({ matches: true }), requestAnimationFrame: () => 1, cancelAnimationFrame: nothing, devicePixelRatio: 1, ResizeObserver: class { observe() {} disconnect() {} } })
  const canvas = { addEventListener: nothing, getContext: () => pen, width: 0, height: 0, style: {} } as unknown as HTMLCanvasElement
  const host = { clientWidth: 1000, clientHeight: 800, querySelector: () => null, querySelectorAll: () => [] } as unknown as HTMLElement
  const ex = (JSON.parse(readFileSync(join(import.meta.dirname, '../../examples/file-upload/result.json'), 'utf8')) as { explorations: Exploration[] }).explorations[0]!
  const view = new StormView(canvas, host, nothing)
  view.setLayouts([{ side: 'before', layout: layout(ex, ex.depth), grey: false, cut: false }])
  return view
}
const all: Target = { shown: 'before', path: null, focus: null }
const path = (idx: number[], head: number, focus = true): Target => ({ shown: 'before', path: { side: 'before', idx, head, focus }, focus: null })

test('opening a bug brings the camera to its path, also from a turned overview', () => {
  const v = storm()
  v.setTarget(all); v.turn(40, 0); assert.equal(v.camera.free, true)
  v.setTarget(path([0, 1, 2], 2, false)); assert.equal(v.camera.free, true, 'a dot under the pointer leaves the view alone')
  v.setTarget(all); v.setTarget(path([0, 1, 2], 2)); assert.equal(v.camera.free, false)
  v.turn(40, 0); v.setTarget(path([0, 1, 2], 1)); assert.equal(v.camera.free, true, 'a step of the same bug keeps the view of the person')
  v.dispose()
})
