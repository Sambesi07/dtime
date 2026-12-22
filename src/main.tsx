import { render } from 'preact';
import './styles.css';
import { App } from './ui/App';
import { registerWorker } from './ui/pwa';

render(<App />, document.getElementById('app')!);
registerWorker().catch((e) => console.warn('Offline-Betrieb nicht verfügbar', e));

// Bildschirmtastatur: Sheets rücken darüber
const vv = window.visualViewport;
if (vv) {
  const fit = () => {
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty('--kb', `${vv.scale > 1.01 ? 0 : Math.round(kb)}px`);
  };
  vv.addEventListener('resize', fit);
  vv.addEventListener('scroll', fit);
}
