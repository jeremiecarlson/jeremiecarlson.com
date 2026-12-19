import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const card = (page: Page) => page.locator('.card')
const showing = (page: Page, side: 'front' | 'back') => expect(card(page)).toHaveAttribute('data-side', side)

// Still for several samples in a row: on a slow machine one frame can outlast a single sample.
async function settle(page: Page) {
  let last: string | null = null
  let still = 0
  await expect(async () => {
    const now = await card(page).getAttribute('style')
    still = now === last ? still + 1 : 0
    last = now
    expect(still).toBeGreaterThanOrEqual(4)
  }).toPass({ intervals: [150] })
}

async function open(page: Page) {
  // Wait for the WebGL chunk too, so the full card is what gets tested.
  await page.goto('/', { waitUntil: 'networkidle' })
  await expect(page.locator('html')).toHaveClass(/live/)
  await settle(page)
}

async function dragBy(page: Page, dx: number) {
  const { width, height } = page.viewportSize()!
  await page.mouse.move(width / 2, height / 2)
  await page.mouse.down()
  await page.mouse.move(width / 2 + dx, height / 2, { steps: 12 })
  await page.mouse.up()
  await settle(page)
}

test('has no detectable WCAG A/AA violations on either side', async ({ page }) => {
  // Scan a card at rest: mid-turn, every target is briefly foreshortened.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  const scan = () =>
    new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
  expect((await scan()).violations).toEqual([])
  await page.getByRole('button', { name: 'Flip card' }).click()
  await showing(page, 'back')
  await settle(page)
  expect((await scan()).violations).toEqual([])
})

test('every link has a real destination', async ({ page }) => {
  await page.goto('/')
  for (const link of await page.getByRole('link').all()) {
    expect(await link.getAttribute('href')).not.toContain('TODO')
  }
})

test('search and share metadata is valid and its files exist', async ({ page, request }) => {
  await page.goto('/')
  const image = await page.locator('meta[property="og:image"]').getAttribute('content')
  for (const path of [new URL(image!).pathname, '/favicon.svg', '/apple-touch-icon.png']) {
    const response = await request.get(path)
    expect(response.headers()['content-type']).toContain('image/')
  }
  const person = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!)
  // sameAs is for profile pages only: not the mailto link or the contact file.
  const profiles = await page.getByRole('link').evaluateAll((all) =>
    all.map((link) => link.getAttribute('href')!).filter((href) => href.startsWith('https://')),
  )
  expect(profiles.length).toBeGreaterThan(0)
  expect(person.sameAs).toEqual(profiles)
})

test('the email link and the saved contact agree', async ({ page, request }) => {
  await page.goto('/')
  const mailto = await page.getByRole('link', { name: 'Email' }).getAttribute('href')
  expect(mailto).toBe('mailto:findme@jeremiecarlson.com')
  const response = await request.get((await page.getByRole('link', { name: 'Save contact' }).getAttribute('href'))!)
  expect(response.status()).toBe(200)
  const body = await response.text()
  expect(body).toMatch(/^BEGIN:VCARD\r\n/)
  expect(body).toMatch(/\r\nEND:VCARD\r\n$/)
  expect(body).not.toMatch(/[^\r]\n/)
  expect(body).toContain(`EMAIL;TYPE=INTERNET:${mailto!.slice('mailto:'.length)}\r\n`)
})

const FLAT = /rotateX\(0rad\) rotateY\(0rad\)/

test('the card starts flat and eases into its tilt', async ({ page }) => {
  await page.addInitScript(() => {
    const poses: string[] = ((window as any).poses = [])
    new MutationObserver(() => {
      const pose = document.querySelector<HTMLElement>('.card')?.style.transform
      if (pose && pose !== poses.at(-1)) poses.push(pose)
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['style'] })
  })
  await page.goto('/')
  // Headless browsers on CI may have no WebGL, and then staying flat is correct.
  const hasWebGL = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))
  test.skip(!hasWebGL, 'no WebGL in this browser')
  await expect(page.locator('html')).toHaveClass(/gl/)
  await expect(card(page)).not.toHaveAttribute('style', FLAT)
  await settle(page)
  const poses: string[] = await page.evaluate(() => (window as any).poses)
  expect(poses[0]).toMatch(FLAT)
  const yaws = poses.map((pose) => Number(pose.match(/rotateY\((.+?)rad/)![1]))
  const steps = yaws.slice(1).map((yaw, i) => Math.abs(yaw - yaws[i]))
  expect(Math.max(...steps)).toBeLessThan(0.03)
})

test('shows the plain page if the main script fails to load', async ({ page }) => {
  await page.route('**/assets/*.js', (route) => route.abort())
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Jeremie Carlson' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'LinkedIn' })).toBeVisible()
})

test('only the side facing you is drawn, at the same size in every browser', async ({ page }) => {
  await open(page)
  await expect(page.locator('.front')).toHaveCSS('opacity', '1')
  await expect(page.locator('.back')).toHaveCSS('opacity', '0')
  const share = await page.evaluate(() => {
    const range = document.createRange()
    range.selectNodeContents(document.querySelector('h1')!)
    return range.getBoundingClientRect().width / document.querySelector('.card')!.getBoundingClientRect().width
  })
  expect(share).toBeGreaterThan(0.61)
  expect(share).toBeLessThan(0.73)
})

test('focusing a link turns the card to show it', async ({ page }) => {
  await open(page)
  await showing(page, 'front')
  await page.getByRole('link', { name: 'GitHub' }).focus()
  await showing(page, 'back')
  await settle(page)
  // The link is really on top at its own position, not mirrored or covered.
  const onTop = await page.getByRole('link', { name: 'GitHub' }).evaluate((link) => {
    const { x, y, width, height } = link.getBoundingClientRect()
    return document.elementFromPoint(x + width / 2, y + height / 2) === link
  })
  expect(onTop).toBe(true)
})

test('the back rests flat', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Flip card' }).press('Enter')
  await showing(page, 'back')
  await settle(page)
  const [pitch, yaw] = (await card(page).getAttribute('style'))!.match(/-?[\d.e-]+(?=rad)/g)!.map(Number)
  expect(Math.abs(pitch)).toBeLessThan(0.002)
  expect(Math.abs(Math.sin(yaw))).toBeLessThan(0.002)
})

test('each link is clickable evenly around its word', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  await page.getByRole('button', { name: 'Flip card' }).press('Enter')
  await showing(page, 'back')
  for (const link of await page.getByRole('link').all()) {
    const [above, below, left, right] = await link.evaluate((a) => {
      const range = document.createRange()
      range.selectNodeContents(a)
      const [box, word] = [a.getBoundingClientRect(), range.getBoundingClientRect()]
      return [word.top - box.top, box.bottom - word.bottom, word.left - box.left, box.right - word.right]
    })
    expect(Math.abs(above - below)).toBeLessThan(2)
    expect(Math.abs(left - right)).toBeLessThan(2)
    expect(Math.min(above, below, left, right)).toBeGreaterThan(8)
  }
})

test('the button, a tap and a swipe all flip the card, a nudge does not', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Flip card' }).press('Enter')
  await showing(page, 'back')
  await settle(page)
  const { width, height } = page.viewportSize()!
  await page.mouse.click(width / 2, height / 2)
  await showing(page, 'front')
  await settle(page)
  await dragBy(page, 30)
  await showing(page, 'front')
  await dragBy(page, 400)
  await showing(page, 'back')
})

for (const [width, height] of [[390, 664], [320, 460], [740, 330], [568, 290], [1280, 720]]) {
  test(`at ${width}x${height} the page fits, so swipes only move the card`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await open(page)
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0)
    await expect(page.locator('main')).toHaveCSS('touch-action', 'pinch-zoom')
  })
}

test('swipes scroll the page when zoom makes it taller than the screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 256 })
  await open(page)
  await expect(page.locator('main')).toHaveCSS('touch-action', 'pan-y pinch-zoom')
})

test('reduced motion flips at once and ignores the cursor', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  const rest = await card(page).getAttribute('style')
  expect(rest).toMatch(FLAT)
  await page.mouse.move(50, 50)
  await page.waitForTimeout(100)
  expect(await card(page).getAttribute('style')).toBe(rest)
  await page.getByRole('button', { name: 'Flip card' }).press('Enter')
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await showing(page, 'back')
  const flipped = await card(page).getAttribute('style')
  await page.waitForTimeout(100)
  expect(await card(page).getAttribute('style')).toBe(flipped)
})

// Far more flips than anyone could tap, all at once.
const spinHard = (page: Page) =>
  page.getByRole('button', { name: 'Flip card' }).evaluate((button: HTMLElement) => {
    for (let i = 0; i < 100; i++) button.click()
  })

test('spinning hard sends the card off to the right, and it comes back', async ({ page }) => {
  await open(page)
  await spinHard(page)
  await expect(card(page)).not.toBeInViewport()
  await expect(card(page)).toHaveAttribute('style', /translateX\([1-9]\d{2}/)
  // A link focused while it is away is facing you when it returns.
  await page.getByRole('link', { name: 'GitHub' }).focus()
  await expect(card(page)).toBeInViewport({ ratio: 0.999, timeout: 20_000 }) // WebKit rounds just short of 1
  await showing(page, 'back')
  await settle(page)
})

test('reduced motion never spins the card off', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  await spinHard(page)
  await settle(page)
  await expect(card(page)).toHaveAttribute('style', /translateX\(0px\)/)
})

test('still works as a CSS card without WebGL', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null
  })
  await open(page)
  await expect(page.locator('html')).not.toHaveClass(/gl/)
  await expect(card(page)).toHaveAttribute('style', FLAT)
  await page.getByRole('button', { name: 'Flip card' }).click()
  await showing(page, 'back')
})

test('shows everything without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Jeremie Carlson' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'LinkedIn' })).toBeVisible()
  await context.close()
})

for (const [name, width, height, rootSize] of [
  ['400% zoom', 320, 256, '100%'],
  ['a small phone', 320, 568, '100%'],
  ['doubled text size', 1280, 720, '200%'],
  ['doubled text size on a phone', 390, 844, '200%'],
] as const) {
  test(`text fits the card at ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    await page.addStyleTag({ content: `html { font-size: ${rootSize} }` })
    const overflow = await page.locator('.face').evaluateAll((faces) =>
      faces.map((face) => [face.scrollWidth - face.clientWidth, face.scrollHeight - face.clientHeight]),
    )
    for (const [x, y] of overflow) {
      expect(x).toBeLessThanOrEqual(1)
      expect(y).toBeLessThanOrEqual(1)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
}

// Desktop browsers have no motion sensors, so stand in for a phone and send the readings by hand.
async function openOnPhone(page: Page, permission = 'granted') {
  await page.addInitScript((permission) => {
    const real = window.matchMedia.bind(window)
    window.matchMedia = (query) => real(query === '(pointer: coarse)' ? 'all' : query)
    for (const name of ['DeviceMotionEvent', 'DeviceOrientationEvent']) {
      const sensor = class extends Event {}
      Object.assign(sensor, { requestPermission: async () => permission })
      Object.defineProperty(window, name, { value: sensor, configurable: true })
    }
  }, permission)
  await open(page)
}

const sense = (page: Page, type: string, reading: object) =>
  page.evaluate(([type, reading]) => void dispatchEvent(Object.assign(new Event(type), reading)), [type, reading] as const)
const jolt = (page: Page, x: number) => sense(page, 'devicemotion', { acceleration: { x, y: 0, z: 0 } })
const motionButton = (page: Page) => page.getByRole('button', { name: 'Move the card with your phone' })
// Pitch and yaw, in radians.
const pose = async (page: Page) =>
  (await card(page).getAttribute('style'))!.match(/-?[\d.e-]+(?=rad)/g)!.map(Number)
const tip = async (page: Page, beta: number, gamma: number) => {
  await sense(page, 'deviceorientation', { beta, gamma })
  await settle(page)
  return pose(page)
}

test('there is no motion button on desktop', async ({ page }) => {
  await open(page)
  await expect(page.locator('.motion')).toBeHidden()
})

test('once turned on, tipping the phone tilts the card and shaking flips it', async ({ page }) => {
  await openOnPhone(page)
  await expect(motionButton(page)).toHaveAttribute('aria-pressed', 'false')
  await jolt(page, 20)
  await jolt(page, -20)
  await settle(page)
  await showing(page, 'front')

  await motionButton(page).click()
  await expect(motionButton(page)).toHaveAttribute('aria-pressed', 'true')

  // Turned on with the phone flat: from there it matches degree for degree, and stops short of edge-on.
  for (const [beta, gamma, pitch, yaw] of [
    [0, 0, 0, 0],
    [0, 30, 0, -Math.PI / 6],
    [90, 0, 1.1, 0],
    [45, 0, Math.PI / 4, 0],
  ]) {
    const [atPitch, atYaw] = await tip(page, beta, gamma)
    expect(atPitch).toBeCloseTo(pitch, 2)
    expect(atYaw).toBeCloseTo(yaw, 2)
  }
  // A small movement is followed at once, with no spring to catch up.
  await sense(page, 'deviceorientation', { beta: 49, gamma: 0 })
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  expect((await pose(page))[0]).toBeCloseTo((49 * Math.PI) / 180, 2)

  // One knock is not a shake.
  await jolt(page, 20)
  await settle(page)
  await showing(page, 'front')
  // There and back, sent together so that a slow machine can't pull them apart.
  await page.evaluate(() => {
    for (const x of [20, -20]) dispatchEvent(Object.assign(new Event('devicemotion'), { acceleration: { x, y: 0, z: 0 } }))
  })
  await showing(page, 'back')

  await motionButton(page).click()
  await expect(motionButton(page)).toHaveAttribute('aria-pressed', 'false')
  await settle(page)
  const [pitch, yaw] = await pose(page)
  expect(Math.abs(pitch)).toBeLessThan(0.002)
  expect(Math.abs(Math.sin(yaw))).toBeLessThan(0.002)
})

for (const [posture, held] of [
  ['upright-ish', 45],
  ['overhead, lying down', 150],
] as const) {
  test(`however the phone is held when turned on counts as flat: ${posture}`, async ({ page }) => {
    await openOnPhone(page)
    await motionButton(page).click()
    for (const angle of await tip(page, held, 0)) expect(angle).toBeCloseTo(0, 2)
    expect((await tip(page, held + 20, 0))[0]).toBeCloseTo(0.35, 1)
    expect((await tip(page, held, 20))[1]).toBeCloseTo(-0.35, 1)
  })
}

test('the motion button says when access is denied', async ({ page }) => {
  await openOnPhone(page, 'denied')
  await motionButton(page).click()
  await expect(page.getByRole('button', { name: 'Motion access was denied' })).toHaveAttribute('aria-pressed', 'false')
})

test('the motion button passes WCAG checks, and reduced motion removes it', async ({ page }) => {
  await openOnPhone(page)
  await motionButton(page).click()
  await settle(page)
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.locator('.motion')).toBeHidden()
})
