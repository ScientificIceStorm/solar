# Field art

Renders the pictures in `assets/field/` and `assets/images/override_field_top.jpg`
from VEX's published Override field CAD (assembly 276-9250-000): the field, its
goals and toggles, and the pins and cups. The floor and tape are redrawn as flat
shapes because the simplified CAD leaves ragged edges on them.

```powershell
node tools/field_art/render.cjs ..\..\vexvision
```

The argument is a vexvision checkout with `npm ci` done; three.js, esbuild and
`tools/replay_3d/assets/override-field.glb.gz` come from there. It drives the
installed Edge in headless mode. The app places the sprites with the numbers in
`lib/src/ui/widgets/solar_field_art.dart`; keep them in step with `scene.js`.

The website's other two fields are drawn the same way, straight into `site/field/`:

```powershell
node tools/field_art/render.cjs ..\..\vexvision pinnacle
node tools/field_art/render.cjs ..\..\vexvision biobuzz
```

`pinnacle.js` lays the same goals, rollers and loaders out as in RECF's manual 4.0.
`biobuzz.js` builds FTC's field from the measurements in its competition manual.
