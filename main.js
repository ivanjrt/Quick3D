import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';

THREE.Object3D.DEFAULT_UP.set(0, 0, 1); // slicer-style Z-up

const $ = (id) => document.getElementById(id);
const stage = $('stage');

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1b1d22);

const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100000);
camera.up.set(0, 0, 1);
const HOME = new THREE.Vector3(200, -250, 180);
camera.position.copy(HOME);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

scene.add(new THREE.HemisphereLight(0xffffff, 0x444455, 1.1));
const key = new THREE.DirectionalLight(0xffffff, 1.6);
key.position.set(1, -1.5, 2);
scene.add(key);
const fill = new THREE.DirectionalLight(0xffffff, 0.5);
fill.position.set(-1, 1, 0.5);
scene.add(fill);

let grid = null;
let model = null;
let bbox = new THREE.Box3();
let bboxHelper = null;
let selBox = null;
let wireframe = false;
let fileName = '';
let fileExt = '';
let objs = [];            // [{ mesh, name, tris, size }]
let selected = -1;
const savedEmissive = new Map();
const labelLayer = $('labels');
const tmpV = new THREE.Vector3();
let tags = [];            // DOM badges, index-aligned with objs

function buildLabels() {
  labelLayer.innerHTML = '';
  tags = [];
  if (objs.length < 2) return; // a lone object doesn't need a number
  objs.forEach((o, i) => {
    const el = document.createElement('div');
    el.className = 'tag';
    el.textContent = `#${i + 1}`;
    el.title = o.name;
    el.addEventListener('click', (e) => { e.stopPropagation(); select(i); });
    labelLayer.appendChild(el);
    tags.push(el);
  });
  updateLabels();
}

function updateLabels() {
  if (!tags.length) return;
  const show = $('chkLabels').checked;
  const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight;
  for (let i = 0; i < tags.length; i++) {
    const el = tags[i];
    tmpV.copy(objs[i].anchor).project(camera);
    const vis = show && tmpV.z < 1 && Math.abs(tmpV.x) < 1.05 && Math.abs(tmpV.y) < 1.05;
    el.style.display = vis ? '' : 'none';
    if (vis) {
      const x = (tmpV.x * 0.5 + 0.5) * w;
      const y = (-tmpV.y * 0.5 + 0.5) * h;
      el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -130%)`;
    }
  }
}

// Units (display only; geometry is always mm internally)
let units = 'mm';
try { if (localStorage.getItem('3dpeek-units') === 'in') units = 'in'; } catch (e) {}

const defaultMat = new THREE.MeshStandardMaterial({
  color: 0x8fb4ff, metalness: 0.1, roughness: 0.6, side: THREE.DoubleSide,
});

function fmt(mm) {
  const v = units === 'in' ? mm / 25.4 : mm;
  return Number(v.toFixed(units === 'in' ? 3 : 2)).toString();
}
const fmtSize = (v) => `${fmt(v.x)} × ${fmt(v.y)} × ${fmt(v.z)}`;

function buildGrid(size) {
  if (grid) { scene.remove(grid); grid.geometry.dispose(); }
  const s = Math.max(100, Math.ceil(size / 50) * 50 * 2);
  grid = new THREE.GridHelper(s, s / 10, 0x666a75, 0x33363e);
  grid.rotation.x = Math.PI / 2; // GridHelper is XZ by default; we want XY (Z-up)
  grid.visible = $('chkGrid').checked;
  scene.add(grid);
}

function deselect() {
  savedEmissive.forEach((hex, m) => m.emissive.setHex(hex));
  savedEmissive.clear();
  if (selBox) { scene.remove(selBox); selBox = null; }
  selected = -1;
}

function clearModel() {
  deselect();
  if (model) {
    scene.remove(model);
    model.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    model = null;
  }
  if (bboxHelper) { scene.remove(bboxHelper); bboxHelper = null; }
  objs = [];
  buildLabels();
}

function applyMaterialState() {
  if (!model) return;
  model.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach((m) => { m.wireframe = wireframe; m.side = THREE.DoubleSide; });
  });
}

function frame() {
  if (!model) {
    camera.position.copy(HOME);
    controls.target.set(0, 0, 0);
    controls.update();
    return;
  }
  const size = bbox.getSize(new THREE.Vector3());
  const center = bbox.getCenter(new THREE.Vector3());
  const r = Math.max(size.x, size.y, size.z) || 1;
  const dist = r * 2.2;
  camera.near = Math.max(r / 1000, 0.01);
  camera.far = r * 100;
  camera.updateProjectionMatrix();
  camera.position.set(center.x + dist * 0.8, center.y - dist, center.z + dist * 0.7);
  controls.target.copy(center);
  controls.update();
}

// --- Selection (click a row or click the model) ---
function select(i) {
  const was = selected;
  deselect();
  if (i < 0 || i === was || !objs[i]) { renderList(); return; }
  selected = i;
  const mesh = objs[i].mesh;
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  mats.forEach((m) => {
    if (m.emissive) { savedEmissive.set(m, m.emissive.getHex()); m.emissive.setHex(0x1f7a55); }
  });
  selBox = new THREE.Box3Helper(new THREE.Box3().setFromObject(mesh), 0x3ddc97);
  scene.add(selBox);
  renderList();
}

// --- Sidebar rendering ---
function renderInfo() {
  if (!model) {
    $('info').innerHTML = '<div class="row">No file loaded</div>';
    return;
  }
  const size = bbox.getSize(new THREE.Vector3());
  const tris = objs.reduce((a, o) => a + o.tris, 0);
  $('info').innerHTML =
    `<div class="row"><b>${fileName}</b></div>` +
    `<div class="row">Format <span>${fileExt.toUpperCase()}</span></div>` +
    `<div class="row">Overall size (${units}) <span>${fmtSize(size)}</span></div>` +
    `<div class="row">Triangles <span>${Math.round(tris).toLocaleString()}</span></div>` +
    `<div class="row">Objects <span>${objs.length}</span></div>`;
}

function renderList() {
  const list = $('objects');
  list.innerHTML = '';
  objs.slice(0, 300).forEach((o, i) => {
    const li = document.createElement('li');
    if (i === selected) li.className = 'sel';
    li.innerHTML =
      `<span class="id">#${i + 1}</span>` +
      `<span class="nm" title="${o.name}">${o.name}</span>` +
      `<small>${fmtSize(o.size)}</small>`;
    li.addEventListener('click', () => select(i));
    list.appendChild(li);
  });
  if (objs.length > 300) {
    const li = document.createElement('li');
    li.textContent = `…and ${objs.length - 300} more`;
    list.appendChild(li);
  }
  tags.forEach((el, i) => el.classList.toggle('sel', i === selected));
  $('objWrap').style.display = objs.length > 1 ? 'block' : 'none';
  $('objHint').textContent = `Units: ${units} · click a row (or the model) to highlight`;
}

function setModel(obj, name, ext) {
  clearModel();
  model = obj;
  fileName = name;
  fileExt = ext;
  $('yupWrap').style.display = ext === 'obj' ? 'flex' : 'none';

  // Drop it onto the bed: center XY, sit on Z=0
  const b0 = new THREE.Box3().setFromObject(model);
  const c0 = b0.getCenter(new THREE.Vector3());
  model.position.x -= c0.x;
  model.position.y -= c0.y;
  model.position.z -= b0.min.z;
  scene.add(model);
  model.updateMatrixWorld(true);

  bbox = new THREE.Box3().setFromObject(model);
  const size = bbox.getSize(new THREE.Vector3());

  bboxHelper = new THREE.Box3Helper(bbox, 0xffc857);
  bboxHelper.visible = $('chkBox').checked;
  scene.add(bboxHelper);

  buildGrid(Math.max(size.x, size.y));
  applyMaterialState();
  frame();

  // Collect objects
  let n = 0;
  model.traverse((o) => {
    if (!o.isMesh) return;
    n++;
    const g = o.geometry;
    const tris = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
    const parentName = o.parent && o.parent !== model && o.parent.name ? o.parent.name : '';
    const ob = new THREE.Box3().setFromObject(o);
    objs.push({
      mesh: o,
      name: o.name || parentName || `Object ${n}`,
      tris,
      size: ob.getSize(new THREE.Vector3()),
      anchor: new THREE.Vector3((ob.min.x + ob.max.x) / 2, (ob.min.y + ob.max.y) / 2, ob.max.z),
    });
  });

  buildLabels();
  renderInfo();
  renderList();
  $('drop').style.display = 'none';
  document.title = `${name} - 3D Peek`;
}

function clearAll() {
  clearModel();
  fileName = '';
  fileExt = '';
  lastObj = null;
  $('yupWrap').style.display = 'none';
  if (grid) { scene.remove(grid); grid.geometry.dispose(); grid = null; }
  buildGrid(200);
  frame();
  $('file').value = '';
  $('error').style.display = 'none';
  $('drop').style.display = 'flex';
  document.title = '3D Peek';
  renderInfo();
  renderList();
}

function showError(msg) {
  const e = $('error');
  e.textContent = msg;
  e.style.display = 'block';
  setTimeout(() => { e.style.display = 'none'; }, 6000);
}

// --- Busy overlay ---
// Parsing runs on the main thread, so JS-driven UI freezes during it. The spinner is a pure CSS
// transform animation (compositor-driven), and we wait for a real paint before starting the heavy work.
let loading = false;
function showBusy(msg, sub) {
  $('busyMsg').textContent = msg;
  $('busySub').textContent = sub || '';
  $('busy').style.display = 'flex';
}
function hideBusy() { $('busy').style.display = 'none'; }
const nextPaint = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
const mb = (bytes) => (bytes / 1048576).toFixed(1);

// --- OBJ ---
// OBJ has no up-axis convention (Blender & most DCC tools export Y-up; slicers expect Z-up),
// so we keep the source text and rebuild when the "Y-up" checkbox flips.
let lastObj = null;
function buildObj(text, name) {
  const obj = new OBJLoader().parse(text);
  const meshes = [];
  obj.traverse((o) => { if (o.isMesh) meshes.push(o); });
  if (!meshes.length) throw new Error('No mesh data found in this OBJ');
  meshes.forEach((o) => {
    if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
    o.material = defaultMat.clone(); // .mtl colors aren't loaded (yet)
  });
  if (meshes.length === 1 && !meshes[0].name) meshes[0].name = name.replace(/\.obj$/i, '');
  if ($('chkYup').checked) obj.rotation.x = Math.PI / 2; // Y-up -> Z-up
  return obj;
}

async function loadFile(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (ext !== 'stl' && ext !== '3mf' && ext !== 'obj') {
    showError(`Unsupported file type: .${ext} (use .3mf, .stl or .obj)`);
    return;
  }
  if (loading) { showError('Still loading the previous file, one moment…'); return; }
  loading = true;
  const big = file.size > 5 * 1048576;
  try {
    showBusy(`Reading ${file.name}…`, `${mb(file.size)} MB${big ? ' · large file, this can take a bit' : ''}`);
    await nextPaint();
    const buf = await file.arrayBuffer();
    showBusy(`Parsing ${ext.toUpperCase()}…`, big ? 'The page may stop responding for a moment. It has not crashed.' : '');
    await nextPaint();
    let obj;
    lastObj = null;
    if (ext === 'stl') {
      const geo = new STLLoader().parse(buf);
      showBusy('Building scene…', big ? 'Computing normals and bounds' : '');
      await nextPaint();
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, defaultMat.clone());
      mesh.name = file.name.replace(/\.stl$/i, '');
      obj = new THREE.Group();
      obj.add(mesh);
    } else if (ext === 'obj') {
      const text = new TextDecoder().decode(buf);
      obj = buildObj(text, file.name);
      lastObj = { text };
      showBusy('Building scene…', big ? 'Measuring objects' : '');
      await nextPaint();
    } else {
      obj = new ThreeMFLoader().parse(buf);
      showBusy('Building scene…', big ? 'Measuring objects' : '');
      await nextPaint();
    }
    setModel(obj, file.name, ext);
  } catch (err) {
    console.error(err);
    showError(`Could not read ${file.name}: ${err.message || err}`);
  } finally {
    hideBusy();
    loading = false;
    $('file').value = ''; // lets you re-open the same file after Clear
  }
}

// --- UI wiring ---
function setUnits(u) {
  units = u;
  try { localStorage.setItem('3dpeek-units', u); } catch (e) {}
  document.querySelectorAll('#units button').forEach((b) => b.classList.toggle('on', b.dataset.u === u));
  renderInfo();
  renderList();
}
document.querySelectorAll('#units button').forEach((b) =>
  b.addEventListener('click', () => setUnits(b.dataset.u)));

$('file').addEventListener('change', (e) => { if (e.target.files[0]) loadFile(e.target.files[0]); });
$('btnOpen').addEventListener('click', () => $('file').click());
$('btnClear').addEventListener('click', clearAll);
$('drop').addEventListener('click', () => $('file').click());
$('btnReset').addEventListener('click', frame);
$('chkWire').addEventListener('change', (e) => { wireframe = e.target.checked; applyMaterialState(); });
$('chkGrid').addEventListener('change', (e) => { if (grid) grid.visible = e.target.checked; });
$('chkLabels').addEventListener('change', updateLabels);
$('chkYup').addEventListener('change', () => {
  if (!lastObj || fileExt !== 'obj') return;
  try { setModel(buildObj(lastObj.text, fileName), fileName, 'obj'); }
  catch (err) { showError(`Could not rebuild OBJ: ${err.message || err}`); }
});
$('chkBox').addEventListener('change', (e) => { if (bboxHelper) bboxHelper.visible = e.target.checked; });
$('chkLight').addEventListener('change', (e) => {
  scene.background = new THREE.Color(e.target.checked ? 0xe9ecf1 : 0x1b1d22);
});

// Click-to-select in the 3D view (ignore drags so orbiting doesn't select)
const ray = new THREE.Raycaster();
let down = null;
renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!down || !model) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  down = null;
  if (moved > 5) return;
  const r = renderer.domElement.getBoundingClientRect();
  ray.setFromCamera(
    new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1),
    camera);
  const hit = ray.intersectObject(model, true)[0];
  if (!hit) { select(-1); return; }
  const i = objs.findIndex((o) => o.mesh === hit.object);
  if (i >= 0) select(i);
});

['dragenter', 'dragover'].forEach((ev) =>
  window.addEventListener(ev, (e) => { e.preventDefault(); document.body.classList.add('dragging'); }));
['dragleave', 'drop'].forEach((ev) =>
  window.addEventListener(ev, (e) => { e.preventDefault(); document.body.classList.remove('dragging'); }));
window.addEventListener('drop', (e) => {
  const f = e.dataTransfer && e.dataTransfer.files[0];
  if (f) loadFile(f);
});

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();
buildGrid(200);
setUnits(units);

renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
  updateLabels();
});

// Expose for headless testing
window.__viewer = { loadFile, clearAll, get model() { return model; } };
