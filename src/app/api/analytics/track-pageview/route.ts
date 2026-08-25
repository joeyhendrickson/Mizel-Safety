import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || ''
const supabaseServiceKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || ''

const supabase =
  supabaseUrl && supabaseServiceKey
    ? createClient(supabaseUrl, supabaseServiceKey)
    : null

function parseIp(request: NextRequest): string | null {
  const forwarded = request.headers.get('x-forwarded-for')
  const raw = forwarded
    ? forwarded.split(',')[0]?.trim()
    : request.headers.get('x-real-ip')?.trim()

  if (!raw) return null
  // page_views.ip_address is INET — reject placeholders / invalid values
  if (raw === 'unknown' || raw === '::1') return raw === '::1' ? '::1' : null
  // Basic IPv4 / IPv6 sanity check
  if (/^[\d.]+$/.test(raw) || raw.includes(':')) return raw
  return null
}

export async function POST(request: NextRequest) {
  try {
    if (!supabase) {
      // Soft-fail so the client doesn't log 500s when analytics isn't configured
      return NextResponse.json({ success: false, message: 'Analytics unavailable' })
    }

    const body = await request.json()
    const { page_url, page_title, page_type, session_id, referrer } = body

    if (!page_url) {
      return NextResponse.json(
        { success: false, message: 'Page URL is required' },
        { status: 400 }
      )
    }

    const ip = parseIp(request)
    const userAgent = request.headers.get('user-agent') || null
    const referrerHeader = request.headers.get('referer') || referrer || null

    const insertPayload: Record<string, unknown> = {
      page_url,
      page_title: page_title || null,
      page_type: page_type || null,
      user_id: null,
      session_id: session_id || null,
      user_agent: userAgent,
      referrer: referrerHeader,
    }

    if (ip) {
      insertPayload.ip_address = ip
    }

    const { error: pageViewError } = await supabase.from('page_views').insert(insertPayload)

    if (pageViewError) {
      console.error('Error recording page view:', pageViewError)
      // Soft-fail — analytics must not break the site experience
      return NextResponse.json({
        success: false,
        message: 'Failed to record page view',
        error: pageViewError.message,
      })
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Analytics tracking error:', error)
    return NextResponse.json({ success: false, message: 'Internal server error' })
  }
}
