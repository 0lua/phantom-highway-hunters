// Joystick flutuante estilo Free Fire: nasce onde o dedo toca na metade
// esquerda da tela. A zona do joystick ocupa esta fração da largura (o CSS
// de .touch-move-zone usa o mesmo valor) e o raio é o da base desenhada.
export const STICK_ZONE_FRACTION = .45;
export const STICK_RADIUS = 64;
const STICK_DEAD_ZONE = .07;
const STICK_RUN_AT = .94;
/**
 * Centro da base flutuante: onde o dedo tocou, limitado para a base caber
 * na tela e ficar na metade esquerda (não invadir a área de mira/botões).
 */
export function floatingStickOrigin(x: number, y: number, width: number, height: number, radius = STICK_RADIUS) {
  const minX = radius + 6;
  const maxX = Math.max(minX, width * STICK_ZONE_FRACTION);
  const minY = radius + 6;
  const maxY = Math.max(minY, height - radius - 6);
  return {
    x: Math.max(minX, Math.min(maxX, x)),
    y: Math.max(minY, Math.min(maxY, y)),
  };
}
export function joystickVector(dx: number, dy: number, radius = 56) {
  const rawX = dx / Math.max(1, radius);
  const rawY = dy / Math.max(1, radius);
  const length = Math.hypot(rawX, rawY);
  // Zona morta: dedo descansando no joystick não faz o personagem andar
  // devagar nem o carro rastejar/virar sozinho.
  if (length < STICK_DEAD_ZONE) return { forward: 0, strafe: 0, run: false };
  // Magnitude analógica reescalada: da zona morta até STICK_RUN_AT o empurrão
  // vai de 0 a 1 (andar devagar empurrando pouco); além disso é corrida
  // (a pé) / acelerador e direção cheios (dirigindo), sem salto de magnitude.
  const magnitude = Math.min(1, (length - STICK_DEAD_ZONE) / (STICK_RUN_AT - STICK_DEAD_ZONE));
  const strafe = rawX / length * magnitude;
  const forward = -rawY / length * magnitude;
  return { forward, strafe, run: length > STICK_RUN_AT };
}
export function mergeMoveInput(keyForward: number, keyStrafe: number, touchForward: number, touchStrafe: number) {
  const forward = Math.max(-1, Math.min(1, keyForward + touchForward));
  const strafe = Math.max(-1, Math.min(1, keyStrafe + touchStrafe));
  const length = Math.hypot(forward, strafe);
  return length > 1 ? { forward: forward / length, strafe: strafe / length } : { forward, strafe };
}
/**
 * Dirigindo, acelerador e direção são eixos independentes: normalizar o
 * vetor (como a pé) cortava o acelerador para 71% ao virar tudo, e o carro
 * perdia força justamente na curva.
 */
export function mergeDriveInput(keyForward: number, keyStrafe: number, touchForward: number, touchStrafe: number) {
  return {
    forward: Math.max(-1, Math.min(1, keyForward + touchForward)),
    strafe: Math.max(-1, Math.min(1, keyStrafe + touchStrafe)),
  };
}
// --- Fase 1: olhar ao redor (a pé e dirigindo) ---
// Sensibilidade do arraste de mira no toque (radianos por pixel arrastado).
// ~250 px de arraste giram ~126°: virar para trás num swipe só, sem a mira
// ficar nervosa em ajustes curtos. Pitch um pouco menor que o yaw.
export const TOUCH_LOOK_SENSITIVITY = { yaw: .0060, pitch: .0040 };
export const PITCH_LIMITS = { min: -.25, max: .7 };
// Dirigindo, o arraste não gira o carro: ele desloca a câmera ao redor do
// carro (offset de yaw/pitch), limitado para não perder a estrada de vista.
export const CAMERA_OFFSET_LIMITS = { yaw: 2.4, pitchMin: -.35, pitchMax: .6 };
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
/** A pé: arrastar gira o olhar do personagem. */
export function lookDrag(yaw: number, pitch: number, dx: number, dy: number) {
  return {
    yaw: yaw - dx * TOUCH_LOOK_SENSITIVITY.yaw,
    pitch: clamp(pitch + dy * TOUCH_LOOK_SENSITIVITY.pitch, PITCH_LIMITS.min, PITCH_LIMITS.max),
  };
}
/** Dirigindo: arrastar desloca a câmera ao redor do carro, com limites. */
export function cameraOffsetDrag(offsetYaw: number, offsetPitch: number, dx: number, dy: number) {
  return {
    yaw: clamp(offsetYaw - dx * TOUCH_LOOK_SENSITIVITY.yaw, -CAMERA_OFFSET_LIMITS.yaw, CAMERA_OFFSET_LIMITS.yaw),
    pitch: clamp(offsetPitch + dy * TOUCH_LOOK_SENSITIVITY.pitch, CAMERA_OFFSET_LIMITS.pitchMin, CAMERA_OFFSET_LIMITS.pitchMax),
  };
}
/** Ao soltar o arraste, o offset da câmera volta suavemente para trás do carro. */
export function decayCameraOffset(offsetYaw: number, offsetPitch: number, dt: number, rate = 1.6) {
  const k = Math.exp(-rate * Math.max(0, dt));
  const yaw = offsetYaw * k; const pitch = offsetPitch * k;
  return { yaw: Math.abs(yaw) < .001 ? 0 : yaw, pitch: Math.abs(pitch) < .001 ? 0 : pitch };
}

// --- Correção: travamento ao trocar de arma (multi-toque) ---
// Antes cada zona guardava UM pointerId e os handlers viviam no elemento da
// zona: segurar o joystick e tocar Arma/HUD com o outro dedo podia gerar
// pointercancel/perda de captura do ponteiro do joystick (gesto do navegador,
// palma, overlay, rerender), o input era zerado e NENHUM pointermove seguinte
// era aceito (id desconhecido / stickId preso) — o dedo continuava na tela,
// mas o personagem não andava até soltar e tocar de novo. O mesmo valia para
// um segundo dedo na zona quando o primeiro soltava, e para pointerdown
// engolido por overlay/remontagem.
//
// Esta máquina pura (sem React/DOM) rastreia TODOS os ponteiros de toque:
// - dedo de botão (Arma, HUD, Atirar...) nunca rouba joystick/mira nem zera
//   o input ao descer/subir/cancelar;
// - cancelamento/perda de captura do joystick ou da mira NÃO zera o input na
//   hora: segura o último vetor por uma janela de graça e, se o dedo continua
//   na tela, o próximo pointermove com botão pressionado re-adquire o papel
//   sem exigir soltar e tocar de novo (mesmo depois da janela, enquanto o
//   slot estiver livre — basta mexer o dedo);
// - segundo dedo na mesma zona fica de reserva e assume na hora se o
//   principal soltar, sem exigir novo toque;
// - pointermove de ponteiro desconhecido com botão pressionado dentro da
//   zona (down engolido/remontagem/retomada com o dedo já na tela) é adotado;
//   ponteiro que nasceu em botão/HUD é conhecido e nunca é adotado ao deslizar.
// Correção 2 ("às vezes para, às vezes volta"): graça longa p/ dedo parado,
// órfão nunca bloqueia dedo novo/reserva que mexe, toque nascido fora das
// zonas é adotado ao entrar nelas, reserva sempre promove (inclusive em
// reuso de pointerId) e orphanAll cobre página oculta.
export type TouchRole = 'stick' | 'look' | 'jump' | 'button' | 'other';
export type PointerSample = { id: number; x: number; y: number; buttons: number };
export type PointerOutcome = {
  /** Posição atual do dedo do joystick (inclusive durante a graça), ou null. */
  stick: { x: number; y: number } | null;
  /** Onde a base flutuante nasceu (down/adoção do dedo principal), ou null. */
  stickOrigin: { x: number; y: number } | null;
  /** Delta de mira deste evento (null se o evento não moveu a mira). */
  lookDelta: { dx: number; dy: number } | null;
  jump: boolean;
  /** Dedo da mira na tela (inclusive na graça): câmera não recentraliza. */
  look: boolean;
  /** Há ponteiro órfão segurando input; quem chama agenda poll() p/ expirar. */
  orphaned: boolean;
};
/**
 * Tempo segurando o último vetor após cancelamento/perda de captura.
 * Precisa ser generoso: segurando o joystick firme e parado, o navegador
 * NÃO emite pointermove — com graça curta (800 ms) um cancelamento espúrio
 * (palma, banner, gesto do sistema) fazia o personagem parar com o dedo
 * ainda na tela, e ele só voltava ao mexer o dedo ("às vezes para, às
 * vezes volta"). A graça continua sendo um timeout de segurança: sem
 * nenhum sinal ela expira e libera; dedo novo/reserva que mexe substitui
 * o órfão na hora, então ninguém fica andando sozinho sem poder retomar.
 */
export const POINTER_CANCEL_GRACE_MS = 2500;

type Tracked = {
  role: TouchRole; x: number; y: number;
  /** Origem do joystick flutuante deste dedo (down ou adoção). */
  originX: number; originY: number;
  /** true = é o dedo que comanda a zona (stick/look); false = reserva. */
  primary: boolean;
  /** Instante do cancelamento/perda de captura; null = contato normal. */
  orphanSince: number | null;
  /**
   * 'other' que nasceu com pointerdown fora das zonas (overlay/faixa sem
   * zona engoliu o down): ao mexer para dentro de uma zona, é adotado.
   * 'other' registrado a partir de move sobre botão/HUD não é adotável —
   * deslizar de um botão para a zona não vira joystick/mira.
   */
  adoptable: boolean;
};

export class TouchPointerTracker {
  private pointers = new Map<number, Tracked>();
  /** Papel lembrado de órfão cuja graça expirou, p/ re-adquirir ao mexer. */
  private remembered = new Map<number, 'stick' | 'look'>();

  private primaryOf(role: 'stick' | 'look'): Tracked | undefined {
    for (const p of this.pointers.values()) if (p.role === role && p.primary) return p;
    return undefined;
  }
  private promote(role: 'stick' | 'look') {
    if (this.primaryOf(role)) return;
    for (const p of this.pointers.values()) {
      if (p.role === role && p.orphanSince === null) {
        p.primary = true;
        // Reserva assumindo: a base renasce sob o dedo dela, sem salto de vetor.
        p.originX = p.x; p.originY = p.y;
        return;
      }
    }
  }
  /**
   * Órfão (cancelado, talvez sem dedo) nunca bloqueia dedo real: quem
   * desce/mexe na zona assume o papel e o órfão vira papel lembrado —
   * se ele ainda estiver na tela e mexer, volta como reserva.
   */
  private supersedeOrphan(role: 'stick' | 'look', exceptId: number) {
    for (const [id, p] of [...this.pointers]) {
      if (id !== exceptId && p.role === role && p.primary && p.orphanSince !== null) {
        this.pointers.delete(id);
        this.remembered.set(id, role);
      }
    }
  }
  private outcome(lookDelta: PointerOutcome['lookDelta'] = null): PointerOutcome {
    // Invariante: zona com reserva e sem principal promove na hora, venha
    // o principal de onde vier (up, cancelamento, reuso de pointerId...).
    this.promote('stick'); this.promote('look');
    const stick = this.primaryOf('stick');
    let jump = false; let orphaned = false;
    for (const p of this.pointers.values()) {
      if (p.role === 'jump' && p.orphanSince === null) jump = true;
      if (p.primary && p.orphanSince !== null) orphaned = true;
    }
    return { stick: stick ? { x: stick.x, y: stick.y } : null, stickOrigin: stick ? { x: stick.originX, y: stick.originY } : null, lookDelta, jump, look: !!this.primaryOf('look'), orphaned };
  }

  down(sample: PointerSample, role: TouchRole): PointerOutcome {
    this.remembered.delete(sample.id);
    // Toque novo na zona é contato real: substitui principal órfão sem
    // esperar a graça expirar (soltar e tocar de novo sempre funciona).
    if (role === 'stick' || role === 'look') this.supersedeOrphan(role, sample.id);
    const primary = (role === 'stick' || role === 'look') && !this.primaryOf(role);
    this.pointers.set(sample.id, { role, x: sample.x, y: sample.y, originX: sample.x, originY: sample.y, primary, orphanSince: null, adoptable: role === 'other' });
    return this.outcome();
  }

  /**
   * adoptRole: papel da zona sob o dedo neste move ('stick'/'look'), ou null
   * se o dedo está sobre botão/HUD/fora das zonas. Só serve para adotar
   * ponteiro desconhecido ou re-adquirir órfão; dedo conhecido mantém o papel.
   */
  move(sample: PointerSample, adoptRole: 'stick' | 'look' | null): PointerOutcome {
    const known = this.pointers.get(sample.id);
    if (!known) {
      const rememberedRole = this.remembered.get(sample.id);
      const role = rememberedRole ?? adoptRole;
      // Sem botão pressionado é só hover/eco: não adota. Sobre botão/HUD
      // (adoptRole null e sem papel lembrado) também não — registra como
      // 'other' para deslizar para dentro da zona não virar joystick/mira.
      if (sample.buttons === 0) return this.outcome();
      if (!role) { this.pointers.set(sample.id, { role: 'other', x: sample.x, y: sample.y, originX: sample.x, originY: sample.y, primary: false, orphanSince: null, adoptable: false }); return this.outcome(); }
      this.remembered.delete(sample.id);
      this.supersedeOrphan(role, sample.id);
      const primary = !this.primaryOf(role);
      this.pointers.set(sample.id, { role, x: sample.x, y: sample.y, originX: sample.x, originY: sample.y, primary, orphanSince: null, adoptable: false });
      // Adoção/re-aquisição não gera delta de mira (evita salto de câmera).
      return this.outcome();
    }
    if (known.orphanSince !== null) {
      if (sample.buttons === 0) { // dedo realmente saiu: libera de vez
        this.pointers.delete(sample.id);
        if (known.role === 'stick' || known.role === 'look') this.promote(known.role);
        return this.outcome();
      }
      // Dedo continua na tela: re-adquire o papel na hora, sem novo toque.
      // Se uma reserva já assumiu o slot, este vira reserva.
      known.orphanSince = null;
      if ((known.role === 'stick' || known.role === 'look') && !known.primary) this.promote(known.role);
      known.x = sample.x; known.y = sample.y;
      return this.outcome();
    }
    // Toque que nasceu fora das zonas (down engolido por overlay/faixa sem
    // zona) e mexeu para dentro de uma: adota o papel da zona. Botão/HUD
    // nunca entra aqui (papel 'button', ou 'other' não-adotável).
    if (known.role === 'other' && known.adoptable && adoptRole && sample.buttons !== 0) {
      this.supersedeOrphan(adoptRole, sample.id);
      known.role = adoptRole; known.adoptable = false;
      known.primary = !this.primaryOf(adoptRole);
      known.x = sample.x; known.y = sample.y;
      known.originX = sample.x; known.originY = sample.y;
      return this.outcome();
    }
    // Reserva que mexe é dedo real: substitui principal órfão na hora.
    if ((known.role === 'stick' || known.role === 'look') && !known.primary) {
      this.supersedeOrphan(known.role, sample.id);
      if (!this.primaryOf(known.role)) { known.primary = true; known.originX = sample.x; known.originY = sample.y; }
    }
    const dx = sample.x - known.x; const dy = sample.y - known.y;
    known.x = sample.x; known.y = sample.y;
    return this.outcome(known.role === 'look' && known.primary ? { dx, dy } : null);
  }

  /** Soltar de verdade: remove e promove a reserva da zona, se houver. */
  up(sample: PointerSample): PointerOutcome {
    const known = this.pointers.get(sample.id);
    this.remembered.delete(sample.id);
    if (known) {
      this.pointers.delete(sample.id);
      if (known.primary && (known.role === 'stick' || known.role === 'look')) this.promote(known.role);
    }
    return this.outcome();
  }

  /**
   * pointercancel / lostpointercapture: NÃO zera joystick/mira na hora.
   * O dedo pode continuar na tela (multi-toque, gesto espúrio); o último
   * vetor fica segurado até poll() expirar a graça ou um move re-adquirir.
   * Botão/pulo cancelados encerram na hora (não seguram estado).
   */
  cancel(id: number, now: number): PointerOutcome {
    const known = this.pointers.get(id);
    if (!known || known.orphanSince !== null) return this.outcome();
    if (known.role === 'stick' || known.role === 'look') {
      if (known.primary) known.orphanSince = now;
      else this.pointers.delete(id); // reserva cancelada: só sai da fila
    } else {
      this.pointers.delete(id);
    }
    return this.outcome();
  }

  /** Expira órfãos cuja graça acabou; lembra o papel p/ re-adquirir ao mexer. */
  poll(now: number): PointerOutcome {
    for (const [id, p] of [...this.pointers]) {
      if (p.orphanSince === null || now - p.orphanSince < POINTER_CANCEL_GRACE_MS) continue;
      this.pointers.delete(id);
      if (p.role === 'stick' || p.role === 'look') {
        this.remembered.set(id, p.role);
        if (p.primary) this.promote(p.role);
      }
    }
    return this.outcome();
  }

  /**
   * Página oculta (troca de app, chamada, aba suspensa): contato nenhum é
   * confiável. Principais viram órfãos com graça (voltar rápido e mexer o
   * dedo retoma; sem sinal, poll() expira e libera) e o resto encerra.
   */
  orphanAll(now: number): PointerOutcome {
    for (const [id, p] of [...this.pointers]) {
      if ((p.role === 'stick' || p.role === 'look') && p.primary) {
        if (p.orphanSince === null) p.orphanSince = now;
      } else {
        this.pointers.delete(id);
      }
    }
    return this.outcome();
  }

  clear(): PointerOutcome {
    this.pointers.clear(); this.remembered.clear();
    return this.outcome();
  }
}
