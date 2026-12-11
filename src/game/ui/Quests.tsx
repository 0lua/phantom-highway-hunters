import { Check, Crosshair, MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useGame } from '../store';
import { CASES, BESTIARY } from '../sim/content';
import { caseClues } from '../sim/engine';
export function Quests({ caseId }: { caseId?: number }) {
  useGame(s => s.revision); const s = useGame.getState().sim;
  return <div className="quest-list">{CASES.filter(c => caseId === undefined || c.id === caseId).map(c => {
    const done = s.completed.includes(c.id); const count = caseClues(s, c.id);
    return <article className={`case-entry ${s.activeCase === c.id ? 'is-active' : ''}`} key={c.id}>
      <div className="case-number">0{c.id + 1}</div><div className="case-body"><div className="case-label">{done ? 'CASO ENCERRADO' : s.activeCase === c.id ? 'CASO EM ANDAMENTO' : 'ARQUIVO ABERTO'}</div><h3>{c.title}</h3><span className="case-place"><MapPin size={12} />{c.location}</span><p>{c.description}</p>
      <div className="clue-row">{c.clues.map(clue => <div className="clue-entry" key={clue.id}><span className={s.clues.includes(clue.id) ? 'clue-dot found' : 'clue-dot'}>{s.clues.includes(clue.id) ? <Check size={11} /> : '?'}</span><span>{s.clues.includes(clue.id) ? clue.name : 'Pista não encontrada'}</span></div>)}</div>
      {count === 3 && <p className="deduction"><strong>Identificado:</strong> {BESTIARY[c.kind].name}. Fraqueza registrada no bestiário.</p>}
      <div className="case-action"><span>{count}/3 pistas coletadas</span><Button variant="journal" size="sm" disabled={done} onClick={() => { s.activeCase = c.id; useGame.getState().refresh(); }}>{done ? <Check /> : <Crosshair />}{done ? 'Encerrado' : 'Rastrear caso'}</Button></div>
      </div>
    </article>;
  })}</div>;
}
