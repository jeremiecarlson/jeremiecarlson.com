// Photographs the real card, mid-turn so its edge catches the light, and saves it as the share image.
import { chromium } from '@playwright/test'
import { createServer } from 'vite'

const server = await createServer({ server: { port: 5198 } })
await server.listen()
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 2 })

await page.goto(server.resolvedUrls.local[0])
await page.addStyleTag({
  content: '.live button { display: none } main { padding-block: 0 40px !important } .card { --w: 740px !important }',
})
await page.waitForSelector('.gl')
await page.evaluate(() => dispatchEvent(new Event('resize')))
await page.waitForTimeout(4000) // fade in and settle into the resting tilt

await page.mouse.move(700, 300)
await page.mouse.down()
await page.mouse.move(655, 270, { steps: 10 })
await page.waitForTimeout(400)
await page.screenshot({ path: 'public/og.png', scale: 'css' })

await browser.close()
await server.close()
console.log('Saved public/og.png')
