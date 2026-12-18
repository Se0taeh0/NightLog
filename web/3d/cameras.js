import * as THREE from 'three';
import { axis, sideDist } from './street.js';

// 광축의 원점은 렌즈 앞면. 7번은 교차로 양쪽을 번갈아 보는 회전형이다.
export function installCameras(scene, stores, level, poles, canvasTex) {
  const yellow = canvasTex(512, 272, (g, w, h) => {
    g.fillStyle = '#ffd029';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#101010';
    g.lineWidth = 10;
    g.strokeRect(11, 11, w - 22, h - 22);
    g.textAlign = 'center';
    g.fillStyle = '#151718';
    g.font = '1000 100px sans-serif';
    g.fillText('CCTV', w / 2, 117);
    g.font = '900 110px sans-serif';
    g.fillText('촬영중', w / 2, 231);
  });
  const metal = new THREE.MeshStandardMaterial({ color: 0x7b848c, metalness: 0.56, roughness: 0.38 });
  const ivory = new THREE.MeshStandardMaterial({ color: 0xe1e2dd, emissive: 0x333630 });
  const black = new THREE.MeshStandardMaterial({ color: 0x121620 });
  const led = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 0.012, 0.006) });
  const warning = new THREE.MeshBasicMaterial({ map: yellow, side: THREE.DoubleSide });
  function part(root, geo, mat, x, y, z) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    root.add(m);
    return m;
  }
  const box = (root, mat, x, y, z, w, h, d) => part(root, new THREE.BoxGeometry(w, h, d), mat, x, y, z);
  return [0, 1, 2, 3, 4, 5, 6].map((i) => {
    const primary = stores[i],
      shared = i === 6;
    const side = shared ? -1 : -primary.side;
    const n = shared ? 157.4 : primary.n + [-11.3, 5.8, -6.3, 3.6, -5.2, 6.5][i];
    const p = poles.find((o) => Math.abs(sideDist(o.x, o.n) - side * 3.14) < 0.5 && Math.abs(o.n - n) < 1.7);
    const pole = p ?? { x: axis(n) + side * 3.14, y: level(n), n, a: 0 };
    if (!p) poles.push(pole);
    const root = new THREE.Group();
    root.position.set(pole.x, pole.y, -pole.n);
    scene.add(root);
    const dx = -side * (shared ? 1.68 : 1.09);
    for (const y of [4.32, 4.99]) part(root, new THREE.CylinderGeometry(0.21, 0.21, 0.14, 12), metal, 0, y, 0);
    box(root, metal, dx * 0.5, 4.99, 0, Math.abs(dx) + 0.21, 0.105, 0.14);
    const brace = box(root, metal, dx * 0.43, 4.66, 0, Math.hypot(dx * 0.86, 0.66), 0.065, 0.075);
    brace.rotation.z = Math.atan2(0.66, dx * 0.86);
    box(root, metal, dx, 4.84, 0, 0.12, 0.27, 0.12);
    const board = new THREE.Group();
    root.add(board);
    board.position.set(-side * 0.25, 3.59, 0);
    board.rotation.y = -side * 0.57;
    box(board, black, 0, 0, 0, 0.99, 0.56, 0.055);
    for (const z of [-0.031, 0.031])
      part(board, new THREE.PlaneGeometry(0.98, 0.54), warning, 0, 0, z).rotation.y = z < 0 ? Math.PI : 0;
    const head = new THREE.Group();
    head.position.set(dx, 4.67, 0);
    root.add(head);
    box(head, ivory, 0, 0, 0, 0.31, 0.26, 0.61);
    box(head, ivory, 0, 0.135, 0.05, 0.36, 0.042, 0.73);
    box(head, black, 0, 0, 0.315, 0.283, 0.222, 0.035);
    part(head, new THREE.CylinderGeometry(0.089, 0.089, 0.075, 20), metal, 0, 0, 0.352).rotation.x = Math.PI / 2;
    part(head, new THREE.CylinderGeometry(0.067, 0.067, 0.08, 20), black, 0, 0, 0.36).rotation.x = Math.PI / 2;
    const dot = part(head, new THREE.SphereGeometry(0.032, 10, 8), led, -0.107, -0.068, 0.362);
    const cam = {
      id: i + 1,
      pole,
      head,
      dot,
      primary,
      aim(s) {
        const target = s.grp.localToWorld(new THREE.Vector3(-s.side * 1.84, 1.05, 0));
        head.lookAt(target);
        return { pos: head.localToWorld(new THREE.Vector3(0, 0, 0.405)), target };
      },
    };
    cam.aim(primary);
    primary.cam = cam;
    if (shared) stores[7].cam = cam;
    return cam;
  });
}
