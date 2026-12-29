import {
  Box3, DirectionalLight, Group, HemisphereLight, Mesh, OrbitControls, PerspectiveCamera, PlaneGeometry,
  PMREMGenerator, RoomEnvironment, Scene, ShaderMaterial, Vector3, WebGLRenderer, OrthographicCamera,
  Plane, LineSegments, LineBasicMaterial, BufferAttribute, BufferGeometry, DoubleSide,
} from './three.js';
import { sourceAxis } from './geometry.js';

// Changing the drawing buffer during layout can trigger another resize in
// WebKit, especially before the viewer stylesheet has finished loading.
export function observeCanvas(canvas,resize) {
  let pending;
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(resize);
  });
  observer.observe(canvas);
  return () => {
    observer.disconnect();
    cancelAnimationFrame(pending);
  };
}

// Measurements stay in the source axes. Only the display group is centred and
// scaled, so the same clipping planes work for tiny parts and large buildings.
export function inspect(model) {
  let triangles = 0, vertices = 0, points = 0;
  const materials = new Set();
  model.traverse(object => {
    if (object.isLight) object.visible = false;
    const geo = object.geometry;
    if (!geo) return;
    const pos = geo.getAttribute('position');
    if (!pos || pos.itemSize !== 3 || !Number.isInteger(pos.count)) throw Error('invalid');
    const copies = object.isInstancedMesh ? object.count : 1;
    const count = geo.index?.count ?? pos.count;
    vertices += pos.count * copies;
    if (object.isMesh) {
      if (count % 3) throw Error('invalid');
      triangles += count / 3 * copies;
      for (const material of [object.material].flat()) materials.add(material);
    }
    if (vertices > 3000000 || triangles > 1000000) throw Error('limit');
    if (geo.index) {
      for (const i of geo.index.array)
        if (!Number.isInteger(i) || i < 0 || i >= pos.count) throw Error('invalid');
    }
    if (object.isPoints) {
      points += count;
      object.material.sizeAttenuation = false;
      object.material.size = 2;
    }
    // Discard any author-supplied bounds before fitting and frustum culling.
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    if (!Number.isFinite(geo.boundingSphere.radius)) throw Error('invalid');
  });
  if (!vertices) throw Error('invalid');
  model.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(model, true);
  const size = bounds.getSize(new Vector3());
  const center = bounds.getCenter(new Vector3());
  if (bounds.isEmpty() || !Number.isFinite(size.length() + center.length())) throw Error('invalid');
  const scale = size.length() ? 2 / size.length() : 1;
  const group = new Group();
  group.add(model);
  group.scale.setScalar(scale);
  group.position.copy(center).multiplyScalar(-scale);
  return { model, center, group, materials, size, triangles, vertices, points, scale };
}

export function release(root) {
  const resources = new Set();
  root.traverse(object => {
    if (object.geometry) resources.add(object.geometry);
    if (object.skeleton) resources.add(object.skeleton);
    if (object.isInstancedMesh) resources.add(object);
    if (!object.material) return;
    for (const material of [object.material].flat()) {
      if (resources.has(material)) continue;
      resources.add(material);
      for (const value of Object.values(material)) {
        if (value?.isTexture) resources.add(value);
      }
    }
  });
  for (const resource of resources) {
    resource.dispose();
    if (resource.isTexture) resource.image?.close?.();
  }
}

// Antialias the guide lines in screen space and fade them near the horizon.
function ground() {
  const floor = new Mesh(new PlaneGeometry(12, 12), new ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { span: { value: [1, 1] }, grid: { value: true } },
    vertexShader: `
      varying vec2 p;
      void main() {
        p = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform vec2 span;
      uniform bool grid;
      varying vec2 p;
      void main() {
        vec2 uv = p * 5.;
        vec2 px = max(fwidth(uv), vec2(.0001));
        vec2 lines = abs(fract(uv - .5) - .5) / px;
        float ink = 1. - smoothstep(.0, 1., min(lines.x, lines.y));
        float fade = (1. - smoothstep(.6, 4.7, length(p))) * (1. - smoothstep(.15, .7, max(px.x, px.y)));
        vec2 q = p / span;
        float shadow = .20 * exp(-2.1 * dot(q, q));
        gl_FragColor = vec4(.12, .21, .31, shadow + (grid ? ink * fade * .15 : 0.));
      }`,
  }));
  floor.rotation.x = -Math.PI / 2;
  return floor;
}

const directions = {
  home: [-.62, .43, 1], front: [0, 0, 1], side: [1, 0, 0], top: [0, 1, 0],
};
const axes = [[1, 0, 0, 'X', '#bf4551'], [0, 1, 0, 'Y', '#17835f'], [0, 0, 1, 'Z', '#306ec9']];

function drawAxes(canvas, camera, zUp) {
  const pen = canvas.getContext('2d');
  pen.setTransform(2, 0, 0, 2, 80, 80);
  pen.clearRect(-40, -40, 80, 80);
  pen.font = 'bold 10px system-ui';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.lineWidth = 1.6;
  const inverse = camera.quaternion.clone().invert();
  const projected = axes.map(([x,y,z,name,color]) => {
    const dir = zUp ? new Vector3(x,z,-y) : new Vector3(x,y,z);
    return { dir:dir.applyQuaternion(inverse), name, color };
  });
  for (const { dir, name, color } of projected.sort((a,b) => a.dir.z - b.dir.z)) {
    const x = dir.x * 28, y = -dir.y * 28;
    pen.strokeStyle = pen.fillStyle = color;
    pen.beginPath();
    pen.moveTo(0, 0);
    pen.lineTo(x, y);
    pen.stroke();
    pen.beginPath();
    pen.arc(x, y, 8, 0, 2 * Math.PI);
    pen.fill();
    pen.fillStyle = '#fff';
    pen.fillText(name, x, y + .5);
  }
}

export function lightStudio(scene,renderer) {
  const key = new DirectionalLight(0xfff7ec, 1.9);
  key.position.set(4, 6, 5);
  scene.add(key, new HemisphereLight(0xeef5ff, 0xd4dfef, .88));
  // A small studio environment keeps metal and glass legible from every angle.
  const studio = new RoomEnvironment(), pmrem = new PMREMGenerator(renderer);
  const environment = pmrem.fromScene(studio, .04, .1, 100, { size: 64 });
  studio.dispose();
  pmrem.dispose();
  scene.environment = environment.texture;
  scene.environmentIntensity = .72;
  return environment;
}

export function createScene(canvas, compass, onView) {
  const renderer = new WebGLRenderer({ canvas, antialias:true, alpha:true });
  const scene = new Scene();
  const camera = new PerspectiveCamera(30, 1, .005, 100);
  const controls = new OrbitControls(camera, canvas);
  controls.listenToKeyEvents(canvas);
  controls.autoRotateSpeed = 1.4;
  controls.rotateSpeed = .74;
  controls.minDistance = .18;
  controls.maxDistance = 55;
  const floor = ground();
  scene.add(floor);
  const environment = lightStudio(scene,renderer);
  let current, materials, zUp, frame, previous, fitDistance = 5, disposed = false;
  let info, outline, cut;
  const surfaces = new Map();
  const half = new Vector3();

  function render(time) {
    if (controls.autoRotate) {
      controls.update(previous ? Math.min((time - previous) / 1000, .1) : 0);
      previous = time;
    }
    renderer.render(scene, camera);
    drawAxes(compass, camera, zUp);
    onView(Math.round(100 * fitDistance / controls.getDistance()));
    frame = null;
    if (controls.autoRotate) request();
  }
  function request() {
    if (current && !frame && !disposed) frame = requestAnimationFrame(render);
  }
  function distance(d) {
    camera.position.sub(controls.target).setLength(d).add(controls.target);
    controls.update();
    request();
  }
  // Fit all eight corners at the current angle, reserving space for the
  // controls. The camera and target move together when the user pans.
  function framing(direction) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const above = w < 620 ? 75 : 18, below = w < 520 ? 62 : 75;
    camera.setViewOffset(w, h, 0, (below - above) / 2, w, h);
    const slope = Math.tan(camera.fov * Math.PI / 360);
    const xSlope = slope * w / h * .86;
    const ySlope = slope * Math.max(.45, (h - above - below) / h) * .94;
    const front = direction.clone().normalize();
    const right = new Vector3().crossVectors(camera.up, front).normalize();
    if (!right.lengthSq()) right.set(1,0,0);
    const up = new Vector3().crossVectors(front, right);
    let d = 1.4;
    for (let i = 0; i < 8; i++) {
      const v = new Vector3(i & 1 ? half.x : -half.x, i & 2 ? half.y : -half.y, i & 4 ? half.z : -half.z);
      d = Math.max(d, v.dot(front) + Math.max(Math.abs(v.dot(right)) / xSlope, Math.abs(v.dot(up)) / ySlope));
    }
    return d;
  }
  function fit(view) {
    const dir = view ? new Vector3(...directions[view]) : camera.position.clone().sub(controls.target);
    if (canvas.clientWidth && canvas.clientHeight) fitDistance = framing(dir);
    controls.target.set(0, 0, 0);
    camera.position.copy(dir).setLength(fitDistance);
    controls.update();
    request();
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.sqrt(4000000 / (w * h))));
    renderer.setSize(w, h, false);
    if (!current) return;
    const zoom = fitDistance / controls.getDistance();
    fitDistance = framing(camera.position.clone().sub(controls.target));
    distance(fitDistance / zoom);
  }
  function orient(uprightZ) {
    zUp = uprightZ;
    current.rotation.x = zUp ? -Math.PI / 2 : 0;
    const { x,y,z } = info.size.clone().multiplyScalar(info.scale);
    half.set(x, zUp ? z : y, zUp ? y : z).multiplyScalar(.5);
    floor.position.y = -half.y - .003;
    floor.material.uniforms.span.value = [x * .65 + .08, (zUp ? y : z) * .65 + .08];
    fit('home');
  }
  function contour(positions) {
    if (outline) {
      current.remove(outline);
      release(outline);
      outline = null;
    }
    if (positions?.length) {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(positions, 3));
      outline = new LineSegments(geometry, new LineBasicMaterial({color:0xff6818, depthTest:false}));
      outline.renderOrder = 100;
      current.add(outline);
    }
    request();
  }
  function clip(axis, fraction, sign) {
    contour(null);
    if (axis) {
      if (!cut) {
        cut = new Plane();
        renderer.localClippingEnabled = true;
        info.model.traverse(o => {
          if (!o.material) return;
          for (const mat of [o.material].flat()) {
            if (surfaces.has(mat)) continue;
            surfaces.set(mat, mat.side);
            if (o.isMesh) mat.side = DoubleSide;
            mat.clippingPlanes = [cut];
            mat.needsUpdate = true;
          }
        });
      }
      cut.normal.copy(sourceAxis(axis,zUp)).multiplyScalar(sign);
      cut.constant = -sign * (fraction - .5) * info.size[axis] * info.scale;
    } else if (cut) {
      for (const [mat,side] of surfaces) {
        mat.clippingPlanes = null;
        mat.side = side;
        mat.needsUpdate = true;
      }
      surfaces.clear();
      cut = null;
      renderer.localClippingEnabled = false;
    }
    request();
  }
  // Reuse the live renderer and lights, but never the orbit camera or a
  // clipped/wireframe model. Copy before restoring the screen's drawing buffer.
  function projection(view, width, height, span) {
    const h = span * info.scale / 2, w = h * width / height;
    const ortho = new OrthographicCamera(-w,w,h,-h,.01,12);
    ortho.position.set(...(Array.isArray(view) ? view : directions[view])).setLength(5);
    if (view === 'top') ortho.up.set(0,0,-1);
    ortho.lookAt(0,0,0);
    const result = document.createElement('canvas');
    result.width = width;
    result.height = height;
    const ratio = renderer.getPixelRatio(), size = renderer.getSize(new Vector3());
    const wires = [...materials].filter(mat => mat.wireframe);
    for (const mat of wires) mat.wireframe = false;
    floor.visible = false;
    if (outline) outline.visible = false;
    renderer.localClippingEnabled = false;
    try {
      renderer.setDrawingBufferSize(width,height,1);
      renderer.render(scene,ortho);
      result.getContext('2d').drawImage(canvas,0,0);
      return result;
    } finally {
      renderer.setDrawingBufferSize(size.x,size.y,ratio);
      for (const mat of wires) mat.wireframe = true;
      if (outline) outline.visible = true;
      renderer.localClippingEnabled = !!cut;
      floor.visible = true;
      request();
    }
  }
  const unobserve = observeCanvas(canvas,resize);
  resize();
  controls.addEventListener('change', request);
  canvas.addEventListener('webglcontextrestored', request);
  return {
    camera, projection, orient, clip, contour, request,
    sprite(azimuth,elevation,width,height,span) {
      if (disposed || !current) throw Error('inactive');
      const a = azimuth * Math.PI/180, e = elevation * Math.PI/180;
      return projection([Math.sin(a)*Math.cos(e),Math.sin(e),Math.cos(a)*Math.cos(e)],width,height,span);
    },
    show(next) {
      if (current) {
        clip(null);
        scene.remove(current);
        release(current);
      }
      info = next;
      current = new Group();
      materials = info.materials;
      current.add(info.group);
      scene.add(current);
      orient(info.zUp);
    },
    fit,
    zoom(factor) { distance(controls.getDistance() / factor); },
    spin(enabled) { controls.autoRotate = enabled; previous = null; request(); },
    grid(enabled) { floor.material.uniforms.grid.value = enabled; request(); },
    wire(enabled) {
      for (const mat of materials) mat.wireframe = enabled;
      request();
    },
    snapshot(callback, overlay) {
      floor.visible = false;
      try {
        renderer.render(scene, camera);
        if (overlay && !overlay.hidden) {
          const copy = document.createElement('canvas');
          copy.width = canvas.width;
          copy.height = canvas.height;
          const pen = copy.getContext('2d');
          pen.drawImage(canvas,0,0);
          pen.drawImage(overlay,0,0,copy.width,copy.height);
          copy.toBlob(callback, 'image/png');
        } else canvas.toBlob(callback, 'image/png');
      } finally {
        floor.visible = true;
        request();
      }
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      unobserve();
      canvas.removeEventListener('webglcontextrestored', request);
      controls.dispose();
      release(scene);
      environment.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
