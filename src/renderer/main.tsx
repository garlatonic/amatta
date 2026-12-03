import { createRoot } from 'react-dom/client';
import './theme.css';
import App from './App';
import Widget from './components/Widget';

const root = document.getElementById('root');
if (!root) throw new Error('Amatta 렌더러 루트를 찾을 수 없습니다.');
const widget = new URLSearchParams(window.location.search).get('view') === 'widget';
document.documentElement.dataset.view = widget ? 'widget' : 'dashboard';
createRoot(root).render(widget ? <Widget /> : <App />);
