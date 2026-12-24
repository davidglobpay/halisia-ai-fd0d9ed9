import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Palette } from "lucide-react";
import { FINISHES, LIGHTS, finishUrls, type Finish, type LightPreset } from "./material-catalogue";
import { kelvinToRgb } from "./lighting-rig";

/**
 * A small studio to look closely at a surface finish: a wall-and-floor
 * corner and a sample sphere in the chosen material, lit by daylight, an
 * evening lamp or a spotlight that you can move, dim and recolour, so you
 * see how the light rakes across the texture and how glossy it is.
 */
export function MaterialStudio() {
  const host = useRef<HTMLDivElement | null>(null);
  const api = useRef<{
    apply: (f: Finish) => void;
    light: (p: LightPreset, angle: number, level: number, kelvin: number) => void;
    dispose: () => void;
  } | null>(null);
  const [finish, setFinish] = useState<Finish>(FINISHES[0]);
  const [preset, setPreset] = useState<LightPreset>(LIGHTS[0]);
  const [angle, setAngle] = useState(35);
  const [level, setLevel] = useState(1);
  const [kelvin, setKelvin] = useState(LIGHTS[0].kelvin);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(renderer.domElement);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x15181c);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;

    const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 50);
    camera.position.set(2.4, 1.5, 2.6);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.7, 0);
    controls.enableDamping = true;
    controls.minDistance = 0.8;
    controls.maxDistance = 6;
    controls.maxPolarAngle = Math.PI * 0.49;

    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
    // Wall and floor at real size (2 m square); textures repeat per metre of the finish.
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    wall.position.set(0, 1, -1);
    wall.receiveShadow = true;
    const side = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    side.rotation.y = Math.PI / 2;
    side.position.set(-1, 1, 0);
    side.receiveShadow = true;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.32, 96, 64), mat);
    ball.position.set(0.25, 0.32, 0.2);
    ball.castShadow = true;
    ball.receiveShadow = true;
    scene.add(wall, side, floor, ball);
    for (const m of [wall, side, floor]) {
      const g = m.geometry as THREE.BufferGeometry;
      g.setAttribute("uv2", g.getAttribute("uv"));
    }

    const sun = new THREE.DirectionalLight(0xffffff, 3);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -2;
    sun.shadow.camera.right = 2;
    sun.shadow.camera.top = 2;
    sun.shadow.camera.bottom = -2;
    sun.shadow.bias = -0.0004;
    const spot = new THREE.SpotLight(0xffffff, 0, 8, 0.45, 0.6, 2);
    spot.castShadow = true;
    spot.shadow.mapSize.set(1024, 1024);
    const lamp = new THREE.PointLight(0xffffff, 0, 6, 2);
    lamp.castShadow = true;
    scene.add(sun, sun.target, spot, spot.target, lamp);

    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin("anonymous");
    const owned: THREE.Texture[] = [];
    const load = (url: string, color: boolean) =>
      new Promise<THREE.Texture | null>((res) =>
        loader.load(
          url,
          (t) => {
            t.wrapS = t.wrapT = THREE.RepeatWrapping;
            t.anisotropy = renderer.capabilities.getMaxAnisotropy();
            if (color) t.colorSpace = THREE.SRGBColorSpace;
            owned.push(t);
            res(t);
          },
          undefined,
          () => res(null),
        ),
      );

    let token = 0;
    const apply = async (f: Finish) => {
      const my = ++token;
      setStatus("Loading the finish…");
      const urls = finishUrls(f);
      const [map, normal, rough] = await Promise.all([
        urls.map ? load(urls.map, true) : Promise.resolve(f.procedural?.map() ?? null),
        urls.normal ? load(urls.normal, false) : Promise.resolve(f.procedural?.normal?.() ?? null),
        urls.rough ? load(urls.rough, false) : Promise.resolve(null),
      ]);
      if (my !== token) return;
      for (const t of [map, normal, rough]) t?.repeat.set(2 / f.tileM, 2 / f.tileM);
      mat.map = map;
      mat.normalMap = normal;
      mat.normalScale.set(f.normalStrength, f.normalStrength);
      mat.roughnessMap = rough;
      mat.roughness = rough ? 1 : f.roughness;
      mat.metalness = f.metalness;
      mat.color.set(map ? 0xffffff : f.tint);
      mat.needsUpdate = true;
      setStatus(urls.map && !map ? "The texture could not load; showing the colour only." : null);
    };

    const light = (p: LightPreset, deg: number, lvl: number, k: number) => {
      const c = kelvinToRgb(k);
      const col = new THREE.Color(c.r, c.g, c.b);
      const a = (deg * Math.PI) / 180;
      sun.intensity = p.kind === "sun" ? p.intensity * lvl : 0;
      spot.intensity = p.kind === "spot" ? p.intensity * lvl : 0;
      lamp.intensity = p.kind === "lamp" ? p.intensity * lvl : 0;
      renderer.toneMappingExposure = p.exposure;
      scene.environmentIntensity = p.ambient * (p.kind === "sun" ? 1 : 0.6);
      for (const l of [sun, spot, lamp]) l.color.copy(col);
      // Light from the front-right, rising with the angle: low angles rake across the surface.
      sun.position.set(3 * Math.cos(a), 3 * Math.sin(a) + 0.2, 2.2);
      spot.position.set(1.4 * Math.cos(a) + 0.4, 2.2, 1.2);
      spot.target.position.set(-0.2, 0.6, -0.6);
      lamp.position.set(0.9 * Math.cos(a), 0.6 + 1.2 * Math.sin(a), 0.9);
    };

    const resize = () => {
      const w = el.clientWidth || 600;
      const h = el.clientHeight || 360;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    const draw = () => {
      controls.update();
      renderer.render(scene, camera);
    };
    // This sits below the house viewer, so it is usually off screen. Draw only
    // while it can be seen; two live 3D scenes slow phones and drain batteries.
    const seen = new IntersectionObserver(
      ([entry]) => renderer.setAnimationLoop(entry?.isIntersecting ? draw : null),
      { rootMargin: "100px" },
    );
    seen.observe(el);

    api.current = {
      apply: (f) => void apply(f),
      light,
      dispose: () => {
        renderer.setAnimationLoop(null);
        seen.disconnect();
        ro.disconnect();
        controls.dispose();
        owned.forEach((t) => t.dispose());
        mat.dispose();
        env.dispose();
        pmrem.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      },
    };
    return () => {
      api.current?.dispose();
      api.current = null;
    };
  }, []);

  useEffect(() => {
    api.current?.apply(finish);
  }, [finish]);
  useEffect(() => {
    api.current?.light(preset, angle, level, kelvin);
  }, [preset, angle, level, kelvin]);

  const field = "min-h-10 w-full rounded-lg border border-white/15 bg-background px-2 text-xs";
  return (
    <section
      className="space-y-3 rounded-2xl border border-white/10 p-4"
      aria-labelledby="studio-title"
      data-testid="material-studio"
    >
      <h2
        id="studio-title"
        className="flex items-center gap-1.5 text-[0.6875rem] font-semibold uppercase tracking-[0.18em] text-muted-foreground"
      >
        <Palette className="h-3.5 w-3.5" aria-hidden="true" /> Finishes under light
      </h2>
      <p className="text-xs text-muted-foreground">
        Look closely at a finish at real size. Drag to turn, scroll or pinch to get close. Move the
        light low to see texture, or change it to see colour and gloss shift.
      </p>
      <div
        ref={host}
        className="h-[46vh] min-h-[260px] overflow-hidden rounded-xl border border-white/10"
        data-testid="material-studio-canvas"
      />
      {status && (
        <p role="status" className="text-xs text-muted-foreground">
          {status}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs">
          Finish
          <select
            className={field}
            value={finish.key}
            onChange={(e) =>
              setFinish(FINISHES.find((f) => f.key === e.target.value) ?? FINISHES[0])
            }
            data-testid="material-studio-finish"
          >
            {(["Walls", "Floors", "Roofs"] as const).map((g) => (
              <optgroup key={g} label={g}>
                {FINISHES.filter((f) => f.group === g).map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="text-xs">
          Light
          <select
            className={field}
            value={preset.key}
            onChange={(e) => {
              const p = LIGHTS.find((l) => l.key === e.target.value) ?? LIGHTS[0];
              setPreset(p);
              setKelvin(p.kelvin);
            }}
            data-testid="material-studio-light"
          >
            {LIGHTS.map((l) => (
              <option key={l.key} value={l.key}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs">
          Light angle: {angle}°
          <input
            type="range"
            min={5}
            max={85}
            value={angle}
            onChange={(e) => setAngle(Number(e.target.value))}
            className="min-h-10 w-full"
          />
        </label>
        <label className="text-xs">
          Brightness: {Math.round(level * 100)}%
          <input
            type="range"
            min={0.1}
            max={2}
            step={0.05}
            value={level}
            onChange={(e) => setLevel(Number(e.target.value))}
            className="min-h-10 w-full"
          />
        </label>
        <label className="text-xs sm:col-span-2">
          Light colour: {kelvin} K
          <input
            type="range"
            min={2200}
            max={6500}
            step={100}
            value={kelvin}
            onChange={(e) => setKelvin(Number(e.target.value))}
            className="min-h-10 w-full"
          />
        </label>
      </div>
      <p className="text-[11px] text-muted-foreground">
        {finish.note} Textures: Poly Haven (CC0) where marked; others drawn by HALISIA. Colour on
        screens varies; check physical samples before ordering.
      </p>
    </section>
  );
}
