# The four golfer concepts. Each build_Gn(player_hex) returns a character dict for glib.solve/place:
#   skel  joint heights and limb lengths (metres)      parts  one mesh per body part (origin at its joint)
#   golf  stance/ball set-up per club                  clubs  driver + putter (glib.make_club)
# Part conventions: limbs hang along -Z from their joint; torso/pelvis origin = hip centre, torso rises +Z;
# head origin = base of the neck; feet origin = ankle, sole at z = -ankle_h, toes toward -Y.
import math
from mathutils import Vector, Matrix
import glib as L
from glib import MB, TRS, hmat, shade

INK = '#2B2420'      # eyes/brows: darkest colour allowed (style guide: no pure black)

def limb(mb, m, length, r_top, r_bot, segs=7, ry=None, extra=None, matfn=None, cap_joint=None):
    """Tapered limb from the joint (z=0) down to -length. extra: list of (z, r) rings in between."""
    rings = [(-length, r_bot, (ry or 1) * r_bot)]
    for z, r in sorted(extra or []): rings.append((z, r, (ry or 1) * r))
    rings.append((0.0, r_top, (ry or 1) * r_top))
    mb.loft(m, rings, segs=segs, matfn=matfn)
    if cap_joint: mb.ico(cap_joint[0], cap_joint[1], subdiv=1)

def shoe(mb, m, ankle_h, length, width, back=0.06, sole=None, height=None, toe_m=None, round_toe=True):
    """Shoe lofted heel -> toe. Rx(90) turns the loft's +Z into -Y (forward)."""
    h = height or ankle_h + 0.01
    prof = [(-back, 0.85, 0.85), (0.0, 1.0, 1.0), (length * 0.45, 1.0, 0.95), (length * 0.78, 0.92, 0.72), (length - back, 0.62, 0.45)]
    rings = []
    for (y, wf, hf) in prof:
        hh = h * hf / 2
        rings.append((y, width / 2 * wf / 0.87, hh, 0, -ankle_h + hh * 0.87))
    def mf(c, r, i):
        if sole and c.y < -ankle_h + 0.018 and r >= 0: return sole
        if toe_m and c.z > length * 0.62: return toe_m
        return None
    mb.loft(m, rings, segs=6, mtx=TRS(rot=(90, 0, 0)), matfn=mf, phase=0.0)

def mirror_parts(fn):
    return {f'{k}_{s}': fn(k, s) for k in ('upperarm', 'forearm', 'hand', 'thigh', 'shin', 'foot') for s in ('L', 'R')}

# ═════════════════════ G1 · The Rambler ═════════════════════
def build_G1(pc):
    skin, skin_dk = '#E8B28C', '#DC9670'
    ginger, tweed, tweed_dk = '#A65B2C', '#8A6B49', '#6E5338'
    shirt, sock_a, sock_b = '#EFE4CC', '#6F8A3E', '#E8D9B8'
    vest, vest_dk, cap = pc, shade(pc, 0.78), shade(pc, 0.86)
    K = dict(ankle_h=0.085, shin=0.40, thigh=0.38, hip_w=0.11, sh_z=0.42, sw=0.2, neck_z=0.49,
             upper=0.27, fore=0.25, hand=0.09, hand_gap=0.075, foot_len=0.27)
    K['hip_z'] = K['ankle_h'] + K['shin'] + K['thigh']
    P = {}
    # pelvis: tweed seat of the plus-fours
    mb = MB('G1_pelvis'); mb.ico(hmat(tweed), 1.0, TRS((0, 0.0, 0.0), scale=(0.16, 0.12, 0.08)), subdiv=2); P['pelvis'] = mb.finish()
    # torso: barrel chest in a knitted V-neck vest, cream shirt at the neck
    mb = MB('G1_torso')
    def vest_mf(c, r, i):
        if c.z < 0.02: return hmat(tweed)
        if c.z < 0.075: return hmat(vest_dk, rough=0.95)
        if c.y < -0.06 and c.z > 0.33 and abs(c.x) < (c.z - 0.33) * 0.75 + 0.01: return hmat(shirt)
        return None
    mb.loft(hmat(vest, rough=0.95), [(-0.07, 0.15, 0.12), (0.02, 0.17, 0.135), (0.075, 0.18, 0.145, 0, -0.01), (0.15, 0.19, 0.155, 0, -0.018),
                                     (0.27, 0.195, 0.148, 0, -0.01), (0.37, 0.185, 0.13), (0.45, 0.15, 0.11), (0.5, 0.075, 0.07)], segs=10, matfn=vest_mf)
    mb.loft(hmat(skin), [(0.44, 0.058, 0.055), (0.56, 0.055, 0.052)], segs=7)                       # neck
    for sx in (1, -1):                                                                          # shirt collar points
        mb.box(hmat(shirt), (0.06, 0.012, 0.05), TRS((sx * 0.04, -0.075, 0.475), (-30, 0, sx * -35)))
    for k in range(3):                                                                          # vest buttons
        mb.ico(hmat(vest_dk), 0.011, TRS((0, -0.158 + k * 0.004, 0.13 + k * 0.065)))
    P['torso'] = mb.finish()
    # head: big nose, ginger beard, flat cap
    mb = MB('G1_head')
    mb.ico(hmat(skin), 1.0, TRS((0, 0, 0.15), scale=(0.112, 0.118, 0.13)), subdiv=2)
    mb.ico(hmat(skin_dk), 0.034, TRS((0, -0.122, 0.135), scale=(1, 1, 1.1)), subdiv=1)
    mb.ico(hmat(ginger, rough=1), 1.0, TRS((0, -0.055, 0.085), scale=(0.112, 0.08, 0.09)), subdiv=1, jitter=0.08, seed=3)
    mb.ico(hmat(ginger, rough=1), 1.0, TRS((0, -0.11, 0.105), scale=(0.062, 0.026, 0.022)), subdiv=1)
    for sx in (1, -1):
        mb.ico(hmat(INK, rough=0.4), 0.016, TRS((sx * 0.042, -0.106, 0.17)), subdiv=1)
        mb.box(hmat(ginger), (0.042, 0.014, 0.014), TRS((sx * 0.044, -0.108, 0.198), (0, 0, sx * -8)))
        mb.ico(hmat(skin), 1.0, TRS((sx * 0.113, 0.005, 0.15), scale=(0.018, 0.03, 0.038)), subdiv=1)
        mb.ico(hmat(ginger, rough=1), 1.0, TRS((sx * 0.095, 0.02, 0.17), scale=(0.03, 0.06, 0.05)), subdiv=1)   # side hair
    # flat cap: rounded crown sloping to the front + a short brim
    mb.loft(hmat(cap, rough=0.95), [(0.0, 0.122, 0.128, 0, 0.01), (0.035, 0.128, 0.14, 0, -0.01), (0.07, 0.112, 0.13, 0, -0.03), (0.085, 0.06, 0.07, 0, -0.035)],
            segs=10, mtx=TRS((0, 0, 0.205), (-6, 0, 0)))
    mb.loft(hmat(shade(cap, 0.85), rough=0.95), [(0.0, 0.1, 0.06), (0.016, 0.098, 0.058)], segs=8, mtx=TRS((0, -0.125, 0.215), (-14, 0, 0)), phase=0)
    mb.ico(hmat(shade(cap, 0.85)), 0.016, TRS((0, -0.035, 0.29)))
    P['head'] = mb.finish()
    def part(k, s):
        sx = 1 if s == 'L' else -1
        mb = MB(f'G1_{k}_{s}')
        if k == 'upperarm':
            limb(mb, hmat(shirt), K['upper'], 0.066, 0.058, extra=[(-0.2, 0.062)])
            mb.ico(hmat(shirt), 0.064, subdiv=1)
            mb.loft(hmat(shade(shirt, 0.92)), [(-K['upper'] - 0.01, 0.066, 0.066), (-K['upper'] + 0.04, 0.068, 0.068)], segs=7)   # rolled sleeve
        elif k == 'forearm':
            limb(mb, hmat(skin), K['fore'], 0.05, 0.04, cap_joint=(hmat(skin), 0.05))
        elif k == 'hand':
            mb.ico(hmat(skin), 1.0, TRS((0, 0, -0.05), scale=(0.042, 0.036, 0.058)), subdiv=1)
            mb.ico(hmat(skin), 1.0, TRS((sx * 0.03, -0.02, -0.035), scale=(0.016, 0.016, 0.03)), subdiv=1)
        elif k == 'thigh':   # baggy plus-fours
            limb(mb, hmat(tweed), K['thigh'], 0.1, 0.095, extra=[(-0.22, 0.11)], segs=8)
        elif k == 'shin':    # blousy cuff over the knee, then argyle socks
            def argyle(c, r, i): return hmat(sock_a if (r + i) % 2 == 0 else sock_b, rough=0.95)
            mb.loft(hmat(sock_b), [(-K['shin'] - 0.01, 0.05, 0.05), (-0.3, 0.06, 0.06), (-0.2, 0.066, 0.066), (-0.1, 0.062, 0.062)], segs=8, matfn=argyle)
            mb.loft(hmat(tweed), [(-0.15, 0.07, 0.07), (-0.1, 0.105, 0.1), (-0.02, 0.11, 0.105), (0.04, 0.095, 0.095)], segs=8)
            mb.loft(hmat(sock_a), [(-0.16, 0.068, 0.068), (-0.14, 0.07, 0.07)], segs=8)
        else:                # brown-and-cream brogues
            shoe(mb, hmat('#7A4A28', rough=0.55), K['ankle_h'], 0.3, 0.115, back=0.07, sole=hmat('#3E2A1E'), toe_m=hmat('#EADCC0', rough=0.6), height=0.1)
        return mb.finish()
    P.update(mirror_parts(part))
    golf = {'driver': dict(stance=2.3, ball_d=0.62, ball_x=0.07, knee=0.13, arm=0.92, side=-7, tilt=32, turn=-85, top_arc=140, hinge=125),
            'putter': dict(stance=1.6, ball_d=0.42, ball_x=0.02, knee=0.08, arm=0.84, side=-2, tilt=36)}
    clubs = {'driver': L.make_club('driver', 1.06, 53, grip_hex='#5A3A26', name='G1_driver'),
             'putter': L.make_club('putter', 0.86, 70, grip_hex='#5A3A26', name='G1_putter')}
    return dict(id='G1', name='The Rambler', skel=K, parts=P, golf=golf, clubs=clubs)

# ═════════════════════ G2 · Puddle (toy bean) ═════════════════════
def build_G2(pc):
    body, body_dk, belly = pc, shade(pc, 0.8), shade(pc, 1.45)
    knit, knit_dk, mitt = '#F3E6CB', '#E2CFAA', '#FFF4E2'
    K = dict(ankle_h=0.07, shin=0.12, thigh=0.13, hip_w=0.1, sh_z=0.46, sw=0.232, sh_y=0.05, arm_out=0.03, neck_z=0.6,
             upper=0.2, fore=0.19, hand=0.09, hand_gap=0.085, foot_len=0.24, stand_tilt=0, club_k=0.8)
    K['hip_z'] = K['ankle_h'] + K['shin'] + K['thigh']
    P = {'pelvis': None, 'head': None}
    mb = MB('G2_body')
    rings = [(-0.06, 0.141, 0.15, 0, 0), (0, 0.189, 0.2, 0, 0.005), (0.1, 0.224, 0.235, 0, 0.012), (0.26, 0.236, 0.248, 0, 0.015),
             (0.42, 0.262, 0.242, 0, 0.008), (0.56, 0.245, 0.228, 0, -0.004), (0.68, 0.215, 0.2, 0, -0.012), (0.77, 0.17, 0.16, 0, -0.016), (0.83, 0.1, 0.095, 0, -0.016)]
    def body_mf(c, r, i):
        if c.y < -0.14 and 0.04 < c.z < 0.4 and abs(c.x) < 0.16: return hmat(belly, rough=0.7)
        return None
    mb.loft(hmat(body, rough=0.6, spec=0.45), rings, segs=12, matfn=body_mf)
    def surf_y(z):  # front surface of the bean at height z (for the face)
        for a, b in zip(rings, rings[1:]):
            if a[0] <= z <= b[0]:
                t = (z - a[0]) / (b[0] - a[0]); return -(a[2] + (b[2] - a[2]) * t) + (a[4] + (b[4] - a[4]) * t)
        return -0.2
    for sx in (1, -1):
        zf = 0.57; y = surf_y(zf) * math.cos(0.32) + 0.004
        mb.ico(hmat('#FFF6E8', rough=0.3, spec=0.5), 1.0, TRS((sx * 0.075, y, zf), (0, 0, sx * -18), (0.045, 0.03, 0.06)), subdiv=2)
        mb.ico(hmat(INK, rough=0.25, spec=0.6), 1.0, TRS((sx * 0.072, y - 0.022, zf - 0.008), (0, 0, sx * -18), (0.026, 0.018, 0.038)), subdiv=1)
        mb.ico(hmat('#FFF6E8'), 0.009, TRS((sx * 0.065, y - 0.038, zf + 0.012)))
        mb.ico(hmat('#F49A9A', rough=0.9), 1.0, TRS((sx * 0.125, surf_y(0.49) * 0.86 + 0.01, 0.49), (0, 0, sx * -32), (0.035, 0.01, 0.022)), subdiv=1)
    mb.box(hmat(shade(pc, 0.45)), (0.05, 0.02, 0.012), TRS((0, surf_y(0.47) - 0.002, 0.47), (12, 0, 0)), taper=0.7)
    # knitted bobble beanie
    def rib(c, r, i): return hmat(knit_dk, rough=1) if r == 0 else None
    mb.loft(hmat(knit, rough=1), [(0.67, 0.198, 0.206, 0, -0.01), (0.72, 0.2, 0.208, 0, -0.012), (0.79, 0.178, 0.188, 0, -0.012), (0.85, 0.135, 0.142, 0, -0.01), (0.89, 0.07, 0.068, 0, -0.008)], segs=12, matfn=rib)
    mb.ico(hmat(shade(pc, 0.85), rough=1), 0.07, TRS((0, -0.008, 0.93)), subdiv=2, jitter=0.1)
    P['torso'] = mb.finish()
    def part(k, s):
        sx = 1 if s == 'L' else -1
        mb = MB(f'G2_{k}_{s}')
        if k == 'upperarm':
            limb(mb, hmat(body, rough=0.6, spec=0.45), K['upper'], 0.064, 0.056, segs=7)
            mb.ico(hmat(body, rough=0.6, spec=0.45), 0.066, subdiv=1)
        elif k == 'forearm':
            limb(mb, hmat(body, rough=0.6, spec=0.45), K['fore'], 0.052, 0.05, segs=7, cap_joint=(hmat(body, rough=0.6, spec=0.45), 0.053))
        elif k == 'hand':   # round mitten
            mb.ico(hmat(mitt, rough=0.8), 1.0, TRS((0, 0, -0.045), scale=(0.058, 0.05, 0.062)), subdiv=2)
            mb.ico(hmat(mitt, rough=0.8), 1.0, TRS((sx * 0.045, -0.02, -0.03), scale=(0.022, 0.022, 0.03)), subdiv=1)
        elif k == 'thigh':
            limb(mb, hmat(body_dk, rough=0.6), K['thigh'], 0.07, 0.065, segs=7)
        elif k == 'shin':
            limb(mb, hmat(body_dk, rough=0.6), K['shin'], 0.065, 0.06, segs=7, cap_joint=(hmat(body_dk, rough=0.6), 0.066))
        else:               # chunky sneakers
            shoe(mb, hmat('#FFF6E8', rough=0.6), K['ankle_h'], 0.27, 0.15, back=0.07, sole=hmat(body_dk), toe_m=hmat(shade(pc, 1.3)), height=0.12)
        return mb.finish()
    P.update(mirror_parts(part))
    golf = {'driver': dict(stance=1.7, ball_d=0.5, ball_x=0.05, knee=0.18, arm=0.95, side=-4, tilt=22, turn=-75, top_arc=135, hinge=120),
            'putter': dict(stance=1.6, ball_d=0.38, ball_x=0.02, knee=0.1, arm=0.9, side=-2, tilt=22)}
    clubs = {'driver': L.make_club('driver', 0.74, 47, grip_hex='#5A3A26', scale=1.15, name='G2_driver'),
             'putter': L.make_club('putter', 0.6, 62, grip_hex='#5A3A26', scale=1.15, name='G2_putter')}
    return dict(id='G2', name='Puddle', skel=K, parts=P, golf=golf, clubs=clubs)

# ═════════════════════ G3 · The Pro ═════════════════════
def build_G3(pc):
    skin, skin_dk, hair = '#C98D66', '#B87A55', '#4A2F1F'
    pants, belt, white = '#D8C8A2', '#5A3A26', '#F2EDE3'
    K = dict(ankle_h=0.075, shin=0.46, thigh=0.45, hip_w=0.085, sh_z=0.465, sw=0.175, neck_z=0.52,
             upper=0.29, fore=0.26, hand=0.085, hand_gap=0.068, foot_len=0.25)
    K['hip_z'] = K['ankle_h'] + K['shin'] + K['thigh']
    P = {}
    mb = MB('G3_pelvis'); mb.ico(hmat(pants), 1.0, TRS((0, 0.01, -0.0), scale=(0.13, 0.095, 0.08)), subdiv=2); P['pelvis'] = mb.finish()
    mb = MB('G3_torso')
    def polo_mf(c, r, i):
        if c.z < -0.01: return hmat(pants)
        if c.z < 0.03: return hmat(belt, rough=0.5)
        return None
    mb.loft(hmat(pc, rough=0.85), [(-0.08, 0.13, 0.1), (-0.01, 0.128, 0.097), (0.03, 0.122, 0.092), (0.1, 0.118, 0.088), (0.22, 0.135, 0.098, 0, -0.004),
                                   (0.33, 0.15, 0.106, 0, -0.008), (0.42, 0.155, 0.1), (0.48, 0.125, 0.085), (0.52, 0.06, 0.055)], segs=10, matfn=polo_mf)
    mb.box(hmat('#C9B27A', rough=0.3, metal=0.6), (0.03, 0.01, 0.026), TRS((0, -0.097, 0.01)))   # belt buckle
    mb.loft(hmat(skin), [(0.46, 0.045, 0.043), (0.6, 0.043, 0.041)], segs=7)
    mb.loft(hmat(white), [(0.47, 0.066, 0.062), (0.52, 0.06, 0.056), (0.535, 0.055, 0.051)], segs=8)       # collar
    for sx in (1, -1):
        mb.box(hmat(white), (0.05, 0.01, 0.04), TRS((sx * 0.032, -0.062, 0.488), (-32, 0, sx * -30)))
    mb.box(hmat(shade(pc, 0.85)), (0.024, 0.008, 0.09), TRS((0, -0.103, 0.445), (-12, 0, 0)))              # placket
    P['torso'] = mb.finish()
    mb = MB('G3_head')
    mb.ico(hmat(skin), 1.0, TRS((0, 0, 0.14), scale=(0.094, 0.104, 0.118)), subdiv=2)
    mb.ico(hmat(skin_dk), 1.0, TRS((0, -0.103, 0.128), scale=(0.018, 0.02, 0.026)), subdiv=1)
    mb.box(hmat('#A0524A', rough=0.6), (0.032, 0.012, 0.01), TRS((0, -0.094, 0.088)))
    for sx in (1, -1):
        mb.ico(hmat(INK, rough=0.4), 1.0, TRS((sx * 0.036, -0.094, 0.152), scale=(0.013, 0.01, 0.017)), subdiv=1)
        mb.box(hmat(hair), (0.034, 0.01, 0.009), TRS((sx * 0.037, -0.099, 0.178), (0, 0, sx * -6)))
        mb.ico(hmat(skin), 1.0, TRS((sx * 0.094, 0.0, 0.14), scale=(0.014, 0.024, 0.03)), subdiv=1)
    mb.ico(hmat(hair, rough=0.7), 1.0, TRS((0, 0.014, 0.165), scale=(0.1, 0.106, 0.112)), subdiv=2, jitter=0.03, seed=5)
    # ponytail out of the back of the visor
    for k, (y, z, r) in enumerate([(0.105, 0.2, 0.04), (0.14, 0.15, 0.045), (0.16, 0.09, 0.04), (0.165, 0.035, 0.028)]):
        mb.ico(hmat(hair, rough=0.7), r, TRS((0, y, z), scale=(1, 0.9, 1.3)), subdiv=1)
    mb.loft(hmat(white), [(0.0, 0.103, 0.112, 0, -0.005), (0.032, 0.103, 0.112, 0, -0.005)], segs=12, mtx=TRS((0, 0, 0.19), (-6, 0, 0)), cap0=False, cap1=False)
    mb.loft(hmat(pc, rough=0.7), [(0.0, 0.095, 0.075), (0.012, 0.095, 0.075)], segs=10, mtx=TRS((0, -0.125, 0.192), (-12, 0, 0)), phase=0)   # visor brim
    P['head'] = mb.finish()
    def part(k, s):
        sx = 1 if s == 'L' else -1
        mb = MB(f'G3_{k}_{s}')
        if k == 'upperarm':
            mb.loft(hmat(pc, rough=0.85), [(-0.14, 0.058, 0.058), (-0.04, 0.062, 0.062), (0.02, 0.06, 0.06)], segs=8)
            mb.loft(hmat(white), [(-0.15, 0.06, 0.06), (-0.13, 0.06, 0.06)], segs=8)
            mb.ico(hmat(pc, rough=0.85), 0.065, subdiv=1)
            limb(mb, hmat(skin), K['upper'], 0.042, 0.037, segs=7)
        elif k == 'forearm':
            limb(mb, hmat(skin), K['fore'], 0.037, 0.03, segs=7, cap_joint=(hmat(skin), 0.039))
        elif k == 'hand':
            hm = hmat(white, rough=0.7) if s == 'L' else hmat(skin)   # glove on the lead hand
            mb.ico(hm, 1.0, TRS((0, 0, -0.045), scale=(0.034, 0.028, 0.052)), subdiv=1)
            mb.ico(hm, 1.0, TRS((sx * 0.026, -0.016, -0.03), scale=(0.012, 0.012, 0.026)), subdiv=1)
        elif k == 'thigh':
            limb(mb, hmat(pants), K['thigh'], 0.078, 0.058, extra=[(-0.2, 0.07)], segs=8)
        elif k == 'shin':
            limb(mb, hmat(pants), K['shin'], 0.058, 0.05, extra=[(-0.38, 0.046)], segs=8, cap_joint=(hmat(pants), 0.059))
        else:
            shoe(mb, hmat(white, rough=0.5), K['ankle_h'], 0.27, 0.1, back=0.06, sole=hmat('#B9A27A'), toe_m=None, height=0.085)
            mb.box(hmat(pc), (0.103, 0.06, 0.012), TRS((0, -0.07, -0.045)))   # player-colour stripe on the shoe
        return mb.finish()
    P.update(mirror_parts(part))
    golf = {'driver': dict(stance=3.0, ball_d=0.68, ball_x=0.07, knee=0.1, arm=0.93, side=-7, tilt=34, turn=-90, top_arc=145, hinge=125),
            'putter': dict(stance=2.0, ball_d=0.4, ball_x=0.02, knee=0.06, arm=0.84, side=-2, tilt=40)}
    clubs = {'driver': L.make_club('driver', 1.12, 53, grip_hex='#2F2A28', name='G3_driver', head_hex='#3C3A3D'),
             'putter': L.make_club('putter', 0.93, 70, grip_hex='#2F2A28', name='G3_putter')}
    return dict(id='G3', name='The Pro', skel=K, parts=P, golf=golf, clubs=clubs)

# ═════════════════════ G4 · Brock the badger ═════════════════════
def build_G4(pc):
    fur, fur_lt, dark, white, limb_c = '#9A9388', '#C9C0B0', '#3E3834', '#EFE7D8', '#7C7469'
    K = dict(ankle_h=0.07, shin=0.23, thigh=0.22, hip_w=0.11, sh_z=0.36, sw=0.185, sh_y=0.02, arm_out=0.05, neck_z=0.41,
             upper=0.19, fore=0.175, hand=0.08, hand_gap=0.075, foot_len=0.2, club_k=0.85)
    K['hip_z'] = K['ankle_h'] + K['shin'] + K['thigh']
    P = {}
    mb = MB('G4_pelvis')
    mb.ico(hmat(fur, rough=1), 1.0, TRS((0, 0.01, -0.01), scale=(0.18, 0.18, 0.13)), subdiv=2)
    mb.loft(hmat(fur, rough=1), [(0.0, 0.05, 0.04), (0.1, 0.03, 0.025), (0.14, 0.012, 0.01)], segs=6, mtx=TRS((0, 0.15, -0.02), (-70, 0, 0)))   # stubby tail
    P['pelvis'] = mb.finish()
    mb = MB('G4_torso')
    def belly(c, r, i):
        if c.y < -0.1 and c.z < 0.27 and abs(c.x) < 0.14: return hmat(fur_lt, rough=1)
        return None
    mb.loft(hmat(fur, rough=1), [(-0.08, 0.18, 0.17), (0.0, 0.2, 0.2), (0.12, 0.2, 0.205, 0, -0.01), (0.24, 0.185, 0.185), (0.33, 0.16, 0.155),
                                 (0.39, 0.12, 0.11), (0.44, 0.07, 0.07)], segs=10, matfn=belly)
    # chunky striped scarf: wrap + a tail down the front + a tail flying out the back
    def stripes(c, r, i): return hmat(pc if r % 2 == 0 else white, rough=1)
    mb.loft(hmat(pc, rough=1), [(0.33, 0.165, 0.15), (0.365, 0.17, 0.155), (0.4, 0.15, 0.14), (0.435, 0.125, 0.118), (0.46, 0.1, 0.095)], segs=10, matfn=stripes)
    def tail_stripes(c, r, i): return None
    for (pos, rot, ln) in [((0.08, -0.15, 0.22), (-8, 6, 4), 0.2), ((-0.05, 0.17, 0.3), (40, -10, 0), 0.22)]:
        for k in range(4):
            seg_len = ln / 4
            M = TRS(pos, rot) @ TRS((0, 0, -seg_len * (k + 0.5) + ln / 2))
            mb.box(hmat(pc if k % 2 == 0 else white, rough=1), (0.08, 0.028, seg_len + 0.002), M)
    P['torso'] = mb.finish()
    mb = MB('G4_head')
    hc = Vector((0, -0.015, 0.13))
    def stripe(c, r, i):
        d = c - hc
        if 0.026 < abs(d.x) < 0.078 and d.z > -0.045: return hmat(dark, rough=1)       # the badger stripes, nose to ears
        if d.y > 0.05 and abs(d.x) >= 0.078: return hmat(fur, rough=1)                  # grey behind the cheeks
        return None
    mb.ico(hmat(white, rough=1), 1.0, TRS(hc, scale=(0.13, 0.155, 0.12)), subdiv=2, matfn=stripe)
    def snout_mf(c, r, i):
        if 0.01 < abs(c.x) < 0.05 and c.y > -0.005: return hmat(dark, rough=1)
        return None
    mb.loft(hmat(white, rough=1), [(0.0, 0.075, 0.07), (0.09, 0.055, 0.048, 0, -0.01), (0.17, 0.032, 0.028, 0, -0.022)], segs=8,
            mtx=TRS((0, -0.12, 0.11), (90, 0, 0)), phase=0, matfn=snout_mf)
    mb.ico(hmat(INK, rough=0.3, spec=0.6), 1.0, TRS((0, -0.292, 0.088), scale=(0.032, 0.024, 0.026)), subdiv=1)
    for sx in (1, -1):
        mb.ico(hmat('#1F1A17', rough=0.2, spec=0.7), 1.0, TRS((sx * 0.052, -0.145, 0.165), scale=(0.021, 0.014, 0.023)), subdiv=1)
        mb.ico(hmat(white), 0.008, TRS((sx * 0.047, -0.158, 0.174)))
        mb.ico(hmat(dark, rough=1), 1.0, TRS((sx * 0.1, 0.04, 0.225), (0, 0, sx * 20), (0.042, 0.024, 0.038)), subdiv=1)
        mb.ico(hmat(white, rough=1), 1.0, TRS((sx * 0.106, 0.03, 0.248), (0, 0, sx * 20), (0.032, 0.018, 0.016)), subdiv=1)
    # tam o' shanter with a pom-pom
    def tam_mf(c, r, i): return hmat(shade(pc, 0.72), rough=1) if r == 0 else None
    mb.loft(hmat(pc, rough=1), [(0.0, 0.1, 0.105), (0.025, 0.105, 0.11), (0.045, 0.165, 0.17), (0.07, 0.15, 0.155), (0.085, 0.06, 0.06)], segs=12,
            mtx=TRS((0.01, 0.015, 0.215), (-6, -12, 0)), matfn=tam_mf)
    mb.ico(hmat(white, rough=1), 0.045, TRS((-0.008, 0.006, 0.31)), subdiv=1, jitter=0.12)
    P['head'] = mb.finish()
    def part(k, s):
        sx = 1 if s == 'L' else -1
        mb = MB(f'G4_{k}_{s}')
        if k == 'upperarm':
            limb(mb, hmat(limb_c, rough=1), K['upper'], 0.058, 0.052, segs=7)
            mb.ico(hmat(limb_c, rough=1), 0.062, subdiv=1)
        elif k == 'forearm':
            limb(mb, hmat(limb_c, rough=1), K['fore'], 0.058, 0.052, segs=7, cap_joint=(hmat(limb_c, rough=1), 0.058))
        elif k == 'hand':
            mb.ico(hmat(dark, rough=1), 1.0, TRS((0, 0, -0.042), scale=(0.05, 0.042, 0.058)), subdiv=1)
            for j in (-1, 0, 1):
                mb.loft(hmat(white, rough=0.5), [(0, 0.008, 0.008), (0.03, 0.002, 0.002)], segs=4, mtx=TRS((j * 0.02, -0.035, -0.08), (160, 0, 0)))
        elif k == 'thigh':
            limb(mb, hmat(limb_c, rough=1), K['thigh'], 0.09, 0.075, segs=7)
        elif k == 'shin':
            limb(mb, hmat(limb_c, rough=1), K['shin'], 0.075, 0.065, segs=7, cap_joint=(hmat(limb_c, rough=1), 0.076))
        else:   # big padded paw with claws
            mb.ico(hmat(dark, rough=1), 1.0, TRS((0, -0.045, -0.035), scale=(0.075, 0.115, 0.05)), subdiv=2)
            for j in (-1, 0, 1):
                mb.loft(hmat(white, rough=0.5), [(0, 0.012, 0.01), (0.04, 0.002, 0.002)], segs=4, mtx=TRS((j * 0.035, -0.15, -0.055), (95, 0, 0)))
        return mb.finish()
    P.update(mirror_parts(part))
    golf = {'driver': dict(stance=1.9, ball_d=0.56, ball_x=0.06, knee=0.15, arm=0.9, side=-5, tilt=24, turn=-80, top_arc=138, hinge=120),
            'putter': dict(stance=1.6, ball_d=0.4, ball_x=0.02, knee=0.08, arm=0.84, side=-2, tilt=36)}
    clubs = {'driver': L.make_club('driver', 0.84, 50, grip_hex='#5A3A26', scale=1.1, name='G4_driver'),
             'putter': L.make_club('putter', 0.68, 66, grip_hex='#5A3A26', scale=1.1, name='G4_putter')}
    return dict(id='G4', name='Brock', skel=K, parts=P, golf=golf, clubs=clubs)

BUILD = {'G1': build_G1, 'G2': build_G2, 'G3': build_G3, 'G4': build_G4}
