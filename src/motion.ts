const MOST = 1.1 // radians, as far as a drag tips it, so the card never turns edge-on
const JOLT = 15 // m/s², gravity removed: more than walking or a light knock
const JOLT_GAP = 500 // ms within which a jolt back the other way makes a shake
const SHAKE_REST = 1000 // ms before another shake counts
const RAD = Math.PI / 180

const clamp = (angle: number) => Math.max(-MOST, Math.min(MOST, angle))

/** Reports how far the phone has turned from the way it was first held, and when it is shaken. Returns a stop function. */
export function watchPhone(tilt: (x: number, y: number) => void, shake: () => void) {
  let flat: { yaw: number; pitch: number; screen: number } | undefined
  let jolt = { x: 0, y: 0, z: 0, time: -Infinity }
  let shaken = -Infinity

  function orient({ beta, gamma }: DeviceOrientationEvent) {
    if (beta === null || gamma === null) return
    // Work from where "up" points on the screen: beta and gamma themselves jump when the phone is held upright.
    const turned = screen.orientation?.angle ?? 0
    const [cos, sin] = [Math.cos(turned * RAD), Math.sin(turned * RAD)]
    const x = -Math.cos(beta * RAD) * Math.sin(gamma * RAD)
    const y = Math.sin(beta * RAD)
    const yaw = Math.asin(Math.max(-1, Math.min(1, x * cos - y * sin)))
    const pitch = Math.atan2(x * sin + y * cos, Math.cos(beta * RAD) * Math.cos(gamma * RAD))
    // The first reading, straight after the tap, counts as flat. Turning the screen takes it again.
    if (flat?.screen !== turned) flat = { yaw, pitch, screen: turned }
    // "Up" moves less for a left or right turn the further the phone is held from level, and backwards
    // when the screen faces down, as it does for someone lying on their back. Make up for both.
    const level = Math.cos(flat.pitch)
    const facing = (level < 0 ? -1 : 1) * Math.max(0.5, Math.abs(level))
    const tipped = pitch - flat.pitch
    tilt(clamp((yaw - flat.yaw) / facing), clamp(Math.atan2(Math.sin(tipped), Math.cos(tipped))))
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
