import { describe, expect, it } from 'vitest';
import { WEAPON_ORDER } from '../sim/content';
import { weaponIcons } from './weaponIcons';

describe('Ícones das armas', () => {
  it('cada uma das 5 armas tem um ícone próprio, sem repetições', () => {
    const icons = WEAPON_ORDER.map(w => weaponIcons[w]);
    expect(icons).toHaveLength(5);
    expect(new Set(icons).size).toBe(5);
    for (const icon of icons) expect(icon).toBeTruthy();
  });
});
