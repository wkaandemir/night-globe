// Light-side rim (lazy chunk, layers.daylight): the blue atmosphere edge follows the sun instead of circling the whole globe.
// The ground gets a thin sunlit sliver along that edge; the rest of it, clouds, lights and sky keep the night look. Above zoom 2.4 it fades back (gone at 2.8).
export const DAY_FADE = [2.4, 2.8];
export const dayAmount = (zoom) => {
  const k = Math.min(1, Math.max(0, (zoom - DAY_FADE[0]) / (DAY_FADE[1] - DAY_FADE[0])));
  return 1 - k * k * (3 - 2 * k);
};
export function patch(src, from, to) {
  if (src.split(from).length !== 2) throw new Error(`daylight: shader anchor not found once: ${from}`);
  return src.replace(from, () => to);
}
const SIDE = 'float sideOf(float s) { return mix(0.05, 1.0, smoothstep(-0.35, 0.95, s)); }';
export function patchEarth(src) {
  let s = patch(src, 'uniform vec3 lightDir;', `uniform vec3 lightDir;\n  uniform float uDay;\n  ${SIDE}`);
  s = patch(s, 'float fr = pow(', 'vec3 ground = col;\n    float fr = pow(');
  return patch(s, 'gl_FragColor = vec4(col, 1.0);', `col = mix(col, ground + (col - ground) * sideOf(cos(ang)), uDay);
    // Thin sunlit sliver along the limb: widest towards the sun, tapering to nothing at the sides.
    float mu = 1.0 - lm, edge = 0.42 * smoothstep(0.1, 1.0, cos(ang));
    float sliver = smoothstep(0.0, 0.22, edge - mu) * uDay;
    vec3 lit = (day / (1.0 + 5.0 * lum) + vec3(0.01, 0.045, 0.13)) * mix(vec3(1.0, 0.62, 0.4), vec3(1.0, 0.97, 0.92), sliver);
    col += lit * sliver * 0.8;
    gl_FragColor = vec4(col, 1.0);`);
}
export function patchAtmosphere(src) {
  const s = patch(src, 'uniform vec3 lightDirView;', `uniform vec3 lightDirView;\n  uniform float uDay;\n  ${SIDE}`);
  return patch(s, 'gl_FragColor = vec4(c, 1.0);', 'c *= mix(1.0, sideOf(cos(ang)), uDay);\n    gl_FragColor = vec4(c, 1.0);');
}
const zoomOf = (p, fov) => Math.tan(Math.asin(1 / (1 + Math.hypot(p.x, p.y, p.z - 1)))) / Math.tan(fov * Math.PI / 360);
export function applyDaylight(scene, fov) {
  const uDay = { value: 1 }, jobs = [];
  scene.traverse((o) => {
    const m = o.material, u = m?.uniforms;
    if (!u) return;
    const fn = u.nightMap && u.dayMap ? patchEarth : u.limbNz ? patchAtmosphere : null;
    if (fn) jobs.push([o, fn, fn(m.fragmentShader)]);
  });
  for (const [o, fn, text] of jobs) {
    o.material.fragmentShader = text;
    o.material.uniforms.uDay = uDay;
    o.material.needsUpdate = true;
    if (fn === patchEarth) o.onBeforeRender = (r, s, cam) => { uDay.value = dayAmount(zoomOf(cam.position, fov)); };
  }
  return uDay;
}
