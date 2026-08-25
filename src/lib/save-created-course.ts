import fs from 'fs'
import path from 'path'
import { createClient } from '@supabase/supabase-js'

export type SavedCourseRecord = {
  id: string | number
  title: string
  description: string
  createdAt: string
  status: string
  permalink: string
  statistics: unknown
}

export async function saveCreatedCourseRecord(savedCourseData: SavedCourseRecord): Promise<void> {
  if (process.env.VERCEL === '1') {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || ''
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || ''
    if (!supabaseUrl || !supabaseKey) {
      console.log('[course-builder] Skipping created_courses save (Supabase not configured)')
      return
    }

    const supabase = createClient(supabaseUrl, supabaseKey)
    const { error } = await supabase.from('created_courses').upsert(
      {
        id: savedCourseData.id,
        title: savedCourseData.title,
        description: savedCourseData.description,
        created_at: savedCourseData.createdAt,
        status: savedCourseData.status,
        permalink: savedCourseData.permalink ?? null,
        statistics: savedCourseData.statistics ?? null,
      },
      { onConflict: 'id' }
    )
    if (error) {
      console.log('[course-builder] Supabase created_courses upsert failed:', error.message, error.code)
    }
    return
  }

  const coursesFile = path.join(process.cwd(), 'created-courses.json')
  let createdCourses: SavedCourseRecord[] = []
  if (fs.existsSync(coursesFile)) {
    try {
      createdCourses = JSON.parse(fs.readFileSync(coursesFile, 'utf8'))
    } catch {
      createdCourses = []
    }
  }
  const existingIndex = createdCourses.findIndex((c) => c.id === savedCourseData.id)
  if (existingIndex >= 0) {
    createdCourses[existingIndex] = savedCourseData
  } else {
    createdCourses.push(savedCourseData)
  }
  fs.writeFileSync(coursesFile, JSON.stringify(createdCourses, null, 2))
}
