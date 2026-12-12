import { Activity, BookOpen, ChevronRight, Compass, Crosshair, Flashlight, Heart, MapPin, Pause, Shield, CarFront, Coffee, HeartHandshake } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useGame } from '../store';
import { CASES, WEAPONS, WEAPON_ORDER, distance, locationAt } from '../sim/content';
import { caseClues, equipWeapon, nearbyInteraction, speedKmh, toggleFlashlight } from '../sim/engine';
import { CountyMap } from './Journal';
import { weaponIcons } from './weaponIcons';
export function HUD() {
  useGame(g => g.revision);
  const aimLocked = useGame(g => g.aimLocked);
  const g = useGame.getState(); const s = g.sim;
  if (s.mode === 'menu' || s.mode === 'dead') return null;
  const c = CASES[s.activeCase]; const clueCount = caseClues(s, s.activeCase); const interaction = nearbyInteraction(s);
  const hours = String(Math.floor(s.hour)).padStart(2, '0'); const mins = String(Math.floor((s.hour % 1) * 60)).padStart(2, '0');
  return <div className="hud">
    <header className="hud-top"><div className="hud-location"><Compass /><div><span>CONDADO DE ASHWOOD</span><strong>{locationAt(s.player)}</strong></div></div><div className="hud-compass"><span>O</span><i /><span>N</span><i /><strong>13</strong><i /><span>L</span><i /><span>S</span></div><div className="hud-time"><span>{s.weather === 'chuva' ? 'CHUVA' : 'NEBLINA'} · {s.hour >= 18 || s.hour < 6 ? 'NOITE' : 'DIA'}</span><strong>{hours}:{mins}</strong><Button variant="gameGhost" size="icon" aria-label="Pausar jogo" onClick={g.pause}><Pause /></Button></div></header>
    <div className="hud-quest"><span className="hud-eyebrow"><i />{s.completed.length === 3 ? 'TODOS OS CASOS ENCERRADOS' : 'CASO EM ANDAMENTO'}</span><h2>{c?.title}</h2><div className="quest-objective"><span className="objective-box">{clueCount === 3 ? <Crosshair size={13} /> : <MapPin size={13} />}</span><span>{clueCount === 3 ? 'Elimine a entidade com a arma correta' : `Investigue ${c?.location ?? 'o condado'}`}</span></div><div className="quest-progress"><span>{clueCount} / 3 pistas</span><span>{c ? Math.round(distance(s.player, c)) : 0} m <ChevronRight size={12} /></span></div><div className="clue-progress">{[0, 1, 2].map(n => <i key={n} className={n < clueCount ? 'complete' : ''} />)}</div></div>
    {/* Mira central: discreta no modo livre, forte no modo travado (o tiro
        vai para o centro dela). */}
    {s.mode === 'playing' && <div className={aimLocked ? 'crosshair crosshair-locked' : 'crosshair'} aria-hidden="true"><i /><i /></div>}
    {s.notice && s.time < s.noticeUntil && <div className="game-notice"><BookOpen size={16} /><span>{s.notice}</span></div>}
    {s.partnerSpeech && s.time < s.partnerSpeechUntil && s.mode === 'playing' && <div className="partner-subtitle" role="status"><HeartHandshake size={15} /><span>{s.partnerSpeech}</span></div>}
    {s.npcSpeech && s.time < s.npcSpeechUntil && s.mode === 'playing' && !(s.partnerSpeech && s.time < s.partnerSpeechUntil) && <div className="partner-subtitle" role="status"><span>{s.npcSpeech}</span></div>}
    {interaction && s.mode === 'playing' && <div className="interaction-prompt"><kbd>E</kbd><span>{interaction}</span>{interaction.includes('diner') ? <Coffee size={18} /> : interaction.includes('carro') ? <CarFront size={18} /> : interaction.includes('policial') ? <Shield size={18} /> : interaction.includes('parceira') ? <HeartHandshake size={18} /> : <Flashlight size={18} />}</div>}
    <footer className="hud-bottom"><div className="health-panel"><div className="health-title"><Heart size={16} /><span>JACK MERCER</span><strong>{Math.ceil(s.health)}<small>/100</small></strong></div><div className="health-segments">{Array.from({ length: 10 }, (_, i) => <i key={i} className={s.health > i * 10 ? 'filled' : ''} />)}</div><div className="hud-tools"><Button variant="gameGhost" size="sm" disabled={s.driving} onClick={() => { toggleFlashlight(s); g.refresh(); }} title="Lanterna · F" className={s.flashlight ? 'tool-active' : ''}><Flashlight /><kbd>F</kbd></Button><Button variant="gameGhost" size="sm" onClick={g.toggleJournal} title="Diário de caça · Tab"><BookOpen /><kbd>TAB</kbd></Button><span><Shield size={12} />{s.saltCount}</span></div></div>
      <div className="weapon-panel"><div className="weapon-selection">{WEAPON_ORDER.map((w, i) => { const Icon = weaponIcons[w]; return <Button key={w} variant="weapon" disabled={s.driving} className={s.weapon === w ? 'selected' : ''} aria-label={`Equipar ${WEAPONS[w].name}`} title={`${WEAPONS[w].name} · ${i + 1}`} onPointerDown={e => { e.preventDefault(); e.stopPropagation(); if (equipWeapon(s, w)) g.refresh(); }}><Icon /><small>{i + 1}</small></Button>; })}</div><div className="ammo-row"><div><span>{WEAPONS[s.weapon].name}</span><small>{s.reload > 0 ? 'RECARREGANDO…' : WEAPONS[s.weapon].short}</small></div><strong>{WEAPONS[s.weapon].melee ? '∞' : String(s.ammo[s.weapon]).padStart(2, '0')}{!WEAPONS[s.weapon].melee && <small> / {s.reserve[s.weapon]}</small>}</strong></div></div>
      <div className="emf-panel"><div className="emf-heading"><Activity size={15} /><span>DETECTOR EMF</span><i className={s.emf > .5 ? 'danger-light' : 'live-light'} /></div><div className="emf-meter">{Array.from({ length: 16 }, (_, i) => <i className={s.emf * 16 >= i + 1 ? 'active' : ''} key={i} />)}</div><div className="emf-caption"><span>{s.emf > .7 ? 'ATIVIDADE INTENSA' : s.emf > .25 ? 'SINAL DETECTADO' : 'SEM ATIVIDADE'}</span><strong>{(s.emf * 5).toFixed(1)} <small>mG</small></strong></div></div>
      <div className="radar-panel"><CountyMap small /><span>ASHWOOD · ROTA 13</span></div>
    </footer>{s.driving && <div className="speedometer"><CarFront size={20} /><strong>{speedKmh(s.car.speed)}<small>km/h · {s.car.speed < -.5 ? 'RÉ' : s.car.speed > .5 ? 'D' : 'N'}</small></strong></div>}
  </div>;
}
