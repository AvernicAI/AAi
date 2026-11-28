// Acceptance test for the compiled app. Uses a private profile, workspace and loopback test model.
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const http = require("node:http")
const { execFileSync, spawn } = require("node:child_process")
const { createRequire } = require("node:module")
const { _electron, expect } = createRequire(path.resolve(__dirname, "../../app/package.json"))("@playwright/test")
const root = path.resolve(__dirname, "../../..")
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-native-"))
const project = path.join(profile, "project")
const config = path.join(profile, "config/opencode")
const state = path.join(profile, ".local/state")
const registration = path.join(state, "opencode/service.json")
const desktop = path.join(root, "packages/desktop")
const temp = path.join(profile, "AppData/Local/Temp")
const gates = { shell: Promise.withResolvers(), finish: Promise.withResolvers() }
const requests = []
const phases = []
const prompt = "Create hello.js that prints Hello Jarvis and run it"
const workers = [
  {
    agent: "explore",
    description: "Review fixture layout",
    prompt: "Inspect the fixture layout",
    result: "Fixture layout checked",
  },
  {
    agent: "general",
    description: "Review terminal output",
    prompt: "Verify the expected terminal output",
    result: "Terminal output checked",
  },
]

function stopTree(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return

  try {
    execFileSync("taskkill", ["/PID", String(child.pid), "/F", "/T"], {
      windowsHide: true,
      stdio: "ignore",
      timeout: 10000,
    })
  } catch {
    child.kill()
  }
}

async function main() {
  for (const directory of [project, config, temp, path.join(profile, "desktop")])
    fs.mkdirSync(directory, { recursive: true })
  fs.writeFileSync(
    path.join(profile, "desktop/opencode.settings"),
    JSON.stringify({ firstLaunchOnboardingComplete: true, backgroundNoticeShown: true }),
  )
  execFileSync("git", ["init", "-q", project], { windowsHide: true, stdio: "ignore" })
  fs.writeFileSync(path.join(project, "README.md"), "# Jarvis acceptance workspace\n")
  fs.writeFileSync(path.join(project, "diagnostics.ts"), 'const broken: number = "wrong"\n')
  execFileSync("git", ["-C", project, "add", "README.md"], { windowsHide: true, stdio: "ignore" })
  execFileSync(
    "git",
    [
      "-C",
      project,
      "-c",
      "user.name=Jarvis Test",
      "-c",
      "user.email=jarvis@example.invalid",
      "commit",
      "-qm",
      "fixture",
    ],
    { windowsHide: true, stdio: "ignore" },
  )
  let primary = 0
  const model = http.createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    if (!req.url.endsWith("/chat/completions")) {
      res.writeHead(404)
      res.end()
      return
    }
    const body = JSON.parse(Buffer.concat(chunks).toString())
    requests.push(body)
    const worker = workers.find((item) =>
      body.messages.some((message) => message.role === "user" && JSON.stringify(message.content).includes(item.prompt)),
    )
    const isPrimary = !worker && body.tools?.some((tool) => tool.function?.name === "todowrite")
    const phase = isPrimary ? primary++ : -1
    phases.push(phase)
    if (phase === 2) await gates.shell.promise
    if (phase === 3) await gates.finish.promise
    const todos =
      phase === 0
        ? [
            { content: "Create hello.js", status: "in_progress" },
            { content: "Run and verify Hello Jarvis", status: "pending" },
          ]
        : [
            { content: "Create hello.js", status: "completed" },
            { content: "Run and verify Hello Jarvis", status: "completed" },
          ]
    const call =
      phase === 0 || phase === 3
        ? { name: "todowrite", input: { todos } }
        : phase === 1
          ? {
              name: "write",
              input: {
                path: path.join(project, "hello.js"),
                content: 'console.log("Hello Jarvis")',
              },
            }
          : phase === 2
            ? {
                name: "shell",
                input: {
                  command: "node hello.js",
                  workdir: project,
                },
              }
            : undefined
    const calls =
      phase === 4
        ? workers.map(({ agent, description, prompt }) => ({
            name: "subagent",
            input: { agent, description, prompt },
          }))
        : call
          ? [call]
          : []
    const text = worker
      ? worker.result
      : phase === -1
        ? "Hello Jarvis verification"
        : phase === 0
          ? "I'll create the file, run it, and verify the output."
          : phase >= 5 && workers.every((item) => JSON.stringify(body.messages).includes(item.result))
            ? "Hello Jarvis printed successfully. Both workers reported back."
            : phase >= 5
              ? "Waiting for the reviewers."
              : ""
    const delta = calls.length
      ? {
          role: "assistant",
          ...(text ? { content: text } : {}),
          tool_calls: calls.map((tool, index) => ({
            index,
            id: `call_${phase}_${index}`,
            type: "function",
            function: { name: tool.name, arguments: JSON.stringify(tool.input) },
          })),
        }
      : { role: "assistant", content: text }
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" })
    const frame = (delta, reason) => ({
      id: `chatcmpl_jarvis_${phase}`,
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: "local",
      choices: [{ index: 0, delta, finish_reason: reason }],
    })
    res.write(`data: ${JSON.stringify(frame(delta, null))}\n\n`)
    res.write(`data: ${JSON.stringify(frame({}, calls.length ? "tool_calls" : "stop"))}\n\n`)
    res.end("data: [DONE]\n\n")
  })
  await new Promise((resolve) => model.listen(0, "127.0.0.1", resolve))
  fs.writeFileSync(
    path.join(config, "opencode.jsonc"),
    JSON.stringify({
      model: "jarvis-smoke/local",
      enabled_providers: ["jarvis-smoke"],
      experimental: { full_codemode: false, todo: true },
      shell: "powershell.exe",
      permissions: [{ action: "*", resource: "*", effect: "allow" }],
      providers: {
        "jarvis-smoke": {
          name: "Local Jarvis test model",
          package: "@opencode/ai/providers/openai-compatible",
          settings: { baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: "local-test-only" },
          models: {
            local: {
              name: "Local Jarvis verification",
              capabilities: { tools: true, input: ["text"], output: ["text"] },
              limit: { context: 131072, output: 8192 },
            },
          },
        },
      },
    }),
  )
  const portProbe = http.createServer()
  await new Promise((resolve) => portProbe.listen(0, "127.0.0.1", resolve))
  const servicePort = portProbe.address().port
  await new Promise((resolve) => portProbe.close(resolve))
  fs.writeFileSync(path.join(config, "service.json"), JSON.stringify({ port: servicePort, hostname: "127.0.0.1" }))
  const env = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        ([key]) =>
          !/^(OPENCODE_|OTEL_|SENTRY_|ELECTRON_RUN_AS_NODE)|API_?KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL/i.test(key),
      ),
    ),
    HOME: profile,
    USERPROFILE: profile,
    OPENCODE_TEST_HOME: profile,
    XDG_CONFIG_HOME: path.join(profile, "config"),
    XDG_DATA_HOME: path.join(profile, "data"),
    XDG_STATE_HOME: state,
    XDG_CACHE_HOME: path.join(profile, "cache"),
    APPDATA: path.join(profile, "AppData/Roaming"),
    LOCALAPPDATA: path.join(profile, "AppData/Local"),
    TEMP: temp,
    TMP: temp,
    OPENCODE_DESKTOP_TEST_ROOT: profile,
    OPENCODE_DESKTOP_DISABLE_PROTOCOL_REGISTRATION: "1",
    OPENCODE_DESKTOP_REMOTE_DEBUGGING_PORT: "0",
    OPENCODE_DESKTOP_REUSE_SERVER: "1",
    OPENCODE_DESKTOP_REUSE_SERVICE_FILE: registration,
    OPENCODE_DISABLE_EMBEDDED_WEB_UI: "1",
    OPENCODE_DISABLE_MODELS_FETCH: "1",
    OPENCODE_FILEWATCHER_DISABLE: "1",
    OPENCODE_DB: path.join(profile, "data/opencode.db"),
    OPENCODE_CONFIG_DIR: config,
  }
  let app
  let page
  const cli = spawn(path.join(desktop, "resources/opencode-cli.exe"), ["serve", "--service"], {
    env,
    windowsHide: true,
    stdio: ["ignore", "ignore", "inherit"],
  })
  cli.on("error", (error) => console.error("SERVICE", error.message))
  try {
    await expect.poll(() => fs.existsSync(registration), { timeout: 120000 }).toBe(true)
    const service = JSON.parse(fs.readFileSync(registration, "utf8"))
    expect(service.pid).toBe(cli.pid)
    if (process.env.JARVIS_EXPECT_VERSION) expect(service.version).toBe(process.env.JARVIS_EXPECT_VERSION)
    const headers = {
      authorization: "Basic " + Buffer.from("opencode:" + service.password).toString("base64"),
      "content-type": "application/json",
    }
    await expect
      .poll(
        async () => {
          const response = await fetch(new URL("/api/info", service.url), {
            headers,
            signal: AbortSignal.timeout(2000),
          }).catch(() => undefined)
          return response?.ok
        },
        { timeout: 120000 },
      )
      .toBe(true)
    // Settle the private service before the desktop's health probes compete with its cold boot.
    app = await _electron.launch({ args: [desktop, "--disable-gpu", "--lang=en-US"], env, timeout: 120000 })
    page = await app.firstWindow({ timeout: 120000 })
    page.on("pageerror", (error) => console.error("RENDERER", error.message))
    const response = await fetch(new URL("/api/session", service.url), {
      method: "POST",
      headers,
      body: JSON.stringify({ location: { directory: project }, title: "Jarvis acceptance" }),
    })
    if (!response.ok) throw new Error("Session creation: " + response.status + " " + (await response.text()))
    const session = (await response.json()).data
    await expect(page.getByRole("button", { name: "AAi menu", exact: true })).toBeVisible({ timeout: 120000 })
    const entryStarted = performance.now()
    await page.getByRole("button", { name: "Home", exact: true }).click()
    await page
      .getByRole("region", { name: "Recent sessions", exact: true })
      .getByRole("button", { name: /Jarvis acceptance/ })
      .click({ timeout: 120000 })
    const editor = page.locator('[data-component="composer-editor"]')
    await expect(editor).toBeEditable({ timeout: 120000 })
    console.log("SESSION_ENTRY_MS", Math.round(performance.now() - entryStarted))
    const header = page.locator(".jarvis-status")
    const voice = header.getByRole("button", { name: "Jarvis voice", exact: true })
    await expect(voice).toHaveAttribute("aria-pressed", "true", { timeout: 60000 })
    await expect(page.locator(".jarvis-orb")).toHaveCount(1)
    expect(app.windows()).toHaveLength(1)
    const meter = await header.evaluateHandle((header) => {
      const state = { peak: 0 }
      const observer = new MutationObserver(() => {
        const level = header.querySelector(".jarvis-orb")?.style.getPropertyValue("--jarvis-level")
        state.peak = Math.max(state.peak, Number(level ?? 0))
      })
      observer.observe(header, { subtree: true, childList: true, attributes: true, attributeFilter: ["style"] })
      return state
    })
    const models = new URL("/api/model", service.url)
    models.searchParams.set("location[directory]", project)
    await expect
      .poll(
        async () => {
          const response = await fetch(models, { headers })
          const data = (await response.json()).data
          return data?.map((model) => model.providerID) ?? []
        },
        { timeout: 60000 },
      )
      .toEqual(["jarvis-smoke"])
    const choose = await fetch(new URL(`/api/session/${session.id}/model`, service.url), {
      method: "POST",
      headers,
      body: JSON.stringify({ model: { id: "local", providerID: "jarvis-smoke" } }),
    })
    expect(choose.status).toBe(204)
    const submitted = await fetch(new URL(`/api/session/${session.id}/prompt`, service.url), {
      method: "POST",
      headers,
      body: JSON.stringify({ text: prompt }),
    })
    expect(submitted.ok).toBe(true)
    await expect.poll(() => phases.includes(2), { timeout: 120000 }).toBe(true)
    expect(fs.readFileSync(path.join(project, "hello.js"), "utf8")).toContain('console.log("Hello Jarvis")')
    await expect(page.locator(".aai-ide").getByRole("tab", { name: "hello.js", exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
      { timeout: 60000 },
    )
    await expect(page.locator(".aai-ide .monaco-editor .view-lines")).toContainText("Hello Jarvis")
    const plan = page.locator('[data-component="session-todo-pill"]')
    await expect(plan).toBeVisible()
    await plan.getByRole("button").click()
    await expect(page.locator('[data-slot="session-todo-panel"]')).toContainText("Create hello.js")
    await expect(page.locator('[data-slot="session-todo-panel"]')).toContainText("Run and verify Hello Jarvis")
    await page.keyboard.press("Escape")
    console.log("PASS existing live chat checklist is visible by default")
    expect(
      requests.some((request) =>
        request.messages.some(
          (message) => message.role === "system" && JSON.stringify(message.content).includes("You are Jarvis"),
        ),
      ),
    ).toBe(true)
    console.log(
      "PASS original agent loop, additive persona, live task checklist, real file write and existing editor tab",
    )
    await expect(page.locator(".jarvis-orb")).toHaveCount(2)
    gates.shell.resolve()
    await expect.poll(() => phases.includes(3), { timeout: 120000 }).toBe(true)
    const afterShell = requests[phases.indexOf(3)]
    expect(
      afterShell.messages.some((message) => message.role === "tool" && message.content.trim() === "Hello Jarvis"),
    ).toBe(true)
    gates.finish.resolve()
    await expect(
      page.getByText("Hello Jarvis printed successfully. Both workers reported back.", { exact: true }),
    ).toBeVisible({
      timeout: 120000,
    })
    for (const worker of workers) {
      const request = requests.find((request) =>
        request.messages.some(
          (message) => message.role === "user" && JSON.stringify(message.content).includes(worker.prompt),
        ),
      )
      expect(request).toBeDefined()
      expect(
        request.messages.some(
          (message) => message.role === "system" && JSON.stringify(message.content).includes("You are Jarvis"),
        ),
      ).toBe(false)
    }
    console.log("PASS Jarvis delegated to Explore and General and received both background results")
    await expect.poll(() => meter.evaluate((state) => state.peak), { timeout: 150000 }).toBeGreaterThan(0.03)
    await expect
      .poll(
        () => header.locator(".jarvis-orb").evaluate((orb) => Number(orb.style.getPropertyValue("--jarvis-level"))),
        { timeout: 60000 },
      )
      .toBe(0)
    await voice.click()
    await expect(voice).toHaveAttribute("aria-pressed", "false")
    expect(app.windows()).toHaveLength(1)
    console.log("PASS Jarvis Prime playback drives the in-app orb and returns it to rest; no companion window")
    console.log("PROFILE", profile)
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(profile, "failure.png"), timeout: 5000 }).catch(() => {})
    fs.writeFileSync(path.join(profile, "model-requests.json"), JSON.stringify(requests, null, 2))
    console.error("PROFILE", profile, "PHASES", phases)
    throw error
  } finally {
    gates.shell.resolve()
    gates.finish.resolve()
    if (app) {
      const child = app.process()
      const exited = child.exitCode !== null || child.signalCode !== null
      const closed = exited ? Promise.resolve() : new Promise((resolve) => child.once("exit", resolve))
      const finish = setTimeout(() => stopTree(child), 15000)
      await app.close().catch(() => stopTree(child))
      await closed
      clearTimeout(finish)
    }

    // Keep the service up until the window closes so the desktop doesn't start a replacement.
    stopTree(cli)
    model.closeAllConnections()
    model.close()
  }
}

main().then(
  () => process.stdout.write("", () => process.exit(0)),
  (error) => process.stderr.write(`${error.stack ?? error}\n`, () => process.exit(1)),
)
