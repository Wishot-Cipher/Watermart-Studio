import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import './App.css'
import './styles/desktop.css'
import Layout from './components/layout/Layout'
import { ImagesProvider } from './contexts/ImagesContext'
import InstallBanner from './components/InstallBanner'
import CreditsPage from './pages/Credits'
import Editor from './pages/Editor'
import HomePage from './pages/Home'

export default function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <ImagesProvider>
        <InstallBanner />
        <Layout>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/editor" element={<Editor />} />
            <Route path="/credits" element={<CreditsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Layout>
      </ImagesProvider>
    </BrowserRouter>
  )
}
