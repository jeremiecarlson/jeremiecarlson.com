const GAIN = 0.7 // how far the card turns for each radian the phone tips
const MOST = 0.2 // radians
const RECENTRE = 0.01 // share of the way per reading that "level" follows how the phone is held
const JOLT = 15 // m/s², gravity removed: more than walking or a light knock
const JOLT_GAP = 500 // ms within which a jolt back the other way makes a shake
const SHAKE_REST = 1000 // ms before another shake counts
const RAD = Math.PI / 180

const clamp = (angle: number) => Math.max(-MOST, Math.min(MOST, angle * GAIN))

/** Reports how far the phone has tipped from the way it is held, and when it is shaken. Returns a stop function. */
export function watchPhone(tilt: (x: number, y: number) => void, shake: () => void) {
  let level: { roll: number; pitch: number; screen: number } | undefined
  let jolt = { x: 0, y: 0, z: 0, time: -Infinity }
  let shaken = -Infinity

  function orient({ beta, gamma }: DeviceOrientationEvent) {
    if (beta === null || gamma === null) return
    // Work from where "up" points on the screen: beta and gamma themselves jump when the phone is held upright.
    const turned = screen.orientation?.angle ?? 0
    const [cos, sin] = [Math.cos(turned * RAD), Math.sin(turned * RAD)]
    const x = -Math.cos(beta * RAD) * Math.sin(gamma * RAD)
    const y = Math.sin(beta * RAD)
    const roll = Math.asin(Math.max(-1, Math.min(1, x * cos - y * sin)))
    const pitch = Math.atan2(x * sin + y * cos, Math.cos(beta * RAD) * Math.cos(gamma * RAD))
    if (level?.screen !== turned) level = { roll, pitch, screen: turned }
    level.roll += (roll - level.roll) * RECENTRE
    level.pitch += (pitch - level.pitch) * RECENTRE
    tilt(clamp(roll - level.roll), clamp(pitch - level.pitch))
  }

  function move({ acceleration, timeStamp: time }: DeviceMotionEvent) {
    const x = acceleration?.x ?? 0
    const y = acceleration?.y ?? 0
    const z = acceleration?.z ?? 0
    if (Math.hypot(x, y, z) < JOLT) return
    const back = x * jolt.x + y * jolt.y + z * jolt.z < 0 && time - jolt.time < JOLT_GAP
    jolt = { x, y, z, time }
    if (!back || time - shaken < SHAKE_REST) return
    shaken = time
    shake()
  }

  addEventListener('deviceorientation', orient)
  addEventListener('devicemotion', move)
  return () => {
    removeEventListener('deviceorientation', orient)
    removeEventListener('devicemotion', move)
  }
}
