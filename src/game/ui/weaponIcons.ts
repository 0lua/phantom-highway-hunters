import { Cone, Crosshair, FlaskConical, Slice, Sparkles, type LucideIcon } from 'lucide-react';
import type { WeaponId } from '../sim/content';

// Ícones distintos e coerentes para as 5 armas (Fase 1). Antes: sal era uma
// chama, ferro e prata dividiam o mesmo ícone de mira e a estaca era um
// machado — impossível distinguir de relance no HUD/diário/inventário.
//   sal    -> Sparkles     (grãos de sal grosso espalhados)
//   ferro  -> Crosshair    (mira da pistola de ferro)
//   prata  -> Slice        (lâmina da faca de prata)
//   estaca -> Cone         (ponta afiada da estaca de madeira)
//   agua   -> FlaskConical (frasco consagrado de água benta)
export const weaponIcons: Record<WeaponId, LucideIcon> = {
  sal: Sparkles,
  ferro: Crosshair,
  prata: Slice,
  estaca: Cone,
  agua: FlaskConical,
};
