import { Html, Line, OrbitControls } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { DOMAIN_KEYS, DOMAINS, othersOf } from '../../api/client'
import type { DomainKey } from '../../api/client'
import type { DomainView, LinkView, Pulse } from './federation'
import { SAT } from './federation'

// ---- colours ----------------------------------------------------------------

// three.js needs real colours, not CSS variables: read them once from :root.
const cache = new Map<string, string>()
function css(value: string): string {
  const m = /^var\((--[\w-]+)\)$/.exec(value.trim())
  if (!m) return value
  const hit = cache.get(m[1])
  if (hit) return hit
  const v = getComputedStyle(document.documentElement).getPropertyValue(m[1]).trim() || '#888888'
  cache.set(m[1], v)
  return v
}

const status = (ok: boolean | undefined) =>
  css(ok === undefined ? 'var(--color-faint)' : ok ? 'var(--color-ok)' : 'var(--color-bad)')

// ---- geometry ---------------------------------------------------------------

const ORBIT_R = 2.15
const CORE_R = 1.05

// Domains sit on a ring in the floor plane, first one on the left. With two
// domains that is simply left and right; each extra domain widens the ring so
// neighbours never crowd each other.
const N = DOMAIN_KEYS.length
const RING_R = N === 2 ? 4.2 : Math.max(4.8, 2.9 / Math.sin(Math.PI / N))
const ANGLE: Record<DomainKey, number> = Object.fromEntries(
  DOMAIN_KEYS.map((k, i) => [k, Math.PI + (2 * Math.PI * i) / N]),
)
const CENTER: Record<DomainKey, THREE.Vector3> = Object.fromEntries(
  DOMAIN_KEYS.map((k) => {
    const v = new THREE.Vector3(RING_R * Math.cos(ANGLE[k]), 0, RING_R * Math.sin(ANGLE[k]))
    return [k, new THREE.Vector3(Math.abs(v.x) < 1e-9 ? 0 : v.x, 0, Math.abs(v.z) < 1e-9 ? 0 : v.z)]
  }),
)

/**
 * One arc per ordered pair. For each pair, the direction from the domain
 * listed first arcs over the top and the reverse arcs underneath, so the two
 * directions between the same domains never overlap from any angle.
 */
function makeCurve(from: DomainKey, to: DomainKey): THREE.CubicBezierCurve3 {
  const a = CENTER[from]
  const b = CENTER[to]
  const dir = b.clone().sub(a)
  const dist = dir.length()
  dir.normalize()
  const up = new THREE.Vector3(0, DOMAIN_KEYS.indexOf(from) < DOMAIN_KEYS.indexOf(to) ? 1 : -1, 0)
  const start = a.clone().addScaledVector(dir, CORE_R * 1.45).addScaledVector(up, 0.45)
  const end = b.clone().addScaledVector(dir, -CORE_R * 1.45).addScaledVector(up, 0.45)
  const lift = up.clone().multiplyScalar(dist * 0.27)
  return new THREE.CubicBezierCurve3(start, start.clone().lerp(end, 0.3).add(lift), start.clone().lerp(end, 0.7).add(lift), end)
}

const CURVES: Record<string, THREE.CubicBezierCurve3> = Object.fromEntries(
  DOMAIN_KEYS.flatMap((from) => othersOf(from).map((to) => [`${from}>${to}`, makeCurve(from, to)])),
)
const curveOf = (from: DomainKey, to: DomainKey) => CURVES[`${from}>${to}`]

/** Per-link labels fit two domains; beyond that the page shows a trust matrix. */
const LINK_LABELS = N === 2

const reducedMotion =
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// ---- labels -----------------------------------------------------------------

function Label({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`pointer-events-none select-none whitespace-nowrap text-center leading-tight ${className}`}>
      {children}
    </div>
  )
}

// ---- a domain: core, wire shell, orbiting services --------------------------

function Satellites({ d, view }: { d: DomainKey; view: DomainView }) {
  const group = useRef<THREE.Group>(null)
  useFrame((_, dt) => {
    if (group.current && !reducedMotion) group.current.rotation.y += dt * 0.12
  })
  return (
    // Tilted orbit plane, mirrored per domain so both lean outwards.
    // Tilted orbit plane, turned to face outward from the ring's centre.
    <group rotation={[0, -ANGLE[d], 0]}>
    <group rotation={[0.42, 0, -0.18]}>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[ORBIT_R, 0.008, 8, 120]} />
        <meshBasicMaterial color={css(DOMAINS[d].color)} transparent opacity={0.35} />
      </mesh>
      <group ref={group}>
        {SAT.map((s, i) => {
          const a = (i / SAT.length) * Math.PI * 2 + Math.PI / 4
          const ok = view.health?.[s.key]
          const col = status(ok)
          const pos: [number, number, number] = [Math.cos(a) * ORBIT_R, 0, Math.sin(a) * ORBIT_R]
          return (
            <group key={s.key} position={pos}>
              <mesh>
                <boxGeometry args={[0.34, 0.34, 0.34]} />
                <meshStandardMaterial color={col} roughness={0.5} metalness={0.15} />
              </mesh>
              <Html center position={[0, -0.42, 0]} distanceFactor={9} zIndexRange={[8, 0]}>
                <Label>
                  <p className="text-[13px] font-semibold text-fg">{s.label}</p>
                  <p className="text-[11px]" style={{ color: col }}>
                    {ok === undefined ? 'checking' : ok ? 'healthy' : 'down'}
                  </p>
                </Label>
              </Html>
            </group>
          )
        })}
      </group>
    </group>
    </group>
  )
}

function DomainNodeImpl({ view }: { view: DomainView }) {
  const d = view.key
  const meta = DOMAINS[d]
  const shell = useRef<THREE.Mesh>(null)
  useFrame((_, dt) => {
    if (shell.current && !reducedMotion) {
      shell.current.rotation.y += dt * 0.18
      shell.current.rotation.x += dt * 0.05
    }
  })
  const color = css(meta.color)
  const edge = view.allUp === false ? css('var(--color-bad)') : color
  const fp = view.fingerprint
  return (
    <group position={CENTER[d]}>
      <mesh>
        <sphereGeometry args={[CORE_R, 48, 48]} />
        <meshStandardMaterial color={color} roughness={0.38} metalness={0.2} />
      </mesh>
      <mesh ref={shell}>
        <icosahedronGeometry args={[CORE_R * 1.32, 1]} />
        <meshBasicMaterial color={edge} wireframe transparent opacity={0.45} />
      </mesh>
      <Satellites d={d} view={view} />
      <Html center position={[0, CORE_R * 1.32 + 0.55, 0]} distanceFactor={9} zIndexRange={[8, 0]}>
        <Label>
          <p className="text-[22px] font-extrabold" style={{ color }}>
            {meta.label}
          </p>
          <p className="text-[12px] text-dim">{view.name ?? 'reading identity'}</p>
          {fp && <p className="font-mono text-[10.5px] text-faint">{`${fp.slice(0, 14)}…`}</p>}
        </Label>
      </Html>
    </group>
  )
}

// Counters change with every batch of events; the node only draws health and
// identity. Re-render on those alone, since each <Html> label is costly.
const DomainNode = memo(
  DomainNodeImpl,
  (a, b) =>
    a.view.health === b.view.health &&
    a.view.allUp === b.view.allUp &&
    a.view.name === b.view.name &&
    a.view.fingerprint === b.view.fingerprint,
)

// ---- trust links ------------------------------------------------------------

function Arrowhead({ curve, color }: { curve: THREE.CubicBezierCurve3; color: string }) {
  const { position, quaternion } = useMemo(() => {
    const end = curve.getPoint(1)
    const tangent = curve.getTangent(1).normalize()
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent)
    return { position: end.clone().sub(tangent.clone().multiplyScalar(0.12)), quaternion: q }
  }, [curve])
  return (
    <mesh position={position} quaternion={quaternion}>
      <coneGeometry args={[0.11, 0.3, 16]} />
      <meshBasicMaterial color={color} />
    </mesh>
  )
}

/** Small beads that drift along a healthy link, so its direction reads at a glance. */
function Flow({ curve, color }: { curve: THREE.CubicBezierCurve3; color: string }) {
  const beads = useRef<(THREE.Mesh | null)[]>([])
  useFrame(({ clock }) => {
    beads.current.forEach((m, i) => {
      if (!m) return
      const t = (clock.elapsedTime * 0.22 + i / 3) % 1
      m.position.copy(curve.getPoint(t))
    })
  })
  if (reducedMotion) return null
  return (
    <>
      {[0, 1, 2].map((i) => (
        <mesh key={i} ref={(m) => void (beads.current[i] = m)}>
          <sphereGeometry args={[0.045, 12, 12]} />
          <meshBasicMaterial color={color} transparent opacity={0.8} />
        </mesh>
      ))}
    </>
  )
}

function LinkImpl({ link }: { link: LinkView }) {
  const curve = curveOf(link.from, link.to)
  const points = useMemo(() => curve.getPoints(80), [curve])
  const col = status(link.ready)
  const apex = curve.getPoint(0.5)
  const labelPos: [number, number, number] = [apex.x, apex.y + (apex.y >= 0 ? 0.45 : -0.45), apex.z]
  const p = link.peer
  return (
    <group>
      <Line points={points} color={col} lineWidth={2} dashed={!link.ready} dashSize={0.18} gapSize={0.12} />
      <Arrowhead curve={curve} color={col} />
      {link.ready && <Flow curve={curve} color={col} />}
{LINK_LABELS && (
      <Html center position={labelPos} distanceFactor={9} zIndexRange={[8, 0]}>
        <Label>
          <p className="text-[13px] font-bold text-fg">
            <span style={{ color: css(DOMAINS[link.from].color) }}>{DOMAINS[link.from].label}</span> trusts{' '}
            <span style={{ color: css(DOMAINS[link.to].color) }}>{DOMAINS[link.to].label}</span>
          </p>
          <p className="text-[11px]" style={{ color: col }}>
            {p ? `${p.key_registered ? 'key registered' : 'key missing'}, ${p.reachable ? 'reachable' : 'unreachable'}` : 'reading peers'}
          </p>
        </Label>
      </Html>
      )}
    </group>
  )
}

const Link = memo(
  LinkImpl,
  (a, b) => a.link.from === b.link.from && a.link.to === b.link.to && a.link.ready === b.link.ready && a.link.peer === b.link.peer,
)

function HubImpl({ cross, hidden }: { cross: { accepted: number; refused: number; synced: number }; hidden: number }) {
  const ref = useRef<THREE.Mesh>(null)
  useFrame((_, dt) => {
    if (ref.current && !reducedMotion) ref.current.rotation.y += dt * 0.6
  })
  return (
    <group>
      <mesh ref={ref}>
        <octahedronGeometry args={[0.36, 0]} />
        <meshStandardMaterial color={css('var(--color-overview)')} roughness={0.35} metalness={0.25} flatShading />
      </mesh>
      <Html center position={[0, -0.85, 0]} distanceFactor={9} zIndexRange={[8, 0]}>
        <Label>
          <p className="text-[12px] font-bold text-fg">Across the link</p>
          <p className="text-[11px]">
            <span style={{ color: css('var(--color-ok)') }}>{cross.accepted} accepted</span>
            <span className="text-faint">, </span>
            <span style={{ color: css('var(--color-bad)') }}>{cross.refused} refused</span>
          </p>
          <p className="text-[11px]" style={{ color: css('var(--color-tokens)') }}>
            {cross.synced} revocations synced
          </p>
          {hidden > 0 && <p className="text-[11px] text-dim">{`+${hidden} more events in the last few seconds`}</p>}
        </Label>
      </Html>
    </group>
  )
}

const Hub = memo(
  HubImpl,
  (a, b) =>
    a.hidden === b.hidden &&
    a.cross.accepted === b.cross.accepted &&
    a.cross.refused === b.cross.refused &&
    a.cross.synced === b.cross.synced,
)

// ---- live events ------------------------------------------------------------

const PACKET_S = 1.5
const RIPPLE_S = 1.3
// One geometry shared by every particle and every ring: a burst of a hundred
// agents then allocates no new GPU buffers, only cheap materials.
const PACKET_GEO = new THREE.SphereGeometry(0.13, 20, 20)
const RIPPLE_GEO = new THREE.RingGeometry(CORE_R * 1.05, CORE_R * 1.12, 64)

/** A token check or revocation notice travelling from one domain to the other. */
const Packet = memo(function Packet({ pulse }: { pulse: Pulse }) {
  const ref = useRef<THREE.Mesh>(null)
  const mat = useRef<THREE.MeshBasicMaterial>(null)
  const start = useRef<number | null>(null)
  const curve = curveOf(pulse.from, pulse.to)
  useFrame(({ clock }) => {
    if (!ref.current || !mat.current) return
    start.current ??= clock.elapsedTime
    const k = (clock.elapsedTime - start.current) / PACKET_S
    if (k >= 1) {
      ref.current.visible = false
      return
    }
    const eased = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2
    ref.current.position.copy(curve.getPoint(eased))
    mat.current.opacity = k > 0.85 ? (1 - k) / 0.15 : 1
  })
  return (
    <mesh ref={ref} position={curve.getPoint(0)} geometry={PACKET_GEO}>
      <meshBasicMaterial ref={mat} color={css(pulse.color)} transparent />
    </mesh>
  )
})

/** Something happened inside one domain: a ring spreads out from its core. */
const Ripple = memo(function Ripple({ pulse }: { pulse: Pulse }) {
  const ref = useRef<THREE.Mesh>(null)
  const mat = useRef<THREE.MeshBasicMaterial>(null)
  const start = useRef<number | null>(null)
  useFrame(({ clock, camera }) => {
    if (!ref.current || !mat.current) return
    start.current ??= clock.elapsedTime
    const k = (clock.elapsedTime - start.current) / RIPPLE_S
    if (k >= 1) {
      ref.current.visible = false
      return
    }
    ref.current.quaternion.copy(camera.quaternion) // always faces the viewer
    const s = 1 + k * 1.1
    ref.current.scale.set(s, s, s)
    mat.current.opacity = 0.9 * (1 - k)
  })
  return (
    <mesh ref={ref} position={CENTER[pulse.to]} geometry={RIPPLE_GEO}>
      <meshBasicMaterial ref={mat} color={css(pulse.color)} transparent side={THREE.DoubleSide} />
    </mesh>
  )
})

// ---- scene ------------------------------------------------------------------

/**
 * Pulls the camera back (or in) so both domains and their orbits fit the
 * canvas at any width, keeping the current viewing angle. Runs on resize only,
 * so it never fights the viewer's own zoom.
 */
function FitCamera({ halfWidth = 7.6, halfHeight = 4.4 }: { halfWidth?: number; halfHeight?: number }) {
  const camera = useThree((st) => st.camera) as THREE.PerspectiveCamera
  const width = useThree((st) => st.size.width)
  const height = useThree((st) => st.size.height)
  useEffect(() => {
    const vfov = THREE.MathUtils.degToRad(camera.fov)
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * (width / height))
    const dist = Math.max(halfWidth / Math.tan(hfov / 2), halfHeight / Math.tan(vfov / 2))
    camera.position.setLength(Math.min(dist, MAX_DISTANCE))
    camera.updateProjectionMatrix()
  }, [camera, width, height, halfWidth, halfHeight])
  return null
}

const MAX_DISTANCE = 26

export interface SceneProps {
  domains: Record<DomainKey, DomainView>
  links: LinkView[]
  cross: { accepted: number; refused: number; synced: number }
  pulses: Pulse[]
  /** Recent events not drawn because of the particle cap. */
  hidden: number
}

export default function FederationScene({ domains, links, cross, pulses, hidden }: SceneProps) {
  const [spin, setSpin] = useState(!reducedMotion)
  return (
    <Canvas
      camera={{ position: N === 2 ? [0, 3.4, 11.5] : [0, 7.5, 10.5], fov: 42 }}
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: true }}
      aria-label={`3D map of ${N} trust domains, their services and the trust links between them`}
    >
      <ambientLight intensity={0.55} />
      <directionalLight position={[6, 8, 6]} intensity={1.6} />
      <directionalLight position={[-6, -4, -6]} intensity={0.35} />

      <FitCamera halfWidth={N === 2 ? 7.6 : RING_R + ORBIT_R + 1.4} halfHeight={N === 2 ? 4.4 : RING_R + 3.2} />
      <gridHelper args={[Math.max(26, RING_R * 4), Math.max(26, Math.round(RING_R * 4)), '#26262b', '#151518']} position={[0, -3.4, 0]} />

      {DOMAIN_KEYS.map((k) => (
        <DomainNode key={k} view={domains[k]} />
      ))}
      {links.map((l) => (
        <Link key={`${l.from}>${l.to}`} link={l} />
      ))}
      <Hub cross={cross} hidden={hidden} />

      {pulses.map((p) => (p.kind === 'cross' ? <Packet key={p.id} pulse={p} /> : <Ripple key={p.id} pulse={p} />))}

      <OrbitControls
        makeDefault
        enablePan={false}
        enableDamping
        minDistance={6}
        maxDistance={MAX_DISTANCE}
        minPolarAngle={0.35}
        maxPolarAngle={1.75}
        autoRotate={spin}
        autoRotateSpeed={0.45}
        onStart={() => setSpin(false)}
      />
    </Canvas>
  )
}
