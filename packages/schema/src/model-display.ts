// Published AAi Go plan allowances. Console models can have different limits for the same model ID.
const unlimitedGoModels = new Set([
  "beam-contributor",
  "iceman-contributor-free",
  "muse-ember-1.1-free",
  "subq-savant-1.4-free",
])

export function hasUnlimitedGoAllowance(providerID: string, modelID: string) {
  return providerID === "opencode-go" && unlimitedGoModels.has(modelID)
}

export function displayModelName(providerID: string, modelID: string, name: string) {
  return hasUnlimitedGoAllowance(providerID, modelID) ? `★ ${name}` : name
}
