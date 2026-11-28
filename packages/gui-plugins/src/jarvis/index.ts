import { Plugin } from "@opencode/plugin/gui"
import { BuiltinStore, builtinCatalog } from "@opencode/plugin/gui/builtin"
import { Schema } from "effect"
import en from "./i18n/en"

export default Plugin.define({
  stores: { preferences: BuiltinStore.global(Schema.Struct({ speech: Schema.Boolean }), { speech: true }) },
  i18n: builtinCatalog({ en }),
})
