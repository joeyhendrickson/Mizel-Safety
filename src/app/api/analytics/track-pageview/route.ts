import { NextRequest, NextResponse } from 'next/server'
import { supabase } from '@/lib/supabaseClient'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { page_url, page_title, page_type, session_id, referrer } = body

    if (!page_url) {
      return NextResponse.json(
        { success: false, message: 'Page URL is required' },
        { status: 400 }
      )
    }

    // Get client IP and user agent
    const forwarded = request.headers.get('x-forwarded-for')
    const ip = forwarded ? forwarded.split(',')[0] : request.headers.get('x-real-ip') || 'unknown'
    const userAgent = request.headers.get('user-agent') || 'unknown'
    const referrerHeader = request.headers.get('referer') || referrer || ''

    // Get user ID if authenticated (optional)
    let userId = null
    try {
      const { data: { user } } = await supabase.auth.getUser()
      userId = user?.id || null
    } catch (authError) {
      // User not authenticated, continue without user ID
    }

    // Record page view
    const { error: pageViewError } = await supabase
      .from('page_views')
      .insert({
        page_url: page_url,
        page_title: page_title || null,
        page_type: page_type || null,
        user_id: userId,
        session_id: session_id || null,
        ip_address: ip,
        user_agent: userAgent,
        referrer: referrerHeader
      })

    if (pageViewError) {
      console.error('Error recording page view:', pageViewError)
      // Don't fail the request if analytics fails
      return NextResponse.json({ 
        success: false, 
        message: 'Failed to record page view',
        error: pageViewError.message 
      }, { status: 500 })
    }

    return NextResponse.json({ success: true })

  } catch (error) {
    console.error('Analytics tracking error:', error)
    return NextResponse.json(
      { success: false, message: 'Internal server error' },
      { status: 500 }
    )
  }
} 