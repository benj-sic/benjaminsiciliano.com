import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

test('renders site heading and link to Atlanta Biotech Network', () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  act(() => {
    root.render(<App />);
  });

  expect(container.textContent).toContain('Benjamin Siciliano, PhD');
  const link = container.querySelector('a[href="https://benj-sic.github.io/atlanta-biotech-network/"]');
  expect(link).not.toBeNull();

  act(() => {
    root.unmount();
  });
  container.remove();
});
