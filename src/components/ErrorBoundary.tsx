import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  /** What to show instead, given the error and a way to try again. */
  fallback: (error: Error, retry: () => void) => ReactNode;
  /** Changing this clears the error (e.g. a different value to show). */
  resetKey?: unknown;
  children: ReactNode;
}

interface State {
  error: Error | null;
  key: unknown;
}

/**
 * Keeps one broken part from blanking the panel: it draws the fallback and
 * logs the error, and tries again when resetKey changes.
 */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null, key: this.props.resetKey };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey !== state.key ? { error: null, key: props.resetKey } : null;
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Crumble: a part of the panel failed to draw.', error, info.componentStack);
  }

  override render() {
    return this.state.error
      ? this.props.fallback(this.state.error, () => this.setState({ error: null }))
      : this.props.children;
  }
}
