import React from 'react';
import './App.css';

const ATLANTA_BIOTECH_NETWORK_URL = 'https://benj-sic.github.io/atlanta-biotech-network/';
const ATLANTA_BIOTECH_NETWORK_REPO = 'https://github.com/benj-sic/atlanta-biotech-network';

function App() {
  return (
    <main className="page">
      <section className="card">
        <h1>Benjamin Siciliano, PhD</h1>
        <p className="subtitle">
          Site redesign in progress.
        </p>

        <div className="projects">
          <h2>Archive</h2>
          <a
            className="project-link"
            href={ATLANTA_BIOTECH_NETWORK_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span className="project-title">Atlanta Biotech Network</span>
            <span className="project-description">
              Interactive full-screen map of Atlanta&apos;s biotech ecosystem.
            </span>
          </a>
        </div>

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
          <a href={ATLANTA_BIOTECH_NETWORK_REPO} target="_blank" rel="noopener noreferrer">
            Network Repo
          </a>
        </nav>
      </section>
    </main>
  );
}

export default App;
