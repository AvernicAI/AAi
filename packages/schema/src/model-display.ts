// Console marks uncapped offers in the catalog name (e.g. "Ox Alpha Free (Unlimited)").
// Zero token prices and Go plan allowances alone say nothing about a free user's quota.
export function isUncappedFreeModel(providerID: string, modelID: string, name: string) {
  return (
    providerID === "opencode" &&
    modelID.endsWith("-free") &&
    /\bfree\s+\((?:unlimited|uncapped|no cap)\)$/i.test(name.trim())
  )
}

export function displayModelName(providerID: string, modelID: string, name: string) {
  return !name.startsWith("★") && isUncappedFreeModel(providerID, modelID, name) ? `★ ${name}` : name
}
