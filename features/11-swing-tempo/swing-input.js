// Feature 11: feeds the swing every mouse move on its own (with the event's time), instead of the movement
// added up over a frame. On a slow frame (or a hitch) the end of the backswing and the start of the push would
// otherwise land in one frame and cancel out, and the swing would lose part of its power.
//
//   const feed = createSwingFeed(look)   look = createMouseLook(canvas) (feature 04); reads look.st for lock mode
//   feed.clear()                         when a swing starts (drops moves from before the button went down)
//   feed.drain(swing)                    each frame while swinging: plays the queued moves into swing.move();
//                                        returns the judged result if one of them completed the hit, else null
// The islands still call look.take() every frame so the frame's summed movement is used up as before.
export function createSwingFeed(look) {
  const st = look.st;
  let q = [], lastX = null, lastY = null;
  // pointermove + getCoalescedEvents(): Chrome merges the moves of a slow frame into one event; the coalesced list
  // still holds each real move with its own time, so a long frame can't add the backswing and the push together
  const one = (e) => {
    let dx, dy;
    if (st.locked) { dx = e.movementX || 0; dy = e.movementY || 0; }
    else { dx = lastX === null ? 0 : e.clientX - lastX; dy = lastY === null ? 0 : e.clientY - lastY; }
    lastX = e.clientX; lastY = e.clientY;
    if (!(st.locked || st.soft) || (!dx && !dy)) return;
    q.push(dx, dy, e.timeStamp || performance.now());
  };
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    const list = e.getCoalescedEvents ? e.getCoalescedEvents() : null;
    if (list && list.length) for (const c of list) one(c); else one(e);
    if (q.length > 3000) q.splice(0, q.length - 3000); // never grows without bound (nobody draining)
  });
  return {
    clear() { q = []; },
    drain(swing) {
      const items = q; q = [];
      for (let i = 0; i < items.length; i += 3) {
        const res = swing.move(items[i], items[i + 1], items[i + 2]);
        if (res) return res; // the hit: later moves belong to no swing
      }
      return null;
    },
  };
}
