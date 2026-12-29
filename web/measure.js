import { Matrix4, Raycaster, Vector2, Vector3 } from './three.js';
import { distanceMM } from './geometry.js';

// Store the picked points in displayed 3D space, not screen pixels. Both
// points stay attached when the camera rotates, zooms, pans or resizes.
export function createRuler(canvas, overlay, camera, report, format) {
  const ray = new Raycaster(), pointer = new Vector2();
  let start, model, points = [], snap = true, label;
  function project(world) {
    const p = world.clone().project(camera);
    const {clientWidth:w, clientHeight:h} = canvas;
    return p.set((1 + p.x) * w / 2, (1 - p.y) * h / 2, p.z);
  }
  function pick(event) {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    const radius = event.pointerType === 'touch' ? 17 : 11;
    const tolerance = 2 * Math.tan(camera.fov * Math.PI / 360) *
      camera.position.length() * radius / rect.height;
    ray.params.Points.threshold = ray.params.Line.threshold = tolerance;
    camera.updateMatrixWorld();
    model.group.updateWorldMatrix(true, true);
    function cast(dx, dy) {
      pointer.set((x + dx) * 2 / rect.width - 1, 1 - (y + dy) * 2 / rect.height);
      ray.setFromCamera(pointer, camera);
      return ray.intersectObject(model.group, true).find(hit => {
        for (let node = hit.object; node; node = node.parent) if (!node.visible) return false;
        return true;
      });
    }
    let hit = cast(0,0);
    const missed = !hit;
    // Allow a slight miss when aiming at the silhouette of a part.
    if (!hit && snap && model.triangles < 200000) {
      for (const [dx,dy] of [[1,1],[1,-1],[-1,1],[-1,-1]]) {
        hit = cast(dx * radius / 2, dy * radius / 2);
        if (hit) break;
      }
    }
    if (!hit) return;
    const { object, face, index } = hit;
    const transform = object.matrixWorld.clone();
    if (object.isInstancedMesh) {
      const local = new Matrix4();
      object.getMatrixAt(hit.instanceId, local);
      transform.multiply(local);
    }
    const vertex = i => {
      const point = new Vector3();
      if (object.isMesh) object.getVertexPosition(i, point);
      else point.fromBufferAttribute(object.geometry.attributes.position, i);
      return point.applyMatrix4(transform);
    };
    if (object.isPoints) return vertex(index);
    if (snap) {
      const attr = object.geometry.index;
      const indices = face ? [face.a,face.b,face.c] : [index,index + 1]
        .filter(i => i < (attr?.count ?? object.geometry.attributes.position.count))
        .map(i => attr ? attr.getX(i) : i);
      let best, tolerance = radius;
      for (const i of indices) {
        const v = vertex(i), p = project(v);
        const distance = Math.hypot(p.x - x, p.y - y);
        if (distance < tolerance) { best = v; tolerance = distance; }
      }
      if (best) return best;
    }
    if (!missed) return hit.point;
  }
  function draw() {
    if (!points.length) { overlay.hidden = true; return; }
    overlay.hidden = false;
    const {clientWidth:w,clientHeight:h} = canvas, dpr = Math.min(devicePixelRatio,2);
    if (!w || !h) return;
    if (overlay.width !== Math.round(w*dpr)) overlay.width = Math.round(w*dpr);
    if (overlay.height !== Math.round(h*dpr)) overlay.height = Math.round(h*dpr);
    const ctx = overlay.getContext('2d');
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,w,h);
    const [a,b] = points.map(project);
    const visible = p => p && Math.abs(p.z) < 1;
    const ink = '#084eab';
    if (visible(a) && visible(b)) {
      ctx.beginPath();
      ctx.moveTo(a.x,a.y);
      ctx.lineTo(b.x,b.y);
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = ink;
      ctx.stroke();
      ctx.font = '600 13px system-ui';
      const width = ctx.measureText(label).width + 20;
      const x = Math.min(w-width/2-4,Math.max(width/2+4,(a.x+b.x)/2));
      const y = Math.min(h-72,Math.max(20,(a.y+b.y)/2-23));
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.roundRect(x-width/2,y-13,width,26,8);
      ctx.fill();
      ctx.fillStyle = 'white';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label,x,y);
    }
    for (const p of [a,b].filter(visible)) {
      ctx.fillStyle = ink;
      ctx.strokeStyle = 'white';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x,p.y,5,0,Math.PI*2);
      ctx.fill();
      ctx.stroke();
    }
  }
  function update(miss = false) {
    label = points.length === 2 ? format(distanceMM(model, ...points)) : '';
    report(points.length, label, miss);
    draw();
  }
  function reset(info) {
    model = info;
    start = null;
    points = [];
    canvas.classList.toggle('mv-picking', !!model);
    update();
  }
  canvas.addEventListener('pointerdown', e => {
    start = model && e.isPrimary && e.button === 0 ? e : null;
  });
  canvas.addEventListener('pointercancel', () => { start = null; });
  canvas.addEventListener('pointermove', e => {
    if (start && Math.hypot(e.clientX-start.clientX, e.clientY-start.clientY) > 5) start = null;
  });
  canvas.addEventListener('pointerup', e => {
    if (!model || e.pointerId !== start?.pointerId) return;
    start = null;
    const point = pick(e);
    if (!point) return update(true);
    if (points.length === 2) points = [];
    points.push(point);
    update();
  });
  return { draw, reset, update, setSnap(value) { snap = value; } };
}
