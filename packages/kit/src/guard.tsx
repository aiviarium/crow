// Containment: what a module draws fails inside its own box, with a retry, and nothing around it goes down.

import { Component, type ComponentType, type ReactNode } from 'react';
import { Callout, IconButton, State } from './kit.js';

/** How a failure shows: a box with the message, or one line for a place with no room (a bar, a chip). */
export type GuardLook = 'box' | 'inline';

interface BoundaryProps {
  what: string;
  /** The boundary tries its children again when this changes. */
  resetKey?: unknown;
  look?: GuardLook;
  /** Told when the children fail, and when they are tried again (with null), for a parent that draws around them. */
  onFail?: (error: unknown) => void;
  children: ReactNode;
}

const messageOf = (e: unknown): string => String(e instanceof Error ? e.message : e);

export class ErrorBoundary extends Component<BoundaryProps, { error: unknown }> {
  override state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  override componentDidCatch(error: unknown) {
    this.props.onFail?.(error);
  }

  override componentDidUpdate(prevProps: BoundaryProps) {
    if (this.state.error !== null && prevProps.resetKey !== this.props.resetKey) this.retry();
  }

  private retry = () => {
    this.setState({ error: null });
    this.props.onFail?.(null);
  };

  override render() {
    if (this.state.error === null) return this.props.children;
    const { what, look } = this.props;
    const retry = <IconButton icon="refresh" label="Try again" size="sm" onClick={this.retry} />;
    if (look === 'inline') {
      return (
        <span className="sp-guard" data-part="guard" role="alert" data-tip={messageOf(this.state.error)}>
          <State tone="danger">{what} failed</State>
          {retry}
        </span>
      );
    }
    return (
      <Callout tone="danger" title={`${what} failed`} actions={retry}>
        {messageOf(this.state.error)}
      </Callout>
    );
  }
}

/** Draws something a module registered, so that its failure stays inside its own box. */
export function Guarded<P extends Record<string, any>>(props: {
  component: ComponentType<P>;
  props: P;
  what: string;
  look?: GuardLook;
}): ReactNode {
  const C = props.component;
  return (
    <ErrorBoundary what={props.what} resetKey={C} look={props.look}>
      <C {...props.props} />
    </ErrorBoundary>
  );
}
