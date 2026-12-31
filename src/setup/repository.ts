/** The one place that names the project's repository. */
const HOME = 'https://github.com/4onurdemir/pathstorm'
export const REPOSITORY = {
  home: HOME,
  /** Always the newest engine version that passed the project's checks. */
  manifest: `${HOME.replace('github.com', 'raw.githubusercontent.com')}/main/engine/engine.json`,
}
