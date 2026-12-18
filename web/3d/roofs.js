import * as THREE from 'three';

// 항공 시점에서 건물 윤곽, 옥상 난간과 설비를 한 번에 그린다.
export function rooftopDetails(buildings, origin, hash) {
  const parts = [];
  const add = (x,y,z,angle,w,h,d,color) => parts.push({x,y,z,angle,w,h,d,color});
  for (const b of buildings) {
    const ring = b.rings[0], y = b.by-origin+b.h;
    let x = 0, z = 0, longest = 0, angle = 0;
    for (let i=0; i<ring.length; i+=2) {
      const j = (i+2)%ring.length;
      const dx = ring[j]-ring[i], dn = ring[j+1]-ring[i+1];
      const length = Math.hypot(dx,dn), yaw = Math.atan2(dn,dx);
      x += ring[i];
      z -= ring[i+1];
      if (length>longest) { longest = length; angle = yaw; }
      if (length>.1) add(ring[i]+dx/2,y+.27,-ring[i+1]-dn/2,yaw,length,.54,.19,0x929789);
    }
    x /= ring.length/2;
    z /= ring.length/2;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const mount = (u,v,w,d,h,color) => add(x+cos*u+sin*v,y+h/2,z-sin*u+cos*v,angle,w,h,d,color);
    if (ring.length !== 8 || longest<6) continue;
    const width = Math.abs((ring[0]-x)*sin-(ring[1]+z)*cos)*2;
    if (width<4) continue;
    const side = hash(b.id,15)<.5 ? 1 : -1;
    mount(side*longest*.24,width*.17,3.6,2.7,2.3,hash(b.id,55)<.5?0x909789:0x567468);
    const n = Math.min(6,Math.floor(longest*.25*hash(b.id,13))+1);
    for (let k=0; k<n; k++) {
      const u = -side*(longest*.41-k*1.5);
      mount(u,-width*.25,1.25,1.5,.78,0xa3aaae);
      mount(u,-width*.25,.8,.84,.82,0x38434a);
    }
    if (width>7) mount(0,-width*.28,longest*.8,.21,.26,0xbac0b6);
  }
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial(),parts.length);
  const part = new THREE.Object3D();
  parts.forEach(({x,y,z,angle,w,h,d,color},i) => {
    part.position.set(x,y,z);
    part.rotation.y = angle;
    part.scale.set(w,h,d);
    part.updateMatrix();
    mesh.setMatrixAt(i,part.matrix);
    mesh.setColorAt(i,new THREE.Color(color));
  });
  return mesh;
}
