import { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Button } from './ui';
import { disposeScene } from '../utils/disposeScene';
import { formatValue } from '../utils/format';
import type { Quaternion } from '../replay/attitude';
import { useUnits } from '../units/units';

export const AXIS_COLORS = { x: '#ff5c68', y: '#4cd384', z: '#4d8dff' } as const;
const BODY = 0xe2e8ef,
  FIN = 0x8997a9,
  MARKED_FIN = 0xf0ad4e,
  INVALID = 0x607084;

interface Scene3D {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  arrows: THREE.Group;
  controls: OrbitControls;
  board: THREE.Group;
  body: THREE.Group;
  exhaust: THREE.Mesh;
  tinted: { material: THREE.MeshStandardMaterial; color: number }[];
}

/** The rocket, built along +Y as three.js builds its shapes; it is turned onto board X later. */
function buildRocket(tinted: Scene3D['tinted']) {
  const body = new THREE.Group();
  const material = (color: number) => {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.1, transparent: true });
    tinted.push({ material: m, color });
    return m;
  };
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.3, 32), material(BODY));
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.42, 32), material(BODY));
  nose.position.y = 0.86;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.113, 0.113, 0.12, 32), material(0x4d8dff));
  band.position.y = 0.3;
  body.add(tube, nose, band);
  // Four fins; the first is orange so the spin about the long axis is easy to follow.
  const finShape = new THREE.Shape([
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.24, -0.12),
    new THREE.Vector2(0.24, -0.3),
    new THREE.Vector2(0, -0.22),
  ]);
  const finGeometry = new THREE.ExtrudeGeometry(finShape, { depth: 0.018, bevelEnabled: false });
  finGeometry.translate(0.1, -0.38, -0.009);
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(finGeometry, material(i === 0 ? MARKED_FIN : FIN));
    fin.rotation.y = (i * Math.PI) / 2;
    body.add(fin);
  }
  return body;
}

/** An arrow along one board axis, drawn on top of the rocket so it never hides inside it. */
function axisArrow(direction: THREE.Vector3, color: string) {
  const arrow = new THREE.ArrowHelper(direction, new THREE.Vector3(), 0.95, color, 0.14, 0.07);
  arrow.traverse(part => {
    const material = (part as THREE.Mesh).material as THREE.Material | undefined;
    if (material) {
      material.depthTest = false;
      material.transparent = true;
    }
    part.renderOrder = 10;
  });
  return arrow;
}

function createScene(canvas: HTMLCanvasElement): Scene3D {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 50);
  // The log's world frame has Z up; keep it, so the quaternion goes in unchanged.
  camera.up.set(0, 0, 1);
  camera.position.set(3.1, -3.6, 1.9);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.minDistance = 2;
  controls.maxDistance = 12;
  controls.target.set(0, 0, 0);
  controls.update();

  scene.add(new THREE.HemisphereLight(0xdbe6f5, 0x1a2433, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(3, -2, 5);
  scene.add(sun);
  // The pad: a grid in the world XY plane, a little below the rocket's middle.
  const grid = new THREE.GridHelper(4, 16, 0x3a4a60, 0x223044);
  grid.rotation.x = Math.PI / 2;
  grid.position.z = -1.05;
  scene.add(grid);
  const vertical = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, -1.05), new THREE.Vector3(0, 0, 1.6)]),
    new THREE.LineDashedMaterial({ color: 0x607084, dashSize: 0.06, gapSize: 0.06 }),
  );
  vertical.computeLineDistances();
  scene.add(vertical);

  const tinted: Scene3D['tinted'] = [];
  const board = new THREE.Group();
  const body = buildRocket(tinted);
  const exhaust = new THREE.Mesh(
    new THREE.ConeGeometry(0.08, 0.45, 24),
    new THREE.MeshBasicMaterial({ color: 0xf0ad4e, transparent: true, opacity: 0.85 }),
  );
  exhaust.rotation.x = Math.PI;
  exhaust.position.y = -0.88;
  body.add(exhaust);
  board.add(body);
  const arrows = new THREE.Group();
  arrows.add(
    axisArrow(new THREE.Vector3(1, 0, 0), AXIS_COLORS.x),
    axisArrow(new THREE.Vector3(0, 1, 0), AXIS_COLORS.y),
    axisArrow(new THREE.Vector3(0, 0, 1), AXIS_COLORS.z),
  );
  board.add(arrows);
  scene.add(board);
  return { renderer, scene, camera, arrows, controls, board, body, exhaust, tinted };
}

export interface Attitude3DProps {
  quaternion?: Quaternion;
  valid: boolean;
  /** +1 when the nose is board +X, -1 when it is board -X. */
  noseSign: 1 | -1;
  state?: string;
  tiltDeg?: number;
  spinDeg?: number;
  altitudeM?: number;
  /** Board mounted with X towards the tail: the X and Y arrows are turned 180° about Z to match the charts. */
  axesFlipped?: boolean;
  /** Rebuilt by Mission Control from the 20 Hz gyro of an older log rather than logged at 200 Hz. */
  approximate?: boolean;
}

export default function Attitude3D({
  quaternion,
  valid,
  noseSign,
  state,
  tiltDeg,
  spinDeg,
  altitudeM,
  approximate,
  axesFlipped = false,
}: Attitude3DProps) {
  const units = useUnits();
  const holderRef = useRef<HTMLDivElement>(null);
  const figureRef = useRef<HTMLElement>(null);
  const sceneRef = useRef<Scene3D | null>(null);
  const renderRef = useRef<() => void>(() => undefined);
  const [unsupported, setUnsupported] = useState(false);
  const [expanded, setExpanded] = useState(false);

  // Enlarged, the view is a modal dialog: focus moves to it and stays inside, and Esc closes only
  // this (captured first and stopped, so a dialog underneath does not close as well).
  useEffect(() => {
    if (!expanded) return;
    const figure = figureRef.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusable = () => [
      ...(figure?.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      ) ?? []),
    ];
    focusable()[0]?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        setExpanded(false);
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) return;
      const first = items[0]!,
        last = items.at(-1)!;
      const inside = figure?.contains(document.activeElement);
      if (event.shiftKey && (document.activeElement === first || !inside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !inside)) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      opener?.focus();
    };
  }, [expanded]);

  useEffect(() => {
    const holder = holderRef.current;
    if (!holder) return;
    // A canvas of our own per mount: its WebGL context can then be handed back on unmount
    // (browsers allow only a few) without the next mount picking up the lost one.
    const canvas = document.createElement('canvas');
    canvas.setAttribute(
      'aria-label',
      '3D replay of the recorded rocket attitude. Drag to turn the view, scroll to zoom.',
    );
    holder.appendChild(canvas);
    let created: Scene3D;
    try {
      created = createScene(canvas);
    } catch {
      canvas.remove();
      setUnsupported(true);
      return;
    }
    sceneRef.current = created;
    const { renderer, scene, camera, controls } = created;
    let frame = 0;
    const render = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => renderer.render(scene, camera));
    };
    renderRef.current = render;
    const resize = () => {
      const { clientWidth: width, clientHeight: height } = canvas;
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      render();
    };
    controls.addEventListener('change', render);
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(resize);
    observer?.observe(canvas);
    resize();
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      controls.dispose();
      disposeScene(scene);
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      sceneRef.current = null;
      renderRef.current = () => undefined;
    };
  }, []);

  useEffect(() => {
    const current = sceneRef.current;
    if (!current) return;
    const [w, x, y, z] = quaternion ?? [1, 0, 0, 0];
    current.board.quaternion.set(x, y, z, w);
    // Turn the model's +Y onto the nose end of board X.
    current.body.rotation.set(0, 0, noseSign > 0 ? -Math.PI / 2 : Math.PI / 2);
    current.arrows.rotation.z = axesFlipped ? Math.PI : 0;
    current.exhaust.visible = state?.toLowerCase() === 'boost';
    for (const { material, color } of current.tinted) {
      material.color.setHex(valid ? color : INVALID);
      material.opacity = valid ? 1 : 0.45;
    }
    renderRef.current();
  }, [quaternion, valid, noseSign, state, axesFlipped]);

  return (
    <>
      {expanded && <div className="attitude-3d__backdrop" onClick={() => setExpanded(false)} />}
      <figure
        ref={figureRef}
        className={`attitude-3d${expanded ? ' attitude-3d--expanded' : ''}`}
        {...(expanded ? { role: 'dialog', 'aria-modal': true, 'aria-label': 'Rocket attitude, enlarged' } : {})}
      >
        <div className="attitude-3d__head">
          <h2>{approximate ? 'Rocket attitude (approximate)' : 'Rocket attitude'}</h2>
          <div className="attitude-3d__actions">
            <span>{state ?? 'State unknown'}</span>
            <Button
              variant="ghost"
              size="icon"
              aria-label={expanded ? 'Shrink 3D view' : 'Enlarge 3D view'}
              title={expanded ? 'Shrink (Esc)' : 'Enlarge'}
              onClick={() => setExpanded(value => !value)}
            >
              {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </Button>
          </div>
        </div>
        <div className="attitude-3d__stage">
          {unsupported ? (
            <p className="attitude-3d__message">3D view needs WebGL, which this system does not provide.</p>
          ) : (
            <div className="attitude-3d__canvas" ref={holderRef} />
          )}
          {!valid && (
            <p className="attitude-3d__warning">
              Attitude unreliable from here: the gyro went past its range or lost samples. Still shown as recorded.
            </p>
          )}
          <dl className="attitude-3d__readout">
            <div>
              <dt>Tilt</dt>
              <dd>{formatValue(tiltDeg, '°')}</dd>
            </div>
            <div>
              <dt>Spin</dt>
              <dd>{formatValue(spinDeg, '°')}</dd>
            </div>
            <div>
              <dt>Altitude</dt>
              <dd>{formatValue(units.show('length', altitudeM), units.label('length'))}</dd>
            </div>
          </dl>
          <ul className="attitude-3d__legend" aria-label="Board axes">
            {(['x', 'y', 'z'] as const).map(axis => (
              <li key={axis}>
                <i style={{ background: AXIS_COLORS[axis] }} />
                {axis.toUpperCase()}
              </li>
            ))}
          </ul>
        </div>
        {expanded && (
          <figcaption>
            {approximate
              ? 'This log is from firmware older than v1.2.9, so the attitude is rebuilt from its 20 Hz gyro: fast turns between samples are missed. '
              : ''}
            Board axes: X red, Y green, Z blue{axesFlipped ? ' (X and Y flipped, board mounted tail-up)' : ''}. The
            orange fin shows the spin. Drag to turn the view; position and drift are not recorded.
          </figcaption>
        )}
      </figure>
    </>
  );
}
