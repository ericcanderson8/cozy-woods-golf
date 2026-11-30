# Cozy Woods style guide (look-dev v1, 2026-11-30)

The rules behind the renders on `board.html`. Values live in code in `scripts/common.py` (`PAL`); change them there and re-run the scripts.
All hex values are sRGB and are what you see on screen (renders use the *Standard* view transform, no film look), so three.js can use them directly with sRGB output.

## 1. Palette

| Surface / thing | Base | Light | Dark | Notes |
|---|---|---|---|---|
| Green | `#7CC850` | `#88D25A` | `#70BB47` | brightest grass on the hole; stripes ±3%, patches ±2.5% |
| Fringe (ring round the green) | `#62B040` | | | about 0.5 m wide, between the green and fairway/rough |
| Fairway | `#5AA43A` | `#68B244` | `#4E9533` | 2.2 m mowing stripes along the line of play, patches ±6% |
| First cut (fairway edge) | mix of rough-light and fairway-dark | | | narrow band, softens the fairway/rough edge |
| Rough | `#3F7D2C` | `#4C8C33` | `#346A25` | large soft patches; tufts on top do the rest |
| Grass tuft (vertex colour) | base `#2E6223` | tip `#8DB548` | mid `#4E8A30` | ~15% of tufts get a warm, sun-dried tint |
| Sand | `#EAD39A` | | `#D6B97E` (edge shade) | darker toward the lip; faint speckle |
| Bunker lip (soil line) | `#7A5838` | | | 8–15 cm line where turf meets sand |
| Water | `#3C93A6` | | `#2A6E86` (deep) | glossy, slightly see-through: shallow edges show the bed `#4F6B45` |
| Rock | `#8E877C` | | `#6F695F` | upward faces turn to moss `#6F8F37` |
| Bark | `#6E4B2E` | birch `#E9E2D0` | `#4F3521` | |
| Leaves | `#5DA83A` | `#A5B83E` | `#3E8A34` | warm accents: gold `#E4A23C`, rust `#CC6A2E`; pine `#2F6E3A` / `#3F8540` |
| Flowers | pink `#F28DB0` | white `#FFF6E8` | yellow `#F7D64A` | small, only on bushes and lily pads |
| Woods floor (far) | `#3A7029` | | | rough fades into this 5–20 m outside the hole |
| Flag | `#E4503A` | stick `#F4EFE4` | | the one saturated red on the hole: keep red for the flag (and UI alerts) |
| Cup | liner `#F3F0E8` | | soil `#5C4030`, bottom `#2B2420` | |
| Wood props | `#9A6A3C` | | `#7A5230` | tee markers, bridges |

Mix of trees: about half broadleaf, a quarter pine, a fifth golden birch. The warm canopies are what make it read as "late afternoon in the woods"; don't let them drop below ~20%.

## 2. Shape language
- **Low-poly, chunky, faceted.** Canopies and rocks are jittered icospheres (80 faces per blob), trunks are 5–6-sided tapered cones, flat shading on everything except the cup and the ball.
- **Round masses, no spikes**, except pines (stacked cones) and grass blades. Trees are 5.5–6.5 m tall, bushes 1–2 m, rocks 1–2.5 m.
- **Budgets:** trees ≤ 450 tris, bushes ≤ 250, rocks ≤ 100, tufts ≤ 45 (instanced thousands of times), props ≤ 300.
- **Rocks** always sit sunk ~12% into the ground and carry moss on faces pointing up.
- **Origin at the base, real metres, +Z up in Blender** (glTF export turns this into +Y up).

## 3. Playing surfaces (the shapes come from the hole data, the look is ours)
- **Curved outlines:** each surface's cells are blurred and cut at the halfway line, so straight edges stay exactly on the physics grid and only corners and stair-steps round off. Measured on hole 1: green edge within 17.5 cm of the grid (blur 0.6 m), bunker within 20 cm (blur 0.8 m); half a grid cell is 25 cm, so a smooth curve through a 0.5 m staircase cannot get much closer. Fairway corners were rounded more on purpose (blur 1.0 m), up to 47 cm at its four corners, because the data fairway is a plain rectangle. *Designers: draw fairways as curves in the data and this gap disappears.*
- **Green:** subtle diagonal stripes + soft patches + a fine grain; ringed by the fringe.
- **Fairway:** stripes along the line of play, about 2 m wide, light/dark ±8%; soft patches on top.
- **Rough:** patches of three greens + **instanced tufts** (three kinds, 12–14 per m² inside the hole, thinning to nothing about 20 m into the woods). Never on fairway, first cut, fringe, green, sand, rock or water. Keep 0.5 m clear of the tee area.
- **Sand:** cream, darker at the edge, a soil-coloured lip line; optional 3D lip pieces (K14) along big bunker faces.
- **Grass is visual only:** tufts and colour never change physics.

## 4. Light and sky
- **Sun:** warm `#FFE2BC`, 27° high (late afternoon), coming from behind-left of the usual tee view so shadows fall forward and right across the fairway. Soft shadows (3.5° sun disc).
- **Sky:** gradient gold horizon `#FFDDA6` → peach `#F7C9A0` → soft blue `#9CC6EC` → zenith `#5E93D8`, with sparse cream clouds `#FFF1E2` (rosy undersides `#F2C6B4`) low in the sky and a warm glow round the sun. The old placeholder used one flat brown; never use a single-colour sky.
- **Fill:** a cool, soft sky light (`#B9CCE0`) so shadows are blue-green, not black.
- **Haze:** distance mist toward `#F3D6B4` (about 38% at most) so far trees go warm and soft.

## 5. Do / don't
- **Do** keep the hole readable from the tee: bright green > fairway > rough > woods, from light to dark.
- **Do** frame holes with trees on the berm and keep the line of play and the sky above the green open.
- **Do** keep red for the flag and keep the cup white inside, so the target always pops.
- **Do** add warm accents (golden birch, flower bushes, lily flowers) in small doses.
- **Don't** use pure black, pure white surfaces (except the ball), or neon colours.
- **Don't** draw right-angled surface edges, and don't let a drawn edge stray more than ~20 cm (less than half a grid cell) from the physics edge on greens and bunkers.
- **Don't** put trees, rocks or bushes where a reasonable shot lands; dressing stays off the playable surfaces and away from the sight line from the tee.
- **Don't** add texture noise you can see from the tee: grain is for close-ups only.

## 6. How the game could do it (suggested, not decided)
- Bake each hole's colour map (like `renders/hole1-base-colourmap.png`, 40 px/m) from the surface map with the same blur-and-cut rule, or do the cut in a shader from a small mask texture.
- Tufts: one `InstancedMesh` per tuft kind, positions baked per hole; ~27k tufts (~625k tris) on hole 1 renders fine in Blender, but in the browser fade them out past ~40 m from the camera.
- The cup kit piece (K12) needs a hole in the green mesh at the cup (or a stencil); the turf ring around it should use the green colour of the hole.
