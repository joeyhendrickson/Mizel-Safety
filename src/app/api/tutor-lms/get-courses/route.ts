import { NextRequest, NextResponse } from 'next/server'

/**
 * GET /api/tutor-lms/get-courses
 * Fetches course list from Tutor LMS WordPress API.
 * Used as fallback when get-created-courses is empty (e.g. on Vercel).
 */
export async function GET(request: NextRequest) {
  try {
    const baseUrl = (process.env.TUTOR_BASE_URL || '').replace(/\/$/, '')
    const consumerKey = process.env.TUTOR_API_KEY || ''
    const consumerSecret = process.env.TUTOR_API_SECRET || ''

    if (!baseUrl || !consumerKey || !consumerSecret) {
      return NextResponse.json(
        { success: false, message: 'Tutor LMS configuration missing (TUTOR_BASE_URL, TUTOR_API_KEY, TUTOR_API_SECRET)' },
        { status: 503 }
      )
    }

    const url = `${baseUrl}/wp-json/tutor/v1/courses?per_page=100&orderby=date&order=desc`
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Basic ${Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64')}`,
        'Content-Type': 'application/json',
      },
    })

    if (!response.ok) {
      const text = await response.text()
      console.error('Tutor LMS get-courses error:', response.status, text?.slice(0, 500))
      return NextResponse.json(
        {
          success: false,
          message: `Tutor LMS API error: ${response.status}`,
          courses: [],
        },
        { status: 502 }
      )
    }

    const raw = await response.json()
    let list: any[] = []
    if (Array.isArray(raw)) {
      list = raw
    } else if (raw && typeof raw === 'object') {
      const d = raw.data ?? raw.courses
      if (Array.isArray(d)) list = d
      else if (d && typeof d === 'object' && !Array.isArray(d)) list = Object.values(d)
    }
    const courses = list.map((c: any) => {
      const id = c.ID ?? c.id
      const title = c.post_title ?? c.title ?? 'Untitled Course'
      const link = c.permalink ?? c.link ?? (id ? `${baseUrl}/wp-admin/post.php?post=${id}&action=edit` : '')
      const date = c.post_date ?? c.date ?? ''
      const status = c.post_status ?? c.status ?? 'draft'
      const excerpt = c.post_excerpt ?? c.excerpt ?? (typeof c.post_content === 'string' ? c.post_content.slice(0, 200) : '')
      return {
        id,
        title,
        link,
        date,
        status,
        excerpt: typeof excerpt === 'string' ? excerpt.replace(/<[^>]*>/g, '').trim().slice(0, 300) : '',
        author: c.post_author ?? 1,
        featured_media: c.featured_media ?? 0,
      }
    })

    return NextResponse.json({ success: true, courses })
  } catch (error: any) {
    console.error('Tutor LMS get-courses:', error?.message ?? error)
    return NextResponse.json(
      {
        success: false,
        message: error?.message ?? 'Failed to fetch courses from Tutor LMS',
        courses: [],
      },
      { status: 500 }
    )
  }
}
