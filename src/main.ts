import { watchPhone } from './motion'
import type { Scene } from './scene'

const REST = { yaw: -0.24, pitch: 0.14 }
const POSE_SECONDS = 1.8 // how long the flat card takes to ease into REST
const PERSPECTIVE = 6 // camera distance, in card long-sides
const THICKNESS = 0.0055 // card thickness, in card long-sides
const TAP_SLOP = 6 // px a pointer may wander and still count as a tap
const SPIN_OFF = 3 * 2 * Math.PI // net spin one way that sends the card off the side of the screen
const SPIN_MEMORY = 4 // seconds for old spin to fade, so only fast spinning adds up
const GONE = { left: 0.7, returning: 2, back: 2.7 } // seconds: off screen, coming back, in place

const main = document.querySelector('main')!
const canvas = document.querySelector('canvas')!
const card = document.querySelector<HTMLElement>('.card')!
const back = document.querySelector<HTMLElement>('.back')!
const flipButton = document.querySelector<HTMLButtonElement>('.flip')!
const motionButton = document.querySelector<HTMLButtonElement>('.motion')!
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

let scene: Scene | undefined
let perspective = 0

// `turns` counts half-rotations: even shows the front, odd shows the back.
let turns = 0
const yaw = { value: 0, velocity: 0 }
const pitch = { value: 0, velocity: 0 }
// 0 is flat, 1 is the resting tilt. It only advances once WebGL is drawing and motion is welcome.
let posed = 0
let stopMotion: (() => void) | undefined // set while the phone's motion moves the card
const lean = { x: 0, y: 0 }
let gone = 0 // seconds since the card spun off, 0 while it is in place
let exit = 1 // 1 leaves to the right, -1 to the left
let slide = 0 // px right of its place
let spin = 0
let spunYaw = 0
let spunAt = 0

let drag: { id: number; x: number; y: number; startX: number; startY: number; time: number; moved: boolean } | undefined
let suppressClick = false
let frame = 0
let lastTime = 0

function draw() {
  card.style.transform = `translateX(${slide}px) rotateX(${pitch.value}rad) rotateY(${yaw.value}rad)`
  // The pointer acts as the light on the name. The lean is exaggerated, being too small to see otherwise.
  const shade = (base: number, angle: number) => String(Math.max(-1.5, Math.min(1.5, base + Math.sin(angle) * 10)))
  card.style.setProperty('--shade-x', shade(0.5, REST.yaw * tilt() - yaw.value))
  card.style.setProperty('--shade-y', shade(1, pitch.value - REST.pitch * tilt()))
  card.dataset.side = Math.cos(yaw.value) > 0 ? 'front' : 'back'
  scene?.render(yaw.value, pitch.value, slide)
}

function spring(axis: typeof yaw, target: number, dt: number) {
  axis.velocity += ((target - axis.value) * 70 - axis.velocity * 11) * dt
  axis.value += axis.velocity * dt
  return Math.abs(target - axis.value) < 0.0004 && Math.abs(axis.velocity) < 0.0004
}

// Only the front rests at a tilt. The back lies flat, because thin underlines look jagged at an angle.
// With the phone in charge there is none: a flat phone should show a flat card.
const tilt = () => (turns % 2 === 0 && !stopMotion ? posed * posed * (3 - 2 * posed) : 0)

function spinOff() {
  gone = 0.001
  exit = Math.sign(spin) // the way it is already turning
  spin = 0
  lean.x = lean.y = 0
  drag = undefined
  card.classList.remove('dragging')
}

// Spins away off one side, then slides in flat from the other.
function spinAway(dt: number) {
  const was = gone
  gone = reducedMotion.matches ? GONE.back : gone + dt
  if (gone < GONE.returning) {
    slide = exit * main.clientWidth * Math.min(1, gone / GONE.left) ** 2
    yaw.value += exit * 20 * dt
    return
  }
  if (was < GONE.returning) {
    turns = 0
    yaw.value = REST.yaw * tilt()
    pitch.value = REST.pitch * tilt()
    yaw.velocity = pitch.velocity = 0
  }
  const left = Math.max(0, (GONE.back - gone) / (GONE.back - GONE.returning))
  slide = -exit * main.clientWidth * left ** 3
  if (left > 0) return
  gone = slide = 0
  spunYaw = yaw.value
  if (back.contains(document.activeElement)) flip()
}

function tick(now: number) {
  frame = 0
  const dt = Math.min((now - lastTime) / 1000, 1 / 30)
  lastTime = now

  if (gone) {
    spinAway(dt)
    draw()
    wake()
    return
  }

  const posing = scene !== undefined && posed < 1 && !reducedMotion.matches
  if (posing) posed = Math.min(1, posed + dt / POSE_SECONDS)
  const yawTarget = turns * Math.PI + REST.yaw * tilt() + lean.x
  const pitchTarget = REST.pitch * tilt() + lean.y
  let settled = true
  if (!drag?.moved) {
    if (reducedMotion.matches) {
      yaw.value = yawTarget
      pitch.value = pitchTarget
      yaw.velocity = pitch.velocity = 0
    } else {
      const yawSettled = spring(yaw, yawTarget, dt)
      settled = spring(pitch, pitchTarget, dt) && yawSettled
    }
  }
  const fade = Math.exp((spunAt - now) / 1000 / SPIN_MEMORY)
  spin = reducedMotion.matches ? 0 : spin * fade + yaw.value - spunYaw
  spunYaw = yaw.value
  spunAt = now
  if (Math.abs(spin) > SPIN_OFF) spinOff()
  draw()
  if (!settled || posing || gone) wake()
}

function wake() {
  if (frame) return
  // After an idle spell the previous timestamp is stale, so start from one normal frame ago.
  if (performance.now() - lastTime > 100) lastTime = performance.now() - 16
  frame = requestAnimationFrame(tick)
}

function flip() {
  if (gone) return
  turns += 1
  wake()
}

function layout() {
  const { offsetWidth: width, offsetHeight: height } = card
  const long = Math.max(width, height)
  perspective = long * PERSPECTIVE
  // On the parent, not in the card's transform: WebKit draws the faces out of perspective with their outline otherwise.
  main.style.perspective = `${perspective}px`
  main.style.perspectiveOrigin = `${card.offsetLeft + width / 2}px ${card.offsetTop + height / 2}px`
  const thickness = long * THICKNESS
  card.style.setProperty('--thickness', `${thickness}px`)
  // Swipes move the card, not the page, unless zoom or large text has made the page taller than the screen.
  const scrolls = main.clientHeight > parseFloat(getComputedStyle(main).minHeight) + 1
  main.style.touchAction = scrolls ? 'pan-y pinch-zoom' : 'pinch-zoom'
  const rise = main.clientHeight / 2 - (card.offsetTop + height / 2)
  scene?.resize({ viewWidth: main.clientWidth, viewHeight: main.clientHeight, rise, width, height, thickness, perspective })
  draw()
}

flipButton.addEventListener('click', flip)

const phone = matchMedia('(pointer: coarse)').matches && 'DeviceMotionEvent' in window && 'DeviceOrientationEvent' in window

function offerMotion() {
  motionButton.hidden = !phone || reducedMotion.matches
}

function setMotion(on: boolean) {
  stopMotion?.()
  stopMotion = on
    ? watchPhone((x, y) => {
        // Small steps move the card itself, so it keeps up with the hand. A big jump still eases in.
        if (Math.abs(x - lean.x) < 0.1) yaw.value += x - lean.x
        if (Math.abs(y - lean.y) < 0.1) pitch.value += y - lean.y
        lean.x = x
        lean.y = y
        wake()
      }, flip)
    : undefined
  if (!on) lean.x = lean.y = 0
  motionButton.setAttribute('aria-pressed', String(on))
  wake()
}

// Off until asked for, so nothing moves or flips by accident.
motionButton.addEventListener('click', async () => {
  if (stopMotion) return setMotion(false)
  // iPhones ask permission first, and only straight from a tap, so both requests start before any waiting.
  const asks = [DeviceOrientationEvent, DeviceMotionEvent].map((sensor: any) => sensor.requestPermission?.() ?? 'granted')
  const granted = await Promise.all(asks).then(
    (answers) => answers.every((answer) => answer === 'granted'),
    () => false,
  )
  if (granted) return setMotion(!reducedMotion.matches)
  motionButton.setAttribute('aria-disabled', 'true')
  motionButton.title = 'Motion access was denied'
  motionButton.setAttribute('aria-label', motionButton.title)
})

offerMotion()

// Keyboard and screen reader users reach the links directly; the card turns to show what has focus.
back.addEventListener('focusin', () => {
  if (turns % 2 === 0) flip()
})

main.addEventListener('pointerdown', (event) => {
  suppressClick = false
  if (gone || drag || event.button !== 0 || (event.target as Element).closest('button')) return
  const { pointerId: id, clientX: x, clientY: y, timeStamp: time } = event
  drag = { id, x, y, startX: x, startY: y, time, moved: false }
})

main.addEventListener('pointermove', (event) => {
  if (drag?.id === event.pointerId) {
    if (!drag.moved) {
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < TAP_SLOP) return
      drag.moved = true
      main.setPointerCapture(event.pointerId)
      card.classList.add('dragging')
    }
    const radiansPerPixel = Math.PI / (card.offsetWidth * 1.1)
    const dx = (event.clientX - drag.x) * radiansPerPixel
    const dt = Math.max((event.timeStamp - drag.time) / 1000, 0.001)
    yaw.value += dx
    yaw.velocity += (dx / dt - yaw.velocity) * 0.4
    pitch.value = Math.max(-1.1, Math.min(1.1, pitch.value - (event.clientY - drag.y) * radiansPerPixel))
    pitch.velocity = 0
    drag.x = event.clientX
    drag.y = event.clientY
    drag.time = event.timeStamp
    wake()
  } else if (event.pointerType === 'mouse' && !reducedMotion.matches) {
    lean.x = (event.clientX / innerWidth - 0.5) * 0.12
    lean.y = (0.5 - event.clientY / innerHeight) * 0.1
    wake()
  }
})

function release(event: PointerEvent) {
  if (drag?.id !== event.pointerId) return
  if (drag.moved) {
    suppressClick = true
    // A pointer held still before release should not count as a throw.
    if (event.timeStamp - drag.time > 80) yaw.velocity = 0
    // Capped so a hard flick turns the card over once instead of spinning it back to the same side.
    const thrown = Math.max(-1.2, Math.min(1.2, yaw.velocity * 0.18))
    turns = Math.round((yaw.value + thrown - REST.yaw * tilt() - lean.x) / Math.PI)
  }
  drag = undefined
  card.classList.remove('dragging')
  wake()
}
main.addEventListener('pointerup', release)
main.addEventListener('pointercancel', release)

main.addEventListener(
  'click',
  (event) => {
    if (suppressClick && event.detail > 0) {
      suppressClick = false
      event.preventDefault()
      event.stopPropagation()
      return
    }
    const target = event.target as Element
    if (target.closest('.card') && !target.closest('a')) flip()
  },
  true,
)

document.documentElement.addEventListener('pointerleave', (event) => {
  // A lifted finger "leaves" too, and must not drop the phone's tilt.
  if (event.pointerType !== 'mouse') return
  lean.x = lean.y = 0
  wake()
})

reducedMotion.addEventListener('change', () => {
  offerMotion()
  if (reducedMotion.matches) setMotion(false)
  lean.x = lean.y = 0
  wake()
})

layout()
new ResizeObserver(layout).observe(main)

// The card already works as plain CSS 3D. WebGL adds the stock, the edge and the light.
try {
  const { createScene } = await import('./scene')
  scene = createScene(canvas)
  const root = document.documentElement.classList
  canvas.addEventListener('webglcontextlost', () => root.remove('gl'))
  canvas.addEventListener('webglcontextrestored', () => {
    root.add('gl')
    layout()
  })
  layout()
  root.add('gl')
  wake()
} catch (error) {
  scene = undefined
  console.warn('WebGL unavailable, keeping the CSS card.', error)
}
