import {
  ExtrudeGeometry,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  Scene as ThreeScene,
  ShaderMaterial,
  Shape,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three'

export interface Size {
  viewWidth: number
  viewHeight: number
  /** How far the card sits above the middle of the view. */
  rise: number
  width: number
  height: number
  thickness: number
  perspective: number
}

export interface Scene {
  resize(size: Size): void
  render(yaw: number, pitch: number, slide: number): void
}

// Key light direction, pointing from the card up and to the left, towards the viewer.
const LIGHT = new Vector3(-0.45, 0.75, 0.9).normalize()

const common = /* glsl */ `
  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }

  // Pure blue into dawn: blue, pink, peach, lemon, ice, and round again.
  vec3 dawn(float t) {
    vec3 stops[6] = vec3[6](
      vec3(0.0, 0.0, 1.0), vec3(1.0, 0.36, 0.66), vec3(1.0, 0.62, 0.4),
      vec3(1.0, 0.88, 0.42), vec3(0.62, 0.9, 1.0), vec3(0.2, 0.46, 1.0)
    );
    t = fract(t) * 6.0;
    int i = int(t);
    vec3 a = stops[i], b = stops[(i + 1) % 6];
    // Mix in approximate linear light so the midpoints stay luminous.
    return sqrt(mix(a * a, b * b, smoothstep(0.0, 1.0, fract(t))));
  }
`

const cardVertex = /* glsl */ `
  varying vec3 vLocal;
  varying vec3 vWorld;
  varying vec3 vFlat;
  void main() {
    vLocal = position;
    vFlat = normal;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

const cardFragment = /* glsl */ `
  uniform vec3 size;
  uniform float radius;
  uniform vec3 light;
  uniform mat4 modelMatrix;
  varying vec3 vLocal;
  varying vec3 vWorld;
  varying vec3 vFlat;
  ${common}

  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }

  void main() {
    vec3 view = normalize(cameraPosition - vWorld);
    vec2 halfSize = size.xy * 0.5;
    float unit = max(size.x, size.y);
    mat3 turn = mat3(modelMatrix);
    vec3 color;

    if (abs(vFlat.z) > 0.5) {
      vec3 normal = turn * vec3(0.0, 0.0, sign(vFlat.z));
      float fibre = noise(vLocal.xy * vec2(0.35, 0.9)) * 0.6 + noise(vLocal.yx * 1.7) * 0.4;
      float sheen = pow(max(dot(normalize(light + view), normal), 0.0), 14.0);
      color = vec3(0.965, 0.965, 0.957) * (0.93 + 0.055 * max(dot(normal, light), 0.0));
      color += sheen * 0.03 + (fibre - 0.5) * 0.014;
      // The painted edge bleeds a hair of colour into the stock.
      vec2 inset = halfSize - abs(vLocal.xy);
      float rim = exp(-min(inset.x, inset.y) / (unit * 0.0022));
      color = mix(color, color * dawn(dot(vLocal.xy, vec2(0.5, 0.8)) / unit + normal.x * 0.5), rim * 0.22);
    } else {
      vec2 q = abs(vLocal.xy) - (halfSize - radius);
      vec2 outward = q.x > 0.0 && q.y > 0.0 ? normalize(q) : (q.x > q.y ? vec2(1, 0) : vec2(0, 1));
      vec3 localNormal = vec3(outward * sign(vLocal.xy), 0.0);
      vec3 normal = turn * localNormal;
      vec3 tangent = turn * vec3(-localNormal.y, localNormal.x, 0.0);
      vec3 bounce = reflect(-view, normal);
      float across = vLocal.z / size.z;

      float hue = dot(vLocal.xy, vec2(0.42, -0.55)) / unit + bounce.x * 0.38 + bounce.y * 0.3 + across * 0.1;
      color = dawn(hue + 0.06);

      // Brushed highlight: it slides along the edge as the card tilts.
      vec3 lamp = normalize(light * unit * 1.1 - vWorld);
      float along = dot(normalize(lamp + view), tangent);
      float glint = exp(-along * along * 520.0);
      float halo = exp(-along * along * 40.0);
      color = mix(color, vec3(1.0), glint * 0.9);
      color += halo * 0.1;
      // Cut corners of the stock catch a thin line of light.
      color = mix(color, vec3(1.0), smoothstep(0.4, 0.5, abs(across)) * 0.35);
      // Thinner than a pixel, the edge would break into dashes, so it fades into the stock instead.
      float pixels = size.z / max(length(vec2(dFdx(vLocal.z), dFdy(vLocal.z))), 1e-4);
      color = mix(vec3(0.93), color, smoothstep(0.3, 1.5, pixels));
    }
    color += (hash(gl_FragCoord.xy) - 0.5) / 160.0;
    gl_FragColor = vec4(color, 1.0);
  }
`

const groundVertex = /* glsl */ `
  varying vec2 vPoint;
  varying float vHeight;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPoint = world.xy;
    gl_Position = projectionMatrix * viewMatrix * world;
    vHeight = gl_Position.y / gl_Position.w; // -1 at the bottom of the screen, 1 at the top
  }
`

const groundFragment = /* glsl */ `
  uniform vec2 centre;
  uniform vec2 axisX;
  uniform vec2 axisY;
  uniform vec2 halfSize;
  uniform float unit;
  uniform float hue;
  varying vec2 vPoint;
  varying float vHeight;
  ${common}

  float cross2(vec2 a, vec2 b) { return a.x * b.y - a.y * b.x; }
  // Coverage of a slab of half-width w after a soft blur, at distance d from its middle.
  float slab(float d, float w, float blur) {
    return 0.5 * (tanh((d + w) / blur) - tanh((d - w) / blur));
  }

  void main() {
    vec2 p = vPoint / unit;
    vec3 page = vec3(0.89, 0.894, 0.894);
    vec3 color = page + 0.035 * smoothstep(1.3, 0.0, length(p - vec2(-0.35, 0.4)));

    // The shadow is a parallelogram, so blurring its two slabs keeps it smooth with no creases.
    vec2 away = vPoint - centre;
    float area = cross2(axisX, axisY);
    float lengthX = max(length(axisX), 1e-3), lengthY = max(length(axisY), 1e-3);
    vec2 reach = abs(area) / vec2(lengthY, lengthX);
    vec2 along = vec2(cross2(away, axisY) / lengthY, cross2(axisX, away) / lengthX) * (area < 0.0 ? -1.0 : 1.0);
    vec2 blur = vec2(unit * 0.13);
    float shadow = slab(along.x, reach.x, blur.x) * slab(along.y, reach.y, blur.y);
    float wide = slab(along.x, reach.x, blur.x * 1.5) * slab(along.y, reach.y, blur.y * 1.5);
    color *= 1.0 - shadow * 0.1;

    // Light off the lower edge lands in the penumbra, in the colour that edge is showing.
    vec2 local = clamp(along / max(reach, vec2(1e-3)), -1.4, 1.4) * halfSize / unit;
    float penumbra = 4.0 * wide * (1.0 - wide);
    float below = smoothstep(0.25, -0.35, dot(away / unit, normalize(vec2(-0.35, 1.0))));
    color = mix(color, color * mix(vec3(1.0), dawn(dot(local, vec2(0.42, -0.55)) + hue), 0.5), penumbra * below * 0.08);

    // Phone browsers paint their bars in the flat page colour, so end on exactly that where they meet.
    color = mix(color, page, smoothstep(0.7, 1.0, abs(vHeight)));

    color += (hash(gl_FragCoord.xy) - 0.5) / 110.0;
    gl_FragColor = vec4(color, 1.0);
  }
`

export function createScene(canvas: HTMLCanvasElement): Scene {
  const renderer = new WebGLRenderer({ canvas, antialias: true })
  // Throwing from the first render lets the page keep its CSS card instead of showing nothing.
  renderer.debug.onShaderError = () => {
    throw new Error('Shader failed to compile')
  }
  const scene = new ThreeScene()
  const camera = new PerspectiveCamera()

  const cardMaterial = new ShaderMaterial({
    vertexShader: cardVertex,
    fragmentShader: cardFragment,
    uniforms: { size: { value: new Vector3() }, radius: { value: 0 }, light: { value: LIGHT } },
  })
  const groundMaterial = new ShaderMaterial({
    vertexShader: groundVertex,
    fragmentShader: groundFragment,
    uniforms: {
      centre: { value: new Vector2() },
      axisX: { value: new Vector2() },
      axisY: { value: new Vector2() },
      halfSize: { value: new Vector2() },
      unit: { value: 1 },
      hue: { value: 0 },
    },
  })

  const card = new Mesh(new ExtrudeGeometry(), cardMaterial)
  const ground = new Mesh(new PlaneGeometry(), groundMaterial)
  scene.add(ground, card)

  // World units are CSS pixels at the card's plane, so the mesh lines up with the DOM faces.
  let size: Size
  const axis = new Vector3()

  // Slide a vector along the light until it lies in the ground plane.
  const cast = (target: Vector2, v: Vector3, drop: number) => {
    const fall = ((v.z + drop) / LIGHT.z) * 0.55
    target.set(v.x - LIGHT.x * fall, v.y - LIGHT.y * fall)
  }

  return {
    resize(next) {
      size = next
      const { viewWidth, viewHeight, rise, width, height, thickness, perspective } = size
      const unit = Math.max(width, height)

      renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
      renderer.setSize(viewWidth, viewHeight, false)
      camera.fov = (2 * Math.atan(viewHeight / 2 / perspective) * 180) / Math.PI
      camera.aspect = viewWidth / viewHeight
      camera.near = perspective / 10
      camera.far = perspective * 3
      camera.position.z = perspective
      // Shift the lens rather than the camera, so the perspective stays centred on the card as in CSS.
      camera.setViewOffset(viewWidth, viewHeight, 0, rise, viewWidth, viewHeight)

      const radius = unit * 0.007
      const x = width / 2
      const y = height / 2
      const shape = new Shape()
        .moveTo(-x + radius, -y)
        .lineTo(x - radius, -y)
        .absarc(x - radius, -y + radius, radius, -Math.PI / 2, 0)
        .lineTo(x, y - radius)
        .absarc(x - radius, y - radius, radius, 0, Math.PI / 2)
        .lineTo(-x + radius, y)
        .absarc(-x + radius, y - radius, radius, Math.PI / 2, Math.PI)
        .lineTo(-x, -y + radius)
        .absarc(-x + radius, -y + radius, radius, Math.PI, Math.PI * 1.5)
      card.geometry.dispose()
      card.geometry = new ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 8 })
      card.geometry.translate(0, 0, -thickness / 2)
      cardMaterial.uniforms.size.value.set(width, height, thickness)
      cardMaterial.uniforms.radius.value = radius

      ground.position.z = -unit * 0.62
      const reach = (perspective - ground.position.z) / perspective
      ground.scale.set(viewWidth * reach, (viewHeight + Math.abs(rise) * 2) * reach, 1)
      groundMaterial.uniforms.unit.value = unit
      groundMaterial.uniforms.halfSize.value.set(width / 2, height / 2)
    },

    render(yaw, pitch, slide) {
      // CSS has y pointing down, so rotation about x changes sign.
      card.rotation.set(-pitch, yaw, 0)
      card.position.x = slide
      card.updateMatrixWorld()
      const { centre, axisX, axisY, hue } = groundMaterial.uniforms
      cast(centre.value, card.position, -ground.position.z)
      cast(axisX.value, axis.set(size.width / 2, 0, 0).applyQuaternion(card.quaternion), 0)
      cast(axisY.value, axis.set(0, size.height / 2, 0).applyQuaternion(card.quaternion), 0)
      // Same formula as the edge shader, for the lower edge seen straight on.
      axis.set(0, -1, 0).applyQuaternion(card.quaternion)
      hue.value = 2 * axis.z * (axis.x * 0.38 + axis.y * 0.3) + 0.06
      renderer.render(scene, camera)
    },
  }
}
