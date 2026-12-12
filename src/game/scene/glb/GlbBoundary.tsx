// Fronteira de segurança do caminho GLB: Suspense + ErrorBoundary com o
// modelo procedural de reserva.
//
// - Enquanto o GLB carrega, o fallback (procedural) fica visível desde o
//   primeiro frame — o personagem nunca some nem pisca vazio.
// - Se o GLB falhar (404, CORS, arquivo corrompido, base64 inválido), o
//   erro é contido aqui: o procedural volta e o Canvas continua vivo.
// - `resetKey` (ex.: URL registrada) limpa um erro anterior se o registro
//   mudar em runtime (HMR/edição do models.ts).
import { Component, Suspense, type ReactNode } from 'react';

type BoundaryProps = {
  fallback: ReactNode;
  resetKey?: string | undefined;
  /** Nome do ator para o aviso no console. */
  label?: string | undefined;
  children?: ReactNode;
};
type BoundaryState = { failed: boolean };

class GlbErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { failed: false };

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    console.warn(
      `[glb] modelo de "${this.props.label ?? 'ator'}" falhou; usando o procedural.`,
      error,
    );
  }

  override componentDidUpdate(prev: BoundaryProps) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function GlbBoundary({ fallback, resetKey, label, children }: BoundaryProps) {
  return (
    <GlbErrorBoundary fallback={fallback} resetKey={resetKey} label={label}>
      <Suspense fallback={fallback}>{children}</Suspense>
    </GlbErrorBoundary>
  );
}
