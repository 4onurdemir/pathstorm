/** The plan of plan.json acted out: no shop, no bank, no code of anybody. */
export const START = { record: 'None', taken: 0 }
/** The plan: what the answer is, what is written, what is seen outside. */
export function plan(step, s) {
  if (step === 'Asks') return s.record === 'None' ? { answer: 'Accepted', write: { record: 'Open' }, outside: {} } : { answer: 'Known', write: {}, outside: {} }
  return s.record === 'Open' ? { answer: 'Charged', write: { record: 'Paid' }, outside: { taken: 1 } } : { answer: 'Nothing', write: {}, outside: {} }
}
