import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ValueViewer, type ValueViewerProps } from './ValueViewer';

/**
 * Bridge for the legacy imperative controller: renders the React value
 * viewer into an existing element. Returns an unmount function.
 */
export function mountValueViewer(container: HTMLElement, props: ValueViewerProps): () => void {
  const root = createRoot(container);
  root.render(
    <StrictMode>
      <ValueViewer {...props} />
    </StrictMode>
  );
  return () => root.unmount();
}
