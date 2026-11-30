# Writes golfers/board.html from the renders + renders/stats.json. Plain Python (no Blender needed).
# Run: python3 make_board.py
import json, os
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.normpath(os.path.join(HERE, '..'))
ST = json.load(open(os.path.join(ROOT, 'renders', 'stats.json')))
PLAYER = [('blue', '#3D80DA'), ('orange', '#EE8A2E'), ('purple', '#9160CC'), ('yellow', '#F1C63A'),
          ('teal', '#20AE9D'), ('pink', '#EC70A8'), ('cream', '#F1ECE2'), ('red', '#D8463B')]
C = {
 'G1': dict(name='The Rambler', glb='G1-the-rambler.glb', cols='blue, orange, purple',
   pitch='Chunky, cozy outdoors golfer: flat cap, knitted V-neck vest over a rolled-sleeve shirt, tweed plus-fours, argyle socks and two-tone brogues, ginger beard. A persimmon-wood driver.',
   colour='The knitted vest and the flat cap are the player colour (cap a shade darker), so it reads from the front, the back and from above.',
   ask='Keep the beard? (could be clean-shaven or vary per player). Argyle socks: moss/cream as shown, or player colour too?'),
 'G2': dict(name='Puddle', glb='G2-puddle.glb', cols='orange, teal, pink',
   pitch='Round toy-like bean: no neck, the face sits on the body, stubby arms and legs, cream mittens, chunky sneakers and a knitted bobble beanie. Shorter and wider, very readable as a blob of colour from far away.',
   colour='The whole body is the player colour (lighter belly, darker legs and pom-pom). Strongest colour read of the four.',
   ask='Beanie cream for everyone (as shown) or in a second colour? Face: big eyes (as shown) or simpler dots?'),
 'G3': dict(name='The Pro', glb='G3-the-pro.glb', cols='purple, blue, yellow',
   pitch='Slimmer, classic golfer proportions (tallest, about the greybox height): polo with a white collar, belt, stone chinos, white golf shoes, a visor with a ponytail out the back and a white glove on the lead hand.',
   colour='Polo shirt, visor brim and a stripe on each shoe are the player colour.',
   ask='One character for everyone (as shown) or a few heads/hair styles to pick from? Polo colour alone is a smaller area of colour than G1/G2 from behind.'),
 'G4': dict(name='Brock', glb='G4-brock.glb', cols='teal, orange, blue',
   pitch='Woodland badger golfer: stout grey body with a lighter belly, striped face and long snout, round ears, padded paws with claws, a stubby tail, a chunky striped scarf and a tam o\' shanter with a pom-pom. Belongs in Cozy Woods.',
   colour='Tam o\' shanter and the striped scarf (wrap + two tails, one flying out behind) are the player colour.',
   ask='Badger for everyone, or a cast of woodland animals (fox, hedgehog, rabbit) in the same build? Scarf + tam is a smaller colour area: could add a knitted jumper in player colour.'),
}
SHOTS = [('a', 'turnaround', 'Turnaround: front, side, back, three-quarter. Ruler in metres, dashed line at the greybox golfer\'s 1.75 m, orange line at this concept\'s height, 0.1 m ball at the left.'),
         ('b', 'poses', 'Pose sheet (face-on, target to the right), driver: standing, address (club behind the ball), top of backswing, impact (club face on the ball). Posed by rotating the limb objects, no rig. Every pose is auto-checked (scripts/measure.py): arm, hand and club points are tested against the torso, pelvis and head and the pose is nudged until they stay outside.'),
         ('c', 'colours', 'Three player colours. Putter (left two) and driver (right).'),
         ('d', 'ingame-tee', 'In game, hole 1 tee, from the game\'s own address camera (3.6 m behind the ball, 1.9 m up, 0.75 m right, 50° FOV). Two other players waiting.'),
         ('e', 'ingame-green', 'In game, putting on the hole 1 green, same address camera. A second player waits by the flag.'),
         ('f', 'ingame-follow', 'In game, walking camera: 5.4 m behind, looking at 2.05 m above the feet (golfer-camera.js follow mode). How small the golfer really is in play.')]

def fig(src, num, cap, wide=True):
    return f'<figure class="{"wide" if wide else ""}"><a href="{src}"><img src="{src}" loading="lazy"></a><figcaption><b>{num}</b>{cap}</figcaption></figure>'

secs = []
for gid, c in C.items():
    st = ST.get(gid, {})
    meta = (f'<p class="meta"><span><b>{st.get("height", 0):.2f} m</b> tall</span><span><b>{st.get("tris_driver", "?")}</b> tris with driver '
            f'({st.get("tris_putter", "?")} with putter, body {st.get("tris_body", "?")})</span><span>glb: <a href="glb/{c["glb"]}">glb/{c["glb"]}</a></span>'
            f'<span>ball {st.get("ball_d_driver", 0):.2f} m from the feet line (driver), {st.get("ball_d_putter", 0):.2f} m (putter)</span></p>')
    body = f'<p>{c["pitch"]}</p><p><b class="k">Player colour:</b> {c["colour"]}</p><p><b class="k">Your call:</b> {c["ask"]}</p>'
    figs = ''.join(fig(f'renders/{gid}-{k}-{f}.png', f'{gid}-{k}', cap) for k, f, cap in SHOTS)
    secs.append(f'<section id="{gid}"><h2>{gid} · {c["name"]}</h2>{meta}{body}<div class="grid">{figs}</div></section>')

sw = ''.join(f'<div class="sw"><i style="background:{h}"></i><b>P{i + 1} {n}</b><span>{h}</span></div>' for i, (n, h) in enumerate(PLAYER))
html = f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Golfer concepts</title>
<style>
:root {{ --bg:#15140f; --panel:#1f1d17; --text:#efe8da; --dim:#a79f8f; --accent:#e4a23c; }}
* {{ box-sizing:border-box }}
body {{ margin:0; background:var(--bg); color:var(--text); font:16px/1.5 "Avenir Next", Avenir, "Helvetica Neue", sans-serif; }}
header {{ padding:36px 40px 10px; max-width:1720px; margin:0 auto }}
h1 {{ margin:0 0 6px; font-size:34px; letter-spacing:.5px }} h1 span {{ color:var(--accent) }}
header p, section > p {{ color:var(--dim); margin:4px 0; max-width:1100px }}
section {{ max-width:1720px; margin:0 auto; padding:18px 40px 26px }}
h2 {{ font-size:24px; margin:26px 0 8px; border-bottom:1px solid #3a362c; padding-bottom:8px }}
.grid {{ display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); gap:22px; margin-top:14px }}
figure {{ margin:0; background:var(--panel); border-radius:10px; overflow:hidden }}
figure.wide {{ grid-column:1 / -1 }}
figure img {{ display:block; width:100%; height:auto }}
figcaption {{ padding:10px 14px 12px; color:var(--dim) }} figcaption b {{ color:var(--accent); font-size:18px; margin-right:10px }}
.meta {{ display:flex; flex-wrap:wrap; gap:8px 26px; color:var(--text) !important }} .meta b {{ color:var(--accent) }}
b.k {{ color:var(--text) }}
.swatches {{ display:grid; grid-template-columns:repeat(auto-fill, minmax(150px,1fr)); gap:10px; max-width:1100px }}
.sw {{ background:var(--panel); border-radius:8px; padding:8px; display:grid; grid-template-columns:38px 1fr; column-gap:10px; align-items:center }}
.sw i {{ grid-row:span 2; width:38px; height:38px; border-radius:6px; display:block }} .sw b {{ font-weight:500; font-size:14px }} .sw span {{ font-size:12px; color:var(--dim); font-family:Menlo, monospace }}
table {{ border-collapse:collapse; color:var(--dim); margin-top:8px }} td, th {{ padding:6px 14px; border-bottom:1px solid #3a362c; text-align:left }} th {{ color:var(--text) }}
a {{ color:var(--accent) }}
nav a {{ margin-right:18px }}
@media (max-width:900px) {{ .grid {{ grid-template-columns:1fr }} section, header {{ padding-left:16px; padding-right:16px }} }}
</style></head><body>
<header>
  <h1>Golfer <span>concepts</span></h1>
  <p>Four directions for the player character, made to sit in the approved Cozy Woods look. Pick one (or mix parts) and critique by number, e.g. "G2 but with G4's scarf, G3-b arms too thin".
  Click any image for full size. Everything regenerates from <code>scripts/</code> (<code>sh scripts/run_all.sh</code>).</p>
  <nav><a href="#L">Lineup</a><a href="#G1">G1 The Rambler</a><a href="#G2">G2 Puddle</a><a href="#G3">G3 The Pro</a><a href="#G4">G4 Brock</a><a href="#P">Player colours</a></nav>
</header>
<section id="L"><h2>L · All four</h2>
<div class="grid">{fig('renders/L1-lineup.png', 'L1', 'Side by side, standing, each in a different player colour. Dashed line = the greybox golfer (1.75 m).')}</div>
<table><tr><th></th><th>Height</th><th>Tris (with driver)</th><th>Player colour on</th></tr>
{''.join(f'<tr><td><b style="color:var(--accent)">{g}</b> {c["name"]}</td><td>{ST.get(g, {}).get("height", 0):.2f} m</td><td>{ST.get(g, {}).get("tris_driver", "?")}</td><td>{c["colour"].split(" are ")[0].split(" is ")[0]}</td></tr>' for g, c in C.items())}
</table>
</section>
{''.join(secs)}
<section id="P"><h2>P · Proposed player colours</h2>
<p>Eight colours that stay apart from each other and from the course greens. Red is last on purpose: the style guide keeps red for the flag, so only use it when 8 players are in.</p>
<div class="swatches">{sw}</div>
<p style="margin-top:14px">All concepts: low-poly flat-shaded parts, one object per body part with its origin at the joint (pelvis, torso, head, upper arm, forearm, hand, thigh, shin, foot ×2) plus the club, so they can be rigged or animated by rotating parts. Facing +Z in the glb (like the greybox), 1 unit = 1 m, origin between the feet.
Clubs: persimmon-wood driver and a mallet putter; club origin is the heel of the sole.</p>
</section>
</body></html>'''
open(os.path.join(ROOT, 'board.html'), 'w').write(html)
print('wrote', os.path.join(ROOT, 'board.html'))
