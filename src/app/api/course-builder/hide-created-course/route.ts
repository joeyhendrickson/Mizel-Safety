import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { createClient } from '@supabase/supabase-js'

const HIDDEN_STATUS = 'dashboard_hidden'

function getSupabase() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || ''
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || ''
  if (!supabaseUrl || !supabaseKey) return null
  return createClient(supabaseUrl, supabaseKey)
}

/**
 * Hide a course from the admin dashboard list only.
 * Does NOT delete the course from Tutor LMS / WordPress.
 */
export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}))
    const id = Number(body.id ?? new URL(request.url).searchParams.get('id'))

    if (!id || Number.isNaN(id)) {
      return NextResponse.json(
        { success: false, message: 'Course id is required' },
        { status: 400 }
      )
    }

    // Production (Vercel): mark hidden in Supabase created_courses
    if (process.env.VERCEL === '1') {
      const supabase = getSupabase()
      if (!supabase) {
        return NextResponse.json(
          { success: false, message: 'Database not configured' },
          { status: 503 }
        )
      }

      const { data: existing } = await supabase
        .from('created_courses')
        .select('id, title, description, created_at, permalink, statistics')
        .eq('id', id)
        .maybeSingle()

      const titleFromBody =
        typeof body.title === 'string' && body.title.trim() ? body.title.trim() : null

      const { error } = await supabase.from('created_courses').upsert(
        {
          id,
          title: existing?.title || titleFromBody || `Course ${id}`,
          description: existing?.description || '',
          created_at: existing?.created_at || new Date().toISOString(),
          status: HIDDEN_STATUS,
          permalink: existing?.permalink ?? null,
          statistics: existing?.statistics ?? null,
        },
        { onConflict: 'id' }
      )

      if (error) {
        console.error('Error hiding course in Supabase:', error)
        return NextResponse.json(
          { success: false, message: 'Failed to hide course from dashboard', error: error.message },
          { status: 500 }
        )
      }

      return NextResponse.json({
        success: true,
        message: 'Course removed from dashboard (LMS unchanged)',
        id,
      })
    }

    // Local: update created-courses.json
    const coursesFile = path.join(process.cwd(), 'created-courses.json')
    let createdCourses: any[] = []
    if (fs.existsSync(coursesFile)) {
      try {
        createdCourses = JSON.parse(fs.readFileSync(coursesFile, 'utf8'))
      } catch {
        createdCourses = []
      }
    }

    const titleFromBody =
      typeof body.title === 'string' && body.title.trim() ? body.title.trim() : null

    const existingIndex = createdCourses.findIndex((c) => Number(c.id) === id)
    if (existingIndex >= 0) {
      createdCourses[existingIndex] = {
        ...createdCourses[existingIndex],
        status: HIDDEN_STATUS,
      }
    } else {
      createdCourses.push({
        id,
        title: titleFromBody || `Course ${id}`,
        description: '',
        createdAt: new Date().toISOString(),
        status: HIDDEN_STATUS,
      })
    }

    fs.writeFileSync(coursesFile, JSON.stringify(createdCourses, null, 2))

    return NextResponse.json({
      success: true,
      message: 'Course removed from dashboard (LMS unchanged)',
      id,
    })
  } catch (error: any) {
    console.error('Error hiding course from dashboard:', error)
    return NextResponse.json(
      {
        success: false,
        message: 'Failed to remove course from dashboard',
        error: error.message,
      },
      { status: 500 }
    )
  }
}
