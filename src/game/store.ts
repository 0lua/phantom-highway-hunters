import { create } from 'zustand';
import { createGame, loadSnapshot, PLAYER_RADIUS, SAVE_KEY, saveSnapshot, tell, type Sim } from './sim/engine';
import { orientationDecision } from './sim/orientation';
import { sanitizeSim, unstickPosition } from './sim/recovery';
import { controls, resetTouchControls, type CameraMode } from './controls';
export type { CameraMode };
export type JournalTab = 'casos' | 'criaturas' | 'mapa' | 'inventario';
type Store = { sim: Sim; revision: number; journal: boolean; journalTab: JournalTab; controls: boolean; muted: boolean; hasSave: boolean; orientationBlocked: boolean; autoPausedByOrientation: boolean; cameraMode: CameraMode; aimLocked: boolean; toggleCameraMode: () => void; toggleAimLock: () => void; setAimLocked: (v: boolean) => void; applyOrientation: (coarse: boolean, portrait: boolean) => void; recover: () => void; refresh: () => void; start: (resume?: boolean) => void; save: () => void; checkSave: () => void; toggleJournal: () => void; setTab: (t: JournalTab) => void; pause: () => void; setControls: (v: boolean) => void; mute: () => void };
export const useGame = create<Store>((set, get) => ({
  sim: createGame(), revision: 0, journal: false, journalTab: 'casos', controls: false, muted: false, hasSave: false, orientationBlocked: false, autoPausedByOrientation: false,
  // Modos do Paulo: câmera terceira/primeira pessoa e mira travada (strafe).
  // Espelhados em controls.* p/ a cena ler por quadro (ver controls.ts).
  cameraMode: 'third', aimLocked: false,
  toggleCameraMode: () => {
    const cameraMode: CameraMode = get().cameraMode === 'third' ? 'first' : 'third';
    controls.cameraMode = cameraMode;
    set(s => ({ cameraMode, revision: s.revision + 1 }));
  },
  toggleAimLock: () => get().setAimLocked(!get().aimLocked),
  setAimLocked: (aimLocked) => {
    controls.aimLocked = aimLocked;
    set(s => ({ aimLocked, revision: s.revision + 1 }));
  },
  refresh: () => set(s => ({ revision: s.revision + 1 })),
  checkSave: () => { try { set({ hasSave: loadSnapshot(localStorage.getItem(SAVE_KEY)) !== null }); } catch { set({ hasSave: false }); } },
  start: (resume = false) => {
    let sim = createGame(Math.random);
    if (resume) { try { sim = loadSnapshot(localStorage.getItem(SAVE_KEY)) ?? sim; } catch { /* armazenamento indisponível */ } }
    sim.mode = 'playing'; tell(sim, 'Caso aberto: O último sino. Investigue Santa Cinza.');
    controls.aimLocked = false;
    set({ sim, journal: false, controls: false, orientationBlocked: false, autoPausedByOrientation: false, aimLocked: false, revision: get().revision + 1 });
  },
  save: () => { try { localStorage.setItem(SAVE_KEY, saveSnapshot(get().sim)); set({ hasSave: true }); } catch { tell(get().sim, 'Não foi possível salvar neste navegador.'); } get().refresh(); },
  toggleJournal: () => {
    const g = get();
    if (g.journal) {
      // Fechar só retoma se a pausa era do diário; fora de partida (menu,
      // morte, resultado) fechar não pode ressuscitar o jogo nem trocar o modo.
      if (g.sim.mode === 'paused' && g.sim.result === null) g.sim.mode = 'playing';
      set({ journal: false, revision: g.revision + 1 });
      return;
    }
    if (g.sim.mode !== 'playing' || g.sim.result !== null) return;
    g.sim.mode = 'paused';
    set({ journal: true, revision: g.revision + 1 });
  },
  setTab: journalTab => set({ journalTab }),
  pause: () => {
    const g = get();
    if (g.journal) { g.toggleJournal(); return; }
    // Resultado/menu/morte são donos da tela: pausar por trás deles deixava
    // um 'paused' escondido que só aparecia depois de continuar.
    if (g.sim.result !== null) return;
    if (g.sim.mode === 'playing') g.sim.mode = 'paused';
    else if (g.sim.mode === 'paused') { g.sim.mode = 'playing'; set({ autoPausedByOrientation: false }); }
    else return;
    g.refresh();
  },
  applyOrientation: (coarse, portrait) => {
    const g = get();
    // autoPaused só faz sentido pausado: resíduo com o jogo rodando (rotação
    // + diário/resultado no meio) desfaria a próxima pausa manual sozinho.
    const autoPaused = g.autoPausedByOrientation && g.sim.mode === 'paused';
    const decision = orientationDecision({ coarse, portrait, mode: g.sim.mode, autoPaused, journal: g.journal, hasResult: g.sim.result !== null });
    if (decision.action === 'pause') { g.sim.mode = 'paused'; set({ orientationBlocked: true, autoPausedByOrientation: true, revision: g.revision + 1 }); return; }
    if (decision.action === 'resume') { g.sim.mode = 'playing'; set({ orientationBlocked: false, autoPausedByOrientation: false, revision: g.revision + 1 }); return; }
    const patch: Partial<Store> = {};
    if (decision.blocked !== g.orientationBlocked) patch.orientationBlocked = decision.blocked;
    if (g.autoPausedByOrientation && !autoPaused) patch.autoPausedByOrientation = false;
    if (Object.keys(patch).length > 0) set({ ...patch, revision: g.revision + 1 });
  },
  /**
   * Auto-cura periódica (guardião em ui/Orientation.tsx chama a cada
   * revisão/segundo/retorno à página): nenhum estado transitório pode
   * prender o movimento para sempre.
   */
  recover: () => {
    const g = get(); const s = g.sim;
    let changed = sanitizeSim(s);
    // Input envenenado (NaN) zeraria o movimento a cada frame.
    if (![controls.yaw, controls.pitch, controls.touchForward, controls.touchStrafe, controls.camYawOffset, controls.camPitchOffset].every(Number.isFinite)) {
      controls.yaw = s.player.yaw; controls.pitch = .12; controls.camYawOffset = 0; controls.camPitchOffset = 0;
      resetTouchControls(); changed = true;
    }
    // Encurralado dentro de colisor a pé (canto/móvel/save/saída do carro):
    // desencalha para o ponto livre mais próximo. Dirigindo quem manda é o
    // carro; descer do carro sempre é possível e aí o desencalhe atua.
    if (!s.driving && (s.mode === 'playing' || s.mode === 'paused')) {
      changed = unstickPosition(s.player, PLAYER_RADIUS) || changed;
    }
    // Combinações impossíveis de telas: resolve para a tela visível mandar.
    if (g.journal && s.result !== null) {
      if (s.mode === 'paused') s.mode = 'playing'; // resultado bloqueia o step
      set({ journal: false }); changed = true;
    } else if (g.journal && s.mode === 'playing') {
      s.mode = 'paused'; changed = true; // sim nunca roda atrás do diário
    } else if (g.journal && s.mode !== 'paused') {
      set({ journal: false }); changed = true; // menu/morte não têm diário
    }
    if (changed) g.refresh();
  },
  setControls: controls => set({ controls }), mute: () => set(s => ({ muted: !s.muted })),
}));
