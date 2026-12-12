// Vibe de dupla: diretor de voz (cooldowns/sem spam), gatilhos contextuais
// no engine e presença próxima com gesto — regressão do pedido do Paulo.
import { describe, expect, it } from 'vitest';
import {
  createPartner, partnerSpeechDuration, partnerTalkLine, stepPartner,
  tryPartnerEventLine, PARTNER_EVENT_LINES, PARTNER_VOICE_GAP,
  type PartnerContext,
} from './partner';
import { createGame, fire, interact, step } from './engine';
import { CASES } from './content';

const DT = 1 / 60;
const still = { forward: 0, strafe: 0, run: false, jump: false, yaw: 0 };
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);

function ctx(player: { x: number; z: number; yaw?: number },
  extra: Partial<PartnerContext> = {}): PartnerContext {
  return {
    player: { yaw: 0, ...player }, driving: false,
    car: { x: 60, z: 60, yaw: 0 }, monsters: [], ...extra,
  };
}

describe('Diretor de voz da dupla', () => {
  it('fala contextual gira as falas e respeita o cooldown do evento', () => {
    const npc = createPartner();
    expect(tryPartnerEventLine(npc, 'entrar-carro', 0)).toBe(PARTNER_EVENT_LINES['entrar-carro'][0]);
    // Entrar/sair repetido não vira spam.
    expect(tryPartnerEventLine(npc, 'entrar-carro', 5)).toBeNull();
    expect(tryPartnerEventLine(npc, 'entrar-carro', 49)).toBeNull();
    expect(tryPartnerEventLine(npc, 'entrar-carro', 51)).toBe(PARTNER_EVENT_LINES['entrar-carro'][1]);
  });

  it('respiro global segura fala ambiente, mas monstro/pista furam', () => {
    const npc = createPartner();
    expect(tryPartnerEventLine(npc, 'sair-carro', 100)).not.toBeNull();
    expect(tryPartnerEventLine(npc, 'assombrado', 100 + PARTNER_VOICE_GAP - 1)).toBeNull();
    expect(tryPartnerEventLine(npc, 'monstro', 104)).not.toBeNull(); // forte fura
    // ...mas não corta a fala recém-dita por outra de prioridade menor.
    expect(tryPartnerEventLine(npc, 'pista', 105)).toBeNull();
    expect(tryPartnerEventLine(npc, 'pista', 109)).not.toBeNull();
    expect(tryPartnerEventLine(npc, 'assombrado', 109 + PARTNER_VOICE_GAP)).not.toBeNull();
  });

  it('conversa pelo E sempre fala e conta para o respiro', () => {
    const npc = createPartner();
    expect(tryPartnerEventLine(npc, 'monstro', 0)).not.toBeNull();
    const line = partnerTalkLine(npc, 1); // pedido explícito: sem trava
    expect(line).toContain('Parceira:');
    expect(npc.talks).toBe(1);
    expect(tryPartnerEventLine(npc, 'entrar-carro', 3)).toBeNull(); // respiro
  });

  it('todas as falas são curtas, em pt-BR e da parceira; legenda dura o bastante', () => {
    for (const lines of Object.values(PARTNER_EVENT_LINES)) {
      expect(lines.length).toBeGreaterThanOrEqual(2);
      for (const line of lines) {
        expect(line.startsWith('Parceira: "')).toBe(true);
        expect(line.length).toBeLessThan(110);
        expect(partnerSpeechDuration(line)).toBeGreaterThan(3);
        expect(partnerSpeechDuration(line)).toBeLessThanOrEqual(5.5);
      }
    }
  });
});

describe('Gatilhos contextuais no jogo', () => {
  it('entrar e sair do carro rende fala dela na legenda, sem roubar o aviso', () => {
    const s = createGame(); s.mode = 'playing';
    s.player.x = s.car.x + 2; s.player.z = s.car.z; // junto ao carro
    s.partner.x = s.player.x + 1.8; s.partner.z = s.player.z;
    interact(s);
    expect(s.driving).toBe(true);
    expect(s.notice).toContain('Motor ligado');
    expect(s.partnerSpeech).toBe(PARTNER_EVENT_LINES['entrar-carro'][0]);
    expect(s.partnerSpeechUntil).toBeGreaterThan(s.time);
    s.time += 60; // cooldowns vencidos
    interact(s); // desce (carro parado)
    expect(s.driving).toBe(false);
    expect(s.partnerSpeech).toBe(PARTNER_EVENT_LINES['sair-carro'][0]);
  });

  it('pista encontrada rende comentário dela junto do aviso da pista', () => {
    const clue = CASES[0]?.clues[0];
    if (!clue) throw new Error('sem pista no caso 0');
    const s = createGame(); s.mode = 'playing';
    s.player.x = clue.x + 2; s.player.z = clue.z;
    s.partner.x = clue.x + 3.5; s.partner.z = clue.z;
    s.car.x = 200; s.car.z = 200;
    interact(s);
    expect(s.clues).toContain(clue.id);
    expect(s.notice).toContain('Pista encontrada');
    expect(s.partnerSpeech).toBe(PARTNER_EVENT_LINES.pista[0]);
  });

  it('caso encerrado rende a fala de vitória da dupla', () => {
    const s = createGame(); s.mode = 'playing';
    const target = s.monsters.find(m => m.caseId === 0);
    if (!target) throw new Error('sem monstro do caso 0');
    s.clues = CASES[0]?.clues.map(c => c.id) ?? [];
    target.health = 1; target.visible = true;
    target.x = s.player.x; target.z = s.player.z - 5; // à frente (yaw PI)
    s.weapon = 'sal';
    expect(fire(s, Math.PI)).toBe(true);
    expect(s.completed).toContain(0);
    expect(s.partnerSpeech).toBe(PARTNER_EVENT_LINES.caso[0]);
  });

  it('monstro perto: fala uma vez e só repete depois de afastar e voltar', () => {
    const s = createGame(); s.mode = 'playing';
    const monster = s.monsters[0];
    if (!monster) throw new Error('sem monstro');
    for (const m of s.monsters) { m.x = 300; m.z = 300; }
    monster.x = s.player.x + 10; monster.z = s.player.z; monster.visible = true;
    step(s, still, DT);
    expect(s.partnerSpeech).toBe(PARTNER_EVENT_LINES.monstro[0]);
    // Continua perto por um tempo: sem repetir (histerese + cooldown).
    s.partnerSpeech = '';
    for (let i = 0; i < 60 * 5; i++) { monster.x = s.player.x + 10; monster.z = s.player.z; step(s, still, DT); }
    expect(s.partnerSpeech).toBe('');
    // Afasta (>26 m, rearma), passa o cooldown e volta: fala de novo.
    monster.x = s.player.x + 60;
    step(s, still, DT);
    s.time += 60;
    monster.x = s.player.x + 10; monster.z = s.player.z;
    step(s, still, DT);
    expect(s.partnerSpeech).toBe(PARTNER_EVENT_LINES.monstro[1]);
  });

  it('entrar em lugar assombrado rende sussurro; sair e voltar respeita cooldown', () => {
    const s = createGame(); s.mode = 'playing';
    for (const m of s.monsters) { m.x = 300; m.z = 300; }
    s.player.x = -65; s.player.z = -195; // dentro da casa assombrada
    s.partner.x = -63; s.partner.z = -195;
    step(s, still, DT);
    expect(s.partnerSpeech).toBe(PARTNER_EVENT_LINES.assombrado[0]);
    s.partnerSpeech = '';
    s.player.x = 0; s.player.z = 20; step(s, still, DT); // sai: rearma
    s.player.x = -65; s.player.z = -195; step(s, still, DT); // volta já: cooldown segura
    expect(s.partnerSpeech).toBe('');
  });

  it('amanhecer e anoitecer rendem fala; spawn à noite não dispara sozinho', () => {
    const s = createGame(); s.mode = 'playing';
    for (const m of s.monsters) { m.x = 300; m.z = 300; }
    step(s, still, DT); // 19h30: só calibra
    expect(s.partnerSpeech).toBe('');
    s.hour = 5.9999; step(s, still, DT); // cruza as 6h
    expect(s.partnerSpeech).toBe(PARTNER_EVENT_LINES.amanhecer[0]);
    s.time += 400; s.hour = 17.9999; step(s, still, DT); // cruza as 18h
    expect(s.partnerSpeech).toBe(PARTNER_EVENT_LINES.anoitecer[0]);
  });
});

describe('Presença de dupla e gesto', () => {
  it('parada ao lado no início: mantém a pose lado a lado e espia o Mercer', () => {
    const npc = createPartner();
    const player = { x: 5, z: 20, yaw: Math.PI };
    for (let i = 0; i < 60 * 3; i++) stepPartner(npc, ctx(player, { car: { x: -4.8, z: 15, yaw: Math.PI } }), DT);
    expect(npc.moving).toBe(false);
    expect(dist(npc, player)).toBeLessThan(2.2); // não se afastou da pose
    // Corpo na direção dele (diner), não encarando ele de frente...
    const yawDelta = Math.abs(Math.atan2(Math.sin(npc.yaw - Math.PI), Math.cos(npc.yaw - Math.PI)));
    expect(yawDelta).toBeLessThan(.7);
    // ...e a cabeça virada um tanto para ele.
    expect(Math.abs(npc.headYaw)).toBeGreaterThan(.1);
    expect(Math.abs(npc.headYaw)).toBeLessThanOrEqual(.65);
    expect(npc.alert).toBeLessThan(.1);
  });

  it('andando, fica ao lado/atrás próximo (slot de dupla, não a 3 m)', () => {
    const npc = createPartner();
    const player = { x: 0, z: 0, yaw: 0 };
    npc.x = 1.3; npc.z = -1.8; npc.prevPlayerX = 0; npc.prevPlayerZ = 0;
    for (let i = 0; i < 60 * 6; i++) {
      player.z += 1.7 * DT;
      stepPartner(npc, ctx(player), DT);
    }
    expect(dist(npc, player)).toBeLessThan(3.2);
    expect(dist(npc, player)).toBeGreaterThan(1); // sem empilhar
    expect(Math.abs(npc.x - player.x)).toBeGreaterThan(.5); // ao lado, não na nuca
  });

  it('monstro perto: alerta sobe, corpo e cabeça encaram a criatura', () => {
    const npc = createPartner();
    const player = { x: 0, z: 0, yaw: 0 };
    npc.x = 2.6; npc.z = 0; npc.prevPlayerX = 0; npc.prevPlayerZ = 0;
    const monster = { x: 2.6, z: 9, health: 50, visible: true };
    for (let i = 0; i < 90; i++) stepPartner(npc, ctx(player, { monsters: [monster] }), DT);
    expect(npc.alert).toBeGreaterThan(.8);
    expect(Math.abs(Math.atan2(Math.sin(npc.yaw), Math.cos(npc.yaw)))).toBeLessThan(.25); // olhando +z
    // Monstro some: o alerta relaxa sozinho.
    monster.visible = false;
    for (let i = 0; i < 120; i++) stepPartner(npc, ctx(player, { monsters: [monster] }), DT);
    expect(npc.alert).toBeLessThan(.15);
  });

  it('fala com foco gera gesto temporário (inclinação leve) e depois relaxa', () => {
    const npc = createPartner();
    const player = { x: 0, z: 0, yaw: 0 };
    npc.x = 2.6; npc.z = 0; npc.prevPlayerX = 0; npc.prevPlayerZ = 0;
    expect(tryPartnerEventLine(npc, 'pista', 0, { x: 2.6, z: 6 })).not.toBeNull();
    for (let i = 0; i < 30; i++) stepPartner(npc, ctx(player), DT);
    expect(npc.alert).toBeGreaterThan(.2);
    expect(npc.alert).toBeLessThan(.6); // gesto, não pânico
    for (let i = 0; i < 60 * 4; i++) stepPartner(npc, ctx(player), DT);
    expect(npc.alert).toBeLessThan(.1);
  });
});
