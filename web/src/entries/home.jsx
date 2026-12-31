import React from 'react';
import { createRoot } from 'react-dom/client';
import HomePage from '../pages/public/HomePage.jsx';
import '../styles.css';
import '../portal.css';

createRoot(document.getElementById('root')).render(<HomePage />);
