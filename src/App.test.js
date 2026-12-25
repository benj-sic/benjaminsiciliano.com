import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

test('renders site heading and profile links', () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  act(() => {
    root.render(<App />);
  });

  expect(container.textContent).toContain('Benjamin Siciliano, PhD');
  expect(container.querySelector('a[href="https://github.com/benj-sic"]')).not.toBeNull();

  act(() => {
    root.unmount();
  });
  container.remove();
});
