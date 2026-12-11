import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import { AmbientLight, BufferGeometry, Color, DirectionalLight, Float32BufferAttribute, FogExp2, Group, Mesh, PerspectiveCamera, Points, Scene as ThreeScene, ShaderMaterial, SpotLight, Vector3, AdditiveBlending, DoubleSide, type PointLight, WebGLRenderTarget, PlaneGeometry } from 'three';
import { World } from './World';
import { Player, type PlayerHandle } from './Player';
import { Vehicle, type VehicleHandle } from './Vehicle';
import { Monsters, type MonstersHandle } from './Monsters';
import { Policeman } from './Policeman';
import { useGame } from '../store';
import { CASES, WEAPON_ORDER, terrainHeight } from '../sim/content';
import { equipWeapon, fire, interact, laySalt, reloadWeapon, step, toggleFlashlight, type Input } from '../sim/engine';
import { cameraOffsetDrag, decayCameraOffset, mergeDriveInput, mergeMoveInput } from '../sim/input';
import { interiorAt, segmentHitT } from '../sim/world';
import { controls, resetCameraOffset } from '../controls';
import { roadAudio } from '../audio/mixer';
import type { Palette } from './palette';
function FilmPass() {
  const pass = useMemo(() => {
    const target = new WebGLRenderTarget(1, 1); const scene = new ThreeScene(); const camera = new PerspectiveCamera();
    const material = new ShaderMaterial({ uniforms: { image: { value: target.texture }, clock: { value: 0 }, resolution: { value: [1, 1] } }, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: `
      uniform sampler2D image; uniform float clock; uniform vec2 resolution; varying vec2 vUv;
      void main(){ vec3 col=texture2D(image,vUv).rgb; vec2 px=1.0/resolution;
      vec3 glow=texture2D(image,vUv+vec2(px.x*2.,0.)).rgb+texture2D(image,vUv-vec2(px.x*2.,0.)).rgb;
      col+=max(glow-vec3(1.6),vec3(0.))*0.06;
      float vignette=smoothstep(.85,.18,length(vUv-.5)); col*=mix(.68,1.,vignette);
      float grain=fract(sin(dot(vUv*resolution,vec2(12.9898,78.233))+clock)*43758.5453);
      col+=(grain-.5)*.018; gl_FragColor=vec4(max(col,vec3(0.)),1.);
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
    const down = (e: MouseEvent) => {
      if (!(e.target instanceof HTMLCanvasElement) || e.button !== 0) return;
      const g = useGame.getState(); if (g.sim.mode !== 'playing' || g.sim.result !== null) return;
      roadAudio.start();
      if (!document.pointerLockElement) { const result = e.target.requestPointerLock(); if (result) void result.catch(() => {}); return; }
      g.sim.player.yaw = controls.yaw;
      if (fire(g.sim, controls.yaw)) roadAudio.shot(g.sim.weapon); g.refresh();
    };
    // Blur só solta o teclado: zerar o toque aqui travava o joystick com o
    // dedo ainda na tela (sem novo pointerdown p/ retomar). Quem encerra o
    // toque é o TouchPointerTracker (up/cancel com graça/expiração).
    const blur = () => { controls.keys.clear(); };
    const lockChange = () => { if (!document.pointerLockElement && useGame.getState().sim.mode === 'playing') useGame.getState().pause(); };
    window.addEventListener('keydown', keyDown); window.addEventListener('keyup', keyUp); window.addEventListener('mousemove', move); window.addEventListener('mousedown', down); window.addEventListener('blur', blur); document.addEventListener('pointerlockchange', lockChange);
    return () => { window.removeEventListener('keydown', keyDown); window.removeEventListener('keyup', keyUp); window.removeEventListener('mousemove', move); window.removeEventListener('mousedown', down); window.removeEventListener('blur', blur); document.removeEventListener('pointerlockchange', lockChange); controls.keys.clear(); };
  }, []);
  return null;
}
function SceneContent({ palette: p }: { palette: Palette }) {
  const player = useRef<PlayerHandle>(null); const car = useRef<VehicleHandle>(null); const monsters = useRef<MonstersHandle>(null);
  const sun = useRef<DirectionalLight>(null); const ambient = useRef<AmbientLight>(null); const moon = useRef<Group>(null); const lamp = useRef<SpotLight>(null); const lampBeam = useRef<Group>(null); const lampGlow = useRef<PointLight>(null);
  const clues = useRef<(Group | null)[]>([]); const salt = useRef<Mesh>(null); const fireflies = useRef<Points>(null); const rain = useRef<Points>(null);
  const hudClock = useRef(0); const menuTime = useRef(0); const prevSim = useRef(useGame.getState().sim); const ready = useRef(false);
  const prevDriving = useRef(false); const prevCarSpeed = useRef(0);
  const focus = useMemo(() => new Vector3(), []); const cameraTarget = useMemo(() => new Vector3(), []); const fogColor = useMemo(() => p.fog.clone(), [p]);
  const rainGeometry = useMemo(() => { const g = new BufferGeometry(); const positions = new Float32Array(700 * 3); for (let i = 0; i < 700; i++) { positions[i * 3] = Math.sin(i * 137.4) * 35; positions[i * 3 + 1] = (i % 40) / 2; positions[i * 3 + 2] = Math.cos(i * 73.3) * 35; } g.setAttribute('position', new Float32BufferAttribute(positions, 3)); return g; }, []);
  const flyGeometry = useMemo(() => { const g = new BufferGeometry(); const pos = []; for (let i = 0; i < 160; i++) pos.push(Math.sin(i * 123.5) * 180, 1 + (i % 8) * .3, Math.cos(i * 87.1) * 240); g.setAttribute('position', new Float32BufferAttribute(pos, 3)); return g; }, []);
  const starGeometry = useMemo(() => { const g = new BufferGeometry(); const pos = []; for (let i = 0; i < 700; i++) { const a = Math.sin(i * 91.7) * Math.PI; const e = .12 + Math.abs(Math.sin(i * 47.3)) * 1.25; const r = 420; pos.push(Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r); } g.setAttribute('position', new Float32BufferAttribute(pos, 3)); return g; }, []);
  const stars = useRef<Points>(null);
  useEffect(() => () => { rainGeometry.dispose(); flyGeometry.dispose(); starGeometry.dispose(); }, [rainGeometry, flyGeometry, starGeometry]);
  useFrame(({ camera, scene, gl, clock }, rawDelta) => {
    const g = useGame.getState(); const s = g.sim; const dt = Math.min(rawDelta, .05); menuTime.current += dt;
    if (prevSim.current !== s) { controls.yaw = s.player.yaw; controls.pitch = .12; resetCameraOffset(); prevSim.current = s; }
    const keyForward = (controls.keys.has('KeyW') ? 1 : 0) - (controls.keys.has('KeyS') ? 1 : 0);
    const keyStrafe = (controls.keys.has('KeyD') ? 1 : 0) - (controls.keys.has('KeyA') ? 1 : 0);
    const movement = s.driving
      ? mergeDriveInput(keyForward, keyStrafe, controls.touchForward, controls.touchStrafe)
      : mergeMoveInput(keyForward, keyStrafe, controls.touchForward, controls.touchStrafe);
    const input: Input = { ...movement, run: controls.keys.has('ShiftLeft') || controls.keys.has('ShiftRight') || controls.touchRun, jump: controls.keys.has('Space') || controls.touchJump, yaw: controls.yaw };
    step(s, input, dt);
    roadAudio.update(s.time, s.emf, s.driving, s.car.speed, g.muted, s.mode === 'playing', s.weather === 'chuva', s.driving ? movement.forward : 0);
    if (s.driving && prevCarSpeed.current - Math.abs(s.car.speed) > 7 && prevCarSpeed.current > 9) roadAudio.crash();
    prevCarSpeed.current = s.driving ? Math.abs(s.car.speed) : 0;
    player.current?.draw(s); car.current?.draw(s); monsters.current?.draw(s);
    const daylight = Math.max(0, Math.sin((s.hour - 6) / 12 * Math.PI));
    fogColor.copy(p.fog).lerp(p.day, daylight * .7); scene.background = fogColor;
    if (scene.fog instanceof FogExp2) { scene.fog.color.copy(fogColor); scene.fog.density = s.weather === 'chuva' ? .009 : .0065 - daylight * .003; }
    if (sun.current) { sun.current.intensity = .9 + daylight * 2; sun.current.color.copy(p.moon).lerp(p.amber, daylight); sun.current.position.set(s.player.x + 50, 65, s.player.z - 40); sun.current.target.position.set(s.player.x, 0, s.player.z); sun.current.target.updateMatrixWorld(); }
    if (ambient.current) ambient.current.intensity = .72 + daylight * .6;
    if (moon.current) { moon.current.visible = daylight < .25; moon.current.position.set(s.player.x - 150, 100, s.player.z - 220); }
    if (stars.current) { stars.current.visible = daylight < .35; stars.current.position.set(s.player.x, 0, s.player.z); }
    if (s.mode === 'menu') {
      camera.position.set(23 + Math.sin(menuTime.current * .04) * 2, 6.5, 35); camera.lookAt(-5, 2.5, -2);
    } else {
      if (s.driving !== prevDriving.current) {
        // Entrou: câmera centrada atrás do carro. Desceu: olhar alinhado ao
        // rumo do carro (antes voltava p/ a direção de antes de entrar).
        if (!s.driving) controls.yaw = s.car.yaw;
        controls.pitch = .12; resetCameraOffset(); prevDriving.current = s.driving;
      }
      if (!s.driving) resetCameraOffset();
      else if (performance.now() - controls.lastLookAt > 500) { const decayed = decayCameraOffset(controls.camYawOffset, controls.camPitchOffset, dt); controls.camYawOffset = decayed.yaw; controls.camPitchOffset = decayed.pitch; }
      const yaw = s.driving ? s.car.yaw + controls.camYawOffset : controls.yaw;
      const pitch = controls.pitch + (s.driving ? controls.camPitchOffset : 0);
      const back = s.driving ? 10.5 + Math.min(3.5, Math.abs(s.car.speed) * .09) : 7.5; const y = terrainHeight(s.player.x, s.player.z);
      const side = s.driving ? 0 : 1.7;
      cameraTarget.set(s.player.x - Math.sin(yaw) * back - Math.cos(yaw) * side, y + (s.driving ? 4.4 + pitch * 4.5 : 3.9 + pitch * 5), s.player.z - Math.cos(yaw) * back + Math.sin(yaw) * side);
      // Fase 3: a câmera não entra em parede/prédio — encurta o braço até o impacto.
      const head = { x: s.player.x, z: s.player.z };
      const hitT = segmentHitT(head, cameraTarget, .45);
      if (hitT !== null && hitT < 1) {
        const t = Math.max(.16, hitT * .92);
        cameraTarget.x = head.x + (cameraTarget.x - head.x) * t;
        cameraTarget.z = head.z + (cameraTarget.z - head.z) * t;
        cameraTarget.y = y + 2.1 + (cameraTarget.y - y - 2.1) * t + (s.driving ? (1 - t) * 3.2 : 0);
      }
      camera.position.lerp(cameraTarget, 1 - Math.exp(-6 * dt));
      const floorY = terrainHeight(camera.position.x, camera.position.z) + .7;
      if (camera.position.y < floorY) camera.position.y = floorY;
      focus.set(s.player.x + Math.sin(yaw) * 7, y + 1.6 + s.player.y * .4, s.player.z + Math.cos(yaw) * 7); camera.lookAt(focus);
    }
    const lampOn = s.flashlight && !s.driving && s.mode !== 'menu';
    if (lamp.current) {
      lamp.current.intensity = lampOn ? 280 : 0;
      lamp.current.position.set(s.player.x, terrainHeight(s.player.x, s.player.z) + 1.8 + s.player.y, s.player.z);
      lamp.current.target.position.set(s.player.x + Math.sin(controls.yaw) * 24, terrainHeight(s.player.x, s.player.z) + .3, s.player.z + Math.cos(controls.yaw) * 24); lamp.current.target.updateMatrixWorld();
    }
    if (lampGlow.current) { lampGlow.current.intensity = lampOn ? 7 : 0; lampGlow.current.position.set(s.player.x, terrainHeight(s.player.x, s.player.z) + 1.9 + s.player.y, s.player.z); }
    if (lampBeam.current) { lampBeam.current.visible = lampOn; lampBeam.current.position.set(s.player.x, terrainHeight(s.player.x, s.player.z) + 1.75 + s.player.y, s.player.z); lampBeam.current.rotation.y = controls.yaw; }
    CASES.flatMap(c => c.clues).forEach((c, i) => { const obj = clues.current[i]; if (obj) { obj.visible = !s.clues.includes(c.id) && s.flashlight; obj.position.y = terrainHeight(c.x, c.z) + .55 + Math.sin(clock.elapsedTime * 2 + i) * .08; obj.rotation.y += dt; } });
    if (salt.current) { salt.current.visible = s.salt !== null; if (s.salt) salt.current.position.set(s.salt.x, terrainHeight(s.salt.x, s.salt.z) + .06, s.salt.z); }
    if (fireflies.current) { fireflies.current.visible = daylight < .3; fireflies.current.rotation.y = Math.sin(clock.elapsedTime * .04) * .03; }
    if (rain.current) { rain.current.visible = s.weather === 'chuva'; rain.current.position.set(s.player.x, 0, s.player.z); const pos = rainGeometry.attributes['position']; if (pos && s.weather === 'chuva') { for (let i = 0; i < pos.count; i++) pos.setY(i, (pos.getY(i) - dt * 19 + 20) % 20); pos.needsUpdate = true; } }
    hudClock.current += dt;
    if (hudClock.current > (s.driving ? .08 : .15)) { hudClock.current = 0; g.refresh(); }
    if (!ready.current && car.current) { const wrapper = gl.domElement.parentElement; if (wrapper) wrapper.dataset['sceneReady'] = '1'; ready.current = true; }
  });
  return <>
    <fogExp2 attach="fog" args={[p.fog, .0065]} />
    <ambientLight ref={ambient} intensity={.8} /><hemisphereLight args={[p.moon, p.ground, .65]} />
    <directionalLight ref={sun} position={[50, 65, -40]} intensity={1} castShadow shadow-mapSize={[1024, 1024]} shadow-camera-left={-45} shadow-camera-right={45} shadow-camera-top={45} shadow-camera-bottom={-45} shadow-normalBias={.07} />
    <Suspense fallback={null}><Environment resolution={64}><Lightformer intensity={1} color={p.moon} position={[0, 15, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[40, 40, 1]} /><Lightformer intensity={1.4} color={p.amber} position={[-20, 8, 0]} rotation={[0, Math.PI / 2, 0]} scale={[20, 5, 1]} /></Environment></Suspense>
    <group ref={moon} position={[-150, 100, -220]}>
      <mesh><sphereGeometry args={[7, 18, 14]} /><meshBasicMaterial color={p.moon} fog={false} /></mesh>
      <mesh position={[-2.4, 1.8, 6.2]}><sphereGeometry args={[1.4, 10, 8]} /><meshBasicMaterial color={p.stone} fog={false} /></mesh>
      <mesh><sphereGeometry args={[11.5, 18, 14]} /><meshBasicMaterial color={p.moon} transparent opacity={.14} blending={AdditiveBlending} depthWrite={false} fog={false} /></mesh>
    </group>
    <points ref={stars} geometry={starGeometry}><pointsMaterial color={p.paper} size={1.6} sizeAttenuation={false} transparent opacity={.85} fog={false} /></points>
    <World palette={p} /><Player ref={player} palette={p} /><Suspense fallback={null}><Vehicle ref={car} palette={p} /></Suspense><Monsters ref={monsters} palette={p} /><Policeman />
    <spotLight ref={lamp} color={p.paper} intensity={0} angle={.48} penumbra={.55} distance={62} decay={1.35} />
    <pointLight ref={lampGlow} color={p.amber} intensity={0} distance={9} decay={1.7} />
    <group ref={lampBeam} visible={false}>
      <mesh position={[0, -.35, 7]} rotation={[-Math.PI / 2 - .05, 0, 0]}>
        <coneGeometry args={[3.4, 14, 24, 1, true]} />
        <meshBasicMaterial color={p.amber} transparent opacity={.07} blending={AdditiveBlending} depthWrite={false} side={DoubleSide} fog={false} />
      </mesh>
    </group>
    {CASES.flatMap(c => c.clues).map((c, i) => <group key={c.id} ref={g => { clues.current[i] = g; }} position={[c.x, terrainHeight(c.x, c.z) + .5, c.z]}>
      <mesh><octahedronGeometry args={[.22]} /><meshStandardMaterial color={p.amber} emissive={p.amber} emissiveIntensity={2} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -.3, 0]}><ringGeometry args={[.6, .7, 16]} /><meshBasicMaterial color={p.amber} transparent opacity={.5} /></mesh>
    </group>)}
    <mesh ref={salt} visible={false} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[4, 4.2, 48]} /><meshStandardMaterial color={p.paper} emissive={p.paper} emissiveIntensity={.4} /></mesh>
    <points ref={fireflies} geometry={flyGeometry}><pointsMaterial color={p.amber} size={.15} transparent opacity={.8} sizeAttenuation /></points>
    <points ref={rain} geometry={rainGeometry} visible={false}><pointsMaterial color={p.moon} size={.07} transparent opacity={.55} /></points>
    <FilmPass /><Inputs />
  </>;
}
export function GameScene({ palette }: { palette: Palette }) {
  return <Canvas className="game-canvas" shadows dpr={[1, 1.3]} camera={{ fov: 55, near: .1, far: 700, position: [23, 6.5, 35] }} gl={{ antialias: true, powerPreference: 'high-performance' }}><SceneContent palette={palette} /></Canvas>;
}
