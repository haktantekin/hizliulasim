import { program } from './gl-program';

// Keep the accessible buttons for hit testing at rest. During motion, the
// WebView otherwise retains a new style for every marker in every frame.
export type MovingPin = {
  x: number;
  y: number;
  active: boolean;
  bus: boolean;
  count: number;
  title: string;
  terminal: boolean;
};

const vertex = `#version 300 es
layout(location=0) in vec4 xyuv;
uniform vec2 clip;
out vec2 uv;
void main(){
 gl_Position=vec4(xyuv.xy*clip+vec2(-1.,1.),0.,1.);
 uv=xyuv.zw/512.;
}`;
const fragment = `#version 300 es
precision mediump float;
uniform sampler2D icons;
in vec2 uv;
out vec4 color;
void main(){color=texture(icons,uv);}`;

export function movingSymbols(gl: WebGL2RenderingContext) {
  const page = document.createElement('canvas');
  page.width = page.height = 512;
  const ink = page.getContext('2d', { willReadFrequently: true });
  const texture = gl.createTexture();
  const buffer = gl.createBuffer();
  const vao = gl.createVertexArray();
  if (!ink || !texture || !buffer || !vao) throw Error('Line symbols unavailable');
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  const ctx = ink;
  ctx.font = 'bold 12px sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const shader = program(gl, vertex, fragment);
  const clip = gl.getUniformLocation(shader, 'clip');
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 512, 512);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  const icons = new Map<string, { x: number; y: number; width: number; height: number }>();
  let cursor = 0,
    row = 0,
    dirtyX = 512, dirtyY = 512, right = 0, bottomEdge = 0;
  function slot(key: string, width: number, height: number, paint: () => void) {
    const hit = icons.get(key);
    if (hit) return hit;
    if (cursor + width > 512) {
      cursor = 0;
      row += 48;
    }
    if (row + height > 512) return;
    const box = { x: cursor, y: row, width, height };
    ctx.save();
    ctx.translate(cursor + width / 2, row + height / 2);
    paint();
    ctx.restore();
    cursor += width;
    icons.set(key, box);
    dirtyX = Math.min(dirtyX, box.x);
    dirtyY = Math.min(dirtyY, box.y);
    right = Math.max(right, box.x + width);
    bottomEdge = Math.max(bottomEdge, box.y + height);
    return box;
  }
  const navy = '#153764';
  function symbol(p: MovingPin) {
    const n = p.count;
    const bus = p.bus;
    const key = bus ? 'b' + n : n > 1 ? 's' + n : p.active ? 'active' : p.terminal ? 'end' : 'stop';
    const cached = icons.get(key);
    if (cached) return cached;
    return slot(key, bus && n > 1 ? 52 : 42, 46, () => {
      const big = n > 1 || p.terminal || p.active;
      ctx.fillStyle = bus ? '#ffaf28' : n > 1 ? '#175fa9' : p.active ? '#ed5c12' : big ? '#124d9c' : 'white';
      ctx.strokeStyle = big || bus ? 'white' : '#114f9f';
      ctx.lineWidth = !bus && big && n === 1 ? 3 : 2;
      ctx.beginPath();
      if (bus) {
        const w = n > 1 ? 21 : 16;
        ctx.roundRect(-w, -18, 2 * w, 32, 15);
      } else ctx.arc(0, 0, n > 1 ? 14 : p.active ? 8.5 : big ? 7 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (bus) {
        ctx.beginPath();
        ctx.moveTo(-5, 12);
        ctx.lineTo(0, 18);
        ctx.lineTo(5, 12);
        ctx.fill();
        ctx.stroke();
        const x = n > 1 ? -9 : 0;
        ctx.strokeStyle = ctx.fillStyle = navy;
        ctx.beginPath();
        ctx.roundRect(x - 7, -10, 14, 13, 3);
        ctx.moveTo(x - 7, -3);
        ctx.lineTo(x + 7, -3);
        ctx.moveTo(x, -10);
        ctx.lineTo(x, -3);
        for (const dx of [-4, 4]) {
          ctx.moveTo(x + dx, 3);
          ctx.lineTo(x + dx, 6);
          ctx.fillRect(x + dx - 1, -1, 2, 2);
        }
        ctx.stroke();
      }
      if (n > 1) {
        ctx.fillStyle = bus ? navy : 'white';
        ctx.fillText(String(n), bus ? 9 : 0, bus ? -1 : 1, bus ? 17 : 23);
      }
    });
  }
  let vertices = new Float32Array(24 * 128);
  let offset = 0;
  function point(x: number, y: number, u: number, v: number) {
    vertices[offset++] = x;
    vertices[offset++] = y;
    vertices[offset++] = u;
    vertices[offset++] = v;
  }
  function stamp(icon: ReturnType<typeof slot>, cx: number, cy: number) {
    if (!icon) return;
    const { x: u, y: v, width: w, height: h } = icon;
    const x = Math.round(cx - w / 2),
      y = Math.round(cy - h / 2);
    if (offset + 24 > vertices.length) {
      const next = new Float32Array(vertices.length * 2);
      next.set(vertices);
      vertices = next;
    }
    point(x, y, u, v);
    point(x + w, y, u + w, v);
    point(x, y + h, u, v + h);
    point(x + w, y, u + w, v);
    point(x + w, y + h, u + w, v + h);
    point(x, y + h, u, v + h);
  }
  function label(p: MovingPin) {
    const key = (p.active ? 'a:' : 'l:') + p.title;
    let tag = icons.get(key);
    if (!tag) {
      const w = Math.min(174, Math.ceil(ctx.measureText(p.title).width) + 22);
      tag = slot(key, w, 30, () => {
        ctx.fillStyle = p.active ? navy : 'white';
        ctx.beginPath();
        ctx.roundRect(2 - w / 2, -12, w - 4, 24, 7);
        ctx.fill();
        ctx.fillStyle = p.active ? 'white' : navy;
        ctx.fillText(p.title, 0, 1, w - 13);
      });
    }
    return tag;
  }
  function upload() {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    // A new stop name usually occupies only one 30px strip. Avoid
    // transferring the full 1 MiB symbol sheet on the first moving frame.
    if (right) {
      const dirty = ctx.getImageData(dirtyX, dirtyY, right - dirtyX, bottomEdge - dirtyY);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, dirtyX, dirtyY, gl.RGBA, gl.UNSIGNED_BYTE, dirty);
      dirtyX = dirtyY = 512;
      right = bottomEdge = 0;
    }
  }
  // Prime the actual clusters and titles once while the city overview
  // is idle. Reuse the normal atlas; this never draws a frame on screen.
  function prepare(pins: MovingPin[]) {
    if (icons.size) return;
    for (const pin of pins) {
      symbol(pin);
      if (pin.title) label(pin);
    }
    if (right) upload();
  }
  function draw(pins: MovingPin[], width: number, height: number, bottom: number) {
    offset = 0;
    if (row >= 432) {
      ctx.clearRect(0, 0, 512, 512);
      icons.clear();
      cursor = row = 0;
    }
    for (let i = 0; i < pins.length; i++) {
      const p = pins[i],
        x = p.x,
        y = p.y;
      if (x < -40 || y < -40 || x > width + 40 || y > bottom + 36) continue;
      stamp(symbol(p), x, y + (p.bus ? -15 : p.count > 1 ? 21 : 0));
      if (!p.title || x < 0 || x > width || y < 65 || y > bottom) continue;
      const tag = label(p);
      if (!tag) continue;
      const r = tag.width / 2 + 5;
      const below = y + 45 < bottom && (p.active || y < 106);
      const cx = Math.max(r, Math.min(width - r, x)),
        cy = y + (below ? 29 : -29);
      const overlaps = pins.some((q) => q.bus && Math.abs(q.x - cx) < r + 19 && Math.abs(q.y - 16 - cy) < 33);
      if (!overlaps && cy > 72 && cy < bottom - 12) stamp(tag, cx, cy);
    }
    if (!offset) return;
    upload();
    gl.useProgram(shader);
    gl.uniform2f(clip, 2 / width, -2 / height);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STREAM_DRAW, 0, offset);
    gl.bindVertexArray(vao);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, offset / 4);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }
  return {
    prepare,
    draw,
    destroy() {
      gl.deleteTexture(texture);
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(shader);
      page.width = page.height = 0;
    },
  };
}
