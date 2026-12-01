// Art quality (feature A1). On a software renderer (SwiftShader / llvmpipe: headless test browsers, machines
// with no GPU) the full art drops the frame rate a lot, and the game's timing then suffers. There the art layer
// goes 'lite': no clouds in the sky shader, sparser and shorter-reaching grass, no scenery shadows, a smaller
// shadow map. Real GPUs keep the full look. ?artq=full or ?artq=lite overrides the detection.
export function detectQuality(renderer) {
  const q = new URLSearchParams(location.search).get('artq');
  let name = '';
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  } catch (e) { /* keep full */ }
  const software = /swiftshader|llvmpipe|software|softpipe/i.test(name);
  const lite = q === 'lite' ? true : q === 'full' ? false : software;
  return { lite, renderer: name, software, reason: q ? `?artq=${q}` : software ? 'software renderer' : 'gpu' };
}
