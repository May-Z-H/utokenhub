import React from 'react';
import { createRoot } from 'react-dom/client';
import ModelsPage from '../pages/public/ModelsPage.jsx';
import '../styles.css';
import '../portal.css';

createRoot(document.getElementById('root')).render(<ModelsPage />);
