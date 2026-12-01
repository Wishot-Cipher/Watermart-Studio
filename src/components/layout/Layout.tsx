import React from 'react'
import Footer from './Footer'

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div className="app-shell">
      {children}
      <Footer />
    </div>
  )
}
