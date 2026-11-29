# 3D Peek

A tiny, offline, single-file viewer for `.3mf` and `.stl` files. Open the HTML, drop a model on it, see what's inside. No slicer launch, no install, no internet, nothing uploaded anywhere.

<img width="1325" height="856" alt="image" src="https://github.com/user-attachments/assets/b6fb6165-2956-4642-946e-78a131f65fae" />

Built because opening Bambu Studio / OrcaSlicer just to see what's in a file is slow.

## Usage

1. Open `3mf-viewer.html` in any modern browser (double-click it).
2. Drag a `.3mf` or `.stl` or `.obj` file onto the page, or click to browse.

Everything runs locally in the browser. The file is never uploaded.

## Features

- **Formats:** `.stl` (binary and ASCII) and `.3mf`, picked by file extension
- **Navigation:** left-drag orbit, right-drag pan, wheel zoom, Reset view button
- **Slicer-style scene:** Z-up, model centered on the bed grid and sitting on Z=0
- **Objects:** numbered list (`#1  Name  W × D × H`) using object names from the 3MF
- **Canvas labels:** `#N` badges float over each object and follow it as you orbit
- **Selection:** click a list row, a badge, or the model itself to highlight that object
- **Units:** mm / inches toggle (display only), remembered between sessions
- **Info panel:** file name, format, overall size, triangle count, object count
- **View toggles:** wireframe, grid, bounding box, object labels, light background
- **Clear button:** unload the model and start fresh
- **Loading indicator:** spinner overlay with stage messages (reading, parsing, building scene) and file size, so big files don't look frozen

## Project layout

```
main.js          viewer logic (three.js, loaders, UI wiring)
template.html    page shell, styles, and the __BUNDLE__ placeholder
3mf-viewer.html  built output: one self-contained file (generated)
```

`3mf-viewer.html` is generated. Edit `main.js` and `template.html`, then rebuild.

## Building

Requires Node.js. three.js is bundled into the output, so the result needs no CDN.

```bash
npm init -y
npm i three esbuild

# 1. bundle main.js (+ three.js and the loaders) into one IIFE
npx esbuild main.js --bundle --minify --format=iife --outfile=bundle.js

# 2. inline the bundle into the HTML template
python3 - <<'EOF'
t = open('template.html', encoding='utf-8').read()
b = open('bundle.js', encoding='utf-8').read().replace('</script', '<\\/script')
open('3mf-viewer.html', 'w', encoding='utf-8').write(t.replace('/*__BUNDLE__*/', b))
EOF
```

Suggested `.gitignore`:

```
node_modules/
bundle.js
```

(Commit `3mf-viewer.html` if you want the ready-to-use file in the repo.)

## How it works

- A `.3mf` is a zip of XML; three.js's `3MFLoader` reads it and returns a scene graph. A `.stl` is just triangles via `STLLoader`.
- Both loaders return a `THREE.Object3D`, so camera framing, dimensions, labels, selection, and wireframe are shared and don't care about the source format.
- Geometry is always treated as millimeters internally. The unit toggle only changes how sizes are displayed.
- Canvas labels are plain HTML badges positioned each frame by projecting the top-center of each object's bounding box to screen space.

## Known limitations

- **Colors and materials:** only what three.js's 3MF loader supports. Slicer-specific multi-material and painted colors may not show.
- **Slicer settings and plates:** `Metadata/` contents (print settings, plate layout) are not read.
- **Label occlusion:** badges aren't hidden when an object is behind another, so they can show through on crowded plates.
- **STL units:** STL has no unit information, so values are assumed to be mm.
- **Large meshes:** very heavy models may be slow to parse and orbit. Parsing runs on the main thread (the 3MF loader needs the browser's `DOMParser`, which isn't available in Web Workers), so the page can briefly stop responding on 15 MB+ files. The spinner is CSS-only so it keeps turning, but the status text can't update mid-parse.
- **Testing:** loaders were verified in Node against generated cube STL/3MF files and a named two-object 3MF. The UI has had limited real-world testing, especially with Bambu/Orca/Prusa multi-plate projects.

## Ideas

- Build-volume / plate outline (e.g. 256×256 for Bambu)
- Per-object volume and estimated weight
- Per-object show/hide toggle
- Occlusion-aware labels
- Read slicer metadata from `Metadata/` (plates, filament, settings)
- Tauri wrapper with `.3mf` / `.stl` file association for a native Windows app
- OBJ support (`OBJLoader` is a one-line addition)

## Credits

Built on [three.js](https://threejs.org/) (MIT): `STLLoader`, `3MFLoader`, `OrbitControls`.
