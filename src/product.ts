import { currentEngine } from './engine/version.ts'
import { names } from './names.ts'

/** Everything that shows or uses the name reads it from here. The engine version comes from the manifest in use. */
export const product = { ...names, engineVersion: currentEngine } as const
