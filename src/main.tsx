import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { registerServiceWorker } from './utils/notifications';

// Register Service Worker for mobile push notifications
registerServiceWorker().catch(() => {});

createRoot(document.getElementById('root')!).render(<App />);
