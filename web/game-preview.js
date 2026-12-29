import {
  Scene, Group, Vector2, Vector3, WebGLRenderer, Mesh, MeshBasicMaterial, LineSegments,
  LineBasicMaterial, PerspectiveCamera, OrbitControls, Raycaster, DoubleSide,
} from './three.js';
import { cloneModel, EdgesGeometry } from './gltf-exporter.js';
import { lightStudio } from './scene.js';

// A separate camera allows side-by-side preparation without altering the
// main viewer, its cut plane, zoom, measurement or material assignments.
export function gamePreview(canvas,marker,info,onPoint) {
  const renderer = new WebGLRenderer({canvas,alpha:true,antialias:true});
  const scene = new Scene(), environment = lightStudio(scene,renderer);
  const camera = new PerspectiveCamera(35,1,.01,100);
  const controls = new OrbitControls(camera,canvas);
  controls.minDistance = .55;
  controls.maxDistance = 16;
  const center = new Vector3(), ray = new Raycaster();
  const result = new Group(), source = new Group(), original = cloneModel(info.model);
  const originals = new Map();
  original.traverse(node => {
    if (!node.material) return;
    function clean(mat) {
      if (!originals.has(mat)) {
        const copy = mat.clone();
        copy.wireframe = false;
        copy.clippingPlanes = null;
        originals.set(mat,copy);
      }
      return originals.get(mat);
    }
    node.material = Array.isArray(node.material) ? node.material.map(clean) : clean(node.material);
  });
  source.add(original);
  scene.add(source,result);
  const fill = new MeshBasicMaterial({color:0x08b898,opacity:.13,transparent:true,side:DoubleSide,depthWrite:false});
  const lines = new LineBasicMaterial({color:0x007d70,transparent:true,opacity:.82,depthTest:false,depthWrite:false});
  let prepared, model, outline, body, start, frame, disposed = false;
  let comparison = false, wire = false;

  function draw() {
    frame = null;
    renderer.render(scene,camera);
    if (!prepared) return;
    const pos = new Vector3().setFromMatrixPosition(result.matrixWorld).project(camera);
    marker.hidden = Math.abs(pos.z) > 1 || comparison;
    marker.style.left = (pos.x+1)*50 + '%';
    marker.style.top = (1-pos.y)*50 + '%';
  }
  function request() {
    if (!frame && !disposed) frame = requestAnimationFrame(draw);
  }
  function reset() {
    controls.target.set(0,0,0);
    camera.position.set(-.65,.42,1).setLength(3.8/Math.min(1,camera.aspect));
    controls.update();
    request();
  }
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio,2));
    renderer.setSize(w,h,false);
    camera.aspect = w/h;
    camera.updateProjectionMatrix();
    request();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  controls.addEventListener('change', request);
  function visibility() {
    for (const mat of originals.values()) mat.wireframe = wire;
    prepared?.root.traverse(o => {
      if (o.isMesh) for (const mat of [o.material].flat()) mat.wireframe = wire;
    });
    result.visible = !comparison;
    source.visible = comparison;
    request();
  }
  function clear() {
    result.clear();
    outline?.geometry.dispose();
    outline = body = prepared = null;
  }
  function show(next,info,collider) {
    clear();
    model = info;
    prepared = next;
    const {root,pivot,meters} = prepared;
    result.scale.setScalar(info.scale / meters);
    center.subVectors(pivot,info.center).multiplyScalar(info.scale);
    if (info.zUp) center.set(center.x,center.z,-center.y);
    result.position.copy(center);
    source.rotation.x = info.zUp ? -Math.PI / 2 : 0;
    source.scale.setScalar(info.scale);
    source.position.copy(info.center).multiplyScalar(-info.scale).applyQuaternion(source.quaternion);
    result.add(root);
    if (collider) {
      body = new Mesh(collider,fill);
      outline = new LineSegments(new EdgesGeometry(collider,1),lines);
      outline.renderOrder = 90;
      result.add(body,outline);
    }
    visibility();
  }
  canvas.addEventListener('pointerdown',e => {start = e.isPrimary && e.button === 0 ? e : null;});
  canvas.addEventListener('pointermove',e => {
    if (start && Math.hypot(e.clientX-start.clientX,e.clientY-start.clientY)>5) start = null;
  });
  canvas.addEventListener('pointercancel',() => {start=null;});
  canvas.addEventListener('pointerup',e => {
    if (!prepared || start?.pointerId !== e.pointerId || !canvas.classList.contains('mv-picking')) return;
    start = null;
    const rect = canvas.getBoundingClientRect();
    const pointer = new Vector2((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2);
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    ray.setFromCamera(pointer,camera);
    const hit = ray.intersectObject(comparison ? source : prepared.root,true).find(h => h.object.isMesh && h.object.visible);
    if (!hit) return;
    const p = hit.point;
    if (model.zUp) p.set(p.x,-p.z,p.y);
    onPoint(p.divideScalar(model.scale).add(model.center).toArray());
  });
  resize();
  reset();
  return {
    show, clear, reset, resize,
    compare(value) {comparison = value; visibility();},
    wire(value) {wire = value; visibility();},
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      clear();
      for (const mat of originals.values()) mat.dispose();
      environment.dispose();
      fill.dispose();
      lines.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
