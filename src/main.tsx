import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createApp } from './ui/bootstrap';
import { AppProvider } from './ui/context';
import { Panel } from './ui/Panel';

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Root element not found.');

const { store, controller } = await createApp();

createRoot(rootElement).render(
  <StrictMode>
    <AppProvider store={store} controller={controller}>
      <Panel />
    </AppProvider>
  </StrictMode>
);

void controller.start().catch((error) => {
  console.error('Crumble failed to start.', error);
  controller.notify('Crumble couldn’t read the browser state. Try reopening the panel.', 'error');
});
