'use client'
import React, { useEffect, useMemo, useRef, useState } from "react"
import * as THREE from "three"
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { ScaleBand, ScaleLinear } from "d3"
import { scaleBand, scaleLinear, extent } from "d3"
import { interpolateTurbo } from "d3-scale-chromatic"

// --------------------------
// Types
// --------------------------
interface SparkGeom {
  W: number
  H: number
  pad: number
  x: ScaleLinear<number, number, never>
  y: ScaleLinear<number, number, never>
  pts: Array<[number, number]>
  line: string
  area: string
}

interface StatProps {
  label: string
  value: string
}

// --------------------------
// Utilities
// --------------------------
function randomSeries(n: number = 24, min = 5, max = 100): number[] {
  return Array.from({ length: n }, () => Math.round(min + Math.random() * (max - min)))
}

function toPath(points: Array<[number, number]>): string {
  if (points.length === 0) return ""
  return points.map((p, i) => `${i === 0 ? "M" : "L"}${p[0]},${p[1]}`).join(" ")
}

// --------------------------
// Main App
// --------------------------
const ThreeD3SampleApp: React.FC = () => {
  const [data, setData] = useState<number[]>(() => randomSeries(24, 5, 100))

  // Refs
  const containerRef = useRef<HTMLDivElement | null>(null)
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null)
  const sceneRef = useRef<THREE.Scene | null>(null)
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null)
  const barsGroupRef = useRef<THREE.Group | null>(null)
  const controlsRef = useRef<OrbitControls | null>(null)
  const frameRef = useRef<number>(0)

  // D3 scales and color fn derived from data
  const { xScale, yScale, colorAt, maxY }: {
    xScale: ScaleBand<string>
    yScale: ScaleLinear<number, number, never>
    colorAt: (v: number) => THREE.Color
    maxY: number
  } = useMemo(() => {
    const pad = 0.15
    const x = scaleBand<string>().domain(data.map((_, i) => i.toString())).range([-12, 12]).padding(pad)
    const [, yMaxRaw] = extent<number>(data)
    const maxY = Math.max(1, yMaxRaw ?? 1)
    const y = scaleLinear().domain([0, maxY]).range([0.2, 9])
    const colorAt = (v: number) => new THREE.Color(interpolateTurbo(v / maxY))
    return { xScale: x, yScale: y, colorAt, maxY }
  }, [data])

  // Three.js init
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x0b1220)

    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000)
    camera.position.set(18, 12, 24)

    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(container.clientWidth, container.clientHeight)
    container.appendChild(renderer.domElement)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true

    // Lights
    const hemi = new THREE.HemisphereLight(0xffffff, 0x202020, 1.0)
    hemi.position.set(0, 1, 0)
    scene.add(hemi)

    const dir = new THREE.DirectionalLight(0xffffff, 1.2)
    dir.position.set(5, 10, 7)
    scene.add(dir)

    // Ground grid
    const grid = new THREE.GridHelper(40, 20, 0x334155, 0x1f2937)
    scene.add(grid)

    // Bars container
    const barsGroup = new THREE.Group()
    scene.add(barsGroup)

    // Save refs
    sceneRef.current = scene
    cameraRef.current = camera
    rendererRef.current = renderer
    barsGroupRef.current = barsGroup
    controlsRef.current = controls

    const onResize = () => {
      if (!container || !cameraRef.current || !rendererRef.current) return
      const w = container.clientWidth
      const h = container.clientHeight
      rendererRef.current.setSize(w, h)
      cameraRef.current.aspect = w / h
      cameraRef.current.updateProjectionMatrix()
    }
    window.addEventListener("resize", onResize)
    onResize()

    // Render loop
    const tick = () => {
      frameRef.current = requestAnimationFrame(tick)
      controls.update()
      renderer.render(scene, camera)
    }
    tick()

    // Cleanup
    return () => {
      cancelAnimationFrame(frameRef.current)
      window.removeEventListener("resize", onResize)
      controls.dispose()
      renderer.dispose()
      if (renderer.domElement.parentElement) {
        renderer.domElement.parentElement.removeChild(renderer.domElement)
      }
    }
  }, [])

  // Build/update bars when data/scales change
  useEffect(() => {
    const barsGroup = barsGroupRef.current
    if (!barsGroup) return

    // Remove previous bars
    while (barsGroup.children.length) {
      const child = barsGroup.children.pop() as THREE.Mesh | undefined
      if (!child) break
      ;(child.geometry as THREE.BufferGeometry)?.dispose()
      ;((child.material as THREE.Material) ?? null)?.dispose?.()
    }

    const barW = xScale.bandwidth()
    const geom = new THREE.BoxGeometry(barW, 1, barW)

    data.forEach((v, i) => {
      const h = yScale(v)
      const mat = new THREE.MeshStandardMaterial({ color: colorAt(v), metalness: 0.2, roughness: 0.35 })
      const mesh = new THREE.Mesh(geom, mat)
      const x = xScale(i.toString()) ?? 0
      mesh.scale.y = h
      mesh.position.set(x + barW / 2, h / 2, 0)
      mesh.castShadow = false
      mesh.receiveShadow = false
      barsGroup.add(mesh)
    })
  }, [data, xScale, yScale, colorAt])

  // Sparkline geometry
  const spark: SparkGeom = useMemo(() => {
    const W = 420, H = 140, pad = 16
    const x = scaleLinear().domain([0, Math.max(0, data.length - 1)]).range([pad, W - pad])
    const y = scaleLinear().domain([0, maxY]).range([H - pad, pad])
    const pts = data.map((d, i): [number, number] => [x(i), y(d)])
    const line = toPath(pts)
    const area = toPath([[pad, H - pad], ...pts, [W - pad, H - pad]])
    return { W, H, pad, x, y, pts, line, area }
  }, [data, maxY])

  return (
    <div className="min-h-screen w-full bg-slate-900 text-slate-100">
      <div className="max-w-7xl mx-auto p-6">
        <header className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Three.js × D3 — 3D Bars + Sparkline</h1>
            <p className="text-slate-300 text-sm">D3 handles scales/colors; Three.js renders 3D. Same data feeds a 2D D3 sparkline.</p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setData(randomSeries(data.length, 5, 100))}
              className="px-3 py-2 rounded-2xl bg-slate-800 hover:bg-slate-700 shadow"
            >
              Randomize
            </button>
            <button
              onClick={() => setData((d) => d.map((v, i) => Math.max(1, v + Math.round(Math.sin(i) * 8 - 4 + Math.random() * 8))))}
              className="px-3 py-2 rounded-2xl bg-slate-800 hover:bg-slate-700 shadow"
            >
              Nudge
            </button>
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Three.js Canvas */}
          <div className="relative h-[420px] rounded-2xl bg-slate-950/60 ring-1 ring-slate-800 overflow-hidden">
            <div ref={containerRef} className="absolute inset-0" />
            <div className="absolute left-3 top-3 text-xs text-slate-300 bg-slate-800/60 rounded px-2 py-1">
              Drag to orbit · Scroll to zoom
            </div>
          </div>

          {/* D3 Sparkline (SVG) */}
          <div className="rounded-2xl bg-slate-950/60 ring-1 ring-slate-800 p-4">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-lg font-medium">D3 Sparkline</h2>
              <div className="text-xs text-slate-400">{data.length} points</div>
            </div>
            <svg width={spark.W} height={spark.H} className="block">
              <defs>
                <linearGradient id="grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.6" />
                  <stop offset="100%" stopColor="#22d3ee" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d={spark.area} fill="url(#grad)" />
              <path d={spark.line} fill="none" stroke="#22d3ee" strokeWidth={2} />
              {data.map((_, i) => (
                <line
                  key={i}
                  x1={spark.x(i)}
                  x2={spark.x(i)}
                  y1={spark.H - spark.pad}
                  y2={spark.H - spark.pad + 4}
                  stroke="#475569"
                />
              ))}
            </svg>
            <div className="mt-3 grid grid-cols-3 gap-3 text-sm">
              <Stat label="Min" value={`${Math.min(...data)}`} />
              <Stat label="Max" value={`${Math.max(...data)}`} />
              <Stat label="Avg" value={(data.reduce((a, b) => a + b, 0) / data.length).toFixed(1)} />
            </div>
          </div>
        </div>

        <footer className="mt-8 text-xs text-slate-400">
          Built with <code>three</code>, <code>d3</code> scales, and Tailwind. Try randomizing the data and orbiting the 3D scene.
        </footer>
      </div>
    </div>
  )
}

const Stat: React.FC<StatProps> = ({ label, value }) => {
  return (
    <div className="rounded-xl bg-slate-800/60 p-3 ring-1 ring-slate-700">
      <div className="text-slate-400 text-xs mb-1">{label}</div>
      <div className="text-slate-100 text-base font-semibold">{value}</div>
    </div>
  )
}

export default ThreeD3SampleApp
