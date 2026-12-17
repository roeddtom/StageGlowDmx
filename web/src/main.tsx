import React from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './ui/App'
import { Visualisation } from './ui/Visualisation'
import './ui/styles.css'

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {new URLSearchParams(window.location.search).get('view') === 'visualisation' ? <Visualisation /> : <App />}
  </React.StrictMode>,
)
