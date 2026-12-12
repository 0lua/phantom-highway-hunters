import { describe, expect, it } from 'vitest';
import { cameraOffsetDrag, decayCameraOffset, floatingStickOrigin, joystickVector, lookDrag, mergeMoveInput, CAMERA_OFFSET_LIMITS, TouchPointerTracker, POINTER_CANCEL_GRACE_MS, STICK_RADIUS } from './input';

describe('Controles de toque', () => {
  it('arrastar para cima move para frente e para a direita move para a direita', () => {
    expect(joystickVector(0, -56)).toEqual({ forward: 1, strafe: 0, run: true });
    // Analógico reescalado (zona morta .12 → corrida .85): meio empurrão
    // anda devagar, não na velocidade cheia.
    expect(joystickVector(28, 0).strafe).toBeCloseTo(.52, 2);
    expect(joystickVector(28, 0).run).toBe(false);
    expect(joystickVector(0, -20).forward).toBeGreaterThan(0);
    expect(joystickVector(0, -20).forward).toBeLessThan(.4);
  });
  it('limita a diagonal e combina teclado e joystick sem exceder a velocidade', () => {
    const stick = joystickVector(56, -56);
    expect(Math.hypot(stick.forward, stick.strafe)).toBeCloseTo(1);
    const merged = mergeMoveInput(1, 1, 1, 1);
    expect(Math.hypot(merged.forward, merged.strafe)).toBeCloseTo(1);
  });
});

describe('Olhar ao redor (Fase 1)', () => {
  it('a pé, arrastar para a direita gira o olhar e o pitch tem limite', () => {
    const r = lookDrag(0, .12, 100, 0);
    expect(r.yaw).toBeCloseTo(-.88);
    expect(lookDrag(0, .12, 0, 10000).pitch).toBe(.7);
    expect(lookDrag(0, .12, 0, -10000).pitch).toBe(-.25);
  });
  it('dirigindo, o arraste desloca a câmera com limite (não gira o carro)', () => {
    const r = cameraOffsetDrag(0, 0, -100, 40);
    expect(r.yaw).toBeCloseTo(.88);
    expect(r.pitch).toBeCloseTo(.208);
    expect(cameraOffsetDrag(0, 0, -100000, 0).yaw).toBe(CAMERA_OFFSET_LIMITS.yaw);
    expect(cameraOffsetDrag(0, 0, 100000, 0).yaw).toBe(-CAMERA_OFFSET_LIMITS.yaw);
  });
  it('ao soltar, o offset volta suavemente para zero', () => {
    const r = decayCameraOffset(1, .4, .5);
    expect(r.yaw).toBeGreaterThan(0); expect(r.yaw).toBeLessThan(1);
    expect(decayCameraOffset(1, .4, 10)).toEqual({ yaw: 0, pitch: 0 });
    expect(decayCameraOffset(0, 0, .016)).toEqual({ yaw: 0, pitch: 0 });
  });
});

// Regressão: "fui trocar de arma e ele travou, não consegui andar".
// Segurar o joystick e tocar Arma/HUD com o outro dedo não pode zerar nem
// roubar o joystick; perda de captura/cancelamento com o dedo ainda na tela
// tem que retomar no próximo move, sem soltar e tocar de novo.
describe('TouchPointerTracker — multi-toque e troca de arma', () => {
  const down = (t: TouchPointerTracker, id: number, x: number, y: number, role: Parameters<TouchPointerTracker['down']>[1]) =>
    t.down({ id, x, y, buttons: 1 }, role);
  const move = (t: TouchPointerTracker, id: number, x: number, y: number, adopt: 'stick' | 'look' | null = 'stick', buttons = 1) =>
    t.move({ id, x, y, buttons }, adopt);

  it('tocar Arma/HUD (botão) segurando o joystick não zera nem rouba o movimento', () => {
    const t = new TouchPointerTracker();
    down(t, 1, 90, 300, 'stick');
    expect(move(t, 1, 90, 244).stick).toEqual({ x: 90, y: 244 }); // empurrado p/ frente
    // Outro dedo toca Arma, desliza e solta; outro toca a barra do HUD.
    expect(down(t, 2, 700, 330, 'button').stick).toEqual({ x: 90, y: 244 });
    expect(move(t, 2, 640, 300, 'stick').stick).toEqual({ x: 90, y: 244 }); // deslizar p/ zona não vira joystick
    expect(t.up({ id: 2, x: 640, y: 300, buttons: 0 }).stick).toEqual({ x: 90, y: 244 });
    expect(down(t, 3, 760, 70, 'button').stick).toEqual({ x: 90, y: 244 });
    expect(t.cancel(3, 1000).stick).toEqual({ x: 90, y: 244 });
    // Joystick continua respondendo ao dedo original.
    expect(move(t, 1, 120, 244).stick).toEqual({ x: 120, y: 244 });
  });

  it('pointercancel/perda de captura do joystick segura o vetor e o move seguinte re-adquire', () => {
    const t = new TouchPointerTracker();
    down(t, 1, 90, 300, 'stick'); move(t, 1, 90, 244);
    const cancelled = t.cancel(1, 1000);
    expect(cancelled.stick).toEqual({ x: 90, y: 244 }); // não zera na hora
    expect(cancelled.orphaned).toBe(true);
    // Dedo continua na tela e mexe: retoma sem novo toque.
    const resumed = move(t, 1, 96, 240);
    expect(resumed.stick).toEqual({ x: 96, y: 240 });
    expect(resumed.orphaned).toBe(false);
    expect(move(t, 1, 96, 260).stick).toEqual({ x: 96, y: 260 });
  });

  it('se o dedo realmente saiu após o cancelamento, a graça expira e libera o joystick', () => {
    const t = new TouchPointerTracker();
    down(t, 1, 90, 300, 'stick'); move(t, 1, 90, 244);
    t.cancel(1, 1000);
    expect(t.poll(1000 + POINTER_CANCEL_GRACE_MS - 1).stick).toEqual({ x: 90, y: 244 });
    expect(t.poll(1000 + POINTER_CANCEL_GRACE_MS).stick).toBeNull();
    // Mesmo após expirar, mexer o dedo (ainda na tela) re-adquire o papel.
    expect(move(t, 1, 90, 250, null).stick).toEqual({ x: 90, y: 250 });
  });

  it('move desconhecido com dedo na zona é adotado (down engolido/remontagem); sobre botão, não', () => {
    const t = new TouchPointerTracker();
    expect(move(t, 7, 90, 250, 'stick').stick).toEqual({ x: 90, y: 250 });
    expect(move(t, 7, 90, 240, 'stick').stick).toEqual({ x: 90, y: 240 });
    const t2 = new TouchPointerTracker();
    expect(move(t2, 8, 760, 70, null).stick).toBeNull(); // nasceu sobre HUD/botão
    expect(move(t2, 8, 90, 250, 'stick').stick).toBeNull(); // deslizar p/ zona não adota
    expect(move(t2, 9, 90, 250, 'stick', 0).stick).toBeNull(); // sem botão pressionado não adota
  });

  it('segundo dedo na zona assume quando o principal solta, sem novo toque', () => {
    const t = new TouchPointerTracker();
    down(t, 1, 90, 300, 'stick'); move(t, 1, 90, 244);
    down(t, 2, 110, 320, 'stick'); move(t, 2, 110, 270);
    expect(t.up({ id: 1, x: 90, y: 244, buttons: 0 }).stick).toEqual({ x: 110, y: 270 });
    expect(move(t, 2, 110, 250).stick).toEqual({ x: 110, y: 250 });
    expect(t.up({ id: 2, x: 110, y: 250, buttons: 0 }).stick).toBeNull();
  });

  it('mira: botão não rouba, cancelamento re-adquire sem salto de câmera', () => {
    const t = new TouchPointerTracker();
    down(t, 1, 600, 200, 'look');
    expect(move(t, 1, 640, 200, 'look').lookDelta).toEqual({ dx: 40, dy: 0 });
    down(t, 2, 700, 330, 'button'); // Arma com o outro dedo
    expect(move(t, 2, 660, 330, 'look').lookDelta).toBeNull();
    t.up({ id: 2, x: 660, y: 330, buttons: 0 });
    expect(move(t, 1, 650, 210, 'look').lookDelta).toEqual({ dx: 10, dy: 10 });
    t.cancel(1, 5000);
    expect(move(t, 1, 700, 260, 'look').lookDelta).toBeNull(); // re-aquisição sem salto
    expect(move(t, 1, 710, 260, 'look').lookDelta).toEqual({ dx: 10, dy: 0 });
  });

  it('pulo liga no down e desliga no up/cancel sem afetar o joystick', () => {
    const t = new TouchPointerTracker();
    down(t, 1, 90, 300, 'stick'); move(t, 1, 90, 244);
    const jumping = down(t, 2, 620, 330, 'jump');
    expect(jumping.jump).toBe(true);
    expect(jumping.stick).toEqual({ x: 90, y: 244 });
    expect(t.cancel(2, 1000).jump).toBe(false);
    expect(down(t, 3, 620, 330, 'jump').jump).toBe(true);
    const released = t.up({ id: 3, x: 620, y: 330, buttons: 0 });
    expect(released.jump).toBe(false);
    expect(released.stick).toEqual({ x: 90, y: 244 });
  });

  it('clear (pausa/menu) solta tudo e dedo ainda na tela é adotado ao retomar', () => {
    const t = new TouchPointerTracker();
    down(t, 1, 90, 300, 'stick'); move(t, 1, 90, 244);
    expect(t.clear().stick).toBeNull();
    expect(move(t, 1, 90, 244, 'stick').stick).toEqual({ x: 90, y: 244 });
  });
});

// Regressão 2: "às vezes para e não consegue se mexer, às vezes volta".
// Furos que restavam no tracker: graça curta com o dedo parado (cancelamento
// espúrio segurando o joystick firme), órfão bloqueando dedo novo/reserva,
// toque que nasceu fora das zonas (overlay/faixa sem zona) nunca adotado e
// reuso de pointerId deixando a reserva sem promoção.
describe('TouchPointerTracker — recuperação de movimento preso', () => {
  const down = (t: TouchPointerTracker, id: number, x: number, y: number, role: Parameters<TouchPointerTracker['down']>[1]) =>
    t.down({ id, x, y, buttons: 1 }, role);
  const move = (t: TouchPointerTracker, id: number, x: number, y: number, adopt: 'stick' | 'look' | null = 'stick', buttons = 1) =>
    t.move({ id, x, y, buttons }, adopt);

  it('graça do cancelamento segura o vetor com o dedo parado por segundos, mas expira', () => {
    expect(POINTER_CANCEL_GRACE_MS).toBeGreaterThanOrEqual(2000);
    const t = new TouchPointerTracker();
    down(t, 1, 90, 300, 'stick'); move(t, 1, 90, 244);
    t.cancel(1, 1000);
    // Dedo firme e parado (sem pointermove): continua andando na graça.
    expect(t.poll(1000 + 2000).stick).toEqual({ x: 90, y: 244 });
    // Sem nenhum sinal depois da graça, libera (não anda sozinho para sempre).
    expect(t.poll(1000 + POINTER_CANCEL_GRACE_MS).stick).toBeNull();
  });

  it('dedo novo na zona substitui o órfão na hora, sem esperar a graça', () => {
    const t = new TouchPointerTracker();
    down(t, 1, 90, 300, 'stick'); move(t, 1, 90, 244);
    t.cancel(1, 1000); // cancelamento espúrio / up perdido
    // Jogador solta e toca de novo: o toque novo comanda imediatamente.
    expect(down(t, 2, 90, 320, 'stick').stick).toEqual({ x: 90, y: 320 });
    expect(move(t, 2, 90, 270).stick).toEqual({ x: 90, y: 270 });
    // Se o dedo antigo ainda estava na tela e mexe, vira reserva e assume
    // quando o novo soltar (nenhum dos dois fica morto).
    move(t, 1, 90, 250);
    expect(t.up({ id: 2, x: 90, y: 270, buttons: 0 }).stick).toEqual({ x: 90, y: 250 });
  });

  it('reserva que mexe substitui o principal órfão sem esperar a graça', () => {
    const t = new TouchPointerTracker();
    down(t, 1, 90, 300, 'stick'); move(t, 1, 90, 244);
    down(t, 2, 110, 320, 'stick');
    t.cancel(1, 1000);
    expect(move(t, 2, 110, 270).stick).toEqual({ x: 110, y: 270 });
  });

  it('toque que nasceu fora das zonas é adotado ao entrar na zona mexendo', () => {
    const t = new TouchPointerTracker();
    // Down engolido por overlay/faixa sem zona (ex.: topo esquerdo): 'other'.
    down(t, 1, 90, 40, 'other');
    expect(move(t, 1, 90, 250, 'stick').stick).toEqual({ x: 90, y: 250 });
    expect(move(t, 1, 90, 240, 'stick').stick).toEqual({ x: 90, y: 240 });
  });

  it('reuso de pointerId (down novo sem up) promove a reserva da zona', () => {
    const t = new TouchPointerTracker();
    down(t, 1, 90, 300, 'stick'); move(t, 1, 90, 244);
    down(t, 2, 110, 320, 'stick'); move(t, 2, 110, 270);
    // O id 1 reaparece como botão (up perdido + id reciclado pelo navegador):
    // a reserva tem que assumir, não ficar morta para sempre.
    expect(down(t, 1, 700, 330, 'button').stick).toEqual({ x: 110, y: 270 });
    expect(move(t, 2, 110, 250).stick).toEqual({ x: 110, y: 250 });
  });

  it('orphanAll (página oculta) segura o vetor na graça e expira sem sinal', () => {
    const t = new TouchPointerTracker();
    down(t, 1, 90, 300, 'stick'); move(t, 1, 90, 244);
    down(t, 2, 620, 330, 'jump');
    const hidden = t.orphanAll(5000);
    expect(hidden.stick).toEqual({ x: 90, y: 244 });
    expect(hidden.jump).toBe(false);
    expect(hidden.orphaned).toBe(true);
    // Voltou rápido e mexeu o dedo: retoma sem novo toque.
    expect(move(t, 1, 90, 250).stick).toEqual({ x: 90, y: 250 });
    // Oculta de novo e sem sinal: expira e libera.
    t.orphanAll(6000);
    expect(t.poll(6000 + POINTER_CANCEL_GRACE_MS).stick).toBeNull();
  });

  it('dedo da mira na tela é reportado (câmera não recentraliza por baixo dele)', () => {
    const t = new TouchPointerTracker();
    expect(down(t, 1, 620, 200, 'look').look).toBe(true);
    expect(move(t, 1, 660, 200, 'look').look).toBe(true);
    // Outro dedo em botão não derruba o estado da mira.
    expect(down(t, 2, 700, 330, 'button').look).toBe(true);
    expect(t.up({ id: 2, x: 700, y: 330, buttons: 0 }).look).toBe(true);
    expect(t.up({ id: 1, x: 660, y: 200, buttons: 0 }).look).toBe(false);
  });
});

describe('Joystick flutuante (Free Fire)', () => {
  it('base nasce onde o dedo toca, limitada à metade esquerda e à tela', () => {
    expect(floatingStickOrigin(200, 250, 800, 400)).toEqual({ x: 200, y: 250 });
    // Toque perto da borda: base inteira dentro da tela.
    expect(floatingStickOrigin(10, 390, 800, 400)).toEqual({ x: STICK_RADIUS + 6, y: 400 - STICK_RADIUS - 6 });
    // Toque no limite da zona não invade a área de mira.
    expect(floatingStickOrigin(360, 200, 800, 400).x).toBe(360);
    expect(floatingStickOrigin(500, 200, 800, 400).x).toBe(360);
  });

  it('tracker expõe a origem do dedo principal e renasce na reserva sem salto', () => {
    const t = new TouchPointerTracker();
    const down = t.down({ id: 1, x: 150, y: 280, buttons: 1 }, 'stick');
    expect(down.stickOrigin).toEqual({ x: 150, y: 280 });
    const moved = t.move({ id: 1, x: 150, y: 230, buttons: 1 }, 'stick');
    expect(moved.stick).toEqual({ x: 150, y: 230 });
    expect(moved.stickOrigin).toEqual({ x: 150, y: 280 }); // origem fixa no toque
    // Botão com o outro dedo não mexe na origem.
    expect(t.down({ id: 2, x: 700, y: 330, buttons: 1 }, 'button').stickOrigin).toEqual({ x: 150, y: 280 });
    t.up({ id: 2, x: 700, y: 330, buttons: 0 });
    // Segundo dedo na zona vira reserva; ao soltar o principal, a base
    // renasce sob o dedo reserva (vetor zero, sem salto de direção).
    t.down({ id: 3, x: 110, y: 320, buttons: 1 }, 'stick');
    t.move({ id: 3, x: 110, y: 270, buttons: 1 }, 'stick');
    const promoted = t.up({ id: 1, x: 150, y: 230, buttons: 0 });
    expect(promoted.stick).toEqual({ x: 110, y: 270 });
    expect(promoted.stickOrigin).toEqual({ x: 110, y: 270 });
    expect(t.up({ id: 3, x: 110, y: 270, buttons: 0 }).stickOrigin).toBeNull();
  });
});
