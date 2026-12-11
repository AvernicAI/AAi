export type State = { status: "idle" | "failed" } | { status: "pending"; attempt: symbol }

type Event = { type: "start"; attempt: symbol } | { type: "settled"; attempt: symbol; ok: boolean } | { type: "reset" }

export function transition(state: State, event: Event): State {
  if (event.type === "reset") return state.status === "idle" ? state : { status: "idle" }

  if (event.type === "start") return state.status === "pending" ? state : { status: "pending", attempt: event.attempt }

  if (state.status !== "pending" || state.attempt !== event.attempt) return state

  return { status: event.ok ? "idle" : "failed" }
}
