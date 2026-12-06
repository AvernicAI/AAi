export const gameDevEngines = {
  "Roblox Studio": {
    "studio-roblox": { command: ["cmd.exe", "/d", "/c", "%LOCALAPPDATA%\\Roblox\\mcp.bat"] },
  },
  Unreal: { "studio-unreal": { url: "http://127.0.0.1:8000/mcp" } },
  Unity: { "studio-unity": { url: "http://127.0.0.1:8080/mcp" } },
  Godot: { "studio-godot": { command: ["npx", "-y", "@npgamedev/godot-mcp-server"] } },
  GameMaker: { "studio-gamemaker": { command: ["npx", "-y", "@gamemaker/gm-cli", "resourcetool", "mcp"] } },
  Context7: { "studio-context7": { url: "https://mcp.context7.com/mcp", oauth: false } },
} as const

export const gameDevEngineNames = ["Roblox Studio", "Unreal", "Unity", "Godot", "GameMaker", "Context7"] as const

export function gameDevMcpConfig(engine?: keyof typeof gameDevEngines) {
  const servers = engine === undefined ? Object.values(gameDevEngines) : [gameDevEngines[engine]]

  return JSON.stringify(
    {
      mcpServers: Object.fromEntries(
        servers.flatMap((group) => Object.entries(group).map(([id, server]) => [id, { ...server, disabled: true }])),
      ),
    },
    null,
    2,
  )
}
