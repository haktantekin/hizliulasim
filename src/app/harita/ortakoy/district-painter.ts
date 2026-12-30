import { program } from './gl-program.ts';
import { Box3, Frustum } from 'three';
import type { BufferAttribute, BufferGeometry, InstancedMesh, Matrix4 } from 'three';

import type { buildVillage, buildGrove } from './buildings';

type Village = ReturnType<typeof buildVillage> | Omit<ReturnType<typeof buildGrove>, 'refill'>;

// These local models are already lit. A single unlit WebGL2 pipeline shares
// MapLibre's colour and depth buffers without a second scene renderer.
const vertex = `#version 300 es
uniform mat4 projection;
uniform bool instances;
layout(location=0) in vec3 position;
layout(location=1) in vec3 tint;
layout(location=2) in vec2 uv;
layout(location=3) in mat4 instanceMatrix;
layout(location=7) in vec3 instanceColor;
out vec3 color;
out vec2 tile;
void main() {
  vec4 p = vec4(position, 1.);
  color = tint;
  if (instances) {
    p = instanceMatrix * p;
    color *= instanceColor;
  }
  tile = uv;
  gl_Position = projection * p;
}`;
const fragment = `#version 300 es
precision highp float;
uniform sampler2D windows;
uniform bool textured;
uniform bool shadow;
in vec3 color;
in vec2 tile;
out vec4 outputColor;
void main() {
  if (shadow) {
    outputColor = vec4(91. / 255., 71. / 255., 81. / 255., 0.16);
    return;
  }
  vec3 c = color;
  if (textured) c *= texture(windows, tile).rgb;
  vec3 srgb = mix(1.055 * pow(c, vec3(0.41666)) - 0.055,
    12.92 * c, lessThanEqual(c, vec3(0.0031308)));
  outputColor = vec4(srgb, 1.);
}`;

export function districtPainter(gl: WebGL2RenderingContext) {
  const pipeline = program(gl, vertex, fragment);
  const projection = gl.getUniformLocation(pipeline, 'projection');
  const instances = gl.getUniformLocation(pipeline, 'instances');
  const textured = gl.getUniformLocation(pipeline, 'textured');
  const shadow = gl.getUniformLocation(pipeline, 'shadow');
  const matrix = new Float32Array(16);
  const buffers: WebGLBuffer[] = [];
  const versions = new Map<BufferAttribute, number>();
  const streams = new Map<BufferAttribute, WebGLBuffer>();
  type Batch = { vao: WebGLVertexArrayObject; count: number; type: number };
  const batches = new Map<BufferGeometry, Batch>();
  const frustum = new Frustum();
  const sections: Box3[] = [];
  const stride = 3 * 256;
  let windows: WebGLTexture | null = null;

  function bind(target: number, attribute: BufferAttribute, stream: boolean) {
    const buffer = gl.createBuffer();
    if (!buffer) throw new Error('No district buffer');
    buffers.push(buffer);
    gl.bindBuffer(target, buffer);
    if (stream) {
      streams.set(attribute, buffer);
      gl.bufferData(target, attribute.array.byteLength, gl.DYNAMIC_DRAW);
    } else gl.bufferData(target, attribute.array, gl.STATIC_DRAW);
  }

  function prepare(geometry: BufferGeometry, trees?: InstancedMesh, stream = false) {
    const cached = batches.get(geometry);
    if (cached) {
      gl.bindVertexArray(cached.vao);
      return cached;
    }
    const vao = gl.createVertexArray();
    if (!vao) throw new Error('No district VAO');
    const { index, attributes } = geometry;
    const batch = {
      vao,
      count: index ? index.count : attributes.position.count,
      type: index?.array instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
    };
    batches.set(geometry, batch);
    gl.bindVertexArray(vao);
    function attach(location: number, attr: BufferAttribute, divisor = 0) {
      bind(gl.ARRAY_BUFFER, attr, stream);
      const type = attr.array instanceof Uint8Array ? gl.UNSIGNED_BYTE : gl.FLOAT;
      const size = Math.min(4, attr.itemSize);
      const bytes = attr.array.BYTES_PER_ELEMENT;
      for (let column = 0; column < attr.itemSize / size; column++) {
        const slot = location + column;
        gl.enableVertexAttribArray(slot);
        gl.vertexAttribPointer(
          slot,
          size,
          type,
          attr.normalized,
          attr.itemSize * bytes,
          column * size * bytes,
        );
        gl.vertexAttribDivisor(slot, divisor);
      }
    }
    attach(0, attributes.position as BufferAttribute);
    if (attributes.color) attach(1, attributes.color as BufferAttribute);
    if (attributes.uv) attach(2, attributes.uv as BufferAttribute);
    if (trees) {
      attach(3, trees.instanceMatrix, 1);
      attach(7, trees.instanceColor!, 1);
    }
    if (index) bind(gl.ELEMENT_ARRAY_BUFFER, index, stream && !!attributes.color);
    else {
      // Consecutive cable triangles follow the bridge span. Keep their bounds
      // to cull runs of offscreen triangles without sorting or moving vertices.
      const coords = attributes.position.array;
      for (let start = 0; start < batch.count; start += stride) {
        sections.push(new Box3().setFromArray(coords.subarray(start * 3, (start + stride) * 3)));
      }
    }
    if (!stream && !trees) {
      // Only static district meshes, owned by this layer. A restored context
      // gets a fresh layer. Tree templates are still needed during movement.
      for (const name of Object.keys(attributes)) geometry.deleteAttribute(name);
      geometry.setIndex(null);
    }
    return batch;
  }

  function drawSections(count: number) {
    let start = -1;
    for (let i = 0; i <= sections.length; i++) {
      if (i < sections.length && frustum.intersectsBox(sections[i])) {
        if (start < 0) start = i * stride;
      } else if (start >= 0) {
        gl.drawArrays(gl.TRIANGLES, start, Math.min(i * stride, count) - start);
        start = -1;
      }
    }
  }

  function update(attr: BufferAttribute) {
    if (versions.get(attr) === attr.version) return;
    versions.set(attr, attr.version);
    gl.bindBuffer(gl.ARRAY_BUFFER, streams.get(attr)!);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, attr.array, 0, attr.updateRanges[0].count);
  }

  function drawTrees({ still, moving }: Village) {
    if (still.visible) {
      if (!still.count) return;
      const batch = prepare(still.geometry, still);
      gl.uniform1i(instances, 1);
      gl.drawElementsInstanced(gl.TRIANGLES, batch.count, batch.type, 0, still.count);
      gl.uniform1i(instances, 0);
    } else if (moving.visible) {
      const g = moving.geometry;
      const batch = prepare(g, undefined, true);
      update(g.attributes.position as BufferAttribute);
      update(g.attributes.color as BufferAttribute);
      const index = g.index!;
      if (versions.get(index) !== index.version) {
        gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, index.array, 0, g.drawRange.count);
        versions.set(index, index.version);
      }
      gl.drawElements(gl.TRIANGLES, g.drawRange.count, batch.type, 0);
    }
  }

  function drawIndexed(geometry: BufferGeometry) {
    const { count, type } = prepare(geometry);
    gl.drawElements(gl.TRIANGLES, count, type, 0);
  }

  return {
    render(camera: Matrix4, village: Village, landmarks?: BufferGeometry) {
      frustum.setFromProjectionMatrix(camera);
      gl.useProgram(pipeline);
      gl.uniformMatrix4fv(projection, false, camera.toArray(matrix));
      gl.activeTexture(gl.TEXTURE0);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);

      if (!windows) {
        windows = gl.createTexture();
        if (!windows) throw new Error('No district texture');
        gl.bindTexture(gl.TEXTURE_2D, windows);
        // WebGL validates every active sampler, including the untextured tree path.
        const { data, width, height } =
          'texture' in village
            ? village.texture
            : { data: new Uint8Array([255, 255, 255, 255]), width: 1, height: 1 };
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.generateMipmap(gl.TEXTURE_2D);
      } else gl.bindTexture(gl.TEXTURE_2D, windows);

      if ('blocks' in village) {
        gl.uniform1i(textured, 1);
        drawIndexed(village.blocks);
        gl.uniform1i(textured, 0);
      }
      const stream = 'refill' in village;
      drawTrees(village);
      if (landmarks) drawSections(prepare(landmarks).count);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1i(shadow, 1);
      if (stream) {
        const g = village.shadows;
        const batch = prepare(g, undefined, true);
        if (g.drawRange.count) {
          update(g.attributes.position as BufferAttribute);
          gl.drawElements(gl.TRIANGLES, g.drawRange.count, batch.type, 0);
        }
      } else drawIndexed(village.shadows);
      gl.uniform1i(shadow, 0);
      gl.depthMask(true);
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
    },
    dispose() {
      batches.forEach(({ vao }) => gl.deleteVertexArray(vao));
      buffers.forEach((buffer) => gl.deleteBuffer(buffer));
      gl.deleteTexture(windows);
      gl.deleteProgram(pipeline);
    },
  };
}
