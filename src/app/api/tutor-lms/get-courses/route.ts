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
    if (Array.isArray(raw)) list = raw
    else if (raw && typeof raw === 'object') {
      const d = raw.data ?? raw.courses
      if (Array.isArray(d)) list = d
      else if (d && typeof d === 'object' && !Array.isArray(d)) list = Object.values(d)
    }

    const courses = list
      .map((c: any) => {
        const post = c.post ?? c.data ?? c
        const id = post.ID ?? post.id ?? c.ID ?? c.id
        if (id == null) return null
        const rawTitle = post.post_title ?? post.title ?? c.post_title ?? c.title ?? c.name
        const title = typeof rawTitle === 'string'
          ? rawTitle
          : (rawTitle && typeof rawTitle === 'object' && rawTitle.rendered)
            ? rawTitle.rendered
            : 'Untitled Course'
        const slug = post.post_name ?? post.slug ?? c.post_name ?? c.slug ?? ''
        const permalink = post.permalink ?? post.link ?? c.permalink ?? c.link ?? c.guid
        const link = typeof permalink === 'string' && permalink
          ? permalink
          : slug
            ? `${baseUrl}/course/${slug}/`
            : `${baseUrl}/wp-admin/post.php?post=${id}&action=edit`
        const rawDate = post.post_date ?? post.date ?? c.post_date ?? c.date ?? c.modified ?? ''
        const date = typeof rawDate === 'string' ? rawDate : ''
        const status = post.post_status ?? post.status ?? c.post_status ?? c.status ?? 'draft'
        const excerpt = post.post_excerpt ?? post.excerpt ?? c.post_excerpt ?? c.excerpt ?? (typeof (post.post_content ?? c.post_content) === 'string' ? (post.post_content ?? c.post_content).slice(0, 200) : '')
        return {
          id,
          title: typeof title === 'string' ? title : 'Untitled Course',
          link,
          date,
          status,
          excerpt: typeof excerpt === 'string' ? excerpt.replace(/<[^>]*>/g, '').trim().slice(0, 300) : '',
          author: post.post_author ?? c.post_author ?? 1,
          featured_media: post.featured_media ?? c.featured_media ?? 0,
        }
      })
      .filter(Boolean)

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
