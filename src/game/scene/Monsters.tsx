// Fase 3 — fantasma, espírito e possuído remodelados (antes: um cone com
// dois olhos para os três). Cada um com silhueta própria:
//  · fantasma: homem triste translúcido de camisa e gravata frouxa,
//    flutuando em névoa ciano (Ghost.tsx, referência do dono);
//  · espírito: a MESMA criatura do fantasma (correção do dono) — mesmo
//    corpo/rosto, só com correntes no peito e o sino na mão (Ghost.tsx);
//  · possuído: brutamontes de regata vermelha, olhos totalmente negros com
//    fumacinha vermelha, cabeça torta em espasmos (Possessed.tsx).
import { forwardRef, useImperativeHandle, useRef } from 'react';
import type { Sim } from '../sim/engine';
import type { Palette } from './palette';
import { useGame } from '../store';
import { Werewolf, type CreatureRigHandle } from './Werewolf';
import { Vampire } from './Vampire';
import { Ghost } from './Ghost';
import { Possessed } from './Possessed';

export type MonstersHandle = { draw: (s: Sim) => void };

// Cada rig recebe o monstro e nasce posicionado nele: antes o grupo nascia
// na origem (0,0 — estrada em frente ao diner) e só o draw() do frame
// seguinte colocava a criatura no lugar; qualquer frame sem draw deixava
// um monstro parado/empilhado na parceira perto do diner, com EMF zerado
// (a simulação estava longe) — print do Paulo de 2026-12-11.

export const Monsters = forwardRef<MonstersHandle, { palette: Palette }>(function Monsters({ palette: p }, ref) {
  const sim = useGame(g => g.sim); const rigs = useRef<Record<number, CreatureRigHandle | null>>({});
  useImperativeHandle(ref, () => ({ draw(s) { for (const m of s.monsters) rigs.current[m.id]?.draw(m); } }), []);
  return <>{sim.monsters.map(m => {
    const setRef = (rig: CreatureRigHandle | null) => { rigs.current[m.id] = rig; };
    if (m.kind === 'lobisomem') return <Werewolf key={m.id} ref={setRef} monster={m} palette={p} />;
    if (m.kind === 'vampiro') return <Vampire key={m.id} ref={setRef} monster={m} palette={p} />;
    if (m.kind === 'fantasma') return <Ghost key={m.id} ref={setRef} monster={m} palette={p} />;
    if (m.kind === 'espirito') return <Ghost key={m.id} ref={setRef} monster={m} palette={p} spirit />;
    return <Possessed key={m.id} ref={setRef} monster={m} palette={p} />;
  })}</>;
});
