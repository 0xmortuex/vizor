/**
 * pivotlook: the falling snow and the wavy snow bank, drawn on one canvas (see SnowLayer.tsx).
 *
 * Three depths of flakes: far (small, faint, slow, they fall behind the bank), mid (bright core) and near
 * (large soft flakes and a few turning crystals). Every flake kind is drawn once onto a small sprite canvas;
 * each frame only places those sprites, which keeps the cost low. Near and mid flakes that reach the bank
 * add a little to it, and steep spots slowly slide to their neighbours so the bank keeps its wavy shape.
 *
 * The colours come from CSS variables (snow.css), so light themes get ice-blue snow instead of white.
 */
import { flakeCount, type SnowDensity } from '../../../shared/snow'

/** Highest the bank grows (CSS px). snow.css keeps this much room at the bottom of the page. */
export const BANK_MAX = 36
const BANK_BASE = 13
const COL = 6
/** How much snow can pile on top of the bank's own shape. */
const EXTRA_MAX = 9

type Kind = 0 | 1 | 2 | 3 // far, mid, soft near, crystal

interface Flake {
  kind: Kind
  x: number
  y: number
  r: number
  speed: number
  phase: number
  sway: number
  angle: number
  spin: number
}

export interface SnowColours {
  /** "r, g, b" of the flakes. */
  flake: string
  bankTop: string
  bankBottom: string
  bankEdge: string
}

export function readSnowColours(el: Element): SnowColours {
  const cs = getComputedStyle(el)
  const get = (name: string): string => {
    const v = cs.getPropertyValue(name).trim()
    if (!v) throw new Error(`snow: the CSS variable ${name} is not set`)
    return v
  }
  return { flake: get('--snow-flake'), bankTop: get('--snow-bank-top'), bankBottom: get('--snow-bank-bottom'), bankEdge: get('--snow-bank-edge') }
}

const rand = (a: number, b: number): number => a + Math.random() * (b - a)

export class SnowField {
  private flakes: Flake[] = []
  private w = 0
  private h = 0
  private dpr = 1
  private density: SnowDensity
  private wind = 0
  private windTarget = 0
  private windTimer = 0
  private time = 0
  private shape = new Float32Array(0)
  private extra = new Float32Array(0)
  private readonly seeds = [rand(0, 100), rand(0, 100), rand(0, 100)]
  private readonly mounds = Array.from({ length: 14 }, (_, k) => ({ x: k * 280 + rand(0, 200), w: rand(40, 90), h: rand(4, 9) }))
  private sparkles: { x: number; phase: number; speed: number }[] = []
  private sprites: HTMLCanvasElement[] = []
  private colours: SnowColours
  private coloursStale = false

  constructor(
    private readonly ctx: CanvasRenderingContext2D,
    density: SnowDensity,
    private readonly readColours: () => SnowColours
  ) {
    this.density = density
    this.colours = readColours()
    this.makeSprites()
  }

  setDensity(d: SnowDensity): void {
    this.density = d
    this.fill()
  }

  /** The theme changed: read the colours again on the next frame (the new theme's variables are set by then). */
  coloursChanged(): void {
    this.coloursStale = true
  }

  resize(w: number, h: number, dpr: number): void {
    this.w = w
    this.h = h
    this.dpr = dpr
    const canvas = this.ctx.canvas
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    this.makeBank()
    this.fill()
  }

  clear(): void {
    this.flakes = []
    this.ctx.setTransform(1, 0, 0, 1, 0, 0)
    this.ctx.clearRect(0, 0, this.ctx.canvas.width, this.ctx.canvas.height)
  }

  /** Advance `dt` seconds and draw. */
  step(dt: number): void {
    if (this.coloursStale) {
      this.coloursStale = false
      this.colours = this.readColours()
      this.makeSprites()
    }
    if (this.flakes.length === 0) this.fill()
    this.time += dt
    this.windTimer -= dt
    if (this.windTimer <= 0) {
      this.windTarget = rand(-16, 16)
      this.windTimer = rand(4, 10)
    }
    this.wind += (this.windTarget - this.wind) * Math.min(1, dt * 0.5)

    for (let i = 0; i < this.flakes.length; i++) {
      const f = this.flakes[i] as Flake
      const depth = f.kind === 0 ? 0.4 : f.kind === 1 ? 0.7 : 1
      f.y += f.speed * dt
      f.phase += dt * 1.2
      f.angle += f.spin * dt
      f.x += (this.wind * depth + Math.cos(f.phase) * f.sway * 0.6) * dt
      if (f.x < -20) f.x += this.w + 40
      else if (f.x > this.w + 20) f.x -= this.w + 40
      if (f.kind !== 0 && f.y >= this.h - this.bankAt(f.x)) {
        this.land(f.x, f.kind === 1 ? 0.05 : 0.1)
        this.flakes[i] = this.newFlake(false)
      } else if (f.y > this.h + 12) this.flakes[i] = this.newFlake(false)
    }
    this.relax()
    this.draw()
  }

  // ------------------------------------------------------------ flakes

  private fill(): void {
    const n = flakeCount(this.density, this.w, this.h)
    while (this.flakes.length < n) this.flakes.push(this.newFlake(true))
    if (this.flakes.length > n) this.flakes.length = n
  }

  private newFlake(anywhere: boolean): Flake {
    const p = Math.random()
    const kind: Kind = p < 0.5 ? 0 : p < 0.85 ? 1 : p < 0.94 ? 2 : 3
    const r = kind === 0 ? rand(1.2, 2) : kind === 1 ? rand(2, 3.2) : kind === 2 ? rand(4, 6.5) : rand(4.5, 7.5)
    const speed = kind === 0 ? rand(20, 32) : kind === 1 ? rand(36, 54) : kind === 2 ? rand(58, 80) : rand(46, 64)
    return {
      kind,
      x: rand(0, Math.max(1, this.w)),
      y: anywhere ? rand(0, Math.max(1, this.h)) : rand(-70, -12),
      r,
      speed,
      phase: rand(0, Math.PI * 2),
      sway: rand(5, 20),
      angle: rand(0, Math.PI * 2),
      spin: rand(-0.6, 0.6)
    }
  }

  // ------------------------------------------------------------ bank

  private shapeAt(x: number): number {
    const [a, b, c] = this.seeds as [number, number, number]
    let y = BANK_BASE + 6 * Math.sin(x / 115 + a) + 3.5 * Math.sin(x / 49 + b) + 1.4 * Math.sin(x / 22 + c)
    for (const m of this.mounds) {
      const d = (x - m.x) / m.w
      y += m.h * Math.exp(-d * d)
    }
    return Math.min(BANK_MAX - EXTRA_MAX, Math.max(4, y))
  }

  private makeBank(): void {
    const n = Math.ceil(this.w / COL) + 2
    if (n === this.shape.length) return
    const old = this.extra
    this.shape = new Float32Array(n)
    this.extra = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      this.shape[i] = this.shapeAt(i * COL)
      if (old.length > 0) this.extra[i] = old[Math.min(old.length - 1, i)] as number
    }
    this.sparkles = Array.from({ length: Math.max(5, Math.floor(n / 16)) }, () => ({ x: rand(0, this.w), phase: rand(0, Math.PI * 2), speed: rand(1.2, 3) }))
  }

  private heightAt(i: number): number {
    return (this.shape[i] as number) + (this.extra[i] as number)
  }

  private bankAt(x: number): number {
    const n = this.shape.length
    if (n < 2) return 0
    const f = Math.min(n - 1.001, Math.max(0, x / COL))
    const i = Math.floor(f)
    const a = this.heightAt(i)
    return a + (this.heightAt(i + 1) - a) * (f - i)
  }

  private land(x: number, amount: number): void {
    const c = Math.floor(x / COL)
    for (let d = -3; d <= 3; d++) {
      const i = c + d
      if (i < 0 || i >= this.extra.length) continue
      const e = this.extra[i] as number
      // slows down as it nears the cap, so the bank never flattens into a wall
      this.extra[i] = Math.min(EXTRA_MAX, e + amount * (1 - Math.abs(d) / 4) * (1 - e / (EXTRA_MAX + 1)))
    }
  }

  /** Steep piles slide a little towards their neighbours. */
  private relax(): void {
    for (let i = 1; i < this.extra.length; i++) {
      const diff = (this.extra[i] as number) - (this.extra[i - 1] as number)
      if (Math.abs(diff) > 0.8) {
        const m = diff * 0.1
        this.extra[i] = (this.extra[i] as number) - m
        this.extra[i - 1] = (this.extra[i - 1] as number) + m
      }
    }
  }

  // ------------------------------------------------------------ drawing

  private sprite(size: number, draw: (g: CanvasRenderingContext2D, r: number) => void): HTMLCanvasElement {
    const c = document.createElement('canvas')
    c.width = c.height = size * 2
    const g = c.getContext('2d')
    if (!g) throw new Error('snow: the browser gave no 2D canvas for a flake')
    draw(g, size)
    return c
  }

  private soft(g: CanvasRenderingContext2D, r: number, alpha: number, core: number): void {
    const rgb = this.colours.flake
    const grad = g.createRadialGradient(r, r, 0, r, r, r)
    grad.addColorStop(0, `rgba(${rgb}, ${alpha})`)
    grad.addColorStop(core, `rgba(${rgb}, ${alpha * 0.9})`)
    grad.addColorStop(0.62, `rgba(${rgb}, ${alpha * 0.35})`)
    grad.addColorStop(1, `rgba(${rgb}, 0)`)
    g.fillStyle = grad
    g.fillRect(0, 0, r * 2, r * 2)
  }

  private makeSprites(): void {
    const crystal = (g: CanvasRenderingContext2D, r: number): void => {
      this.soft(g, r, 0.2, 0.1)
      g.strokeStyle = `rgba(${this.colours.flake}, 0.92)`
      g.lineCap = 'round'
      const arm = r * 0.8
      g.translate(r, r)
      for (let k = 0; k < 6; k++) {
        g.save()
        g.rotate((k * Math.PI) / 3)
        g.lineWidth = r * 0.08
        g.beginPath()
        g.moveTo(0, 0)
        g.lineTo(0, -arm)
        g.lineWidth = r * 0.06
        for (const [at, len] of [[0.45, 0.22], [0.7, 0.15]] as const) {
          g.moveTo(0, -arm * at)
          g.lineTo(arm * len, -arm * (at + len * 0.8))
          g.moveTo(0, -arm * at)
          g.lineTo(-arm * len, -arm * (at + len * 0.8))
        }
        g.stroke()
        g.restore()
      }
      g.fillStyle = `rgba(${this.colours.flake}, 1)`
      g.beginPath()
      g.arc(0, 0, r * 0.12, 0, Math.PI * 2)
      g.fill()
    }
    this.sprites = [
      this.sprite(8, (g, r) => this.soft(g, r, 0.55, 0)),
      this.sprite(12, (g, r) => this.soft(g, r, 0.95, 0.35)),
      this.sprite(24, (g, r) => this.soft(g, r, 0.32, 0.15)),
      this.sprite(32, crystal)
    ]
  }

  private drawFlake(f: Flake): void {
    const g = this.ctx
    const img = this.sprites[f.kind] as HTMLCanvasElement
    const y = f.y + Math.sin(f.phase * 0.7) * 1.5
    const s = f.r * 2
    if (f.kind === 3) {
      g.save()
      g.translate(f.x, y)
      g.rotate(f.angle)
      g.drawImage(img, -s, -s, s * 2, s * 2)
      g.restore()
    } else g.drawImage(img, f.x - s, y - s, s * 2, s * 2)
  }

  private bankPath(g: CanvasRenderingContext2D): void {
    const n = this.shape.length
    g.moveTo(0, this.h - this.heightAt(0))
    for (let i = 1; i < n - 1; i++) {
      const midY = this.h - (this.heightAt(i) + this.heightAt(i + 1)) / 2
      g.quadraticCurveTo(i * COL, this.h - this.heightAt(i), (i + 0.5) * COL, midY)
    }
  }

  private draw(): void {
    const g = this.ctx
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    g.clearRect(0, 0, this.w, this.h)
    for (const f of this.flakes) if (f.kind === 0) this.drawFlake(f)

    if (this.shape.length >= 2) {
      const grad = g.createLinearGradient(0, this.h - BANK_MAX, 0, this.h)
      grad.addColorStop(0, this.colours.bankTop)
      grad.addColorStop(1, this.colours.bankBottom)
      g.beginPath()
      this.bankPath(g)
      g.lineTo(this.w + COL, this.h + 2)
      g.lineTo(0, this.h + 2)
      g.closePath()
      g.fillStyle = grad
      g.fill()
      g.beginPath()
      this.bankPath(g)
      g.strokeStyle = this.colours.bankEdge
      g.lineWidth = 1.3
      g.stroke()

      // a few glints on the bank
      g.fillStyle = `rgba(${this.colours.flake}, 1)`
      for (const s of this.sparkles) {
        const a = Math.sin(this.time * s.speed + s.phase)
        if (a < 0.6) continue
        const k = (a - 0.6) / 0.4
        const y = this.h - this.bankAt(s.x) + 3
        const r = 0.8 + 2 * k
        g.globalAlpha = k
        g.fillRect(s.x - r, y - 0.5, r * 2, 1)
        g.fillRect(s.x - 0.5, y - r, 1, r * 2)
      }
      g.globalAlpha = 1
    }

    for (const f of this.flakes) if (f.kind !== 0) this.drawFlake(f)
  }
}
