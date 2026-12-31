/** Shapes shared by the value layer: the value table as it is written, and the scenarios it is put on. */
export type ValueClass = {
  class: string; value: unknown; valid: boolean
  /** What must happen, taken from a rule. Missing or "decision-needed": nobody has decided it yet. */
  expected?: string
  /** Which step this value changes and how; starts with step ids and a colon. A comma separates alternatives,
   *  `>` steps that must come one after the other: "report_sent, report_failed: once per part", "stop > send: too late". */
  changesOrder?: string
  /** Where this one value matters, if not where its field does. An empty list: at no step of the map. */
  at?: string[]
  source: string; note?: string
}
export type ValueField = {
  field: string; text: string; classes: ValueClass[]
  /** Steps at which the value matters, the best one first. Missing: at no step, so its scenarios have no order. */
  at?: string[]
  /** Fields that this one can affect or be affected by. Only these are tried in pairs. */
  with?: string[]
  /** The class used where the field is not the point. Default: the first valid one. */
  ordinary?: string
  note?: string
}
export type Condition = { condition: string; text: string; expected?: string; at?: string[]; source: string; note?: string }
/** Field name to one class or a list of classes. `environment` stands for the condition; `normal` means none. */
export type Choice = Record<string, string | string[]>
export type Constraint = { if: Choice; then: Choice }
export type ValueTable = { fields: ValueField[]; environment: Condition[]; constraints: Constraint[] }

/** The names under which the environment takes part in constraints, pairs and scenario values. */
export const ENVIRONMENT = 'environment', NORMAL = 'normal'
/** As an expected result: there is no rule yet. */
export const UNDECIDED = 'decision-needed'

export type Layer = 'order' | 'data' | 'environment'
export type Expected = { text: string; from: 'rule' | 'decision-needed'; rule?: string }
export type Scenario = {
  id: string; title: string; layers: Layer[]
  steps: { step: string; actor: string; text: string; result: 'accepted' | 'refused' }[]
  values: { field: string; class: string; value: string }[]
  expected: Expected[]; why: string; severity: 'high' | 'medium' | 'low'; covers: string[]
}
