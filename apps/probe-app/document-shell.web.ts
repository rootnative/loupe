import { useEffect } from 'react'

// The shell of an Expo web page is one window tall, so a page scrolls
// inside a view. A site that needs `position: sticky`, or the browser's
// bars to collapse, lets the document scroll: a page that calls this does
// that while it shows. An inline style beats the shell's stylesheet.
export function useDocumentScroll(): void {
  useEffect(() => {
    const root = document.getElementById('root')
    const shell = [document.documentElement, document.body, root].filter(
      (element) => element !== null,
    )
    const before = shell.map((element) => element.style.cssText)
    for (const element of shell) {
      element.style.height = 'auto'
      element.style.minHeight = '100%'
      element.style.overflow = 'visible'
    }
    return () => {
      shell.forEach((element, index) => {
        element.style.cssText = before[index] ?? ''
      })
    }
  }, [])
}

export function scrollDocumentTo(y: number): void {
  window.scrollTo(0, y)
}
