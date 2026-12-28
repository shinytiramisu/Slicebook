// A small WebGL2 renderer: soft studio light, one shadow, ink edges, and picking.

const M4 = {
  id: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  mul(a, b) {
    const o = new Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  },
  // Move, turn (degrees, applied x then y then z) and scale.
  trs(t, deg, s) {
    const [x, y, z] = deg.map((d) => (d * Math.PI) / 180);
    const [cx, sx, cy, sy, cz, sz] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)];
    return [cy * cz * s, cy * sz * s, -sy * s, 0,
      (sx * sy * cz - cx * sz) * s, (sx * sy * sz + cx * cz) * s, sx * cy * s, 0,
      (cx * sy * cz + sx * sz) * s, (cx * sy * sz - sx * cz) * s, cx * cy * s, 0, t[0], t[1], t[2], 1];
  },
  perspective(fov, aspect, near, far) {
    const f = 1 / Math.tan(fov / 2);
    return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
  },
  ortho(r, n, f) { return [1 / r, 0, 0, 0, 0, 1 / r, 0, 0, 0, 0, -2 / (f - n), 0, 0, 0, -(f + n) / (f - n), 1]; },
  look(eye, at, up) {
    const z = V.norm(V.sub(eye, at)), x = V.norm(V.cross(up, z)), y = V.cross(z, x);
    return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -V.dot(x, eye), -V.dot(y, eye), -V.dot(z, eye), 1];
  },
  point: (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]],
  dir: (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2], m[1] * p[0] + m[5] * p[1] + m[9] * p[2], m[2] * p[0] + m[6] * p[1] + m[10] * p[2]],
  w: (m, p) => m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15],
};

const MAX_LAYERS = 10;
const LIGHT = V.norm([-0.42, 1.3, 0.66]);

const SOLID_VS = `#version 300 es
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec3 aP2; layout(location=3) in vec3 aN2;
layout(location=4) in vec3 aC; layout(location=5) in float aLayer;
uniform mat4 uM, uVP, uL; uniform float uFold;
out vec3 vN, vC, vW; out vec4 vS; out float vUp; flat out int vLayer;
void main(){
  vec3 p = mix(aP, aP2, uFold); vec4 w = uM * vec4(p, 1.0); vUp = p.y;
  vN = mat3(uM) * mix(aN, aN2, uFold); vC = aC; vW = w.xyz; vLayer = int(aLayer + .5);
  vS = uL * vec4(w.xyz + normalize(vN) * .02, 1.0);
  gl_Position = uVP * w;
}`;
const SOLID_FS = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vN, vC, vW; in vec4 vS; in float vUp; flat in int vLayer;
uniform vec4 uCap; uniform vec3 uEye, uLight, uPaper; uniform float uAlpha, uNight, uGhost, uHi[${MAX_LAYERS}]; uniform sampler2DShadow uShadow; uniform int uPick;
out vec4 o;
float lit(){
  vec3 p = vS.xyz * .5 + .5; if (p.z > 1.0) return 1.0;
  float s = 0.0; for (int x=-1;x<=1;x++) for (int y=-1;y<=1;y++) s += texture(uShadow, vec3(p.xy + vec2(x,y) / 1400.0, p.z - .0016));
  return s / 9.0;
}
void main(){
  if (uPick > 0) { o = vec4(float(uPick) / 255.0, float(vLayer) / 255.0, 0, 1); return; }
  if (uGhost > .5 && uHi[vLayer] < .5) discard;
  vec3 n = normalize(vN), v = normalize(uEye - vW); if (dot(n, v) < 0.0) n = -n;
  float d = max(dot(n, uLight), 0.0), sh = lit();
  // Snow lies above its line, except on faces too steep to hold it.
  float snow = uCap.w > 0.0 && vLayer == 0 ? smoothstep(-.05, .05, vUp - uCap.w) * smoothstep(.12, .34, n.y) : 0.0;
  vec3 base = pow(mix(vC, uCap.rgb, snow), vec3(2.2));
  vec3 sky = mix(vec3(.55,.60,.68), vec3(.44,.52,.66), uNight), bounce = mix(vec3(.46,.42,.40), vec3(.24,.25,.31), uNight);
  vec3 light = mix(bounce, sky, n.y * .5 + .5) + vec3(1.0,.95,.88) * d * sh * mix(.60, .84, uNight);
  vec3 h = normalize(uLight + v); float spec = pow(max(dot(n, h), 0.0), 38.0) * .10 * sh;
  float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0) * .10;
  vec3 c = pow(base * light + spec + rim * sky, vec3(1.0 / 2.2));
  float hi = uHi[vLayer];
  vec3 quiet = mix(vec3(dot(c, vec3(.3,.59,.11))), uPaper, .55);
  o = vec4(mix(mix(quiet, c, .22), c, hi), uAlpha);
}`;
const EDGE_VS = `#version 300 es
layout(location=0) in vec3 aA; layout(location=1) in vec3 aB; layout(location=2) in vec3 aA2; layout(location=3) in vec3 aB2; layout(location=4) in vec3 aK;
uniform mat4 uM, uVP; uniform float uFold, uWidth; uniform vec2 uView; flat out int vLayer;
void main(){
  vec4 a = uVP * uM * vec4(mix(aA, aA2, uFold), 1.0), b = uVP * uM * vec4(mix(aB, aB2, uFold), 1.0);
  vec2 d = (b.xy / b.w - a.xy / a.w) * uView; float l = length(d); d = l > 1e-5 ? d / l : vec2(1, 0);
  vec4 p = mix(a, b, aK.x); vLayer = int(aK.z + .5);
  p.xy += vec2(-d.y, d.x) * aK.y * uWidth / uView * p.w;
  p.z -= .00022 * p.w; gl_Position = p;
}`;
const EDGE_FS = `#version 300 es
precision highp float; flat in int vLayer; uniform vec4 uInk; uniform float uHi[${MAX_LAYERS}]; out vec4 o;
void main(){ o = vec4(uInk.rgb, uInk.a * mix(.35, 1.0, uHi[vLayer])); }`;
const DEPTH_FS = `#version 300 es
precision highp float; void main(){}`;
const FLOOR_VS = `#version 300 es
layout(location=0) in vec2 aQ; uniform mat4 uVP, uL; uniform vec4 uSpot; out vec4 vS; out vec2 vQ;
void main(){ vec3 w = vec3(uSpot.x + aQ.x * uSpot.w, uSpot.y, uSpot.z + aQ.y * uSpot.w); vQ = aQ; vS = uL * vec4(w, 1.0); gl_Position = uVP * vec4(w, 1.0); }`;
const FLOOR_FS = `#version 300 es
precision highp float; precision highp sampler2DShadow; in vec4 vS; in vec2 vQ; uniform sampler2DShadow uShadow; uniform vec4 uInk; out vec4 o;
void main(){
  vec3 p = vS.xyz * .5 + .5; float s = 0.0;
  for (int x=-2;x<=2;x++) for (int y=-2;y<=2;y++) s += 1.0 - texture(uShadow, vec3(p.xy + vec2(x,y) / 300.0, p.z - .001));
  o = vec4(uInk.rgb, s / 25.0 * uInk.a * smoothstep(1.0, .35, length(vQ)));
}`;

class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, stencil: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('This browser cannot draw 3D (WebGL2 is off).');
    this.gl = gl; this.canvas = canvas; this.programs = {};
    for (const [name, vs, fs] of [['solid', SOLID_VS, SOLID_FS], ['edge', EDGE_VS, EDGE_FS], ['depth', SOLID_VS, DEPTH_FS], ['floor', FLOOR_VS, FLOOR_FS]]) this.programs[name] = this.program(vs, fs);
    this.size = 2048;
    this.shadowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, this.size, this.size);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.shadowFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
    gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.quad = this.buffer(new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), [2]);
    this.pickFbo = gl.createFramebuffer(); this.pickTex = gl.createTexture(); this.pickDepth = gl.createRenderbuffer();
    gl.enable(gl.DEPTH_TEST);
  }

  program(vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  }

  buffer(data, sizes) {
    const gl = this.gl, vao = gl.createVertexArray(), vbo = gl.createBuffer(), stride = sizes.reduce((a, b) => a + b, 0);
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    let off = 0;
    sizes.forEach((s, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, s, gl.FLOAT, false, stride * 4, off * 4); off += s; });
    gl.bindVertexArray(null);
    return { vao, count: data.length / stride };
  }

  upload(shape) { return { solid: this.buffer(shape.verts, [3, 3, 3, 3, 3, 1]), edges: this.buffer(shape.edges, [3, 3, 3, 3, 3]) }; }

  use(name, set) {
    const gl = this.gl, { p, u } = this.programs[name];
    gl.useProgram(p);
    for (const [k, v] of Object.entries(set)) if (u[k]) this.set(u[k], k, v);
    return u;
  }

  set(loc, name, v) {
    const gl = this.gl;
    if (name === 'uShadow' || name === 'uPick') gl.uniform1i(loc, v);
    else if (name === 'uHi') gl.uniform1fv(loc, v);
    else if (typeof v === 'number') gl.uniform1f(loc, v);
    else if (v.length === 16) gl.uniformMatrix4fv(loc, false, v);
    else gl[`uniform${v.length}fv`](loc, v);
  }

  // items: { mesh, matrix, extra (copies), fold, alpha, hi, casts }
  // ghost: how strongly the lit parts show through whatever covers them, 0 to 1.
  draw(items, cam, theme, width, height, ghost = 0) {
    const gl = this.gl;
    if (this.canvas.width !== width || this.canvas.height !== height) { this.canvas.width = width; this.canvas.height = height; }
    const R = cam.radius * 1.35, c = cam.center;
    const lightVP = M4.mul(M4.ortho(R, 0.1, R * 6), M4.look(V.add(c, V.mul(LIGHT, R * 3)), c, [0, 1, 0]));
    const each = (u, it, fn) => { for (const m of it.copies || [it.matrix]) { gl.uniformMatrix4fv(u.uM, false, m); fn(); } };
    const tris = (it) => { gl.bindVertexArray(it.mesh.solid.vao); return () => gl.drawArrays(gl.TRIANGLES, 0, it.mesh.solid.count); };

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo); gl.viewport(0, 0, this.size, this.size); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.6, 3);
    let u = this.use('depth', { uVP: lightVP, uL: lightVP });
    for (const it of items) if (it.alpha > 0.6) { gl.uniform1f(u.uFold, it.fold); each(u, it, tris(it)); }
    gl.disable(gl.POLYGON_OFFSET_FILL);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, width, height);
    gl.clearColor(...theme.paper, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE);

    if (cam.eye[1] > cam.floor) {
      gl.depthMask(false);
      this.use('floor', { uVP: cam.vp, uL: lightVP, uShadow: 0, uInk: [...theme.shadow, theme.shadowAlpha], uSpot: [c[0], cam.floor - 0.01, c[2], R * 1.6] });
      gl.bindVertexArray(this.quad.vao); gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.depthMask(true);
    }

    const far = (it) => V.len(V.sub(M4.point(it.matrix, it.mid), cam.eye));
    const solid = items.filter((i) => i.alpha > 0.985), clear = items.filter((i) => i.alpha > 0.01 && i.alpha <= 0.985).sort((a, b) => far(b) - far(a));
    const view = [width / 2, height / 2];
    const paint = (it, alpha, asGhost) => {
      const see = alpha <= 0.985;
      u = this.use('solid', { uVP: cam.vp, uL: lightVP, uShadow: 0, uEye: cam.eye, uLight: LIGHT, uPaper: theme.paper, uNight: theme.night, uAlpha: alpha, uFold: it.fold, uHi: it.hi, uPick: 0, uCap: it.cap, uGhost: asGhost ? 1 : 0 });
      const go = tris(it);
      if (see) { gl.colorMask(false, false, false, false); each(u, it, go); gl.colorMask(true, true, true, true); gl.depthFunc(gl.LEQUAL); }
      each(u, it, go);
      gl.depthFunc(gl.LESS);
      if (it.mesh.edges.count) {
        gl.depthMask(false);
        u = this.use('edge', { uVP: cam.vp, uFold: it.fold, uWidth: theme.line * (height / cam.cssHeight), uView: view, uInk: [...theme.edge, theme.edgeAlpha * Math.min(1, alpha * 1.6)], uHi: it.hi });
        gl.bindVertexArray(it.mesh.edges.vao); each(u, it, () => gl.drawArrays(gl.TRIANGLES, 0, it.mesh.edges.count));
        gl.depthMask(true);
      }
    };
    // The stencil remembers where a lit part is already in plain view, so its ghost is drawn only where it is covered.
    const lit = (it) => ghost > 0.02 && it.shown > 0.3 && it.hi.some((h) => h > 0.5);
    gl.enable(gl.STENCIL_TEST); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    for (const it of [...solid, ...clear]) { gl.stencilFunc(gl.ALWAYS, lit(it) ? 1 : 0, 255); gl.stencilMask(it.glass && !lit(it) ? 0 : 255); paint(it, it.alpha, false); }
    gl.stencilMask(255);
    if (ghost > 0.02) {
      gl.clear(gl.DEPTH_BUFFER_BIT); gl.stencilFunc(gl.EQUAL, 0, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
      for (const it of items) if (lit(it)) paint(it, (it.glass ? 0.25 : 0.5) * ghost * Math.max(...it.hi), true);
    }
    gl.disable(gl.STENCIL_TEST); gl.bindVertexArray(null);
  }

  // Draws part numbers off screen, then reads them back: one pixel for a tap, a small map for the labels.
  parts(items, cam, width, height, glass, x = 0, y = 0, w = width, h = height) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.pickTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.pickDepth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.pickFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.pickTex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.pickDepth);
    gl.viewport(0, 0, width, height); gl.disable(gl.BLEND); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    items.forEach((it, i) => {
      if (it.shown < 0.5 || (it.glass && !glass)) return;
      const u = this.use('solid', { uVP: cam.vp, uL: M4.id(), uShadow: 0, uFold: it.fold, uPick: i + 1, uHi: it.hi });
      gl.bindVertexArray(it.mesh.solid.vao);
      for (const m of it.copies || [it.matrix]) { gl.uniformMatrix4fv(u.uM, false, m); gl.drawArrays(gl.TRIANGLES, 0, it.mesh.solid.count); }
    });
    const px = new Uint8Array(4 * w * h);
    gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return px;
  }
}
