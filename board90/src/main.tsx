import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource/source-serif-4/400.css';
import '@fontsource/source-serif-4/600.css';
import '@fontsource/jetbrains-mono/500.css';
import 'katex/dist/katex.min.css';
import './design/tokens.css';
import './design/base.css';
import './design/print.css';
import { App } from './app/App';
import { getSettings } from './data/db';
import { ensureFrench } from './data/actions';

getSettings().then(ensureFrench).catch(() => undefined).finally(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode><App /></React.StrictMode>,
  );
});
