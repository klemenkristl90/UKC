// Keeps the shell alive when one page throws: the person sees a message and a way back instead of a blank screen.
import { Component, type ReactNode } from 'react';

export class ErrorBoundary extends Component<{ children: ReactNode; resetKey: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { console.error(error); }
  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.failed) this.setState({ failed: false });
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section className="panel" role="alert">
        <h2>Te strani ni bilo mogoče prikazati</h2>
        <p>Prišlo je do napake. Tvoji podatki so shranjeni. Poskusi znova ali odpri drugo stran v meniju.</p>
        <button type="button" className="pri" onClick={() => this.setState({ failed: false })}>Poskusi znova</button>
      </section>
    );
  }
}
