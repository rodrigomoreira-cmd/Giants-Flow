import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';
import './responsive.css';
import './polish.css';
import { instalarRecuperacaoDeChunks } from './utils/chunkRecovery';

instalarRecuperacaoDeChunks();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);