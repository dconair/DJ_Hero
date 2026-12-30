import { project, rgb, type Geometry } from './geometry';

export interface SceneState {
  beat: number;
  colors: [string, string];
  titles: [string, string];
  /** Anteil des zweiten Decks am Mix */
  share: number;
  /** Pegel 0..1 für einen Beat-Versatz in die Vergangenheit, treibt die Lichtwand */
  level: (back: number) => number;
  /** Stimmung der Crowd, 0..1 */
  hype: number;
  /** Energie des laufenden Songteils, 0..1 */
  energy: number;
}

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size; uniform float hit, cx, f, sinT, cosT, recX, R, labelR, spin, share, pulse, edge, beatAngle, gain;
uniform vec3 colA, colB; uniform sampler2D labelMap; uniform vec4 waves[4];
out vec4 color;
float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  float v = hit - p.y;
  float den = f * sinT - v * cosT;
  if (den <= 0.0) { color = vec4(0.0); return; }
  float Y = v * f / den;
  float s = f / (f + Y * cosT);
  vec2 q = vec2(cx + (p.x - cx) / s - recX, Y);
  float r = length(q), a = atan(q.y, q.x);
  float px = fwidth(r) + 0.001;
  // Tisch endet hinter dem Teller, dahinter steht die Crowd
  if (Y > edge) { color = vec4(0.0); return; }
  vec3 light = mix(colA, colB, share);
  float rim = R * 1.055;
  vec3 c = vec3(0.018) + light * 0.075 * smoothstep(-edge * 0.3, edge, Y);
  c += light * (gain - 1.0) * 0.10 * smoothstep(-edge * 0.2, edge, Y);
  c *= 0.35 + 0.65 * smoothstep(rim, rim * 1.12, r); // Schatten unter dem Teller
  // Tellerrand aus Metall mit Strobe-Punkten, vier je Beat
  float metal = 0.20 + 0.16 * pow(abs(cos(a - 1.15)), 6.0) + 0.10 * pow(abs(cos(a - 2.2)), 10.0);
  float da = beatAngle / 4.0;
  float cell = fract((a - spin) / da) - 0.5;
  float mid = (R * 1.004 + rim) * 0.5;
  float dotD = length(vec2(cell * da * mid, r - mid));
  float dotR = min(da * mid * 0.30, (rim - R) * 0.26);
  vec3 plate = mix(vec3(metal), vec3(0.93), 1.0 - smoothstep(dotR - px, dotR + px, dotD));
  c = mix(c, plate, 1.0 - smoothstep(rim - px, rim + px, r));
  // Vinyl: Rillen reflektieren nur quer zu ihrer Richtung, deshalb die typischen Keile
  // Weit hinten sind Rillen feiner als ein Bildpunkt, dort würden sie nur flimmern
  float detail = 1.0 - smoothstep(0.7, 2.2, px);
  float groove = mix(0.775, 0.55 + 0.45 * hash(floor(r * 0.55)), detail);
  float fine = 0.8 + 0.2 * sin(r * 1.9) * detail;
  float flicker = 0.85 + 0.15 * pulse;
  vec3 vinyl = vec3(0.040) * (0.8 + 0.4 * groove);
  vinyl += colA * (1.0 - share * 0.75) * pow(abs(cos(a - 1.95)), 16.0) * 0.80 * groove * fine * flicker;
  vinyl += colB * (0.25 + share * 0.75) * pow(abs(cos(a - 0.86)), 18.0) * 0.72 * groove * fine * flicker;
  vinyl += vec3(1.0) * pow(abs(cos(a - 0.30)), 60.0) * 0.30 * groove * fine;
  vinyl = vec3(0.04) + (vinyl - vec3(0.04)) * gain;
  // Leerrillen zwischen den Songteilen
  for (int i = 0; i < 5; i++) {
    float rr = labelR + (R - labelR) * (0.05 + float(i) * 0.232);
    vinyl = mix(vinyl, vec3(0.012), 0.85 * (1.0 - smoothstep(2.0, 2.0 + px * 1.5, abs(r - rr))));
  }
  // Treffer laufen als Lichtwelle über das Vinyl
  for (int i = 0; i < 4; i++) {
    float age = waves[i].z;
    if (age >= 1.0) continue;
    float d = length(q - vec2(waves[i].x, 0.0));
    float ring = exp(-abs(d - age * R * 0.55) / (R * 0.02)) * (1.0 - age) * (1.0 - age);
    vinyl += (waves[i].w > 0.5 ? vec3(0.85, 0.17, 0.07) : vec3(1.0)) * ring * 0.55 * groove;
  }
  c = mix(c, vinyl, 1.0 - smoothstep(R - px, R + px, r));
  c += vec3(0.35) * (1.0 - smoothstep(1.0, 1.0 + px * 2.0, abs(r - R))) * 0.6;
  // Label
  float t = a - spin;
  vec2 uv = vec2(cos(t), -sin(t)) * r / labelR * 0.5 + 0.5;
  vec3 lab = texture(labelMap, uv).rgb * (0.80 + 0.16 * pow(abs(cos(a - 1.42)), 4.0));
  c = mix(c, lab, 1.0 - smoothstep(labelR - px, labelR + px, r));
  c = mix(c, vec3(0.75), 1.0 - smoothstep(R * 0.012, R * 0.012 + px, r));
  color = vec4(c, 1.0);
}`;
const VERTEX = `#version 300 es
in vec2 at; void main() { gl_Position = vec4(at, 0.0, 1.0); }`;

/** Platte und Teller als ein einziger Shader */
class Vinyl {
  private gl: WebGL2RenderingContext | null;
  private at = new Map<string, WebGLUniformLocation | null>();
  private labelKey = '';
  private label = document.createElement('canvas');
  private ratio = 1;

  constructor(private canvas: HTMLCanvasElement) {
    this.gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
    const gl = this.gl;
    if (!gl) return;
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        console.error(gl.getShaderInfoLog(shader));
        this.gl = null;
        return;
      }
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(program, 'at');
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    for (const n of ['size', 'hit', 'cx', 'f', 'sinT', 'cosT', 'recX', 'R', 'labelR', 'spin', 'share', 'pulse', 'edge', 'beatAngle', 'gain', 'colA', 'colB', 'waves']) this.at.set(n, gl.getUniformLocation(program, n));
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    this.label.width = this.label.height = 1024;
  }

  get ok() {
    return !!this.gl;
  }

  resize(g: Geometry) {
    this.ratio = Math.min(1.5, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(g.w * this.ratio);
    this.canvas.height = Math.round(g.h * this.ratio);
    this.gl?.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  /** Label: Je Deck eine Hälfte in der Farbe des Tracks, Beschriftung läuft gegenläufig */
  private print(s: SceneState) {
    const key = [...s.colors, ...s.titles, document.fonts.check('20px Millimetre')].join();
    if (key === this.labelKey || !this.gl) return;
    this.labelKey = key;
    const c = this.label.getContext('2d')!;
    const half = (color: string, title: string) => {
      c.fillStyle = color;
      c.fillRect(-512, -512, 1024, 512);
      c.fillStyle = '#000';
      c.textAlign = 'center';
      let size = 128;
      do c.font = `${(size -= 4)}px Millimetre`;
      while (c.measureText(title).width > 700 && size > 40);
      c.fillText(title, 0, -190);
      c.lineWidth = 6;
      c.strokeStyle = '#000';
      c.beginPath();
      c.arc(0, 0, 470, Math.PI, 0);
      c.stroke();
    };
    c.setTransform(1, 0, 0, 1, 512, 512);
    half(s.colors[0], s.titles[0]);
    c.rotate(Math.PI);
    half(s.colors[1], s.titles[1]);
    this.gl.texImage2D(this.gl.TEXTURE_2D, 0, this.gl.RGBA, this.gl.RGBA, this.gl.UNSIGNED_BYTE, this.label);
    this.gl.generateMipmap(this.gl.TEXTURE_2D);
  }

  draw(g: Geometry, s: SceneState, hits: { x: number; born: number; bad: boolean }[], now: number, show: boolean) {
    const { gl, ratio: k } = this;
    if (!gl) return;
    this.print(s);
    const set = (n: string, v: number) => gl.uniform1f(this.at.get(n)!, v);
    gl.uniform2f(this.at.get('size')!, this.canvas.width, this.canvas.height);
    set('hit', g.hit * k); set('cx', g.cx * k); set('f', g.f * k); set('sinT', g.sin); set('cosT', g.cos);
    set('recX', g.recX * k); set('R', g.radius * k); set('labelR', g.label * k); set('edge', g.radius * 1.1 * k);
    // Die Platte dreht im Takt der Noten, dadurch kleben sie in der Rille
    set('spin', -((s.beat * g.turn) % (Math.PI * 2)) - 0.5); set('beatAngle', g.turn);
    set('share', s.share);
    set('gain', show ? 1.55 + 0.35 * s.energy : 1);
    set('pulse', Math.max(0, 1 - (((s.beat % 1) + 1) % 1) * 2.2));
    for (const [n, c] of [['colA', s.colors[0]], ['colB', s.colors[1]]] as const) {
      const [r, gr, b] = rgb(c);
      gl.uniform3f(this.at.get(n)!, r / 255, gr / 255, b / 255);
    }
    const waves = new Float32Array(16).fill(1);
    hits.slice(-4).forEach((h, i) => waves.set([(h.x - g.recX) * k, 0, Math.min(1, (now - h.born) / 650), h.bad ? 1 : 0], i * 4));
    gl.uniform4fv(this.at.get('waves')!, waves);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    this.gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

interface Person { x: number; row: number; size: number; shy: number; phase: number; pose: number; lift: number }

/** Lichtwand und Crowd, von hinten beleuchtet */
class Venue {
  private ctx: CanvasRenderingContext2D;
  private people: Person[] = [];
  constructor(private canvas: HTMLCanvasElement, private show: boolean) {
    this.ctx = canvas.getContext('2d')!;
  }

  resize(g: Geometry) {
    const k = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(g.w * k);
    this.canvas.height = Math.round(g.h * k);
    this.ctx.setTransform(k, 0, 0, k, 0, 0);
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    this.people = [];
    const base = Math.max(17, Math.min(34, g.w / 40)) * (this.show ? 1.3 : 1);
    for (const row of [0, 1, 2]) {
      const size = base * (0.62 + row * 0.24);
      for (let x = -size + rnd() * size; x < g.w + size; x += size * (1.75 + rnd() * 0.75)) {
        this.people.push({ x, row, size: size * (0.9 + rnd() * 0.2), shy: rnd(), phase: rnd(), pose: Math.floor(rnd() * 3), lift: 0 });
      }
    }
  }

  private person(p: Person, x: number, y: number) {
    const { ctx } = this;
    const u = p.size;
    ctx.beginPath();
    ctx.ellipse(x, y - u * 2.05, u * 0.44, u * 0.56, 0, 0, Math.PI * 2);
    ctx.moveTo(x - u * 0.95, y + u * 2);
    ctx.bezierCurveTo(x - u * 1.02, y - u * 0.7, x - u * 0.86, y - u * 1.2, x - u * 0.2, y - u * 1.42);
    ctx.lineTo(x + u * 0.2, y - u * 1.42);
    ctx.bezierCurveTo(x + u * 0.86, y - u * 1.2, x + u * 1.02, y - u * 0.7, x + u * 0.95, y + u * 2);
    ctx.fill();
    if (p.lift < 0.03) return;
    const arm = (side: -1 | 1, reach: number) => {
      const l = p.lift * reach;
      const [sx, sy] = [x + side * u * 0.56, y - u * 0.86];
      const [ex, ey] = [x + side * u * (1.0 - 0.06 * l), sy - u * 0.98 * l + u * 0.5 * (1 - l)];
      const [hx, hy] = [x + side * u * (0.95 - 0.28 * l), ey - u * 1.12 * l + u * 0.6 * (1 - l)];
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = u * 0.42;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.lineTo(hx, hy);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(hx, hy - u * 0.12, u * 0.29, 0, Math.PI * 2);
      ctx.fill();
    };
    if (p.pose !== 1) arm(-1, p.pose === 2 ? 0.9 : 1);
    if (p.pose !== 0) arm(1, 1);
  }

  /** Scheinwerfer hinter der Crowd: schwenken über vier Takte und wechseln mit dem Mix die Farbe */
  private beams(g: Geometry, s: SceneState, floor: number, still: boolean, front: boolean) {
    const { ctx } = this;
    const count = front ? (g.w < 720 ? 2 : 4) : g.w < 720 ? 5 : 8;
    const power = (0.14 + 0.2 * s.energy + (still ? 0 : 0.12 * s.level(0))) * (front ? 0.36 : 1);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter'; // Licht addiert sich, wo sich Kegel kreuzen
    for (let i = 0; i < count; i++) {
      const x = (g.w * (i + 0.5)) / count;
      const swing = still ? (i % 2 ? 0.3 : -0.3) : Math.sin((s.beat / 16) * Math.PI * 2 * (front ? -1 : 1) + i * (front ? 1.9 : 1.1)) * 0.62;
      const [r, gr, b] = rgb((i + 0.5) / count > 1 - s.share ? s.colors[1] : s.colors[0]);
      const end = x + Math.tan(swing) * floor;
      const spread = 34 + floor * 0.2;
      for (const [k, a] of [[1, 0.6], [0.45, 1]] as const) {
        ctx.fillStyle = `rgba(${r},${gr},${b},${power * a})`;
        ctx.beginPath();
        ctx.moveTo(x - 7 * k, 0);
        ctx.lineTo(x + 7 * k, 0);
        ctx.lineTo(end + spread * k, floor);
        ctx.lineTo(end - spread * k, floor);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  draw(g: Geometry, s: SceneState, still: boolean) {
    const { ctx } = this;
    const [a, b] = [rgb(s.colors[0]), rgb(s.colors[1])];
    const tone = (k: number, side = s.share) => `rgb(${a.map((v, i) => Math.round((v + (b[i]! - v) * side) * k)).join(' ')})`;
    const floor = project(g, 0, g.radius * 1.1)[1];
    ctx.fillStyle = tone(0.13);
    ctx.fillRect(0, 0, g.w, floor + 4);

    // Lichtwand: Der Pegel läuft von der Mitte nach außen, rechts beginnt die Farbe des neuen Tracks
    const step = Math.max(20, Math.min(34, g.w / 38)) * (this.show ? 1.35 : 1);
    const columns = Math.ceil(g.w / step) + 1;
    const rows = Math.ceil(floor / step);
    const middle = (columns - 1) / 2;
    for (let c = 0; c < columns; c++) {
      const back = Math.abs(c - middle) * 0.11;
      const level = still ? 0.35 : s.level(back);
      const lit = level * rows * (0.45 + 0.55 * s.energy);
      const on = c / columns > 1 - s.share ? 1 : 0;
      for (let r = 0; r < rows; r++) {
        const up = rows - r;
        ctx.fillStyle = up <= lit ? tone(0.92, on) : tone(0.21);
        ctx.beginPath();
        ctx.arc(c * step, r * step + step * 0.5, step * 0.27, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (this.show) this.beams(g, s, floor, still, false);
    const beat = ((s.beat % 1) + 1) % 1;
    const bounce = still ? 0 : (0.18 + 0.5 * s.energy) * (0.4 + 0.6 * s.hype);
    for (const p of this.people) {
      const target = p.shy < s.hype ** 1.3 * 0.95 ? 1 : 0;
      p.lift += (target - p.lift) * 0.09;
      const swing = Math.abs(Math.sin((beat + p.phase * 0.16) * Math.PI));
      const y = floor - p.size * (1.45 - p.row * 0.62) - swing * p.size * bounce;
      const x = p.x + (still ? 0 : Math.sin((s.beat / 2 + p.phase) * Math.PI * 2) * p.size * 0.07);
      // Schmale Lichtkante von hinten, dann die Silhouette
      ctx.fillStyle = ctx.strokeStyle = tone(0.4 + p.row * 0.2);
      this.person(p, x, y - 2.2);
      ctx.fillStyle = ctx.strokeStyle = p.row === 0 ? tone(0.1) : p.row === 1 ? tone(0.045) : '#000';
      this.person(p, x, y);
    }
    if (this.show) this.beams(g, s, floor, still, true);
  }
}

/** Raum hinter der Notenbahn: Lichtwand, Crowd, Tisch und Platte */
export class Scene {
  private back = document.createElement('canvas');
  private front = document.createElement('canvas');
  private vinyl: Vinyl;
  private venue: Venue;
  private hits: { x: number; born: number; bad: boolean }[] = [];
  private g: Geometry | null = null;

  constructor(host: HTMLElement, private still: boolean, private show = false) {
    this.back.className = this.front.className = 'layer';
    for (const c of [this.back, this.front]) c.setAttribute('aria-hidden', 'true');
    host.prepend(this.back, this.front);
    this.vinyl = new Vinyl(this.front);
    this.venue = new Venue(this.back, show);
  }

  /** false: Kein WebGL, dann ist nur die flache Bahn sinnvoll */
  get ok() {
    return this.vinyl.ok;
  }

  resize(g: Geometry) {
    this.g = g;
    this.vinyl.resize(g);
    this.venue.resize(g);
  }

  hit(x: number, bad: boolean) {
    if (!this.still) this.hits = [...this.hits.slice(-3), { x, bad, born: performance.now() }];
  }

  draw(s: SceneState) {
    if (!this.g) return;
    this.venue.draw(this.g, s, this.still);
    this.vinyl.draw(this.g, s, this.hits, performance.now(), this.show);
  }

  dispose() {
    this.vinyl.dispose();
    this.back.remove();
    this.front.remove();
  }
}
