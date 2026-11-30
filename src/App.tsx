import { useRoute } from './router';
import { Calculator } from './pages/Calculator';
import { ClientList } from './pages/ClientList';
import { ClientFilePage } from './pages/ClientFile';
import { Home } from './pages/Home';

export function App() {
  const route = useRoute();
  const parts = route.split('/').filter(Boolean);
  const section = parts[0] ?? '';

  let page;
  if (section === 'calc') page = <Calculator />;
  else if (section === 'clients' && parts[1]) page = <ClientFilePage id={parts[1]} tab={parts[2] ?? 'overview'} />;
  else if (section === 'clients') page = <ClientList />;
  else page = <Home />;

  return (
    <>
      <header className="topbar">
        <a className="brand" href="#/">קיבוע זכויות</a>
        <nav className="nav">
          <a href="#/calc" className={section === 'calc' ? 'active' : ''}>מחשבון</a>
          <a href="#/clients" className={section === 'clients' ? 'active' : ''}>תיקי לקוחות</a>
        </nav>
      </header>
      <main>{page}</main>
    </>
  );
}
