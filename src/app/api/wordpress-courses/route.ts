import { NextRequest, NextResponse } from 'next/server'

// Cache for WordPress courses (5 minutes)
let coursesCache: {
  data: any[]
  timestamp: number
} | null = null

const CACHE_DURATION = 5 * 60 * 1000 // 5 minutes in milliseconds

interface WordPressCourse {
  id: number
  title: {
    rendered: string
  }
  content: {
    rendered: string
  }
  excerpt: {
    rendered: string
  }
  link: string
  slug: string
  status: string
  featured_media: number
  date: string
  modified: string
  _embedded?: {
    'wp:featuredmedia'?: Array<{
      source_url: string
      media_details?: {
        sizes?: {
          medium?: { source_url: string }
          large?: { source_url: string }
          full?: { source_url: string }
        }
      }
    }>
  }
  // Tutor LMS specific fields
  course_price?: string | number
  course_duration?: {
    hours?: number
    minutes?: number
  }
  course_level?: string
  course_category?: string[]
}

interface MappedCourse {
  id: string
  title: string
  description: string
  short_description: string
  category: string
  subcategory: string
  duration_hours: number
  price: number
  certification_type: string
  difficulty_level: string
  delivery_method: string[]
  featured_image_url: string
  slug: string
  wordpressUrl: string // Full WordPress course URL
  enrollment_count: number
  view_count: number
}

export async function GET(request: NextRequest) {
  try {
    // Check cache first
    if (coursesCache && Date.now() - coursesCache.timestamp < CACHE_DURATION) {
      console.log('✅ Returning cached WordPress courses')
      return NextResponse.json({
        success: true,
        courses: coursesCache.data,
        cached: true
      })
    }

    // Get WordPress configuration
    const baseUrl = process.env.TUTOR_BASE_URL || ''
    const consumerKey = process.env.TUTOR_API_KEY || ''
    const consumerSecret = process.env.TUTOR_API_SECRET || ''

    if (!baseUrl || !consumerKey || !consumerSecret) {
      console.error('WordPress configuration missing')
      return NextResponse.json(
        {
          success: false,
          message: 'WordPress configuration missing. Please configure TUTOR_BASE_URL, TUTOR_API_KEY, and TUTOR_API_SECRET in your environment variables.',
          courses: []
        },
        { status: 500 }
      )
    }

    // Ensure baseUrl ends with /
    const normalizedBaseUrl = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`

    console.log('🔍 Fetching published courses from WordPress...')

    // Fetch published courses from WordPress REST API
    // Using WordPress Core API to get courses with Tutor LMS custom fields
    const coursesUrl = `${normalizedBaseUrl}wp-json/wp/v2/courses?status=publish&per_page=10&_embed=true&orderby=date&order=desc`
    
    const response = await fetch(coursesUrl, {
      method: 'GET',
      headers: {
        'Authorization': `Basic ${Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64')}`,
        'Content-Type': 'application/json'
      },
      next: { revalidate: 300 } // Revalidate every 5 minutes
    })

    if (!response.ok) {
      const errorText = await response.text()
      console.error('❌ WordPress API error:', response.status, errorText)
      
      // Try Tutor LMS specific endpoint as fallback
      console.log('🔄 Trying Tutor LMS specific endpoint...')
      const tutorResponse = await fetch(`${normalizedBaseUrl}wp-json/tutor/v1/courses?status=publish&per_page=10`, {
        method: 'GET',
        headers: {
          'Authorization': `Basic ${Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64')}`,
          'Content-Type': 'application/json'
        }
      })

      if (!tutorResponse.ok) {
        const tutorErrorText = await tutorResponse.text()
        console.error('❌ Tutor LMS API error:', tutorResponse.status, tutorErrorText)
        return NextResponse.json(
          {
            success: false,
            message: `Failed to fetch courses from WordPress: ${response.status}`,
            courses: []
          },
          { status: response.status }
        )
      }

      const tutorData = await tutorResponse.json()
      const mappedCourses = mapTutorCoursesToHomepageFormat(tutorData, normalizedBaseUrl)
      
      // Update cache
      coursesCache = {
        data: mappedCourses,
        timestamp: Date.now()
      }

      return NextResponse.json({
        success: true,
        courses: mappedCourses,
        cached: false
      })
    }

    const courses: WordPressCourse[] = await response.json()
    console.log(`✅ Fetched ${courses.length} published courses from WordPress`)

    // Map WordPress courses to homepage format
    const mappedCourses = await mapWordPressCoursesToHomepageFormat(courses, normalizedBaseUrl)

    // Limit to first 6 courses (most recently published)
    const limitedCourses = mappedCourses.slice(0, 6)

    // Update cache
    coursesCache = {
      data: limitedCourses,
      timestamp: Date.now()
    }

    return NextResponse.json({
      success: true,
      courses: limitedCourses,
      cached: false,
      total: mappedCourses.length,
      displayed: limitedCourses.length
    })

  } catch (error: any) {
    console.error('❌ Error fetching WordPress courses:', error)
    return NextResponse.json(
      {
        success: false,
        message: 'Failed to fetch courses from WordPress',
        error: error.message,
        courses: []
      },
      { status: 500 }
    )
  }
}

async function mapWordPressCoursesToHomepageFormat(
  courses: WordPressCourse[],
  baseUrl: string
): Promise<MappedCourse[]> {
  return Promise.all(
    courses.map(async (course) => {
      // Extract featured image URL
      let featuredImageUrl = ''
      if (course.featured_media && course._embedded?.['wp:featuredmedia']?.[0]) {
        const media = course._embedded['wp:featuredmedia'][0]
        featuredImageUrl =
          media.media_details?.sizes?.large?.source_url ||
          media.media_details?.sizes?.medium?.source_url ||
          media.source_url ||
          ''
      } else if (course.featured_media) {
        // Fetch featured media if not embedded
        try {
          const mediaResponse = await fetch(
            `${baseUrl}wp-json/wp/v2/media/${course.featured_media}`,
            {
              headers: {
                'Authorization': `Basic ${Buffer.from(`${process.env.TUTOR_API_KEY}:${process.env.TUTOR_API_SECRET}`).toString('base64')}`
              }
            }
          )
          if (mediaResponse.ok) {
            const mediaData = await mediaResponse.json()
            featuredImageUrl = mediaData.source_url || mediaData.media_details?.sizes?.large?.source_url || ''
          }
        } catch (error) {
          console.error(`Failed to fetch featured media for course ${course.id}:`, error)
        }
      }

      // Extract price (could be in course_price or meta fields)
      const price = course.course_price
        ? typeof course.course_price === 'string'
          ? parseFloat(course.course_price) || 0
          : course.course_price
        : 0

      // Extract duration
      const durationHours = course.course_duration?.hours || 0

      // Build WordPress course URL (permalink)
      // Format: https://wordpress-1537294-5934650.cloudwaysapps.com/courses/{slug}/
      const wordpressUrl = course.link || `${baseUrl}courses/${course.slug}/`

      // Extract short description from excerpt (strip HTML)
      const shortDescription = course.excerpt?.rendered
        ? course.excerpt.rendered
            .replace(/<[^>]*>/g, '')
            .replace(/&nbsp;/g, ' ')
            .trim()
            .substring(0, 150)
        : ''

      // Extract full description from content (strip HTML, limit length)
      const fullDescription = course.content?.rendered
        ? course.content.rendered.replace(/<[^>]*>/g, '').trim()
        : ''

      return {
        id: course.id.toString(),
        title: course.title?.rendered || 'Untitled Course',
        description: fullDescription,
        short_description: shortDescription || fullDescription.substring(0, 150),
        category: course.course_category?.[0] || 'Safety Training',
        subcategory: '',
        duration_hours: durationHours,
        price: price,
        certification_type: course.course_level || 'Professional',
        difficulty_level: course.course_level || 'beginner',
        delivery_method: ['Online'], // Default to online
        featured_image_url: featuredImageUrl,
        slug: course.slug,
        wordpressUrl: wordpressUrl,
        enrollment_count: 0, // WordPress doesn't provide this by default
        view_count: 0 // WordPress doesn't provide this by default
      }
    })
  )
}

function mapTutorCoursesToHomepageFormat(
  courses: any[],
  baseUrl: string
): MappedCourse[] {
  return courses.map((course) => {
    // Build WordPress course URL
    const slug = course.slug || course.post_name || course.id.toString()
    const wordpressUrl = course.permalink || course.link || `${baseUrl}courses/${slug}/`

    return {
      id: course.id?.toString() || course.ID?.toString() || '',
      title: course.title || course.post_title || 'Untitled Course',
      description: course.description || course.post_content || '',
      short_description: course.excerpt || course.post_excerpt || '',
      category: course.course_category || 'Safety Training',
      subcategory: '',
      duration_hours: course.course_duration?.hours || 0,
      price: parseFloat(course.course_price) || 0,
      certification_type: course.course_level || 'Professional',
      difficulty_level: course.course_level || 'beginner',
      delivery_method: ['Online'],
      featured_image_url: course.featured_image_url || course.thumbnail_url || '',
      slug: slug,
      wordpressUrl: wordpressUrl,
      enrollment_count: 0,
      view_count: 0
    }
  })
}




