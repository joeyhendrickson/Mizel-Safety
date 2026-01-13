import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

export function middleware(request: NextRequest) {
  const url = request.nextUrl.clone()
  const { pathname, search } = url
  const hostname = request.headers.get('host') || ''
  
  // Get base URL from environment or use hostname
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || `https://${hostname}`
  const preferredDomain = new URL(baseUrl).hostname.replace(/^www\./, '')
  
  // Skip middleware for API routes, _next, and static files
  if (
    pathname.startsWith('/api') ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/static') ||
    pathname.includes('.')
  ) {
    return NextResponse.next()
  }

  // 1. Force HTTPS (redirect HTTP to HTTPS)
  if (request.headers.get('x-forwarded-proto') === 'http' && process.env.NODE_ENV === 'production') {
    url.protocol = 'https:'
    return NextResponse.redirect(url, 301)
  }

  // 2. Redirect www to non-www (or vice versa - customize as needed)
  const currentHostname = request.headers.get('host') || ''
  if (currentHostname.startsWith('www.') && process.env.NODE_ENV === 'production') {
    url.hostname = preferredDomain
    return NextResponse.redirect(url, 301)
  }

  // 3. Remove trailing slash (except for root)
  if (pathname !== '/' && pathname.endsWith('/')) {
    url.pathname = pathname.slice(0, -1)
    if (search) {
      url.search = search
    }
    return NextResponse.redirect(url, 301)
  }

  // 4. Normalize URL case (redirect uppercase to lowercase)
  const lowerPathname = pathname.toLowerCase()
  if (pathname !== lowerPathname) {
    url.pathname = lowerPathname
    if (search) {
      url.search = search
    }
    return NextResponse.redirect(url, 301)
  }

  return NextResponse.next()
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api (API routes)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - files with extensions (static files)
     */
    '/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)',
  ],
}
