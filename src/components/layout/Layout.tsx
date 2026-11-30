import React from 'react'

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div className="app-shell">
      {children}
    </div>
  )
}
