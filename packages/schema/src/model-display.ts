// Keys are provider/model IDs for offers verified as free without a subscription or usage cap.
// The current public AAi catalog does not advertise any such offers.
const uncappedFreeModels = new Set<string>()

export function isUncappedFreeModel(providerID: string, modelID: string) {
  return uncappedFreeModels.has(`${providerID}/${modelID}`)
}

export function displayModelName(providerID: string, modelID: string, name: string) {
  return isUncappedFreeModel(providerID, modelID) ? `★ ${name}` : name
}
