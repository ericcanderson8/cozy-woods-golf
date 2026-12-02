// Feature 07a island (?island=party, the plain address): the party lobby on top of core/net.js.
// Feature A3: the lobby is the owner-approved "Clubhouse lawn" (art/look-dev/ui/lobby/A.html): a still of hole 1
// behind a transparent 3D stage where the real golfers stand on log pads (features/A3-lobby-stage/stage.js), with the
// lobby DOM (lobby-ui.js) over it. The core app's own canvas is hidden and not drawn on this page; the stage is
// disposed as soon as the game starts.
import { getNet } from '../../core/net.js';
import { mountLobbyUI } from './lobby-ui.js';
import { createStage } from '../A3-lobby-stage/stage.js';

export default function mount(app) {
  const { THREE } = app;
  const params = app.params || new URLSearchParams(location.search);
  const net = getNet();
  // ?lag=150&jitter=40 sets the client's fake lag from the URL (handy for tests and a second tab)
  if (params.has('lag') || params.has('jitter')) net.setFakeLag(+params.get('lag') || 0, +params.get('jitter') || 0);

  // the lobby draws on its own transparent stage over the background still: the app's canvas stays hidden and idle
  app.canvas.style.display = 'none';
  app.renderer.render = () => {};
  const stage = createStage({ art: params.get('art') !== '0' });

  // figures: member id -> { mat: { color }, slot } (the colour each member's golfer is drawn in; tests read it)
  const figures = new Map();
  function syncFigures(seats) {
    const keep = new Set();
    (seats || []).forEach((m, i) => {
      if (!m || m.empty || !net.state.party) return;
      keep.add(m.id);
      let f = figures.get(m.id);
      if (!f) figures.set(m.id, (f = { mat: { color: new THREE.Color() }, slot: i }));
      f.mat.color.set(m.color || '#888888'); f.slot = i; f.character = m.character;
    });
    for (const id of [...figures.keys()]) if (!keep.has(id)) figures.delete(id);
  }

  const ui = mountLobbyUI(app.hud, net, {
    stage,
    dev: params.has('dev') && params.get('dev') !== '0',
    onChange: syncFigures,
    onGameStart(m) {
      // every client goes to the play island; free the stage's WebGL context and models first so nothing leaks
      setTimeout(() => {
        stage.dispose();
        location.href = location.pathname + '?island=' + encodeURIComponent(m.island || 'hole') + '&t=' + encodeURIComponent(net.token);
      }, params.has('stay') ? 1e9 : 700);
    },
  });
  import('../../core/ui/menu.js').then((m) => m.mountMenu(app, { page: 'lobby', net })); // B1: Esc settings menu + bug reports
  app.expose('party', { net, state: net.state, ui, figures, stage });
}
