import { ClientOnly, createFileRoute } from '@tanstack/react-router';
import Game from '@/game/Game';

export const Route = createFileRoute('/')({
  ssr: false,
  head: () => ({ meta: [
    { title: 'Estrada Sobrenatural — Caçador de Monstros' },
    { name: 'description', content: 'Explore o condado de Ashwood com Jack Mercer, investigue casos originais e enfrente criaturas em uma estrada assombrada.' },
    { property: 'og:title', content: 'Estrada Sobrenatural — Caçador de Monstros' },
    { property: 'og:description', content: 'Uma estrada, três casos e uma noite que esconde mais do que parece. Um jogo 3D original de caça sobrenatural.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  component: Index,
});
function Index() { return <ClientOnly fallback={<div className="scene-loading">Estrada Sobrenatural</div>}><Game /></ClientOnly>; }
