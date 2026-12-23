import React from 'react'
import { createRoot } from 'react-dom/client'
import { MissionApp } from './product/MissionApp'
import './styles.css'

const container = document.getElementById('root')
if (!container) throw new Error('root missing')
createRoot(container).render(<MissionApp />)
