import React from 'react';
import { createRoot } from 'react-dom/client';
import AuthPage from '../pages/public/AuthPage.jsx';
import '../styles.css';
import '../portal.css';

createRoot(document.getElementById('root')).render(<AuthPage />);
