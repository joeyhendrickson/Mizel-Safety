import { after } from 'next/server'
import {
  createCourseInTutorLMS,
  runCourseImagePhase,
} from '@/lib/course-builder-helpers'
import { COURSE_BUILDER_MAX_DURATION, createSSEStream, sseResponse } from '@/lib/course-builder-sse'
import { saveCreatedCourseRecord } from '@/lib/save-created-course'

export const maxDuration = COURSE_BUILDER_MAX_DURATION
export const runtime = 'nodejs'

/** Phase 2: Tutor LMS publish (+ optional background images). Fresh 800s budget. */
export async function POST(request: Request) {
  const body = await request.json()
  const courseData = body.courseData
  const courseStructure = body.courseStructure
  const statistics = body.statistics

  if (!courseData?.title || !courseStructure?.course || !Array.isArray(courseStructure?.topics)) {
    return new Response(JSON.stringify({ success: false, message: 'Missing courseStructure from phase 1' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const stream = createSSEStream(async (send, close) => {
    await send({
      type: 'progress',
      step: 'creating_course',
      progress: 55,
      message: '📚 Publishing course to Tutor LMS (phase 2)...',
    })

    const topicsTotal = courseStructure.topics.length || 1
    const tutorResult = await createCourseInTutorLMS(
      courseStructure,
      courseData.generateFeaturedImage,
      courseData.searchImages,
      async (message: string, topicIndex?: number) => {
        const pct =
          topicIndex == null ? 60 : Math.min(88, 60 + Math.round(((topicIndex + 1) / topicsTotal) * 28))
        await send({
          type: 'progress',
          step: 'creating_course',
          progress: pct,
          message,
        })
      },
      true
    )

    if (!tutorResult.success) {
      throw new Error(tutorResult.error || tutorResult.message || 'Failed to publish course to Tutor LMS')
    }

    const baseUrl =
      (process.env.TUTOR_BASE_URL || '').replace(/\/$/, '') ||
      'https://wordpress-1537294-5934650.cloudwaysapps.com'
    const permalink =
      tutorResult.permalink ||
      (tutorResult.courseId ? `${baseUrl}/wp-admin/post.php?post=${tutorResult.courseId}&action=edit` : '')

    const courseStatistics = statistics || tutorResult.statistics

    await saveCreatedCourseRecord({
      id: tutorResult.courseId,
      title: courseData.title,
      description: courseStructure.course?.description || '',
      createdAt: new Date().toISOString(),
      status: 'draft',
      permalink,
      statistics: courseStatistics,
    })

    const wantsImages = courseData.generateFeaturedImage === true || courseData.searchImages === true
    const imageNote = wantsImages
      ? ' Images will continue generating in the background.'
      : ''

    await send({
      type: 'complete',
      step: 'completed',
      progress: 100,
      message: `🎉 Course published to Tutor LMS successfully!${imageNote}`,
      course: {
        id: tutorResult.courseId,
        title: courseData.title,
        permalink,
        statistics: courseStatistics,
        hasFullContent: true,
        includesCurriculum: true,
        includesQuizzes: true,
        includesMetadata: true,
        imagesPending: wantsImages,
      },
      phase: 'publish',
    })
    close()

    if (wantsImages && tutorResult.createdLessons && tutorResult.config) {
      after(async () => {
        try {
          await runCourseImagePhase({
            courseStructure,
            courseId: tutorResult.courseId,
            createdLessons: tutorResult.createdLessons,
            shouldGenerateImages: courseData.generateFeaturedImage === true,
            shouldSearchImages: courseData.searchImages === true,
            config: tutorResult.config,
          })
          console.log('[course-builder] Background image phase finished for course', tutorResult.courseId)
        } catch (error) {
          console.error('[course-builder] Background image phase failed:', error)
        }
      })
    }
  })

  return sseResponse(stream)
}
