import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { applyTheme } from './ui/theme';
import { features } from './config';
import { removeOldCopies } from './state/oldCopies';
import './styles.css';

applyTheme();
if (features.removeOldCopies) removeOldCopies();

// No <StrictMode>: in development it runs every effect twice, and the effects here own
// real things (the camera, the connection to the room). Joining, leaving and joining
// again on every start would also break the signalling server's "no reconnect loops" rule.
createRoot(document.getElementById('root')!).render(<App />);
