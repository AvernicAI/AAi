import { expect, test } from "bun:test"
import { transition } from "./machine"

test("changing workspace rejects a late mutation and leaves the new mutation in flight", () => {
  const previous = Symbol()
  const current = Symbol()
  const pending = transition({ status: "idle" }, { type: "start", attempt: previous })
  const reset = transition(pending, { type: "reset" })
  const next = transition(reset, { type: "start", attempt: current })

  expect(transition(next, { type: "settled", attempt: previous, ok: false })).toBe(next)
  expect(transition(next, { type: "settled", attempt: current, ok: true })).toEqual({ status: "idle" })
  expect(transition(next, { type: "settled", attempt: current, ok: false })).toEqual({ status: "failed" })
})
