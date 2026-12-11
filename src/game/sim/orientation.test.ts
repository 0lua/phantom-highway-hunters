import { describe, expect, it } from 'vitest';
import { orientationDecision, showTouchControls, type OrientationInput } from './orientation';

const base: OrientationInput = { coarse: true, portrait: false, mode: 'playing', autoPaused: false, journal: false, hasResult: false };

describe('Orientação no celular (Fase 1)', () => {
  it('na horizontal com toque, o jogo roda e os controles de toque aparecem', () => {
    expect(orientationDecision(base)).toEqual({ blocked: false, action: 'none' });
    expect(showTouchControls(true, 'playing', false)).toBe(true);
  });
  it('girar para retrato no meio do jogo pausa e bloqueia com aviso (nunca roda escondido)', () => {
    expect(orientationDecision({ ...base, portrait: true })).toEqual({ blocked: true, action: 'pause' });
    // Já pausado pela orientação: continua bloqueado, sem pausar de novo.
    expect(orientationDecision({ ...base, portrait: true, mode: 'paused', autoPaused: true })).toEqual({ blocked: true, action: 'none' });
  });
  it('voltar para a horizontal retoma sozinho só se a pausa foi da orientação', () => {
    expect(orientationDecision({ ...base, mode: 'paused', autoPaused: true })).toEqual({ blocked: false, action: 'resume' });
    // Pausa manual do jogador não é desfeita pela rotação.
    expect(orientationDecision({ ...base, mode: 'paused', autoPaused: false })).toEqual({ blocked: false, action: 'none' });
    expect(orientationDecision({ ...base, portrait: true, mode: 'paused', autoPaused: false })).toEqual({ blocked: false, action: 'none' });
  });
  it('menu, morte, diário e tela de resultado são usáveis em retrato', () => {
    expect(orientationDecision({ ...base, portrait: true, mode: 'menu' }).blocked).toBe(false);
    expect(orientationDecision({ ...base, portrait: true, mode: 'dead' }).blocked).toBe(false);
    expect(orientationDecision({ ...base, portrait: true, mode: 'paused', journal: true }).blocked).toBe(false);
    expect(orientationDecision({ ...base, portrait: true, hasResult: true }).blocked).toBe(false);
  });
  it('desktop (sem toque) nunca é bloqueado e não mostra controles de toque', () => {
    expect(orientationDecision({ ...base, coarse: false, portrait: true })).toEqual({ blocked: false, action: 'none' });
    expect(showTouchControls(false, 'playing', false)).toBe(false);
    expect(showTouchControls(true, 'paused', false)).toBe(false);
    expect(showTouchControls(true, 'playing', true)).toBe(false);
  });
});
