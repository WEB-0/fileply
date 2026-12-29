// Dimensions in millimetres. All surfaces and markings are generated locally.
import {
  Group, Mesh, MeshStandardMaterial, MeshBasicMaterial, CylinderGeometry, TorusGeometry,
  RoundedBoxGeometry, SphereGeometry, PlaneGeometry, CanvasTexture,
} from './three.js';

function painted(width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d'));
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = 'srgb';
  return texture;
}

// Seeded grain keeps the leather finish stable across exports and camera views.
function leather(pen) {
  const pixels = pen.createImageData(384, 192);
  let seed = 71;
  for (let i = 0; i < pixels.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const tone = 12 + (seed >>> 28);
    pixels.data[i] = tone;
    pixels.data[i+1] = tone+1;
    pixels.data[i+2] = tone+3;
    pixels.data[i+3] = 255;
  }
  pen.putImageData(pixels, 0, 0);
}

// One fluted barrel per control instead of a separate mesh per ridge.
function milled(radius, height, teeth, depth) {
  const geo = new CylinderGeometry(radius, radius, height, 2 * teeth);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    if (Math.round(Math.atan2(x,z) * teeth / Math.PI) % 2) {
      pos.setXYZ(i, x * (1 - depth/radius), pos.getY(i), z * (1 - depth/radius));
    }
  }
  const flat = geo.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

// Project the iris onto the curved front element. The studio's specular
// reflections can then move with the camera without any floating decals.
function frontElement() {
  const geo = new SphereGeometry(15.7,48,18,0,Math.PI);
  const {position,uv} = geo.attributes;
  for (let i=0;i<position.count;i++)
    uv.setXY(i,.5 + position.getX(i)/31.4,.5 + position.getY(i)/31.4);
  const map = painted(256,256,pen => {
    pen.translate(128,128);
    const iris = pen.createRadialGradient(0,0,0,0,0,128);
    for (const [r,tint] of [[0,'#020307'],[.36,'#050911'],[.42,'#333e52'],[.6,'#131a29'],
      [.74,'#263352'],[.86,'#252842'],[.98,'#080c13'],[1,'#020306']]) iris.addColorStop(r,tint);
    pen.fillStyle = iris;
    pen.fillRect(-128,-128,256,256);
    pen.fillStyle = '#010206';
    pen.beginPath();
    for (let i=0;i<9;i++) {
      pen.lineTo(46,0);
      pen.rotate(2*Math.PI/9);
    }
    pen.fill();
  });
  const material = new MeshStandardMaterial({map,metalness:.72,roughness:.14});
  return {geo,material};
}

export function sampleCamera() {
  const body = new Group();
  const finish = (color, metalness = .15, roughness = .45) =>
    new MeshStandardMaterial({ color, metalness, roughness });
  const hide = new MeshStandardMaterial({map:painted(384,192,leather),roughness:.78});
  const silver = finish(0xd6d5d1,.72,.34), trim = finish(0xaeb1b5,.94,.21),
    graphite = finish(0x282a2e,.64,.36), black = finish(0x0b0c0f,.38,.48),
    ink = finish(0x06070a,.15,.7), glass = finish(0x172744,.8,.12),
    red = finish(0xd42b21,.34,.28);
  function add(geo, material, x, y, z) {
    const mesh = new Mesh(geo, material);
    mesh.position.set(x, y, z);
    body.add(mesh);
    return mesh;
  }
  const box = (w, h, d, bevel, ...args) => add(new RoundedBoxGeometry(w, h, d, 2, bevel), ...args);
  function dial(r, h, material, x, y, z, front = false) {
    const mesh = add(new CylinderGeometry(r, r, h, r>12 ? 72 : 36), material, x, y, z);
    if (front) mesh.rotation.x = Math.PI / 2;
    return mesh;
  }
  function marking(w,h,x,y,z,map) {
    const print = new MeshBasicMaterial({map, transparent:true, depthWrite:false});
    return add(new PlaneGeometry(w,h),print,x,y,z);
  }

  // Satin top and sole plates, a rolled grip, and two recessed strap lugs.
  box(119,69,36,6,graphite,0,0,0);
  box(120,55,37,4.5,hide,0,-6,0);
  box(120,5,37,2.4,silver,0,-33,0);
  box(120,17.5,37,4,silver,0,26.75,0);
  box(117,1.4,36.5,.69,black,0,18.15,0);
  box(18,45,11,5.4,hide,-48,-6,17.5);
  for (const side of [-1,1]) {
    dial(3.4,3,graphite,60*side,12,0).rotation.z = Math.PI / 2;
    add(new TorusGeometry(3.7,.9,8,24),trim,64*side,12,0);
    dial(8.6,2,graphite,43*side,35.6,0);
    add(milled(8.4,3.7,44,.38),silver,43*side,38.35,0);
    dial(8.1,.75,trim,43*side,40.42,0);
    dial(7,.6,graphite,43*side,40.9,0);
  }
  for (const x of [-43,43]) {
    const scale = painted(192,192,pen => {
      pen.translate(96,96);
      for (let i=0;i<32;i++) {
        pen.fillStyle = i ? '#e9e8e1' : '#ff5337';
        pen.fillRect(-2,-88,4,i%4 ? 9 : 21);
        pen.rotate(Math.PI/16);
      }
      pen.fillStyle = '#fff';
      pen.font = 'bold 37px system-ui';
      pen.textAlign = 'center';
      pen.fillText(x<0 ? 'A' : 'ISO',0,14);
    });
    marking(14,14,x,41.3,0,scale).rotation.x = -Math.PI/2;
  }
  dial(5.9,2,trim,-24,36,6);
  dial(5,2.8,graphite,-24,37.8,6);
  dial(4.4,1.1,red,-24,39.5,6);
  box(19,2,15,1,graphite,0,36,0);
  for (const x of [-8,8]) box(3,2,16,.8,silver,x,37.5,0);

  // Optical finder and rear controls.
  box(23,12.5,4,2,graphite,42,27,18);
  box(20,10,3,1.5,ink,42,27,19);
  box(17,8,2.4,1.2,glass,42,27,19.6);
  dial(2.7,2,trim,24,27,18,true);
  dial(2,2,red,24,27,18.5,true);
  box(79,47,4,2,black,10,-5,-18);
  box(74,42,2,1,glass,10,-5,-19.5);
  box(25,12,4,2,black,42,27,-18);
  box(18,8,3,1.4,glass,42,27,-19.5);
  dial(10,3,graphite,-44,1,-19,true);
  dial(5,4,trim,-44,1,-19,true);
  for (const x of [-51,-38]) dial(3,3,graphite,x,-19,-19,true);

  // Metal bayonet, black focus ring, recessed front element and lens lettering.
  const lens = (r, d, mat, z) => dial(r,d,mat,2,-5,z,true);
  lens(30,4,black,19);
  lens(29.4,3.9,trim,21.8);
  lens(28.3,7.3,graphite,26.55);
  lens(28.5,.7,silver,26.2);
  lens(28.5,.8,black,28);
  lens(27.1,13,black,36.5);
  add(milled(28.2,9.6,104,.78),graphite,2,-5,35).rotation.x = Math.PI/2;
  lens(27.9,1.3,trim,40.8);
  lens(28,3,black,42.8);
  lens(27.5,1.35,graphite,44.5);
  lens(26.3,1.05,black,45.4);
  for (const r of [26.1,21,19.7,18.4,17.1])
    add(new TorusGeometry(r,.38,6,72),r === 26.1 ? trim : graphite,2,-5,45.95);
  lens(16.8,1,ink,45.95);
  const {geo,material} = frontElement();
  add(geo,material,2,-5,46.2).scale.z = 3.5/15.7;

  marking(52,52,2,-5,46.06,painted(512,512,pen => {
    pen.translate(256,256);
    pen.fillStyle = '#e1e2dc';
    pen.font = '600 23px system-ui';
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    function arc(text, lower) {
      const step = lower ? -.093 : .098;
      for (let i=0;i<text.length;i++) {
        pen.save();
        pen.rotate((i-(text.length-1)/2)*step);
        pen.fillText(text[i],0,lower ? 231 : -231);
        pen.restore();
      }
    }
    arc('F I L E P L Y',false);
    arc('35mm   1:1.8',true);
    for (const x of [-231,231]) pen.fillRect(x-4,-4,8,8);
  }));
  marking(30,7.5,-37,27,18.62,painted(512,128,pen => {
    pen.fillStyle = '#17191c';
    pen.font = 'bold italic 104px system-ui';
    pen.fillText('Fileply',6,98);
  }));
  return body;
}
