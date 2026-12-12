import { expect, test } from "bun:test"
import { displayModelName, isUncappedFreeModel } from "../src/model-display.js"

test("a public free model gains and loses its star with its advertised offer", () => {
  const id = "x-preview-f-free"
  const name = "Ox Alpha Free (Unlimited)"
  const label = displayModelName("opencode", id, name)
  expect(label).toBe(`★ ${name}`)
  expect(displayModelName("opencode", id, label)).toBe(label)
  expect(isUncappedFreeModel("opencode", id, label)).toBe(true)
  expect(displayModelName("opencode", id, "Ox Alpha Free")).toBe("Ox Alpha Free")
  expect(displayModelName("opencode-go", id, name)).toBe(name)
  expect(displayModelName("opencode", "paid", name)).toBe(name)
})

test("a free price or a near-unlimited promotion alone does not qualify", () => {
  for (const name of ["Hy4 flash Free", "Hy4 flash Free (Near-unlimited)", "Hy4 flash Free (Daily limit)"]) {
    expect(displayModelName("opencode", "hy4-flash-free", name)).toBe(name)
  }
})
