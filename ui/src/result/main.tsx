/** The page of `pathstorm open`: one file that holds the program, its fonts and one result. It asks for nothing and sends nothing. */
import { Component, render, type ComponentChildren } from 'preact'
import { pageOf, type Page } from './data.ts'
import { FollowPage } from './Follow.tsx'
import { HoldsPage } from './Holds.tsx'
import { PlanPage } from './Plan.tsx'
import { WORDS } from './words.ts'

/** A result of a strange shape must not leave an empty page. */
class Safe extends Component<{ page: Page; children: ComponentChildren }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { const { page, children } = this.props; return this.state.failed ? <Sorry page={page} /> : children }
}
const Sorry = ({ page }: { page: Page | null }) => <main class="sheet alone"><div class="notice"><h1>{WORDS[page?.lang ?? 'en'].strange}</h1><p>{WORDS[page?.lang ?? 'en'].plain(page?.id ?? '')}</p></div></main>

const page = pageOf(document.getElementById('result')?.textContent), root = document.getElementById('app')!
root.textContent = ''
render(page ? <Safe page={page}>{page.kind === 'holds' ? <HoldsPage page={page} /> : page.kind === 'plan' ? <PlanPage page={page} /> : <FollowPage page={page} />}</Safe> : <Sorry page={null} />, root)
