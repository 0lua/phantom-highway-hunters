import { beforeEach, describe, expect, it } from 'vitest';
import { useGame } from './store';
import { createGame } from './sim/engine';
import { pointInObstacle } from './sim/world';
import { controls, resetTouchControls } from './controls';

// Regressão: estados presos que param o personagem ("às vezes para e não
// consegue se mexer"). A store tem que se auto-curarem: autoPaused obsoleto
// não pode desfazer pausa manual, diário/resultado inconsistentes não podem
// bloquear para sempre e recover() desencalha/sanitiza a simulação.
function reset(patch: Partial<ReturnType<typeof useGame.getState>> = {}) {
  controls.cameraMode = 'third'; controls.aimLocked = false;
  useGame.setState({
    sim: createGame(), journal: false, controls: false,
    orientationBlocked: false, autoPausedByOrientation: false,
    cameraMode: 'third', aimLocked: false, ...patch,
  });
}

describe('Store — estados que prendiam o movimento', () => {
  beforeEach(() => reset());

  it('autoPaused obsoleto com o jogo rodando não desfaz a pausa manual seguinte', () => {
    const g = useGame.getState();
    g.sim.mode = 'playing';
    useGame.setState({ autoPausedByOrientation: true }); // resíduo de rotação
    g.applyOrientation(true, false); // horizontal: limpa o resíduo
    expect(useGame.getState().autoPausedByOrientation).toBe(false);
    g.pause(); // pausa manual na horizontal
    expect(g.sim.mode).toBe('paused');
    g.applyOrientation(true, false); // guardião não pode retomar sozinho
    expect(g.sim.mode).toBe('paused');
  });

  it('pausa não alterna por trás da tela de resultado nem no menu/morte', () => {
    const g = useGame.getState();
    g.sim.mode = 'playing'; g.sim.result = 0;
    g.pause();
    expect(g.sim.mode).toBe('playing'); // resultado continua dono da tela
    g.sim.result = null; g.sim.mode = 'dead';
    g.pause();
    expect(g.sim.mode).toBe('dead');
  });

  it('fechar o diário fora de partida não ressuscita o jogo', () => {
    const g = useGame.getState();
    g.sim.mode = 'menu';
    useGame.setState({ journal: true });
    g.toggleJournal();
    expect(useGame.getState().journal).toBe(false);
    expect(g.sim.mode).toBe('menu');
  });

  it('recover desencalha de dentro de colisor e sanitiza NaN', () => {
    const g = useGame.getState();
    g.sim.mode = 'playing';
    g.sim.player.x = 45; g.sim.player.z = -101; // dentro do mausoléu
    g.recover();
    expect(pointInObstacle(g.sim.player.x, g.sim.player.z, .53)).toBeNull();
    g.sim.player.x = Number.NaN; g.sim.reload = Number.NaN;
    g.recover();
    expect(Number.isFinite(g.sim.player.x)).toBe(true);
    expect(g.sim.reload).toBe(0);
  });

  it('recover fecha combinações impossíveis (diário+resultado, diário rodando)', () => {
    const g = useGame.getState();
    g.sim.mode = 'paused'; g.sim.result = 1;
    useGame.setState({ journal: true });
    g.recover();
    expect(useGame.getState().journal).toBe(false);
    expect(g.sim.mode).toBe('playing'); // resultado bloqueia o step até continuar
    g.sim.result = null;
    useGame.setState({ journal: true }); // diário aberto com sim rodando atrás
    g.recover();
    expect(g.sim.mode).toBe('paused');
  });
});

describe('Store — modos câmera/mira travada', () => {
  beforeEach(() => reset());

  it('toggleCameraMode alterna terceira/primeira pessoa e espelha em controls', () => {
    const g = useGame.getState();
    expect(g.cameraMode).toBe('third');
    g.toggleCameraMode();
    expect(useGame.getState().cameraMode).toBe('first');
    expect(controls.cameraMode).toBe('first');
    g.toggleCameraMode();
    expect(useGame.getState().cameraMode).toBe('third');
    expect(controls.cameraMode).toBe('third');
  });

  it('toggleAimLock/setAimLocked espelham em controls e sobrevivem ao reset de toque', () => {
    const g = useGame.getState();
    expect(g.aimLocked).toBe(false);
    g.toggleAimLock();
    expect(useGame.getState().aimLocked).toBe(true);
    expect(controls.aimLocked).toBe(true);
    // Soltar o dedo/pausar (resetTouchControls) não destrava o modo.
    resetTouchControls();
    expect(controls.aimLocked).toBe(true);
    g.setAimLocked(false);
    expect(useGame.getState().aimLocked).toBe(false);
    expect(controls.aimLocked).toBe(false);
  });

  it('start destrava a mira e mantém a preferência de câmera', () => {
    const g = useGame.getState();
    g.toggleCameraMode(); // primeira pessoa
    g.setAimLocked(true);
    g.start();
    expect(useGame.getState().aimLocked).toBe(false);
    expect(controls.aimLocked).toBe(false);
    expect(useGame.getState().cameraMode).toBe('first');
    expect(controls.cameraMode).toBe('first');
  });
});
