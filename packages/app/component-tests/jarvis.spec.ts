import { expect, sourceURL, story } from "../../stories/playwright/story"

const modules = {
  fixture: sourceURL(new URL("../../gui-plugins/src/jarvis/jarvis.fixture.tsx", import.meta.url)),
  host: sourceURL(new URL("./plugin-host.fixture.tsx", import.meta.url)),
}

story("Jarvis stays in the session and follows the existing editor and terminal activity", async ({ page, mount }) => {
  await mount("ui-line-comment--editor", { globals: { theme: "dark" } })

  const fixture = await page.evaluateHandle(async (modules) => {
    const [{ createJarvisFixture }, { mountPlugins }] = await Promise.all([
      import(modules.fixture),
      import(modules.host),
    ])

    const fixture = createJarvisFixture()

    const host = mountPlugins({
      definitions: fixture.entries,
      sessions: fixture.sessions,
      screen: fixture.screen,
      sessionSlots: fixture.slots,
    })

    host.release()

    return fixture
  }, modules)

  const status = page.getByRole("status").filter({ hasText: "Jarvis" })
  const orbs = page.locator(".jarvis-orb")
  await expect(status).toHaveText("Jarvis · Ready")
  await expect(orbs).toHaveCount(2)
  await expect(orbs.first()).toHaveCSS("width", "16px")
  await expect(orbs.last()).toHaveCSS("width", "16px")
  await fixture.evaluate((fixture) => fixture.run("write"))
  await expect(status).toHaveText("Jarvis · Editing files")
  await fixture.evaluate((fixture) => fixture.run("write", "completed"))
  await expect.poll(() => fixture.evaluate((fixture) => fixture.revealed)).toEqual(["hello.js"])
  await fixture.evaluate((fixture) => fixture.run("shell"))
  await expect(status).toHaveText("Jarvis · Running command")
  await expect.poll(() => fixture.evaluate((fixture) => fixture.opened)).toContain("terminal")
  await fixture.evaluate((fixture) => fixture.nested("write", "completed"))
  await expect.poll(() => fixture.evaluate((fixture) => fixture.revealed)).toEqual(["hello.js", "nested.js"])
  await fixture.evaluate((fixture) => {
    fixture.run("shell")
    fixture.failedCommand()
    fixture.finish("succeeded")
  })
  await expect(status).toHaveText("Jarvis · Needs attention")
  await expect(page.locator(".jarvis-orb")).toHaveCount(2)
})
