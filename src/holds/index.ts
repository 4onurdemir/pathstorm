/** "Did the fix hold?" settings.ts reads the claims, evidence.ts one run, run.ts plays the orders and weighs them. */
export { LINES } from './evidence.ts'
export { holds, holdsText, sideText, type HoldsResult } from './run.ts'
export { guessLanguage, LANGUAGES, writeSkeleton } from './init.ts'
export { holdsIds, loadHolds, newHoldsId, saveHolds, type HoldsRecord } from './store.ts'
export { BadSettings, HOLDS_HELP, KINDS, readSettings } from './settings.ts'
export { holdsWords } from './words.ts'
