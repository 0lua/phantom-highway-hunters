import { useEffect, useState } from 'react';
import { GameScene } from './scene/Scene';
import { readPalette, type Palette } from './scene/palette';
import { useGame } from './store';
import { Menu, Controls, GameOverlays } from './ui/Menu';
import { HUD } from './ui/HUD';
import { Journal } from './ui/Journal';
import { TouchControls } from './ui/TouchControls';
import { OrientationNotice } from './ui/Orientation';
export default function Game() {
  const [palette, setPalette] = useState<Palette | null>(null);
  useEffect(() => { setPalette(readPalette()); useGame.getState().checkSave(); }, []);
  return <div className="game-root">{palette ? <GameScene palette={palette} /> : <div className="scene-loading"><span className="route-sign">13</span><p>Acendendo as luzes da estrada…</p></div>}<Menu /><HUD /><TouchControls /><Journal /><GameOverlays /><Controls /><OrientationNotice /></div>;
}
