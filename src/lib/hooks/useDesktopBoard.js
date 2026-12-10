import { useEffect, useState } from 'react'

const DESKTOP_BOARD_QUERY = '(min-width: 1024px)'

function getIsDesktopBoard () {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true
  }

  try {
    return window.matchMedia(DESKTOP_BOARD_QUERY)?.matches ?? true
  } catch {
    return true
  }
}

/**
 * True when the desktop board (lg and up) should render. The mobile/tablet
 * board is rendered only below this breakpoint, so the two responsive boards
 * never produce duplicate DOM nodes.
 */
export function useDesktopBoard () {
  const [isDesktopBoard, setIsDesktopBoard] = useState(getIsDesktopBoard)

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined
    }

    const query = window.matchMedia(DESKTOP_BOARD_QUERY)
    if (!query) return undefined
    const update = () => setIsDesktopBoard(getIsDesktopBoard())

    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', update)
    } else if (typeof query.addListener === 'function') {
      query.addListener(update)
    }

    return () => {
      if (typeof query.removeEventListener === 'function') {
        query.removeEventListener('change', update)
      } else if (typeof query.removeListener === 'function') {
        query.removeListener(update)
      }
    }
  }, [])

  return isDesktopBoard
}
