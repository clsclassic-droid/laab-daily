import {createRoot} from 'react-dom/client';
import {Toaster} from 'sonner';
import StickYield from './app/stick-yield';
const q=new URLSearchParams(location.search);
createRoot(document.getElementById('app')!).render(<><Toaster/><StickYield recordId={q.get('id')||''} date={q.get('d')||''} items={[{product:'เนื้อใหญ่',quantity:28}]}/></>);
