import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'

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
    // On Vercel/serverless, filesystem is read-only; tracking file isn't used.
    if (process.env.VERCEL === '1') {
      return NextResponse.json({ success: true, courses: [], total: 0 })
    }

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

    createdCourses.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

    return NextResponse.json({
      success: true,
      courses: createdCourses,
      total: createdCourses.length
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









