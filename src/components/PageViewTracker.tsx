'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'

export default function PageViewTracker() {
  const pathname = usePathname()

  useEffect(() => {
    // Don't track admin dashboard pages
    if (pathname?.startsWith('/admin-dashboard')) {
      return
    }

    // Generate or retrieve session ID
    const getSessionId = (): string => {
      if (typeof window === 'undefined') return ''
      
      const stored = sessionStorage.getItem('analytics_session_id')
      if (stored) return stored
      
      const sessionId = `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
      sessionStorage.setItem('analytics_session_id', sessionId)
      return sessionId
    }

    const trackPageView = async () => {
      try {
        const sessionId = getSessionId()
        const pageUrl = window.location.href
        const pageTitle = document.title
        const referrer = document.referrer || ''
        
        // Determine page type
        let pageType = 'homepage'
        if (pathname?.startsWith('/course')) {
          pageType = 'course'
        } else if (pathname?.startsWith('/blog')) {
          pageType = 'blog'
        } else if (pathname?.startsWith('/courses')) {
          pageType = 'courses'
        } else if (pathname?.startsWith('/faq')) {
          pageType = 'faq'
        } else if (pathname === '/') {
          pageType = 'homepage'
        }

        // Track page view (analytics is best-effort; ignore non-OK responses)
        await fetch('/api/analytics/track-pageview', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            page_url: pageUrl,
            page_title: pageTitle,
            page_type: pageType,
            session_id: sessionId,
            referrer: referrer,
          }),
        }).catch(() => undefined)
      } catch (error) {
        // Silently fail - don't interrupt user experience
        console.error('Error tracking page view:', error)
      }
    }

    // Track after a short delay to ensure page is loaded
    const timeoutId = setTimeout(trackPageView, 100)

    return () => clearTimeout(timeoutId)
  }, [pathname])

  // This component doesn't render anything
  return null
}
