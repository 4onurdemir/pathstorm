/** Shapes shared by the value layer: the value table as it is written, and the scenarios it is put on. */
export type ValueClass = {
  class: string; value: unknown; valid: boolean
  /** What must happen, taken from a rule. Missing: nobody has decided it yet. */
  expected?: string
  /** Which step this value changes and how, e.g. "send: goes out as two parts". */
  changesOrder?: string
  source: string
}
export type ValueField = { field: string; text: string; classes: ValueClass[] }
export type Condition = { condition: string; text: string; expected?: string; source: string }
/** Field name to one class or a list of classes. `environment` stands for the condition; `normal` means none. */
export type Choice = Record<string, string | string[]>
export type Constraint = { if: Choice; then: Choice }
export type ValueTable = { fields: ValueField[]; environment: Condition[]; constraints: Constraint[] }

/** The names under which the environment takes part in constraints, pairs and scenario values. */
export const ENVIRONMENT = 'environment', NORMAL = 'normal'

export type Layer = 'order' | 'data' | 'environment'
export type Expected = { text: string; from: 'rule' | 'decision-needed'; rule?: string }
export type Scenario = {
  id: string; title: string; layers: Layer[]
  steps: { step: string; actor: string; text: string; result: 'accepted' | 'refused' }[]
  values: { field: string; class: string; value: unknown }[]
  expected: Expected[]; why: string; severity: 'high' | 'medium' | 'low'; covers: string[]
}
