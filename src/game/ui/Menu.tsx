import { ArrowRight, Play, RotateCcw, Keyboard, Volume2, VolumeX, X, Compass, ChevronRight, Skull, Check, BookOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useGame } from '../store';
import { roadAudio } from '../audio/mixer';
import { CASES } from '../sim/content';
import { identidade } from '@/assets/identidade/config';
import { requestLandscape } from './Orientation';
export function AudioButton() {
  const muted = useGame(g => g.muted);
  return <Button variant="gameGhost" size="sm" aria-label={muted ? 'Ativar áudio' : 'Silenciar áudio'} title={muted ? 'Ativar áudio' : 'Silenciar áudio'} onClick={() => { roadAudio.start(); useGame.getState().mute(); }}>{muted ? <VolumeX /> : <Volume2 />}<span>{muted ? 'ÁUDIO DESLIGADO' : 'ÁUDIO LIGADO'}</span></Button>;
}
export function Menu() {
  useGame(g => g.revision); const hasSave = useGame(g => g.hasSave); const g = useGame.getState();
  if (g.sim.mode !== 'menu') return null;
  const start = async (resume = false) => { roadAudio.start(); await requestLandscape(); g.start(resume); };
  return <div className={`main-menu ${identidade.capa ? 'has-cover' : ''}`}>
    {identidade.capa && <img className="menu-cover" src={identidade.capa} alt="Estrada Sobrenatural" />}
    <header className="menu-header"><div className="county-brand">{identidade.icone ? <img src={identidade.icone} alt="Marca do condado" /> : <Compass />}<div>ASHWOOD COUNTY<span>EST. 1987 · ROTA 13</span></div></div><AudioButton /></header>
    <main className="menu-content"><div className="menu-kicker"><span className="route-sign">13</span><span>O MAL TAMBÉM PEGA A ESTRADA.</span></div>
      {identidade.logo ? <img src={identidade.logo} className="game-logo" alt="Estrada Sobrenatural" /> : <h1><span>ESTRADA</span><span>SOBRENATURAL</span></h1>}
      <div className="game-subtitle"><i />CAÇADOR DE MONSTROS<i /></div>
      <p className="menu-quote">“Algumas estradas não foram<br />feitas para voltar.”</p>
      <div className="menu-actions"><Button variant="gamePrimary" onClick={() => start()}><span className="menu-button-icon"><Play /></span><span>Novo Jogo<small>UMA NOVA NOITE. UMA NOVA CAÇADA.</small></span><ArrowRight /></Button><Button variant="gameMenu" disabled={!hasSave} onClick={() => start(true)}><span className="menu-button-icon"><RotateCcw /></span><span>Continuar<small>{hasSave ? 'A ESTRADA AINDA ESPERA POR VOCÊ.' : 'NENHUMA CAÇADA SALVA'}</small></span><ChevronRight /></Button><Button variant="gameMenu" onClick={() => g.setControls(true)}><span className="menu-button-icon"><Keyboard /></span><span>Controles</span><ChevronRight /></Button></div>
    </main>
    <div className="menu-location"><span className="location-line" /><div><small>SUA ÚLTIMA PARADA ANTES DA NOITE</small><strong>Diner Última Parada</strong><span>ROTA 13 · CONDADO DE ASHWOOD</span></div><span className="location-marker">13</span></div>
    <footer className="menu-footer"><span><i />HISTÓRIAS QUE A ESTRADA NÃO CONTA.</span><span>JACK MERCER · ARQUIVO XIII</span></footer>
  </div>;
}
const bindings = [['W A S D', 'Mover / dirigir'], ['MOUSE', 'Olhar ao redor'], ['SHIFT', 'Correr'], ['ESPAÇO', 'Pular'], ['CLIQUE', 'Atirar / atacar'], ['R', 'Recarregar'], ['F', 'Lanterna'], ['E', 'Interagir / entrar e sair do carro'], ['1 / 2 / 3', 'Sal / ferro / faca de prata'], ['4 / 5', 'Estaca / água benta'], ['Q', 'Trocar de arma'], ['C', 'Traçar círculo de sal'], ['T / BOTÃO DIREITO', 'Travar mira (strafe)'], ['V', 'Câmera 1ª/3ª pessoa'], ['TAB', 'Diário de caça'], ['ESC', 'Pausar']];
export function Controls() {
  const open = useGame(g => g.controls); if (!open) return null;
  return <div className="modal-backdrop"><section className="dark-dialog controls-dialog" role="dialog" aria-modal="true" aria-label="Controles do jogo"><header><div><span className="eyebrow">MANUAL DO CAÇADOR</span><h2>Conheça a estrada.</h2></div><Button variant="gameGhost" size="icon" aria-label="Fechar controles" onClick={() => useGame.getState().setControls(false)}><X /></Button></header><div className="controls-grid">{bindings.map(([key, text]) => <div key={key}><kbd>{key}</kbd><span>{text}</span></div>)}</div><p className="control-note">Mouse: clique no cenário para mirar; segure o botão direito (ou aperte T) para travar a mira e andar de lado sem virar as costas, V troca entre terceira e primeira pessoa. Toque: joystick flutuante nasce onde o dedo toca na metade esquerda (empurre até a borda para correr), arraste no resto da tela para olhar ao redor — inclusive dirigindo. Botões à direita: Atirar grande, Pular, Arma (tocar na barra de armas do topo também troca), Recarga, Travar (mira travada), Ação, Lanterna e Sal; no topo: Câmera (1ª/3ª pessoa), Diário e Pausa. Jogue com o aparelho na horizontal; se girar para retrato, o jogo pausa sozinho. Investigue com a lanterna e salve no Diner Última Parada.</p><Button variant="gamePrimary" onClick={() => useGame.getState().setControls(false)}>Entendido<ArrowRight /></Button></section></div>;
}
export function GameOverlays() {
  useGame(g => g.revision); const journal = useGame(g => g.journal); const g = useGame.getState(); const s = g.sim;
  if (s.mode === 'dead') return <div className="modal-backdrop result-backdrop"><section className="result-screen"><Skull className="result-icon death" /><span className="eyebrow">A ESTRADA COBROU SEU PREÇO</span><h2>A última caçada.</h2><p>O silêncio voltou ao condado.<br />Mas a história de Mercer ainda não acabou.</p><Button variant="gamePrimary" onClick={async () => { roadAudio.start(); await requestLandscape(); g.start(g.hasSave); }}><RotateCcw />{g.hasSave ? 'Voltar ao último abrigo' : 'Tentar novamente'}</Button><Button variant="gameGhost" onClick={() => { s.mode = 'menu'; g.refresh(); }}>Voltar ao menu</Button></section></div>;
  if (s.result !== null) return <div className="modal-backdrop result-backdrop"><section className="result-screen"><div className="case-stamp"><Check />CASO ENCERRADO</div><span className="eyebrow">ARQUIVO 0{s.result + 1} · CONDADO DE ASHWOOD</span><h2>{CASES[s.result]?.title}</h2><p>{s.completed.length === 3 ? 'Três casos encerrados. O condado pode dormir em paz — por enquanto.' : 'Uma presença a menos na escuridão. Há outras histórias esperando na estrada.'}</p><Button variant="gamePrimary" onClick={() => { s.result = null; g.refresh(); }}><ArrowRight />Continuar na estrada</Button><Button variant="gameGhost" onClick={() => { s.result = null; g.toggleJournal(); }}><BookOpen />Abrir diário</Button></section></div>;
  if (s.mode === 'paused' && !journal) return <div className="modal-backdrop"><section className="dark-dialog pause-dialog" role="dialog" aria-modal="true" aria-label="Jogo pausado"><span className="eyebrow">UM RESPIRO ANTES DO ESCURO</span><h2>À beira da estrada.</h2><Button variant="gamePrimary" onClick={async () => { await requestLandscape(); g.pause(); }}><Play />Voltar à caçada<ArrowRight /></Button><Button variant="gameMenu" onClick={() => g.setControls(true)}><Keyboard />Controles</Button><Button variant="gameMenu" onClick={() => { s.mode = 'menu'; g.refresh(); }}>Voltar ao menu</Button><AudioButton /></section></div>;
  return null;
}
