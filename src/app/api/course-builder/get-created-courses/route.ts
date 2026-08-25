import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { createClient } from '@supabase/supabase-js'

interface CreatedCourse {
  id: number
  title: string
  description: string
  createdAt: string
  status: string
  permalink?: string
  statistics?: {
    totalTopics: number
    totalLessons: number
    totalQuizzes: number
  }
}

export async function GET(request: NextRequest) {
  try {
    const HIDDEN_STATUS = 'dashboard_hidden'

    if (process.env.VERCEL === '1') {
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || ''
      const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || ''
      if (!supabaseUrl || !supabaseKey) {
        return NextResponse.json({ success: true, courses: [], total: 0, hiddenIds: [] })
      }
      const supabase = createClient(supabaseUrl, supabaseKey)
      const { data: rows, error } = await supabase
        .from('created_courses')
        .select('id, title, description, created_at, status, permalink, statistics')
        .order('created_at', { ascending: false })
      if (error) {
        console.error('Error fetching created_courses:', error)
        return NextResponse.json({ success: true, courses: [], total: 0, hiddenIds: [] })
      }
      const allRows = rows || []
      const hiddenIds = allRows
        .filter((r: any) => r.status === HIDDEN_STATUS)
        .map((r: any) => Number(r.id))
        .filter((id: number) => !Number.isNaN(id))
      const createdCourses: CreatedCourse[] = allRows
        .filter((r: any) => r.status !== HIDDEN_STATUS)
        .map((r: any) => ({
          id: r.id,
          title: r.title || 'Untitled Course',
          description: r.description || '',
          createdAt: r.created_at || new Date().toISOString(),
          status: r.status || 'draft',
          permalink: r.permalink,
          statistics: r.statistics
        }))
      return NextResponse.json({
        success: true,
        courses: createdCourses,
        total: createdCourses.length,
        hiddenIds,
      })
    }

    const coursesFile = path.join(process.cwd(), 'created-courses.json')
    let allCourses: CreatedCourse[] = []
    if (fs.existsSync(coursesFile)) {
      try {
        const fileContent = fs.readFileSync(coursesFile, 'utf8')
        allCourses = JSON.parse(fileContent)
      } catch (error) {
        console.error('Error reading created courses file:', error)
        allCourses = []
      }
    }
    const hiddenIds = allCourses
      .filter((c) => c.status === HIDDEN_STATUS)
      .map((c) => Number(c.id))
      .filter((id) => !Number.isNaN(id))
    const createdCourses = allCourses
      .filter((c) => c.status !== HIDDEN_STATUS)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    return NextResponse.json({
      success: true,
      courses: createdCourses,
      total: createdCourses.length,
      hiddenIds,
    })
  } catch (error: any) {
    console.error('Error fetching created courses:', error)
    return NextResponse.json({
      success: false,
      message: 'Failed to fetch created courses',
      error: error.message
    }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    if (process.env.VERCEL === '1') {
      return NextResponse.json(
        { success: false, message: 'Course tracking is not available on serverless (read-only filesystem).' },
        { status: 503 }
      )
    }

    const { course } = await request.json()
    const coursesFile = path.join(process.cwd(), 'created-courses.json')
    let createdCourses: CreatedCourse[] = []

    if (fs.existsSync(coursesFile)) {
      try {
        const fileContent = fs.readFileSync(coursesFile, 'utf8')
        createdCourses = JSON.parse(fileContent)
      } catch (error) {
        console.error('Error reading created courses file:', error)
        createdCourses = []
      }
    }

    const existingIndex = createdCourses.findIndex(c => c.id === course.id)
    if (existingIndex >= 0) {
      createdCourses[existingIndex] = {
        ...createdCourses[existingIndex],
        title: course.title,
        description: course.description,
        status: course.status || 'draft',
        permalink: course.permalink,
        statistics: course.statistics
      }
    } else {
      createdCourses.push({
        id: course.id,
        title: course.title,
        description: course.description,
        createdAt: new Date().toISOString(),
        status: course.status || 'draft',
        permalink: course.permalink,
        statistics: course.statistics
      })
    }

    fs.writeFileSync(coursesFile, JSON.stringify(createdCourses, null, 2))

    return NextResponse.json({
      success: true,
      message: 'Course data saved successfully',
      course: course
    })
  } catch (error: any) {
    console.error('Error saving course data:', error)
    return NextResponse.json({
      success: false,
      message: 'Failed to save course data',
      error: error.message
    }, { status: 500 })
  }
}









