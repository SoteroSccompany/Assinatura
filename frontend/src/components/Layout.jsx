import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function Layout({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <Link to="/" className="brand">
          <img src="/logo.png" alt="Logo" className="brand-logo" />
          <span className="brand-name">Assinatura</span>
        </Link>
        <nav className="topbar-nav">
          <Link to="/" className="nav-link">Documentos</Link>
          <Link to="/documents/new" className="nav-link">Novo documento</Link>
          <Link to="/verify" className="nav-link">Verificar</Link>
        </nav>
        <div className="topbar-user">
          <span className="user-name" title={user?.email}>{user?.name}</span>
          <button className="btn btn-ghost btn-sm" onClick={handleLogout}>Sair</button>
        </div>
      </header>
      <main className="main-content">{children}</main>
      <footer className="footer">
        Sistema de assinatura de contratos com trilha de auditoria completa
      </footer>
    </div>
  );
}
