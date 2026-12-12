import {createRoot} from 'react-dom/client';
import {Toaster} from 'sonner';
import WageCard from './app/wage-card';
createRoot(document.getElementById('app')!).render(<><Toaster/><WageCard today="2026-12-12"/></>);
