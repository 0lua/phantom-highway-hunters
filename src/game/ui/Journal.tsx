import { useEffect, useState } from 'react';
import { BookOpen, X, Map, Backpack, Skull, Crosshair, Circle, Coffee, Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useGame, type JournalTab } from '../store';
import { BESTIARY, CASES, LOCATIONS, WEAPONS, WEAPON_ORDER } from '../sim/content';
import { equipWeapon, laySalt } from '../sim/engine';
import { weaponIcons } from './weaponIcons';
import { Quests } from './Quests';
import { identidade } from '@/assets/identidade/config';
const tabs: { id: JournalTab; label: string; icon: typeof BookOpen }[] = [{ id: 'casos', label: 'Casos', icon: BookOpen }, { id: 'criaturas', label: 'Bestiário', icon: Skull }, { id: 'mapa', label: 'Mapa', icon: Map }, { id: 'inventario', label: 'Inventário', icon: Backpack }];

export function CountyMap({ small = false }: { small?: boolean }) {
  useGame(g => g.revision); const s = useGame.getState().sim;
  const mapX = (x: number) => 200 + x * .45; const mapZ = (z: number) => 220 + z * .45;
  return <svg viewBox="0 0 400 440" className={small ? 'mini-map' : 'county-map'} role="img" aria-label="Mapa do condado de Ashwood">
    <defs><pattern id={small ? 'mini-grid' : 'map-grid'} width="25" height="25" patternUnits="userSpaceOnUse"><path d="M 25 0 L 0 0 0 25" className="map-grid-line" fill="none" /></pattern></defs>
    <rect width="400" height="440" fill={`url(#${small ? 'mini-grid' : 'map-grid'})`} />
    <path d="M200 10V430 M25 341H375" className="map-road" fill="none" />
    <path d="M200 222H191 M200 180H216 M200 132H171 M200 284H229" className="map-side-road" fill="none" />
    {!small && <><text x="214" y="36" className="map-label">N</text><text x="216" y="415" className="map-label">S</text><text x="166" y="68" className="map-route">ROTA 13</text></>}
    {LOCATIONS.map(l => {
      const c = CASES.find(c => Math.hypot(c.x - l.x, c.z - l.z) < 5); const active = c?.id === s.activeCase;
      return <g key={l.id} transform={`translate(${mapX(l.x)}, ${mapZ(l.z)})`}><circle r={small ? 3 : 5} className={active ? 'map-location active' : 'map-location'} />{active && <circle r={small ? 8 : 13} className="map-target" />}{!small && <text x={l.x < 0 ? -10 : 10} y={-9} textAnchor={l.x < 0 ? 'end' : 'start'} className="map-label">{l.name.replace('Diner ', '').replace('Cemitério de ', '').replace('Cidade de ', '').replace('Celeiro de ', '').replace('Motel ', '')}</text>}</g>;
    })}
    <g transform={`translate(${mapX(s.player.x)},${mapZ(s.player.z)}) rotate(${(-s.player.yaw * 180 / Math.PI) + 180})`}><path d="M0 -7 L-5 6 L0 3 L5 6Z" className="map-player" /></g>
  </svg>;
}
export function Journal() {
  const open = useGame(g => g.journal); const tab = useGame(g => g.journalTab); useGame(g => g.revision); const g = useGame.getState(); const s = g.sim;
  const [compact, setCompact] = useState(false); const [page, setPage] = useState(0);
  useEffect(() => {
    const media = window.matchMedia('(orientation: landscape) and (max-height: 500px)');
    const update = () => setCompact(media.matches); update(); media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => { setPage(0); }, [tab]);
  const creatures = Object.entries(BESTIARY);
  const pageCount = compact ? tab === 'casos' ? CASES.length : tab === 'criaturas' ? creatures.length : 1 : 1;
  const currentPage = Math.min(page, pageCount - 1);
  if (!open) return null;
  return <div className="modal-backdrop journal-backdrop"><section className="journal" role="dialog" aria-modal="true" aria-label="Diário de caça">
    <header className="journal-header"><div><span className="eyebrow">PERTENCE A JACK MERCER</span><h2>Diário de caça<span>Vol. XIII</span></h2></div><Button variant="journal" size="icon" aria-label="Fechar diário" onClick={g.toggleJournal}><X /></Button></header>
    <nav className="journal-tabs" aria-label="Seções do diário">{tabs.map(t => <Button key={t.id} variant="journal" className={tab === t.id ? 'selected' : ''} onClick={() => g.setTab(t.id)}><t.icon />{t.label}</Button>)}</nav>
    <div className="journal-content">
      {tab === 'casos' && <><div className="journal-section-title"><span>ARQUIVOS DO CONDADO</span><span>{s.completed.length} / 3 ENCERRADOS</span></div><Quests {...(compact ? { caseId: CASES[currentPage]?.id ?? 0 } : {})} />{!compact && identidade.cartazCasos && <img src={identidade.cartazCasos} alt="Cartaz dos casos do condado" className="identity-poster" />}</>}
      {tab === 'criaturas' && <><div className="journal-section-title"><span>O QUE VIVE NA ESCURIDÃO</span><span>{s.discovered.length} / {creatures.length} IDENTIFICADOS</span></div>{(compact ? creatures.slice(currentPage, currentPage + 1) : creatures).map(([kind, creature]) => <article key={kind} className="bestiary-entry"><Skull className="bestiary-icon" size={38} /><div><span className="case-label">{s.discovered.includes(kind as keyof typeof BESTIARY) ? 'OBSERVAÇÃO CONFIRMADA' : 'REGISTRO AINDA INCOMPLETO'}</span><h3>{s.discovered.includes(kind as keyof typeof BESTIARY) ? creature.name : 'Entidade desconhecida'}</h3>{s.discovered.includes(kind as keyof typeof BESTIARY) ? <><p>{creature.notes}</p><p className="behavior">{creature.behavior}</p><strong className="weakness">FRAQUEZA: {creature.weakness.map(w => WEAPONS[w].name).join(' / ')}</strong></> : <p>Há páginas que só a estrada pode preencher.</p>}</div></article>)}</>}
      {tab === 'mapa' && <div className="map-page"><div><span className="case-label">MAPA RODOVIÁRIO · 1987</span><h3>Condado de Ashwood</h3><CountyMap /><div className="map-legend"><span><i className="legend-you" />Jack Mercer</span><span><i className="legend-case" />Caso ativo</span><span><Coffee size={14} />Última Parada</span></div></div><aside className="map-case"><span className="case-label">DESTINO MARCADO</span><h3>{CASES[s.activeCase]?.title}</h3><p>{CASES[s.activeCase]?.location}</p><span className="map-handwriting">Não fique na estrada depois que o rádio começar a chiar.</span></aside></div>}
      {tab === 'inventario' && <><div className="journal-section-title"><span>NO PORTA-MALAS</span><span>PREPARADO PARA A NOITE</span></div><div className="inventory-list">{WEAPON_ORDER.map((w, i) => { const Icon = weaponIcons[w]; return <article key={w} className="inventory-entry"><Icon size={30} /><div><h3>{i + 1} · {WEAPONS[w].name}</h3><span>{WEAPONS[w].melee ? '∞ · Arma reutilizável' : `${s.ammo[w]} carregados · ${s.reserve[w]} de reserva`}</span></div><Button variant="journal" size="sm" onClick={() => { equipWeapon(s, w); g.refresh(); }}>{s.weapon === w ? <Check /> : <Crosshair />}{s.weapon === w ? 'Equipada' : 'Equipar'}</Button></article>; })}<article className="inventory-entry"><Circle size={30} /><div><h3>Sal grosso</h3><span>{s.saltCount} círculos disponíveis · proteção contra demônios</span></div><Button variant="journal" size="sm" disabled={!s.saltCount || s.driving} onClick={() => { laySalt(s); g.toggleJournal(); }}><Circle />Traçar círculo</Button></article></div></>}
    </div><footer className="journal-footer"><span>CONFIE NO SAL. DESCONFIE DO SILÊNCIO.</span>{pageCount > 1 ? <nav className="journal-pagination" aria-label="Páginas do diário"><Button variant="journal" size="icon" aria-label="Página anterior" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}><ChevronLeft /></Button><span>{currentPage + 1} / {pageCount}</span><Button variant="journal" size="icon" aria-label="Próxima página" disabled={currentPage === pageCount - 1} onClick={() => setPage(currentPage + 1)}><ChevronRight /></Button></nav> : <span>J. M.</span>}</footer>
  </section></div>;
}
