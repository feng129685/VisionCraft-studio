import { VERT, FRAG, link } from './morph-shader.js';
import forest from './assets/morph-scenes/forest.jpg';
import mountain from './assets/morph-scenes/mountain.jpg';
import lake from './assets/morph-scenes/lake.jpg';
import hills from './assets/morph-scenes/hills.jpg';
import wildflowers from './assets/morph-scenes/wildflowers.jpg';
import coast from './assets/morph-scenes/coast.jpg';

const scenes = [hills, forest, mountain, lake, wildflowers, coast];
const duration = 1500;

// Keep the ordinary image visible between dissolves. Only the transition needs GPU frames.
function makeDissolve(canvas) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false });
  if (!gl) return null;
  const program = link(gl, VERT, FRAG);
  gl.useProgram(program);
  const location = name => gl.getUniformLocation(program, 'u_' + name);
  const progress = location('progress');
  const resolution = location('resolution');
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'a_position');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  for (const [key, value] of Object.entries({ scale: 3.5, edge: .15, drift: .5, direction: 1 })) {
    gl.uniform1f(location(key), value);
  }
  const textures = ['from', 'to'].map((name, index) => {
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + index);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.uniform1i(location(name), index);
    return location(name + 'Aspect');
  });
  return (from, to, direction) => {
    gl.uniform1f(location('direction'), direction);
    for (const [index, image] of [from, to].entries()) {
      gl.activeTexture(gl.TEXTURE0 + index);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.uniform1f(textures[index], image.naturalWidth / image.naturalHeight);
    }
    if (gl.getError() !== gl.NO_ERROR) throw new Error('Unavailable background texture');
    return t => {
      const scale = Math.min(devicePixelRatio, 1440 / Math.max(innerWidth, innerHeight));
      const width = Math.round(innerWidth * scale), height = Math.round(innerHeight * scale);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        gl.viewport(0, 0, width, height);
      }
      gl.uniform2f(resolution, width, height);
      gl.uniform1f(progress, t < .5 ? 16 * t ** 5 : 1 - (-2 * t + 2) ** 5 / 2);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
  };
}

export function mountBackdrop(root, toggle, icon) {
  const canvas = root.querySelector('canvas');
  const [still, incoming] = root.querySelectorAll('img');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const picker = toggle.closest('.background-picker');
  const strip = document.getElementById('background-strip');
  const names = ['绿色山丘', '层叠远山', '星空雪峰', '静湖倒影', '花田', '海岸'];
  let paused = false, scene = 0, timer, frame, dissolve, generation = 0, swipe;
  const playing = () => !paused && !reduce.matches && !document.hidden &&
    (!picker.matches(':hover, :focus-within') || document.activeElement === toggle);
  strip.innerHTML = scenes.map((src, i) => `<button type="button" title="${names[i]}" aria-label="切换至${names[i]}" aria-current="${i === 0}"><img src="${src}" alt="" width="80" height="50" draggable="false" /></button>`).join('');
  const thumbs = Array.from(strip.children);

  function schedule() {
    clearTimeout(timer);
    if (playing()) timer = setTimeout(() => advance(1), 4500);
  }

  async function advance(delta) {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    canvas.hidden = true;
    incoming.style.opacity = 0;
    const token = ++generation;
    scene = (scene + delta + scenes.length) % scenes.length;
    thumbs.forEach((button, i) => button.setAttribute('aria-current', String(i === scene)));
    incoming.src = scenes[scene];
    try {
      await incoming.decode();
    } catch {
      if (token === generation) schedule();
      return;
    }
    if (token !== generation) return;
    if (reduce.matches) {
      still.src = incoming.src;
      return;
    }
    let draw;
    try {
      if (dissolve === undefined) dissolve = makeDissolve(canvas);
      if (dissolve && still.naturalWidth) draw = dissolve(still, incoming, Math.sign(delta));
    } catch {
      dissolve = null;
    }
    const start = performance.now();
    function animate(now) {
      const t = Math.max(0, Math.min(1, (now - start) / duration));
      if (draw && dissolve) {
        draw(t);
        canvas.hidden = false;
      } else incoming.style.opacity = t;
      if (t < 1) {
        frame = requestAnimationFrame(animate);
        return;
      }
      still.src = incoming.src;
      canvas.hidden = true;
      incoming.style.opacity = 0;
      clearTimeout(timer);
      if (playing()) timer = setTimeout(() => advance(1), Math.max(600, 4500 - duration));
    }
    frame = requestAnimationFrame(animate);
  }

  function sync() {
    generation++;
    cancelAnimationFrame(frame);
    if (incoming.naturalWidth && incoming.src === new URL(scenes[scene], location.href).href) still.src = incoming.src;
    canvas.hidden = true;
    incoming.style.opacity = 0;
    toggle.hidden = reduce.matches;
    toggle.title = paused ? '播放背景动效' : '暂停背景动效';
    toggle.setAttribute('aria-label', toggle.title);
    toggle.innerHTML = icon(paused ? 'play' : 'pause');
    schedule();
  }
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    canvas.hidden = true;
    dissolve = null;
  });
  canvas.addEventListener('webglcontextrestored', () => { dissolve = undefined; });
  toggle.onclick = () => { paused = !paused; sync(); };
  document.getElementById('background-prev').onclick = () => advance(-1);
  document.getElementById('background-next').onclick = () => advance(1);
  thumbs.forEach((button, index) => {
    button.onclick = () => { if (scene !== index) advance(index - scene); };
  });
  picker.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    advance(event.key === 'ArrowLeft' ? -1 : 1);
  });
  for (const type of ['mouseenter', 'mouseleave', 'focusin', 'focusout']) {
    picker.addEventListener(type, () => requestAnimationFrame(schedule));
  }
  for (const surface of [document.getElementById('home-page'), picker]) {
    surface.addEventListener('pointerdown', event => { swipe = event.clientX; });
    surface.addEventListener('pointercancel', () => { swipe = null; });
    surface.addEventListener('pointerup', event => {
      if (swipe != null && Math.abs(event.clientX - swipe) > 48) advance(event.clientX < swipe ? 1 : -1);
      swipe = null;
    });
  }
  reduce.addEventListener('change', sync);
  document.addEventListener('visibilitychange', sync);
  sync();
}
