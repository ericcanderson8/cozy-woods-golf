// The art layer's switch (feature A1). Tiny on purpose: views import this, never the art code itself.
//   art.on            true unless the page has ?art=0 (decided by core/app.js)
//   art.dressHole(group, hole, flow)   called by a hole view after it builds its greybox; the art layer
//                     covers the grey shapes (it waits for the art code to load if needed). Physics never changes.
export const art = {
  on: false,
  layer: null,     // set by core/art/index.js once loaded
  queue: [],
  dressHole(group, hole, flow) {
    if (!art.on) return;
    if (art.layer) art.layer.dressHole(group, hole, flow);
    else art.queue.push([group, hole, flow]);
  },
};
