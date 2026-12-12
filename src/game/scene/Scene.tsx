import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import { ACESFilmicToneMapping, AmbientLight, BackSide, BufferGeometry, Color, DirectionalLight, Float32BufferAttribute, FogExp2, Group, HalfFloatType, InstancedMesh, Mesh, Object3D, PCFSoftShadowMap, PerspectiveCamera, Points, SRGBColorSpace, Scene as ThreeScene, ShaderMaterial, SpotLight, AdditiveBlending, DoubleSide, type HemisphereLight, type PointLight, type PointsMaterial, WebGLRenderTarget, PlaneGeometry } from 'three';
import { World } from './World';
import { Player, Viewmodel, type PlayerHandle } from './Player';
import { Vehicle, type VehicleHandle } from './Vehicle';
import { Monsters, type MonstersHandle } from './Monsters';
import { Policeman } from './Policeman';
import { Partner } from './Partner';
import { Npcs } from './Npcs';
import { useGame } from '../store';
import { CASES, WEAPON_ORDER, terrainHeight } from '../sim/content';
import { equipWeapon, fire, interact, laySalt, reloadWeapon, step, toggleFlashlight, type Input } from '../sim/engine';
import { cameraOffsetDrag, decayCameraOffset, mergeDriveInput, mergeMoveInput } from '../sim/input';
import { interiorAt } from '../sim/world';
import { createCameraRig, createMoveYawState, movementInputYaw, recenterYaw, resetCameraRig, stepCamera, RECENTER } from '../sim/camera';
import { controls, resetCameraOffset } from '../controls';
import { roadAudio } from '../audio/mixer';
import type { Palette } from './palette';
import { PlaceLightPool } from './props';
import { glowTexture } from './textures';

const COARSE_POINTER = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
function FilmPass() {
  // A cena é renderizada num alvo HalfFloat: os valores HDR (neon, faróis,
  // lanterna) sobrevivem até aqui, onde ACES + sRGB são aplicados uma vez.
  // Antes o alvo era 8-bit: tudo acima de 1.0 era cortado antes do tone
  // mapping e o glow (limiar 1.6) nunca disparava. MSAA no alvo devolve o
  // antialias que o canvas perdia ao renderizar fora da tela.
  const pass = useMemo(() => {
    const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: COARSE_POINTER ? 2 : 4 });
    const scene = new ThreeScene(); const camera = new PerspectiveCamera();
    const material = new ShaderMaterial({ uniforms: { image: { value: target.texture }, clock: { value: 0 }, resolution: { value: [1, 1] } }, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: `
      uniform sampler2D image; uniform float clock; uniform vec2 resolution; varying vec2 vUv;
      vec3 bright(vec2 uv){ return max(texture2D(image,uv).rgb - vec3(1.18), vec3(0.)); }
      void main(){
        vec2 px = 1.0 / resolution;
        vec2 ca = (vUv - .5) * .0022;
        vec3 col = vec3(texture2D(image, vUv + ca).r, texture2D(image, vUv).g, texture2D(image, vUv - ca).b);
        // glow barato: 8 amostras em cruz/diagonal, só do que passa do limiar
        vec3 glow = bright(vUv + vec2(px.x * 3., 0.)) + bright(vUv - vec2(px.x * 3., 0.))
          + bright(vUv + vec2(0., px.y * 3.)) + bright(vUv - vec2(0., px.y * 3.))
          + bright(vUv + px * 6.) + bright(vUv - px * 6.)
          + bright(vUv + vec2(px.x * 6., -px.y * 6.)) + bright(vUv + vec2(-px.x * 6., px.y * 6.));
        col += glow * .045;
        float luma = dot(col, vec3(.2126, .7152, .0722));
        col = mix(vec3(luma), col, 1.06); // saturação contida: noite, não desenho
        col = (col - .14) * 1.04 + .14; // contraste: sombras profundas, meios-tons legíveis
        col = col * 1.02 + vec3(.0012, .0018, .0035); // pretos azulados, não mortos
        float vignette = smoothstep(.92, .22, length(vUv - .5));
        col *= mix(.76, 1., vignette); // vinheta fecha as bordas (clima de medo)
        float grain = fract(sin(dot(vUv * resolution, vec2(12.9898, 78.233)) + clock) * 43758.5453);
        col += (grain - .5) * .004;
        gl_FragColor = vec4(max(col, vec3(0.)), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
    scene.add(new Mesh(new PlaneGeometry(2, 2), material)); return { target, scene, camera, material };
  }, []);
  useEffect(() => () => { pass.target.dispose(); pass.material.dispose(); }, [pass]);
  useFrame(({ gl, scene, camera, size, clock }) => {
    const width = Math.floor(size.width * gl.getPixelRatio()); const height = Math.floor(size.height * gl.getPixelRatio());
    if (pass.target.width !== width || pass.target.height !== height) pass.target.setSize(width, height);
    const res = pass.material.uniforms['resolution']; if (res) res.value = [width, height]; const t = pass.material.uniforms['clock']; if (t) t.value = clock.elapsedTime;
    gl.setRenderTarget(pass.target); gl.render(scene, camera); gl.setRenderTarget(null); gl.render(pass.scene, pass.camera);
  }, 1);
  return null;
}
function Inputs() {
  useEffect(() => {
    const keyDown = (e: KeyboardEvent) => {
      if (['Tab', 'Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
      controls.keys.add(e.code); if (e.repeat) return;
      const g = useGame.getState(); const s = g.sim;
      if (e.code === 'Tab') { g.toggleJournal(); if (document.pointerLockElement) document.exitPointerLock(); return; }
      if (e.code === 'Escape') { g.pause(); return; }
      if (s.mode !== 'playing' || s.result !== null) return;
      if (e.code === 'KeyE') { roadAudio.start(); if (interact(s) === 'save') g.save(); roadAudio.tone(400, .1); }
      if (e.code === 'KeyF') toggleFlashlight(s);
      // Modos: V alterna terceira/primeira pessoa; T trava/destrava a mira
      // (strafe). Dirigindo a trava não liga (não surpreender ao descer).
      if (e.code === 'KeyV') g.toggleCameraMode();
      if (e.code === 'KeyT' && !s.driving) g.toggleAimLock();
      if (e.code === 'KeyR') reloadWeapon(s);
      if (e.code === 'KeyC') laySalt(s);
      const index = Number(e.code.replace('Digit', '')) - 1; const w = WEAPON_ORDER[index];
      if (e.code.startsWith('Digit') && w) equipWeapon(s, w);
      if (e.code === 'KeyQ') { const i = WEAPON_ORDER.indexOf(s.weapon); const next = WEAPON_ORDER[(i + 1) % WEAPON_ORDER.length]; if (next) equipWeapon(s, next); }
      g.refresh();
    };
    const keyUp = (e: KeyboardEvent) => controls.keys.delete(e.code);
    const move = (e: MouseEvent) => {
      if (!document.pointerLockElement || useGame.getState().sim.mode !== 'playing') return;
      controls.lastLookAt = performance.now();
      if (useGame.getState().sim.driving) {
        const offset = cameraOffsetDrag(controls.camYawOffset, controls.camPitchOffset, e.movementX * .45, e.movementY * .45);
        controls.camYawOffset = offset.yaw; controls.camPitchOffset = offset.pitch;
      } else { controls.yaw -= e.movementX * .0028; controls.pitch = Math.max(-.25, Math.min(.7, controls.pitch + e.movementY * .002)); }
    };
    const mouseButtons = new Set<number>();
    const down = (e: MouseEvent) => {
      if (!(e.target instanceof HTMLCanvasElement) || (e.button !== 0 && e.button !== 2)) return;
      const g = useGame.getState(); if (g.sim.mode !== 'playing' || g.sim.result !== null) return;
      roadAudio.start();
      if (!document.pointerLockElement) { const result = e.target.requestPointerLock(); if (result) void result.catch(() => {}); return; }
      // Segurar o botão mantém a mira por cima do ombro (câmera GTA) e
      // trava o corpo na câmera (strafe temporário); o direito só mira, o
      // esquerdo atira para o centro da mira e mira enquanto segura.
      mouseButtons.add(e.button); controls.aimHeld = true;
      if (e.button === 2) { e.preventDefault(); return; }
      g.sim.player.yaw = controls.yaw;
      if (fire(g.sim, controls.yaw)) roadAudio.shot(g.sim.weapon); g.refresh();
    };
    const up = (e: MouseEvent) => { mouseButtons.delete(e.button); if (mouseButtons.size === 0) controls.aimHeld = false; };
    const contextMenu = (e: MouseEvent) => { if (e.target instanceof HTMLCanvasElement) e.preventDefault(); };
    // Blur só solta o teclado: zerar o toque aqui travava o joystick com o
    // dedo ainda na tela (sem novo pointerdown p/ retomar). Quem encerra o
    // toque é o TouchPointerTracker (up/cancel com graça/expiração).
    const blur = () => { controls.keys.clear(); mouseButtons.clear(); controls.aimHeld = false; };
    const lockChange = () => { if (!document.pointerLockElement) { mouseButtons.clear(); controls.aimHeld = false; if (useGame.getState().sim.mode === 'playing') useGame.getState().pause(); } };
    window.addEventListener('keydown', keyDown); window.addEventListener('keyup', keyUp); window.addEventListener('mousemove', move); window.addEventListener('mousedown', down); window.addEventListener('mouseup', up); window.addEventListener('contextmenu', contextMenu); window.addEventListener('blur', blur); document.addEventListener('pointerlockchange', lockChange);
    return () => { window.removeEventListener('keydown', keyDown); window.removeEventListener('keyup', keyUp); window.removeEventListener('mousemove', move); window.removeEventListener('mousedown', down); window.removeEventListener('mouseup', up); window.removeEventListener('contextmenu', contextMenu); window.removeEventListener('blur', blur); document.removeEventListener('pointerlockchange', lockChange); controls.keys.clear(); };
  }, []);
  return null;
}
/**
 * Névoa baixa localizada: bancos horizontais suaves perto do chão, em vez
 * do fog global claro que lavava a cena inteira (feedback do Paulo). Um
 * InstancedMesh segue o jogador (grade de 6 m p/ não nadar) e outro fica
 * fixo, mais denso, nos lugares assombrados (cemitério, casa, floresta).
 * Alpha radial + deriva lenta no shader; some perto da câmera e longe.
 */
function GroundMist({ palette: p }: { palette: Palette }) {
  const near = useRef<InstancedMesh>(null);
  const haunted = useRef<InstancedMesh>(null);
  const material = useMemo(() => new ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: {
      tint: { value: p.moon.clone().multiplyScalar(.36) },
      clock: { value: 0 }, strength: { value: 1 },
    },
    vertexShader: `varying vec2 vUv; varying vec3 vWorld;
      void main(){ vUv = uv;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `uniform vec3 tint; uniform float clock; uniform float strength;
      varying vec2 vUv; varying vec3 vWorld;
      void main(){
        float r = length(vUv - .5) * 2.;
        float body = pow(max(0., 1. - r), 2.2);
        float drift = .55 + .45 * sin(vWorld.x * .07 + clock * .05)
          * sin(vWorld.z * .06 - clock * .037);
        float dist = distance(cameraPosition, vWorld);
        float fade = smoothstep(5., 16., dist) * (1. - smoothstep(75., 135., dist));
        gl_FragColor = vec4(tint, body * drift * fade * .04 * strength);
      }`,
  }), [p]);
  const hauntedMaterial = useMemo(() => {
    const m = material.clone();
    m.uniforms['strength'] = { value: 1.9 };
    return m;
  }, [material]);
  useEffect(() => () => { material.dispose(); hauntedMaterial.dispose(); }, [material, hauntedMaterial]);

  const layout = (mesh: InstancedMesh, patches: [number, number, number, number][]) => {
    const dummy = new Object3D();
    patches.forEach(([x, y, z, scale], i) => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(-Math.PI / 2, 0, (i * 2.399) % Math.PI);
      dummy.scale.set(scale, scale * .62, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.count = patches.length;
  };
  // Bancos ao redor do jogador (offsets locais determinísticos).
  const nearPatches = useMemo<[number, number, number, number][]>(() => {
    const out: [number, number, number, number][] = [];
    for (let i = 0; i < 52; i++) {
      const a = i * 2.39996; const r = 9 + (i % 13) * 5.4 + Math.sin(i * 7.3) * 3;
      out.push([Math.cos(a) * r, .32 + (i % 4) * .22, Math.sin(a) * r, 13 + (i % 5) * 4.5]);
    }
    return out;
  }, []);
  // Bancos fixos e mais densos nos lugares assombrados.
  const hauntedPatches = useMemo<[number, number, number, number][]>(() => {
    const spots: [number, number][] = [[36, -88], [-65, -195], [110, -240]];
    const out: [number, number, number, number][] = [];
    for (const [cx, cz] of spots) {
      for (let i = 0; i < 16; i++) {
        const a = i * 2.39996 + cx; const r = 4 + (i % 7) * 4.6;
        const x = cx + Math.cos(a) * r; const z = cz + Math.sin(a) * r;
        out.push([x, terrainHeight(x, z) + .4 + (i % 3) * .25, z, 11 + (i % 4) * 4]);
      }
    }
    return out;
  }, []);
  useEffect(() => {
    if (near.current) layout(near.current, nearPatches);
    if (haunted.current) layout(haunted.current, hauntedPatches);
    // layout é estável o bastante; roda uma vez na montagem.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nearPatches, hauntedPatches]);

  useFrame(({ clock }) => {
    const s = useGame.getState().sim;
    const daylight = Math.max(0, Math.sin((s.hour - 6) / 12 * Math.PI));
    // Névoa é da noite: some de dia, engrossa na chuva.
    const strength = (1 - daylight * .92) * (s.weather === 'chuva' ? 1.5 : 1);
    for (const m of [material, hauntedMaterial]) {
      const c = m.uniforms['clock']; if (c) c.value = clock.elapsedTime;
    }
    const sn = material.uniforms['strength']; if (sn) sn.value = strength;
    const sh = hauntedMaterial.uniforms['strength']; if (sh) sh.value = strength * 1.9;
    if (near.current) {
      const snap = 6;
      near.current.position.set(
        Math.round(s.player.x / snap) * snap,
        terrainHeight(s.player.x, s.player.z),
        Math.round(s.player.z / snap) * snap);
      near.current.visible = strength > .03;
    }
    if (haunted.current) haunted.current.visible = strength > .03;
  });
  return <>
    <instancedMesh ref={near} args={[undefined, undefined, nearPatches.length]}
      material={material} renderOrder={6} frustumCulled={false}>
      <planeGeometry args={[1, 1]} />
    </instancedMesh>
    <instancedMesh ref={haunted} args={[undefined, undefined, hauntedPatches.length]}
      material={hauntedMaterial} renderOrder={6} frustumCulled={false}>
      <planeGeometry args={[1, 1]} />
    </instancedMesh>
  </>;
}
function SceneContent({ palette: p }: { palette: Palette }) {
  const player = useRef<PlayerHandle>(null); const car = useRef<VehicleHandle>(null); const monsters = useRef<MonstersHandle>(null);
  const sun = useRef<DirectionalLight>(null); const ambient = useRef<AmbientLight>(null); const hemi = useRef<HemisphereLight>(null); const moon = useRef<Group>(null); const lamp = useRef<SpotLight>(null); const lampSpill = useRef<SpotLight>(null); const lampBeam = useRef<Group>(null); const lampGlow = useRef<PointLight>(null);
  const charFill = useRef<PointLight>(null); const charRim = useRef<PointLight>(null);
  const clues = useRef<(Group | null)[]>([]); const salt = useRef<Mesh>(null); const fireflies = useRef<Points>(null); const rain = useRef<Points>(null);
  const hudClock = useRef(0); const menuTime = useRef(0); const prevSim = useRef(useGame.getState().sim); const ready = useRef(false);
  const prevDriving = useRef(false); const prevCarSpeed = useRef(0);
  const camRig = useRef(createCameraRig()); const moveYaw = useRef(createMoveYawState()); const fogColor = useMemo(() => p.fog.clone(), [p]);
  const rainGeometry = useMemo(() => { const g = new BufferGeometry(); const positions = new Float32Array(700 * 3); for (let i = 0; i < 700; i++) { positions[i * 3] = Math.sin(i * 137.4) * 35; positions[i * 3 + 1] = (i % 40) / 2; positions[i * 3 + 2] = Math.cos(i * 73.3) * 35; } g.setAttribute('position', new Float32BufferAttribute(positions, 3)); return g; }, []);
  const flyGeometry = useMemo(() => { const g = new BufferGeometry(); const pos = []; for (let i = 0; i < 160; i++) pos.push(Math.sin(i * 123.5) * 180, 1 + (i % 8) * .3, Math.cos(i * 87.1) * 240); g.setAttribute('position', new Float32BufferAttribute(pos, 3)); return g; }, []);
  const starGeometry = useMemo(() => { const g = new BufferGeometry(); const pos = []; for (let i = 0; i < 650; i++) { const a = Math.sin(i * 91.7) * Math.PI; const e = .1 + Math.abs(Math.sin(i * 47.3)) * 1.3; const r = 430; pos.push(Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r); } g.setAttribute('position', new Float32BufferAttribute(pos, 3)); return g; }, []);
  const starGeometry2 = useMemo(() => { const g = new BufferGeometry(); const pos = []; for (let i = 0; i < 200; i++) { const a = Math.cos(i * 57.3) * Math.PI; const e = .16 + Math.abs(Math.cos(i * 29.7)) * 1.2; const r = 428; pos.push(Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r); } g.setAttribute('position', new Float32BufferAttribute(pos, 3)); return g; }, []);
  const stars = useRef<Points>(null); const stars2 = useRef<Points>(null);
  const starMat = useRef<PointsMaterial>(null); const starMat2 = useRef<PointsMaterial>(null);
  const sky = useRef<Mesh>(null); const fireflyMat = useRef<PointsMaterial>(null);
  const skyTop = useMemo(() => p.sky.clone(), [p]);
  const skyMaterial = useMemo(() => new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: skyTop }, horizon: { value: fogColor }, dusk: { value: p.amber }, duskAmount: { value: 0 } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `
      uniform vec3 top; uniform vec3 horizon; uniform vec3 dusk; uniform float duskAmount; varying vec3 vDir;
      void main(){
        float h = normalize(vDir).y;
        vec3 col = mix(horizon, top, pow(smoothstep(-.04, .55, h), .8));
        col += dusk * pow(max(0., 1. - abs(h + .015)), 7.) * duskAmount * .55;
        col *= .55 + .45 * smoothstep(-.25, .02, h);
        gl_FragColor = vec4(col, 1.);
      }`,
  }), [p, skyTop, fogColor]);
  const beamMaterial = useMemo(() => new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, fog: false,
    uniforms: { tint: { value: p.amber } },
    vertexShader: `varying vec2 vUv; varying vec3 vNormal; varying vec3 vView;
      void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.);
        vNormal = normalMatrix * normal; vView = -mv.xyz;
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 tint; varying vec2 vUv; varying vec3 vNormal; varying vec3 vView;
      void main(){
        // uv.y=1 no ápice (junto ao jogador), 0 na boca do cone: o feixe
        // some nas duas pontas e só aparece no meio — antes o ápice era o
        // ponto mais brilhante e virava um cone sólido sobre o personagem.
        float along = pow(sin(3.14159 * clamp(vUv.y, 0., 1.)), 1.5);
        float facing = abs(dot(normalize(vNormal), normalize(vView)));
        float alpha = along * pow(facing, 1.4) * .10;
        gl_FragColor = vec4(tint * 1.1, alpha);
      }`,
  }), [p]);
  const moonDisc = useMemo(() => p.moon.clone().multiplyScalar(1.45), [p]);
  useEffect(() => () => { skyMaterial.dispose(); beamMaterial.dispose(); }, [skyMaterial, beamMaterial]);
  useEffect(() => () => { rainGeometry.dispose(); flyGeometry.dispose(); starGeometry.dispose(); starGeometry2.dispose(); }, [rainGeometry, flyGeometry, starGeometry, starGeometry2]);
  useFrame(({ camera, scene, gl, clock, size }, rawDelta) => {
    const g = useGame.getState(); const s = g.sim; const dt = Math.min(rawDelta, .05); menuTime.current += dt;
    if (prevSim.current !== s) { controls.yaw = s.player.yaw; controls.pitch = .12; controls.aimHeld = false; if (g.aimLocked) g.setAimLocked(false); resetCameraOffset(); resetCameraRig(camRig.current); prevSim.current = s; }
    const keyForward = (controls.keys.has('KeyW') ? 1 : 0) - (controls.keys.has('KeyS') ? 1 : 0);
    const keyStrafe = (controls.keys.has('KeyD') ? 1 : 0) - (controls.keys.has('KeyA') ? 1 : 0);
    const movement = s.driving
      ? mergeDriveInput(keyForward, keyStrafe, controls.touchForward, controls.touchStrafe)
      : mergeMoveInput(keyForward, keyStrafe, controls.touchForward, controls.touchStrafe);
    // Toque (GTA): arrastar olha ao redor sem virar o personagem — o rumo
    // de movimento fica desacoplado do olhar e a câmera recentraliza atrás
    // ao soltar. Teclado/mouse e mira segurada: movimento relativo à câmera,
    // como sempre foi no desktop.
    const usingKeys = keyForward !== 0 || keyStrafe !== 0; void usingKeys;
    // Mira travada (toggle Travar/T ou segurar botão direito/Atirar): corpo
    // gira junto com a câmera e o movimento é strafe relativo a ela — sem
    // desacoplar o rumo (movementInputYaw) nem recentralizar por baixo.
    const aimLocked = !s.driving && (g.aimLocked || controls.aimHeld);
    // Roblox mobile: movimento relativo à câmera; o personagem vira
    // sozinho para a direção em que anda (engine). Sem rumo desacoplado.
    moveYaw.current.baseYaw = null;
    const inputYaw = controls.yaw;
    const input: Input = { ...movement, run: controls.keys.has('ShiftLeft') || controls.keys.has('ShiftRight') || controls.touchRun, jump: controls.keys.has('Space') || controls.touchJump, yaw: inputYaw, aimLocked };
    step(s, input, dt);
    roadAudio.update(s.time, s.emf, s.driving, s.car.speed, g.muted, s.mode === 'playing', s.weather === 'chuva', s.driving ? movement.forward : 0);
    if (s.driving && prevCarSpeed.current - Math.abs(s.car.speed) > 7 && prevCarSpeed.current > 9) roadAudio.crash();
    prevCarSpeed.current = s.driving ? Math.abs(s.car.speed) : 0;
    player.current?.draw(s); car.current?.draw(s); monsters.current?.draw(s);
    const daylight = Math.max(0, Math.sin((s.hour - 6) / 12 * Math.PI));
    // crepúsculo: faixa quente no horizonte e na luz direcional perto das 6h/18h
    const dusk = Math.min(1, Math.exp(-((s.hour - 18.15) ** 2) / 1.1) + Math.exp(-((s.hour - 5.85) ** 2) / 1.1));
    fogColor.copy(p.fog).lerp(p.day, daylight * .72); scene.background = fogColor;
    if (scene.fog instanceof FogExp2) {
      scene.fog.color.copy(fogColor);
      // Fog global só fecha o horizonte: denso demais, ele lavava a cena
      // de cinza-esverdeado e matava o contraste (prints do Paulo). A
      // névoa que se vê é a baixa e localizada do GroundMist.
      scene.fog.density = s.weather === 'chuva' ? .0058 : .0026 - daylight * .0011;
    }
    // Meio-termo (v13): a v12 clareou demais ("ficou muito claro") somando
    // exposição+ambiente+hemisfério+IBL+luar todos altos. A noite recua em
    // todas as frentes de preenchimento; os termos de dia compensam para o
    // meio-dia ficar exatamente como antes (exposição 1.14, IBL 1.07).
    // Quem destaca à noite são as fontes quentes (postes/janelas/lanterna).
    gl.toneMappingExposure = 1.10 + daylight * .04;
    scene.environmentIntensity = .34 + daylight * .73;
    skyTop.copy(p.sky).lerp(p.day, daylight * .85);
    const duskUniform = skyMaterial.uniforms['duskAmount']; if (duskUniform) duskUniform.value = dusk;
    if (sky.current) sky.current.position.set(s.player.x, 0, s.player.z);
    if (sun.current) {
      // luar azul forte e direcional (é ele que desenha as sombras); de dia
      // vira sol quente. Posição alinhada com a lua visível no céu.
      sun.current.intensity = 1.30 + daylight * 2.35; // luar legível, sem virar sol azul
      sun.current.color.copy(p.moon).lerp(p.amber, dusk * .8).lerp(p.paper, daylight * .55);
      // alvo quantizado na grade do mapa de sombra: sem tremulação das bordas
      const snap = 88 / (COARSE_POINTER ? 1024 : 2048);
      const tx = Math.round(s.player.x / snap) * snap; const tz = Math.round(s.player.z / snap) * snap;
      sun.current.position.set(tx - 52, 58, tz - 76);
      sun.current.target.position.set(tx, 0, tz); sun.current.target.updateMatrixWorld();
    }
    // Ambiente/hemisfério frios e contidos à noite: o piso só garante
    // leitura das silhuetas (lado na sombra ~20% de brilho); quem modela
    // é o luar direcional e quem destaca são as luzes quentes.
    if (ambient.current) {
      ambient.current.intensity = .26 + daylight * .76;
      ambient.current.color.copy(p.moon).lerp(p.paper, daylight * .8);
    }
    if (hemi.current) hemi.current.intensity = .48 + daylight * 1.02;
    // Fill quente + rim frio acompanhando a dupla (só à noite, alcance
    // curto, sem sprite/halo): fill atrás/lado da câmera lê o corpo
    // que a câmera vê; rim à frente desenha a silhueta. Intensidades
    // baixas de propósito — nada de bola de luz (histórico de halos).
    {
      const night = (1 - daylight) * (s.driving || s.mode === 'menu' ? 0 : 1);
      const fx = Math.sin(controls.yaw); const fz = Math.cos(controls.yaw);
      const rx = -Math.cos(controls.yaw); const rz = Math.sin(controls.yaw);
      const gy = terrainHeight(s.player.x, s.player.z) + s.player.y;
      // ponto médio da dupla: a parceira entra no mesmo fill
      const mx = (s.player.x + s.partner.x) / 2; const mz = (s.player.z + s.partner.z) / 2;
      if (charFill.current) {
        charFill.current.intensity = 3.4 * night;
        charFill.current.position.set(mx - fx * 2.4 - rx * 1.5, gy + 2.3, mz - fz * 2.4 - rz * 1.5);
      }
      if (charRim.current) {
        charRim.current.intensity = 2.2 * night;
        charRim.current.position.set(mx + fx * 3.1 + rx * .8, gy + 2.5, mz + fz * 3.1 + rz * .8);
      }
    }
    if (moon.current) { moon.current.visible = daylight < .3; moon.current.position.set(s.player.x - 150, 100, s.player.z - 220); }
    const starFade = Math.max(0, 1 - daylight * 2.6);
    if (stars.current) { stars.current.visible = starFade > .02; stars.current.position.set(s.player.x, 0, s.player.z); }
    if (stars2.current) { stars2.current.visible = starFade > .02; stars2.current.position.set(s.player.x, 0, s.player.z); }
    if (starMat.current) starMat.current.opacity = starFade * (.68 + Math.sin(clock.elapsedTime * 1.7) * .14);
    if (starMat2.current) starMat2.current.opacity = starFade * (.82 + Math.sin(clock.elapsedTime * 2.6 + 1.3) * .16);
    if (s.mode === 'menu') {
      camera.position.set(23 + Math.sin(menuTime.current * .04) * 2, 6.5, 35); camera.lookAt(-5, 2.5, -2);
      if (camera instanceof PerspectiveCamera && camera.fov !== 60) { camera.fov = 60; camera.updateProjectionMatrix(); }
      resetCameraRig(camRig.current);
    } else {
      if (s.driving !== prevDriving.current) {
        // Entrou: câmera centrada atrás do carro. Desceu: olhar alinhado ao
        // rumo do carro. Sem reset de pitch: o rig mistura os enquadramentos
        // e a transição entrar/sair desliza em vez de cortar.
        if (!s.driving) controls.yaw = s.car.yaw;
        resetCameraOffset(); prevDriving.current = s.driving;
      }
      const now = performance.now();
      if (s.driving) {
        // Olhar ao redor arrastando; ao soltar, volta suave p/ trás do carro.
        if (!controls.lookHeld && now - controls.lastLookAt > 800) {
          const decayed = decayCameraOffset(controls.camYawOffset, controls.camPitchOffset, dt, 1.15);
          controls.camYawOffset = decayed.yaw; controls.camPitchOffset = decayed.pitch;
        }
      } else if (s.mode === 'playing' && s.player.moving && !g.aimLocked && !controls.aimHeld && s.shot <= 0
        && keyForward === 0 && keyStrafe === 0
        && !controls.lookHeld && now - controls.lastLookAt > RECENTER.delayMs) {
        // Andando sem mexer na mira: recentraliza devagar atrás do Mercer.
        controls.yaw = recenterYaw(controls.yaw, s.player.yaw, dt);
      }
      // Mirando/travado, o corpo encara a mira (o step já faz isso andando;
      // aqui cobre parado/pausado, p/ a pose acompanhar a câmera).
      if (!s.driving && (g.aimLocked || controls.aimHeld)) s.player.yaw = controls.yaw;
      const cam = stepCamera(camRig.current, {
        target: s.player,
        groundY: terrainHeight(s.player.x, s.player.z),
        jumpY: s.player.y,
        yaw: s.driving ? s.car.yaw + controls.camYawOffset : controls.yaw,
        pitch: s.driving ? .12 + controls.camPitchOffset : controls.pitch,
        driving: s.driving,
        carSpeed: s.car.speed,
        moving: s.player.moving,
        running: s.player.running,
        // Travado/segurando = mira cheia por cima do ombro; tiro solto dá
        // um zoom curto. (Primeira pessoa: viewmodel consome cameraMode.)
        aiming: s.mode !== 'playing' ? 0 : (g.aimLocked || controls.aimHeld) ? 1 : s.shot > 0 ? .55 : 0,
        interior: s.driving ? null : interiorAt(s.player.x, s.player.z),
        aspect: size.width / Math.max(1, size.height), zoom: controls.camZoom,
      }, dt);
      camera.position.set(cam.position.x, cam.position.y, cam.position.z);
      camera.lookAt(cam.focus.x, cam.focus.y, cam.focus.z);
      if (camera instanceof PerspectiveCamera && Math.abs(camera.fov - cam.fov) > .01) {
        camera.fov = cam.fov; camera.updateProjectionMatrix();
      }
      // Primeira pessoa (botão Câmera / V): olhos do caçador + viewmodel
      // (Player.tsx). Dirigindo volta p/ a câmera do carro; interiores e
      // parceira seguem normais (só o corpo do caçador some).
      if (controls.cameraMode === 'first' && !s.driving && s.mode === 'playing') {
        const aimPitch = (controls.pitch - .12) * .92 + .03;
        const headBob = s.player.moving ? Math.sin(clock.elapsedTime * 7.5) * .018 : 0;
        const eyeY = terrainHeight(s.player.x, s.player.z) + 1.66 + s.player.y + headBob;
        camera.position.set(
          s.player.x + Math.sin(controls.yaw) * .1, eyeY,
          s.player.z + Math.cos(controls.yaw) * .1);
        camera.lookAt(
          camera.position.x + Math.sin(controls.yaw) * Math.cos(aimPitch) * 10,
          eyeY - Math.sin(aimPitch) * 10,
          camera.position.z + Math.cos(controls.yaw) * Math.cos(aimPitch) * 10);
        if (camera instanceof PerspectiveCamera && Math.abs(camera.fov - 68) > .01) {
          camera.fov = 68; camera.updateProjectionMatrix();
        }
      }
    }
    // Lanterna (pedido do Paulo: "não está iluminando direito"): dois
    // spots seguindo a mira (yaw + pitch) — centro quente focado de
    // longo alcance + spill largo de bordas suaves. O equilíbrio que
    // faltava nas rodadas anteriores (150->58->32 estourando/fraca):
    // decay físico maior e origem à frente/lado do personagem, então o
    // chão próximo e o corpo não estouram e a estrada/casas/criaturas
    // a 10-35 m acendem. Tremulação leve perto de fantasma/espírito.
    const lampOn = s.flashlight && !s.driving && s.mode !== 'menu';
    {
      const aimPitch = (controls.pitch - .12) * .92 + .03;
      const fx = Math.sin(controls.yaw) * Math.cos(aimPitch);
      const fy = -Math.sin(aimPitch);
      const fz = Math.cos(controls.yaw) * Math.cos(aimPitch);
      const rx = -Math.cos(controls.yaw); const rz = Math.sin(controls.yaw);
      const first = controls.cameraMode === 'first';
      const ahead = first ? .45 : 1.9;
      const ox = s.player.x + fx * ahead + rx * .28;
      const oy = terrainHeight(s.player.x, s.player.z) + 1.62 + s.player.y;
      const oz = s.player.z + fz * ahead + rz * .28;
      let ghostNear = 0;
      for (const m of s.monsters) {
        if (m.kind !== 'fantasma' && m.kind !== 'espirito') continue;
        const d = Math.hypot(m.x - s.player.x, m.z - s.player.z);
        ghostNear = Math.max(ghostNear, Math.max(0, 1 - d / 20));
      }
      const tNow = clock.elapsedTime;
      const flicker = 1 - ghostNear * .16
        * (.5 + .5 * Math.sin(tNow * 23 + Math.sin(tNow * 7.3) * 2.2));
      const setSpot = (spot: SpotLight | null, intensity: number) => {
        if (!spot) return;
        spot.intensity = lampOn ? intensity * flicker : 0;
        spot.position.set(ox, oy, oz);
        spot.target.position.set(ox + fx * 32, oy + fy * 32, oz + fz * 32);
        spot.target.updateMatrixWorld();
      };
      setSpot(lamp.current, 210);      // centro quente: ~3,4 a 10 m, ~1,1 a 20 m, ~0,45 a 35 m
      setSpot(lampSpill.current, 70);  // spill: ~1,5 a 10 m, bordas suaves
      if (lampGlow.current) {
        lampGlow.current.intensity = lampOn ? .55 * flicker : 0;
        lampGlow.current.position.set(
          s.player.x + fx * .9, oy + .15, s.player.z + fz * .9);
      }
      if (lampBeam.current) {
        lampBeam.current.visible = lampOn;
        lampBeam.current.position.set(
          s.player.x + fx * .55 + rx * .2, oy, s.player.z + fz * .55 + rz * .2);
        lampBeam.current.rotation.order = 'YXZ';
        lampBeam.current.rotation.set(aimPitch, controls.yaw, 0);
      }
    }
    CASES.flatMap(c => c.clues).forEach((c, i) => { const obj = clues.current[i]; if (obj) { obj.visible = !s.clues.includes(c.id) && s.flashlight; obj.position.y = terrainHeight(c.x, c.z) + .55 + Math.sin(clock.elapsedTime * 2 + i) * .08; obj.rotation.y += dt; } });
    if (salt.current) { salt.current.visible = s.salt !== null; if (s.salt) salt.current.position.set(s.salt.x, terrainHeight(s.salt.x, s.salt.z) + .06, s.salt.z); }
    if (fireflies.current) { fireflies.current.visible = daylight < .3; fireflies.current.rotation.y = Math.sin(clock.elapsedTime * .04) * .03; }
    if (fireflyMat.current) fireflyMat.current.opacity = .55 + Math.sin(clock.elapsedTime * 2.2) * .3;
    if (rain.current) { rain.current.visible = s.weather === 'chuva'; rain.current.position.set(s.player.x, 0, s.player.z); const pos = rainGeometry.attributes['position']; if (pos && s.weather === 'chuva') { for (let i = 0; i < pos.count; i++) pos.setY(i, (pos.getY(i) - dt * 19 + 20) % 20); pos.needsUpdate = true; } }
    hudClock.current += dt;
    if (hudClock.current > (s.driving ? .08 : .15)) { hudClock.current = 0; g.refresh(); }
    if (!ready.current && car.current) { const wrapper = gl.domElement.parentElement; if (wrapper) wrapper.dataset['sceneReady'] = '1'; ready.current = true; }
  });
  return <>
    <fogExp2 attach="fog" args={[p.fog, .0026]} />
    <GroundMist palette={p} />
    {/* céu em gradiente (1 draw call): zênite escuro, horizonte = cor do fog */}
    <mesh ref={sky} material={skyMaterial} renderOrder={-10} frustumCulled={false}>
      <sphereGeometry args={[600, 24, 14]} />
    </mesh>
    <ambientLight ref={ambient} color={p.moon} intensity={.26} />
    <hemisphereLight ref={hemi} args={[p.moon, p.ground, .48]} />
    {/* fill/rim da dupla (ver bloco no useFrame): pontuais curtas, sem halo */}
    <pointLight ref={charFill} color={p.amber} intensity={0} distance={9} decay={1.9} />
    <pointLight ref={charRim} color={p.moon} intensity={0} distance={8} decay={1.9} />
    {/* única luz com sombra da cena: frustum justo ao redor do jogador */}
    <directionalLight ref={sun} position={[-52, 58, -76]} intensity={1.30} castShadow
      shadow-mapSize={COARSE_POINTER ? [1024, 1024] : [2048, 2048]}
      shadow-camera-left={-44} shadow-camera-right={44} shadow-camera-top={44} shadow-camera-bottom={-44}
      shadow-camera-near={20} shadow-camera-far={240} shadow-bias={-0.00015} shadow-normalBias={.07} />
    <Suspense fallback={null}><Environment resolution={64}><Lightformer intensity={1.2} color={p.moon} position={[0, 15, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[40, 40, 1]} /><Lightformer intensity={1.1} color={p.amber} position={[-20, 8, 0]} rotation={[0, Math.PI / 2, 0]} scale={[20, 5, 1]} /></Environment></Suspense>
    <PlaceLightPool />
    <group ref={moon} position={[-150, 100, -220]}>
      <sprite scale={[170, 170, 1]}>
        <spriteMaterial map={glowTexture()} color={p.moon} transparent opacity={.09} blending={AdditiveBlending} depthWrite={false} fog={false} />
      </sprite>
      <sprite scale={[92, 92, 1]}>
        <spriteMaterial map={glowTexture()} color={p.moon} transparent opacity={.36} blending={AdditiveBlending} depthWrite={false} fog={false} />
      </sprite>
      <mesh><sphereGeometry args={[7, 24, 18]} /><meshBasicMaterial color={moonDisc} fog={false} /></mesh>
      {([[-2.4, 1.8, 1.5], [2.2, -1.4, 1.1], [.6, 3.1, .8], [-1.2, -3, .9]] as [number, number, number][]).map(([x, y, r], i) =>
        <mesh key={i} position={[x, y, 6.82]}><circleGeometry args={[r, 14]} />
          <meshBasicMaterial color={p.stone} transparent opacity={.5} fog={false} /></mesh>)}
    </group>
    <points ref={stars} geometry={starGeometry} frustumCulled={false}>
      <pointsMaterial ref={starMat} color={p.paper} size={1.35} sizeAttenuation={false} transparent opacity={.7} depthWrite={false} fog={false} />
    </points>
    <points ref={stars2} geometry={starGeometry2} frustumCulled={false}>
      <pointsMaterial ref={starMat2} color={p.moon} size={2.5} sizeAttenuation={false} transparent opacity={.85} depthWrite={false} fog={false} />
    </points>
    <World palette={p} /><Player ref={player} palette={p} /><Viewmodel palette={p} /><Suspense fallback={null}><Vehicle ref={car} palette={p} /></Suspense><Monsters ref={monsters} palette={p} /><Policeman /><Partner /><Npcs />
    {/* lanterna: centro quente focado + spill largo (ver bloco da lanterna) */}
    <spotLight ref={lamp} color={p.paper} intensity={0} angle={.36} penumbra={.55} distance={90} decay={1.65} />
    <spotLight ref={lampSpill} color={p.amber} intensity={0} angle={.68} penumbra={.95} distance={55} decay={1.45} />
    <pointLight ref={lampGlow} color={p.amber} intensity={0} distance={7} decay={1.8} />
    <group ref={lampBeam} visible={false}>
      {/* cone volumétrico fake: some na ponta e nas bordas (shader em beamMaterial) */}
      <mesh position={[0, -.55, 11]} rotation={[-Math.PI / 2 - .05, 0, 0]} material={beamMaterial}>
        <coneGeometry args={[5.4, 22, 24, 1, true]} />
      </mesh>
    </group>
    {CASES.flatMap(c => c.clues).map((c, i) => <group key={c.id} ref={g => { clues.current[i] = g; }} position={[c.x, terrainHeight(c.x, c.z) + .5, c.z]}>
      <mesh><octahedronGeometry args={[.22]} /><meshStandardMaterial color={p.amber} emissive={p.amber} emissiveIntensity={3} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -.3, 0]}><ringGeometry args={[.6, .7, 16]} /><meshBasicMaterial color={p.amber} transparent opacity={.5} /></mesh>
    </group>)}
    <mesh ref={salt} visible={false} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[4, 4.2, 48]} /><meshStandardMaterial color={p.paper} emissive={p.paper} emissiveIntensity={.4} /></mesh>
    <points ref={fireflies} geometry={flyGeometry}><pointsMaterial ref={fireflyMat} color={p.amber} size={.17} transparent opacity={.7} sizeAttenuation depthWrite={false} /></points>
    <points ref={rain} geometry={rainGeometry} visible={false}><pointsMaterial color={p.moon} size={.07} transparent opacity={.55} /></points>
    <FilmPass /><Inputs />
  </>;
}
export function GameScene({ palette }: { palette: Palette }) {
  return <Canvas className="game-canvas" shadows dpr={[1, 1.3]}
    camera={{ fov: 60, near: .1, far: 700, position: [23, 6.5, 35] }}
    gl={{ antialias: true, powerPreference: 'high-performance' }}
    onCreated={({ gl }) => {
      // ACES cinematográfico + saída sRGB explícitos (o FilmPass aplica os
      // dois no quad final, sobre a imagem HDR). Sombras suaves PCF.
      gl.toneMapping = ACESFilmicToneMapping;
      gl.toneMappingExposure = 1.10;
      gl.outputColorSpace = SRGBColorSpace;
      gl.shadowMap.type = PCFSoftShadowMap;
    }}><SceneContent palette={palette} /></Canvas>;
}
