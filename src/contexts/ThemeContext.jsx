import React, { createContext, useState, useContext, useEffect } from 'react'

const ThemeContext = createContext()

// Kış modu aralık, ocak ve şubatta kendiliğinden açılır; ayarlardan yapılan seçim önceliklidir
const isWinterSeason = () => [11, 0, 1].includes(new Date().getMonth())

export const useTheme = () => {
  const context = useContext(ThemeContext)
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider')
  }
  return context
}

export const ThemeProvider = ({ children }) => {
  const [theme, setTheme] = useState(() => {
    // localStorage'dan tema tercihini oku
    return localStorage.getItem('theme') || 'dark'
  })

  const [winter, setWinterState] = useState(() => {
    const saved = localStorage.getItem('winter')
    return saved ? saved === 'on' : isWinterSeason()
  })

  const setWinter = (on) => {
    localStorage.setItem('winter', on ? 'on' : 'off')
    setWinterState(on)
  }

  useEffect(() => {
    // Tema değiştiğinde localStorage'a kaydet
    localStorage.setItem('theme', theme)
    
    // Body'ye tema class'ı ekle
    document.body.className = theme === 'light' ? 'light-theme' : 'dark-theme'
  }, [theme])

  const toggleTheme = (newTheme) => {
    setTheme(newTheme)
  }

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, winter, setWinter }}>
      {children}
    </ThemeContext.Provider>
  )
}
