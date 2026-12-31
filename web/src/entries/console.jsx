import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import UserConsoleApp from '../shells/UserConsoleApp.jsx';
import { useSession } from '../components/useSession.js';
import { ToastProvider } from '../ui.jsx';
import '../styles.css';
import '../portal.css';

function ConsoleRoot() {
  const { user, checking, logout } = useSession();
  useEffect(() => {
    if (!checking && !user) {
      const back = window.location.pathname + window.location.search;
      window.location.replace(`/login?redirect=${encodeURIComponent(back)}`);
    }
  }, [checking, user]);

  if (checking || !user) {
    return <div className="portal-loading"><div className="portal-loading-box">正在加载用户控制台...</div></div>;
  }
  return (
    <ToastProvider>
      <UserConsoleApp user={user} onLogout={() => { logout(); window.location.href = '/'; }} />
    </ToastProvider>
  );
}

createRoot(document.getElementById('root')).render(<ConsoleRoot />);
