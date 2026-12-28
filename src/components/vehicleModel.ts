import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import boardUrl from '../assets/astronav-nano.glb?inline';
import { disposeScene } from '../utils/disposeScene';

/** Width of the board in scene units. */
const WIDTH = 5;
/** Share of the shortest side of the canvas that the board fills. */
const FILL = 0.84;
const REST_ANGLE = -0.4;
const TURN = 1.8;
const TURN_MS = 900;
/** How far the board turns when the mouse is at the edge of the canvas. */
const MAX_YAW = 0.8;
const MAX_PITCH = 0.5;
const FOLLOW_MS = 110;

/** The AstroNav Nano with its top side towards +Z, centred on the origin. */
async function loadBoard() {
  // Decoded here because the content security policy of the app blocks fetching the file.
  const bytes = Uint8Array.from(atob(boardUrl.slice(boardUrl.indexOf(',') + 1)), char => char.charCodeAt(0));
  const { scene: model } = await new GLTFLoader().parseAsync(bytes.buffer, '');
  model.traverse(part => {
    if (part instanceof THREE.Mesh && part.material instanceof THREE.MeshStandardMaterial) {
      part.material.metalness = 0.1;
      part.material.roughness = 0.55;
    }
  });
  const box = new THREE.Box3().setFromObject(model);
  model.position.sub(box.getCenter(new THREE.Vector3()));
  const board = new THREE.Group();
  board.add(model);
  board.scale.setScalar(WIDTH / (box.max.x - box.min.x));
  return board;
}

/** Draws the board in `holder`, turning into place first if `turn` is set. It then follows the mouse. Returns the cleanup. */
export async function mountVehicleModel(holder: HTMLElement, turn: boolean) {
  const board = await loadBoard();
  const canvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  board.rotation.y = REST_ANGLE;
  const scene = new THREE.Scene();
  scene.add(board, new THREE.HemisphereLight(0xdbe6f5, 0x1a2433, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.position.set(4, 3, 5);
  scene.add(sun);
  const camera = new THREE.OrthographicCamera();
  camera.position.set(0, 5, 20);
  camera.lookAt(0, 0, 0);

  holder.appendChild(canvas);
  const render = () => renderer.render(scene, camera);
  const resize = () => {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    const unit = WIDTH / FILL / Math.min(width, height) / 2;
    camera.right = width * unit;
    camera.left = -camera.right;
    camera.top = height * unit;
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    render();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  let frame = 0;
  let last = 0;
  let turnLeft = 0;
  const tilt = { x: 0, y: REST_ANGLE };
  const target = { x: 0, y: REST_ANGLE };
  const step = (now: number) => {
    const elapsed = Math.max(0, now - last);
    last = now;
    turnLeft = Math.max(0, turnLeft - elapsed / TURN_MS);
    const share = 1 - Math.exp(-elapsed / FOLLOW_MS);
    tilt.x += (target.x - tilt.x) * share;
    tilt.y += (target.y - tilt.y) * share;
    const settled = Math.abs(target.x - tilt.x) + Math.abs(target.y - tilt.y) < 0.001;
    if (settled) Object.assign(tilt, target);
    board.rotation.set(tilt.x, tilt.y - TURN * turnLeft ** 4, 0);
    render();
    frame = turnLeft || !settled ? requestAnimationFrame(step) : 0;
  };
  const start = () => {
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(step);
  };
  const follow = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return;
    const { left, top, width, height } = canvas.getBoundingClientRect();
    target.x = ((event.clientY - top) / height - 0.5) * 2 * MAX_PITCH;
    target.y = ((event.clientX - left) / width - 0.5) * 2 * MAX_YAW;
    start();
  };
  const rest = () => {
    target.x = 0;
    target.y = REST_ANGLE;
    start();
  };
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    canvas.addEventListener('pointermove', follow);
    canvas.addEventListener('pointerleave', rest);
    if (turn) {
      turnLeft = 1;
      board.rotation.y = REST_ANGLE - TURN;
      render();
      start();
    }
  }
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    disposeScene(scene);
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  };
}
