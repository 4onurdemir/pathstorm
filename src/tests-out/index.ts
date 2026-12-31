/**
 * Scenarios and tests. recipe.ts tells an agent how to test a scenario, check.ts judges the test it wrote.
 * With a driver for `bind`, run.ts runs a scenario on the real code without any test; case.ts prepares that.
 */
export { caseOf, type Case, type Stepped, type Texts } from './case.ts'
export { checkedText, checkTest, type Checked, type Kind } from './check.ts'
export { recipeOf, recipesText, type Recipe } from './recipe.ts'
export { resultLines, runCase, runCases, type CaseResult, type Outcome } from './run.ts'
export { testWords } from './words.ts'
export { recipeWords } from './recipeWords.ts'
