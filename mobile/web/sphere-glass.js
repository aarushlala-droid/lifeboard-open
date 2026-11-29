const vertexSource = `
  attribute vec2 position;
  varying vec2 point;
  void main() {
    point = position;
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

const fragmentSource = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
  #else
  precision mediump float;
  #endif
  varying vec2 point;
  uniform vec3 base;
  uniform vec3 ink;
  uniform vec3 light;
  uniform vec3 tint;
  uniform vec3 pose;
  uniform float pixel;

  mat2 turn(float angle) {
    float s = sin(angle);
    float c = cos(angle);
    return mat2(c, s, -s, c);
  }
  float band(float distance, float width) {
    return 1.0 - smoothstep(width * 0.25, width, abs(distance));
  }
  vec2 projectRay(vec3 normal, float index) {
    vec3 through = refract(vec3(0.0, 0.0, -1.0), normal, 1.0 / index);
    vec3 exit = normal - through * (2.0 * dot(normal, through));
    vec3 outside = refract(through, -exit, index);
    return exit.xy + outside.xy * (2.0 + exit.z) / max(0.24, -outside.z);
  }

  void main() {
    vec2 p = point * 1.025;
    float radius = length(p);
    float alpha = 1.0 - smoothstep(1.0 - pixel, 1.0 + pixel, radius);
    if (alpha <= 0.0) discard;
    vec3 n = vec3(p, sqrt(max(0.0, 1.0 - dot(p, p))));
    vec2 refracted = projectRay(n, 1.46);
    vec2 dispersion = projectRay(n, 1.51) - refracted;
    vec3 spin = n;
    spin.xz = turn(pose.x) * spin.xz;
    spin.yz = turn(pose.y) * spin.yz;

    vec3 reflection = reflect(vec3(0.0, 0.0, -1.0), n);
    float rim = pow(1.0 - n.z, 2.4);
    float depth = smoothstep(-0.64, 0.8, p.y + p.x * 0.22);
    float lit = pow(max(0.0, dot(reflection, normalize(vec3(-0.54, 0.77, 0.59)))), 7.5);
    float bounce = pow(max(0.0, dot(reflection, normalize(vec3(0.77, -0.37, 0.41)))), 16.0);
    float contact = pow(max(0.0, dot(reflection, normalize(vec3(-0.38 + pose.y, 0.74, 0.38)))), 34.0);
    vec3 colour = mix(mix(base, ink, 0.44), mix(base, light, 0.55), depth);
    colour = mix(colour, light, lit * 0.47 + bounce * 0.38 + contact * (0.22 + pose.z * 0.20));

    // Light from the studio strips bends through both faces of the glass.
    vec2 studio = turn(-0.49) * refracted;
    vec2 split = turn(-0.49) * dispersion;
    float ribbon = band(studio.y - 0.38 + 0.17 * studio.x * studio.x, 0.11);
    float spectrum = band(studio.y + split.y - 0.44 + 0.17 * studio.x * studio.x, 0.07);
    colour = mix(colour, tint, spectrum * 0.44);
    colour = mix(colour, light, ribbon * 0.69);
    float lower = band(studio.y + 0.68 - studio.x * 0.23, 0.48);
    colour = mix(colour, ink, lower * 0.28);
    float filigree = band(sin(studio.y * 22.0 + studio.x * 2.0), 0.10);
    colour = mix(colour, light, filigree * 0.09 * (1.0 - rim));

    // A fine line suspended inside the sphere visibly turns with the tasks.
    float latitude = spin.y + spin.x * 0.42;
    float curve = latitude + sin(spin.z * 5.5 + spin.x * 2.8) * 0.13;
    float cut = smoothstep(-0.68, -0.10, spin.z);
    colour = mix(colour, tint, band(curve + 0.18, 0.075) * cut * 0.55);
    colour = mix(colour, light, band(curve + 0.14, 0.021) * cut * 0.82);
    colour = mix(colour, light, band(curve - 0.30, 0.012) * cut * 0.54);

    float edgeLight = 0.35 + 0.45 * smoothstep(-0.3, 0.9, p.y - p.x * 0.4);
    colour = mix(colour, mix(ink, light, edgeLight), rim * 0.81);
    colour = mix(colour, light, band(radius - 0.985, 0.013) * (0.18 + edgeLight * 0.57));
    float transmission = mix(0.83, 1.0, clamp(rim + lit * 0.34 + ribbon * 0.5, 0.0, 1.0));
    gl_FragColor = vec4(colour, alpha * transmission);
  }
`;

function compile(gl, kind, source) {
  const shader = gl.createShader(kind);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
}

function makeProgram(gl) {
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = vertex && fragment ? gl.createProgram() : null;
  if (program) {
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
  }
  if (vertex) gl.deleteShader(vertex);
  if (fragment) gl.deleteShader(fragment);
  if (program && gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  if (program) gl.deleteProgram(program);
  return null;
}

export function mountGlass(canvas) {
  const gl = canvas.getContext("webgl", { alpha: true, antialias: false, premultipliedAlpha: false, powerPreference: "low-power" });
  if (!gl) return null;
  let program, buffer, uniforms;
  let pose = [0, 0, 0];
  const scheme = matchMedia("(prefers-color-scheme: dark)");
  const colourNames = ["base", "ink", "light", "tint"];

  function render() {
    if (!program || !canvas.isConnected) return;
    gl.uniform3fv(uniforms.pose, pose);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function updatePalette() {
    if (!program) return;
    const tokens = getComputedStyle(canvas);
    for (const name of colourNames) {
      const hex = tokens.getPropertyValue(`--lb-glass-${name}`).trim().slice(1);
      const value = [0, 2, 4].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255);
      gl.uniform3fv(uniforms[name], value);
    }
    render();
  }
  function resize() {
    if (!program) return;
    const size = Math.max(1, Math.min(640, Math.round(canvas.clientWidth * Math.min(devicePixelRatio, 2))));
    if (canvas.width !== size || canvas.height !== size) {
      canvas.width = canvas.height = size;
    }
    gl.viewport(0, 0, size, size);
    gl.uniform1f(uniforms.pixel, 2 / size);
    render();
  }
  function initialise() {
    program = makeProgram(gl);
    if (!program) return false;
    gl.useProgram(program);
    buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, "position");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    uniforms = Object.fromEntries([...colourNames, "pose", "pixel"].map(name => [name, gl.getUniformLocation(program, name)]));
    updatePalette();
    resize();
    canvas.dataset.glassReady = "true";
    return true;
  }
  if (!initialise()) return null;

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  const lost = event => { event.preventDefault(); program = null; delete canvas.dataset.glassReady; };
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", initialise);
  scheme.addEventListener("change", updatePalette);
  return {
    draw(nextPose) { pose = nextPose; render(); },
    dispose() {
      observer.disconnect();
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", initialise);
      scheme.removeEventListener("change", updatePalette);
      if (program) {
        gl.deleteBuffer(buffer);
        gl.deleteProgram(program);
      }
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
