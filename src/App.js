import React from 'react';
import './App.css';

function App() {
  return (
    <main className="page">
      <section className="card">
        <h1>Benjamin Siciliano, PhD</h1>
        <p className="subtitle">
          Site redesign in progress.
        </p>

        <nav className="links" aria-label="External links">
          <a href="https://github.com/benj-sic" target="_blank" rel="noopener noreferrer">
            GitHub
          </a>
          <a href="https://www.linkedin.com/in/benjamin-siciliano/" target="_blank" rel="noopener noreferrer">
            LinkedIn
          </a>
          <a href="https://x.com/benjsiciliano" target="_blank" rel="noopener noreferrer">
            X
          </a>
        </nav>
      </section>
    </main>
  );
}

export default App;
