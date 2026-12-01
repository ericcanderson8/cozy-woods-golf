# Writes ../board.html from ../stats.json. Run: python3 make_board.py   (then: node shoot-board.mjs for board.png)
import json, os
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.normpath(os.path.join(HERE, '..'))
S = json.load(open(os.path.join(ROOT, 'stats.json')))
KINDS = [('round', 'Broadleaf'), ('autumn', 'Autumn birch'), ('pine', 'Pine')]

def avg(o): return sum(S[o][k]['tris'] for k, _ in KINDS) / 3

ROWS = [
    ('0', 'Current kit', 'trees-current.png', None,
     'The trees in the game look-dev today: 3 to 5 jittered icosphere blobs on a 5- or 6-sided trunk. Baseline for comparison.'),
    ('1', 'Option 1 · Richer stylized', 'trees-1-stylized.png', 'closeup-1.png',
     'Sapling branching with a visible trunk and main limbs; leaves are 30 to 34 faceted clumps placed where Sapling grew its leaves. Flat shaded, style-guide colours.'),
    ('4', 'Option 4 · Stylized painterly', 'trees-4-painterly.png', 'closeup-4.png',
     'Added after review: between 1 and 2. Sapling trunk and limbs with a 256 px painted bark (vertical strokes, no normal map). Foliage is smooth-shaded soft pads: rounded clumps on the broadleaf and birch, two drooping tier pads per branch on the pine. Colour is vertex-painted from a dark core to light tips, darker inside the canopy. Opaque, 2 materials.'),
    ('2', 'Option 2 · Semi-realistic', 'trees-2-semi.png', 'closeup-2.png',
     'Full Sapling branching, alpha-clipped leaf-sprig cards (generated leaf texture, tinted per card), generated bark texture. Palette-based natural colours.'),
    ('3', 'Option 3 · Realistic <span class="out">ruled out by owner</span>', 'trees-3-realistic.png', 'closeup-3.png',
     '<b>Ruled out by the owner.</b> Kept here for reference. Dense Sapling branching, many small serrated leaf cards, 1k bark textures with normal maps, wider colour variation per card.'),
]

COST = {
    '0': ('~18k', 'Trivial. Instanced: one draw per kind and material (about 10).', 'No'),
    '1': ('~80k', 'Cheap, but about 3x the style guide budget of 450 tris (fewer or simpler clumps would get it closer). Opaque, no textures; one InstancedMesh per kind and material (about 10 draws). Could go to 1 material with vertex colours.', 'No LOD needed; a 300-tri LOD past ~80 m would be nice to have'),
    '4': ('~260k', 'Light. Opaque, no alpha; one 256 px bark texture plus one vertex-colour material. About 6 draws with one InstancedMesh per kind and material. Pine at 6.7k is a little over the 6k target.', 'Not needed for ~60 trees; one simple LOD (~800 tris, fewer pads) would help for the few hundred in hole 1\'s view'),
    '2': ('~1.4M', 'Heavy for a browser: alpha-tested cards mean overdraw, and shadows draw it all again. OK on a desktop GPU, hard on laptops and phones.', 'Yes: 2 to 3 LODs (~25k / 5k / 1k) plus impostor cards past ~60 m'),
    '3': ('~11M', 'Not shippable in a browser as is: around 11M tris plus lots of alpha overdraw, and the .glb is ~14 MB per tree.', 'Must have: aggressive LODs and octahedral impostors for almost everything but the nearest few trees'),
}

def numbers_table():
    h = ['<table><thead><tr><th>Option</th><th>Broadleaf</th><th>Autumn birch</th><th>Pine</th><th>Draw materials per tree</th><th>Leaves need alpha?</th><th>~60 trees on screen</th><th>Cost</th><th>LOD / impostors?</th><th>Export</th></tr></thead><tbody>']
    for o, name, *_ in ROWS:
        mats = sorted({S[o][k]['materials'] for k, _ in KINDS})
        alpha = 'yes (alpha clip, MASK in glTF)' if S[o]['round']['alpha'] else 'no'
        glb = S[o]['round'].get('glb')
        kb = S[o]['round'].get('glb_kb')
        tris_60, cost, lod = COST[o]
        h.append(f'<tr><td><b>{name}</b></td>' + ''.join(f'<td>{S[o][k]["tris"]:,}</td>' for k, _ in KINDS) +
                 f'<td>{"–".join(map(str, mats)) if len(mats) > 1 else mats[0]}</td><td>{alpha}</td><td>{tris_60} tris</td><td>{cost}</td><td>{lod}</td>'
                 f'<td>{f"<a href=exports/{glb}>{glb}</a> ({kb:,} KB)" if glb else "kit/tree_round.glb"}</td></tr>')
    h.append('</tbody></table>')
    return '\n'.join(h)

def row(o, name, course, close, text):
    figs = f'<figure><img src="renders/{course}"><figcaption>Hole 1, tee view. Same scene, camera, light and tree placement as <code>renders/hole1-tee.png</code>.</figcaption></figure>'
    if close:
        figs += f'<figure><img src="renders/{close}"><figcaption>Close-up: broadleaf, autumn birch and pine next to the Rambler (G1.glb) for scale.</figcaption></figure>'
    else:
        figs += '<figure><img src="../kit/kit-sheet.png"><figcaption>Current kit contact sheet (K1 broadleaf, K2 pine, K3 golden birch on the top row).</figcaption></figure>'
    tr = ' · '.join(f'{lbl} {S[o][k]["tris"]:,}' for k, lbl in KINDS)
    return f'<section class="opt{" ruled" if o == "3" else ""}"><div class="label"><h2>{name}</h2><p>{text}</p><p class="n">Tris per tree: {tr}</p></div><div class="pair">{figs}</div></section>'

html = f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tree look-dev</title>
<style>
:root {{ --bg:#15140f; --panel:#1f1d17; --text:#efe8da; --dim:#a79f8f; --accent:#e4a23c; }}
* {{ box-sizing:border-box }}
body {{ margin:0; background:var(--bg); color:var(--text); font:15px/1.45 "Avenir Next", Avenir, "Helvetica Neue", sans-serif; }}
header, section, .table {{ max-width:1900px; margin:0 auto; padding:0 32px }}
header {{ padding-top:28px }}
h1 {{ margin:0 0 4px; font-size:32px }} h1 span {{ color:var(--accent) }}
header p {{ color:var(--dim); margin:4px 0; max-width:1200px }}
section.opt.ruled {{ opacity:.55 }} .out {{ display:inline-block; font-size:12px; font-weight:600; color:#15140f; background:#d9826a; border-radius:4px; padding:1px 7px; margin-left:6px; vertical-align:middle }}
section.opt {{ display:grid; grid-template-columns:270px 1fr; gap:20px; padding-top:22px; padding-bottom:4px; border-bottom:1px solid #3a362c }}
.label h2 {{ margin:0 0 8px; font-size:21px; color:var(--accent) }} .label p {{ margin:0 0 8px; color:var(--dim) }} .label .n {{ color:var(--text); font-size:13px }}
.pair {{ display:grid; grid-template-columns:1fr 1fr; gap:14px }}
figure {{ margin:0 0 18px; background:var(--panel); border-radius:8px; overflow:hidden }}
figure img {{ display:block; width:100%; height:auto }}
figcaption {{ padding:6px 10px 8px; color:var(--dim); font-size:13px }}
figure.empty {{ display:flex; align-items:center; justify-content:center; color:var(--dim); min-height:200px }}
.table {{ padding-top:20px; padding-bottom:30px }}
table {{ border-collapse:collapse; width:100%; font-size:14px }}
th, td {{ text-align:left; vertical-align:top; padding:7px 9px; border-bottom:1px solid #3a362c }}
th {{ color:var(--dim); font-weight:500 }}
td b {{ color:var(--accent) }}
a {{ color:var(--accent) }} code {{ font-size:12px }}
.note {{ color:var(--dim); font-size:13px }}
@media (max-width:900px) {{ section.opt {{ grid-template-columns:1fr }} .pair {{ grid-template-columns:1fr }} header, section, .table {{ padding-left:16px; padding-right:16px }} .table {{ overflow-x:auto }} }}
</style></head><body>
<header>
<h1>Tree look-dev <span>· four Sapling Tree Gen options</span></h1>
<p>Design exploration only, nothing in the game changed. In the close-ups the Rambler's magenta player-colour placeholder is tinted to #3C78D8 for the render only. Every tree on this page (except the current kit) was grown with Blender's <b>Sapling Tree Gen</b> add-on (extensions.blender.org, <code>sapling_tree_gen</code>), then turned into a single mesh at the style guide's heights (broadleaf 6.0 m, birch 6.4 m, pine 6.6 m). Leaf and bark textures are generated by <code>scripts/textures.py</code>. Rebuild everything with <code>scripts/render_all.sh</code>.</p>
</header>
{''.join(row(*r) for r in ROWS)}
<div class="table">
<h2 style="font-size:21px">Game numbers</h2>
{numbers_table()}
<p class="note">"~60 trees on screen" = average tris of the three kinds × 60. Hole 1's tee view actually has a few hundred trees in frame (most of them small in the distance), which is why options 2 and 3 would need LODs or impostors. Draw materials: each material is one draw call per tree, or one per kind and material when instanced with InstancedMesh. Leaf-card textures are 512 px (option 2) and 1024 px (option 3); option 3 bark adds 1024 px normal maps.</p>
</div>
</body></html>'''
open(os.path.join(ROOT, 'board.html'), 'w').write(html)
print('wrote board.html')
