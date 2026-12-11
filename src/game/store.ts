import { create } from 'zustand';
import { createGame, loadSnapshot, SAVE_KEY, saveSnapshot, tell, type Sim } from './sim/engine';
import { orientationDecision } from './sim/orientation';
export type JournalTab = 'casos' | 'criaturas' | 'mapa' | 'inventario';
type Store = { sim: Sim; revision: number; journal: boolean; journalTab: JournalTab; controls: boolean; muted: boolean; hasSave: boolean; orientationBlocked: boolean; autoPausedByOrientation: boolean; applyOrientation: (coarse: boolean, portrait: boolean) => void; refresh: () => void; start: (resume?: boolean) => void; save: () => void; checkSave: () => void; toggleJournal: () => void; setTab: (t: JournalTab) => void; pause: () => void; setControls: (v: boolean) => void; mute: () => void };
export const useGame = create<Store>((set, get) => ({
  sim: createGame(), revision: 0, journal: false, journalTab: 'casos', controls: false, muted: false, hasSave: false, orientationBlocked: false, autoPausedByOrientation: false,
  refresh: () => set(s => ({ revision: s.revision + 1 })),
  checkSave: () => { try { set({ hasSave: loadSnapshot(localStorage.getItem(SAVE_KEY)) !== null }); } catch { set({ hasSave: false }); } },
  start: (resume = false) => {
    let sim = createGame(Math.random);
    if (resume) { try { sim = loadSnapshot(localStorage.getItem(SAVE_KEY)) ?? sim; } catch { /* armazenamento indisponível */ } }
    sim.mode = 'playing'; tell(sim, 'Caso aberto: O último sino. Investigue Santa Cinza.');
    set({ sim, journal: false, controls: false, autoPausedByOrientation: false, revision: get().revision + 1 });
  },
  save: () => { try { localStorage.setItem(SAVE_KEY, saveSnapshot(get().sim)); set({ hasSave: true }); } catch { tell(get().sim, 'Não foi possível salvar neste navegador.'); } get().refresh(); },
  toggleJournal: () => { const g = get(); if (g.sim.mode !== 'playing' && !g.journal) return; g.sim.mode = g.journal ? 'playing' : 'paused'; set({ journal: !g.journal, revision: g.revision + 1 }); },
  setTab: journalTab => set({ journalTab }),
  pause: () => { const g = get(); if (g.journal) { g.toggleJournal(); return; } if (g.sim.mode === 'playing') g.sim.mode = 'paused'; else if (g.sim.mode === 'paused') { g.sim.mode = 'playing'; set({ autoPausedByOrientation: false }); } g.refresh(); },
  applyOrientation: (coarse, portrait) => {
    const g = get();
    const decision = orientationDecision({ coarse, portrait, mode: g.sim.mode, autoPaused: g.autoPausedByOrientation, journal: g.journal, hasResult: g.sim.result !== null });
    if (decision.action === 'pause') { g.sim.mode = 'paused'; set({ orientationBlocked: true, autoPausedByOrientation: true, revision: g.revision + 1 }); return; }
    if (decision.action === 'resume') { g.sim.mode = 'playing'; set({ orientationBlocked: false, autoPausedByOrientation: false, revision: g.revision + 1 }); return; }
    if (decision.blocked !== g.orientationBlocked) set({ orientationBlocked: decision.blocked, revision: g.revision + 1 });
  },
  setControls: controls => set({ controls }), mute: () => set(s => ({ muted: !s.muted })),
}));
